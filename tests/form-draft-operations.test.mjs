import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const workspaces=['WarehouseView','TransfersView','InventoryCountsView','CleanroomRequestsView','InjectionMaterialRequestsPanel','PurchaseView','PackagingView','SterileDispatchView'];
const components=['purchase-receipt','PurchaseCompletionEditor','PurchaseCleanroomCustody','CleanroomRequestEditor','InjectionMaterialDeliveryDialog','PackagingReceiptPanel','PhysicalPackagingPanel','ReadyProductPackaging','SterileCasePanel','AssemblyOpeningStock','AssemblyPartReturn'];
for(const name of [...workspaces,...components])test(`operational registration forms in ${name} use an identified draft boundary`,()=>{
 const path=`../app/components/${workspaces.includes(name)?'workspaces/':''}${name}.tsx`,source=fs.readFileSync(new URL(path,import.meta.url),'utf8');
 const ast=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let forms=0;
 function walk(node){if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){const tag=node.tagName.getText(ast);assert.notEqual(tag,'form',`${name} still has an unprotected native form`);if(tag==='DraftForm'){forms++;assert.ok(node.attributes.properties.some(p=>ts.isJsxAttribute(p)&&p.name.text==='draftId'),`${name} draft has no stable identity`);}}ts.forEachChild(node,walk);}walk(ast);assert.ok(forms,`${name} has no draft form`);
});
test('delivery receipt and actual purchase retain only editable line values in local drafts',()=>{
 for(const name of ['purchase-receipt','PurchaseCompletionEditor']){const source=fs.readFileSync(new URL(`../app/components/${name}.tsx`,import.meta.url),'utf8');assert.match(source,/useDraftState/);assert.doesNotMatch(source,/useDraftState[^;]*(?:purchaseReceiptDraft|purchaseActualDraft)\(/s,`${name} must rebuild authoritative balances from fresh request`);}
});
test('canceling purchase completion does not acknowledge a successful draft commit',()=>{
 const source=fs.readFileSync(new URL('../app/components/PurchaseCompletionEditor.tsx',import.meta.url),'utf8');const close=source.match(/const close=\(\)=>\{([^}]+)\}/)?.[1];assert.ok(close);assert.doesNotMatch(close,/markFormCommitted|\.commit\(/);
});
