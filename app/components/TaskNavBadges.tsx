"use client";
import { useEffect, useRef, useState } from "react";
import { faDigits } from "../lib/task-dates.mjs";

export type TaskNavCounters = { open: number; overdue: number; messages: number };

/** Polls the light-weight counters scope; refreshes when the view changes or the tab becomes visible. */
export function useTaskNavCounters(enabled: boolean, view: string): TaskNavCounters | null {
  const [counters, setCounters] = useState<TaskNavCounters | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    if (!enabled) { setCounters(null); return; }
    const ticket = ++generation.current;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/tasks?scope=counters", { credentials: "same-origin" });
        if (!response.ok) return;
        const data = await response.json() as { counters?: Partial<TaskNavCounters> & { unreadTaskMessages?: number } };
        if (ticket === generation.current && data.counters) setCounters({ open: Number(data.counters.open || 0), overdue: Number(data.counters.overdue || 0), messages: Number(data.counters.unreadTaskMessages || 0) });
      } catch { /* badges are best-effort; the tasks page shows the real error */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    const onVisible = () => void load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("bpa:tasks-changed", onVisible);
    // Reading a task or «گروه پروژه» room clears its unread messages from the badge.
    window.addEventListener("bpa:chat-read", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("bpa:tasks-changed", onVisible); window.removeEventListener("bpa:chat-read", onVisible); };
  }, [enabled, view]);
  return counters;
}

export function TaskNavBadges({ counters, compact = false }: { counters: TaskNavCounters | null; compact?: boolean }) {
  if (!counters || (!counters.open && !counters.overdue && !counters.messages)) return null;
  const label = [counters.open ? `${faDigits(counters.open)} وظیفهٔ باز` : "", counters.overdue ? `${faDigits(counters.overdue)} عقب‌افتاده` : "",
    counters.messages ? `${faDigits(counters.messages)} پیام خوانده‌نشده در گفت‌وگوی وظایف و گروه‌های پروژه` : ""].filter(Boolean).join("، ");
  if (compact) return <i className={`nav-badge ${counters.overdue ? "bad" : counters.open ? "ok" : "msg"}`} aria-label={label}>{faDigits(counters.overdue || counters.open || counters.messages)}</i>;
  return <span className="nav-badges" aria-label={label} role="img">
    {counters.open > 0 && <i className="nav-badge ok" aria-hidden="true">{faDigits(counters.open)}</i>}
    {counters.overdue > 0 && <i className="nav-badge bad" aria-hidden="true">{faDigits(counters.overdue)}</i>}
    {counters.messages > 0 && <i className="nav-badge msg" aria-hidden="true">{faDigits(counters.messages)}</i>}
  </span>;
}
