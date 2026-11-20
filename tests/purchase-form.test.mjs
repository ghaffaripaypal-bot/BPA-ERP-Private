import test from 'node:test';
import assert from 'node:assert/strict';
import {purchaseQuantity,purchaseItemsReview,purchaseProgress} from '../app/lib/purchase-form.mjs';
import fs from 'node:fs';
import ts from 'typescript';
import React from 'react';
import {createRequire} from 'node:module';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),exports={};
new Function('require','exports',ts.transpileModule(fs.readFileSync(new URL('../app/components/PurchaseProgress.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)((id)=>id.startsWith('../lib/purchase-')?require('../app/lib/'+id.split('/').at(-1)):require(id),exports);
const row={catalogItemId:'C',itemName:'قطعه',quantity:'2',unit:'عدد',warehouseId:'W'},warehouses=[{id:'W',isActive:1},{id:'OFF',isActive:0}];

test('PUR08 cancelled request has a terminal result and no suggested future action or pending steps',()=>{
 assert.match(purchaseProgress('cancelled').next,/لغو/);
 const html=renderToStaticMarkup(React.createElement(exports.PurchaseProgress,{status:'cancelled'}));
 assert.match(html,/نتیجه:/);assert.match(html,/لغو/);assert.doesNotMatch(html,/اقدام بعدی|در انتظار|aria-current/);
});
test('purchase quantities accept Persian/Arabic decimals and grouped digits, rejecting ambiguous or invalid numbers',()=>{
 for(const [raw,expected] of [['۱۲۳',123],['٠٫٥',.5],['1,234.5',1234.5],['۱٬۲۳۴',1234],[' 2 ',2],['.001',.001]])assert.equal(purchaseQuantity(raw),expected);
 for(const raw of ['',0,-1,'NaN','Infinity','1,2','1 2','2e3','2.5.0','-۰٫۵'])assert.ok(Number.isNaN(purchaseQuantity(raw)));
});
test('an incomplete middle or last purchase row remains visible and blocks the whole payload without silent filtering',()=>{
 const rows=[{...row},{...row,quantity:'',itemName:''},{...row,warehouseId:'OFF'}];const before=JSON.stringify(rows),issues=purchaseItemsReview(rows,warehouses);
 assert.ok(issues.some(issue=>issue.target==='purchase-line-1'));assert.ok(issues.some(issue=>issue.target==='purchase-line-2'));assert.equal(JSON.stringify(rows),before);
 assert.deepEqual(purchaseItemsReview([row,{...row,catalogItemId:'D',quantity:'۰٫۵'}],warehouses),[]);assert.ok(purchaseItemsReview([],warehouses).length);
});
test('purchase guidance requires a real active destination and unit without inventing either',()=>{
 assert.ok(purchaseItemsReview([{...row,unit:''}],warehouses).length);assert.ok(purchaseItemsReview([{...row,warehouseId:'UNKNOWN'}],warehouses).length);assert.ok(purchaseItemsReview([{...row,itemName:'   '}],warehouses).length);
});
test('purchase lifecycle reports the responsible next actor and distinguishes purchase from warehouse receipt',()=>{
 for(const [status,actor] of [['pending','مدیر'],['approved','سقاییان'],['purchasing','سقاییان'],['purchased','قوام‌زاده']])assert.match(purchaseProgress(status).next,new RegExp(actor));
 assert.match(purchaseProgress('received').next,/تکمیل/);assert.equal(purchaseProgress('unknown').index,-1);assert.match(purchaseProgress('rejected').next,/رد/);
 const html=renderToStaticMarkup(React.createElement(exports.PurchaseProgress,{status:'purchased'}));assert.equal((html.match(/aria-current="step"/g)||[]).length,1);assert.match(html,/موجودی با ثبت دریافت انبار افزایش می‌یابد/);assert.match(html,/Lot \/ پارت/);assert.doesNotMatch(html,/<button|<form/);
});
test('purchase under review still asks the manager to decide and never displays approval as completed',()=>{
 const progress=purchaseProgress('under_review');assert.equal(progress.index,0);assert.match(progress.next,/مدیر/);assert.match(progress.next,/بررسی/);
 const html=renderToStaticMarkup(React.createElement(exports.PurchaseProgress,{status:'under_review'}));assert.equal((html.match(/aria-current="step"/g)||[]).length,1);assert.doesNotMatch(html,/class="complete"/);
});

test('PUR05 calendar status age label stays distinct from working-day SLA and known age survives unknown SLA',async()=>{const {purchaseDelayLabel}=await import('../app/lib/purchase-form.mjs');const label=purchaseDelayLabel({known:true,stage:'delivery',workingDays:9,thresholdDays:10,statusAge:{known:true,calendarDays:12}});assert.match(label,/در این وضعیت: ۱۲ روز تقویمی/);assert.match(label,/۹ روز کاری/);assert.match(label,/۱۰ روز کاری/);assert.match(purchaseDelayLabel({known:false,statusAge:{known:true,calendarDays:12}}),/در این وضعیت: ۱۲ روز تقویمی/);assert.match(purchaseDelayLabel({known:false,statusAge:{known:false}}),/سن وضعیت: نامشخص/);});
