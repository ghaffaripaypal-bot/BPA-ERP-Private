import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import ts from 'typescript';
import { setup } from './helpers/production-supply-db.mjs';
import { FileBucket } from '../deployment/node-host/files.mjs';
import { applyPublisherReleaseMigrations, releaseMigrations } from '../deployment/node-host/release-migrations.mjs';

const origin = 'https://erp.example.test';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAFElEQVR42mNkaGhgYGBgYmBgQFAAEtQBBul0G8oAAAAASUVORK5CYII=', 'base64');
const random = () => crypto.randomUUID();

async function fixture(t) {
  const { sql } = setup({});
  sql.exec(`PRAGMA foreign_keys=ON;
    INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('U1','first','اول','آزمایشی',1),('U2','second','دوم','آزمایشی',1);
    INSERT INTO app_sessions(id,user_id,expires_at,revoked_at) VALUES('s1','U1','2099-01-01',''),('s2','U2','2099-01-01',''),('sx','U1','2099-01-01','2026-01-01');`);
  const temp = resolve(tmpdir());
  const dir = await mkdtemp(join(temp,'bpa-assistant-private-'));
  t.after(async () => { sql.close(); assert.equal(dirname(dir),temp); await rm(dir,{recursive:true}); });
  const bucket = new FileBucket(dir);
  const environment={BPA_FILES:bucket};
  const config={BPA_ERP_ASSISTANT_ENABLED:'1',BPA_ERP_ASSISTANT_OPENAI_API_KEY:'sk-proj-'+'fixture'.repeat(8),
    BPA_ERP_ASSISTANT_OPENAI_PROJECT_ID:undefined,BPA_ERP_ASSISTANT_ACCOUNT_LIMIT:undefined,BPA_ERP_ASSISTANT_SHARED_LIMIT:undefined};
  const restoreEnv=Object.fromEntries(Object.keys(config).map(name=>[name,process.env[name]]));
  const setEnv=entries=>{for(const [name,value] of Object.entries(entries)){if(value===undefined)delete process.env[name];else process.env[name]=value;}};
  setEnv(config);
  t.after(()=>setEnv(restoreEnv));
  const db = {
    prepare(query) {
      const statement = sql.prepare(query);
      let args = [];
      return {
        bind(...values) { args=values; return this; },
        first() { return Promise.resolve(statement.get(...args)??null); },
        all() { return Promise.resolve({success:true,results:statement.all(...args)}); },
        execute() {
          if (/^\s*SELECT\b/i.test(query)) return {success:true,results:statement.all(...args),meta:{changes:0}};
          const result=statement.run(...args);return {success:true,results:[],meta:{changes:Number(result.changes)}};
        },
        run() { return Promise.resolve(this.execute()); },
      };
    },
    batch(statements) {
      sql.exec('BEGIN IMMEDIATE');
      try {const data=statements.map(statement=>statement.execute());sql.exec('COMMIT');return Promise.resolve(data);}
      catch(error) {sql.exec('ROLLBACK');throw error;}
    },
  };
  const cache = new Map(), root = fileURLToPath(new URL('../',import.meta.url));
  function load(file) {
    const path = typeof file === 'string' ? file : fileURLToPath(file);
    if (cache.has(path)) return cache.get(path).exports;
    const mod = {exports:{}}; cache.set(path,mod);
    const localRequire = createRequire(path);
    const require = name => {
      if (name === 'cloudflare:workers') return {env:environment};
      const destination = resolve(dirname(path),name);
      if (destination === resolve(root,'db')) return {getD1:()=>db};
      if (name.startsWith('.') && existsSync(destination+'.ts')) return load(destination+'.ts');
      return localRequire(name);
    };
    const code = ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    new Function('require','module','exports',code)(require,mod,mod.exports);
    return mod.exports;
  }
  const history = load(new URL('../app/server/erp-assistant-history.ts',import.meta.url));
  const historyRoute = () => load(new URL('../app/api/erp-assistant/history/route.ts',import.meta.url));
  const imageRoute = () => load(new URL('../app/api/erp-assistant/image/route.ts',import.meta.url));
  const request = (path,{session='s1',headers={},...init}={}) => new Request(origin+path, {...init,headers:{...(session?{cookie:`bpa_session=${session}`} : {}),...headers}});
  const historyGet = (session='s1',query='') => historyRoute().GET(request('/api/erp-assistant/history'+query,{session}));
  const upload = (id,body=png,{type='image/png',session='s1',from=origin}={}) => imageRoute().POST(request('/api/erp-assistant/image',{
    session,method:'POST',body,duplex:'half',headers:{...(from?{origin:from}:{}),'Content-Type':type,'Idempotency-Key':id},
  }));
  // Construct archives written by releases which allowed uploads. Today's public POST is tested separately.
  async function seedPreviousAttachment(id, body=png, {type='image/png',session='s1'}={}) {
    const {uploadAssistantImage}=load(new URL('../app/server/erp-assistant-images.ts',import.meta.url));
    const {assistantPrivateJson,assistantPrivateError}=load(new URL('../app/server/erp-assistant-private-http.ts',import.meta.url));
    const upload=request('/api/erp-assistant/image',{session,method:'POST',body,duplex:'half',
      headers:{origin,'Content-Type':type,'Idempotency-Key':id}});
    try {
      return assistantPrivateJson({image:await uploadAssistantImage(session==='s2'?'U2':'U1',upload)},201);
    } catch (error) {return assistantPrivateError(error);}
  }
  const imageGet = (id,session='s1') => imageRoute().GET(request('/api/erp-assistant/image?imageId='+id,{session}));
  const fingerprint=async()=>{
    const auth=load(new URL('../db/auth.ts',import.meta.url));
    const {assistantAccessFingerprint}=load(new URL('../app/server/erp-assistant-access.ts',import.meta.url));
    return assistantAccessFingerprint(await auth.requireSessionUser(request('/assistant')));
  };
  const accounts = load(new URL('../app/server/erp-assistant-account.ts', import.meta.url));
  accounts.registerSyntheticAssistantAccount('U1');
  accounts.registerSyntheticAssistantAccount('U2');
  return {sql,bucket,environment,load,history,historyGet,upload,seedPreviousAttachment,imageGet,request,historyRoute,imageRoute,fingerprint};
}

