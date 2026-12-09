import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {DatabaseSync} from 'node:sqlite';
import * as passwordPolicy from '../app/lib/password-policy.mjs';
import * as monthlyPlanPolicy from '../app/lib/monthly-plan-policy.mjs';
import * as accessPolicy from '../app/lib/access-policy.mjs';
import * as systemAccess from '../app/lib/system-access.mjs';
import * as jk4AccessNames from '../app/lib/jk4-access-names.mjs';
import {roleAllowsView} from '../app/lib/role-policy.mjs';
import * as qaRole from '../app/lib/qa-role.mjs';
import * as injectionPolicy from '../app/lib/injection-workflow-policy.mjs';
import {factoryManagerAccountId} from '../app/lib/factory-hr-approval.mjs';
import {tehranPaymentsExportScope} from '../app/lib/access-operations.mjs';
import {canReadMonthlyPlan} from '../app/lib/monthly-plan-policy.mjs';
import {loadApiV1Auth} from './helpers/api-v1-modules.mjs';

const root = process.cwd();

function declaration(relative, name) {
  const file = path.join(root, relative);
  const source = readFileSync(file, 'utf8');
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const node = tree.statements.find((item) => ts.isFunctionDeclaration(item) && item.name?.text === name);
  assert.ok(node, relative + ':' + name);
  return node.getText(tree).replace(/^export /, '');
}

