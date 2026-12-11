import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const page=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
const purchase=fs.readFileSync(new URL('../app/api/purchase-requests/route.ts',import.meta.url),'utf8');
const modules=fs.readFileSync(new URL('../app/api/module-records/route.ts',import.meta.url),'utf8');

test('opening a section loads that section list, not sibling operational snapshots',()=>{
 assert.match(page,/if \(view === "purchase"\) void refreshPurchaseRequests\(\);/);
 assert.match(page,/if \(view === "module" && !moduleRecordFocusId && userVisibleViews\(currentUser\)\.has\("module"\)\) void refreshRecords\(\);/);
 assert.match(page,/if \(view === "module" && !moduleRecordFocusId\) void refreshCatalog\(\);/);
 assert.match(page,/module: moduleRecordFocusId \? \(\s*<ModuleRecordDocument key=\{moduleRecordFocusId\} recordId=\{moduleRecordFocusId\}\/\s*>/);
 assert.match(page,/if \(view === "performance" && userVisibleViews\(currentUser\)\.has\("module"\)\) void refreshRecords\(false,\{complete:true\}\);/);
 assert.doesNotMatch(page,/if \(\s*\[\s*"warehouse",\s*"purchase",\s*"transfer",\s*"packaging",\s*"sterile-dispatch",\s*\]\.includes\(view\)\s*\) \{\s*void Promise\.all\(\[\s*refreshPurchaseRequests\(\)/);
 assert.match(page, /"forms",\s*"bom",\s*"cleanroom-requests"/);
 assert.doesNotMatch(page, /"forms",\s*"module",\s*"bom"/);
});

test('module records get one page first and batch consumption instead of N+1',()=>{
 assert.match(page,/options: \{append\?: boolean; complete\?: boolean\}/);
 assert.match(page,/onLoadMore=\{\(\) => void refreshRecords\(false,\{append:true\}\)\}/);
 assert.match(modules,/readModuleListConsumptions/);
 assert.doesNotMatch(modules,/consumption:await readConsumption\(d1,String\(record\.id\)\)/);
});

test('purchase list pages omit stored attachment payloads',()=>{
 assert.match(purchase,/const listSelectFields = `/);
 assert.match(purchase,/detail\?selectFields:listSelectFields/);
 assert.match(purchase,/redactPurchaseListAttachments/);
 assert.doesNotMatch(purchase,/listSelectFields = `[^`]*attachment_data as attachmentData/);
});
