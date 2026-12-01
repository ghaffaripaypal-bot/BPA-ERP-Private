import {loadApiV1Auth} from './helpers/api-v1-modules.mjs';
import * as passwordPolicy from '../app/lib/password-policy.mjs';
import * as monthlyPlanPolicy from '../app/lib/monthly-plan-policy.mjs';
import * as accessPolicy from '../app/lib/access-policy.mjs';
import * as systemAccess from '../app/lib/system-access.mjs';
import * as jk4AccessNames from '../app/lib/jk4-access-names.mjs';
import { DatabaseSync } from "node:sqlite";
import { roleAllowsView } from "../app/lib/role-policy.mjs";
import * as qaRole from "../app/lib/qa-role.mjs";
import * as injectionPolicy from "../app/lib/injection-workflow-policy.mjs";
import {factoryManagerAccountId} from "../app/lib/factory-hr-approval.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

test('logout revokes only the matching session devices in the same atomic batch',async()=>{
 const calls=[];const d1={prepare(sql){let values=[];return{sql,bind(...args){values=args;this.values=values;return this;},async first(){return{name:'push_subscriptions'};},async run(){calls.push({sql,values});}};},async batch(ss){calls.push({batch:ss.map(s=>({sql:s.sql,values:s.values}))});}};
 const auth=await loadTypeScriptModule('../db/auth.ts',{'./runtime-schema':{getRuntimeD1:()=>d1},'../app/lib/role-policy.mjs':{roleAllowsView},'../app/lib/qa-role.mjs':qaRole,'../app/lib/injection-workflow-policy.mjs':injectionPolicy,'./audit':{writeAudit:async()=>{}}});
 await auth.endSession(new Request('https://erp.test',{headers:{cookie:'bpa_session=local-session'}}));assert.equal(calls.length,1);assert.equal(calls[0].batch.length,2);assert.match(calls[0].batch[0].sql,/UPDATE push_subscriptions/);assert.equal(calls[0].batch[0].values[0].length,64);assert.doesNotMatch(calls[0].batch[0].values[0],/local-session/);assert.match(calls[0].batch[1].sql,/DELETE FROM app_sessions/);
});

const overrideOnlyD1={prepare(sql){if(sql.includes("sqlite_schema")||sql.includes('FROM factory_users WHERE is_active=1 AND id IN'))return {async first(){return null;}};assert.match(sql,/FROM user_permission_overrides/);return {bind(){return this;},async all(){return {results:[]};}};}};
function functionBody(source, name, nextName) {
  const start = source.indexOf("export async function " + name);
  const end = nextName ? source.indexOf("export async function " + nextName, start + 1) : source.length;
  assert.notEqual(start, -1, name + " must exist");
  return source.slice(start, end < 0 ? source.length : end);
}

async function loadTypeScriptModule(relativePath, mocks) {
  mocks={"./access-operations.mjs":await import('../db/access-operations.mjs'),"../app/lib/access-operations.mjs":await import('../app/lib/access-operations.mjs'),"./session-management.mjs":await import('../db/session-management.mjs'),...mocks};
  if(mocks['./runtime-schema']){
    const runtime=mocks['./runtime-schema'];
    mocks={...mocks,'./runtime-schema':{...runtime,getRuntimeD1:()=>{
      const database=runtime.getRuntimeD1();
      return {...database,prepare(sql){
        if(sql.includes('sqlite_schema')&&sql.includes('access_operation_grants'))return {async first(){return null;}};
        return database.prepare(sql);
      }};
    }}};
  }
  const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: relativePath,
  }).outputText;
  const mod = { exports: {} };
  const context = {
    module:mod,
    exports: mod.exports,
    require(specifier) {
      if (specifier === "./api-v1-auth") return loadApiV1Auth(mocks["./runtime-schema"]);
      if(specifier==='../app/lib/password-policy.mjs')return passwordPolicy;
      if(specifier==='../app/lib/monthly-plan-policy.mjs')return monthlyPlanPolicy;
      if (specifier==='../app/lib/access-policy.mjs')return accessPolicy;
      if (specifier==='../app/lib/system-access.mjs')return systemAccess;
      if (specifier==='../app/lib/jk4-access-names.mjs')return jk4AccessNames;
      if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
      throw new Error("Unexpected import while loading " + relativePath + ": " + specifier);
    },
    crypto: globalThis.crypto,
    TextEncoder,
    Uint8Array,
    Request,
    Response,
    Headers,
    Date,
    console,
  };
  vm.runInNewContext(compiled, context, { filename: relativePath });
  return mod.exports;
}

