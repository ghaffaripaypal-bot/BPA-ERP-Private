import test from 'node:test';
import assert from 'node:assert/strict';
import * as form from '../app/lib/purchase-form.mjs';
import {purchaseSnapshotCaughtUp} from '../app/lib/purchase-committed-state.mjs';
import fs from 'node:fs';import ts from 'typescript';import React from 'react';import {createRequire} from 'node:module';import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),component={};
new Function('require','exports',ts.transpileModule(fs.readFileSync(new URL('../app/components/purchase-receipt.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)((id)=>id==='../lib/purchase-form.mjs'?form:require(id),component);
const originals=[{lineId:'stable-A',itemName:'قطعه',quantity:.3,unit:'عدد',warehouseId:'W'},{itemName:'دوم',quantity:2,unit:'عدد',warehouseId:'W'}];
const request={id:'P',status:'purchased',items:JSON.stringify(originals),receiptTrackingVersion:1};
test('per-line received status and delay distinguish complete and outstanding lines',()=>{
 const html=renderToStaticMarkup(React.createElement(component.PurchaseReceiptReadback,{request:{...request,status:'partially_received',delay:{known:true,stage:'delivery',workingDays:14,thresholdDays:10,overdue:true,overdueDays:4},receiptState:{tracking:'tracked',receipts:[],lines:[{lineId:'stable-A',orderedQuantity:.3,receivedQuantity:.3,remainingQuantity:0},{lineId:'legacy:1',orderedQuantity:2,receivedQuantity:1,remainingQuantity:1}]}},warehouses:[]}));
 assert.match(html,/دریافت کامل/);assert.match(html,/دریافت بخشی/);
 assert.equal((html.match(/۴ روز کاری پس از موعد/g)||[]).length,1);
});
test('receipt drafts prefill exact remaining and preserve stable legacy identities and originals',()=>{
 assert.equal(typeof form.purchaseReceiptDraft,'function');
 const before=JSON.stringify(request),draft=form.purchaseReceiptDraft(request);
 assert.deepEqual(draft.map(r=>[r.lineId,r.quantity]),[['stable-A','0.3'],['legacy:1','2']]);
 const partial={...request,status:'partially_received',receiptState:{tracking:'tracked',receipts:[{id:'R1'}],lines:[{lineId:'stable-A',orderedQuantity:.3,receivedQuantity:.1,remainingQuantity:.2},{lineId:'legacy:1',orderedQuantity:2,receivedQuantity:0,remainingQuantity:2}]}};
 assert.equal(form.purchaseReceiptDraft(partial)[0].quantity,'0.2');assert.equal(JSON.stringify(request),before);
 assert.throws(()=>form.purchaseReceiptDraft({...request,items:'{}'}));
 assert.throws(()=>form.purchaseReceiptDraft({...request,status:'partially_received'}));
 assert.throws(()=>form.purchaseReceiptDraft({...request,items:JSON.stringify([originals[0],originals[0]])}));
});
test('receipt review requires finite nonnegative quantity, exact remaining, positive total and positive-line Lot only',()=>{
 assert.equal(typeof form.purchaseReceiptReview,'function');
 const row={lineId:'A',itemName:'قطعه',quantity:'۰٫۲',remainingQuantity:.2,lotNumber:'LOT-A'};
 assert.deepEqual(form.purchaseReceiptReview([row,{...row,lineId:'B',quantity:'0',lotNumber:''}]),[]);
 for(const patch of [{quantity:'-1'},{quantity:'Infinity'},{quantity:'NaN'},{quantity:'.20000000000000004'},{lotNumber:' '}])assert.ok(form.purchaseReceiptReview([{...row,...patch}]).length);
 assert.ok(form.purchaseReceiptReview([{...row,quantity:'0',lotNumber:''}]).length);
 assert.deepEqual(form.purchaseReceiptReview([{...row,quantity:'0.0000000000000000001',remainingQuantity:1}]),[]);
 assert.deepEqual(form.purchaseReceiptReview([{...row,quantity:'1e-19',remainingQuantity:1}]),[]);
 assert.equal(form.purchaseReceiptDraft({...request,items:JSON.stringify([{...originals[0],quantity:1e-19}])})[0].quantity,'1e-19');
});
test('same partial status cannot erase a later confirmed receipt on stale refresh',()=>{
 const older={status:'partially_received',receiptState:{receipts:[{id:'R1'}]}};
 const confirmed={status:'partially_received',receiptState:{receipts:[{id:'R1'},{id:'R2'}]}};
 assert.equal(purchaseSnapshotCaughtUp(older,confirmed),false);
 assert.equal(purchaseSnapshotCaughtUp(confirmed,older),true);
});
test('partial receipt progress keeps Ghavam responsible without declaring completion',()=>{
 assert.equal(form.purchaseProgress('partially_received').index,3);
 assert.match(form.purchaseProgress('partially_received').next,/قوام|مانده/);
});
test('rounded numeric remaining never allows receipt above exact text headroom',()=>{
 const request={status:'partially_received',items:JSON.stringify([{lineId:'L',itemName:'قطعه',quantity:1,unit:'عدد'}]),receiptState:{tracking:'tracked',receipts:[{id:'R'}],lines:[{lineId:'L',orderedQuantity:1,receivedQuantity:1e-20,remainingQuantity:1,orderedQuantityText:'1',receivedQuantityText:'0.00000000000000000001',remainingQuantityText:'0.99999999999999999999'}]}};
 const [row]=form.purchaseReceiptDraft(request);assert.equal(row.quantity,'0.99999999999999999999');
 assert.ok(form.purchaseReceiptReview([{...row,quantity:'1',lotNumber:'L'}]).length);
 assert.deepEqual(form.purchaseReceiptReview([{...row,quantity:'0.9999999999999999',lotNumber:'L'}]),[]);
});
test('tracked received without ledger is corruption and never presented as a legacy receipt',()=>{
 const html=renderToStaticMarkup(React.createElement(component.PurchaseReceiptReadback,{request:{...request,status:'received'},warehouses:[]}));
 assert.match(html,/دفتر رسید قابل خواندن نیست/);assert.doesNotMatch(html,/تحویل تاریخی فاقد پیوند/);
});
test('receipt trace exposes exact receipt and movement links without guessing references',()=>{
 const receipt={id:'R/1',requestId:'P',receiptNo:'RCPT-1',receivedByName:'انباردار',receivedAt:'2026-10-27',movementDate:'1405/08/05',lines:[{id:'RL',requestLineId:'stable-A',itemName:'قطعه',unit:'عدد',quantity:.1,lotNumber:'L',movementId:'MOV/1',inventoryItemId:'PHYS/1',warehouseId:'W'}]};
 const html=renderToStaticMarkup(React.createElement(component.PurchaseReceiptReadback,{request:{...request,status:'partially_received',receiptState:{tracking:'tracked',lines:[],receipts:[receipt]}},warehouses:[],formatReceivedAt:()=> '۱۴۰۵/۰۸/۰۵، ۱۱:۳۰:۰۰ (تهران)'}));
 assert.match(html,/href="\?view=purchase&amp;request=P&amp;purchaseReceiptId=R%2F1"/);
 assert.match(html,/href="\?view=purchase&amp;request=P&amp;purchaseMovementId=MOV%2F1"/);
 assert.match(html,/۱۴۰۵\/۰۸\/۰۵، ۱۱:۳۰:۰۰ \(تهران\)/);
});

// Extract and render the actual existing component; do not mirror its filter.
const pageSource=ts.createSourceFile('page.tsx',fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const alertsNode=pageSource.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='SystemAlertsView'),alertsExports={};
assert.ok(alertsNode,'actual SystemAlertsView exists');
new Function('require','exports','useMemo','formatNumber',ts.transpileModule(alertsNode.getText(pageSource)+'\nexports.SystemAlertsView=SystemAlertsView;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)(require,alertsExports,React.useMemo,value=>Number(value).toLocaleString('fa-IR'));
test('actual manager alerts retain purchased and partial receipts and remove only fully received requests',()=>{
 const render=purchases=>renderToStaticMarkup(React.createElement(alertsExports.SystemAlertsView,{items:[],products:[],revisions:[],lines:[],purchases,releases:[],orders:[],onNavigate:()=>{}}));
 for(const status of ['purchased','partially_received']){const html=render([{id:'P',subject:'ماندهٔ دریافت نمونه',status}]);assert.match(html,/خریدهای منتظر تحویل انبار/,status);assert.doesNotMatch(html,/هیچ مورد بازی نیازمند اقدام نیست/,status);}
 const complete=render([{id:'P',subject:'تکمیل‌شده',status:'received'}]);assert.doesNotMatch(complete,/خریدهای منتظر تحویل انبار/);assert.match(complete,/هیچ مورد بازی نیازمند اقدام نیست/);
 const mixed=render([{id:'A',subject:'خریدشده',status:'purchased'},{id:'B',subject:'دریافت بخشی نمونه',status:'partially_received'},{id:'C',subject:'نباید در کارت باشد',status:'received'}]);assert.match(mixed,/۲ مورد/);assert.match(mixed,/دریافت بخشی نمونه/);assert.doesNotMatch(mixed,/نباید در کارت باشد/);
});
