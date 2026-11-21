import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('cleanroom request recovery is scoped to the open document', () => {
  const source=readFileSync(new URL('../app/components/CleanroomRequestEditor.tsx',import.meta.url),'utf8');
  assert.match(source,/documentId=\{request\.id\}/);
  const recovered=source.slice(source.indexOf('onResolved='), source.indexOf('/>', source.indexOf('onResolved=')));
  assert.match(recovered,/result\.documentId\s*===\s*request\.id/);
});