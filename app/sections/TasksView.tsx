"use client";
import { Suspense, createContext, useContext, lazy, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type DragEvent, type FormEvent, type ReactNode } from "react";
import { mergeTaskReportPages } from '../lib/task-report-pages.mjs';
import { containDialogFocus } from "../lib/dialog-focus.mjs";
import { normalizeSelectSearch } from "../lib/select-search.mjs";
import { addIsoDays, displayTaskDate, dueLabel, faDigits, isoToJalali, jalaliToIso, reportStamp, timestampToTehran } from "../lib/task-dates.mjs";
// The project room is the regular «گفت‌وگو» room, embedded (no second chat system).
const ChatRoom = lazy(() => import("./chat-view"));
import {activeMentionQuery, mentionOptions, MentionPicker, type MentionOption, type MentionToken} from "./chat-assistant";
import "../tasks.css";

// Reply/edit fields open from an explicit button press, so move focus there once (instead of autoFocus).
const focusWhenOpened = (node: HTMLTextAreaElement | null) => { node?.focus(); };

export type TaskStatus = "todo" | "doing" | "waiting" | "done";
export type TaskPriority = "low" | "normal" | "high" | "urgent";
export type TaskLink = { id: string; kind: string; refId: string; label: string };
export type TaskRow = {
  id: string; projectId: string; projectTitle: string; title: string; description: string; status: TaskStatus; priority: TaskPriority;
  assigneeUserId: string; assigneeName: string; assigneePositionId: string; assigneePositionTitle: string; dueDate: string; overdueDays: number;
  isOverdue: boolean; dueToday: boolean; waitingOn: string; origin: string; escalationLevel: number; conversationId: string; revision: number;
  createdByName: string; checklistTotal: number; checklistDone: number; progress: number; unreadMessages: number; messageCount: number; links: TaskLink[]; mine: boolean;
};
export type ProjectRow = {
  id: string; title: string; description: string; ownerUserId: string; ownerName: string; status: string; dueDate: string; totalTasks: number;
  doneTasks: number; overdueTasks: number; unreadCount: number; chatUnread: number; progress: number; myRole: string; escalation: EscalationStep[];
  members: { userId: string; role: string; name: string; avatarKey: string }[];
};
export type EscalationStep = { target: "supervisor" | "manager" | "factory-manager"; afterDays: number };
export type TaskCounters = { open: number; overdue: number; dueToday: number; waiting: number; following: number; escalatedToMe: number; unseenMentions: number; openReminders: number; unreadTaskMessages: number };
type Overview = { counters: TaskCounters; projects: ProjectRow[]; tasks: TaskRow[]; today: string; canOversee: boolean };
type DirectoryUser = { id: string; name: string; roleTitle: string; positionTitles?: string[]; avatarKey: string };
type DirectoryPosition = { id: string; title: string; department: string; parentId: string; holders: { userId: string; name: string }[] };
type Directory = { users: DirectoryUser[]; positions: DirectoryPosition[] };
const ReportDirectory = createContext<{directory: Directory | null; selfId: string; load: () => void} | null>(null);
type Detail = {
  assignmentNoticeIds?: string[];
  task: TaskRow; access: { edit: boolean; participate: boolean; assignee: boolean };
  followers: { userId: string; reason: string; name: string; roleTitle: string }[];
  checklist: { id: string; title: string; assigneeUserId: string; assigneeName: string; dueDate: string; isDone: boolean; doneByName: string; doneAt: string }[];
  reports: ReportItem[]; nextReportCursor?: string|null;
  events: { actorName: string; action: string; detail: string; createdAt: string }[];
  escalation: EscalationStep[];
};
export type TaskFocus = { taskId: string; reportId?: string; projectId?: string; token: number };

export const STATUS_LABELS: Record<TaskStatus, string> = { todo: "برای انجام", doing: "در حال انجام", waiting: "منتظر دیگران", done: "انجام‌شده" };
const STATUS_ORDER: TaskStatus[] = ["todo", "doing", "waiting", "done"];
const PRIORITY_LABELS: Record<TaskPriority, string> = { low: "کم", normal: "عادی", high: "مهم", urgent: "فوری" };
export const ESCALATION_LABELS: Record<EscalationStep["target"], string> = { supervisor: "سرپرست مستقیم", manager: "مدیر بالاتر", "factory-manager": "مدیر کارخانه" };
const LINK_LABELS: Record<string, string> = { purchase: "درخواست خرید", "production-order": "دستور تولید", qc: "بازرسی QC", ncr: "NCR", warehouse: "سند انبار", injection: "برنامهٔ تزریق", "daily-report": "گزارش روزانه", other: "سند دیگر" };
const DEFAULT_ESCALATION: EscalationStep[] = [{ target: "supervisor", afterDays: 1 }, { target: "manager", afterDays: 3 }, { target: "factory-manager", afterDays: 5 }];
const num = (value: number) => faDigits(Number(value || 0).toLocaleString("en-US"));

async function api<T>(input: string, payload?: Record<string, unknown>,signal?:AbortSignal): Promise<T> {
  const response = await fetch(input, payload ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), credentials: "same-origin" } : { credentials: "same-origin",signal });
  let body: Record<string, unknown> = {};
  try { body = await response.json(); } catch { body = { error: "پاسخ سرور قابل خواندن نیست. دوباره تلاش کنید." }; }
  if (!response.ok) throw Object.assign(new Error(String(body.error || "درخواست انجام نشد.")), { status: response.status });
  return body as T;
}
export const postTask = (payload: Record<string, unknown>) => api<{ ok: boolean; result: unknown }>("/api/tasks", payload);

function Icon({ name }: { name: "plus" | "chat" | "check" | "clock" | "alert" | "users" | "link" | "position" | "at" | "board" | "list" | "undo" | "settings" | "flag" | "clip" }) {
  const paths: Record<string, ReactNode> = {
    plus: <path d="M12 5v14M5 12h14" />, chat: <path d="M4 5h16v11H8l-4 4z" />, check: <path d="m5 12 5 5 9-10" />,
    clock: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>, alert: <><path d="M12 4 2.8 20h18.4z" /><path d="M12 10v4M12 17h.01" /></>,
    users: <><circle cx="9" cy="8" r="3" /><path d="M3 19c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 14c2 .5 3 2.4 3 5" /></>,
    link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
    position: <><rect x="9" y="3" width="6" height="5" rx="1" /><rect x="3" y="16" width="6" height="5" rx="1" /><rect x="15" y="16" width="6" height="5" rx="1" /><path d="M12 8v4M6 16v-4h12v4" /></>,
    at: <><circle cx="12" cy="12" r="4" /><path d="M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1" /></>, board: <path d="M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z" />,
    list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />, undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z" /></>,
    flag: <path d="M5 21V4h11l-2 4 2 4H5" />, clip: <path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7" />,
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
function initial(name: string) { return (name || "؟").trim().charAt(0); }

export function useTaskDirectory() {
  const [directory, setDirectory] = useState<Directory | null>(null);
  const loading = useRef<Promise<Directory> | null>(null);
  const load = useCallback(() => {
    if (!loading.current) loading.current = api<Directory>("/api/tasks?scope=directory").then((value) => { setDirectory(value); return value; }).catch((error) => { loading.current = null; throw error; });
    return loading.current;
  }, []);
  return { directory, load };
}

function Modal({ title, onClose, children, wide = false, labelledBy }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; labelledBy?: string }) {
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const release = containDialogFocus(ref.current);
    ref.current?.querySelector<HTMLElement>("input,textarea,select,button")?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !ref.current?.querySelector('[data-open-picker="true"]')) { event.preventDefault(); close.current(); } };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); release(); };
  }, []);
  const id = labelledBy || "task-modal-title";
  return <div className="action-dialog-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={ref} className={`action-dialog task-dialog${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={id}>
      <header className="action-dialog-head"><h2 id={id}>{title}</h2><button type="button" className="action-dialog-close" onClick={onClose} aria-label="بستن">×</button></header>
      {children}
    </section>
  </div>;
}

export function TaskDateField({ label, value, onChange, today }: { label: string; value: string; onChange: (iso: string) => void; today: string }) {
  const [text, setText] = useState(isoToJalali(value));
  const [error, setError] = useState("");
  useEffect(() => { setText(isoToJalali(value)); }, [value]);
  const quick: [string, string][] = [["امروز", today], ["فردا", addIsoDays(today, 1)], ["سه روز دیگر", addIsoDays(today, 3)], ["یک هفته دیگر", addIsoDays(today, 7)]];
  return <fieldset className="task-date-field">
    <legend>{label}</legend>
    <div className="task-date-quick">{quick.map(([name, iso]) => <button type="button" key={name} className={value === iso ? "on" : ""} aria-pressed={value === iso} onClick={() => { setError(""); onChange(iso); }}>{name}</button>)}
      {value && <button type="button" className="ghost" onClick={() => onChange("")}>بدون مهلت</button>}</div>
    <label className="task-date-input"><span>تاریخ شمسی</span>
      <input dir="ltr" inputMode="numeric" placeholder="۱۴۰۵/۰۹/۰۳" value={faDigits(text)} aria-invalid={Boolean(error)} aria-describedby={error ? "task-date-error" : undefined}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => { if (!text.trim()) { setError(""); onChange(""); return; } const iso = jalaliToIso(text); if (!iso) { setError("تاریخ را به شکل ۱۴۰۵/۰۹/۰۳ وارد کنید."); return; } setError(""); onChange(iso); }} />
    </label>
    {value && !error && <small className="task-date-preview">{displayTaskDate(value, { full: true })}</small>}
    {error && <small id="task-date-error" className="field-error" role="alert">{error}</small>}
  </fieldset>;
}