test("auth runtime reads contain no schema bootstrap, seed, or corrective write", async () => {
  const auth = await readFile(new URL("../db/auth.ts", import.meta.url), "utf8");
  assert.doesNotMatch(auth, /ensureAuthSchema|ensureApiTokenSchema/);
  assert.doesNotMatch(auth, /CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE/i);
  assert.doesNotMatch(auth, /INSERT\s+OR\s+IGNORE\s+INTO\s+factory_users/i);
  assert.doesNotMatch(auth, /UPDATE\s+factory_users\s+SET\s+display_name\s*=\s*"?[^\n]+/i);

  for (const [name, nextName] of [["permissionsForRole", "hasRolePermission"], ["getSessionUser", "requireSessionUser"]]) {
    const body = functionBody(auth, name, nextName);
    assert.match(body, /getRuntimeD1\(\)/, name);
    assert.doesNotMatch(body, /INSERT|UPDATE|DELETE|CREATE|ALTER|ensure/i, name);
  }
});

test("a user can safely change only their own unique username from profile", async () => {
  const calls = [];
  const audits = [];
  const user = {
    id: "USR-PROFILE", username: "old.name", displayName: "کاربر آزمون", roleTitle: "اپراتور",
    email: "old@example.invalid", mobile: "09120000000", avatarKey: "", mustChangePin: 0,
  };
  const updated = { ...user, username: "new.name" };
  const d1 = {
    prepare(sql) {
      const call = { sql, bindings: [] };
      calls.push(call);
      const prepared = {
        bind(...bindings) { call.bindings = bindings; return prepared; },
        async all() { return { results: [] }; },
        async first() {
          if (sql.includes("lower(username)")) return undefined;
          if (sql.includes("SELECT id, username")) return updated;
          throw new Error("Unexpected query: " + sql);
        },
        async run() { return { success: true }; },
      };
      return prepared;
    },
  };
  const auth = await loadTypeScriptModule("../db/auth.ts", {
    "./runtime-schema": { getRuntimeD1: () => d1 },
    "../app/lib/role-policy.mjs": { roleAllowsView }, "../app/lib/qa-role.mjs": qaRole,
    "../app/lib/injection-workflow-policy.mjs": injectionPolicy,
    "./audit": { writeAudit: async (_actor, event) => audits.push(event) },
  });
  const result = await auth.updateUserProfile(user, { username: "New.Name" });
  assert.equal(result.username, "new.name");
  assert.ok(calls.some(call => call.sql.startsWith("UPDATE factory_users SET username") && call.bindings[0] === "new.name"));
  assert.equal(audits[0]?.before?.username, "old.name");
  assert.equal(audits[0]?.after?.username, "new.name");
  await assert.rejects(() => auth.updateUserProfile(user, { username: "نادرست" }), /USERNAME_INVALID/);
});

test("renaming a login cannot change purchase stage grants; a second account with the same grant matches", async () => {
  const auth = await loadTypeScriptModule("../db/auth.ts", {
    "./runtime-schema": { getRuntimeD1: () => { return overrideOnlyD1; } },
    "../app/lib/role-policy.mjs": { roleAllowsView }, "../app/lib/qa-role.mjs": qaRole,
    "../app/lib/injection-workflow-policy.mjs": injectionPolicy,
    "./audit": { writeAudit: async () => undefined },
  });
  const flags=(v,r=0,e=0,a=0)=>({canView:v,canRecord:r,canEdit:e,canApprove:a});
  const buyerPerms=[{viewId:"purchase",...flags(1,1)},{viewId:"purchase:buy",...flags(1)}];
  const receivePerms=[{viewId:"purchase",...flags(1,1)},{viewId:"purchase:receive",...flags(1)}];
  const parentOnly=[{viewId:"purchase",...flags(1,1)}];
  const buyer={id:"usr-saghian",username:"buyer.renamed",roleTitle:"کارمند اداری",accessResolved:true,permissions:buyerPerms};
  const otherBuyer={id:"other-user",username:"saghian",roleTitle:"کارمند اداری",accessResolved:true,permissions:buyerPerms};
  const namedOnly={id:"other-user",username:"saghian",roleTitle:"کارمند اداری",accessResolved:true,permissions:parentOnly};
  const receiver={id:"usr-ghavamzadeh",username:"warehouse.renamed",roleTitle:"سرپرست انبارها",accessResolved:true,permissions:receivePerms};
  const otherReceiver={id:"other-user",username:"ghavamzadeh",roleTitle:"سرپرست انبارها",accessResolved:true,permissions:receivePerms};
  assert.equal(auth.isPurchaser(buyer), true);
  assert.equal(auth.isPurchaser(otherBuyer), true);
  assert.equal(auth.isPurchaser(namedOnly), false);
  assert.equal(auth.isPurchaseWarehouseReceiver(receiver), true);
  assert.equal(auth.isPurchaseWarehouseReceiver(otherReceiver), true);
  assert.equal(auth.isPurchaser({ id: "usr-milad-zamani", roleTitle: qaRole.QA_ROLE_TITLE, accessResolved:true, permissions:parentOnly }), false);
  assert.equal(auth.isPurchaseWarehouseReceiver({ id: "usr-milad-zamani", roleTitle: qaRole.QA_ROLE_TITLE, accessResolved:true, permissions:parentOnly }), false);
  assert.equal(auth.isPurchaser({ id: "other-user", roleTitle: qaRole.QA_ROLE_TITLE, accessResolved:true, permissions:parentOnly }), false);
});

test("the audit role honors its grants for any account; صاحب سیستم is a separate permission", async () => {
  let activeId = "other-user";
  const d1 = { prepare(sql) {
    return { bind() { return this; },
      async first() {
        if (sql.includes("FROM app_sessions")) return { id: activeId, displayName: "بازبین", roleTitle: qaRole.QA_ROLE_TITLE, username: "audit" };
        throw new Error("Unexpected query: " + sql);
      },
      async all() {
        if(sql.includes('FROM user_permission_overrides'))return {results:[]};
        if (sql.includes("FROM role_permissions")) return { results: [
          { roleTitle: qaRole.QA_ROLE_TITLE, viewId: "finance", canView: 1, canRecord: 1, canEdit: 1, canApprove: 1 },
          { roleTitle: qaRole.QA_ROLE_TITLE, viewId: "admin", canView: 1, canRecord: 0, canEdit: 0, canApprove: 0 },
        ] };
        throw new Error("Unexpected query: " + sql);
      } };
  } };
  const auth = await loadTypeScriptModule("../db/auth.ts", {
    "./runtime-schema": { getRuntimeD1: () => d1 },
    "../app/lib/role-policy.mjs": { roleAllowsView }, "../app/lib/qa-role.mjs": qaRole,
    "../app/lib/injection-workflow-policy.mjs": injectionPolicy,
    "./audit": { writeAudit: async () => undefined },
  });
  const request = new Request("https://erp.invalid/api/auth/me", { headers: { cookie: "bpa_session=test" } });
  const outsider = await auth.getSessionUser(request);
  assert.equal(outsider.permissions.find(p=>p.viewId==='finance').canView, 1);
  assert.equal(await auth.hasRolePermission(outsider, "finance", "approve"), true);
  assert.equal(await auth.hasRolePermission(outsider, "admin:system-owner", "view"), false);
  activeId = "usr-milad-zamani";
  const sameRole = await auth.getSessionUser(request);
  assert.equal(sameRole.permissions.find(p=>p.viewId==='finance').canApprove, 1);
  assert.equal(await auth.hasRolePermission(sameRole, "admin:system-owner", "view"), false);
});

test("API-token GET executes authentication with zero D1 writes or schema actions", async () => {
  const statements = [];
  const expectedUser = {
    id: "usr-api-test",
    username: "api.test",
    displayName: "API Test",
    roleTitle: "مسئول برنامه‌ریزی",
    email: "api.test@example.invalid",
  };
  const d1 = {
    prepare(sql) {
      const record = { sql, bindings: [] };
      statements.push(record);
      const prepared = {
        bind(...bindings) {
          record.bindings = bindings;
          return prepared;
        },
        async first() {
          return expectedUser;
        },
        async all() {
          throw new Error("Unexpected all() in API-token authentication");
        },
        async run() {
          return { success: true };
        },
      };
      return prepared;
    },
  };

  const authModule = await loadTypeScriptModule("../db/auth.ts", {
    "./runtime-schema": { getRuntimeD1: () => d1 },
    "../app/lib/role-policy.mjs": { roleAllowsView }, "../app/lib/qa-role.mjs": qaRole,
    "../app/lib/injection-workflow-policy.mjs": injectionPolicy,
    "./audit": { writeAudit: async () => undefined },
  });
  const apiLib = await loadTypeScriptModule("../app/api/v1/_lib.ts", {
    "../../../db/auth": authModule,
  });
  const healthRoute = await loadTypeScriptModule("../app/api/v1/health/route.ts", {
    "../_lib": apiLib,
  });

  const response = await healthRoute.GET(new Request("https://erp.invalid/api/v1/health", {
    headers: { authorization: "Bearer bpa_live_0123456789abcdef" },
  }));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.status, "ok");

  assert.equal(statements.length, 1);
  assert.match(statements[0].sql, /^SELECT[\s\S]+FROM api_access_tokens[\s\S]+JOIN factory_users/i);
  assert.equal(statements[0].bindings.length, 1);
  assert.equal(typeof statements[0].bindings[0], "string");
  assert.ok(statements[0].bindings[0].length > 0);

  const forbidden = statements.filter(({ sql }) => /\b(?:UPDATE|INSERT|DELETE|CREATE|ALTER|DROP|REPLACE)\b|\bPRAGMA\b/i.test(sql));
  assert.deepEqual(forbidden, []);
});
test("role API keeps legacy creation separate from explicit permission updates", async () => {
  const calls = [];
  const route = await loadTypeScriptModule("../app/api/admin/roles/route.ts", {
    "../../../../db/auth": {
      requireSessionUser: async () => ({ id: "TEST" }),
      createRoleAccess: async (_user, title) => { calls.push(["create", title]); return { created: true }; },
      saveRoleAccess: async (_user, title, permissions) => { calls.push(["save", title, permissions]); return {}; }
    }
  });
  const post = payload => route.POST(new Request("https://erp.invalid/api/admin/roles", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }));
  assert.equal((await post({ roleTitle: "Existing", permissions: [] })).status, 200);
  assert.equal((await post({ action: "create-role", roleTitle: "New" })).status, 200);
  assert.equal((await post({ action: "save-permissions", roleTitle: "Existing", permissions: [] })).status, 200);
  assert.equal((await post({ roleTitle: "Missing permissions" })).status, 400);
  assert.equal((await post({ action: "unknown", permissions: [] })).status, 400);
  assert.deepEqual(calls, [["create", "Existing"], ["create", "New"], ["save", "Existing", []]]);
});

