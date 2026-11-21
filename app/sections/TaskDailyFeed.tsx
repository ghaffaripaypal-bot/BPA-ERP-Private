"use client";
// Read-only feed of task progress reports marked «افزودن به گزارش کار روزانه» for the report day.
// The author can copy the lines into the free-text body; nothing is changed automatically.
import { useEffect, useState } from "react";
import { faDigits } from "../lib/task-dates.mjs";

type Item = { id: string; taskId: string; taskTitle: string; body: string; progressPercent: number | null; createdAt: string };
const time = (iso: string) => { try { return new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" }).format(new Date(iso)); } catch { return ""; } };
export const taskFeedText = (items: Item[]) => items.map((item) => `• ${item.taskTitle}${item.progressPercent != null ? ` (${faDigits(item.progressPercent)}٪)` : ""}: ${item.body}`).join("\n");

export function TaskDailyFeed({ date, userId, onInsert }: { date: string; userId?: string; onInsert?: (text: string) => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setItems(null);
    const query = new URLSearchParams({ scope: "daily", date }); if (userId) query.set("userId", userId);
    fetch(`/api/tasks?${query}`, { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then((response) => response.ok ? response.json() : { items: [] }).then((data: { items?: Item[] }) => setItems(data.items || []))
      .catch(() => { if (!controller.signal.aborted) setItems([]); });
    return () => controller.abort();
  }, [date, userId]);
  if (!items?.length) return null;
  return <section className="dr-task-feed" aria-label="گزارش پیشرفت وظایف">
    <div className="dr-task-feed-head"><b>از وظایف امروز · {faDigits(items.length)} گزارش پیشرفت</b>{onInsert && <button type="button" className="secondary" onClick={() => onInsert(taskFeedText(items))}>افزودن به متن گزارش</button>}</div>
    <ul>{items.map((item) => <li key={item.id}><span className="dr-task-feed-title">{item.taskTitle}{item.progressPercent != null && <small> · {faDigits(item.progressPercent)}٪</small>}</span><p>{item.body}</p><time>{time(item.createdAt)}</time></li>)}</ul>
  </section>;
}