const source = {label:'برنامهٔ تولید',href:'/?view=plan',readAt:'2026-11-28T10:00:00.000Z'};

test('a historic ungrounded reply keeps its identity but stays hidden after ERP permissions change', async t => {
  const f = await fixture(t), requestId = random();
  const question = 'سلام و احوالپرسی';
  const initial = { requestId, question, mode: 'auto', accessFingerprint: 'a'.repeat(64) };
  assert.equal((await f.history.beginAssistantTurn('U1', initial)).status, 'claimed');
  assert.equal(await f.history.completeAssistantTurn('U1',requestId,{answer:'درود',sources:[],mode:'chat'}),true);
  const replay = await f.history.beginAssistantTurn('U1', { ...initial, accessFingerprint: null });
  assert.equal(replay.status, 'replay');
  assert.equal(replay.turn.mode, 'chat');
  assert.equal(replay.turn.answer,null);
  assert.equal(replay.turn.redacted,true);
  assert.equal((await f.history.beginAssistantTurn('U1', { ...initial, question:'پرسش دیگر' })).status,'conflict');
  assert.equal((await (await f.historyGet()).json()).turns[0].answer,null);
  assert.equal((await (await f.historyGet('s2')).json()).turns.length,0);
});

test('auto turns that read real ERP data keep effective ERP scope on reload and same-ID replay', async t => {
  const f = await fixture(t), requestId = random(), stamp = 'a'.repeat(64);
  const input = { requestId, question:'کسری برنامه', mode:'auto', accessFingerprint:stamp };
  assert.equal((await f.history.beginAssistantTurn('U1',input)).status,'claimed');
  assert.equal(await f.history.completeAssistantTurn('U1',requestId,{answer:'مقدار ERP',sources:[source],mode:'erp'}),true);
  const replay = await f.history.beginAssistantTurn('U1',input);
  assert.equal(replay.status,'replay');
  assert.equal(replay.turn.mode,'erp');
  assert.equal((await f.history.beginAssistantTurn('U1',{...input,accessFingerprint:null})).status,'access_changed');
  const current = await f.history.readAssistantHistory('U1','default',null,null,stamp);
  assert.equal(current.turns[0].answer,'مقدار ERP');
  const denied = await f.history.readAssistantHistory('U1','default',null,null,'b'.repeat(64));
  assert.equal(denied.turns[0].redacted,true);
  assert.equal(denied.turns[0].answer,null);
  assert.deepEqual(denied.turns[0].sources,[]);
});