test("new roles persist without users and duplicate creation preserves grants, including races", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE factory_users (role_title TEXT)");
    db.exec("CREATE TABLE user_permission_overrides(user_id TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);CREATE TABLE access_subject_versions(subject_type TEXT,subject_id TEXT,revision INTEGER,PRIMARY KEY(subject_type,subject_id));CREATE TABLE audit_events(id TEXT,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT)");
    db.exec(await readFile(new URL("../drizzle/0030_curvy_jack_flag.sql", import.meta.url), "utf8"));
    let beforeBatch;
    const d1 = {
      prepare(sql) {
        let bindings = [];
        return { bind(...values) { bindings = values; return this; },
          async all() { return { results: db.prepare(sql).all(...bindings) }; },
          async run() { return db.prepare(sql).run(...bindings); }
        };
      },
      async batch(statements) {
        if (beforeBatch) { const hook = beforeBatch; beforeBatch = undefined; hook(); }
        db.exec("BEGIN");
        try { for (const statement of statements) await statement.run(); db.exec("COMMIT"); }
        catch (error) { db.exec("ROLLBACK"); throw error; }
      }
    };
    const auth = await loadTypeScriptModule("../db/auth.ts", {
      "./runtime-schema": { getRuntimeD1: () => d1 }, "../app/lib/role-policy.mjs": { roleAllowsView }, "../app/lib/qa-role.mjs": qaRole, "../app/lib/injection-workflow-policy.mjs": injectionPolicy, "./audit": { writeAudit: async () => {} }
    });
    const manager = { id: "TEST", displayName:"Local manager", roleTitle: "مدیر تولید", permissions: [{ viewId: "admin", canView: 1, canEdit: 1 }] };
    const created = await auth.createRoleAccess(manager, "  مسئول   فني  ");
    assert.equal(created.created, true);
    assert.ok(created.roles.includes("مسئول فنی"));
    assert.ok((await auth.listRoleAccess(manager)).roles.includes("مسئول فنی"));
    assert.equal(db.prepare("SELECT SUM(can_record + can_edit + can_approve) AS n FROM role_permissions WHERE role_title='مسئول فنی'").get().n, 0);
    db.prepare("UPDATE role_permissions SET can_view=1, can_edit=1 WHERE role_title='مسئول فنی' AND view_id='bom'").run();
    assert.equal((await auth.createRoleAccess(manager, "مسئول فنی")).created, false);
    assert.equal(db.prepare("SELECT can_edit FROM role_permissions WHERE role_title='مسئول فنی' AND view_id='bom'").get().can_edit, 1);
    beforeBatch = () => db.prepare("INSERT INTO role_permissions (id,role_title,view_id,can_view,can_edit) VALUES ('RACE','Test race','bom',1,1)").run();
    await auth.createRoleAccess(manager, "Test race");
    assert.equal(db.prepare("SELECT can_edit FROM role_permissions WHERE id='RACE'").get().can_edit, 1);
    await assert.rejects(() => auth.createRoleAccess({ id: "DENIED", permissions: [{ viewId: "admin", canView: 1, canEdit: 0 }] }, "No access"), /FORBIDDEN/);
    assert.ok(!(await auth.listRoleAccess(manager)).roles.includes("No access"));
  } finally { db.close(); }
});


