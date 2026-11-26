"use client";
// «دستیار BPA»: the pinned assistant conversation inside گفت‌وگو. It shows mention and
// reminder cards built from /api/tasks?scope=inbox; there is no separate notifications page.
import { useEffect, useRef, useState } from "react";
import { normalizeSelectSearch } from "../lib/select-search.mjs";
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
export type MentionDirectory = { users: { id: string; name: string; positionTitles?: string[] }[]; positions: { id: string; title: string; holders: { userId: string; name: string }[] }[] };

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
export function mentionOptions(directory: MentionDirectory, query: string, selfId: string, memberIds: Set<string> | null) {
  const q = normalizeSelectSearch(query);
  const eligible = (id: string) => id !== selfId && (!memberIds || memberIds.has(id));
  const positions = directory.positions.filter(row => normalizeSelectSearch(row.title).includes(q)).flatMap(row => {
    const holders = row.holders.filter(holder => eligible(holder.userId));
    return holders.length ? [{ kind: "position" as const, id: row.id, label: row.title, hint: holders.map(holder => holder.name).join("، ") }] : [];
  });
  const people = directory.users.filter(row => eligible(row.id) && (normalizeSelectSearch(row.name).includes(q) || row.positionTitles?.some(title => normalizeSelectSearch(title).includes(q))))
    .map(row => ({ kind: "user" as const, id: row.id, label: row.name, hint: row.positionTitles?.join("، ") ?? "" }));
  return [...positions, ...people];
}
export type MentionOption = ReturnType<typeof mentionOptions>[number];

/** Finds an «@query» that ends at the caret. */
export function activeMentionQuery(text: string, caret: number, tokens: MentionToken[], editingStart?: number) {
  const before = text.slice(0, caret);
  const start = Math.max(before.lastIndexOf("@"), before.lastIndexOf("＠"));
  if (start < 0 || (start > 0 && !/[\s،؛:!?؟(«]/u.test(before[start - 1]))) return null;
  const query = before.slice(start + 1);
  if (/[\r\n،؛؟!.,;:?]/.test(query)) return null;
  // Keep typing after a selection in the message, while allowing another @ to start a full name.
  if (start !== editingStart && tokens.some(token => query.startsWith(token.label + " "))) return null;
  return { start, query };
}

export function MentionPicker({ id = "chat-mention-options", options, active, onChoose, loading, roomOnly }: { id?: string; options: MentionOption[]; active: number; onChoose: (option: MentionOption) => void; loading: boolean; roomOnly: boolean }) {
  const firstPerson = options.findIndex((option) => option.kind === "user");
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const menu = list.current;
    const row = menu?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!menu || !row) return;
    const bottom = row.offsetTop + row.offsetHeight;
    if (row.offsetTop < menu.scrollTop) menu.scrollTop = row.offsetTop;
    else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
  }, [active]);
  return <ul ref={list} className="mpick chat-mention-picker" role="listbox" id={id} aria-label="منشن جایگاه یا همکار">
    {loading && !options.length && <li className="h" role="presentation">در حال دریافت چارت سازمانی…</li>}
    {!loading && !options.length && <li className="h" role="presentation">{roomOnly ? "عضو همخوانی در این گفت‌وگو پیدا نشد." : "موردی پیدا نشد."}</li>}
    {options.map((option, index) => <MentionRow key={option.kind + option.id} option={option} rowId={id==="chat-mention-options" ? "chat-mention-"+index : id+"-"+index} index={index} active={active}
      heading={index === 0 && option.kind === "position" ? (roomOnly ? "جایگاه‌های اعضای این گفت‌وگو" : "جایگاه‌ها (همهٔ دارندگان)") : index === firstPerson ? "افراد" : ""} onChoose={onChoose} />)}
  </ul>;
}
function MentionRow({ option, rowId, index, active, heading, onChoose }: { rowId: string; option: MentionOption; index: number; active: number; heading: string; onChoose: (option: MentionOption) => void }) {
  return <>
    {heading && <li className="h" role="presentation">{heading}</li>}
    <li id={rowId} role="option" aria-selected={index === active} className={`i${index === active ? " on" : ""}`} onMouseDown={event=>event.preventDefault()} onClick={()=>onChoose(option)} onKeyDown={event=>{if(event.key==="Enter" || event.key===" "){event.preventDefault();onChoose(option);}}}>
      <span className={option.kind === "position" ? "pb" : "avatar-dot"} aria-hidden="true">{option.kind === "position" ? "⌂" : option.label.slice(0, 1)}</span>
      <span><b>{option.label}</b>{option.hint && <small>{option.hint}</small>}</span>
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
          <button type="button" className="ok" disabled={busy === card.row.id} onClick={() => void act(card.row.id, { action: "reminder-act", reminderId: card.row.id, choice: "done" }, "انجام شد؛ وظیفه بسته شد.")}>انجام شد</button>
          <button type="button" className="secondary" disabled={busy === card.row.id} onClick={() => void act(card.row.id, { action: "reminder-act", reminderId: card.row.id, choice: "today" }, "تا پایان امروز یادآوری نمی‌شود.")}>امروز</button>
          <button type="button" className="secondary" disabled={busy === card.row.id} onClick={() => void act(card.row.id, { action: "reminder-act", reminderId: card.row.id, choice: "later" }, "فردا دوباره یادآوری می‌شود.")}>بعداً</button>
          <button type="button" className="ghost" onClick={() => onOpenTask(card.row.taskId)}>مشاهده وظیفه</button>
          <time className="tm" dateTime={card.row.createdAt}>{timestampToTehran(card.row.createdAt)}</time>
        </div>
      </article>)}
    </div>
  </>;
}