test('persisted turns reload only for the owner with bounded conversational context', async t => {
  const f = await fixture(t), requestId = random();
  const question = 'پیام خصوصی شمارهٔ یک';
  assert.deepEqual(await f.history.beginAssistantTurn('U1',{requestId,question,mode:'chat'}),{status:'claimed',history:[]});
  assert.equal(await f.history.completeAssistantTurn('U2',requestId,{answer:'مزاحم',sources:[]}),false);
  assert.equal(await f.history.completeAssistantTurn('U1',requestId,{answer:'پاسخ مشروط',sources:[source]}),false);
  assert.equal(await f.history.completeAssistantTurn('U1',requestId,{answer:'پاسخ مشروط',sources:[]}),true);
  const replay = await f.history.beginAssistantTurn('U1',{requestId,question,mode:'chat'});
  assert.equal(replay.status,'replay');
  assert.deepEqual(replay.turn.sources,[]);
  assert.equal((await f.history.beginAssistantTurn('U1',{requestId,question:'متن متفاوت',mode:'chat'})).status,'conflict');
  assert.equal((await f.history.beginAssistantTurn('U1',{requestId,question,mode:'erp',accessFingerprint:'a'.repeat(64)})).status,'conflict');
  const history = await (await f.historyGet()).json();
  assert.equal(history.turns[0].question,question);
  assert.equal(history.turns[0].answer,null);
  assert.equal(history.turns[0].redacted,true);
  assert.equal(history.turns[0].conversationId,'default');
  assert.equal(history.conversations[0].id,'default');
  assert.deepEqual((await (await f.historyGet('s2')).json()).turns,[]);
  assert.equal((await f.historyGet('sx')).status,401);
  assert.equal((await f.historyGet('')).status,401);
  const next = await f.history.beginAssistantTurn('U1',{requestId:random(),question:'سؤال پیگیری',mode:'chat'});
  assert.deepEqual(next.history,[]);
});

test('same-conversation claims and stale retries are fenced while a separate conversation can continue', async t => {
  const f=await fixture(t), a={requestId:random(),question:'اول',mode:'chat'}, b={requestId:random(),question:'دوم',mode:'chat'};
  const initial=await Promise.all([f.history.beginAssistantTurn('U1',a),f.history.beginAssistantTurn('U1',a),f.history.beginAssistantTurn('U1',b)]);
  assert.deepEqual(initial.map(x=>x.status).sort(),['claimed','in_progress','in_progress']);
  const conversationId=random(), c={requestId:random(),question:'مستقل',conversationId,mode:'chat'};
  assert.equal((await f.history.beginAssistantTurn('U1',c)).status,'claimed');
  assert.equal(await f.history.completeAssistantTurn('U1',c.requestId,{answer:'مستقل',sources:[]}),true);
  assert.equal((await (await f.historyGet('s1','?conversationId='+conversationId)).json()).turns.length,1);
  assert.equal((await (await f.historyGet('s2','?conversationId='+conversationId)).json()).turns.length,0);
  f.sql.exec("UPDATE erp_assistant_turns SET lease_until=0 WHERE owner_user_id='U1' AND status='pending'");
  assert.equal(await f.history.completeAssistantTurn('U1',a.requestId,{answer:'پاسخ دیرهنگام',sources:[]}),false);
  assert.equal((await f.history.beginAssistantTurn('U1',a)).status,'failed');
  assert.equal((await f.history.beginAssistantTurn('U1',b)).status,'claimed');
  await f.history.failAssistantTurn('U1',b.requestId);
  assert.equal((await f.history.beginAssistantTurn('U1',b)).status,'failed');
});

