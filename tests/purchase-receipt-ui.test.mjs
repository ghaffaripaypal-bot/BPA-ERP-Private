import test from 'node:test';
import assert from 'node:assert/strict';
import * as form from '../app/lib/purchase-form.mjs';
import {purchaseSnapshotCaughtUp} from '../app/lib/purchase-committed-state.mjs';
import {loadSystemAlerts} from './helpers/system-alerts-component.mjs';
import fs from 'node:fs';import ts from 'typescript';import React from 'react';import {createRequire} from 'node:module';import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),component={};
const drafts={};
const compile=relative=>ts.transpileModule(fs.readFileSync(new URL(relative,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const libraries=id=>id.startsWith('../lib/')?require('../app/lib/'+id.split('/').at(-1)):require(id);
new Function('require','exports',compile('../app/components/FormDraft.tsx'))(libraries,drafts);
new Function('require','exports',compile('../app/components/purchase-receipt.tsx'))((id)=>id==='./FormDraft'?drafts:id==='../lib/purchase-form.mjs'?form:libraries(id),component);
const originals=[{lineId:'stable-A',itemName:'قطعه',quantity:.3,unit:'عدد',warehouseId:'W'},{itemName:'دوم',quantity:2,unit:'عدد',warehouseId:'W'}];
const request={id:'P',status:'purchased',items:JSON.stringify(originals),receiptTrackingVersion:1};
test('per-line received status and delay distinguish complete and outstanding lines',()=>{
 const html=renderToStaticMarkup(React.createElement(component.PurchaseReceiptReadback,{request:{...request,status:'partially_received',delay:{known:true,stage:'delivery',statusAge:{known:true,calendarDays:12},workingDays:14,thresholdDays:10,overdue:true,overdueDays:4},receiptState:{tracking:'tracked',receipts:[],lines:[{lineId:'stable-A',orderedQuantity:.3,receivedQuantity:.3,remainingQuantity:0},{lineId:'legacy:1',orderedQuantity:2,receivedQuantity:1,remainingQuantity:1}]}},warehouses:[]}));
 assert.match(html,/دریافت کامل/);assert.match(html,/دریافت بخشی/);
 assert.equal((html.match(/۴ روز کاری پس از موعد/g)||[]).length,1);assert.match(html,/در این وضعیت: ۱۲ روز تقویمی/);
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
test('receipt review accepts exact overage and keeps quantity, positive total and Lot validation',()=>{
 assert.equal(typeof form.purchaseReceiptReview,'function');
 const row={lineId:'A',itemName:'قطعه',quantity:'۰٫۲',remainingQuantity:.2,lotNumber:'LOT-A'};
 assert.deepEqual(form.purchaseReceiptReview([row,{...row,lineId:'B',quantity:'0',lotNumber:''}]),[]);
 for(const patch of [{quantity:'-1'},{quantity:'Infinity'},{quantity:'NaN'},{remainingQuantity:0},{lotNumber:' '}])assert.ok(form.purchaseReceiptReview([{...row,...patch}]).length);
 assert.deepEqual(form.purchaseReceiptReview([{...row,quantity:'.20000000000000004'}]),[]);
 assert.equal(form.purchaseReceiptOverage({...row,quantity:'.20000000000000004'}),'0.00000000000000004');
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
test('a received quantity above the exact unrounded remaining is shown as overage',()=>{
 const request={status:'partially_received',items:JSON.stringify([{lineId:'L',itemName:'قطعه',quantity:1,unit:'عدد'}]),receiptState:{tracking:'tracked',receipts:[{id:'R'}],lines:[{lineId:'L',orderedQuantity:1,receivedQuantity:1e-20,remainingQuantity:1,orderedQuantityText:'1',receivedQuantityText:'0.00000000000000000001',remainingQuantityText:'0.99999999999999999999'}]}};
 const [row]=form.purchaseReceiptDraft(request);assert.equal(row.quantity,'0.99999999999999999999');
 assert.deepEqual(form.purchaseReceiptReview([{...row,quantity:'1',lotNumber:'L'}]),[]);
 assert.equal(form.purchaseReceiptOverage({...row,quantity:'1'}),'0.00000000000000000001');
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
const alertsExports={SystemAlertsView:loadSystemAlerts()};
test('actual manager alerts retain purchased and partial receipts and remove only fully received requests',()=>{
 const render=purchases=>renderToStaticMarkup(React.createElement(alertsExports.SystemAlertsView,{items:[],products:[],revisions:[],lines:[],purchases,releases:[],orders:[],onNavigate:()=>{}}));
 for(const status of ['purchased','partially_received']){const html=render([{id:'P',subject:'ماندهٔ دریافت نمونه',status}]);assert.match(html,/خریدهای منتظر تحویل انبار/,status);assert.doesNotMatch(html,/هیچ مورد بازی نیازمند اقدام نیست/,status);}
 const complete=render([{id:'P',subject:'تکمیل‌شده',status:'received'}]);assert.doesNotMatch(complete,/خریدهای منتظر تحویل انبار/);assert.match(complete,/هیچ مورد بازی نیازمند اقدام نیست/);
 const mixed=render([{id:'A',subject:'خریدشده',status:'purchased'},{id:'B',subject:'دریافت بخشی نمونه',status:'partially_received'},{id:'C',subject:'نباید در کارت باشد',status:'received'}]);assert.match(mixed,/۲ مورد/);assert.match(mixed,/دریافت بخشی نمونه/);assert.doesNotMatch(mixed,/نباید در کارت باشد/);
});

const balances = (items, lines, receipts=[], legacy=false) => {
 const detail={...request,items:JSON.stringify(items),status:legacy?'received':'partially_received',receiptTrackingVersion:legacy?0:1,
  receiptState:{tracking:legacy?'legacy_unlinked':'tracked',lines,receipts}};
 const html=renderToStaticMarkup(React.createElement(component.PurchaseReceiptReadback,{request:detail,warehouses:[],formatReceivedAt:()=>''}));
 return [...html.split('class="purchase-receipt-trace"')[0].matchAll(/<article[^>]*>(.*?)<\/article>/g)].map(([,card])=>card);
};
test('balance matches actual purchase, requester, invoice and movement by line, independent of title or position',()=>{
 const rows=['A','B'].map(lineId=>({lineId,itemName:'یکسان',itemCode:'CODE-'+lineId,unit:'متر',quantity:10,requesterName:'برای '+lineId,actualPurchaseVersion:1,purchasedQuantity:100}));
 const receipts=[40,35].map((quantity,i)=>({id:'R'+i,receiptNo:'RCV'+i,invoiceNo:'001-'+i,movementDate:'1405/08/05',
  lines:[{id:'L'+i,requestLineId:'A',itemName:'یکسان',unit:'متر',quantity,lotNumber:'LOT-'+i,movementId:'MOV-'+i}]}));
 const [b,a]=balances(rows.reverse(),[{lineId:'A',purchasedQuantity:100,receivedQuantity:75,remainingQuantity:25},{lineId:'B',purchasedQuantity:100,receivedQuantity:0,remainingQuantity:100}],receipts);
 assert.match(a,/CODE-A/);assert.match(a,/برای A/);assert.match(a,/اصل درخواست.*۱۰ متر.*خرید واقعی.*۱۰۰ متر.*دریافت‌شده.*۷۵.*مانده.*۲۵/);
 assert.match(a,/۴۰ متر.*LOT-0.*001-0/);assert.match(a,/۳۵ متر.*LOT-1.*001-1/);
 assert.match(a,/aria-controls="[^"]*MOV-0"/);assert.match(a,/aria-controls="[^"]*MOV-1"/);
 assert.match(b,/CODE-B/);assert.doesNotMatch(b,/MOV-|001-|LOT-|برای A/);
});
test('zero actual is not a delivery and historical originals without proof never imply a purchase',()=>{
 const item={lineId:'A',quantity:1,itemName:'قطعه',unit:'عدد'};
 const [zero]=balances([{...item,actualPurchaseVersion:1,purchasedQuantity:0}],[{lineId:'A',purchasedQuantity:0,receivedQuantity:0,remainingQuantity:0}]);
 assert.match(zero,/خرید نشده/);assert.doesNotMatch(zero,/دریافت کامل/);
 const [legacy]=balances([item],[{lineId:'A',purchasedQuantity:1,receivedQuantity:0,remainingQuantity:1}],[],true);
 assert.match(legacy,/نامشخص/);assert.doesNotMatch(legacy,/خرید واقعی|aria-controls/);
});
test('a cancelled or rejected request retains the original but has no open delivery',()=>{
 for(const status of ['cancelled','rejected']){
  const detail={...request,status,items:JSON.stringify([{lineId:'A',itemName:'قطعه',quantity:100,unit:'عدد'}]),
   receiptState:{tracking:'tracked',lines:[{lineId:'A',receivedQuantity:0,remainingQuantity:100}],receipts:[]}};
  const html=renderToStaticMarkup(React.createElement(component.PurchaseReceiptReadback,{request:detail,warehouses:[]}));
  assert.match(html,/اصل درخواست.*۱۰۰ عدد/);
  assert.match(html,/تحویل باز ندارد/);assert.match(html,/ماندهٔ باز<\/dt><dd>۰/);
  assert.doesNotMatch(html,/هنوز دریافت نشده|دریافت کامل|مانده<\/dt><dd>۱۰۰/);
 }
});