test("purchase approval and edit follow granted flags for any account with the same permissions", async () => {
 const auth = await loadTypeScriptModule("../db/auth.ts", {
  "./runtime-schema": { getRuntimeD1: () => { return overrideOnlyD1; } },
  "../app/lib/role-policy.mjs": { roleAllowsView }, "../app/lib/qa-role.mjs": qaRole,
  "../app/lib/injection-workflow-policy.mjs": injectionPolicy, "./audit": { writeAudit: async () => undefined },
 });
 const withAll = [{viewId:"purchase",canView:1,canRecord:1,canEdit:1,canApprove:1}];
 const viewRecord = [{viewId:"purchase",canView:1,canRecord:1,canEdit:0,canApprove:0}];
 for(const id of ["usr-abdoli","usr-saghian","usr-ghavamzadeh","usr-milad-zamani","usr-other"]){
  const approved={id,displayName:"Test",roleTitle:"مدیر تولید",accessResolved:true,permissions:withAll};
  const limited={id,displayName:"Test",roleTitle:"مدیر تولید",accessResolved:true,permissions:viewRecord};
  assert.equal(await auth.hasRolePermission(approved,"purchase","approve"),true,id+" approve");
  assert.equal(await auth.hasRolePermission(approved,"purchase","edit"),true,id+" edit");
  assert.equal(await auth.hasRolePermission(limited,"purchase","approve"),false,id+" no approve");
  assert.equal(await auth.hasRolePermission(limited,"purchase","edit"),false,id+" no edit");
  assert.equal(auth.canCreatePurchaseRequest(approved),false);
 }
});