test('single upload stays private on the real FileBucket and identical concurrent retries share one object',async t=>{
  const f=await fixture(t), id=random();
  const uploads=await Promise.all([f.seedPreviousAttachment(id),f.seedPreviousAttachment(id)]);
  assert.ok(uploads.every(response=>response.ok));
  const [{image:left},{image:right}]=await Promise.all(uploads.map(response=>response.json()));
  assert.deepEqual(left,right);
  assert.deepEqual(Object.keys(left).sort(),['contentType','href','id']);
  const file=await f.imageGet(left.id);
  assert.equal(file.headers.get('content-type'),'image/png');
  assert.equal(file.headers.get('cache-control'),'private, no-store');
  assert.equal(file.headers.get('cross-origin-resource-policy'),'same-origin');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),png);
  assert.equal((await f.imageGet(left.id,'s2')).status,404);
  assert.equal((await f.imageGet(left.id,'sx')).status,401);
  assert.equal((await f.bucket.list()).objects.length,1);
  assert.equal((await f.history.beginAssistantTurn('U2',{requestId:left.id,question:'غیرمجاز',imageId:left.id,mode:'chat'})).status,'image_not_found');
  const requestId=left.id;
  assert.equal((await f.history.beginAssistantTurn('U1',{requestId,question:'تصویر خودم',imageId:left.id,mode:'chat'})).status,'claimed');
  assert.equal(await f.history.completeAssistantTurn('U1',requestId,{answer:'توصیف',sources:[]}),true);
  assert.deepEqual((await (await f.historyGet()).json()).turns[0].image,left);
});

test('malformed or oversized formats and cross-origin requests never materialize images',async t=>{
  const f=await fixture(t);
  const disabled=await f.upload(random());
  assert.equal(disabled.status,400);
  assert.equal((await disabled.json()).error.code,'EXTERNAL_FILE_DISABLED');

  assert.equal((await f.upload(random(),png,{from:'https://other.test'})).status,403);
  assert.equal((await f.upload(random(),png,{from:''})).status,403);
  assert.equal((await f.upload(random(),png,{session:'sx'})).status,401);
  assert.equal((await f.seedPreviousAttachment(random(),png,{type:'image/jpeg'})).status,415);
  assert.equal((await f.seedPreviousAttachment(random(),png.subarray(0,24))).status,415);
  assert.equal((await f.seedPreviousAttachment(random(),Buffer.concat([png,Buffer.from('<svg/>')]))).status,415);
  assert.equal((await f.seedPreviousAttachment(random(),Buffer.alloc(4*1024*1024+1))).status,413);
  assert.equal((await f.seedPreviousAttachment('https://external.test/image',png)).status,400);
  assert.equal((await f.bucket.list()).objects.length,0);
  assert.equal((await f.historyRoute().GET(f.request('/api/erp-assistant/history?userId=U2'))).status,400);
  assert.equal((await f.historyRoute().GET(f.request('/api/erp-assistant/history',{headers:{'sec-fetch-site':'cross-site'}}))).status,403);
});

