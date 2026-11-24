"use client";
import {registerDraftCommit,markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm,useDraftState,useDraftActions} from "../components/FormDraft";
import {formatEventTime} from '../lib/locale-format.mjs';
import {reportInstantIso} from '../lib/report-time.mjs';

import './chat-minimal.css';
import { ASSISTANT_CONVERSATION_ID, AssistantRoom, MentionPicker, activeMentionQuery, loadTaskInbox, mentionOptions, type InboxMention, type MentionDirectory, type MentionOption, type MentionToken, type TaskInbox } from './chat-assistant';

import { containDialogFocus } from "../lib/dialog-focus.mjs";
import { mergeChatMessages } from "../lib/chat-message-page.mjs";
import { CSSProperties, FormEvent, Fragment, ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

type FactoryUser = {
  id: string;
  displayName: string;
  roleTitle: string;
  avatarKey?: string;
};

type ChatMode = "direct" | "group" | "channel" | "task";
// Project rooms («گروه پروژه») live under the «وظایف» tab next to task rooms.
const modeOf = (type: ChatConversation["type"]): ChatMode => type === "project" ? "task" : type;
type ChatMember = { userId: string; displayName: string; roleTitle: string; role: string; lastSeenAt: string; avatarKey?: string };
type ChatConversation = { id: string; type: ChatMode | "project"; title: string; description: string; currentRole: string; lastMessage: string; lastSender: string; unreadCount: number; updatedAt: string; members: ChatMember[] };
type ChatMessage = { id: string; conversationId: string; senderUserId: string; senderName: string; body: string; attachmentName: string; attachmentType: string; attachmentData: string; editedAt: string; deletedAt: string; createdAt: string };
type MessageCursor = { createdAt: string; id: string };

type ActionDialogOptions = {
  draftId?:string;
  title: string;
  description?: string;
  confirmLabel?: string;
  tone?: "default" | "danger";
  fields?: Array<{ name: string; label: string; value?: string; type?: "text" | "textarea"; required?: boolean }>;
};

const formatNumber = (value: number) => new Intl.NumberFormat("fa-IR").format(value || 0);
const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;

async function chatResponse<T>(response: Response): Promise<T & { error?: string }> {
  try {
    return await response.json() as T & { error?: string };
  } catch {
    return { error: response.ok ? "پاسخ گفت‌وگو قابل خواندن نیست." : "سرویس گفت‌وگو موقتاً پاسخ نمی‌دهد." } as T & { error?: string };
  }
}

function normalizeJalaliDate(value:string){return value?formatEventTime(value):'—';}

async function uploadPrivateAttachment(file: File, kind: "chat", conversationId: string) {
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error("حجم پیوست حداکثر ۵۰ مگابایت است.");
  const params = new URLSearchParams({ kind, conversationId });
  const response = await fetch(`/api/files?${params.toString()}`, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
    body: file,
  });
  const data = await response.json() as { attachment?: { name: string; type: string; data: string }; error?: string };
  if (!response.ok || !data.attachment) throw new Error(data.error || "بارگذاری فایل انجام نشد.");
  return data.attachment;
}

