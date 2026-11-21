import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../app/components/ComponentProcessing.tsx',import.meta.url),'utf8');

test('recovered processing drafts reuse the request id and original expected version',()=>{
 assert.match(source,/useDraftState\(`component-processing:\$\{selected\}`, "requestId"/);
 assert.match(source,/useDraftState\(`component-processing:\$\{selected\}`, "expectedVersion"/);
 assert.match(source,/expectedVersion:expectedVersion\|\|0/);
 assert.doesNotMatch(source,/expectedVersion:chosen\?\.version\|\|0/);
 assert.match(source,/ثبت قبلی در سرور موجود است؛ مانده به‌روز شد/);
});