test('real JPEG and WebP uploads respect same-request identity, quota and the feature switch',async t=>{
  const f=await fixture(t);
  const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCZAKIZ/9k=','base64');
  const webp=Buffer.from('UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoCAAMAAUAmJaACdLoAA5gA/vBTH+j64RZGX/7Gb/56P/z0f6hgAA==','base64');
  const id=random();
  assert.equal((await f.seedPreviousAttachment(id,jpeg,{type:'image/jpeg'})).status,201);
  assert.equal((await f.seedPreviousAttachment(id,webp,{type:'image/webp'})).status,409);
  assert.equal((await f.seedPreviousAttachment(random(),webp,{type:'image/webp'})).status,201);
  await assert.rejects(()=>f.history.beginAssistantTurn('U1',{requestId:random(),question:'عدم مالکیت درخواست',imageId:id,mode:'chat'}),/INVALID_ARGUMENTS/);
  await assert.rejects(()=>f.history.beginAssistantTurn('U1',{requestId:id,question:'حالت ناسازگار',imageId:id}),/INVALID_ARGUMENTS/);
  for(let i=0;i<6;i++)assert.equal((await f.seedPreviousAttachment(random())).status,201);
  assert.equal((await f.seedPreviousAttachment(random())).status,429);
  assert.equal((await f.seedPreviousAttachment(id,jpeg,{type:'image/jpeg'})).status,201);
  assert.equal((await f.seedPreviousAttachment(id,jpeg,{type:'image/jpeg',session:'s2'})).status,201);
  process.env.BPA_ERP_ASSISTANT_ENABLED='0';
  assert.equal((await f.upload(random(),png,{session:'s2'})).status,400);
  assert.equal((await f.imageGet(id)).status,200);
  assert.equal((await f.historyGet()).status,200);
  process.env.BPA_ERP_ASSISTANT_ENABLED='1';
  delete process.env.BPA_ERP_ASSISTANT_OPENAI_API_KEY;
  assert.equal((await f.upload(random(),png,{session:'s2'})).status,400);
  process.env.BPA_ERP_ASSISTANT_OPENAI_API_KEY='sk-proj-'+'fixture'.repeat(8);
  f.sql.exec("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('U2','purchase',0,0,0,0,'U1')");
  assert.equal((await f.seedPreviousAttachment(random(),png,{session:'s2'})).status,201);
  assert.equal((await f.bucket.list()).objects.length,10);
});

test('host migration matches Drizzle bytes and detects schema drift even with its marker',async()=>{
  const migration=releaseMigrations.find(row=>row.id==='0159-erp-assistant-private-history');
  assert.equal(migration?.mode,'additive');
  const local=new URL('../drizzle/'+migration.file,import.meta.url);
  const packed=new URL('../deployment/node-host/release-migrations/'+migration.file,import.meta.url);
  assert.deepEqual(readFileSync(local),readFileSync(packed));
  const db=new DatabaseSync(':memory:');
  try {
    db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY); INSERT INTO factory_users VALUES('KEEP');");
    const options={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
    assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[migration.id]);
    assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);
    assert.equal(db.prepare('SELECT id FROM factory_users').get().id,'KEEP');
    db.exec('ALTER TABLE erp_assistant_turns ADD COLUMN unexpected TEXT');
    await assert.rejects(()=>applyPublisherReleaseMigrations(db,options),/ERP_ASSISTANT_PRIVATE_HISTORY_SCHEMA_MISMATCH/);
  } finally { db.close(); }
});

test('an ERP turn rejects idempotent replay after its saved authorization scope changes',async t=>{
  const f=await fixture(t), requestId=random();
  const base={requestId,question:'موجودی انبار مجاز',accessFingerprint:'a'.repeat(64)};
  assert.equal((await f.history.beginAssistantTurn('U1',base)).status,'claimed');
  assert.equal(await f.history.completeAssistantTurn('U1',requestId,{answer:'موجودی خصوصی ۴۲',sources:[source]}),true);
  assert.equal((await f.history.beginAssistantTurn('U1',base)).status,'replay');
  assert.deepEqual(await f.history.beginAssistantTurn('U1',{...base,accessFingerprint:'b'.repeat(64)}),{status:'access_changed'});
  assert.deepEqual(await f.history.beginAssistantTurn('U1',{...base,accessFingerprint:undefined}),{status:'access_changed'});
  const next = await f.history.beginAssistantTurn('U1',{...base,requestId:random()});
  assert.deepEqual(next.history,[]);
});


