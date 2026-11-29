import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { applyPublisherReleaseMigrations, releaseMigrations } from '../deployment/node-host/release-migrations.mjs';
import { shortageFixture } from './fixtures/production-plan-shortages-api.mjs';
import { seedAssistantFinishedGoods } from './fixtures/erp-assistant-data.mjs';

const origin = 'http://synthetic.invalid';
const aliasPath = '/api/erp-assistant/aliases';
const seed = {alias:'10e2ghulu', kind:'products', code:'BPD-10', name:'تروکار 10 دوقلو', builtIn:true};
const personal = {alias:'دوقلوی نمونه', kind:'products', code:'BPD-10', confirmed:true};

function fixture(t) {
  const f = shortageFixture({assistantEnvironment:{}});
  t.after(f.close);
  const grant = f.sql.prepare(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
    VALUES('usr-abdoli',?,1,0,0,0,'usr-milad-zamani') ON CONFLICT(user_id,view_id) DO UPDATE SET can_view=1`);
  for (const scope of ['bom','bom:products']) grant.run(scope);
  const route = () => f.load(new URL('../app/api/erp-assistant/aliases/route.ts', import.meta.url));
  function call(method='GET', body, session='SYN-planner', from=origin) {
    const headers = new Headers();
    if (session) headers.set('Cookie', 'bpa_session='+session);
    if (from !== null) headers.set('Origin',from);
    if (body !== undefined) headers.set('Content-Type','application/json');
    return route()[method](new Request(origin+aliasPath,{method,headers,body:JSON.stringify(body)}));
  }
  return {...f, call};
}

test('approved product alias requires a currently visible canonical target', async t => {
  const f = fixture(t);
  const reply = await f.call();
  assert.equal(reply.status,200);
  assert.match(reply.headers.get('cache-control'), /private, no-store/);
  assert.deepEqual((await reply.json()).aliases,[seed]);
  assert.deepEqual((await (await f.call('GET',undefined,'SYN-other')).json()).aliases,[]);
  assert.equal((await f.call('GET',undefined,null)).status,401);
  assert.equal((await f.call('GET',undefined,'SYN-planner','https://another.invalid')).status,403);
  f.sql.exec("UPDATE products SET is_active=0 WHERE id='P'");
  assert.deepEqual((await (await f.call()).json()).aliases,[]);
});

test('an explicitly confirmed alias is stored for the account and its target access is revalidated', async t => {
  const f = fixture(t);
  seedAssistantFinishedGoods(f);
  assert.equal((await f.call('POST',{...personal,confirmed:false})).status,400);
  assert.equal((await f.call('POST',{...personal,ownerUserId:'other'})).status,400);
  assert.equal((await f.call('POST',personal,'SYN-planner',null)).status,403);
  assert.equal((await f.call('POST',personal,'SYN-other')).status,404);
  assert.equal((await f.call('POST',{...personal,code:'DOES-NOT-EXIST'})).status,404);
  assert.equal((await f.call('POST',{...personal,alias:'۱۰ e۲ GHULU'})).status,409);
  const saved = {...seed,alias:personal.alias,builtIn:false};
  const reply = await f.call('POST',personal);
  assert.equal(reply.status,200);
  assert.deepEqual((await reply.json()).alias,saved);
  assert.deepEqual((await (await f.call()).json()).aliases,[seed,saved]);
  assert.deepEqual((await (await f.call('GET',undefined,'SYN-other')).json()).aliases,[]);
  assert.equal((await f.call('POST',personal)).status,200);
  f.sql.exec("INSERT INTO products(id,code,name) VALUES('NEW','BPD-12','تروکار ۱۲ دوقلو')");
  assert.equal((await f.call('POST',{...personal,code:'BPD-12'})).status,409);
  assert.equal(f.sql.prepare("SELECT count(*) AS n FROM audit_events WHERE entity_type='assistant-alias' AND action='confirm'").get().n,1);
  assert.ok(!JSON.stringify(f.sql.prepare("SELECT * FROM audit_events WHERE entity_type='assistant-alias'").all()).includes(personal.alias));
  const { findAssistantAliasRefs } = f.load(new URL('../app/server/erp-assistant-aliases.ts', import.meta.url));
  assert.deepEqual(await findAssistantAliasRefs('usr-abdoli','موجودی (دوقلوی نمونه) کجاست؟'),
    [{alias:personal.alias,kind:'products',targetId:'P'}]);
  assert.deepEqual(await findAssistantAliasRefs('other','دوقلوی نمونه'),[]);
  assert.deepEqual(await findAssistantAliasRefs('other','موجودی ۱۰ e ٢ GHULU چقدر است؟'),
    [{alias:seed.alias,kind:'products',targetCode:'BPD-10'}]);
  assert.deepEqual(await findAssistantAliasRefs('other','x10e2ghulu 10e2ghulu30'),[]);
  f.sql.exec("UPDATE products SET code='BPD-10-RENAMED' WHERE id='P'; UPDATE products SET code='BPD-10' WHERE id='NEW'");
  const renamed = (await (await f.call()).json()).aliases;
  assert.equal(renamed.find(row => !row.builtIn).code,'BPD-10-RENAMED');
  assert.equal(renamed.some(row => row.builtIn),false);
  f.sql.exec("UPDATE user_permission_overrides SET can_view=0 WHERE user_id='usr-abdoli' AND view_id IN ('bom','bom:products')");
  assert.deepEqual((await (await f.call()).json()).aliases,[]);
  assert.equal((await f.call('DELETE',{alias:personal.alias,confirmed:true},'SYN-other')).status,204);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM erp_assistant_aliases').get().n,1);
  assert.equal((await f.call('DELETE',{alias:personal.alias,confirmed:true})).status,204);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM erp_assistant_aliases').get().n,0);
  assert.equal(f.sql.prepare("SELECT count(*) AS n FROM audit_events WHERE entity_type='assistant-alias' AND action='forget'").get().n,1);
});

test('aliases resolve across allowed equipment, inventory, people and accounts with no hidden targets', async t => {
  const f = fixture(t);
  f.sql.exec(`
    INSERT INTO master_definitions(id,category,code,name) VALUES('EQUIP','machine','EQUIP-1','دستگاه نمونه');
    INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view) VALUES('ALIAS-CLEAN','clean','usr-abdoli',1);
    INSERT INTO personnel(id,personnel_no,full_name) VALUES
      ('PERSON-A','PERSON-1','همکار نمونه'),('PERSON-H','PERSON-2','همکار خصوصی');
    INSERT INTO daily_report_penalty_links(user_id,personnel_id,source) VALUES
      ('usr-abdoli','PERSON-A','fixture'),('other','PERSON-H','fixture');
    INSERT INTO finance_accounts(id,account_type,name,created_by_user_id,created_by_name,iban) VALUES
      ('CASH-1','petty_cash','تنخواه نمونه','usr-abdoli','آزمایشی','SECRET-IBAN'),
      ('CASH-2','petty_cash','تنخواه خصوصی','other','آزمایشی','SECRET-IBAN');
  `);
  const permission = f.sql.prepare(`INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id)
    VALUES('usr-abdoli',?,1,0,0,0,'usr-milad-zamani')`);
  for (const scope of ['master-definitions','warehouse','warehouse:stock','warehouse:catalog','finance','leave']) permission.run(scope);
  const cases = [
    ['دستگاه خط','master-definitions','EQUIP-1','دستگاه نمونه'],
    ['قطعه خط','inventory-catalog','ET-REAL','قطعه واقعی'],
    ['همکار خط','leave-people','PERSON-1','همکار نمونه'],
    ['حساب خط','finance-accounts','CASH-1','تنخواه نمونه'],
  ];
  for (const [alias,kind,code,name] of cases) {
    const response = await f.call('POST',{alias,kind,code,confirmed:true});
    assert.equal(response.status,200,`${kind}: ${await response.clone().text()}`);
    assert.deepEqual((await response.json()).alias,{alias,kind,code,name,builtIn:false});
  }
  for (const [kind,code] of [['leave-people','PERSON-2'],['finance-accounts','CASH-2'],['payroll-people','PERSON-1']]) {
    const response = await f.call('POST',{alias:'مورد خصوصی',kind,code,confirmed:true});
    assert.equal(response.status,404);
    assert.doesNotMatch(await response.text(),/PERSON-2|CASH-2|خصوصی|SECRET-IBAN/);
  }
  permission.run('payroll');
  const payroll = await f.call('POST',{alias:'کارکرد خط',kind:'payroll-people',code:'PERSON-1',confirmed:true});
  assert.equal(payroll.status,200);
  f.sql.exec("DELETE FROM user_permission_overrides WHERE user_id='usr-abdoli' AND view_id IN ('finance','master-definitions')");
  const aliases = (await (await f.call()).json()).aliases;
  assert.equal(aliases.some(alias => alias.kind === 'finance-accounts' || alias.kind === 'master-definitions'),false);
});

test('alias migration is mirrored and validates its schema on replay', async t => {
  const f = fixture(t);
  const migration = releaseMigrations.find(entry => entry.id === '0161-erp-assistant-aliases');
  assert.ok(migration);
  const digest = path => createHash('sha256').update(readFileSync(new URL(path,import.meta.url))).digest('hex');
  assert.equal(digest('../drizzle/'+migration.file),digest('../deployment/node-host/release-migrations/'+migration.file));
  const options = {environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
  assert.deepEqual(await applyPublisherReleaseMigrations(f.sql,options),{applied:[migration.id]});
  assert.deepEqual(await applyPublisherReleaseMigrations(f.sql,options),{applied:[]});
  f.sql.exec('DROP TABLE erp_assistant_aliases; CREATE TABLE erp_assistant_aliases(id TEXT PRIMARY KEY)');
  await assert.rejects(applyPublisherReleaseMigrations(f.sql,options),{message:'ERP_ASSISTANT_ALIASES_SCHEMA_MISMATCH'});
});