test("purchase creation belongs to the warehouse keeper while existing stage grants stay intact", async () => {
 const auth=await loadTypeScriptModule("../db/auth.ts",{
  "./runtime-schema":{getRuntimeD1:()=>{return overrideOnlyD1;}},
  "../app/lib/role-policy.mjs":{roleAllowsView},"../app/lib/qa-role.mjs":qaRole,
  "../app/lib/injection-workflow-policy.mjs":injectionPolicy,"./audit":{writeAudit:async()=>undefined},
 });
 for(const id of ["usr-ghavamzadeh","usr-saghian","usr-karimi","usr-yazdan","usr-abdoli","future-account","usr-milad-zamani"]){
  for(const permissions of [[{viewId:"purchase",canView:0,canRecord:0,canEdit:0,canApprove:0}],[{viewId:"warehouse",canView:1,canRecord:0,canEdit:0,canApprove:0}]]){
   const user={id,displayName:"Local",roleTitle:"آزمایشی",permissions};
   assert.equal(auth.canCreatePurchaseRequest(user),false);
   assert.equal(await auth.hasRolePermission(user,"purchase","view"),true);
   assert.equal(await auth.hasRolePermission(user,"purchase","record"),true);
   assert.equal(await auth.hasRolePermission(user,"purchase","approve"),false);
   assert.equal(await auth.hasRolePermission(user,"purchase","edit"),false);
   assert.equal(await auth.hasRolePermission(user,"warehouse","record"),false);
  }
 }
 const impersonator={id:"other",displayName:"Local",roleTitle:qaRole.QA_ROLE_TITLE,permissions:[{viewId:"purchase",canView:1,canRecord:1,canEdit:1,canApprove:1}]};
 assert.equal(await auth.hasRolePermission(impersonator,"purchase","record"),true);
 assert.equal(auth.canCreatePurchaseRequest(impersonator),false);
 assert.equal(auth.canCreatePurchaseRequest({id:"usr-ghavamzadeh",roleTitle:jk4AccessNames.materialsKeeperRole}),true);
 assert.equal(auth.canCreatePurchaseRequest({id:"other",roleTitle:jk4AccessNames.materialsKeeperRole}),false);
 assert.equal(auth.canCreatePurchaseRequest({id:"",roleTitle:"آزمایشی"}),false);
});