test('rolling quota allows 36 new turns, counts failed attempts, and leaves replays and other owners alone',async t=>{
  const f=await fixture(t);
  const requests=Array.from({length:37},()=>({requestId:random(),conversationId:random(),question:'گفت‌وگو',mode:'chat'}));
  const claims=await Promise.all(requests.map(call=>f.history.beginAssistantTurn('U1',call)));
  assert.equal(claims.filter(row=>row.status==='claimed').length,36);
  assert.equal(claims.filter(row=>row.status==='turn_limit').length,1);
  assert.equal(claims[35].status,'claimed');
  assert.equal(claims[36].status,'turn_limit');
  assert.equal(await f.history.completeAssistantTurn('U1',requests[0].requestId,{answer:'پاسخ محفوظ',sources:[]}),true);
  await Promise.all(requests.slice(1).map(call=>f.history.failAssistantTurn('U1',call.requestId)));
  assert.deepEqual(await f.history.beginAssistantTurn('U1',requests[36]),{status:'turn_limit'});
  assert.equal((await f.history.beginAssistantTurn('U1',requests[0])).status,'replay');
  assert.equal((await f.history.beginAssistantTurn('U1',requests[1])).status,'failed');
  assert.equal((await f.history.beginAssistantTurn('U2',requests[36])).status,'claimed');
  assert.equal(f.sql.prepare("SELECT COUNT(*) AS count FROM erp_assistant_turns WHERE owner_user_id='U1'").get().count,36);
  f.sql.prepare("UPDATE erp_assistant_turns SET created_at='2000-01-01T00:00:00.000Z' WHERE owner_user_id=? AND request_id=?").run('U1',requests[1].requestId);
  assert.equal((await f.history.beginAssistantTurn('U1',requests[36])).status,'claimed');
});