export type AssigneeValue = { userId: string; positionId: string };
export function AssigneePicker({ directory, value, onChange, label = "مسئول" }: { directory: Directory | null; value: AssigneeValue; onChange: (value: AssigneeValue) => void; label?: string }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const q = normalizeSelectSearch(query);
  const matches = (text: string) => normalizeSelectSearch(text).includes(q);
  const positions = (directory?.positions || []).filter(row => row.holders.length > 0 && (matches(row.title) || row.holders.some(holder => matches(holder.name)))).slice(0, 8);
  const people = (directory?.users || []).filter(row => matches(row.name) || row.positionTitles?.some(matches)).slice(0, 8);
  const options = [...positions.map(row => ({ kind: "position" as const, id: row.id, title: row.title, hint: row.holders.map(holder => holder.name).join("، ") })),
    ...people.map(row => ({ kind: "user" as const, id: row.id, title: row.name, hint: row.positionTitles?.join("، ") ?? "" }))];
  const selected = value.positionId ? directory?.positions.find((row) => row.id === value.positionId) : null;
  const person = value.userId ? directory?.users.find((row) => row.id === value.userId) : null;
  const choose = (option: (typeof options)[number]) => { onChange(option.kind === "position" ? { userId: "", positionId: option.id } : { userId: option.id, positionId: "" }); setOpen(false); setQuery(""); };
  const listId = "assignee-options";
  return <div className="task-picker" data-open-picker={open}>
    <label htmlFor="assignee-search">{label} <small>جایگاه چارت سازمانی یا فرد</small></label>
    {(selected || person) && <div className="task-picker-value">
      {selected ? <span className="nt-tag pos"><Icon name="position" />{selected.title}</span> : <span className="chipx"><span className="avatar-dot">{initial(person!.name)}</span>{person!.name}</span>}
      {selected && <small>{selected.holders.map((holder) => holder.name).join("، ") || "این جایگاه دارنده ندارد"}</small>}
      <button type="button" className="ghost" onClick={() => onChange({ userId: "", positionId: "" })}>برداشتن</button>
    </div>}
    <input id="assignee-search" role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" autoComplete="off" placeholder="جست‌وجوی جایگاه یا نام…"
      aria-activedescendant={open && options[active] ? `assignee-${options[active].kind}-${options[active].id}` : undefined} value={query}
      onFocus={() => setOpen(true)} onChange={(event) => { setQuery(event.target.value); setOpen(true); setActive(0); }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive((index) => Math.min(index + 1, Math.max(0, options.length - 1))); }
        else if (event.key === "ArrowUp") { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)); }
        else if (event.key === "Enter" && open && options[active]) { event.preventDefault(); choose(options[active]); }
        else if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
      }} onBlur={() => setTimeout(() => setOpen(false), 150)} />
    {open && <ul id={listId} role="listbox" className="mpick task-picker-list" aria-label="جایگاه‌ها و افراد">
      {!directory && <li className="h" role="presentation">در حال دریافت چارت سازمانی…</li>}
      {options.map((option, index) => <PickerOption key={option.kind + option.id} option={option} index={index} active={active} heading={index === 0 && option.kind === "position" ? "جایگاه‌ها (از چارت سازمانی)" : option.kind === "user" && (index === 0 || options[index - 1].kind === "position") ? "افراد" : ""} onChoose={choose} />)}
      {directory && !options.length && <li className="h" role="presentation">موردی پیدا نشد.</li>}
    </ul>}
  </div>;
}

type PickerOptionValue = { kind: "position" | "user"; id: string; title: string; hint: string };
function PickerOption({ option, index, active, heading, onChoose }: { option: PickerOptionValue; index: number; active: number; heading: string; onChoose: (option: PickerOptionValue) => void }) {
  return <>
    {heading && <li className="h" role="presentation">{heading}</li>}
    <li id={`assignee-${option.kind}-${option.id}`} role="option" aria-selected={index === active} className={`i${index === active ? " on" : ""}`} onMouseDown={(event) => { event.preventDefault(); onChoose(option); }}>
      {option.kind === "position" ? <span className="pb"><Icon name="position" /></span> : <span className="avatar-dot">{initial(option.title)}</span>}
      <span><b>{option.title}</b>{option.hint && <small>{option.hint}</small>}</span>
    </li>
  </>;
}

export function PeoplePicker({ directory, value, onChange, label, hint, exclude = [] }: { directory: Directory | null; value: string[]; onChange: (ids: string[]) => void; label: string; hint?: string; exclude?: string[] }) {
  const [query, setQuery] = useState("");
  const q = query.trim();
  const users = directory?.users || [];
  const matches = q ? users.filter((row) => !value.includes(row.id) && !exclude.includes(row.id) && (row.name.includes(q) || row.roleTitle.includes(q))).slice(0, 6) : [];
  const id = useMemo(() => "people-" + label.replace(/\s+/g, "-"), [label]);
  return <div className="task-picker">
    <label htmlFor={id}>{label} {hint && <small>{hint}</small>}</label>
    <div className="task-chips">{value.map((userId) => { const row = users.find((user) => user.id === userId); return <span key={userId} className="chipx"><span className="avatar-dot">{initial(row?.name || "")}</span>{row?.name || userId}
      <button type="button" className="chip-remove" aria-label={`برداشتن ${row?.name || ""}`} onClick={() => onChange(value.filter((item) => item !== userId))}>×</button></span>; })}</div>
    <input id={id} placeholder="جست‌وجوی نام همکار…" value={query} onChange={(event) => setQuery(event.target.value)} autoComplete="off" />
    {matches.length > 0 && <ul className="task-people-results" aria-label={`نتیجه‌های ${label}`}>{matches.map((row) => <li key={row.id}><button type="button" onClick={() => { onChange([...value, row.id]); setQuery(""); }}>
      <span className="avatar-dot">{initial(row.name)}</span><span><b>{row.name}</b><small>{row.roleTitle}</small></span></button></li>)}</ul>}
  </div>;
}