test("authenticated accounts receive personal leave entry without payroll expansion", async () => {
 const auth=await loadTypeScriptModule("../db/auth.ts",{
  "./runtime-schema":{getRuntimeD1:()=>{return overrideOnlyD1;}},
  "../app/lib/role-policy.mjs":{roleAllowsView},"../app/lib/qa-role.mjs":qaRole,
  "../app/lib/injection-workflow-policy.mjs":injectionPolicy,"./audit":{writeAudit:async()=>undefined},
 });
 const permissions=[{viewId:"payroll",canView:0,canRecord:0,canEdit:0,canApprove:0},{viewId:"warehouse",canView:1,canRecord:0,canEdit:0,canApprove:0}];
 for(const id of ["usr-abdoli","usr-karimi","usr-azizi","usr-ghavamzadeh","usr-yazdan","ordinary-staff","usr-saghian","usr-mansouri"]){
  const user={id,displayName:"Local",roleTitle:"Approved",permissions};
  assert.equal(await auth.hasRolePermission(user,"leave","view"),true);
  assert.equal(await auth.hasRolePermission(user,"leave","record"),true);
  assert.equal(await auth.hasRolePermission(user,"leave","edit"),true);
  assert.equal(await auth.hasRolePermission(user,"leave","approve"),false);
  for(const action of ["view","record","edit","approve"])assert.equal(await auth.hasRolePermission(user,"payroll",action),false);
  assert.equal(await auth.hasRolePermission(user,"warehouse","record"),false);
 }
 for(const id of [""]){
  assert.equal(await auth.hasRolePermission({id,displayName:"خانم کریمی",roleTitle:"Approved",permissions},"leave","record"),false);
 }
 assert.equal(await auth.hasRolePermission({id:"usr-karimi",displayName:"Local",roleTitle:qaRole.QA_ROLE_TITLE,permissions},"leave","record"),true);
 const future={id:'future-leave-account',displayName:'Local',roleTitle:'Leave recorder',permissions:[{viewId:'leave',canView:1,canRecord:1,canEdit:0,canApprove:0}]};
 assert.equal(await auth.hasRolePermission(future,'leave','edit'),true);
 assert.equal(await auth.hasRolePermission(future,'payroll','edit'),false);
 assert.equal(await auth.hasRolePermission({id:"usr-milad-zamani",displayName:"Local",roleTitle:"Manager",permissions:[{viewId:"payroll",canView:1,canRecord:1,canEdit:1,canApprove:0}]},"payroll","edit"),true);
});