function realFunction(relative, name, dependencies) {
  const source = ts.transpileModule(declaration(relative, name), {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText;
  return new Function(...Object.keys(dependencies), source + '\nreturn ' + name)(...Object.values(dependencies));
}

const userVisibleViews = realFunction('app/components/workspaces/WorkspaceShared.tsx', 'userVisibleViews', {
  roleAllowsView,
  canReadMonthlyPlan,
  permissionAllows: accessPolicy.permissionAllows,
  tehranPaymentsExportScope,
});

async function loadAuth(database) {
  const source = readFileSync(new URL('../db/auth.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true},
    fileName: 'db/auth.ts',
  }).outputText;
  const mocks = {
    './access-operations.mjs': await import('../db/access-operations.mjs'),
    '../app/lib/access-operations.mjs': await import('../app/lib/access-operations.mjs'),
    './session-management.mjs': await import('../db/session-management.mjs'),
    './runtime-schema': {getRuntimeD1: () => database},
    './audit': {writeAudit: async () => undefined},
  };
  const mod = {exports: {}};
  const context = {
    module: mod,
    exports: mod.exports,
    require(specifier) {
      if (specifier === './api-v1-auth') return loadApiV1Auth(mocks['./runtime-schema']);
      if (specifier === '../app/lib/password-policy.mjs') return passwordPolicy;
      if (specifier === '../app/lib/monthly-plan-policy.mjs') return monthlyPlanPolicy;
      if (specifier === '../app/lib/access-policy.mjs') return accessPolicy;
      if (specifier === '../app/lib/system-access.mjs') return systemAccess;
      if (specifier === '../app/lib/jk4-access-names.mjs') return jk4AccessNames;
      if (specifier === '../app/lib/role-policy.mjs') return {roleAllowsView};
      if (specifier === '../app/lib/qa-role.mjs') return qaRole;
      if (specifier === '../app/lib/injection-workflow-policy.mjs') return injectionPolicy;
      if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
      throw new Error('Unexpected import: ' + specifier);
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
  vm.runInNewContext(compiled, context, {filename: 'db/auth.ts'});
  return mod.exports;
}

function d1(state) {
  return {
    prepare(sql) {
      const statement = {
        values: [],
        bind(...values) {
          statement.values = values;
          return statement;
        },
        async first() {
          if (sql.includes("name='access_operation_grants'")) return {name: 'access_operation_grants'};
          if (sql.includes('FROM factory_users')) return state.users.prepare(sql).get() ?? null;
          return null;
        },
        async all() {
          if (sql.includes('FROM user_permission_overrides')) {
            return {results: state.overrides.filter((row) => row.userId === statement.values[0])};
          }
          if (sql.includes('FROM access_operation_grants')) {
            const [subjectType, subjectId] = statement.values;
            return {results: state.grants.filter((row) => row.subject_type === subjectType && row.subject_id === subjectId)};
          }
          return {results: []};
        },
      };
      return statement;
    },
  };
}

function grant(viewId, flags = {}) {
  return {viewId, canView: 0, canRecord: 0, canEdit: 0, canApprove: 0, canDelete: 0, canExport: 0, canPrint: 0, ...flags};
}

test('a factory-manager account keeps only its own exit-permit document grants', async () => {
  const users = new DatabaseSync(':memory:');
  try {
    users.exec(`CREATE TABLE factory_users(id TEXT PRIMARY KEY, is_active INTEGER);
      INSERT INTO factory_users VALUES ('usr-yazdan', 1), ('${factoryManagerAccountId}', 1)`);
    const overrides = [
      grant('exit-permits', {userId: factoryManagerAccountId, canView: 1, canRecord: 1, canEdit: 1, canApprove: 1}),
      grant('exit-permits:warehouse', {userId: factoryManagerAccountId, canView: 1, canRecord: 1, canEdit: 1}),
      grant('exit-permits:security', {userId: factoryManagerAccountId, canView: 1}),
      grant('exit-permits:management', {userId: factoryManagerAccountId, canView: 1}),
      grant('warehouse', {userId: factoryManagerAccountId, canView: 1, canRecord: 1, canEdit: 1, canApprove: 1}),
      grant('finance', {userId: factoryManagerAccountId, canView: 1, canRecord: 1, canEdit: 1}),
    ];
    const grants = [
      {subject_type: 'user', subject_id: factoryManagerAccountId, scope: 'exit-permits', action: 'print', allowed: 1},
      {subject_type: 'user', subject_id: factoryManagerAccountId, scope: 'exit-permits', action: 'export', allowed: 1},
      {subject_type: 'user', subject_id: factoryManagerAccountId, scope: 'warehouse', action: 'print', allowed: 1},
      {subject_type: 'user', subject_id: factoryManagerAccountId, scope: 'exit-permits:warehouse', action: 'print', allowed: 1},
    ];
    const role = [
      grant('factory-manager', {canView: 1}),
      grant('warehouse', {canView: 1, canRecord: 1, canEdit: 1, canApprove: 1}),
      grant('purchase', {canView: 1, canRecord: 1, canEdit: 1, canApprove: 1}),
      grant('purchase:buy', {canView: 1, canRecord: 1}),
      grant('finance', {canView: 1, canEdit: 1}),
      grant('leave', {canView: 1, canRecord: 1, canEdit: 1, canApprove: 1}),
      grant('daily-reports', {canView: 1, canRecord: 1, canApprove: 1}),
      grant('admin', {canView: 1, canEdit: 1}),
    ].map((row) => ({...row, roleTitle: 'مدیر کارخانه'}));
    const auth = await loadAuth(d1({users, overrides, grants}));
    const user = {id: factoryManagerAccountId, displayName: 'اقای خدایاری', roleTitle: 'مدیر کارخانه'};
    const permissions = await auth.permissionsForUser(user, role);
    const row = (viewId) => permissions.find((item) => item.viewId === viewId);
    const exitPermit = row('exit-permits');
    assert.deepEqual({
      canView: exitPermit.canView,
      canRecord: exitPermit.canRecord,
      canEdit: exitPermit.canEdit,
      canApprove: exitPermit.canApprove,
      canPrint: exitPermit.canPrint,
      canExport: exitPermit.canExport,
      canDelete: exitPermit.canDelete,
    }, {canView: 1, canRecord: 1, canEdit: 1, canApprove: 1, canPrint: 1, canExport: 1, canDelete: 0});
    for (const stage of ['exit-permits:warehouse', 'exit-permits:security', 'exit-permits:management']) {
      const stageRow = row(stage);
      assert.equal(stageRow.canView, 1, stage);
      assert.equal(stageRow.canRecord, 0, stage);
      assert.equal(stageRow.canEdit, 0, stage);
      assert.equal(stageRow.canPrint, 0, stage);
      assert.equal(stageRow.canExport, 0, stage);
    }
    assert.equal(row('warehouse').canEdit, 0);
    assert.equal(row('warehouse').canPrint, 0);
    assert.equal(row('warehouse').canRecord, 0);
    assert.equal(row('finance').canView, 0);
    assert.equal(row('purchase:buy').canView, 0);
    assert.equal(row('admin').canView, 0);
    assert.equal(row('leave').canRecord, 1);
    assert.equal(row('leave').canEdit, 0);
    assert.equal(row('daily-reports').canRecord, 1);
    assert.equal(row('purchase').canApprove, 1);
    assert.equal(row('purchase').canEdit, 0);
    const visible = userVisibleViews({...user, permissions, accessResolved: true});
    assert.equal(visible.has('exit-permits'), true);
    const withoutOverride = await auth.permissionsForUser({...user, id: 'usr-other-manager'}, role);
    assert.equal(withoutOverride.find((item) => item.viewId === 'exit-permits').canRecord, 0);
    assert.equal(withoutOverride.find((item) => item.viewId === 'exit-permits').canPrint, 0);
    assert.equal(userVisibleViews({...user, id: 'usr-other-manager', permissions: withoutOverride, accessResolved: true}).has('exit-permits'), false);
  } finally {
    users.close();
  }
});
