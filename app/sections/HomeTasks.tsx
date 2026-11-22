"use client";
// Tasks inside the existing home «کارهای من»: counters, the first open tasks with one-tap done
// (+ undo) and a link to the assistant inbox. Loaded lazily so the dashboard bundle stays small.
import { useCallback, useEffect, useState } from "react";
import { TaskRowItem, useTaskDone, type TaskCounters, type TaskRow } from "./TasksView";
import { faDigits } from "../lib/task-dates.mjs";
import "../tasks.css";

type Home = { counters: TaskCounters; tasks: TaskRow[]; totalOpen: number; today: string };
const num = (value: number) => faDigits(Number(value || 0).toLocaleString("en-US"));

export default function HomeTasks({ onOpenTask, onOpenTasks, onOpenAssistant }: { onOpenTask: (taskId: string) => void; onOpenTasks: () => void; onOpenAssistant: () => void }) {
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/tasks?scope=home", { cache: "no-store", credentials: "same-origin" });
      const data = await response.json().catch(() => ({})) as Home & { error?: string };
      if (!response.ok) throw new Error(data.error || "دریافت وظایف انجام نشد.");
      // Ignore anything that is not a tasks payload (old server, proxy page, test double) instead of crashing «کارهای من».
      if (!data || typeof data.counters !== "object" || !data.counters || !Array.isArray(data.tasks)) { setHome(null); setError("hidden"); return; }
      setHome(data); setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "دریافت وظایف انجام نشد."); }
  }, []);
  const changed = useCallback(() => { void load(); window.dispatchEvent(new Event("bpa:tasks-changed")); }, [load]);
  const { done, node } = useTaskDone(changed);
  useEffect(() => { void load(); const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60000); return () => window.clearInterval(timer); }, [load]);
  if (error === "hidden" && !home) return null;
  if (error && !home) return <div className="role-home-tasks-block" role="alert"><p className="field-error">{error}</p><button type="button" className="secondary" onClick={() => void load()}>تلاش دوباره</button></div>;
  if (!home) return <div className="role-home-tasks-block" role="status" aria-label="در حال دریافت وظایف"><p className="muted">در حال دریافت وظایف…</p></div>;
  const c = home.counters;
  return <div className="role-home-tasks-block" aria-label="وظایف من">
    <div className="nt-strip" role="group" aria-label="شمارندهٔ وظایف">
      <button type="button" className="today" onClick={onOpenTasks}><i aria-hidden="true">◷</i><span><b>{num(c.dueToday)}</b>سررسید امروز</span></button>
      <button type="button" className={c.overdue ? "late" : ""} onClick={onOpenTasks}><i aria-hidden="true">!</i><span><b>{num(c.overdue)}</b>وظیفهٔ عقب‌افتاده<small>{c.escalatedToMe ? `${num(c.escalatedToMe)} مورد به شما ارجاع شده` : ""}</small></span></button>
      <button type="button" className="follow" onClick={onOpenTasks}><i aria-hidden="true">◎</i><span><b>{num(c.following)}</b>در پیگیری من<small>{c.waiting ? `${num(c.waiting)} منتظر دیگران` : ""}</small></span></button>
      <button type="button" className="ment" onClick={onOpenAssistant}><i aria-hidden="true">@</i><span><b>{num(c.unseenMentions + c.openReminders)}</b>منشن و یادآوری<small>در «دستیار BPA»</small></span></button>
    </div>
    {home.tasks.length > 0 && <>
      <h3 className="role-home-tasks-title">وظایف من <span className="nav-badge ok">{num(home.totalOpen)}</span></h3>
      <ul className="task-list">{home.tasks.map((task) => <TaskRowItem key={task.id} task={task} today={home.today} onOpen={(row) => onOpenTask(row.id)} onDone={(row) => void done(row)} />)}</ul>
      {home.totalOpen > home.tasks.length && <button type="button" className="role-home-more" onClick={onOpenTasks}>همهٔ وظایف · {num(home.totalOpen)}</button>}
    </>}
    {node}
  </div>;
}