type IconName = "chat" | "plus" | "search" | "back" | "file" | "send" | "more" | "close";
function ChatIcon({name}: {name: IconName}) {
  const paths: Record<IconName,string> = {chat:"M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 3V11.5a10 10 0 0 1 20 0Z",plus:"M12 5v14M5 12h14",search:"M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",back:"m9 5 7 7-7 7",file:"M21 11.5l-8.5 8.5a6 6 0 0 1-8.5-8.5L13 3a4 4 0 0 1 5.7 5.7L10 17a2 2 0 0 1-2.8-2.8L15 6.5",send:"m21 3-7 18-4-7-7-4 18-7ZM10 14l11-11",more:"M5 12h.01M12 12h.01M19 12h.01",close:"m6 6 12 12M6 18 18 6"};
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
function messageDate(value: string) {
  const instant=reportInstantIso(value);const date=new Date(instant||NaN);
  return Number.isNaN(date.getTime()) ? null : date;
}
const chatDay = (value: string) => {const date=messageDate(value);return date ? new Intl.DateTimeFormat("fa-IR-u-ca-persian",{day:"numeric",month:"long",year:"numeric",timeZone:"Asia/Tehran"}).format(date) : "تاریخ نامشخص";};
const chatTime = (value: string) => {const date=messageDate(value);return date ? new Intl.DateTimeFormat("fa-IR",{hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Asia/Tehran"}).format(date) : "";};
function MessageText({body}: {body:string}) {
  return <p dir="auto">{body.split(/(https?:\/\/[^\s<>]+)/g).map((part,index)=>/^https?:\/\//.test(part) ? <a key={index} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part)}</p>;
}

function UserAvatar({ name, avatarKey, large = false }: { name: string; avatarKey?: string; large?: boolean }) {
  const colors=[["#f5e0cf","#95502b"],["#e7e4df","#625d55"],["#f5eadb","#8b663c"],["#eee9e2","#716151"],["#fae8dc","#a1532d"]];
  const [background,color]=colors[Array.from(name).reduce((sum,letter)=>sum+(letter.codePointAt(0)||0),0)%colors.length];
  return <span className={`user-avatar ${large ? "large" : ""}`} style={{background,color}}>{avatarKey ? <img src={`/api/files?key=${encodeURIComponent(avatarKey)}`} alt={`عکس ${name}`} /> : name.replace(/^(خانم|آقای)\s+/, "").slice(0, 1)}</span>;
}

function ActionDialog({ options, onCancel, onConfirm }: { options: ActionDialogOptions; onCancel: () => void; onConfirm: (values: Record<string, string>) => void }) {
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const releaseFocus = containDialogFocus(formRef.current);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => formRef.current?.querySelector<HTMLElement>("textarea, input, button")?.focus(), 40);
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onCancel(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", closeOnEscape);
      document.body.style.overflow = previousOverflow;
      releaseFocus();
    };
  }, [onCancel]);

  const draftActions=useDraftActions(options.draftId||`chat-action:${options.title}`);
  return <div className="action-dialog-backdrop" role="presentation">
    <DraftForm draftId={options.draftId||`chat-action:${options.title}`} ref={formRef} className={`action-dialog ${options.tone === "danger" ? "danger" : ""}`} role="dialog" aria-modal="true" aria-labelledby="chat-dialog-title" onSubmit={(event) => {
      event.preventDefault();
      const values=Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string,string>;registerDraftCommit(values,draftActions.commit);onConfirm(values);
    }}>
      <div className="action-dialog-head"><div><span>{options.tone === "danger" ? "!" : "✓"}</span><div><h2 id="chat-dialog-title">{options.title}</h2>{options.description && <p>{options.description}</p>}</div></div><button type="button" className="action-dialog-close" aria-label="بستن" onClick={onCancel}>×</button></div>
      {options.fields?.length ? <div className="action-dialog-fields">{options.fields.map((field) => <label key={field.name}>{field.label}{field.type === "textarea" ? <textarea name={field.name} defaultValue={field.value} required={field.required} /> : <input name={field.name} defaultValue={field.value} required={field.required} />}</label>)}</div> : null}
      <div className="action-dialog-actions"><button type="button" className="secondary" onClick={onCancel}>انصراف</button><button type="submit" className={options.tone === "danger" ? "dialog-danger-action" : "primary"}>{options.confirmLabel || "تأیید و ادامه"}</button></div>
    </DraftForm>
  </div>;
}

function useActionDialog() {
  const [options, setOptions] = useState<ActionDialogOptions | null>(null);
  const resolver = useRef<((value: Record<string, string> | null) => void) | null>(null);
  const close = useCallback((value: Record<string, string> | null) => {
    resolver.current?.(value);
    resolver.current = null;
    setOptions(null);
  }, []);
  const openDialog = useCallback((nextOptions: ActionDialogOptions) => new Promise<Record<string, string> | null>((resolve) => {
    resolver.current?.(null);
    resolver.current = resolve;
    setOptions(nextOptions);
  }), []);
  const dialogNode: ReactNode = options ? <ActionDialog options={options} onCancel={() => close(null)} onConfirm={close} /> : null;
  return { openDialog, dialogNode };
}

export default function ChatView({ currentUser, users, initialMode,initialConversationId,initialMessageId,focusToken,tasksEnabled=false,onOpenTask,onOpenTasks,embeddedConversationId,onOpenProject }: { currentUser: FactoryUser; users: FactoryUser[]; initialMode: ChatMode;initialConversationId?:string;initialMessageId?:string;focusToken?:number;tasksEnabled?:boolean;onOpenTask?:(taskId:string,reportId?:string)=>void;onOpenTasks?:()=>void;
  /** Room-only mode: the same «گفت‌وگو» room embedded elsewhere (e.g. «گروه پروژه» inside a project). */
  embeddedConversationId?:string;onOpenProject?:(projectId:string)=>void }) {
  const embedded = Boolean(embeddedConversationId);
  const { openDialog, dialogNode } = useActionDialog();
  const workspace=useRef<HTMLElement>(null),[workspaceHeight,setWorkspaceHeight]=useState(600);
  useLayoutEffect(()=>{const resize=()=>{const panel=workspace.current?.querySelector('.chat-layout');if(panel)setWorkspaceHeight(Math.max(220,window.innerHeight-panel.getBoundingClientRect().top-(window.innerWidth<=760?84:16)));};resize();window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);},[]);


  const [mode, setMode] = useState<ChatMode>(initialMode);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const appliedFocus=useRef('');
  useEffect(()=>{
    const token=`${initialConversationId||''}:${focusToken||0}`;
    if(!initialConversationId||appliedFocus.current===token)return;
    // eslint-disable-next-line react-hooks/immutability -- same deferred handler as below
    if(initialConversationId===ASSISTANT_CONVERSATION_ID){appliedFocus.current=token;setSelectedId(ASSISTANT_CONVERSATION_ID);setMobileRoomOpen(true);return;}
    const conversation=conversations.find(row=>row.id===initialConversationId);
    if(!conversation)return;
    // eslint-disable-next-line react-hooks/immutability -- false positive: handler runs after render and only touches a later-declared setter/DOM node, no render-time mutation
    appliedFocus.current=token;setMode(modeOf(conversation.type));setSelectedId(conversation.id);setMobileRoomOpen(true);
  },[initialConversationId,focusToken,conversations]);
  const [availableUsers, setAvailableUsers] = useState<FactoryUser[]>(users);
  const [selectedId, setSelectedId] = useState(embeddedConversationId || "");
  useEffect(() => { if (embeddedConversationId) setSelectedId(embeddedConversationId); }, [embeddedConversationId]);
  const [mobileRoomOpen, setMobileRoomOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messageLoading, setMessageLoading] = useState(false);
  const [messageSearch, setMessageSearch] = useState("");
  const [showMessageSearch, setShowMessageSearch] = useState(false);
  const [roomViewport, setRoomViewport] = useState({top:0,height:0});
  const createPanelRef = useRef<HTMLElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [nextCursor, setNextCursor] = useState<MessageCursor | null | undefined>(undefined);
  const [olderLoading, setOlderLoading] = useState(false);
  const [olderError, setOlderError] = useState("");
  const [draft,setDraft]=useDraftState(`chat-compose:${selectedId}`,'body','');
  const composeDraft=useDraftActions(`chat-compose:${selectedId}`),spaceDraft=useDraftActions('chat-create');
  const [search, setSearch] = useState("");
  const [unreadOnly,setUnreadOnly]=useState(false);
  const [mentionsOnly,setMentionsOnly]=useState(false);
  const [inbox,setInbox]=useState<TaskInbox|null>(null);
  const [jump,setJump]=useState<{conversationId:string;messageId:string;attempts:number}|null>(null);
  const [highlightId,setHighlightId]=useState("");
  const appliedMessageFocus=useRef('');
  useEffect(()=>{
    if(!initialMessageId||!initialConversationId||selectedId!==initialConversationId)return;
    const token=[initialConversationId,initialMessageId,focusToken].join(':');
    if(appliedMessageFocus.current===token)return;
    appliedMessageFocus.current=token;
    setJump({conversationId:initialConversationId,messageId:initialMessageId,attempts:0});
  },[initialConversationId,initialMessageId,focusToken,selectedId]);
  const [jumpNotice,setJumpNotice]=useState("");
  const [cameFromAssistant,setCameFromAssistant]=useState(false);
  const [mentionQuery,setMentionQuery]=useState<{start:number;query:string}|null>(null);
  const [mentionActive,setMentionActive]=useState(0);
  const [mentionTokens,setMentionTokens]=useDraftState<MentionToken[]>(`chat-compose:${selectedId}`, "mentions", []);
  const [mentionDirectory,setMentionDirectory]=useState<MentionDirectory|null>(null);
  const [directoryLoading,setDirectoryLoading]=useState(false);
  const directoryRequested=useRef(false);
  const [showCreate, setShowCreate] = useState(false);
  const [directSearch, setDirectSearch] = useState("");
  const [spaceTitle, setSpaceTitle] = useDraftState('chat-create', "spaceTitle", "");
  const [spaceDescription, setSpaceDescription] = useDraftState('chat-create', "spaceDescription", "");
  const [selectedMembers, setSelectedMembers] = useDraftState<string[]>('chat-create', "selectedMembers", []);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  type Attachment = { name: string; type: string; data: string };
  const [attachment,setAttachment]=useDraftState<Attachment|null>(`chat-compose:${selectedId}`,'attachment',null);
  const pendingSend=useRef<{conversationId:string;bodyChanged:boolean}|null>(null);
  const changeMessageBody=(value:string)=>{
    if(pendingSend.current?.conversationId===selectedId)pendingSend.current.bodyChanged=true;
    setDraft(value);
  };
  const activeConversation = useRef(selectedId);
  // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
  activeConversation.current = selectedId;
  const messageRequest = useRef(0);
  const roomGeneration = useRef(0);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const restoreOlderScroll = useRef<{ height: number; top: number } | null>(null);
  const scrollToLatest = useRef(false);
  const [lastSeenClock, setLastSeenClock] = useState(0);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const directSearchScrollY = useRef(0);
  const labels: Record<ChatMode, string> = { direct: "چت شخصی", group: "گروه‌ها", channel: "کانال‌ها", task: "وظایف" };
  const mentionedConversations = new Set((inbox?.mentions||[]).filter(row=>!row.seen&&row.conversationId).map(row=>row.conversationId));
  const filtered = conversations.filter((item) => (mentionsOnly ? mentionedConversations.has(item.id) : modeOf(item.type) === mode) && (!unreadOnly || Number(item.unreadCount)>0) && (!search.trim() || conversationTitle(item).includes(search.trim())));
  const modes: ChatMode[] = tasksEnabled || conversations.some(item=>modeOf(item.type)==="task") ? ["direct","group","channel","task"] : ["direct","group","channel"];
  const assistantSelected = selectedId === ASSISTANT_CONVERSATION_ID;
  const assistantBadge = (inbox?.unseenMentions||0) + (inbox?.openReminders||0);
  const selected = conversations.find((item) => item.id === selectedId);
  const roomOnly = selected?.type !== "task" && selected?.type !== "project";
  const options: MentionOption[] = mentionQuery && selected ? mentionOptions(
    (tasksEnabled && mentionDirectory) || { users: availableUsers.map(user => ({id:user.id,name:user.displayName,roleTitle:user.roleTitle})), positions: [] },
    mentionQuery.query, currentUser.id, roomOnly ? new Set(selected.members.map(member => member.userId)) : null,
  ) : [];
  const normalizedDirectSearch = directSearch.trim().replace(/\s+/g, " ").toLocaleLowerCase("fa-IR");
  const directCandidates = availableUsers.filter((user) => user.id !== currentUser.id && (
    !normalizedDirectSearch || `${user.displayName} ${user.roleTitle}`.toLocaleLowerCase("fa-IR").includes(normalizedDirectSearch)
  ));

  function conversationTitle(item: ChatConversation) {
    if (item.type !== "direct") return item.title;
    return item.members.find((member) => member.userId !== currentUser.id)?.displayName || "گفت‌وگوی شخصی";
  }
  function conversationAvatarKey(item: ChatConversation) {
    if (item.type !== "direct") return undefined;
    return item.members.find((member) => member.userId !== currentUser.id)?.avatarKey;
  }
  function directLastSeen(item: ChatConversation) {
    const person = item.members.find((member) => member.userId !== currentUser.id);
    if (!person?.lastSeenAt) return "آخرین بازدید ثبت نشده";
    const seenAt = new Date(person.lastSeenAt.includes("T") ? person.lastSeenAt : `${person.lastSeenAt.replace(" ", "T")}Z`);
    const minutes = Math.max(0, Math.floor(((lastSeenClock || seenAt.getTime()) - seenAt.getTime()) / 60000));
    if (minutes < 2) return "آنلاین";
    if (minutes < 60) return `${formatNumber(minutes)} دقیقه پیش اینجا بود`;
    if (minutes < 1440) return `${formatNumber(Math.floor(minutes / 60))} ساعت پیش اینجا بود`;
    return `آخرین بازدید: ${normalizeJalaliDate(person.lastSeenAt)}`;
  }

  const listRequest = useRef(0);
  const loadList = useCallback(async () => {
    const requestId = ++listRequest.current;
    const response = await fetch("/api/chat", { cache: "no-store" });
    const data = await chatResponse<{ conversations?: ChatConversation[]; users?: FactoryUser[] }>(response);
    if (requestId !== listRequest.current) return;
    if (!response.ok || !Array.isArray(data.conversations)) { setError(data.error || "دریافت گفت‌وگوها انجام نشد."); return; }
    setConversations(data.conversations || []);
    setAvailableUsers(data.users || users);
  }, [users]);

  useEffect(() => {
    const updateClock = () => setLastSeenClock(new Date().getTime());
    updateClock();
    const timer = window.setInterval(updateClock, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadMessages = useCallback(async (conversationId: string, quiet = false) => {
    if (!conversationId) { setMessages([]); return; }
    const requestId = ++messageRequest.current;
    if (!quiet) setMessageLoading(true);
    try {
    const response = await fetch(`/api/chat?conversationId=${encodeURIComponent(conversationId)}`, { cache: "no-store" });
    const data = await chatResponse<{ messages?: ChatMessage[]; nextCursor?: MessageCursor | null }>(response);
    if (activeConversation.current !== conversationId || requestId !== messageRequest.current) return;
    if (!response.ok) { if (!quiet) setError(data.error || "دریافت پیام‌ها انجام نشد."); return; }
    setMessages(current => mergeChatMessages(current.filter(message => message.conversationId === conversationId), data.messages || []));
    setNextCursor(current => current === undefined ? data.nextCursor ?? null : current);
    } catch { if (!quiet && activeConversation.current === conversationId) setError("ارتباط با گفت‌وگو برقرار نشد؛ دوباره تلاش کنید."); }
    finally { if (activeConversation.current === conversationId && requestId === messageRequest.current) setMessageLoading(false); }
  }, [loadList]);

  const loadOlderMessages = async (pageSize = 50) => {
    if (!selectedId || !nextCursor || olderLoading) return;
    const conversationId = selectedId;
    const generation = roomGeneration.current;
    setOlderLoading(true);
    setOlderError("");
    try {
      const query = new URLSearchParams({ conversationId, beforeAt: nextCursor.createdAt, beforeId: nextCursor.id, ...(pageSize !== 50 ? { limit: String(pageSize) } : {}) });
      const response = await fetch(`/api/chat?${query.toString()}`, { cache: "no-store" });
      const data = await chatResponse<{ messages?: ChatMessage[]; nextCursor?: MessageCursor | null }>(response);
      if (roomGeneration.current !== generation || activeConversation.current !== conversationId) return;
      if (!response.ok) throw new Error(data.error || "دریافت پیام‌های قدیمی انجام نشد.");
      const container = messagesContainerRef.current;
      if (container) restoreOlderScroll.current = { height: container.scrollHeight, top: container.scrollTop };
      setMessages(current => mergeChatMessages(current.filter(message => message.conversationId === conversationId), data.messages || []));
      setNextCursor(data.nextCursor ?? null);
    } catch (loadError) {
      if (roomGeneration.current === generation && activeConversation.current === conversationId)
        setOlderError(loadError instanceof Error ? loadError.message : "دریافت پیام‌های قدیمی انجام نشد.");
    } finally {
      if (roomGeneration.current === generation) setOlderLoading(false);
    }
  };
  useLayoutEffect(() => {
    const container = messagesContainerRef.current;
    if (!container || !messages.length) return;
    if (restoreOlderScroll.current) {
      const { height, top } = restoreOlderScroll.current;
      container.scrollTop = top + container.scrollHeight - height;
      restoreOlderScroll.current = null;
    } else if (scrollToLatest.current) {
      container.scrollTop = container.scrollHeight;
      scrollToLatest.current = false;
    }
  }, [messages]);

  useEffect(() => { setMode(initialMode); if (!embedded) setSelectedId(""); setMobileRoomOpen(false); setShowCreate(false); }, [initialMode, embedded]);
  useEffect(() => {
    if (!showCreate || mode !== "direct") return;
    const input = document.querySelector<HTMLInputElement>(".chat-direct-picker input");
    if (!input) return;
    let restoreTimer = 0;
    const remember = () => { directSearchScrollY.current = window.scrollY; };
    const restore = () => {
      window.clearTimeout(restoreTimer);
      restoreTimer = window.setTimeout(() => window.scrollTo({ top: directSearchScrollY.current, behavior: "auto" }), 0);
    };
    input.addEventListener("pointerdown", remember, { passive: true });
    input.addEventListener("focus", restore);
    return () => {
      window.clearTimeout(restoreTimer);
      input.removeEventListener("pointerdown", remember);
      input.removeEventListener("focus", restore);
    };
  }, [mode, showCreate]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void loadList().catch(() => setError("دریافت فهرست گفت‌وگوها انجام نشد.")); };
    refresh();
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [loadList]);
  const refreshInbox = useCallback(async () => { if (!tasksEnabled) return; const next = await loadTaskInbox(); if (next) setInbox(next); }, [tasksEnabled]);
  useEffect(() => {
    if (!tasksEnabled) return;
    const refresh = () => { if (document.visibilityState === "visible") void refreshInbox(); };
    refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [tasksEnabled, refreshInbox]);
  const ensureMentionDirectory = useCallback(() => {
    if (!tasksEnabled || directoryRequested.current) return;
    directoryRequested.current = true;
    setDirectoryLoading(true);
    void fetch("/api/tasks?scope=directory", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      setMentionDirectory(await response.json() as MentionDirectory);
    }).catch(() => { directoryRequested.current = false; }).finally(() => setDirectoryLoading(false));
  }, [tasksEnabled]);
  // Jump from a mention card to the exact message: keep loading older pages (large ones after the first few)
  // until it is on screen or the history ends; a hard cap only guards against a runaway loop.
  useEffect(() => {
    if (!jump || selectedId !== jump.conversationId || messageLoading || olderLoading) return;
    if (!messages.some(message => message.conversationId === jump.conversationId)) return;
    const target = messagesContainerRef.current?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(jump.messageId)}"]`);
    if (target) { target.scrollIntoView({ block: "center" }); setHighlightId(jump.messageId); setJump(null); return; }
    if (nextCursor && jump.attempts < 400) { setJump({ ...jump, attempts: jump.attempts + 1 }); void loadOlderMessages(jump.attempts < 3 ? 50 : 200); return; }
    setJumpNotice("این پیام در سوابق بارگذاری‌شده پیدا نشد؛ ممکن است حذف شده باشد.");
    setJump(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- loadOlderMessages is recreated each render; the state it reads is listed
  }, [jump, selectedId, messages, messageLoading, olderLoading, nextCursor]);
  useEffect(() => { if (!highlightId) return; const timer = window.setTimeout(() => setHighlightId(""), 6000); return () => window.clearTimeout(timer); }, [highlightId]);
  const openMention = (mention: InboxMention) => {
    const conversation = conversations.find(row => row.id === mention.conversationId);
    if (!conversation) { setJumpNotice("به این گفت‌وگو دیگر دسترسی ندارید."); return; }
    setMentionsOnly(false); setMode(modeOf(conversation.type)); setSelectedId(conversation.id); setMobileRoomOpen(true);
    setJumpNotice(""); setCameFromAssistant(true); setJump({ conversationId: conversation.id, messageId: mention.messageId, attempts: 0 });
  };
  const backToAssistant = () => { setCameFromAssistant(false); setHighlightId(""); setSelectedId(ASSISTANT_CONVERSATION_ID); setMobileRoomOpen(true); };
  const chooseMention = (option: MentionOption) => {
    const input = composerRef.current; if (!mentionQuery) return;
    const caret = input?.selectionStart ?? draft.length;
    const insert = `@${option.label} `;
    const next = draft.slice(0, mentionQuery.start) + insert + draft.slice(caret);
    changeMessageBody(next); setMentionQuery(null); setMentionActive(0);
    setMentionTokens(current => current.some(token => token.kind === option.kind && token.id === option.id) ? current : [...current, { kind: option.kind, id: option.id, label: option.label }]);
    window.requestAnimationFrame(() => { const position = mentionQuery.start + insert.length; input?.focus(); input?.setSelectionRange(position, position); });
  };
  useEffect(() => {
    if (!embedded && selectedId && selectedId !== ASSISTANT_CONVERSATION_ID && !conversations.some((item) => item.id === selectedId && (modeOf(item.type) === mode || mentionsOnly))) setSelectedId("");
  }, [conversations, mode, selectedId, mentionsOnly, embedded]);
  useEffect(() => {
    roomGeneration.current += 1;
    restoreOlderScroll.current = null;
    scrollToLatest.current = true;
    setMessages([]);
    setMessageSearch(""); setShowMessageSearch(false);
    setNextCursor(undefined);
    setOlderError("");
    setOlderLoading(false);
    if (!selectedId || selectedId === ASSISTANT_CONVERSATION_ID) return;
    void loadMessages(selectedId);
    const timer = window.setInterval(() => void loadMessages(selectedId, true), 5000);
    return () => window.clearInterval(timer);
  }, [loadMessages, selectedId]);
  useEffect(() => {
    if (!selectedId || !messages.length) return;
    const acknowledge = () => {
      if (document.visibilityState !== "visible" || (!embedded && window.innerWidth <= 760 && !mobileRoomOpen)) return;
      const lastMessage = messages.filter((message) => message.conversationId === selectedId).at(-1);
      if (!lastMessage) return;
      const lastMessageId = lastMessage.id;
      void fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "mark-read", conversationId: selectedId, lastMessageId }) })
        .then(response => { if (!response.ok) return; window.dispatchEvent(new CustomEvent("bpa:chat-read", { detail: { conversationId: selectedId } })); return loadList(); })
        .catch(() => {});
    };
    acknowledge();
    window.addEventListener("focus", acknowledge);
    document.addEventListener("visibilitychange", acknowledge);
    return () => { window.removeEventListener("focus", acknowledge); document.removeEventListener("visibilitychange", acknowledge); };
  }, [messages, selectedId, mobileRoomOpen, loadList, embedded]);
  useEffect(() => {
    const handleEnter = (event: KeyboardEvent) => {
      const target = event.target as HTMLTextAreaElement | null;
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !event.defaultPrevented && target?.closest(".chat-compose")) { event.preventDefault(); target.form?.requestSubmit(); }
    };
    document.addEventListener("keydown", handleEnter);
    return () => document.removeEventListener("keydown", handleEnter);
  }, []);

  useEffect(() => {
    if (!showCreate) return;
    const release = containDialogFocus(createPanelRef.current);
    const overflow=document.body.style.overflow; document.body.style.overflow="hidden";
    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")setShowCreate(false);};
    window.addEventListener("keydown",escape);
    return ()=>{release();document.body.style.overflow=overflow;window.removeEventListener("keydown",escape);};
  },[showCreate]);
  useLayoutEffect(() => {
    const input=composerRef.current;if(!input)return;
    input.style.height="auto";input.style.height=`${Math.min(input.scrollHeight+2,140)}px`;
  },[draft,selectedId]);
  useLayoutEffect(()=>{
    composerRef.current?.dispatchEvent(new CustomEvent('bpa:field-dirty',{
      bubbles:true,detail:Boolean(draft.trim()||attachment),
    }));
  },[draft,attachment,selectedId]);
  useEffect(() => {
    if (!mobileRoomOpen) return;
    const resize=()=>{
      if(window.innerWidth>760)return;
      const viewport=window.visualViewport;
      const top=Math.max(viewport?.offsetTop||0,document.querySelector("[data-chat-topbar],.topbar")?.getBoundingClientRect().bottom||0);
      setRoomViewport({top,height:Math.max(160,(viewport?.height||window.innerHeight)+(viewport?.offsetTop||0)-top)});
    };
    resize();window.addEventListener("resize",resize);window.visualViewport?.addEventListener("resize",resize);window.visualViewport?.addEventListener("scroll",resize);
    return ()=>{window.removeEventListener("resize",resize);window.visualViewport?.removeEventListener("resize",resize);window.visualViewport?.removeEventListener("scroll",resize);};
  },[mobileRoomOpen]);
  useEffect(()=>{
    const before=document.body.style.overflow;
    const lock=()=>{document.body.style.overflow=(mobileRoomOpen&&window.innerWidth<=760)?"hidden":before;};lock();
    const escape=(event:KeyboardEvent)=>{if(event.key!=="Escape"||event.defaultPrevented||document.querySelector("[role=dialog]"))return;if(mobileRoomOpen&&window.innerWidth<=760)setMobileRoomOpen(false);};
    window.addEventListener("keydown",escape);window.addEventListener("resize",lock);
    return()=>{document.body.style.overflow=before;window.removeEventListener("keydown",escape);window.removeEventListener("resize",lock);};
  },[mobileRoomOpen]);

  useEffect(() => {
    const dismissMenus=(event:PointerEvent)=>{
      const target=event.target as HTMLElement;
      if(target.closest(".action-dialog"))return;
      document.querySelectorAll<HTMLDetailsElement>(".chat-minimal .chat-actions-menu[open]").forEach(menu=>{if(!menu.contains(target))menu.open=false;});
    };
    document.addEventListener("pointerdown",dismissMenus);
    return ()=>document.removeEventListener("pointerdown",dismissMenus);
  },[]);

  const post = async (body: Record<string, unknown>) => {
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: body.action === "create-direct" ? AbortSignal.timeout(25000) : undefined });
      const data = await chatResponse<{ conversations?: ChatConversation[]; messages?: ChatMessage[]; conversationId?: string; mentionWarning?: string }>(response);
      if (!response.ok) throw new Error(data.error || "عملیات گفت‌وگو انجام نشد.");
      if (data.mentionWarning) setError(data.mentionWarning);
      if (body.action === "create-direct" && (!data.conversationId || !data.conversations?.some(room => room.id === data.conversationId && room.type === "direct"))) {
        throw new Error("گفت‌وگو باز نشد. دوباره تلاش کنید.");
      }
      if (data.conversations) {
        ++listRequest.current;
        setConversations(data.conversations);
      }
      if (data.messages && body.conversationId === activeConversation.current) {
        if (body.action === "send") scrollToLatest.current = true;
        setMessages(current => {
        const merged = mergeChatMessages(current, data.messages || []);
        if (body.action === "edit-message" || body.action === "delete-message")
          return merged.map(message => message.id === body.messageId && !data.messages?.some(saved => saved.id === message.id)
            ? { ...message, body: body.action === "delete-message" ? "" : String(body.body || ""),
                editedAt: body.action === "edit-message" ? new Date().toISOString() : message.editedAt,
                deletedAt: body.action === "delete-message" ? new Date().toISOString() : message.deletedAt }
            : message);
        return merged;
        });
      }
      if (data.conversationId) setSelectedId(data.conversationId);
      return true;
    } catch (postError) { setError(postError instanceof Error && postError.name === "TimeoutError" ? "پاسخ گفت‌وگو دیر رسید. دوباره تلاش کنید." : postError instanceof Error ? postError.message : "عملیات گفت‌وگو انجام نشد."); return false; }
    finally { setSaving(false); }
  };

  const chooseAttachment = async (file?: File) => {
    if (!file) return;
    if (!selectedId) { setError("ابتدا یک گفت‌وگو را انتخاب کنید."); return; }
    setUploadingAttachment(true); setError("");
    try { setAttachment(await uploadPrivateAttachment(file, "chat", selectedId)); }
    catch (uploadError) { setAttachment(null); if (attachmentInputRef.current) attachmentInputRef.current.value = ""; setError(uploadError instanceof Error ? uploadError.message : "بارگذاری فایل انجام نشد."); }
    finally { setUploadingAttachment(false); }
  };
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingSend.current || saving || uploadingAttachment || !selectedId || (!draft.trim() && !attachment)) return;
    const submission={conversationId:selectedId,bodyChanged:false};
    pendingSend.current=submission;
    const mentions = mentionTokens.filter(token => draft.includes(`@${token.label}`)).map(({ kind, id }) => ({ kind, id }));
    const saved=await post({ action: "send", conversationId: selectedId, body: draft, attachment, ...(mentions.length ? { mentions } : {}) });
    pendingSend.current=null;
    if(!saved)return;
    if(mentions.length)void refreshInbox();
    if(activeConversation.current!==selectedId){
      if(!submission.bodyChanged)composeDraft.commit();
      return;
    }
    if(!submission.bodyChanged){
      const form=composerRef.current?.form;
      if(form)markFormCommitted(form);else composeDraft.commit();
      setDraft(""); setMentionTokens([]); setMentionQuery(null);
    }
    setAttachment(null);
    const fileInput=attachmentInputRef.current;
    if(fileInput?.value){
      fileInput.value="";
      if(submission.bodyChanged)fileInput.dispatchEvent(new Event("change",{bubbles:true}));
    }
    await loadMessages(selectedId,true);
  };
  const createDirect = async (userId: string) => {
    if (!userId) return;
    if (await post({ action: "create-direct", otherUserId: userId })) {
      setDirectSearch("");
      setShowCreate(false); setMobileRoomOpen(true);
    }
  };
  const createSpace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await post({ action: "create-space", type: mode, title: spaceTitle, description: spaceDescription, memberUserIds: selectedMembers })) {
      spaceDraft.commit();setSpaceTitle(""); setSpaceDescription(""); setSelectedMembers([]); setShowCreate(false); setMobileRoomOpen(true);
    }
  };
  const editMessage = async (message: ChatMessage) => {
    const values = await openDialog({ draftId:`chat-message-edit:${message.id}`,title: "ویرایش پیام", description: "زمان و نام ویرایش‌کننده در سابقه پیام حفظ می‌شود.", confirmLabel: "ذخیره ویرایش", fields: [{ name: "body", label: "متن پیام", type: "textarea", value: message.body, required: true }] });
    if (!values?.body.trim()) return;
    if(await post({ action: "edit-message", conversationId: selectedId, messageId: message.id, body: values.body }))markFormCommitted(values);
  };
  const deleteMessage = async (message: ChatMessage) => {
    const confirmed = await openDialog({ title: "حذف پیام", description: "متن پیام از گفت‌وگو حذف می‌شود؛ نام کاربر و زمان حذف در سابقه می‌ماند.", confirmLabel: "حذف پیام", tone: "danger" });
    if (!confirmed) return;
    await post({ action: "delete-message", conversationId: selectedId, messageId: message.id });
  };

  const visibleMessages = messages.filter(message=>!messageSearch.trim() || `${message.body} ${message.attachmentName} ${message.senderName}`.toLocaleLowerCase("fa-IR").includes(messageSearch.trim().toLocaleLowerCase("fa-IR")));
  const readOnly = selected?.type === "channel" && !["owner","admin"].includes(selected.currentRole);
  const openRoom = (id:string) => {setSelectedId(id);setMobileRoomOpen(true);};
  return <section ref={workspace} className={`chat-page chat-minimal${embedded?" chat-embedded":""}`} style={{"--chat-workspace-height":`${workspaceHeight}px`,"--chat-room-top":`${roomViewport.top}px`,"--chat-room-height":`${roomViewport.height}px`} as CSSProperties}>
    {!embedded && <header className="chat-page-heading"><div><span className="chat-heading-icon"><ChatIcon name="chat" /></span><div><h1>گفت‌وگو</h1><p>پیام‌ها، فایل‌ها و هماهنگی‌های تیم، یک‌جا</p></div></div><div className="chat-heading-actions">{mode === "task" ? onOpenTasks && <button type="button" className="secondary chat-create-button" onClick={onOpenTasks}><span>وظایف و پروژه‌ها</span></button> : <button type="button" className="primary chat-create-button" onClick={()=>{setError("");setShowCreate(true);}}><ChatIcon name="plus" /><span>{mode === "direct" ? "گفت‌وگوی جدید" : mode === "group" ? "گروه جدید" : "کانال جدید"}</span></button>}</div></header>}
    {!embedded && showCreate && <div className="chat-create-backdrop" role="presentation" onClick={event=>{if(event.target===event.currentTarget)setShowCreate(false);}}><article ref={createPanelRef} className="panel chat-create-panel" role="dialog" aria-modal="true" aria-labelledby="chat-create-title"><header><h2 id="chat-create-title">{mode === "direct" ? "گفت‌وگوی جدید" : mode === "group" ? "گروه جدید" : "کانال جدید"}</h2><button type="button" className="chat-icon-button" aria-label="بستن گفت‌وگوی جدید" onClick={()=>setShowCreate(false)}><ChatIcon name="close" /></button></header>{error && <div className="form-error" role="alert">{error}</div>}{mode === "direct" && saving && <p role="status">در حال باز کردن گفت‌وگو…</p>}{mode === "direct" ? <div className="fields two"><div className="chat-direct-picker"><label>جست‌وجوی همکار<input type="search" value={directSearch} onChange={(event) => setDirectSearch(event.target.value)} placeholder="نام یا سمت همکار…" autoComplete="off" /></label><div className="chat-direct-results" role="listbox" aria-label="نتیجه جست‌وجوی همکار">{directCandidates.length ? directCandidates.map((user) => <button type="button" role="option" aria-selected="false" key={user.id} onClick={() => void createDirect(user.id)} disabled={saving}><UserAvatar name={user.displayName} avatarKey={user.avatarKey} /><span><b>{user.displayName}</b><small>{user.roleTitle}</small></span></button>) : <p>همکاری با این مشخصات پیدا نشد.</p>}</div></div><div className="chat-create-help"><b>چت شخصی</b><span>نام یا سمت همکار را جست‌وجو و انتخاب کنید؛ اگر گفت‌وگویی وجود داشته باشد، همان سابقه باز می‌شود.</span></div></div> : <DraftForm draftId={'chat-create'} onSubmit={createSpace}><div className="fields two"><label>نام {mode === "group" ? "گروه" : "کانال"}<input value={spaceTitle} onChange={(event) => setSpaceTitle(event.target.value)} required /></label><label>توضیحات<input value={spaceDescription} onChange={(event) => setSpaceDescription(event.target.value)} /></label></div><div className="chat-member-picker"><b>اعضا</b>{availableUsers.filter((user) => user.id !== currentUser.id).map((user) => <label key={user.id}><input type="checkbox" checked={selectedMembers.includes(user.id)} onChange={(event) => setSelectedMembers((current) => event.target.checked ? [...current, user.id] : current.filter((id) => id !== user.id))} /><span>{user.displayName}<small>{user.roleTitle}</small></span></label>)}</div><div className="form-actions"><button className="primary" disabled={saving}>ساخت {mode === "group" ? "گروه" : "کانال"}</button></div></DraftForm>}</article></div>}
    {!showCreate && error && <div className="form-error" role="alert">{error}</div>}
    <div className={`chat-layout panel ${mobileRoomOpen && !embedded ? "mobile-room-open" : ""}`}>
      {!embedded && <aside className="chat-list" aria-label="فهرست گفت‌وگوها">
        <div className="chat-list-controls"><div className="chat-list-heading"><h2>پیام‌ها</h2><span>{formatNumber(conversations.filter(c=>modeOf(c.type)===mode).length)} گفت‌وگو</span></div><div className="chat-mode-tabs" role="group" aria-label="نوع گفت‌وگو">{modes.map(item=>{const unread=conversations.filter(c=>modeOf(c.type)===item).reduce((sum,c)=>sum+Number(c.unreadCount||0),0);return <button type="button" aria-pressed={mode===item&&!mentionsOnly} className={mode===item&&!mentionsOnly?"active":""} key={item} onClick={()=>{setMode(item);setMentionsOnly(false);setMobileRoomOpen(false);setShowCreate(false);setSearch("");}}>{item === "direct" ? "شخصی" : labels[item]}{item==="task"&&unread>0?<small className="chat-tab-unread" aria-label={`${formatNumber(unread)} پیام خوانده‌نشده`}>{formatNumber(unread)}</small>:<small>{formatNumber(conversations.filter(c=>modeOf(c.type)===item).length)}</small>}</button>;})}</div><label className="chat-search"><ChatIcon name="search" /><span className="chat-visually-hidden">جست‌وجوی گفت‌وگو</span><input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="جست‌وجوی نام یا گفت‌وگو…" /></label><div className="chat-inbox-filters" role="group" aria-label="فیلتر خواندن پیام‌ها"><button type="button" aria-pressed={!unreadOnly} onClick={()=>setUnreadOnly(false)}>همه</button><button type="button" aria-pressed={unreadOnly} onClick={()=>setUnreadOnly(true)}>خوانده‌نشده <span>{formatNumber(conversations.filter(c=>c.type===mode&&Number(c.unreadCount)>0).length)}</span></button>{tasksEnabled&&<button type="button" aria-pressed={mentionsOnly} onClick={()=>{setMentionsOnly(v=>!v);setUnreadOnly(false);}}>منشن‌ها <span>{formatNumber(mentionedConversations.size)}</span></button>}</div></div>
        <div className="chat-conversations">{tasksEnabled && <div className="chat-pinned"><button type="button" className={`chat-assistant-item ${assistantSelected?"active":""} ${assistantBadge>0?"has-unread":""}`} aria-current={assistantSelected?"true":undefined} onClick={()=>{setCameFromAssistant(false);openRoom(ASSISTANT_CONVERSATION_ID);}}><span className="bot-ico" aria-hidden="true">BPA</span><span className="chat-conversation-copy"><b>دستیار BPA <span className="pin">· سنجاق‌شده</span></b><small>{inbox ? `${formatNumber(inbox.unseenMentions)} منشن دیده‌نشده · ${formatNumber(inbox.openReminders)} یادآوری` : "منشن‌ها و یادآوری‌های وظایف"}</small></span><span className="chat-conversation-meta">{assistantBadge>0 && <i aria-label={`${formatNumber(assistantBadge)} مورد دیده‌نشده`}>{formatNumber(assistantBadge)}</i>}</span></button></div>}{filtered.length ? filtered.map(conversation=><button type="button" aria-current={selectedId===conversation.id ? "true" : undefined} className={`${selectedId===conversation.id?"active":""} ${Number(conversation.unreadCount)>0?"has-unread":""}`} key={conversation.id} onClick={()=>openRoom(conversation.id)}><UserAvatar name={conversationTitle(conversation)} avatarKey={conversationAvatarKey(conversation)} /><span className="chat-conversation-copy"><b>{Number(conversation.unreadCount)>0 && <span className="chat-unread-dot" aria-hidden="true" />}{conversationTitle(conversation)}</b><small>{conversation.lastMessage ? `${conversation.lastSender === currentUser.displayName ? "شما: " : conversation.type !== "direct" && conversation.lastSender ? conversation.lastSender+": " : ""}${conversation.lastMessage}` : conversation.description || (conversation.type==="direct" ? conversation.members.find(m=>m.userId!==currentUser.id)?.roleTitle : "گفت‌وگو را شروع کنید")}</small></span><span className="chat-conversation-meta"><time title={normalizeJalaliDate(conversation.updatedAt||"")}>{chatTime(conversation.updatedAt||"")}</time>{Number(conversation.unreadCount)>0 && <i aria-label={`${formatNumber(conversation.unreadCount)} پیام خوانده‌نشده`}>{formatNumber(conversation.unreadCount)}</i>}</span></button>) : <div className="chat-empty"><ChatIcon name="chat" /><b>{mentionsOnly ? "منشن دیده‌نشده‌ای ندارید" : unreadOnly ? "پیام خوانده‌نشده‌ای ندارید" : search ? "گفت‌وگویی پیدا نشد" : mode === "task" ? "گفت‌وگوی وظیفه‌ای ندارید" : "هنوز گفت‌وگویی ندارید"}</b><span>{unreadOnly ? "برای دیدن سوابق، فیلتر همه را انتخاب کنید." : search ? "نام دیگری جست‌وجو کنید." : "از دکمهٔ گفت‌وگوی جدید شروع کنید."}</span></div>}</div>
      </aside>}
      <div className="chat-room">{assistantSelected ? <AssistantRoom inbox={inbox} onBack={()=>setMobileRoomOpen(false)} onRefresh={refreshInbox} onOpenMessage={openMention} onOpenTask={(taskId,reportId)=>onOpenTask?.(taskId,reportId)} /> : selected ? <>
        {cameFromAssistant && <button type="button" className="backpill" onClick={backToAssistant}>‹ بازگشت به منشن‌ها{inbox?.unseenMentions ? <b>{formatNumber(inbox.unseenMentions)}</b> : null}</button>}
        <header>{!embedded && <button type="button" className="chat-mobile-back chat-icon-button" aria-label="بازگشت به فهرست گفت‌وگوها" onClick={()=>setMobileRoomOpen(false)}><ChatIcon name="back" /></button>}<div className="chat-room-person"><UserAvatar name={conversationTitle(selected)} avatarKey={conversationAvatarKey(selected)} large /><span><b>{conversationTitle(selected)}</b><small>{selected.type==="direct" ? directLastSeen(selected) : `${formatNumber(selected.members.length)} عضو · ${selected.type==="channel"?"کانال اطلاع‌رسانی":selected.type==="task"?"گفت‌وگوی وظیفه":selected.type==="project"?"گروه پروژه":"گروه کاری"}`}</small></span></div>{selected.type==="project" && onOpenProject && !embedded && <span className="chat-room-task"><button type="button" className="go" onClick={()=>onOpenProject(selected.id.replace(/^CNV-PROJECT-/,""))}>مشاهده پروژه</button></span>}{selected.type==="task" && onOpenTask && <span className="chat-room-task"><button type="button" className="go" onClick={()=>onOpenTask(selected.id.replace(/^CNV-TASK-/,""))}>مشاهده وظیفه</button></span>}<button type="button" className="chat-icon-button" aria-label="جست‌وجو در پیام‌ها" aria-expanded={showMessageSearch} onClick={()=>{setShowMessageSearch(v=>!v);setMessageSearch("");}}><ChatIcon name="search" /></button></header>
        {/* eslint-disable-next-line jsx-a11y/no-autofocus -- intentional focus on a newly opened dialog/search field */}
        {showMessageSearch && <label className="chat-message-search"><span>جست‌وجو در پیام‌های بارگذاری‌شده</span><input type="search" autoFocus value={messageSearch} onChange={event=>setMessageSearch(event.target.value)} placeholder="متن، نام فرستنده یا فایل…" /><small>{formatNumber(visibleMessages.length)} پیام پیدا شد؛ برای جست‌وجوی سوابق قدیمی، آن‌ها را بارگذاری کنید.</small></label>}
        {jumpNotice && <p className="chat-jump-notice" role="status">{jumpNotice}</p>}
        {jump && jump.conversationId===selectedId && jump.attempts>0 && <p className="chat-jump-notice" role="status">در حال جست‌وجوی پیام در سوابق قدیمی‌تر… ({formatNumber(messages.filter(message=>message.conversationId===selectedId).length)} پیام بررسی شد)</p>}
        <div ref={messagesContainerRef} className="chat-messages" role="region" aria-label="پیام‌های گفت‌وگو" aria-busy={messageLoading}>
          {nextCursor && <div className="chat-history-more"><button type="button" className="secondary" disabled={olderLoading} onClick={()=>void loadOlderMessages()}>{olderLoading?"در حال دریافت پیام‌های قدیمی…":"نمایش پیام‌های قدیمی‌تر"}</button>{olderError && <span role="alert">{olderError}</span>}</div>}
          {messageLoading && !messages.length ? <div className="chat-welcome" role="status"><ChatIcon name="chat" /><b>در حال دریافت پیام‌ها…</b></div> : visibleMessages.length ? visibleMessages.map((message,index)=>{
            const mine=message.senderUserId===currentUser.id;
            const attachmentHref=message.attachmentData.startsWith("r2:")?`/api/files?key=${encodeURIComponent(message.attachmentData.slice(3))}`:message.attachmentData;
            const day=chatDay(message.createdAt);
            const divider=(index===0 || day!==chatDay(visibleMessages[index-1].createdAt)) && <div className="chat-date-divider"><span>{day}</span></div>;
            if (message.senderUserId==="system") return <Fragment key={message.id}>{divider}<p data-message-id={message.id} className="chat-system-line" role="note"><span>{message.body}</span><time dateTime={message.createdAt}>{chatTime(message.createdAt)}</time></p></Fragment>;
            return <Fragment key={message.id}>{divider}<div data-message-id={message.id} className={`chat-bubble ${mine?"mine":""} ${message.deletedAt?"deleted":""} ${highlightId===message.id?"mention-hl":""}`}>
              {!mine && selected.type!=="direct" && <b className="chat-sender">{message.senderName}</b>}
              {message.deletedAt ? <p>این پیام حذف شده است.</p> : <MessageText body={message.body} />}
              {!message.deletedAt && message.attachmentData && <a className="chat-attachment" href={attachmentHref} download={message.attachmentName||"پیوست"}><ChatIcon name="file" /><span><b>{message.attachmentName||"پیوست"}</b><small>دریافت فایل</small></span></a>}
              <div className="chat-message-footer">{message.editedAt && !message.deletedAt && <small>ویرایش‌شده</small>}<time title={normalizeJalaliDate(message.createdAt)} dateTime={message.createdAt}>{chatTime(message.createdAt)}</time>{mine && !message.deletedAt && <details className="chat-actions-menu"><summary aria-label="گزینه‌های پیام"><ChatIcon name="more" /></summary><span className="chat-message-actions"><button type="button" onClick={()=>void editMessage(message)}>ویرایش</button><button type="button" onClick={()=>void deleteMessage(message)}>حذف</button></span></details>}</div>
            </div></Fragment>;
          }) : <div className="chat-welcome"><ChatIcon name="chat" /><b>{messageSearch ? "پیامی پیدا نشد" : "شروع گفت‌وگو"}</b><span>{messageSearch ? "عبارت دیگری جست‌وجو کنید." : "اولین پیام را بنویسید."}</span></div>}
        </div>
        {readOnly ? <div className="chat-readonly"><ChatIcon name="chat" />این کانال فقط برای مطالعه است.</div> : <DraftForm key={selectedId} draftId={`chat-compose:${selectedId}`} className="chat-compose" onSubmit={send}>
          {uploadingAttachment ? <span className="chat-attachment-preview" role="status">در حال بارگذاری فایل…</span> : attachment && <span className="chat-attachment-preview"><ChatIcon name="file" /><span>{attachment.name}</span><button type="button" aria-label="حذف پیوست پیش از ارسال" onClick={()=>{setAttachment(null);if(attachmentInputRef.current)attachmentInputRef.current.value="";}}><ChatIcon name="close" /></button></span>}
          <input ref={attachmentInputRef} className="chat-file-input" data-form-controlled-dirty type="file" onChange={event=>void chooseAttachment(event.target.files?.[0])} disabled={uploadingAttachment||saving} />
          <button type="button" className="chat-attachment-button chat-icon-button" aria-label="پیوست فایل تا ۵۰ مگابایت" onClick={()=>attachmentInputRef.current?.click()} disabled={uploadingAttachment||saving}><ChatIcon name="file" /></button>
          {mentionQuery && <span id="chat-mention-help" className="chat-visually-hidden">با کلیدهای بالا و پایین انتخاب کنید و Enter بزنید.</span>}{mentionQuery && <MentionPicker options={options} active={Math.min(mentionActive,Math.max(options.length-1,0))} onChoose={chooseMention} loading={directoryLoading} roomOnly={roomOnly} />}
          <textarea ref={composerRef} data-form-controlled-dirty aria-label="متن پیام" value={draft} aria-describedby={mentionQuery?"chat-mention-help":undefined}
            onChange={event=>{
              const input = event.currentTarget;
              changeMessageBody(input.value);
              const query = activeMentionQuery(input.value, input.selectionStart, mentionTokens, mentionQuery?.start);
              setMentionQuery(query);
              if (query) {
                setMentionActive(0);
                if (!mentionQuery) ensureMentionDirectory();
              }
            }}
            onKeyDown={event=>{if(!mentionQuery||event.nativeEvent.isComposing)return;if(event.key==="ArrowDown"){event.preventDefault();setMentionActive(i=>Math.min(i+1,options.length-1));}else if(event.key==="ArrowUp"){event.preventDefault();setMentionActive(i=>Math.max(i-1,0));}else if((event.key==="Enter"||event.key==="Tab")&&options.length){event.preventDefault();chooseMention(options[Math.min(mentionActive,options.length-1)]);}else if(event.key==="Escape"){event.preventDefault();event.stopPropagation();setMentionQuery(null);}}}
            onBlur={()=>window.setTimeout(()=>setMentionQuery(null),150)}
            placeholder={tasksEnabled?"پیام خود را بنویسید… (برای منشن @ بزنید)":"پیام خود را بنویسید…"} rows={1} />
          <button className="primary chat-send-button" aria-label={saving?"در حال ارسال پیام":"ارسال پیام"} disabled={saving||uploadingAttachment||(!draft.trim()&&!attachment)}><ChatIcon name="send" /><span>{saving?"در حال ارسال…":"ارسال"}</span></button>
          <small className="chat-compose-hint">Enter برای ارسال · Shift+Enter برای خط جدید</small>
        </DraftForm>}
      </> : embedded ? <div className="chat-welcome" role="status"><ChatIcon name="chat" /><b>{error ? "گفت‌وگوی پروژه باز نشد" : "در حال بازکردن گفت‌وگوی پروژه…"}</b></div> : <div className="chat-welcome"><span className="chat-welcome-icon"><ChatIcon name="chat" /></span><b>گفت‌وگو را ادامه بده</b><span>از فهرست یک همکار را انتخاب کن یا گفت‌وگوی تازه‌ای بساز.</span><button type="button" className="chat-create-button" onClick={()=>{setError("");setShowCreate(true);}}><ChatIcon name="plus"/>شروع گفت‌وگو</button><small>ارسال پیام و فایل در فضای کاری کارخانه</small></div>}</div>
    </div>{dialogNode}
  </section>;
}