function CreateTaskDialog({ today, projects, directory, preset, onClose, onCreated }: { today: string; projects: ProjectRow[]; directory: Directory | null; preset: { projectId?: string; status?: TaskStatus }; onClose: () => void; onCreated: (taskId: string) => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState(preset.projectId || "");
  const [assignee, setAssignee] = useState<AssigneeValue>({ userId: "", positionId: "" });
  const [followers, setFollowers] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState(addIsoDays(today, 3));
  const [priority, setPriority] = useState<TaskPriority>("normal");
  const [checklist, setChecklist] = useState("");
  const [linkKind, setLinkKind] = useState("");
  const [linkRef, setLinkRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const position = directory?.positions.find((row) => row.id === assignee.positionId);
  const parent = position?.parentId ? directory?.positions.find((row) => row.id === position.parentId) : null;
  const project = projects.find((row) => row.id === projectId);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) { setError("عنوان وظیفه را بنویسید."); document.getElementById("task-title")?.focus(); return; }
    setBusy(true); setError("");
    try {
      const created = await postTask({ action: "create-task", title, description, projectId, assigneeUserId: assignee.userId, assigneePositionId: assignee.positionId, followerUserIds: followers,
        dueDate, priority, status: preset.status || "todo", checklist: checklist.split("\n").map((line) => line.trim()).filter(Boolean) });
      const taskId = String(created.result);
      if (linkKind && linkRef.trim()) await postTask({ action: "add-link", taskId, kind: linkKind, refId: linkRef.trim(), label: LINK_LABELS[linkKind] || "" }).catch(() => undefined);
      onCreated(taskId);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "ثبت وظیفه انجام نشد."); setBusy(false); }
  };
  return <Modal title="وظیفهٔ جدید" onClose={onClose} wide labelledBy="create-task-title">
    <form className="ct-fields" onSubmit={submit} noValidate>
      <label className="ct-f"><span>عنوان وظیفه</span><input id="task-title" value={title} maxLength={200} required onChange={(event) => setTitle(event.target.value)} placeholder="مثلاً: جبران تأخیر دستور تولید MO-۳۳۰۷" aria-invalid={Boolean(error && !title.trim())} /></label>
      <div className="two">
        <label className="ct-f"><span>پروژه <small>اختیاری</small></span><select value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">بدون پروژه (کار شخصی)</option>{projects.filter((row) => row.status === "active").map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label>
        <fieldset className="ct-f ct-seg-field"><legend>اولویت</legend><div className="ct-seg">{(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((key) => <button type="button" key={key} className={priority === key ? "on" : ""} aria-pressed={priority === key} onClick={() => setPriority(key)}>{PRIORITY_LABELS[key]}</button>)}</div></fieldset>
      </div>
      <AssigneePicker directory={directory} value={assignee} onChange={setAssignee} />
      {position && <p className="ct-hint">به همهٔ دارندگان «{position.title}» سپرده می‌شود.{parent ? ` «${parent.title}» به‌طور خودکار پیگیری‌کننده می‌شود.` : ""}</p>}
      <PeoplePicker directory={directory} value={followers} onChange={setFollowers} label="پیگیری‌کننده‌ها" hint="سرپرست مسئول خودکار اضافه می‌شود" />
      <TaskDateField label="مهلت" value={dueDate} onChange={setDueDate} today={today} />
      <label className="ct-f"><span>شرح <small>اختیاری</small></span><textarea rows={3} maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <label className="ct-f"><span>چک‌لیست <small>هر خط یک مورد</small></span><textarea rows={3} value={checklist} onChange={(event) => setChecklist(event.target.value)} placeholder={"تنظیم قالب\nتولید ۱۸۰ عدد"} /></label>
      <div className="two">
        <label className="ct-f"><span>سند مرتبط <small>اختیاری</small></span><select value={linkKind} onChange={(event) => setLinkKind(event.target.value)}><option value="">بدون پیوند</option>{Object.entries(LINK_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="ct-f"><span>شمارهٔ سند</span><input dir="auto" value={linkRef} maxLength={120} disabled={!linkKind} onChange={(event) => setLinkRef(event.target.value)} placeholder="مثلاً MO-3307" /></label>
      </div>
      <div className="ct-esc" role="note"><b>زنجیرهٔ ارجاع تأخیر</b>{(project?.escalation || DEFAULT_ESCALATION).map((step, index) => <span key={step.target}>{index ? " ← " : ""}{ESCALATION_LABELS[step.target]} ({num(step.afterDays)} روز)</span>)}</div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="ct-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>انصراف</button><button className="primary" type="submit" disabled={busy}>{busy ? "در حال ثبت…" : "ثبت وظیفه"}</button></div>
    </form>
  </Modal>;
}

function ProjectDialog({ today, directory, project, onClose, onSaved, currentUserId }: { today: string; directory: Directory | null; project?: ProjectRow; onClose: () => void; onSaved: (projectId: string) => void; currentUserId: string }) {
  const [title, setTitle] = useState(project?.title || "");
  const [description, setDescription] = useState(project?.description || "");
  const [members, setMembers] = useState<string[]>(project?.members.filter((row) => row.role !== "owner").map((row) => row.userId) || []);
  const [dueDate, setDueDate] = useState(project?.dueDate || "");
  const [steps, setSteps] = useState<EscalationStep[]>(project?.escalation?.length ? project.escalation : DEFAULT_ESCALATION);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) { setError("عنوان پروژه را بنویسید."); return; }
    setBusy(true); setError("");
    try {
      const saved = await postTask({ action: project ? "update-project" : "create-project", projectId: project?.id, title, description, memberUserIds: members, dueDate, escalation: steps });
      onSaved(project?.id || String(saved.result));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "ذخیرهٔ پروژه انجام نشد."); setBusy(false); }
  };
  return <Modal title={project ? "تنظیمات پروژه" : "پروژهٔ جدید"} onClose={onClose} wide labelledBy="project-dialog-title">
    <form className="ct-fields" onSubmit={submit} noValidate>
      <label className="ct-f"><span>عنوان پروژه</span><input value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} placeholder="مثلاً: راه‌اندازی خط تزریق ۲" /></label>
      <label className="ct-f"><span>شرح <small>اختیاری</small></span><textarea rows={2} value={description} maxLength={4000} onChange={(event) => setDescription(event.target.value)} /></label>
      <PeoplePicker directory={directory} value={members} onChange={setMembers} label="اعضای پروژه" exclude={[currentUserId]} />
      <TaskDateField label="پایان پروژه" value={dueDate} onChange={setDueDate} today={today} />
      <fieldset className="esc-set"><legend>زنجیرهٔ ارجاع کارهای عقب‌افتاده <small>پله‌پله در چارت سازمانی بالا می‌رود</small></legend>
        {steps.map((step, index) => <div className="esc-row" key={index}><span className="n">{num(index + 1)}</span>
          <label><span className="sr-only">پلهٔ {num(index + 1)}</span><select value={step.target} onChange={(event) => setSteps(steps.map((row, i) => i === index ? { ...row, target: event.target.value as EscalationStep["target"] } : row))}>
            {(Object.keys(ESCALATION_LABELS) as EscalationStep["target"][]).map((key) => <option key={key} value={key}>{ESCALATION_LABELS[key]}</option>)}</select></label>
          <label className="esc-days"><span>بعد از</span><input type="number" min={0} max={60} inputMode="numeric" value={step.afterDays} onChange={(event) => setSteps(steps.map((row, i) => i === index ? { ...row, afterDays: Number(event.target.value) } : row))} /><span>روز تأخیر</span></label>
          <button type="button" className="ghost" aria-label={`حذف پلهٔ ${num(index + 1)}`} disabled={steps.length === 1} onClick={() => setSteps(steps.filter((_, i) => i !== index))}>×</button>
        </div>)}
        {steps.length < 3 && <button type="button" className="secondary" onClick={() => setSteps([...steps, { target: (["supervisor", "manager", "factory-manager"] as const).find((target) => !steps.some((row) => row.target === target)) || "factory-manager", afterDays: (steps.at(-1)?.afterDays || 0) + 2 }])}>افزودن پله</button>}
      </fieldset>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="ct-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>انصراف</button><button className="primary" type="submit" disabled={busy}>{busy ? "در حال ذخیره…" : project ? "ذخیرهٔ تنظیمات" : "ساخت پروژه"}</button></div>
    </form>
  </Modal>;
}

export function TaskCard({ task, today, onOpen, draggable = false }: { task: TaskRow; today: string; onOpen: (task: TaskRow) => void; draggable?: boolean }) {
  const assignee = task.assigneePositionTitle || task.assigneeName || "بدون مسئول";
  return <article className={`kb-card${task.priority === "urgent" || task.isOverdue ? " hi" : task.priority === "high" ? " md" : ""}`} draggable={draggable}
    onDragStart={(event) => { event.dataTransfer.setData("text/task-id", task.id); event.dataTransfer.effectAllowed = "move"; }}>
    <button type="button" className="kb-open" onClick={() => onOpen(task)} aria-label={`${task.title} — ${STATUS_LABELS[task.status]}، ${dueLabel(task.dueDate, today)}`}><b>{task.title}</b></button>
    <div className="nt-meta">
      {task.origin !== "manual" && <span className="nt-tag auto">خودکار</span>}
      {task.assigneePositionTitle && <span className="nt-tag pos"><Icon name="position" />{task.assigneePositionTitle}</span>}
      {task.status === "waiting" && task.waitingOn && <span className="nt-tag wait"><Icon name="clock" />منتظر: {task.waitingOn}</span>}
      {task.escalationLevel > 0 && <span className="nt-tag esc"><Icon name="flag" />ارجاع پلهٔ {num(task.escalationLevel)}</span>}
      {task.links.slice(0, 2).map((link) => <span key={link.id} className="nt-tag rec" dir="auto"><Icon name="link" />{link.refId}</span>)}
    </div>
    <div className="kb-bot">
      <span className="l">
        <span className={task.isOverdue ? "late" : ""}>{task.dueDate ? displayTaskDate(task.dueDate) : "بدون مهلت"}</span>
        {task.checklistTotal > 0 && <span aria-label={`چک‌لیست ${num(task.checklistDone)} از ${num(task.checklistTotal)}`}>✓ {num(task.checklistDone)}/{num(task.checklistTotal)}</span>}
        <span className="kb-msgs" aria-label={`${num(task.messageCount)} پیام${task.unreadMessages ? `، ${num(task.unreadMessages)} خوانده‌نشده` : ""}`}><Icon name="chat" />{num(task.messageCount)}{task.unreadMessages > 0 && <i className="nav-badge">{num(task.unreadMessages)}</i>}</span>
      </span>
      <span className="avatar-dot" title={assignee}>{initial(task.assigneeName || task.assigneePositionTitle)}</span>
    </div>
  </article>;
}

function KanbanBoard({ tasks, today, onOpen, onMove, onAdd }: { tasks: TaskRow[]; today: string; onOpen: (task: TaskRow) => void; onMove: (task: TaskRow, status: TaskStatus) => void; onAdd: (status: TaskStatus) => void }) {
  const [over, setOver] = useState<TaskStatus | "">("");
  const drop = (status: TaskStatus) => (event: DragEvent) => { event.preventDefault(); setOver(""); const id = event.dataTransfer.getData("text/task-id"); const task = tasks.find((row) => row.id === id); if (task && task.status !== status) onMove(task, status); };
  return <div className="kb" role="list" aria-label="بُرد کانبان وظایف">
    {STATUS_ORDER.map((status) => { const column = tasks.filter((task) => task.status === status); return <section key={status} role="listitem" className={`kb-col${over === status ? " over" : ""}`} aria-labelledby={`kb-${status}`}
      onDragOver={(event) => { event.preventDefault(); setOver(status); }} onDragLeave={() => setOver("")} onDrop={drop(status)}>
      <h3 className="kb-h" id={`kb-${status}`}><span><i className={`kb-dot ${status}`} aria-hidden="true" />{STATUS_LABELS[status]}</span><span className="n" aria-label={`${num(column.length)} وظیفه`}>{num(column.length)}</span></h3>
      {column.map((task) => <TaskCard key={task.id} task={task} today={today} onOpen={onOpen} draggable />)}
      {status !== "done" && <button type="button" className="kb-add" onClick={() => onAdd(status)}><Icon name="plus" />وظیفهٔ جدید</button>}
    </section>; })}
  </div>;
}