test('same active owner loses ERP answers and links immediately after warehouse scope revocation; historic general output remains archived',async t=>{
  const f=await fixture(t);
  f.sql.exec(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES
    ('U1-WH-P','آزمایشی','warehouse',1,0,0,0),('U1-WH-S','آزمایشی','warehouse:stock',1,0,0,0);
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view) VALUES('TEMP-WH','clean','U1',1);`);
  const grant=await f.fingerprint();
  assert.match(grant,/^[a-f0-9]{64}$/);
  const erp={requestId:random(),question:'موجودی چقدر است؟',accessFingerprint:grant};
  assert.equal((await f.history.beginAssistantTurn('U1',erp)).status,'claimed');
  assert.equal(await f.history.completeAssistantTurn('U1',erp.requestId,{answer:'ERP-PRIVATE-42',sources:[source]}),true);
  const chat={requestId:random(),question:'سلام',mode:'chat'};
  assert.equal((await f.history.beginAssistantTurn('U1',chat)).status,'claimed');
  assert.equal(await f.history.completeAssistantTurn('U1',chat.requestId,{answer:'گفت‌وگوی عادی محفوظ',sources:[]}),true);
  const before=await (await f.historyGet()).json();
  assert.equal(before.turns[0].answer,'ERP-PRIVATE-42');
  assert.deepEqual(before.turns[0].sources,[source]);
  assert.ok(!JSON.stringify(before).includes(grant));
  f.sql.exec("DELETE FROM warehouse_user_access WHERE id='TEMP-WH'");
  const revoked=await f.fingerprint();
  assert.notEqual(grant,revoked);
  const after=await (await f.historyGet()).json();
  assert.equal(after.turns[0].answer,null);
  assert.equal(after.turns[0].redacted,true);
  assert.deepEqual(after.turns[0].sources,[]);
  assert.equal(after.turns[1].answer,null);
  assert.equal(after.turns[1].redacted,true);
  assert.deepEqual(await f.history.beginAssistantTurn('U1',{...erp,accessFingerprint:revoked}),{status:'access_changed'});
  assert.equal(f.sql.prepare('SELECT answer FROM erp_assistant_turns WHERE request_id=?').get(erp.requestId).answer,'ERP-PRIVATE-42');
});

test('one previously assigned task redacts only its dependent answer after reassignment, not completion',async t=>{
  const f=await fixture(t);
  f.sql.exec(`INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES
    ('U1-DASH','آزمایشی','dashboard',1,0,0,0),('U1-TASK','آزمایشی','dashboard:tasks',1,0,0,0);
    INSERT INTO tasks(id,title,assignee_user_id,created_by_user_id,created_by_name)
      VALUES('TASK-FENCED','آزمایشی','U1','U1','آزمایشی');`);
  const grant=await f.fingerprint();
  assert.match(grant,/^[a-f0-9]{64}$/);
  const dependent={requestId:random(),question:'وظیفهٔ من',accessFingerprint:grant};
  const independent={requestId:random(),question:'خرید باز',accessFingerprint:grant};
  assert.equal((await f.history.beginAssistantTurn('U1',dependent)).status,'claimed');
  await assert.rejects(()=>f.history.completeAssistantTurn('U1',dependent.requestId,{answer:'دور از دامنه',sources:[source],requiredTaskIds:['/api/tasks']}),/INVALID_ARGUMENTS/);
  assert.equal(await f.history.completeAssistantTurn('U1',dependent.requestId,{answer:'TASK-PRIVATE-RESULT',sources:[source],requiredTaskIds:['TASK-FENCED','TASK-FENCED']}),true);
  assert.equal((await f.history.beginAssistantTurn('U1',independent)).status,'claimed');
  assert.equal(await f.history.completeAssistantTurn('U1',independent.requestId,{answer:'خرید پابرجا',sources:[source]}),true);
  f.sql.exec("UPDATE tasks SET status='done' WHERE id='TASK-FENCED'");
  assert.equal((await (await f.historyGet()).json()).turns[0].answer,'TASK-PRIVATE-RESULT');
  assert.equal((await f.history.beginAssistantTurn('U1',dependent)).status,'replay');
  f.sql.exec("UPDATE tasks SET assignee_user_id='U2' WHERE id='TASK-FENCED'");
  assert.equal(await f.fingerprint(),grant,'global scope must not change on routine task edits');
  const history=await (await f.historyGet()).json();
  assert.equal(history.turns[0].redacted,true);
  assert.equal(history.turns[0].answer,null);
  assert.deepEqual(history.turns[0].sources,[]);
  assert.equal(history.turns[1].answer,'خرید پابرجا');
  assert.ok(!JSON.stringify(history).includes('TASK-FENCED'));
  assert.deepEqual(await f.history.beginAssistantTurn('U1',dependent),{status:'access_changed'});
});

test('purchase inbox history rechecks returned requests and the overflow row and hides old replies without evidence', async t => {
  const f = await fixture(t);
  f.sql.exec("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('test-purchase','آزمایشی','purchase',1,0,0,0)");
  const insert = f.sql.prepare("INSERT INTO purchase_requests(id,request_no,status,subject,requested_by_user_id,requested_by_name) VALUES(?,?,'pending','خرید آزمایشی','U1','اول')");
  for (let i=0; i<11; i++) insert.run('test-'+i,'TEST-'+i);
  const request = f.request('/assistant');
  const {runErpAssistantReadTool} = f.load(new URL('../app/server/erp-read-tools.ts',import.meta.url));
  const result = await runErpAssistantReadTool(request, {name:'open_purchase_requests',args:{}});
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(result.data.requests.length,10);
  assert.equal(result.data.hasMore,true);
  const proof = result.purchaseEvidence;
  assert.equal(proof.rowIds.length,11);
  const turn = {requestId:random(),question:'درخواست‌های خرید باز',mode:'erp',accessFingerprint:await f.fingerprint()};
  assert.equal((await f.history.beginAssistantTurn('U1',turn,request)).status,'claimed');
  const report = {kind:proof.kind,access:proof,fileBase:'خرید',formats:[]};
  const answer = 'پاسخ آزمایشی خرید';
  assert.equal(await f.history.completeAssistantTurn('U1',turn.requestId,{answer,sources:[result.source],reports:[report]}),true);
  const read = async () => (await (await f.historyGet()).json()).turns[0];
  const replay = async () => (await f.history.beginAssistantTurn('U1',turn,request)).status;
  assert.equal((await read()).answer,answer);
  assert.equal(await replay(),'replay');
  const reassign = f.sql.prepare('UPDATE purchase_requests SET requested_by_user_id=? WHERE id=?');
  for (const id of [proof.rowIds[0],proof.rowIds.at(-1)]) {
    reassign.run('U2',id);
    assert.deepEqual((await read()).sources,[]);
    assert.equal((await read()).answer,null);
    assert.equal(await replay(),'access_changed');
    reassign.run('U1',id);
    assert.equal((await read()).answer,answer);
  }
  f.sql.prepare('UPDATE erp_assistant_turns SET sources=? WHERE request_id=?').run(JSON.stringify([result.source]),turn.requestId);
  assert.equal((await read()).redacted,true);
  assert.equal(await replay(),'access_changed');
});
