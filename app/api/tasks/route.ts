import { env } from "cloudflare:workers";
import { getD1 } from "../../../db";
import { writeAudit } from "../../../db/audit";
import { requireRolePermission, requireSessionUser, type AuthUser } from "../../../db/auth";
import { isFactoryManager, isSystemOwner } from "../../lib/system-access.mjs";
import { tehranDay } from "../../lib/daily-work-report.mjs";
import {
  TaskError, actOnReminder, openProjectChat, addChecklistItem, editTaskReport, normalizeTaskAttachments, addTaskLink, addTaskReport, createProject, createTask, dailyTaskProgress, directory,
  ensureTaskSchema, inbox, listProjects, listTasks, readTaskAssignments, markMentionsSeen, markProjectSeen, moveTask, removeTaskLink, setFollowers,
  taskContext, taskCounters, taskDetail, taskReportPage, toggleChecklistItem, updateProject, updateTask,
} from "../../lib/task-store.mjs";

const TASKS_VIEW = "dashboard:tasks";
type Payload = Record<string, unknown>;

async function session(request: Request) {
  const user = await requireSessionUser(request);
  await requireRolePermission(user, TASKS_VIEW, "view");
  const db = await ensureTaskSchema(getD1());
  const context = await taskContext(db, user, { oversight: isSystemOwner(user) || isFactoryManager(user) });
  return { user, db, context };
}

function failure(error: unknown) {
  if (error instanceof TaskError) return Response.json({ error: error.message, code: error.code }, { status: error.status });
  if ((error as { code?: string })?.code === "ACCESS_OPERATION_DENIED") return Response.json({ error: "سطح دسترسی این عملیات فعال نیست." }, { status: 403 });
  const message = error instanceof Error ? error.message : "";
  const status = message === "AUTH_REQUIRED" ? 401 : message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
  if (status === 500) console.error("TASKS_API_FAILED", message.slice(0, 200));
  return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : status === 403 ? "به بخش وظایف و پروژه‌ها دسترسی ندارید." : "عملیات وظایف انجام نشد." }, { status });
}

export async function GET(request: Request) {
  try {
    const { db, context, user } = await session(request);
    const query = new URL(request.url).searchParams;
    const scope = query.get("scope") || "overview";
    if (scope === "counters") return Response.json({ counters: await taskCounters(db, context) });
    if (scope === "home") {
      // «کارهای من» on the dashboard: counters plus the few open tasks that need the user first.
      const [counters, tasks] = await Promise.all([taskCounters(db, context), listTasks(db, context, { scope: "mine" })]);
      type Row = { status: string; mine: boolean; isOverdue: boolean; dueToday: boolean; dueDate: string };
      const open = (tasks as Row[]).filter((task) => task.status !== "done" && task.mine)
        .sort((a, b) => Number(b.isOverdue) - Number(a.isOverdue) || Number(b.dueToday) - Number(a.dueToday) || (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
      return Response.json({ counters, tasks: open.slice(0, 6), totalOpen: open.length, today: tehranDay() });
    }
    if (scope === "directory") return Response.json(await directory(db));
    if (scope === "inbox") return Response.json(await inbox(db, context, { unseenOnly: query.get("unseen") === "1" }));
    if (scope === "task") return Response.json(await taskDetail(db, context, query.get("taskId") || "", query.get("reportId") || ""));
    if (scope === "task-reports") return Response.json(await taskReportPage(db, context, query.get("taskId") || "", query.get("cursor") || ""));
    if (scope === "project") {
      const projectId = query.get("projectId") || "";
      const tasks = await listTasks(db, context, { projectId });
      const projects = await listProjects(db, context, { includeArchived: true });
      return Response.json({ project: (projects as Array<{ id: string }>).find((row) => row.id === projectId) || null, tasks });
    }
    if (scope === "daily") {
      const date = query.get("date") || tehranDay();
      const authorId = query.get("userId") || user.id;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: "تاریخ معتبر نیست." }, { status: 400 });
      if (authorId !== user.id && !context.oversight && !context.subtreeUsers.has(authorId)) return Response.json({ error: "به گزارش این همکار دسترسی ندارید." }, { status: 403 });
      return Response.json({ items: await dailyTaskProgress(db, authorId, date) });
    }
    if (scope !== "overview") return Response.json({ error: "بخش درخواستی معتبر نیست." }, { status: 400 });
    const [counters, projects, tasks] = await Promise.all([
      taskCounters(db, context),
      listProjects(db, context, { includeArchived: query.get("archived") === "1" }),
      listTasks(db, context, { scope: query.get("all") === "1" && context.oversight ? "all" : "mine" }),
    ]);
    return Response.json({ counters, projects, tasks, today: tehranDay(), canOversee: context.oversight });
  } catch (error) {
    return failure(error);
  }
}