export function TaskRowItem({ task, today, onOpen, onDone }: { task: TaskRow; today: string; onOpen: (task: TaskRow) => void; onDone?: (task: TaskRow) => void }) {
  return <li className={`task-row${task.isOverdue ? " late" : task.dueToday ? " today" : ""}`}>
    {onDone && task.status !== "done" && task.mine ? <button type="button" className="nt-done" aria-label={`انجام شد: ${task.title}`} onClick={() => onDone(task)}><Icon name="check" /></button> : <span className="task-row-dot" aria-hidden="true" />}
    <button type="button" className="task-row-main" onClick={() => onOpen(task)}>
      <b>{task.title}</b>
      <small>{task.projectTitle ? `${task.projectTitle} · ` : ""}مسئول: {task.assigneePositionTitle || task.assigneeName || "—"} · {dueLabel(task.dueDate, today)}</small>
      <span className="nt-meta">
        <span className="nt-tag task">وظیفه</span>
        {task.escalationLevel > 0 && <span className="nt-tag esc">ارجاع پلهٔ {num(task.escalationLevel)}</span>}
        {task.status === "waiting" && <span className="nt-tag wait">منتظر{task.waitingOn ? `: ${task.waitingOn}` : " دیگران"}</span>}
        {task.links.slice(0, 2).map((link) => <span key={link.id} className="nt-tag rec" dir="auto">{link.refId}</span>)}
      </span>
    </button>
    <span className={`pill ${task.isOverdue ? "late" : task.status === "waiting" ? "wait" : task.status === "done" ? "ok" : "prog"}`}>{task.isOverdue ? "عقب‌افتاده" : STATUS_LABELS[task.status]}</span>
  </li>;
}

// ---------- «ثبت گزارش» log (Mizito-style): attachments, author edits with history, one-level replies ----------
type ReportFile = { id?: string; name: string; type: string; data: string; size: number };
type ReportEdit = { previousBody: string; editorName: string; editedAt: string };
type ReportItem = { id: string; authorUserId: string; authorName: string; body: string; progressPercent: number; addToDaily: boolean; createdAt: string;
  // Optional so an older server response (mid-deploy) still renders.
  attachments?: ReportFile[]; editedAt?: string; history?: ReportEdit[]; canEdit?: boolean; replies?: ReportItem[] };
const MAX_REPORT_FILES = 5;
const MAX_REPORT_FILE_BYTES = 50 * 1024 * 1024;
const fileHref = (file: ReportFile) => `/api/files?${new URLSearchParams({ key: file.data.slice(3) })}`;
const fileSize = (bytes: number) => bytes >= 1048576 ? `${num(Math.round(bytes / 104857.6) / 10)} مگابایت` : `${num(Math.max(1, Math.round(bytes / 1024)))} کیلوبایت`;
async function uploadTaskFile(taskId: string, file: File): Promise<ReportFile> {
  if (file.size > MAX_REPORT_FILE_BYTES) throw new Error(`«${file.name}» بزرگ‌تر از ۵۰ مگابایت است.`);
  const response = await fetch(`/api/files?${new URLSearchParams({ kind: "task", taskId })}`, { method: "POST", credentials: "same-origin",
    headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) }, body: file });
  const data = await response.json().catch(() => ({})) as { attachment?: ReportFile; error?: string };
  if (!response.ok || !data.attachment) throw new Error(data.error || `بارگذاری «${file.name}» انجام نشد.`);
  return data.attachment;
}
function useReportFiles(taskId: string) {
  const [files, setFiles] = useState<ReportFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [fileError, setFileError] = useState("");
  const add = async (list: FileList | null) => {
    const picked = Array.from(list || []);
    if (!picked.length) return;
    setFileError("");
    if (files.length + picked.length > MAX_REPORT_FILES) { setFileError(`حداکثر ${num(MAX_REPORT_FILES)} پیوست برای هر گزارش.`); return; }
    setUploading(true);
    try { for (const file of picked) { const uploaded = await uploadTaskFile(taskId, file); setFiles((current) => [...current, uploaded]); } }
    catch (reason) { setFileError(reason instanceof Error ? reason.message : "بارگذاری پیوست انجام نشد."); }
    finally { setUploading(false); }
  };
  return { files, uploading, fileError, add, remove: (data: string) => setFiles((current) => current.filter((file) => file.data !== data)), reset: () => { setFiles([]); setFileError(""); } };
}
function ReportFiles({ files }: { files: ReportFile[] }) {
  if (!files.length) return null;
  return <ul className="rlog-files" aria-label="پیوست‌های گزارش">{files.map((file) => <li key={file.data}><a href={fileHref(file)} download={file.name}><Icon name="clip" /><span dir="auto">{file.name}</span><small>{fileSize(file.size)}</small></a></li>)}</ul>;
}
function FilePicker({ id, label, files, uploading, fileError, disabled, onPick, onRemove }: { id: string; label: string; files: ReportFile[]; uploading: boolean; fileError: string; disabled: boolean; onPick: (list: FileList | null) => void; onRemove: (data: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <div className="rlog-attach">
    <input ref={input} id={id} type="file" multiple className="sr-only" disabled={disabled || uploading} onChange={(event) => { void onPick(event.target.files); event.target.value = ""; }} />
    <label htmlFor={id} className={`rlog-attach-btn${disabled || uploading ? " off" : ""}`}><Icon name="clip" />{uploading ? "در حال بارگذاری…" : label}</label>
    {files.map((file) => <span key={file.data} className="chipx rlog-pending"><Icon name="clip" /><span dir="auto">{file.name}</span><button type="button" className="chip-remove" aria-label={`برداشتن پیوست ${file.name}`} onClick={() => onRemove(file.data)}>×</button></span>)}
    {fileError && <span className="field-error" role="alert">{fileError}</span>}
  </div>;
}
function ReportComposer({ taskId, parent, busy, onSubmit, onCancel }: { taskId: string; parent?: ReportItem; busy: boolean; onSubmit: (payload: Record<string, unknown>, message: string) => Promise<boolean>; onCancel?: () => void }) {
  const [body, setBody] = useState("");
  const [progress, setProgress] = useState("");
  const [toDaily, setToDaily] = useState(true);
  const directory = useContext(ReportDirectory);
  const input = useRef<HTMLTextAreaElement>(null);
  const [tokens,setTokens] = useState<MentionToken[]>([]);
  const [query,setQuery] = useState<ReturnType<typeof activeMentionQuery>>(null);
  const [active,setActive] = useState(0);
  const options = directory?.directory && query ? mentionOptions(directory.directory,query.query,directory.selfId,null) : [];
  useEffect(() => { if(parent) input.current?.focus(); }, [parent]);
  function choose(option: MentionOption) {
    if (!query || !input.current) return;
    const insertion = "@"+option.label+" ";
    setBody(body.slice(0,query.start)+insertion+body.slice(input.current.selectionStart));
    setTokens(current=>[...current.filter(token=>token.kind!==option.kind||token.id!==option.id),option]);
    setQuery(null);
    const caret = query.start + insertion.length;
    requestAnimationFrame(()=>{input.current?.focus();input.current?.setSelectionRange(caret,caret);});
  }
  const upload = useReportFiles(taskId);
  const ready = (body.trim() || upload.files.length) && !upload.uploading;
  const id = parent ? `reply-${parent.id}` : "task-report";
  const submit = async () => {
    if (!ready) return;
    const mentions = tokens.filter(token=>body.includes("@"+token.label)).map(({kind,id})=>({kind,id}));
    const ok = await onSubmit({ action: "add-report", taskId, body, ...(mentions.length ? {mentions} : {}), attachments: upload.files, ...(parent ? { parentReportId: parent.id } : { progressPercent: progress === "" ? undefined : Number(progress), addToDaily: toDaily }) }, parent ? "پاسخ ثبت شد." : "گزارش ثبت شد.");
    if (ok) { setBody(""); setTokens([]); setQuery(null); setProgress(""); setToDaily(true); upload.reset(); onCancel?.(); }
  };
  return <form className={`rlog-compose${parent ? " reply" : ""}`} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <label className={parent ? "sr-only" : "rlog-label"} htmlFor={id}>{parent ? `پاسخ به گزارش ${parent.authorName}` : "متن گزارش"}</label>
    <textarea id={id} rows={2} value={body} maxLength={4000} ref={input} onBlur={()=>setQuery(null)} onChange={event=>{
      const text=event.currentTarget.value;
      setBody(text);
      const next=activeMentionQuery(text,event.currentTarget.selectionStart,tokens,query?.start);
      setQuery(next);setActive(0);
      if(next && !query)directory?.load();
    }} onKeyDown={(event) => {
      if(query && !event.nativeEvent.isComposing && !event.ctrlKey && !event.metaKey){
        if(event.key==="ArrowDown" || event.key==="ArrowUp"){event.preventDefault();setActive(i=>Math.max(0,Math.min(options.length-1,i+(event.key==="ArrowDown"?1:-1))));return;}
        if((event.key==="Enter" || event.key==="Tab") && options.length){event.preventDefault();choose(options[Math.min(active,options.length-1)]);return;}
        if(event.key==="Escape"){event.preventDefault();event.stopPropagation();setQuery(null);return;}
      }
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } if (event.key === "Escape" && onCancel) { event.preventDefault(); event.stopPropagation(); onCancel(); } }} placeholder={parent ? "پاسخ خود را بنویسید…" : "درج گزارش و یا نظر شما…"} />
    {query && <MentionPicker id={id+"-mentions"} options={options} active={active} onChoose={choose} loading={!directory?.directory} roomOnly={false} />}
    <FilePicker id={`${id}-files`} label="پیوست" files={upload.files} uploading={upload.uploading} fileError={upload.fileError} disabled={busy} onPick={upload.add} onRemove={upload.remove} />
    <div className="r">
      {!parent && <><label><input type="checkbox" checked={toDaily} onChange={(event) => setToDaily(event.target.checked)} /> افزودن به گزارش کار روزانهٔ من</label>
        <label>پیشرفت <select value={progress} onChange={(event) => setProgress(event.target.value)}><option value="">بدون تغییر</option>{[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((value) => <option key={value} value={value}>{num(value)}٪</option>)}</select></label></>}
      {onCancel && <button type="button" className="ghost" onClick={onCancel}>انصراف</button>}
      <button className="primary" type="submit" disabled={busy || !ready}>{parent ? "ثبت پاسخ" : "ثبت گزارش"}</button>
    </div>
  </form>;
}
function ReportEntry({ row, taskId, reply = false, landed, busy, canReply, onSubmit }: { row: ReportItem; taskId: string; reply?: boolean; landed: string | undefined; busy: boolean; canReply: boolean; onSubmit: (payload: Record<string, unknown>, message: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.body);
  const [replying, setReplying] = useState(false);
  const stamp = reportStamp(row.createdAt);
  const history = row.history ?? [];
  const edited = row.editedAt ? reportStamp(row.editedAt) : null;
  const save = async () => { if (await onSubmit({ action: "edit-report", reportId: row.id, body: draft }, "گزارش ویرایش شد.")) setEditing(false); };
  return <li id={`report-${row.id}`} className={`rlog-entry${reply ? " rlog-reply" : ""}${landed === row.id ? " landed" : ""}`}>
    <span className="avatar-dot" aria-hidden="true">{initial(row.authorName)}</span>
    <div className="rlog-body">
      <div className="rlog-meta"><b>{row.authorName}</b><time dateTime={row.createdAt} title={stamp.when}>{stamp.when} <span className="ago">({stamp.ago})</span></time>
        {row.progressPercent >= 0 && <span className="nt-tag prog">پیشرفت {num(row.progressPercent)}٪</span>}{row.addToDaily && <span className="nt-tag daily">در گزارش روزانه</span>}
        {edited && <span className="rlog-edited" title={`آخرین ویرایش: ${edited.when}`}>ویرایش‌شده</span>}</div>
      {editing ? <form className="rlog-edit" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <label className="sr-only" htmlFor={`edit-${row.id}`}>ویرایش متن گزارش</label>
        <textarea id={`edit-${row.id}`} rows={3} value={draft} maxLength={4000} ref={focusWhenOpened} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setEditing(false); setDraft(row.body); } }} />
        <div className="r"><button type="button" className="ghost" onClick={() => { setEditing(false); setDraft(row.body); }}>انصراف</button><button type="submit" className="primary" disabled={busy || (!draft.trim() && !row.attachments?.length) || draft.trim() === row.body}>ذخیرهٔ ویرایش</button></div>
      </form> : row.body && <p dir="auto">{row.body}</p>}
      <ReportFiles files={row.attachments ?? []} />
      {history.length > 0 && <details className="rlog-history"><summary>نسخه‌های قبلی ({num(history.length)})</summary><ol>{history.map((edit, index) => <li key={index}><small>{edit.editorName} · {reportStamp(edit.editedAt).when}</small><p dir="auto">{edit.previousBody || "—"}</p></li>)}</ol></details>}
      {!editing && (row.canEdit || (canReply && !reply)) && <div className="rlog-actions">
        {canReply && !reply && <button type="button" className="ghost" aria-expanded={replying} onClick={() => setReplying(!replying)}>پاسخ{row.replies?.length ? ` (${num(row.replies.length)})` : ""}</button>}
        {row.canEdit && <button type="button" className="ghost" onClick={() => { setDraft(row.body); setEditing(true); }}>ویرایش</button>}
      </div>}
      {!reply && ((row.replies?.length || 0) > 0 || replying) && <div className="rlog-thread">
        {(row.replies?.length || 0) > 0 && <ol className="rlog-replies" aria-label={`پاسخ‌ها به گزارش ${row.authorName}`}>{row.replies!.map((item) => <ReportEntry key={item.id} row={item} taskId={taskId} reply landed={landed} busy={busy} canReply={false} onSubmit={onSubmit} />)}</ol>}
        {replying && <ReportComposer taskId={taskId} parent={row} busy={busy} onSubmit={onSubmit} onCancel={() => setReplying(false)} />}
      </div>}
    </div>
  </li>;
}

