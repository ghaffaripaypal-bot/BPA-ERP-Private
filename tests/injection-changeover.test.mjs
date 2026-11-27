import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import ts from 'typescript';
import { applyPublisherReleaseMigrations, releaseMigrations } from '../deployment/node-host/release-migrations.mjs';

const root = new URL('../', import.meta.url);
const migration = new URL('drizzle/0158_injection_changeover_times.sql', root);
const routePath = new URL('app/api/injection-changeovers/route.ts', root);
const moduleUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const rights = new Set(['injection-plan:view', 'injection-plan:record', 'injection-plan:execute:view']);
const actor = (id = 'usr-arefnia', allowed = rights) => ({ id, displayName: 'عارف‌نیا', allowed });

async function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE master_definitions (
      id TEXT PRIMARY KEY, category TEXT, code TEXT, name TEXT, is_active INTEGER NOT NULL
    );
    INSERT INTO master_definitions VALUES
      ('M1','machine','INJ-ONE','۱۲۰-۱',1),
      ('M2','machine','INJ-TWO','۱۲۰-۲',1),
      ('F1','mold','TM01','قالب نمونه',1),
      ('F2','mold','TM02','قالب غیرفعال',0),
      ('O1','material','MAT01','ماده نمونه',1);
    CREATE TABLE factory_users (id TEXT PRIMARY KEY, is_active INTEGER NOT NULL);
    INSERT INTO factory_users VALUES ('usr-arefnia',1), ('other',1);
  `);
  db.exec(readFileSync(migration, 'utf8'));
  let activeActor = actor();
  const d1 = { prepare(sql) {
    const prepared = db.prepare(sql);
    let args = [];
    return {
      bind(...values) { args = values; return this; },
      async first() { return prepared.get(...args) ?? null; },
      async all() { return { results: prepared.all(...args) }; },
    };
  }};
  globalThis.__changeoverFixture = { d1, session: () => activeActor };
  const mockAuth = moduleUrl(`
    export async function requireSessionUser() {
      const user = globalThis.__changeoverFixture.session();
      if (!user) throw Error('AUTH_REQUIRED');
      return user;
    }
    export async function hasRolePermission(user, view, access) { return user.allowed.has(view + ':' + access); }
    export async function requireRolePermission(user, view, access) {
      if (!await hasRolePermission(user, view, access)) throw Error('ROLE_PERMISSION_DENIED');
    }
  `);
  const mockRuntime = moduleUrl('export const getRuntimeD1 = () => globalThis.__changeoverFixture.d1;');
  const source = readFileSync(routePath, 'utf8').replace(/(['"])(\.{1,2}\/[^'"]+)\1/g, (full, quote, specifier) => {
    if (specifier.endsWith('/auth')) return JSON.stringify(mockAuth);
    if (specifier.endsWith('/runtime-schema')) return JSON.stringify(mockRuntime);
    return JSON.stringify(new URL(specifier, routePath).href);
  });
  const handler = await import(moduleUrl(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText));
  const url = 'https://erp.invalid/api/injection-changeovers';
  const read = () => handler.GET(new Request(url));
  const save = (row = {}, origin = 'https://erp.invalid') => handler.POST(new Request(url, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({
      machineId: 'M1', machineDefinitionCode: 'INJ-ONE', moldId: 'F1', moldCode: 'TM01',
      removeMinutes: '۱۲', setupMinutes: '۲۸', expectedRevision: 0, ...row,
    }),
  }));
  return { db, d1, read, save, as(user) { activeActor = user; } };
}

test('changeover standards are active immediately, revisioned per pair and resilient to a stale save', async t => {
  const f = await fixture(t);
  assert.equal((await (await f.read()).json()).rows.length, 0);
  assert.equal((await f.save()).status, 201);
  assert.equal((await f.save()).status, 409);
  const edits = await Promise.all([
    f.save({ expectedRevision: 1, setupMinutes: 31 }),
    f.save({ expectedRevision: 1, setupMinutes: 32 }),
  ]);
  assert.deepEqual(edits.map(result => result.status).sort(), [201, 409]);
  const winningRevision = await edits.find(result => result.status === 201).json();
  assert.equal((await f.save({ machineId: 'M2', machineDefinitionCode: 'INJ-TWO', removeMinutes: 0 })).status, 201);
  const payload = await (await f.read()).json();
  assert.equal(payload.canRecord, true);
  assert.deepEqual(payload.rows.map(({ machineCode,moldCode,removeMinutes,revision }) =>
    [machineCode,moldCode,removeMinutes,revision]), [['۱۲۰-۱','TM01',12,2],['۱۲۰-۲','TM01',0,1]]);
  assert.deepEqual(f.db.prepare('SELECT actor_user_id, setup_minutes, revision FROM injection_changeover_times WHERE machine_id=? ORDER BY revision').all('M1')
    .map(row => Object.values(row)), [['usr-arefnia',28,1],['usr-arefnia',winningRevision.row.setupMinutes,2]]);
  const { readInjectionChangeovers } = await import('../db/injection-changeover.mjs');
  f.db.exec("UPDATE master_definitions SET is_active=0 WHERE id='M1'");
  assert.deepEqual((await readInjectionChangeovers(f.d1)).map(row => row.machineCode), ['۱۲۰-۲']);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM injection_changeover_times').get().n, 3);
});

test('changeover custody checks role, exact executor, active identity, numeric inputs and origin', async t => {
  const f = await fixture(t);
  f.as(null);
  assert.equal((await f.read()).status, 401);
  f.as(actor('other'));
  assert.equal((await (await f.read()).json()).canRecord, false);
  assert.equal((await f.save()).status, 403);
  f.as(actor('usr-arefnia', new Set(['injection-plan:view','injection-plan:record'])));
  assert.equal((await f.save()).status, 403);
  f.as(actor('usr-arefnia', new Set()));
  assert.equal((await f.read()).status, 403);
  f.as(actor());
  assert.equal((await f.save({}, 'https://unrelated.invalid')).status, 403);
  for (const input of [
    { removeMinutes: '' }, { removeMinutes: '-1' }, { removeMinutes: 1.3 },
    { setupMinutes: [20] }, { expectedRevision: null }, { machineDefinitionCode: 'wrong' },
  ]) assert.ok([400, 409].includes((await f.save(input)).status));
  assert.equal((await f.save({ moldId: 'F2', moldCode: 'TM02' })).status, 409);
  assert.equal((await f.save({ machineId: 'O1', machineDefinitionCode: 'MAT01' })).status, 409);
  f.db.exec("INSERT INTO master_definitions VALUES ('M3','machine','ALIAS','۱۲۰-۱',1)");
  assert.equal((await f.save()).status, 409);
  f.db.exec("DELETE FROM master_definitions WHERE id='M3'; UPDATE factory_users SET is_active=0 WHERE id='usr-arefnia'");
  assert.equal((await f.save()).status, 403);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM injection_changeover_times').get().n, 0);
});

test('node-host release and Drizzle contain exactly the same additive changeover schema', () => {
  const source = readFileSync(migration, 'utf8');
  const staged = readFileSync(new URL('deployment/node-host/release-migrations/0158_injection_changeover_times.sql', root), 'utf8');
  assert.equal(source, staged);
  const registry = readFileSync(new URL('deployment/node-host/release-migrations.mjs', root), 'utf8');
  assert.match(registry, /id:'0158-injection-changeover-times',file:'0158_injection_changeover_times.sql',mode:'additive'/);
});

test('node-host changeover migration preserves old rows, refuses a competing schema and has harmless replay', async t => {
  const migrationId = '0158-injection-changeover-times';
  const options = {
    environment: 'liara-production', productionEnabled: '0', backupVerified: true,
    migrations: releaseMigrations.filter(item => item.id === migrationId),
  };
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec("CREATE TABLE old_records(id TEXT PRIMARY KEY); INSERT INTO old_records VALUES('keep')");
  assert.deepEqual((await applyPublisherReleaseMigrations(db, options)).applied, [migrationId]);
  assert.deepEqual((await applyPublisherReleaseMigrations(db, options)).applied, []);
  assert.equal(db.prepare("SELECT id FROM old_records").get().id, 'keep');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM injection_changeover_times").get().n, 0);

  const wrong = new DatabaseSync(':memory:');
  t.after(() => wrong.close());
  wrong.exec('CREATE TABLE injection_changeover_times(id TEXT PRIMARY KEY)');
  await assert.rejects(applyPublisherReleaseMigrations(wrong, options), /INJECTION_CHANGEOVER_SCHEMA_MISMATCH/);
  assert.equal(wrong.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id=?").get(migrationId).n, 0);
});
