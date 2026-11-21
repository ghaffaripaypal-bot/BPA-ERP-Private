"use client";
// «دستیار BPA»: the pinned assistant conversation inside گفت‌وگو. It shows mention and
// reminder cards built from /api/tasks?scope=inbox; there is no separate notifications page.
import { useState } from "react";
import { faDigits, timestampToTehran } from "../lib/task-dates.mjs";
import "../tasks.css";

export const ASSISTANT_CONVERSATION_ID = "assistant";

export type InboxMention = {
  id: string; source: "chat" | "task-report"; actorUserId: string; actorName: string; conversationId: string; messageId: string; taskId: string; reportId: string;
  viaPositionId: string; viaPositionTitle: string; excerpt: string; seen: boolean; createdAt: string; conversationTitle: string; conversationType: string; taskTitle: string;
};
export type InboxReminder = { id: string; taskId: string; kind: "due" | "overdue" | "escalation"; level: number; detail: string; status: string; createdAt: string; taskTitle: string; dueDate: string };
export type TaskInbox = { mentions: InboxMention[]; reminders: InboxReminder[]; unseenMentions: number; openReminders: number };
export type MentionToken = { kind: "user" | "position"; id: string; label: string };
export type MentionDirectory = { users: { id: string; name: string; roleTitle: string }[]; positions: { id: string; title: string; holders: { userId: string; name: string }[] }[] };

const num = (value: number) => faDigits(Number(value || 0).toLocaleString("en-US"));

export async function loadTaskInbox(): Promise<TaskInbox | null> {
  try {
    const response = await fetch("/api/tasks?scope=inbox", { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) return null;
    return await response.json() as TaskInbox;
  } catch { return null; }
}
export async function postTaskAction(payload: Record<string, unknown>) {
  const response = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(payload) });
  let data: { error?: string } = {};
  try { data = await response.json(); } catch { /* handled below */ }
  if (!response.ok) throw new Error(data.error || "درخواست انجام نشد.");
  return data;
}

/** Positions first (from the org chart), then people, matching the typed text after «@». */
export function mentionOptions(directory: MentionDirectory | null, query: string, selfId: string) {
  const q = query.trim();
  const positions = (directory?.positions || []).filter((row) => !q || row.title.includes(q)).slice(0, 6)
    .map((row) => ({ kind: "position" as const, id: row.id, label: row.title, hint: row.holders.map((holder) => holder.name).join("، ") || "بدون دارنده" }));
  const people = (directory?.users || []).filter((row) => row.id !== selfId && (!q || row.name.includes(q) || row.roleTitle.includes(q))).slice(0, 8)
    .map((row) => ({ kind: "user" as const, id: row.id, label: row.name, hint: row.roleTitle }));
  return [...positions, ...people];
}
export type MentionOption = ReturnType<typeof mentionOptions>[number];

/** Finds an «@query» that ends at the caret. */
export function activeMentionQuery(text: string, caret: number) {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^\s@]{0,30})$/.exec(before);
  return match ? { start: caret - match[2].length - 1, query: match[2] } : null;
}

export function MentionPicker({ options, active, onChoose, loading }: { options: MentionOption[]; active: number; onChoose: (option: MentionOption) => void; loading: boolean }) {
  const firstPerson = options.findIndex((option) => option.kind === "user");
  return <ul className="mpick chat-mention-picker" role="listbox" id="chat-mention-options" aria-label="منشن جایگاه یا همکار">
    {loading && !options.length && <li className="h" role="presentation">در حال دریافت چارت سازمانی…</li>}
    {!loading && !options.length && <li className="h" role="presentation">موردی پیدا نشد.</li>}
    {options.map((option, index) => <MentionRow key={option.kind + option.id} option={option} index={index} active={active}
      heading={index === 0 && option.kind === "position" ? "جایگاه‌ها (همهٔ دارندگان)" : index === firstPerson ? "افراد" : ""} onChoose={onChoose} />)}
  </ul>;
}
function MentionRow({ option, index, active, heading, onChoose }: { option: MentionOption; index: number; active: number; heading: string; onChoose: (option: MentionOption) => void }) {
  return <>
    {heading && <li className="h" role="presentation">{heading}</li>}
    <li id={`chat-mention-${index}`} role="option" aria-selected={index === active} className={`i${index === active ? " on" : ""}`} onMouseDown={(event) => { event.preventDefault(); onChoose(option); }}>
      <span className={option.kind === "position" ? "pb" : "avatar-dot"} aria-hidden="true">{option.kind === "position" ? "⌂" : option.label.slice(0, 1)}</span>
      <span><b>{option.label}</b><small>{option.hint}</small></span>
    </li>
  </>;
}

const REMINDER_TITLES: Record<InboxReminder["kind"], string> = { due: "یادآوری مهلت", overdue: "وظیفهٔ عقب‌افتاده", escalation: "ارجاع تأخیر" };