function TaskDetailDrawer({ taskId, focusReportId, today, directory, loadDirectory, onClose, onChanged, onOpenConversation }: { taskId: string; focusReportId?: string; today: string; directory: Directory | null; loadDirectory: () => void; onClose: () => void; onChanged: () => void; onOpenConversation?: (conversationId: string) => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [newItem, setNewItem] = useState("");
  const [status, setStatus] = useState("");
  const [statusError, setStatusError] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  const readGeneration=useRef(0);
  const activeRead=useRef<AbortController|null>(null);
  const [loadingReports,setLoadingReports]=useState(false);
  const load = useCallback(async () => {
    const generation=++readGeneration.current;
    setLoadingReports(false);
    const query=new URLSearchParams({scope:'task',taskId});
    if(focusReportId)query.set('reportId',focusReportId);
    try {
      const fresh=await api<Detail>('/api/tasks?'+query,undefined,activeRead.current?.signal);
      if(readGeneration.current===generation){setDetail(fresh);setError('');}
    } catch(reason){if(!activeRead.current?.signal.aborted&&readGeneration.current===generation){setDetail(null);setError(reason instanceof Error?reason.message:'دریافت وظیفه انجام نشد.');}}
  }, [taskId,focusReportId]);
  useEffect(() => {
    const controller=new AbortController();
    activeRead.current=controller;void load();
    return ()=>controller.abort();
  }, [load]);
  const olderReports=async()=>{
    const cursor=detail?.nextReportCursor;
    if(!cursor||loadingReports)return;
    const generation=readGeneration.current;
    setLoadingReports(true);setError('');
    try{
      const query=new URLSearchParams({scope:'task-reports',taskId,cursor});
      const page=await api<Pick<Detail,'reports'|'nextReportCursor'>>('/api/tasks?'+query,undefined,activeRead.current?.signal);
      if(generation===readGeneration.current)setDetail(previous=>previous?.nextReportCursor===cursor?
        {...previous,reports:mergeTaskReportPages(previous.reports,page.reports),nextReportCursor:page.nextReportCursor}:previous);
    }catch(reason){if(!activeRead.current?.signal.aborted&&generation===readGeneration.current){
      if([401,403,404].includes((reason as {status:number}).status))setDetail(null);
      setError(reason instanceof Error?reason.message:'دریافت ادامهٔ گزارش‌ها انجام نشد.');
    }}finally{if(generation===readGeneration.current)setLoadingReports(false);}
  };
  useEffect(()=>{
    if(detail?.task.id!==taskId || !detail.assignmentNoticeIds?.length)return;
    const acknowledge=()=>{if(document.visibilityState==="visible")void api("/api/tasks",{action:"assignment-read",taskId,ids:detail.assignmentNoticeIds})
      .then(()=>window.dispatchEvent(new Event("bpa:tasks-changed"))).catch(()=>{});};
    acknowledge();document.addEventListener("visibilitychange",acknowledge);
    return ()=>document.removeEventListener("visibilitychange",acknowledge);
  },[detail,taskId]);

  useEffect(() => {
    const release = containDialogFocus(ref.current);
    ref.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); close.current(); } };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); release(); };
  }, []);
  const loadedTaskId=detail?.task.id;
  useEffect(() => { if (focusReportId && loadedTaskId) document.getElementById(`report-${focusReportId}`)?.scrollIntoView({ block: "center" }); }, [focusReportId, loadedTaskId]);
  const act = async (payload: Record<string, unknown>, message: string) => {
    setBusy(true); setStatus("");
    try { await postTask(payload); await load(); onChanged(); setStatus(message); setStatusError(false); return true; }
    catch (reason) { setStatus(reason instanceof Error ? reason.message : "تغییر ذخیره نشد."); setStatusError(true); void load(); return false; }
    finally { setBusy(false); }
  };
  const task = detail?.task;
  const currentLevel = task?.escalationLevel || 0;
  return <div className="detail-drawer-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside ref={ref} className="detail-drawer task-drawer" role="dialog" aria-modal="true" aria-labelledby="task-drawer-title">
      <header className="detail-drawer-head"><h2 id="task-drawer-title">{task?.title || "جزئیات وظیفه"}</h2><button type="button" className="secondary" onClick={onClose}>بستن</button></header>
      {error && <p className="field-error" role="alert">{error} <button type="button" className="ghost" onClick={() => void load()}>تلاش دوباره</button></p>}
      {!detail && !error && <p className="muted" role="status">در حال دریافت وظیفه…</p>}
      {task && detail && <div className="td">
        <p className="sr-only" role="status" aria-live="polite">{status}</p>
        {status && <p className={`task-status-message${statusError ? " error" : ""}`} aria-hidden="true">{status}</p>}
        <div className="nt-meta">
          <span className={`pill ${task.isOverdue ? "late" : task.status === "done" ? "ok" : task.status === "waiting" ? "wait" : "prog"}`}>{STATUS_LABELS[task.status]}{task.progress >= 0 ? ` · ${num(task.progress)}٪` : ""}</span>
          {task.isOverdue && <span className="pill late">{num(task.overdueDays)} روز تأخیر</span>}
          {task.links.map((link) => <span key={link.id} className="nt-tag rec" dir="auto"><Icon name="link" />{LINK_LABELS[link.kind] || link.kind}: {link.refId}
            {detail.access.edit && <button type="button" className="chip-remove" aria-label={`برداشتن پیوند ${link.refId}`} onClick={() => void act({ action: "remove-link", linkId: link.id }, "پیوند برداشته شد.")}>×</button>}</span>)}
        </div>
        <fieldset className="task-status-seg" disabled={busy || !(detail.access.edit || detail.access.assignee)}><legend>وضعیت</legend>
          {STATUS_ORDER.map((key) => <button type="button" key={key} aria-pressed={task.status === key} className={task.status === key ? "on" : ""} onClick={() => task.status !== key && void act({ action: "update-task", taskId: task.id, status: key, expectedRevision: task.revision }, `وضعیت به «${STATUS_LABELS[key]}» تغییر کرد.`)}>{STATUS_LABELS[key]}</button>)}
        </fieldset>
        <div className="td-meta">
          <div className="td-f"><span className="td-label">مسئول {task.assigneePositionId ? "(جایگاه در چارت سازمانی)" : ""}</span><div className="v">{task.assigneePositionTitle && <span className="nt-tag pos"><Icon name="position" />{task.assigneePositionTitle}</span>}{task.assigneeName || (!task.assigneePositionTitle && "بدون مسئول")}</div></div>
          <div className="td-f"><span className="td-label">پیگیری‌کننده‌ها</span><div className="v">{detail.followers.map((row) => <span key={row.userId} className="chipx" title={row.reason === "supervisor" ? "سرپرست، خودکار" : row.reason === "creator" ? "سازنده" : row.reason === "mention" ? "منشن‌شده" : "دستی"}><span className="avatar-dot">{initial(row.name)}</span>{row.name}</span>)}</div></div>
          <div className="td-f"><span className="td-label">مهلت</span><div className="v">{task.dueDate ? displayTaskDate(task.dueDate, { full: true }) : "بدون مهلت"}</div></div>
          <div className="td-f"><span className="td-label">پروژه</span><div className="v">{task.projectTitle || "کار شخصی"}</div></div>
        </div>
        {task.description && <p className="task-description">{task.description}</p>}
        {task.conversationId && <div className="chatlink"><span><Icon name="chat" /> گفت‌وگو و منشن‌های این وظیفه در «گفت‌وگو» است{task.unreadMessages > 0 ? ` · ${num(task.unreadMessages)} پیام خوانده‌نشده` : ""}.</span>
          {onOpenConversation && <button type="button" className="secondary" onClick={() => onOpenConversation(task.conversationId)}>بازکردن گفت‌وگو</button>}</div>}
        <section aria-labelledby="chain-title"><h3 id="chain-title">زنجیرهٔ ارجاع تأخیر <small>{task.projectId ? "از تنظیمات پروژه" : "پیش‌فرض"} · بر اساس چارت</small></h3>
          <ol className="chain">{detail.escalation.map((step, index) => <li key={step.target} className={index + 1 < currentLevel ? "done" : index + 1 === currentLevel ? "now" : ""}><b>{num(index + 1)} · {ESCALATION_LABELS[step.target]}</b><small>اگر {num(step.afterDays)} روز از مهلت گذشت</small></li>)}</ol>
        </section>
        <section aria-labelledby="checklist-title"><h3 id="checklist-title">چک‌لیست <small>{num(detail.checklist.filter((row) => row.isDone).length)} از {num(detail.checklist.length)}</small></h3>
          <ul className="cl">{detail.checklist.map((item) => <li key={item.id} className={`cl-i${item.isDone ? " dn" : ""}`}>
            <input type="checkbox" id={`cl-${item.id}`} checked={item.isDone} disabled={busy} onChange={() => { setDetail((current) => current && { ...current, checklist: current.checklist.map((row) => row.id === item.id ? { ...row, isDone: !item.isDone } : row) }); void act({ action: "toggle-checklist", itemId: item.id, done: !item.isDone }, item.isDone ? "تیک برداشته شد." : "انجام شد."); }} />
            <label className="t" htmlFor={`cl-${item.id}`}>{item.title}</label>
            <span className="who">{item.isDone ? `${item.doneByName} · ${timestampToTehran(item.doneAt)}` : item.assigneeName || ""}</span></li>)}</ul>
          {detail.access.edit && <form className="cl-add" onSubmit={(event) => { event.preventDefault(); if (newItem.trim()) void act({ action: "add-checklist", taskId: task.id, title: newItem }, "مورد چک‌لیست افزوده شد.").then(() => setNewItem("")); }}>
            <label className="sr-only" htmlFor="new-checklist">مورد تازهٔ چک‌لیست</label><input id="new-checklist" value={newItem} maxLength={300} onChange={(event) => setNewItem(event.target.value)} placeholder="افزودن مورد…" /><button type="submit" className="secondary" disabled={busy || !newItem.trim()}>افزودن</button></form>}
        </section>
        <section className="rlog" aria-labelledby="reports-title">
          <div className="rlog-head"><h3 id="reports-title">ثبت گزارش <small>{num(detail.reports.length)} گزارش{detail.nextReportCursor?' در فهرست':''}</small></h3>
            {task.progress >= 0 && <div className="rlog-progress"><span>درصد پیشرفت</span><div className="pj-bar" role="progressbar" aria-valuenow={task.progress} aria-valuemin={0} aria-valuemax={100} aria-label="درصد پیشرفت وظیفه"><i style={{ inlineSize: `${task.progress}%` }} /></div><b>{num(task.progress)}٪</b></div>}</div>
          {detail.access.participate && <ReportComposer taskId={task.id} busy={busy} onSubmit={act} />}
          {detail.reports.length ? <ol className="rlog-list" aria-label="گزارش‌های ثبت‌شده">{detail.reports.map((row) => <ReportEntry key={row.id} row={row} taskId={task.id} landed={focusReportId} busy={busy} canReply={detail.access.participate} onSubmit={act} />)}</ol>
            : <p className="rlog-empty">هنوز گزارشی ثبت نشده است. اولین گزارش پیشرفت یا نظر خود را بنویسید.</p>}
          {detail.nextReportCursor&&<button type="button" className="secondary" disabled={busy||loadingReports} onClick={()=>void olderReports()}>
            {loadingReports?'در حال دریافت…':'نمایش گزارش‌ها و پاسخ‌های قدیمی‌تر'}
          </button>}
        </section>
        <details className="task-history"><summary>تاریخچهٔ تغییرات</summary><ul>{detail.events.map((row, index) => <li key={index}><b>{row.actorName}</b> · {row.action} {row.detail ? `· ${row.detail}` : ""} <small>{timestampToTehran(row.createdAt)}</small></li>)}</ul></details>
        {detail.access.edit && <TaskEditor task={task} today={today} directory={directory} loadDirectory={loadDirectory} busy={busy} onSave={(payload) => void act({ action: "update-task", taskId: task.id, expectedRevision: task.revision, ...payload }, "تغییرات ذخیره شد.")} onAddLink={(kind, refId) => void act({ action: "add-link", taskId: task.id, kind, refId, label: LINK_LABELS[kind] || "" }, "سند پیوند شد.")} onFollowers={(ids) => void act({ action: "set-followers", taskId: task.id, followerUserIds: ids }, "پیگیری‌کننده‌ها به‌روز شد.")} followers={detail.followers.filter((row) => row.reason === "manual" || row.reason === "mention").map((row) => row.userId)} />}
      </div>}
    </aside>
  </div>;
}

