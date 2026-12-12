import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const file=new URL('../app/components/SupplyMaterialBalance.tsx',import.meta.url);
const mod={exports:{}};
new Function('require','module','exports',ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(createRequire(file),mod,mod.exports);
const row={unit:'عدد',required:100,moduleOffset:20,rawRequired:80,allocated:50,shortage:30,purchaseUncoveredQuantity:20,openPurchases:[{requestId:'SYN-P',requestNo:'BUY-TEST'}]};
const render=(component,overrides={},completeStockScope=true)=>renderToStaticMarkup(React.createElement(mod.exports[component],{row:{...row,...overrides},completeStockScope}));
test('physical shortage and open purchase remainder have independent labeled amounts and units',()=>{
 const balance=render('SupplyMaterialBalance'),purchase=render('SupplyPurchaseBalance');
 assert.match(balance,/کسری فیزیکی<\/dt><dd>۳۰ عدد/);
 assert.match(balance,/سهم پوشش موجودی<\/dt><dd>۵۰ عدد/);
 assert.match(purchase,/ماندهٔ قابل درخواست/);assert.match(purchase,/۲۰ عدد/);assert.match(purchase,/BUY-TEST/);
 assert.doesNotMatch(balance,/۲۰ عدد<\/dd><\/div><\/dl>$/);
});
test('incomplete warehouse scope and uncertain stock never show definite coverage or purchasing',()=>{
 for(const [overrides,complete] of [[{},false],[{stockUncertain:true},true]]){
  const balance=render('SupplyMaterialBalance',overrides,complete),purchase=render('SupplyPurchaseBalance',overrides,complete);
  assert.match(balance,/سهم پوشش موجودی<\/dt><dd>نامشخص/);assert.match(balance,/کسری فیزیکی<\/dt><dd>نامشخص/);
  assert.doesNotMatch(purchase,/۲۰ عدد/);assert.match(purchase,/نامشخص/);
 }
});
test('missing or invalid quantities are unknown while zero remains a valid quantity',()=>{
 for(const value of [null,undefined,NaN,Infinity,-1]){
  const balance=render('SupplyMaterialBalance',{allocated:value}),purchase=render('SupplyPurchaseBalance',{purchaseUncoveredQuantity:value});
  assert.match(balance,/سهم پوشش موجودی<\/dt><dd>نامشخص/);assert.match(purchase,/نامشخص/);assert.doesNotMatch(purchase,/۰ عدد/);
  const physical=render('SupplyPhysicalShortage',{shortage:value});assert.match(physical,/نامشخص/);assert.doesNotMatch(physical,/title=/);
 }
 assert.match(render('SupplyPurchaseBalance',{purchaseUncoveredQuantity:0}),/۰ عدد/);
});
test('readable purchase references do not require purchase creation permission and restricted references remain masked',()=>{
 assert.match(render('SupplyPurchaseReferences'),/BUY-TEST/);
 const html=render('SupplyPurchaseReferences',{openPurchases:[{blocked:true,requestId:'PRIVATE-ID',requestNo:'PRIVATE-NO'}]});assert.match(html,/دسترسی محدود/);assert.doesNotMatch(html,/PRIVATE/);
});
test('uncertain and legacy purchase coverage stay unknown and restricted references stay private',()=>{
 for(const flag of ['purchaseCoverageUncertain','purchaseCoverageLegacyBlocked'])assert.match(render('SupplyPurchaseBalance',{[flag]:true}),/نامشخص/);
 const html=render('SupplyPurchaseBalance',{openPurchases:[{blocked:true,requestId:'PRIVATE-ID',requestNo:'PRIVATE-NO'}]});
 assert.match(html,/دسترسی محدود/);assert.doesNotMatch(html,/PRIVATE/);
});
test('a missing split is not evidence that a receipt moved',()=>{
 const html=render('SupplyPurchaseBalance',{purchaseCoverageLegacyBlocked:true,purchaseCoverageUncertain:true,purchaseUncoveredQuantity:null});
 assert.match(html,/نامشخص/);
 assert.match(html,/تفکیک/);
 assert.doesNotMatch(html,/انتقال رسید|۲۰ عدد/);
});
