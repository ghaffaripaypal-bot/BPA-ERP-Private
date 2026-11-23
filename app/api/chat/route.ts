import {unreadMessageSql,markMessageReadSql} from "../../lib/chat-read-cursor.mjs";
import { getD1 } from "../../../db";
import { writeAudit } from "../../../db/audit";
import { isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { storePrivateAttachment } from "../../../db/files";
import { isFactoryManager, isSystemOwner } from "../../lib/system-access.mjs";
import { ensureTaskSchema, recordChatMentions, taskContext } from "../../lib/task-store.mjs";

type ConversationType = "direct" | "group" | "channel" | "task" | "project";
function chatTimestamp(date=new Date()){
  const pad=(n:number,w=2)=>String(n).padStart(w,"0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth()+1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}.${pad(date.getUTCMilliseconds(),3)}`;
}

let schemaReady: Promise<D1Database> | null = null;

async function ensureSchema() {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    const d1 = getD1();
    await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, direct_key TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_direct_key ON conversations(direct_key) WHERE direct_key <> ''"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_conversations_type_updated ON conversations(type, updated_at)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS conversation_members (
      id TEXT PRIMARY KEY NOT NULL, conversation_id TEXT NOT NULL, user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member', last_read_at TEXT NOT NULL DEFAULT '', last_read_message_id TEXT NOT NULL DEFAULT '',
      joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_conversation_members_conversation_user ON conversation_members(conversation_id, user_id)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_conversation_members_user ON conversation_members(user_id, conversation_id)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS conversation_messages (
      id TEXT PRIMARY KEY NOT NULL, conversation_id TEXT NOT NULL, sender_user_id TEXT NOT NULL,
      sender_name TEXT NOT NULL, body TEXT NOT NULL, edited_at TEXT NOT NULL DEFAULT '',
      deleted_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_conversation_messages_conversation_created ON conversation_messages(conversation_id, created_at)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_conversation_messages_sender ON conversation_messages(sender_user_id, created_at)"),
    ]);
    const columns = await d1.prepare("PRAGMA table_info(conversation_messages)").all<{ name: string }>();
    const existing = new Set(columns.results.map((column) => column.name));
    const additions = [
      ["attachment_name", "ALTER TABLE conversation_messages ADD COLUMN attachment_name TEXT NOT NULL DEFAULT ''"],
      ["attachment_type", "ALTER TABLE conversation_messages ADD COLUMN attachment_type TEXT NOT NULL DEFAULT ''"],
      ["attachment_data", "ALTER TABLE conversation_messages ADD COLUMN attachment_data TEXT NOT NULL DEFAULT ''"],
    ] as const;
    const missing = additions.filter(([name]) => !existing.has(name));
    if (missing.length) await d1.batch(missing.map(([, sql]) => d1.prepare(sql)));
    return d1;
  })().catch((error) => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}

async function membership(d1: D1Database, conversationId: string, userId: string) {
  return d1.prepare(`SELECT cm.role, c.type, c.title, c.is_active as isActive
    FROM conversation_members cm JOIN conversations c ON c.id = cm.conversation_id
    WHERE cm.conversation_id = ? AND cm.user_id = ? LIMIT 1`).bind(conversationId, userId)
    .first<{ role: string; type: ConversationType; title: string; isActive: number }>();
}

