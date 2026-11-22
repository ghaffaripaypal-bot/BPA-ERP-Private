// An existing timestamp-only cursor keeps its historical meaning. Once a room is
// acknowledged, compare SQLite insertion order for messages sharing the timestamp.
export function unreadMessageSql(alias) {
  return `(${alias}.created_at > cm.last_read_at OR (${alias}.created_at = cm.last_read_at
    AND cm.last_read_message_id <> '' AND ${alias}.rowid > (
      SELECT seen.rowid FROM conversation_messages seen WHERE seen.id=cm.last_read_message_id
    )))`;
}
export const markMessageReadSql = `UPDATE conversation_members AS cm
  SET last_read_at=m.created_at, last_read_message_id=m.id
  FROM conversation_messages AS m
  WHERE cm.conversation_id=? AND cm.user_id=? AND m.id=? AND m.conversation_id=cm.conversation_id
  AND (m.created_at>cm.last_read_at OR (m.created_at=cm.last_read_at AND
    (cm.last_read_message_id='' OR m.rowid>COALESCE((SELECT seen.rowid FROM conversation_messages seen WHERE seen.id=cm.last_read_message_id),0))))`;