test('an explicit personal leave override denies recording without granting payroll or approval',async()=>{
 const auth=await loadTypeScriptModule('../db/auth.ts',{
  './runtime-schema':{getRuntimeD1:()=>({prepare(){return {bind(){return this;},async all(){return{results:[{viewId:'leave',canView:0,canRecord:0,canEdit:0,canApprove:0}]};}};}})},
  '../app/lib/role-policy.mjs':{roleAllowsView},'../app/lib/qa-role.mjs':qaRole,
  '../app/lib/injection-workflow-policy.mjs':injectionPolicy,'./audit':{writeAudit:async()=>undefined},
 });
 const user={id:'personal-staff',displayName:'پرسنل',roleTitle:'Personal',permissions:[{viewId:'payroll',canView:0,canRecord:0,canEdit:0,canApprove:0}]};
 assert.equal(await auth.hasRolePermission(user,'leave','view'),false);assert.equal(await auth.hasRolePermission(user,'leave','record'),false);assert.equal(await auth.hasRolePermission(user,'leave','approve'),false);assert.equal(await auth.hasRolePermission(user,'payroll','view'),false);
});

test('daily reporting is available to authenticated accounts without broadening payroll or manager scope',async()=>{
 const auth=await loadTypeScriptModule('../db/auth.ts',{'./runtime-schema':{getRuntimeD1:()=>{return overrideOnlyD1;}},'../app/lib/role-policy.mjs':{roleAllowsView},'../app/lib/qa-role.mjs':qaRole,'../app/lib/injection-workflow-policy.mjs':injectionPolicy,'./audit':{writeAudit:async()=>{}}});
 for(const id of ['usr-abdoli','usr-karimi','usr-azizi','usr-yazdan','usr-ghavamzadeh','future-user','usr-milad-zamani']){
  const user={id,displayName:'Local',roleTitle:'مسئول',permissions:[{viewId:'payroll',canView:0,canRecord:0,canEdit:0,canApprove:0}]};
  for(const action of ['view','record'])assert.equal(await auth.hasRolePermission(user,'daily-reports',action),true);
  assert.equal(await auth.hasRolePermission(user,'daily-reports','edit'),false);
  assert.equal(await auth.hasRolePermission(user,'daily-reports','approve'),false);
  assert.equal(await auth.hasRolePermission(user,'payroll','view'),false);
 }
 assert.equal(await auth.hasRolePermission({id:'imposter',displayName:'Local',roleTitle:qaRole.QA_ROLE_TITLE,accessResolved:true,permissions:[{viewId:'daily-reports',canView:1,canRecord:1,canEdit:0,canApprove:0}]},'daily-reports','view'),true);
  assert.equal(await auth.hasRolePermission({id:'usr-anyone',displayName:'Local',roleTitle:'مسئول',accessResolved:true,permissions:[{viewId:'daily-reports',canView:1,canRecord:1,canEdit:0,canApprove:1}]},'daily-reports','approve'),true);
});