async function listData(d1: D1Database, userId: string) {
  const [conversations, members, users] = await Promise.all([
    d1.prepare(`SELECT c.id, c.type, c.title, c.description, c.created_by_user_id as createdByUserId,
      c.created_by_name as createdByName, c.created_at as createdAt, c.updated_at as updatedAt, cm.role as currentRole,
      COALESCE((SELECT body FROM conversation_messages x WHERE x.conversation_id = c.id ORDER BY x.created_at DESC, x.rowid DESC LIMIT 1), '') as lastMessage,
      COALESCE((SELECT sender_name FROM conversation_messages x WHERE x.conversation_id = c.id ORDER BY x.created_at DESC, x.rowid DESC LIMIT 1), '') as lastSender,
      (SELECT COUNT(*) FROM conversation_messages x WHERE x.conversation_id = c.id AND x.deleted_at = ''
        AND x.sender_user_id <> ? AND ${unreadMessageSql('x')}) as unreadCount
      FROM conversation_members cm JOIN conversations c ON c.id = cm.conversation_id
      WHERE cm.user_id = ? AND c.is_active = 1 ORDER BY c.updated_at DESC`).bind(userId, userId).all(),
    d1.prepare(`SELECT cm.conversation_id as conversationId, cm.user_id as userId, cm.role,
      u.display_name as displayName, u.role_title as roleTitle, u.last_seen_at as lastSeenAt, u.avatar_key as avatarKey
      FROM conversation_members cm JOIN factory_users u ON u.id = cm.user_id
      WHERE u.is_active = 1 AND cm.conversation_id IN
        (SELECT conversation_id FROM conversation_members WHERE user_id = ?)
      ORDER BY u.display_name`).bind(userId).all(),
    d1.prepare(`SELECT id, username, display_name as displayName, role_title as roleTitle, avatar_key as avatarKey
      FROM factory_users WHERE is_active = 1 ORDER BY display_name`).all(),
  ]);
  const memberRows = members.results as Array<Record<string, unknown>>;
  return {
    conversations: (conversations.results as Array<Record<string, unknown>>).map((row) => ({
      ...row, members: memberRows.filter((member) => member.conversationId === row.id),
    })),
    users: users.results,
  };
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "chat", "view");
    const d1 = await ensureSchema();
    const query = new URL(request.url).searchParams;
    if(query.get("scope")==="unread") {
      const row=await d1.prepare(`SELECT COUNT(*) AS unread FROM conversation_messages m
        JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=?
        JOIN conversations c ON c.id=m.conversation_id AND c.is_active=1
        WHERE c.type IN ('direct','group','channel') AND m.deleted_at='' AND m.sender_user_id<>?
        AND ${unreadMessageSql('m')}`).bind(user.id,user.id).first<{unread:number}>();
      return Response.json({unread:row?.unread||0},{headers:{"Cache-Control":"private, no-store"}});
    }
    await d1.prepare("UPDATE factory_users SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?").bind(user.id).run();
    const conversationId = query.get("conversationId") || "";
    if (!conversationId) return Response.json(await listData(d1, user.id));
    const member = await membership(d1, conversationId, user.id);
    if (!member) return Response.json({ error: "به این گفت‌وگو دسترسی ندارید." }, { status: 403 });
    const beforeAt = query.get("beforeAt") || "";
    const beforeId = query.get("beforeId") || "";
    if (Boolean(beforeAt) !== Boolean(beforeId) || beforeAt.length > 50 || beforeId.length > 100)
      return Response.json({ error: "درخواست پیام‌های قدیمی معتبر نیست." }, { status: 400 });
    const cursorFilter = beforeAt ? "AND (created_at < ? OR (created_at = ? AND rowid < (SELECT rowid FROM conversation_messages WHERE id=? AND conversation_id=?)))" : "";
    // Larger pages only for older history (the jump-to-message search); the first page stays 50.
    const pageSize = beforeAt ? Math.min(Math.max(Number(query.get("limit")) || 50, 1), 200) : 50;
    const messages = await d1.prepare(`SELECT id, conversation_id as conversationId, sender_user_id as senderUserId,
      sender_name as senderName, body, attachment_name as attachmentName, attachment_type as attachmentType, attachment_data as attachmentData, edited_at as editedAt, deleted_at as deletedAt, created_at as createdAt
      FROM conversation_messages WHERE conversation_id = ? ${cursorFilter} ORDER BY created_at DESC, rowid DESC LIMIT ?`)
      .bind(...(beforeAt ? [conversationId, beforeAt, beforeAt, beforeId, conversationId] : [conversationId]), pageSize + 1).all<Record<string, unknown>>();
    const page = messages.results.slice(0, pageSize);
    const oldest = page.at(-1);
    return Response.json({ messages: page.reverse(), conversation: member,
      nextCursor: messages.results.length > pageSize && oldest ? { createdAt: String(oldest.createdAt), id: String(oldest.id) } : null });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const message = error instanceof Error ? error.message : "";
    const status = message === "AUTH_REQUIRED" ? 401 : message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : status === 403 ? "دسترسی گفت‌وگو برای نقش شما فعال نیست." : "دریافت گفت‌وگوها انجام نشد." }, { status });
  }
}

