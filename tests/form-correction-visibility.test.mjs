import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const forms=readFileSync(new URL('../app/components/workspaces/FormsViewContent.tsx',import.meta.url),'utf8');
const history=readFileSync(new URL('../app/sections/ProductionEdits.tsx',import.meta.url),'utf8');

test('locked form history shows correction text and the correction button follows account id',()=>{
 assert.match(forms,/createdByUserId===currentUser\.id/);
 assert.doesNotMatch(forms,/createdByName===currentUser\.displayName/);
 assert.match(forms,/corrections=\{formCorrections\} sourceType="workflow"/);
 assert.match(history,/data-form-corrections/);
 assert.match(history,/سابقه اصلاحیه‌ها/);
 assert.match(history,/correctionText\(row\.correctionData\)/);
});