const writeActions: Record<string, (db: D1Database, context: Awaited<ReturnType<typeof taskContext>>, payload: Payload) => Promise<unknown>> = {
  "create-project": createProject,
  "update-project": updateProject,
  "project-chat": openProjectChat,
  "assignment-read": (db,context,payload)=>readTaskAssignments(db,context,String(payload.taskId||""),payload.ids),
  "project-seen": (db, context, payload) => markProjectSeen(db, context, String(payload.projectId || "")),
  "create-task": createTask,
  "update-task": updateTask,
  "move-task": moveTask,
  "set-followers": setFollowers,
  "add-checklist": addChecklistItem,
  "toggle-checklist": toggleChecklistItem,
  "add-link": addTaskLink,
  "remove-link": removeTaskLink,
  "add-report": addTaskReport,
  "edit-report": editTaskReport,
  "reminder-act": actOnReminder,
  "mentions-seen": (db, context, payload) => markMentionsSeen(db, context.user.id, payload.mentionIds as string[]),
};
const quietActions = new Set(["assignment-read","project-seen", "mentions-seen", "project-chat"]);

export async function POST(request: Request) {
  try {
    const { db, context, user } = await session(request);
    const text = await request.text();
    if (text.length > 64_000) return Response.json({ error: "درخواست بیش از حد بزرگ است." }, { status: 413 });
    let payload: Payload;
    try { payload = JSON.parse(text || "{}"); } catch { return Response.json({ error: "درخواست معتبر نیست." }, { status: 400 }); }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return Response.json({ error: "درخواست معتبر نیست." }, { status: 400 });
    const action = String(payload.action || "");
    const handler = writeActions[action];
    if (!handler) return Response.json({ error: "عملیات وظایف معتبر نیست." }, { status: 400 });
    if (action === "add-report") await verifyTaskAttachments(user.id, String(payload.taskId || ""), payload.attachments);
    const result = await handler(db, context, payload);
    if (!quietActions.has(action)) await audit(user, action, payload, result);
    return Response.json({ ok: true, result });
  } catch (error) {
    return failure(error);
  }
}

async function audit(user: AuthUser, action: string, payload: Payload, result: unknown) {
  const entityId = typeof result === "string" ? result : String(payload.taskId || payload.projectId || payload.itemId || payload.linkId || payload.reminderId || "");
  const summary = ({
    "create-project": "پروژهٔ تازه ساخته شد", "update-project": "پروژه ویرایش شد", "create-task": "وظیفهٔ تازه ثبت شد",
    "update-task": "وظیفه ویرایش شد", "move-task": "وضعیت وظیفه تغییر کرد", "set-followers": "پیگیری‌کننده‌های وظیفه تغییر کرد",
    "add-checklist": "مورد چک‌لیست افزوده شد", "toggle-checklist": "مورد چک‌لیست تیک خورد", "add-link": "سند مرتبط به وظیفه پیوند شد",
    "remove-link": "پیوند سند از وظیفه برداشته شد", "add-report": "گزارش پیشرفت وظیفه ثبت شد", "edit-report": "گزارش وظیفه ویرایش شد", "reminder-act": "یادآوری وظیفه پاسخ گرفت",
  } as Record<string, string>)[action] || "تغییر در وظایف";
  const { action: _action, ...after } = payload;
  await writeAudit(user, { area: "tasks", action, entityType: action.includes("project") ? "task-project" : "task", entityId, summary, after });
}

// Report files go through /api/files?kind=task first; only the uploader's own objects for this task may be attached.
async function verifyTaskAttachments(userId: string, taskId: string, value: unknown) {
  const list = normalizeTaskAttachments(value) as Array<{ data: string }>;
  if (!list.length) return;
  const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
  if (!files) throw new TaskError(503, "فضای فایل هنوز فعال نیست.", "TASK_FILES_UNAVAILABLE");
  for (const file of list) {
    const object = await files.head(file.data.slice(3));
    const metadata = object?.customMetadata || {};
    if (!object || metadata.kind !== "task" || metadata.ownerUserId !== userId || metadata.taskId !== taskId)
      throw new TaskError(403, "این پیوست متعلق به گزارش شما در این وظیفه نیست.", "TASK_ATTACHMENT_FORBIDDEN");
  }
}