async function requireChatRecord(user: Awaited<ReturnType<typeof requireSessionUser>>, direct: boolean) {
  // Factory managers retain the configured direct-message grant while shared rooms stay under the general record policy.
  if (direct && user.accessResolved && user.permissions?.some(row => row.viewId === "chat" && row.canRecordDirectChat === true)) {
    await requireRolePermission(user, "chat", "view");
    return;
  }
  await requireRolePermission(user, "chat", "record");
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = String(payload.action || "");
    const d1 = await ensureSchema();
    await d1.prepare("UPDATE factory_users SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?").bind(user.id).run();
    if (action === "create-direct" || action === "create-space") {
      await requireChatRecord(user, action === "create-direct");
      const type: ConversationType = action === "create-direct" ? "direct" : String(payload.type) === "channel" ? "channel" : "group";
      const requestedIds = Array.isArray(payload.memberUserIds) ? payload.memberUserIds.map(String) : [];
      if (type === "direct") {
        const otherId = String(payload.otherUserId || "");
        if (!otherId || otherId === user.id) return Response.json({ error: "یک همکار دیگر را انتخاب کنید." }, { status: 400 });
        const other = await d1.prepare("SELECT id, display_name as displayName FROM factory_users WHERE id = ? AND is_active = 1")
          .bind(otherId).first<{ id: string; displayName: string }>();
        if (!other) return Response.json({ error: "کاربر انتخاب‌شده فعال نیست." }, { status: 400 });
        const directKey = [user.id, otherId].sort().join("::");
        let conversation = await d1.prepare("SELECT id FROM conversations WHERE direct_key = ? LIMIT 1").bind(directKey).first<{ id: string }>();
        if (!conversation) {
          conversation = { id: `CHAT-${crypto.randomUUID()}` };
          await d1.prepare(`INSERT INTO conversations
            (id, type, direct_key, title, created_by_user_id, created_by_name) VALUES (?, 'direct', ?, '', ?, ?)`)
            .bind(conversation.id, directKey, user.id, user.displayName).run();
          await d1.batch([user.id, otherId].map((id) => d1.prepare(`INSERT OR IGNORE INTO conversation_members
            (id, conversation_id, user_id, role) VALUES (?, ?, ?, ?)`).bind(`CM-${crypto.randomUUID()}`, conversation!.id, id, id === user.id ? "owner" : "member")));
        }
        return Response.json({ ...(await listData(d1, user.id)), conversationId: conversation.id });
      }
      const title = String(payload.title || "").trim();
      if (!title) return Response.json({ error: "نام گروه یا کانال را وارد کنید." }, { status: 400 });
      const conversationId = `CHAT-${crypto.randomUUID()}`;
      await d1.prepare(`INSERT INTO conversations
        (id, type, title, description, created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(conversationId, type, title.slice(0, 120), String(payload.description || "").trim().slice(0, 500), user.id, user.displayName).run();
      const memberIds = Array.from(new Set([user.id, ...requestedIds])).slice(0, 100);
      if (memberIds.length) {
        const active = await d1.prepare(`SELECT id FROM factory_users WHERE is_active = 1 AND id IN (${memberIds.map(() => "?").join(",")})`).bind(...memberIds).all<{ id: string }>();
        await d1.batch(active.results.map(({ id }) => d1.prepare(`INSERT INTO conversation_members
          (id, conversation_id, user_id, role) VALUES (?, ?, ?, ?)`).bind(`CM-${crypto.randomUUID()}`, conversationId, id, id === user.id ? "owner" : "member")));
      }
      await writeAudit(user, { area: "chat", action: "create", entityType: type, entityId: conversationId, summary: `${type === "channel" ? "کانال" : "گروه"} «${title}» ساخته شد` });
      return Response.json({ ...(await listData(d1, user.id)), conversationId });
    }

    const conversationId = String(payload.conversationId || "");
    let mentioned = 0, mentionWarning = "";
    const member = await membership(d1, conversationId, user.id);
    if (!member) return Response.json({ error: "به این گفت‌وگو دسترسی ندارید." }, { status: 403 });
    if (action === "mark-read") {
      await requireRolePermission(user, "chat", "view");
      const message = await d1.prepare("SELECT created_at as createdAt FROM conversation_messages WHERE id = ? AND conversation_id = ?")
        .bind(String(payload.lastMessageId || ""), conversationId).first<{ createdAt: string }>();
      if (!message) return Response.json({ error: "پیام مشاهده‌شده معتبر نیست." }, { status: 400 });
      await d1.prepare(markMessageReadSql).bind(conversationId,user.id,String(payload.lastMessageId)).run();
      return Response.json({ ok: true });
    }
    if (action === "send") {
      await requireChatRecord(user, member.type === "direct" && Boolean(member.isActive));
      if (member.type === "channel" && !["owner", "admin"].includes(member.role)) return Response.json({ error: "ارسال پیام در این کانال فقط برای مدیران کانال فعال است." }, { status: 403 });
      const body = String(payload.body || "").trim();
      const rawAttachment = payload.attachment && typeof payload.attachment === "object" ? payload.attachment as Record<string, unknown> : null;
      const attachmentName = String(rawAttachment?.name || "").trim().slice(0, 180);
      const attachmentType = String(rawAttachment?.type || "").trim().slice(0, 120);
      const attachmentData = String(rawAttachment?.data || "");
      if (!body && !attachmentData) return Response.json({ error: "متن پیام یا پیوست لازم است." }, { status: 400 });
      if (body.length > 4000) return Response.json({ error: "پیام حداکثر ۴۰۰۰ نویسه می‌تواند باشد." }, { status: 400 });
      if (attachmentData && (!attachmentName || (!attachmentData.startsWith("data:") && !attachmentData.startsWith("r2:")) || (attachmentData.startsWith("data:") && attachmentData.length > 2_800_000))) return Response.json({ error: "پیوست معتبر نیست." }, { status: 400 });
      const messageId = `MSG-${crypto.randomUUID()}`;
      const sentAt = chatTimestamp();
      const storedAttachment = attachmentData ? await storePrivateAttachment({ kind: "chat", ownerUserId: user.id, conversationId }, attachmentName, attachmentType, attachmentData) : "";
      await d1.batch([
        d1.prepare(`INSERT INTO conversation_messages
          (id, conversation_id, sender_user_id, sender_name, body, attachment_name, attachment_type, attachment_data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(messageId, conversationId, user.id, user.displayName, body, attachmentName, attachmentType, storedAttachment, sentAt),
        d1.prepare("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(conversationId),
        d1.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
          SELECT 'NTF-'||?||'-'||m.user_id,'chat-room:'||?||':'||?||':'||m.user_id,m.user_id,?,?,'chat'
          FROM conversation_members m JOIN factory_users u ON u.id=m.user_id AND u.is_active=1
          WHERE m.conversation_id=? AND m.user_id<>?`).bind(messageId,conversationId,messageId,`پیام جدید از ${user.displayName}`,member.title||'گفت‌وگوی شخصی',conversationId,user.id),
      ]);
      // @mentions (positions or people) feed the «دستیار BPA» cards. The message is already saved, so a
      // mention failure is reported back instead of failing the send.
      if (Array.isArray(payload.mentions) && payload.mentions.length) {
        try {
          const tasksDb = await ensureTaskSchema(d1);
          const context = await taskContext(tasksDb, user, { oversight: isSystemOwner(user) || isFactoryManager(user) });
          mentioned = await recordChatMentions(tasksDb, context, { conversationId, messageId, body, mentions: payload.mentions.slice(0, 20) });
          if (!mentioned) mentionWarning = "پیام ارسال شد، اما منشن به هیچ گیرنده‌ای نرسید.";
        } catch (mentionError) {
          mentionWarning = mentionError instanceof Error && /[\u0600-\u06FF]/.test(mentionError.message) ? mentionError.message : "پیام ارسال شد اما منشن‌ها ثبت نشد.";
        }
      }
    } else if (action === "edit-message" || action === "delete-message") {
      const messageId = String(payload.messageId || "");
      const message = await d1.prepare("SELECT sender_user_id as senderUserId, body FROM conversation_messages WHERE id = ? AND conversation_id = ?")
        .bind(messageId, conversationId).first<{ senderUserId: string; body: string }>();
      if (!message || message.senderUserId === "system" || (message.senderUserId !== user.id && !isProductionManager(user))) return Response.json({ error: "اجازه تغییر این پیام را ندارید." }, { status: 403 });
      if (action === "edit-message") {
        const body = String(payload.body || "").trim();
        if (!body) return Response.json({ error: "متن پیام خالی است." }, { status: 400 });
        if (body.length > 4000) return Response.json({ error: "پیام حداکثر ۴۰۰۰ نویسه می‌تواند باشد." }, { status: 400 });
        await d1.prepare("UPDATE conversation_messages SET body = ?, edited_at = CURRENT_TIMESTAMP WHERE id = ?").bind(body, messageId).run();
      } else {
        await d1.prepare("UPDATE conversation_messages SET body = '', deleted_at = CURRENT_TIMESTAMP WHERE id = ?").bind(messageId).run();
      }
      await writeAudit(user, { area: "chat", action, entityType: "message", entityId: messageId, summary: action === "edit-message" ? "پیام گفت‌وگو ویرایش شد" : "پیام گفت‌وگو حذف شد" });
    } else {
      return Response.json({ error: "عملیات گفت‌وگو معتبر نیست." }, { status: 400 });
    }
    const messages = await d1.prepare(`SELECT id, conversation_id as conversationId, sender_user_id as senderUserId,
      sender_name as senderName, body, attachment_name as attachmentName, attachment_type as attachmentType, attachment_data as attachmentData, edited_at as editedAt, deleted_at as deletedAt, created_at as createdAt
      FROM conversation_messages WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 50`).bind(conversationId).all();
    // Only the visible conversation acknowledges a message after rendering it.
    return Response.json({ messages: messages.results.reverse(), ...(await listData(d1, user.id)), ...(action === "send" ? { mentioned, mentionWarning } : {}) });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const message = error instanceof Error ? error.message : "";
    const status = message === "AUTH_REQUIRED" ? 401 : message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : status === 403 ? "دسترسی لازم برای این عملیات را ندارید." : "عملیات گفت‌وگو انجام نشد." }, { status });
  }
}
