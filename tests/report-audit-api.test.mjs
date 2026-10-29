import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';import {DatabaseSync} from 'node:sqlite';import {createRequire} from 'node:module';
const require=createRequire(new URL('../app/api/audit-log/route.ts',import.meta.url));
const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE audit_events(id TEXT,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,created_by_name TEXT,created_at TEXT)');
for(let i=0;i<601;i++)db.prepare('INSERT INTO audit_events VALUES (?,?,?,?,?,?,?,?)').run(String(i).padStart(4,'0'),'production','edit_record','workflow','W'+i,'old','user','2026-09-01 09:30:00');
db.prepare('INSERT INTO audit_events VALUES (?,?,?,?,?,?,?,?)').run('new','production','edit_record','workflow','new','new','user','2026-10-19 09:30:00');
let allowed=true,signedIn=true,reads=0;
const adapter={prepare(sql){assert.match(sql,/^SELECT /);reads++;return{
 bind(...args){return{all:async()=>({results:db.prepare(sql).all(...args)})};}
 };}};
const module={exports:{}};
new Function('require','module','exports',ts.transpileModule(fs.readFileSync(new URL('../app/api/audit-log/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(name=>{
 if(name==='../../../db/auth')return{requireSessionUser:async()=>{if(!signedIn)throw Error('AUTH_REQUIRED');return{id:'LOCAL'};},hasRolePermission:async()=>allowed};
 if(name==='../../../db/audit')return{ensureAuditSchema:async()=>adapter};return require(name);
},module,module.exports);
test('audit authorization precedes data reads and rejects malformed cursor',async()=>{
 signedIn=false;assert.equal((await module.exports.GET(new Request('https://local/api/audit-log'))).status,401);
 signedIn=true;allowed=false;assert.equal((await module.exports.GET(new Request('https://local/api/audit-log'))).status,403);assert.equal(reads,0);
 allowed=true;assert.equal((await module.exports.GET(new Request('https://local/api/audit-log?cursor=bad'))).status,400);assert.equal(reads,0);
});
test('audit API reaches all 601 old events by date, beyond the newest page, with no writes',async()=>{
 let cursor=null,count=0;const ids=new Set();do{const q=new URLSearchParams({report:'1',from:'1405/06/10',to:'1405/06/10',pageSize:'100'});if(cursor)q.set('cursor',cursor);
 const response=await module.exports.GET(new Request('https://local/api/audit-log?'+q));assert.equal(response.status,200);const data=await response.json();assert.equal(data.events.some(r=>r.id==='new'),false);data.events.forEach(r=>ids.add(r.id));count+=data.events.length;cursor=data.nextCursor;
 }while(cursor);assert.equal(count,601);assert.equal(ids.size,601);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audit_events').get().n,602);
});