function TaskEditor({ task, today, directory, loadDirectory, busy, onSave, onAddLink, onFollowers, followers }: { task: TaskRow; today: string; directory: Directory | null; loadDirectory: () => void; busy: boolean; onSave: (payload: Record<string, unknown>) => void; onAddLink: (kind: string, refId: string) => void; onFollowers: (ids: string[]) => void; followers: string[] }) {
  const [open, setOpen] = useState(false);
  const [dueDate, setDueDate] = useState(task.dueDate);
  const [waitingOn, setWaitingOn] = useState(task.waitingOn);
  const [assignee, setAssignee] = useState<AssigneeValue>({ userId: task.assigneeUserId, positionId: task.assigneePositionId });
  const [people, setPeople] = useState(followers);
  const [linkKind, setLinkKind] = useState("purchase");
  const [linkRef, setLinkRef] = useState("");
  return <details className="task-editor" open={open} onToggle={(event) => { const next = (event.target as HTMLDetailsElement).open; setOpen(next); if (next) loadDirectory(); }}>
    <summary>ویرایش مسئول، مهلت، پیگیری‌کننده‌ها و اسناد</summary>
    {open && <div className="ct-fields">
      <AssigneePicker directory={directory} value={assignee} onChange={setAssignee} />
      <TaskDateField label="مهلت" value={dueDate} onChange={setDueDate} today={today} />
      <label className="ct-f"><span>منتظر چه کسی یا چه چیزی</span><input value={waitingOn} maxLength={300} onChange={(event) => setWaitingOn(event.target.value)} placeholder="مثلاً: تأمین‌کننده" /></label>
      <button className="primary" type="button" disabled={busy} onClick={() => onSave({ dueDate, waitingOn, assigneeUserId: assignee.userId, assigneePositionId: assignee.positionId })}>ذخیرهٔ تغییرات</button>
      <PeoplePicker directory={directory} value={people} onChange={setPeople} label="پیگیری‌کننده‌های دستی" />
      <button type="button" className="secondary" disabled={busy} onClick={() => onFollowers(people)}>ذخیرهٔ پیگیری‌کننده‌ها</button>
      <div className="two"><label className="ct-f"><span>نوع سند</span><select value={linkKind} onChange={(event) => setLinkKind(event.target.value)}>{Object.entries(LINK_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="ct-f"><span>شمارهٔ سند</span><input dir="auto" value={linkRef} maxLength={120} onChange={(event) => setLinkRef(event.target.value)} /></label></div>
      <button type="button" className="secondary" disabled={busy || !linkRef.trim()} onClick={() => { onAddLink(linkKind, linkRef.trim()); setLinkRef(""); }}>پیوند سند</button>
    </div>}
  </details>;
}

export function DoneToast({ message, onUndo, onDismiss }: { message: string; onUndo: () => void; onDismiss: () => void }) {
  useEffect(() => { const timer = window.setTimeout(onDismiss, 6000); return () => window.clearTimeout(timer); }, [onDismiss]);
  return <div className="done-toast" role="status" aria-live="polite"><span>{message}</span><button type="button" className="ghost" onClick={onUndo}><Icon name="undo" />بازگردانی</button></div>;
}

export function useTaskDone(onChanged: () => void) {
  const [toast, setToast] = useState<{ task: TaskRow; previous: TaskStatus; revision: number } | null>(null);
  const [error, setError] = useState("");
  const done = useCallback(async (task: TaskRow) => {
    setError("");
    try { const result = await postTask({ action: "update-task", taskId: task.id, status: "done", expectedRevision: task.revision }); const revision = Number((result.result as { revision?: number })?.revision || task.revision + 1); setToast({ task, previous: task.status, revision }); onChanged(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "ثبت انجام نشد."); }
  }, [onChanged]);
  const undo = useCallback(async () => {
    if (!toast) return; const current = toast; setToast(null);
    try { await postTask({ action: "update-task", taskId: current.task.id, status: current.previous, expectedRevision: current.revision }); onChanged(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "بازگردانی انجام نشد."); }
  }, [toast, onChanged]);
  const node = <>{toast && <DoneToast message={`«${toast.task.title}» انجام شد.`} onUndo={() => void undo()} onDismiss={() => setToast(null)} />}{error && <p className="field-error" role="alert">{error}</p>}</>;
  return { done, node };
}

type ChatRoomUser = ComponentProps<typeof ChatRoom>["currentUser"];
function ProjectChat({ project, tasks, currentUser, today, onOpenTask }: { project: ProjectRow; tasks: TaskRow[]; currentUser: { id: string; displayName: string }; today: string; onOpenTask: (taskId: string, reportId?: string) => void }) {
  const [conversationId, setConversationId] = useState("");
  const [error, setError] = useState("");
  const open = useCallback(async () => {
    setError("");
    try { const data = await postTask({ action: "project-chat", projectId: project.id }); setConversationId(String(data.result || "")); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "گفت‌وگوی پروژه باز نشد."); }
  }, [project.id]);
  useEffect(() => { void open(); }, [open]);
  const mine = tasks.filter((task) => task.mine && task.status !== "done");
  const late = tasks.filter((task) => task.isOverdue).length;
  return <div className="pj-chat">
    <section className="pj-chat-room" aria-label={`گروه پروژهٔ ${project.title}`}>
      {error ? <div className="panel field-error" role="alert">{error} <button type="button" className="secondary" onClick={() => void open()}>تلاش دوباره</button></div>
        : conversationId ? <Suspense fallback={<p className="muted" role="status">در حال بازکردن گفت‌وگوی پروژه…</p>}>
          <ChatRoom currentUser={currentUser as unknown as ChatRoomUser} users={[]} initialMode="task" tasksEnabled embeddedConversationId={conversationId} onOpenTask={onOpenTask} />
        </Suspense> : <p className="muted" role="status">در حال بازکردن گفت‌وگوی پروژه…</p>}
    </section>
    <aside className="pj-chat-side" aria-label="خلاصهٔ پروژه">
      <h3>وضعیت پروژه</h3>
      <div className="pj-bar" role="progressbar" aria-valuenow={project.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`پیشرفت ${project.title}`}><i style={{ inlineSize: `${project.progress}%` }} /></div>
      <div className="pj-stats"><div><b>{num(project.totalTasks)}</b>وظیفه</div><div><b>{num(project.doneTasks)}</b>انجام‌شده</div><div className={late ? "r" : ""}><b>{num(late)}</b>با تأخیر</div></div>
      <h3>کارهای من در این پروژه <small>{num(mine.length)}</small></h3>
      {mine.length ? <ul className="pj-chat-mine">{mine.slice(0, 5).map((task) => <li key={task.id}><button type="button" onClick={() => onOpenTask(task.id)}><b>{task.title}</b><small className={task.isOverdue ? "late" : ""}>{dueLabel(task.dueDate, today)}</small></button></li>)}</ul> : <p className="muted">کار بازی در این پروژه به شما سپرده نشده است.</p>}
      <h3>اعضا <small>{num(project.members.length)}</small></h3>
      <ul className="pj-chat-members">{project.members.map((member) => <li key={member.userId}><span className="avatar-dot" aria-hidden="true">{initial(member.name)}</span>{member.name}{member.role === "owner" && <small>مالک</small>}</li>)}</ul>
    </aside>
  </div>;
}

export default function TasksView({ currentUser, onOpenConversation, focus }: { currentUser: { id: string; displayName: string }; onOpenConversation?: (conversationId: string) => void; focus?: TaskFocus }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"mine" | "projects">("mine");
  const [projectId, setProjectId] = useState("");
  const [projectTasks, setProjectTasks] = useState<TaskRow[]>([]);
  const [projectError, setProjectError] = useState("");
  const [layout, setLayout] = useState<"board" | "list" | "chat">("board");
  const [lateOnly, setLateOnly] = useState(false);
  const [detail, setDetail] = useState<{ taskId: string; reportId?: string } | null>(null);
  const [createTask, setCreateTask] = useState<{ projectId?: string; status?: TaskStatus } | null>(null);
  const [projectDialog, setProjectDialog] = useState<{ project?: ProjectRow } | null>(null);
  const [mineFilter, setMineFilter] = useState<"open" | "late" | "today" | "following" | "done">("open");
  const [moveMessage, setMoveMessage] = useState("");
  const { directory, load: loadDirectoryAsync } = useTaskDirectory();
  const loadDirectory = useCallback(() => { void loadDirectoryAsync().catch(() => undefined); }, [loadDirectoryAsync]);
  const refresh = useCallback(async () => {
    try { setOverview(await api<Overview>("/api/tasks?scope=overview")); setError(""); } catch (reason) { setError(reason instanceof Error ? reason.message : "دریافت وظایف انجام نشد."); }
  }, []);
  const refreshProject = useCallback(async (id: string) => {
    if (!id) return;
    try { const data = await api<{ tasks: TaskRow[] }>(`/api/tasks?scope=project&projectId=${encodeURIComponent(id)}`); setProjectTasks(data.tasks); setProjectError(""); void postTask({ action: "project-seen", projectId: id }).catch(() => undefined); }
    catch (reason) { setProjectError(reason instanceof Error ? reason.message : "دریافت پروژه انجام نشد."); }
  }, []);
  const changed = useCallback(() => { void refresh(); if (projectId) void refreshProject(projectId); window.dispatchEvent(new Event("bpa:tasks-changed")); }, [refresh, refreshProject, projectId]);
  const { done, node: doneNode } = useTaskDone(changed);
  useEffect(() => { void refresh(); const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 60000); return () => window.clearInterval(timer); }, [refresh]);
  useEffect(() => { void refreshProject(projectId); }, [projectId, refreshProject]);
  // A read «گروه پروژه» room clears its badges here and in the sidebar.
  useEffect(() => { let timer = 0; const onRead = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void refresh(), 400); }; window.addEventListener("bpa:chat-read", onRead); return () => { window.clearTimeout(timer); window.removeEventListener("bpa:chat-read", onRead); }; }, [refresh]);
  useEffect(() => { if (focus?.taskId) setDetail({ taskId: focus.taskId, reportId: focus.reportId }); }, [focus?.taskId, focus?.reportId, focus?.token]);
  useEffect(() => { if (focus?.projectId) { setTab("projects"); setProjectId(focus.projectId); setLayout("chat"); } }, [focus?.projectId, focus?.token]);
  const today = overview?.today || new Date().toISOString().slice(0, 10);
  const project = overview?.projects.find((row) => row.id === projectId);
  const counters = overview?.counters;
  const projectChatUnread = (overview?.projects || []).reduce((sum, row) => sum + Number(row.chatUnread || 0), 0);
  const myTasks = (overview?.tasks || []).filter((task) => mineFilter === "done" ? task.status === "done" : task.status !== "done" && (mineFilter === "open" ? task.mine : mineFilter === "late" ? task.isOverdue && task.mine : mineFilter === "today" ? task.dueToday && task.mine : !task.mine));
  const boardTasks = lateOnly ? projectTasks.filter((task) => task.isOverdue) : projectTasks;
  const move = async (task: TaskRow, status: TaskStatus) => {
    setMoveMessage("");
    try { await postTask({ action: "move-task", taskId: task.id, status, expectedRevision: task.revision }); setMoveMessage(`«${task.title}» به «${STATUS_LABELS[status]}» رفت.`); changed(); }
    catch (reason) { setMoveMessage(reason instanceof Error ? reason.message : "جابه‌جایی انجام نشد."); }
  };
  const openCreate = (preset: { projectId?: string; status?: TaskStatus }) => { loadDirectory(); setCreateTask(preset); };
  return <div className="tasks-view">
    <header className="tasks-head">
      <div><p className="eyebrow">داشبورد</p><h1>{project ? project.title : "وظایف و پروژه‌ها"}</h1>
        <p className="muted">{project ? `مسئول: ${project.ownerName || "—"} · پیشرفت ${num(project.progress)}٪${project.dueDate ? ` · پایان ${displayTaskDate(project.dueDate)}` : ""}` : "کارهایی که به شما یا جایگاه سازمانی‌تان سپرده شده و کارهایی که پیگیرشان هستید"}</p></div>
      <div className="tasks-head-actions">
        {project && project.myRole === "owner" && <button type="button" className="secondary" onClick={() => { loadDirectory(); setProjectDialog({ project }); }}><Icon name="settings" />تنظیمات پروژه</button>}
        {!project && <button type="button" className="secondary" onClick={() => { loadDirectory(); setProjectDialog({}); }}>پروژهٔ جدید</button>}
        <button className="primary" type="button" onClick={() => openCreate({ projectId })}><Icon name="plus" />وظیفهٔ جدید</button>
      </div>
    </header>
    {error && <div className="panel field-error" role="alert">{error} <button type="button" className="secondary" onClick={() => void refresh()}>تلاش دوباره</button></div>}
    {!overview && !error && <p className="muted" role="status">در حال دریافت وظایف…</p>}
    {counters && !project && <div className="nt-strip" role="group" aria-label="شمارندهٔ وظایف">
      <button type="button" className="today" aria-pressed={mineFilter === "today"} onClick={() => { setTab("mine"); setMineFilter("today"); }}><i><Icon name="clock" /></i><span><b>{num(counters.dueToday)}</b>سررسید امروز</span></button>
      <button type="button" className={counters.overdue ? "late" : ""} aria-pressed={mineFilter === "late"} onClick={() => { setTab("mine"); setMineFilter("late"); }}><i><Icon name="alert" /></i><span><b>{num(counters.overdue)}</b>عقب‌افتاده<small>{counters.escalatedToMe ? `${num(counters.escalatedToMe)} مورد به شما ارجاع شده` : ""}</small></span></button>
      <button type="button" className="follow" aria-pressed={mineFilter === "following"} onClick={() => { setTab("mine"); setMineFilter("following"); }}><i><Icon name="users" /></i><span><b>{num(counters.following)}</b>در پیگیری من<small>{counters.waiting ? `${num(counters.waiting)} منتظر دیگران` : ""}</small></span></button>
      <button type="button" className="ment" onClick={() => onOpenConversation?.("assistant")}><i><Icon name="at" /></i><span><b>{num(counters.unseenMentions)}</b>منشن خوانده‌نشده<small>در گفت‌وگو</small></span></button>
    </div>}
    {!project && <div className="tasks-tabs" role="tablist" aria-label="نمای وظایف">
      <button type="button" role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")}>کارهای من {counters ? <i className="nav-badge ok">{num(counters.open)}</i> : null}</button>
      <button type="button" role="tab" aria-selected={tab === "projects"} onClick={() => setTab("projects")}>پروژه‌ها {overview ? <i className="nav-badge">{num(overview.projects.length)}</i> : null}{projectChatUnread > 0 && <i className="nav-badge msg" aria-label={`${num(projectChatUnread)} پیام خوانده‌نشده در گروه‌های پروژه`}>{num(projectChatUnread)}</i>}</button>
    </div>}
    {project && <div className="tasks-project-bar">
      <button type="button" className="ghost" onClick={() => { setProjectId(""); setTab("projects"); }}>‹ همهٔ پروژه‌ها</button>
      <div className="tasks-layout" role="group" aria-label="چیدمان">
        <button type="button" aria-pressed={layout === "chat"} onClick={() => setLayout("chat")}><Icon name="chat" />گروه پروژه{project.chatUnread > 0 && layout !== "chat" && <i className="nav-badge msg" aria-label={`${num(project.chatUnread)} پیام خوانده‌نشده`}>{num(project.chatUnread)}</i>}</button>
        <button type="button" aria-pressed={layout === "board"} onClick={() => setLayout("board")}><Icon name="board" />بُرد</button>
        <button type="button" aria-pressed={layout === "list"} onClick={() => setLayout("list")}><Icon name="list" />فهرست</button>
        {layout !== "chat" && <button type="button" aria-pressed={lateOnly} onClick={() => setLateOnly(!lateOnly)}>فقط با تأخیر</button>}
      </div>
    </div>}
    {project && projectError && <p className="field-error" role="alert">{projectError}</p>}
    {project && layout === "chat" && <ProjectChat project={project} tasks={projectTasks} currentUser={currentUser} today={today} onOpenTask={(taskId, reportId) => setDetail({ taskId, reportId })} />}
    {project && layout !== "chat" && (layout === "board"
      ? <KanbanBoard tasks={boardTasks} today={today} onOpen={(task) => setDetail({ taskId: task.id })} onMove={(task, status) => void move(task, status)} onAdd={(status) => openCreate({ projectId, status })} />
      : <ul className="task-list">{boardTasks.map((task) => <TaskRowItem key={task.id} task={task} today={today} onOpen={(row) => setDetail({ taskId: row.id })} onDone={(row) => void done(row)} />)}</ul>)}
    {!project && tab === "mine" && overview && <section className="panel" aria-labelledby="mine-title">
      <div className="role-home-panel-head"><h2 id="mine-title">کارهای من</h2>
        <div className="inbox-filters" role="group" aria-label="فیلتر کارها">{([["open", "باز"], ["today", "امروز"], ["late", "عقب‌افتاده"], ["following", "در پیگیری"], ["done", "انجام‌شده"]] as const).map(([key, label]) => <button type="button" key={key} aria-pressed={mineFilter === key} onClick={() => setMineFilter(key)}>{label}</button>)}</div></div>
      {myTasks.length ? <ul className="task-list">{myTasks.map((task) => <TaskRowItem key={task.id} task={task} today={today} onOpen={(row) => setDetail({ taskId: row.id })} onDone={(row) => void done(row)} />)}</ul>
        : <div className="empty-state"><p>{mineFilter === "open" ? "کار بازی به شما سپرده نشده است." : "موردی در این فیلتر نیست."}</p><button type="button" className="secondary" onClick={() => openCreate({})}>ثبت وظیفهٔ تازه</button></div>}
    </section>}
    {!project && tab === "projects" && overview && (overview.projects.length ? <div className="pj-grid">{overview.projects.map((row) => <article key={row.id} className="panel pj-card">
      <div className="pj-top"><h3><button type="button" className="pj-open" onClick={() => setProjectId(row.id)}>{row.title}</button></h3>{row.unreadCount > 0 && <i className="nav-badge" aria-label={`${num(row.unreadCount)} رویداد تازه`}>{num(row.unreadCount)}</i>}
        {row.chatUnread > 0 && <button type="button" className="pj-chat-unread" onClick={() => { setProjectId(row.id); setLayout("chat"); }} aria-label={`${num(row.chatUnread)} پیام تازه در گروه پروژهٔ ${row.title}`}><Icon name="chat" />{num(row.chatUnread)}</button>}</div>
      <p className="dept">مسئول: {row.ownerName || "—"}{row.dueDate ? ` · پایان ${displayTaskDate(row.dueDate)}` : ""}</p>
      <div className="pj-bar" role="progressbar" aria-valuenow={row.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`پیشرفت ${row.title}`}><i style={{ inlineSize: `${row.progress}%` }} /></div>
      <div className="pj-stats"><div><b>{num(row.totalTasks)}</b>وظیفه</div><div><b>{num(row.doneTasks)}</b>انجام‌شده</div><div className={row.overdueTasks ? "r" : ""}><b>{num(row.overdueTasks)}</b>عقب‌افتاده</div><div><b>{num(row.progress)}٪</b>پیشرفت</div></div>
      <div className="pj-foot"><span className="pj-avatars">{row.members.slice(0, 5).map((member) => <span key={member.userId} className="avatar-dot" title={member.name}>{initial(member.name)}</span>)}</span><span>{num(row.members.length)} عضو</span></div>
    </article>)}</div> : <div className="panel empty-state"><p>هنوز پروژه‌ای ندارید. پروژه کارهای مرتبط را با زنجیرهٔ ارجاع مشترک کنار هم نگه می‌دارد.</p><button className="primary" type="button" onClick={() => { loadDirectory(); setProjectDialog({}); }}>ساخت پروژه</button></div>)}
    <p className="sr-only" role="status" aria-live="polite">{moveMessage}</p>
    {doneNode}
    {detail && <ReportDirectory.Provider value={{directory, selfId:currentUser.id, load:loadDirectory}}><TaskDetailDrawer key={detail.taskId+':'+(detail.reportId||'')} taskId={detail.taskId} focusReportId={detail.reportId} today={today} directory={directory} loadDirectory={loadDirectory} onClose={() => setDetail(null)} onChanged={changed} onOpenConversation={onOpenConversation} /></ReportDirectory.Provider>}
    {createTask && overview && <CreateTaskDialog today={today} projects={overview.projects} directory={directory} preset={createTask} onClose={() => setCreateTask(null)} onCreated={(taskId) => { setCreateTask(null); changed(); setDetail({ taskId }); }} />}
    {projectDialog && <ProjectDialog today={today} directory={directory} project={projectDialog.project} currentUserId={currentUser.id} onClose={() => setProjectDialog(null)} onSaved={(id) => { setProjectDialog(null); void refresh(); setProjectId(id); }} />}
  </div>;
}
