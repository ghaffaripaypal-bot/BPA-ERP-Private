import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

// Preserve the migration-derived fixture. These two legacy columns are part
// of the owning operational route and staging baseline, but not its mirror.
export function applyLegacyModuleColumns(db) {
  const source = ts.createSourceFile('module-records.ts', readFileSync(new URL('../../app/api/module-records/route.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const additions = new Map();
  function visit(node) {
    if (ts.isStringLiteral(node)) {
      const match = /^ALTER TABLE module_records ADD COLUMN (activity_type|activity_name)\b/.exec(node.text);
      if (match) additions.set(match[1], node.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  const columns = new Set(db.prepare('PRAGMA table_info(module_records)').all().map(row => row.name));
  for (const name of ['activity_type', 'activity_name']) {
    assert.ok(additions.has(name), 'Owning module activity declaration missing: ' + name);
    if (!columns.has(name)) db.exec(additions.get(name));
  }
}
