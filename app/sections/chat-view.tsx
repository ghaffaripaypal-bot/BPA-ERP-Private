'use client';

import { containDialogFocus } from "../lib/dialog-focus.mjs";
import { mergeChatMessages } from "../lib/chat-message-page.mjs";
import { FormEvent, ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

type FactoryUser = {
  id: string;
  displayName: string;
  roleTitle: string;
  avatarKey?: string;
};

type ChatMode = "direct" | "group" | "channel";
type ChatMember = { userId: string; displayName: string; roleTitle: string; role: string; lastSeenAt: string; avatarKey?: string };
type ChatConversation = { id: string; type: ChatMode; title: string; description: string; currentRole: string; lastMessage: string; lastSender: string; unreadCount: number; updatedAt: string; members: ChatMember[] };
type ChatMessage = { id: string; conversationId: string; senderUserId: string; senderName: string; body: string; attachmentName: string; attachmentType: string; attachmentData: string; editedAt: string; deletedAt: string; createdAt: string };
type MessageCursor = { createdAt: string; id: string };

type ActionDialogOptions = {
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

function normalizeJalaliDate(value: string) {
  if (!value) return "—";
  const date = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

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

function UserAvatar({ name, avatarKey, large = false }: { name: string; avatarKey?: string; large?: boolean }) {
  return <span className={`user-avatar ${large ? "large" : ""}`}>{avatarKey ? <img src={`/api/files?key=${encodeURIComponent(avatarKey)}`} alt={`عکس ${name}`} /> : name.slice(0, 1)}</span>;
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

  return <div className="action-dialog-backdrop" role="presentation">
    <form ref={formRef} className={`action-dialog ${options.tone === "danger" ? "danger" : ""}`} role="dialog" aria-modal="true" aria-labelledby="chat-dialog-title" onSubmit={(event) => {
      event.preventDefault();
      onConfirm(Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string, string>);
    }}>
      <div className="action-dialog-head"><div><span>{options.tone === "danger" ? "!" : "✓"}</span><div><h2 id="chat-dialog-title">{options.title}</h2>{options.description && <p>{options.description}</p>}</div></div><button type="button" className="action-dialog-close" aria-label="بستن" onClick={onCancel}>×</button></div>
      {options.fields?.length ? <div className="action-dialog-fields">{options.fields.map((field) => <label key={field.name}>{field.label}{field.type === "textarea" ? <textarea name={field.name} defaultValue={field.value} required={field.required} /> : <input name={field.name} defaultValue={field.value} required={field.required} />}</label>)}</div> : null}
      <div className="action-dialog-actions"><button type="button" className="secondary" onClick={onCancel}>انصراف</button><button type="submit" className={options.tone === "danger" ? "dialog-danger-action" : "primary"}>{options.confirmLabel || "تأیید و ادامه"}</button></div>
    </form>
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

export default function ChatView({ currentUser, users, initialMode }: { currentUser: FactoryUser; users: FactoryUser[]; initialMode: ChatMode }) {
  const { openDialog, dialogNode } = useActionDialog();
  const [mode, setMode] = useState<ChatMode>(initialMode);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [availableUsers, setAvailableUsers] = useState<FactoryUser[]>(users);
  const [selectedId, setSelectedId] = useState("");
  const [mobileRoomOpen, setMobileRoomOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<MessageCursor | null | undefined>(undefined);
  const [olderLoading, setOlderLoading] = useState(false);
  const [olderError, setOlderError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[selectedId] || "";
  const setDraft = (value: string) => setDrafts(previous => ({ ...previous, [selectedId]: value }));
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [directSearch, setDirectSearch] = useState("");
  const [spaceTitle, setSpaceTitle] = useState("");
  const [spaceDescription, setSpaceDescription] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  type Attachment = { name: string; type: string; data: string };
  const [attachments, setAttachments] = useState<Record<string, Attachment | null>>({});
  const attachment = attachments[selectedId] || null;
  const setAttachment = (value: Attachment | null) => setAttachments(previous => ({ ...previous, [selectedId]: value }));
  const activeConversation = useRef(selectedId);
  activeConversation.current = selectedId;
  const messageRequest = useRef(0);
  const roomGeneration = useRef(0);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const restoreOlderScroll = useRef<{ height: number; top: number } | null>(null);
  const scrollToLatest = useRef(false);
  const [lastSeenClock, setLastSeenClock] = useState(0);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const directSearchScrollY = useRef(0);
  const labels: Record<ChatMode, string> = { direct: "چت شخصی", group: "گروه‌ها", channel: "کانال‌ها" };
  const filtered = conversations.filter((item) => item.type === mode && (!search.trim() || conversationTitle(item).includes(search.trim())));
  const normalizedDirectSearch = directSearch.trim().replace(/\s+/g, " ").toLocaleLowerCase("fa-IR");
  const directCandidates = availableUsers.filter((user) => user.id !== currentUser.id && (
    !normalizedDirectSearch || `${user.displayName} ${user.roleTitle}`.toLocaleLowerCase("fa-IR").includes(normalizedDirectSearch)
  ));
  const selected = conversations.find((item) => item.id === selectedId);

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

  const loadList = useCallback(async () => {
    const response = await fetch("/api/chat", { cache: "no-store" });
    const data = await chatResponse<{ conversations?: ChatConversation[]; users?: FactoryUser[] }>(response);
    if (!response.ok) { setError(data.error || "دریافت گفت‌وگوها انجام نشد."); return; }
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
    try {
    const response = await fetch(`/api/chat?conversationId=${encodeURIComponent(conversationId)}`, { cache: "no-store" });
    const data = await chatResponse<{ messages?: ChatMessage[]; nextCursor?: MessageCursor | null }>(response);
    if (activeConversation.current !== conversationId || requestId !== messageRequest.current) return;
    if (!response.ok) { if (!quiet) setError(data.error || "دریافت پیام‌ها انجام نشد."); return; }
    setMessages(current => mergeChatMessages(current.filter(message => message.conversationId === conversationId), data.messages || []));
    setNextCursor(current => current === undefined ? data.nextCursor ?? null : current);
    } catch { if (!quiet && activeConversation.current === conversationId) setError("ارتباط با گفت‌وگو برقرار نشد؛ دوباره تلاش کنید."); }
  }, [loadList]);

  const loadOlderMessages = async () => {
    if (!selectedId || !nextCursor || olderLoading) return;
    const conversationId = selectedId;
    const generation = roomGeneration.current;
    setOlderLoading(true);
    setOlderError("");
    try {
      const query = new URLSearchParams({ conversationId, beforeAt: nextCursor.createdAt, beforeId: nextCursor.id });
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

  useEffect(() => { setMode(initialMode); setSelectedId(""); setMobileRoomOpen(false); setShowCreate(false); }, [initialMode]);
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
  useEffect(() => {
    if (selectedId && !conversations.some((item) => item.id === selectedId && item.type === mode)) setSelectedId("");
  }, [conversations, mode, selectedId]);
  useEffect(() => {
    roomGeneration.current += 1;
    restoreOlderScroll.current = null;
    scrollToLatest.current = true;
    setMessages([]);
    setNextCursor(undefined);
    setOlderError("");
    setOlderLoading(false);
    if (!selectedId) return;
    void loadMessages(selectedId);
    const timer = window.setInterval(() => void loadMessages(selectedId, true), 5000);
    return () => window.clearInterval(timer);
  }, [loadMessages, selectedId]);
  useEffect(() => {
    if (!selectedId || !messages.length) return;
    const acknowledge = () => {
      if (document.visibilityState !== "visible" || (window.innerWidth <= 760 && !mobileRoomOpen)) return;
      const lastMessage = messages.filter((message) => message.conversationId === selectedId).at(-1);
      if (!lastMessage) return;
      const lastMessageId = lastMessage.id;
      void fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "mark-read", conversationId: selectedId, lastMessageId }) }).catch(() => {});
    };
    acknowledge();
    window.addEventListener("focus", acknowledge);
    document.addEventListener("visibilitychange", acknowledge);
    return () => { window.removeEventListener("focus", acknowledge); document.removeEventListener("visibilitychange", acknowledge); };
  }, [messages, selectedId, mobileRoomOpen]);
  useEffect(() => {
    const handleEnter = (event: KeyboardEvent) => {
      const target = event.target as HTMLTextAreaElement | null;
      if (event.key === "Enter" && !event.shiftKey && target?.closest(".chat-compose")) { event.preventDefault(); target.form?.requestSubmit(); }
    };
    document.addEventListener("keydown", handleEnter);
    return () => document.removeEventListener("keydown", handleEnter);
  }, []);

  const post = async (body: Record<string, unknown>) => {
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await chatResponse<{ conversations?: ChatConversation[]; messages?: ChatMessage[]; conversationId?: string }>(response);
      if (!response.ok) throw new Error(data.error || "عملیات گفت‌وگو انجام نشد.");
      if (data.conversations) setConversations(data.conversations);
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
    } catch (postError) { setError(postError instanceof Error ? postError.message : "عملیات گفت‌وگو انجام نشد."); return false; }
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
    event.preventDefault(); if (!selectedId || (!draft.trim() && !attachment)) return;
    if (await post({ action: "send", conversationId: selectedId, body: draft, attachment })) { setDraft(""); setAttachment(null); if (attachmentInputRef.current) attachmentInputRef.current.value = ""; await loadMessages(selectedId, true); }
  };
  const createDirect = async (userId: string) => {
    if (!userId) return;
    if (await post({ action: "create-direct", otherUserId: userId })) {
      setDirectSearch("");
      setShowCreate(false);
    }
  };
  const createSpace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await post({ action: "create-space", type: mode, title: spaceTitle, description: spaceDescription, memberUserIds: selectedMembers })) {
      setSpaceTitle(""); setSpaceDescription(""); setSelectedMembers([]); setShowCreate(false);
    }
  };
  const editMessage = async (message: ChatMessage) => {
    const values = await openDialog({ title: "ویرایش پیام", description: "زمان و نام ویرایش‌کننده در سابقه پیام حفظ می‌شود.", confirmLabel: "ذخیره ویرایش", fields: [{ name: "body", label: "متن پیام", type: "textarea", value: message.body, required: true }] });
    if (!values?.body.trim()) return;
    await post({ action: "edit-message", conversationId: selectedId, messageId: message.id, body: values.body });
  };
  const deleteMessage = async (message: ChatMessage) => {
    const confirmed = await openDialog({ title: "حذف پیام", description: "متن پیام از گفت‌وگو حذف می‌شود؛ نام کاربر و زمان حذف در سابقه می‌ماند.", confirmLabel: "حذف پیام", tone: "danger" });
    if (!confirmed) return;
    await post({ action: "delete-message", conversationId: selectedId, messageId: message.id });
  };

  return <section className="chat-page"><div className="welcome-row compact chat-welcome-row"><div><p className="eyebrow">ارتباطات داخلی کارخانه</p><h1>گفت‌وگوی سازمانی</h1><p className="muted">پیام شخصی، هماهنگی گروهی و اطلاع‌رسانی کانال‌ها در یک فضای متمرکز و قابل‌کنترل.</p></div></div>
    <div className="chat-mode-toolbar"><div className="chat-mode-tabs">{(["direct", "group", "channel"] as ChatMode[]).map((item) => <button type="button" className={mode === item ? "active" : ""} key={item} onClick={() => { setMode(item); setMobileRoomOpen(false); setShowCreate(false); }}>{labels[item]}<small>{formatNumber(conversations.filter((conversation) => conversation.type === item).length)}</small></button>)}</div><button type="button" className="primary chat-create-button" onClick={() => setShowCreate((value) => !value)}>＋ {mode === "direct" ? "گفت‌وگوی جدید" : mode === "group" ? "گروه جدید" : "کانال جدید"}</button></div>
    {showCreate && <article className="panel chat-create-panel">{mode === "direct" ? <div className="fields two"><div className="chat-direct-picker"><label>جست‌وجوی همکار<input type="search" value={directSearch} onChange={(event) => setDirectSearch(event.target.value)} placeholder="نام یا سمت همکار…" autoComplete="off" /></label><div className="chat-direct-results" role="listbox" aria-label="نتیجه جست‌وجوی همکار">{directCandidates.length ? directCandidates.map((user) => <button type="button" role="option" aria-selected="false" key={user.id} onClick={() => void createDirect(user.id)} disabled={saving}><UserAvatar name={user.displayName} avatarKey={user.avatarKey} /><span><b>{user.displayName}</b><small>{user.roleTitle}</small></span></button>) : <p>همکاری با این مشخصات پیدا نشد.</p>}</div></div><div className="chat-create-help"><b>چت شخصی</b><span>نام یا سمت همکار را جست‌وجو و انتخاب کنید؛ اگر گفت‌وگویی وجود داشته باشد، همان سابقه باز می‌شود.</span></div></div> : <form onSubmit={createSpace}><div className="fields two"><label>نام {mode === "group" ? "گروه" : "کانال"}<input value={spaceTitle} onChange={(event) => setSpaceTitle(event.target.value)} required /></label><label>توضیحات<input value={spaceDescription} onChange={(event) => setSpaceDescription(event.target.value)} /></label></div><div className="chat-member-picker"><b>اعضا</b>{availableUsers.filter((user) => user.id !== currentUser.id).map((user) => <label key={user.id}><input type="checkbox" checked={selectedMembers.includes(user.id)} onChange={(event) => setSelectedMembers((current) => event.target.checked ? [...current, user.id] : current.filter((id) => id !== user.id))} /><span>{user.displayName}<small>{user.roleTitle}</small></span></label>)}</div><div className="form-actions"><button className="primary" disabled={saving}>ساخت {mode === "group" ? "گروه" : "کانال"}</button></div></form>}</article>}
    {error && <div className="form-error">{error}</div>}
    <div className={`chat-layout panel ${mobileRoomOpen ? "mobile-room-open" : ""}`}><aside className="chat-list"><label className="chat-search">جست‌وجو<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="نام یا عنوان…" /></label><div>{filtered.length ? filtered.map((conversation) => <button type="button" className={selectedId === conversation.id ? "active" : ""} key={conversation.id} onClick={() => { setSelectedId(conversation.id); setMobileRoomOpen(true); }}><UserAvatar name={conversationTitle(conversation)} avatarKey={conversationAvatarKey(conversation)} /><span><b>{conversationTitle(conversation)}</b><small>{conversation.type === "direct" ? directLastSeen(conversation) : conversation.lastSender ? `${conversation.lastSender}: ${conversation.lastMessage || "پیام حذف‌شده"}` : conversation.description || "هنوز پیامی ثبت نشده"}</small></span>{Number(conversation.unreadCount) > 0 && <i>{formatNumber(conversation.unreadCount)}</i>}</button>) : <p className="chat-empty">در این بخش گفت‌وگویی ندارید.</p>}</div></aside>
      <div className="chat-room">{selected ? <><header><button type="button" className="chat-mobile-back" onClick={() => setMobileRoomOpen(false)}>بازگشت ‹</button><div><UserAvatar name={conversationTitle(selected)} avatarKey={conversationAvatarKey(selected)} large /><span><b>{conversationTitle(selected)}</b><small>{selected.type === "direct" ? directLastSeen(selected) : `${formatNumber(selected.members.length)} عضو · ${selected.type === "channel" ? "کانال اطلاع‌رسانی" : "گروه کاری"}`}</small></span></div></header><div ref={messagesContainerRef} className="chat-messages">{nextCursor && <div className="chat-history-more"><button type="button" className="secondary" disabled={olderLoading} onClick={() => void loadOlderMessages()}>{olderLoading ? "در حال دریافت پیام‌های قدیمی…" : "نمایش پیام‌های قدیمی‌تر"}</button>{olderError && <span role="alert">{olderError}</span>}</div>}{messages.length ? messages.map((message) => { const attachmentHref = message.attachmentData.startsWith("r2:") ? `/api/files?key=${encodeURIComponent(message.attachmentData.slice(3))}` : message.attachmentData; return <div className={`chat-bubble ${message.senderUserId === currentUser.id ? "mine" : ""} ${message.deletedAt ? "deleted" : ""}`} key={message.id}><div><b>{message.senderName}</b><time>{normalizeJalaliDate(message.createdAt)}</time></div><p>{message.deletedAt ? "این پیام حذف شده است." : message.body}</p>{!message.deletedAt && message.attachmentData && <a className="chat-attachment" href={attachmentHref} download={message.attachmentName || "پیوست"}>📎 {message.attachmentName || "دانلود پیوست"}</a>}{message.editedAt && !message.deletedAt && <small>ویرایش‌شده</small>}{message.senderUserId === currentUser.id && !message.deletedAt && <span className="chat-message-actions"><button type="button" onClick={() => void editMessage(message)}>ویرایش</button><button type="button" onClick={() => void deleteMessage(message)}>حذف</button></span>}</div>; }) : <div className="chat-welcome"><b>شروع گفت‌وگو</b><span>اولین پیام را برای این {selected.type === "channel" ? "کانال" : "گفت‌وگو"} ارسال کنید.</span></div>}</div><form className="chat-compose" onSubmit={send}><textarea value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={selected.type === "channel" && !["owner", "admin"].includes(selected.currentRole) ? "این کانال فقط برای مطالعه است." : "پیام خود را بنویسید…"} disabled={selected.type === "channel" && !["owner", "admin"].includes(selected.currentRole)} /><input ref={attachmentInputRef} className="chat-file-input" type="file" onChange={(event) => void chooseAttachment(event.target.files?.[0])} disabled={uploadingAttachment || (selected.type === "channel" && !["owner", "admin"].includes(selected.currentRole))} /><button type="button" className="chat-attachment-button" onClick={() => attachmentInputRef.current?.click()} disabled={uploadingAttachment || (selected.type === "channel" && !["owner", "admin"].includes(selected.currentRole))} title="پیوست فایل تا ۵۰ مگابایت">📎</button>{uploadingAttachment ? <span className="chat-attachment-preview">در حال بارگذاری…</span> : attachment && <span className="chat-attachment-preview">📎 {attachment.name}<button type="button" onClick={() => { setAttachment(null); if (attachmentInputRef.current) attachmentInputRef.current.value = ""; }}>×</button></span>}<button className="primary" disabled={saving || uploadingAttachment || (!draft.trim() && !attachment) || (selected.type === "channel" && !["owner", "admin"].includes(selected.currentRole))}>ارسال</button></form></> : <div className="chat-welcome"><b>{labels[mode]}</b><span>یک گفت‌وگو را انتخاب یا مورد جدید ایجاد کنید.</span></div>}</div>
    </div>{dialogNode}</section>;
}