// Preserve master-only regression cases during release integration.
{
const { default: assert } = await import("node:assert/strict");
const { readFile } = await import("node:fs/promises");
const { default: test } = await import("node:test");
const { DatabaseSync } = await import("node:sqlite");
test("UX-003 normal auth/read source contains no schema bootstrap, seed, or corrective user update", async () => {
  const auth = await readFile(new URL("../db/auth.ts", import.meta.url), "utf8");
  assert.doesNotMatch(auth, /ensureAuthSchema|ensureApiTokenSchema/);
  assert.doesNotMatch(auth, /CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE/i);
  assert.doesNotMatch(auth, /INSERT\s+OR\s+IGNORE\s+INTO\s+factory_users/i);
  assert.doesNotMatch(auth, /UPDATE\s+factory_users\s+SET\s+display_name\s*=\s*'[^']+'/i);

  const permissionsRead = auth.slice(auth.indexOf("export async function permissionsForRole"), auth.indexOf("export async function hasRolePermission"));
  assert.doesNotMatch(permissionsRead, /INSERT|UPDATE|DELETE/i);
});

test("UX-003 an admin edit remains unchanged after the subsequent auth read", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE factory_users (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, role_title TEXT NOT NULL)");
  db.prepare("INSERT INTO factory_users VALUES (?, ?, ?)").run("usr-edited", "Original", "Planner");
  db.prepare("UPDATE factory_users SET display_name = ?, role_title = ? WHERE id = ?").run("Admin edit", "Custom role", "usr-edited");

  const authRead = () => db.prepare("SELECT display_name AS displayName, role_title AS roleTitle FROM factory_users WHERE id = ?").get("usr-edited");
  const expected = { displayName: "Admin edit", roleTitle: "Custom role" };
  assert.deepEqual({ ...authRead() }, expected);
  assert.deepEqual({ ...authRead() }, expected);
});
}

test('session access grants the active substitute only the two injection review stages',async()=>{
 const sql=new DatabaseSync(':memory:');
 try {
  sql.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER);INSERT INTO factory_users VALUES('usr-yazdan',0),('${factoryManagerAccountId}',1),('usr-azizi',1),('usr-abdoli',1)`);
  const adapter={prepare(query){if(query.includes('FROM factory_users'))return {async first(){return sql.prepare(query).get()}};return overrideOnlyD1.prepare(query);}};
  const auth=await loadTypeScriptModule('../db/auth.ts',{'./runtime-schema':{getRuntimeD1:()=>adapter},'../app/lib/role-policy.mjs':{roleAllowsView},'../app/lib/qa-role.mjs':qaRole,'../app/lib/injection-workflow-policy.mjs':injectionPolicy,'./audit':{writeAudit:async()=>{}}});
  const check=async(id,useAccountDefaults=true)=>{
   const user={id,roleTitle:'fixture',displayName:id};const permissions=await auth.permissionsForUser(user,[],true,useAccountDefaults);
   return (scope,action='view')=>accessPolicy.permissionAllows({...user,permissions,accessResolved:true},scope,action);
  };
  const first=await check(factoryManagerAccountId);assert.equal(first('injection-plan','approve'),true);assert.equal(first('injection-plan:review'),true);assert.equal(first('injection-plan:review-shortage'),true);
  for(const [scope,action] of [['injection-plan','edit'],['injection-plan','record'],['injection-plan:execute','view'],['warehouse','approve']])assert.equal(first(scope,action),false);
  assert.equal((await check('usr-azizi'))('injection-plan','approve'),false);
  assert.equal((await check('usr-abdoli'))('injection-plan','approve'),false);
  assert.equal((await check(factoryManagerAccountId,false))('injection-plan','approve'),false);
  sql.prepare("UPDATE factory_users SET is_active=1 WHERE id='usr-yazdan'").run();assert.equal((await check(factoryManagerAccountId))('injection-plan','approve'),false);
 }finally{sql.close();}
});
