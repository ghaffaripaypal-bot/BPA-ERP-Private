import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import { importAssemblyFlow } from '../app/lib/assembly-flow.mjs';

const root = new URL('../', import.meta.url);
const codeUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;

export async function createPusherFixture() {
  const sql = new DatabaseSync(':memory:');
  for (const file of (await readdir(new URL('drizzle/', root))).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) sql.exec(await readFile(new URL('drizzle/' + file, root), 'utf8'));
  const d1 = { prepare(query) { let args = []; return { bind(...values) { args = values; return this; }, async all() { return { results: sql.prepare(query).all(...args) }; }, async first() { return sql.prepare(query).get(...args) || null; }, async run() { const result = sql.prepare(query).run(...args); return { success: true, meta: { changes: result.changes } }; } }; }, async batch(statements) { sql.exec('BEGIN'); try { const results = []; for (const statement of statements) results.push(await statement.run()); sql.exec('COMMIT'); return results; } catch (error) { sql.exec('ROLLBACK'); throw error; } } };
  sql.exec("INSERT INTO warehouses(id,code,name) VALUES('PUSHER-ASSEMBLY','WH-ASSEMBLY','آزمون مستقل مونتاژ'); INSERT INTO personnel(id,personnel_no,full_name,department,job_title,is_active) VALUES('PERSON-1','TEST-1','اپراتور آزمایشی','مونتاژ','اپراتور مونتاژ',1); INSERT INTO products(id,code,name,family,variant) VALUES('PUSHER-PRODUCT','STP-60P','استپلر 60P','استپلر','60P'); INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('PUSHER-BOM','PUSHER-PRODUCT',1,'active');");
  const parts = [['LEFT', 'پوشر سه دندانه چپ', 6000, 15], ['CARTRIDGE', 'کارتریج استپلر', 400, 1], ['RIGHT', 'پوشر سه دندانه راست', 6000, 15]];
  for (const [code, name] of parts) sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(code, code, name);
  await importAssemblyFlow(d1, { cutoff: '1405/07/29', reason: 'فقط fixture آزمون محلی ربات پوشر', rows: parts.map(([, name, quantity]) => ({ family: 'stapler', name, quantity })), codeMap: Object.fromEntries(parts.map(([code, name]) => ['stapler:' + name, code])), recipes: parts.map(([, component, , quantity], index) => ({ family: 'stapler', parent: 'ربات پوشر', component, quantity, sourceRow: index + 1 })) }, { id: 'usr-milad-zamani', displayName: 'مدیر' });
  globalThis.__bpaPusherFixture = { d1, user: { id: 'TEST', displayName: 'کاربر آزمایشی', roleTitle: 'سرپرست تولید' } };
  const auth = codeUrl('export const requireSessionUser=async()=>globalThis.__bpaPusherFixture.user;export const requireRolePermission=async()=>{};export const hasRolePermission=async()=>false;export const isProductionManager=()=>false;');
  let source = await readFile(new URL('app/api/module-records/route.ts', root), 'utf8');
  source = source.replaceAll('"../../../db"', JSON.stringify(codeUrl('export const getD1=()=>globalThis.__bpaPusherFixture.d1;')))
    .replaceAll('"../../../db/runtime-schema"', JSON.stringify(codeUrl('export const getRuntimeD1=()=>globalThis.__bpaPusherFixture.d1;export const RUNTIME_SCHEMA_MISSING="RUNTIME_SCHEMA_MISSING";export const runtimeSchemaErrorMessage=()=>null;')))
    .replaceAll('"../../../db/auth"', JSON.stringify(auth))
    .replaceAll('"cloudflare:workers"', JSON.stringify(codeUrl('export const env={};')))
    .replaceAll('"../../data/factory-source-data"', JSON.stringify(codeUrl(compile(await readFile(new URL('app/data/factory-source-data.ts', root), 'utf8')))))
    .replace(/["'](\.\.\/\.\.\/lib\/[^"']+\.mjs)["']/g, (_, relative) => JSON.stringify(new URL(relative, new URL('app/api/module-records/route.ts', root)).href));
  const api = await import(codeUrl(compile(source)));
  const input = { operatorName: 'اپراتور آزمایشی', operatorPersonnelId: 'PERSON-1', productName: 'استپلر 60P', moduleName: 'ربات پوشر', workDate: '1405/07/30', totalCount: 200, healthyCount: 200, repairPendingCount: 0, repairedCount: 0, washingCount: 0, returnedCount: 0, downtimeMinutes: 0, startTime: '08:00', endTime: '09:00', wasteRows: [], previousModuleReturnDetails: [], helpers: [], performanceMinPerHour: 64, performanceMaxPerHour: 68 };
  const post = payload => api.POST(new Request('http://pusher-test.invalid/api/module-records', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify(payload) }));
  const stock = () => Object.fromEntries(parts.map(([code]) => [code, sql.prepare('SELECT COALESCE(SUM(current_qty),0) quantity FROM inventory_items WHERE catalog_item_id=?').get(code).quantity]));
  const assertRecorded200 = () => {
    const record = sql.prepare('SELECT * FROM module_records').get();
    assert.equal(record.total_count, 200);
    assert.equal(record.healthy_count, 200);
    assert.equal(record.actual_minutes, 60);
    assert.equal(record.performance_min_per_hour, 64);
    assert.equal(record.performance_max_per_hour, 68);
    assert.equal(record.performance_state, 'pending_supervisor');
    assert.deepEqual(stock(), { LEFT: 3000, CARTRIDGE: 200, RIGHT: 3000 });
    assert.equal(sql.prepare("SELECT current_qty FROM inventory_items WHERE id='ASMOUT-'||?").get(record.id).current_qty, 200);
    return record;
  };
  return { sql, api, input, post, stock, assertRecorded200, close: () => { sql.close(); delete globalThis.__bpaPusherFixture; } };
}