export function AssistantRoom({ inbox, onBack, onRefresh, onOpenMessage, onOpenTask }: {
  inbox: TaskInbox | null; onBack: () => void; onRefresh: () => Promise<void> | void;
  onOpenMessage: (mention: InboxMention) => void; onOpenTask: (taskId: string, reportId?: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "unseen">("unseen");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const mentions = (inbox?.mentions || []).filter((row) => filter === "all" || !row.seen);
  const reminders = inbox?.reminders || [];
  const cards = [...mentions.map((row) => ({ type: "mention" as const, at: row.createdAt, row })), ...reminders.map((row) => ({ type: "reminder" as const, at: row.createdAt, row }))]
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const act = async (key: string, payload: Record<string, unknown>, message: string) => {
    setBusy(key); setNotice(null);
    try { await postTaskAction(payload); setNotice({ text: message, error: false }); await onRefresh(); }
    catch (error) { setNotice({ text: error instanceof Error ? error.message : "انجام نشد.", error: true }); }
    finally { setBusy(""); }
  };
  const seen = (mention: InboxMention) => { if (!mention.seen) void postTaskAction({ action: "mentions-seen", mentionIds: [mention.id] }).then(() => onRefresh()).catch(() => undefined); };
  return <>
    <header className="chat-assistant-head">
      <button type="button" className="chat-mobile-back chat-icon-button" aria-label="بازگشت به فهرست گفت‌وگوها" onClick={onBack}>›</button>
      <div className="chat-room-person"><span className="bot-ico" aria-hidden="true">BPA</span><span><b>دستیار BPA</b><small>منشن‌ها و یادآوری‌های وظایف · {num(inbox?.unseenMentions || 0)} منشن دیده‌نشده</small></span></div>
      <div className="chat-assistant-filter" role="group" aria-label="فیلتر کارت‌ها">
        <button type="button" aria-pressed={filter === "unseen"} onClick={() => setFilter("unseen")}>دیده‌نشده</button>
        <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>همه</button>
      </div>
    </header>
    <div className="chat-messages chat-assistant-cards" role="region" aria-label="کارت‌های دستیار BPA" aria-busy={!inbox}>
      {notice && <p className={`chat-assistant-notice${notice.error ? " error" : ""}`} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
      {!inbox && <div className="chat-welcome" role="status"><b>در حال دریافت منشن‌ها و یادآوری‌ها…</b></div>}
      {inbox && !cards.length && <div className="chat-welcome"><b>{filter === "unseen" ? "همه‌چیز دیده شده است" : "هنوز منشن یا یادآوری‌ای ندارید"}</b><span>{filter === "unseen" ? "برای دیدن سوابق، «همه» را انتخاب کنید." : "وقتی کسی شما یا جایگاه‌تان را منشن کند، اینجا می‌آید."}</span></div>}
      {cards.map((card) => card.type === "mention" ? <article key={"m" + card.row.id} className={`mcard${card.row.seen ? " seen" : ""}`} aria-label={`منشن از ${card.row.actorName}`}>
        <div className="k"><span>منشن · {card.row.source === "chat" ? (card.row.conversationTitle || "گفت‌وگو") : `گزارش وظیفهٔ «${card.row.taskTitle}»`}</span>{!card.row.seen && <span className="new">تازه</span>}</div>
        <p><span className="who">{card.row.actorName}</span> {card.row.viaPositionTitle ? `جایگاه «${card.row.viaPositionTitle}» را` : "شما را"} منشن کرد.</p>
        {card.row.excerpt && <p className="q" dir="auto">{card.row.excerpt}</p>}
        <div className="acts">
          {card.row.source === "chat" && card.row.messageId && <button type="button" className="primary" onClick={() => { seen(card.row); onOpenMessage(card.row); }}>مشاهده پیام</button>}
          {card.row.taskId && <button type="button" className={card.row.source === "chat" ? "secondary" : "primary"} onClick={() => { seen(card.row); onOpenTask(card.row.taskId, card.row.reportId || undefined); }}>مشاهده وظیفه</button>}
          {!card.row.seen && <button type="button" className="ghost" onClick={() => seen(card.row)}>دیدم</button>}
          <time className="tm" dateTime={card.row.createdAt}>{timestampToTehran(card.row.createdAt)}</time>
        </div>
      </article> : <article key={"r" + card.row.id} className={`mcard reminder ${card.row.kind}`} aria-label={`${REMINDER_TITLES[card.row.kind]}: ${card.row.taskTitle}`}>
        <div className="k"><span>{REMINDER_TITLES[card.row.kind]}{card.row.kind === "escalation" ? ` · پلهٔ ${num(card.row.level)}` : ""}</span><span className="new">یادآوری</span></div>
        <p><b>{card.row.taskTitle}</b>{card.row.detail ? ` — ${card.row.detail}` : ""}</p>
        <div className="acts">
          <button type="button" className="ok" disabled={busy === card.row.id} onClick={() => void act(card.row.id, { action: "reminder-act", reminderId: card.row.id, choice: "done" }, card.row.kind === "escalation" ? "پیگیری ثبت شد." : "انجام شد.")}>انجام شد</button>
          <button type="button" className="secondary" disabled={busy === card.row.id} onClick={() => void act(card.row.id, { action: "reminder-act", reminderId: card.row.id, choice: "today" }, "تا پایان امروز یادآوری نمی‌شود.")}>امروز</button>
          <button type="button" className="secondary" disabled={busy === card.row.id} onClick={() => void act(card.row.id, { action: "reminder-act", reminderId: card.row.id, choice: "later" }, "فردا دوباره یادآوری می‌شود.")}>بعداً</button>
          <button type="button" className="ghost" onClick={() => onOpenTask(card.row.taskId)}>مشاهده وظیفه</button>
          <time className="tm" dateTime={card.row.createdAt}>{timestampToTehran(card.row.createdAt)}</time>
        </div>
      </article>)}
    </div>
  </>;
}
