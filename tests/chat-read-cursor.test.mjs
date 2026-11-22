import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {markMessageReadSql,unreadMessageSql} from '../app/lib/chat-read-cursor.mjs';

test('two messages in one millisecond are acknowledged in insertion order for each reader',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(`CREATE TABLE conversation_messages(id TEXT PRIMARY KEY, conversation_id TEXT,created_at TEXT);
   CREATE TABLE conversation_members(conversation_id TEXT,user_id TEXT,last_read_at TEXT,last_read_message_id TEXT);
   INSERT INTO conversation_members VALUES ('room','A','',''),('room','B','','');
   INSERT INTO conversation_messages VALUES ('Z-first','room','2026-11-22 02:01:00.001');`);
  const unread=id=>db.prepare(`SELECT m.id FROM conversation_messages m JOIN conversation_members cm
   ON cm.conversation_id=m.conversation_id WHERE cm.user_id=? AND ${unreadMessageSql('m')} ORDER BY m.rowid`).all(id).map(row=>row.id);
  const read=db.prepare(markMessageReadSql);
  read.run('room','A','Z-first');
  db.exec("INSERT INTO conversation_messages VALUES ('A-next','room','2026-11-22 02:01:00.001')");
  assert.deepEqual(unread('A'),['A-next']);assert.deepEqual(unread('B'),['Z-first','A-next']);
  read.run('room','A','A-next');read.run('room','A','Z-first');assert.deepEqual(unread('A'),[]);
 }finally{db.close();}
});
