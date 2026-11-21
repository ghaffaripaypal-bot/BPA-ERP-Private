import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('chat edits reject bodies over 4000 characters and new messages store millisecond timestamps', () => {
 const source = readFileSync(new URL('../app/api/chat/route.ts', import.meta.url), 'utf8');
 assert.match(source, /if \(body\.length > 4000\) return Response\.json\(\{ error: "پیام حداکثر ۴۰۰۰ نویسه می‌تواند باشد\." \}, \{ status: 400 \}\)/);
 assert.doesNotMatch(source, /body\.slice\(0, 4000\)/);
 assert.match(source, /function chatTimestamp/);
 assert.match(source, /attachment_data, created_at\) VALUES/);
 assert.match(source, /x\.created_at > cm\.last_read_at/);
});
