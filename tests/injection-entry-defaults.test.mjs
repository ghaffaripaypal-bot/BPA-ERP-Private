import test from 'node:test';
import assert from 'node:assert/strict';
import {injectionEntryDefaults} from '../app/lib/injection-entry-defaults.mjs';
const identity={partName:'قطعه ساختگی الف',moldCode:'SYN-M1'};
const row=(extra={})=>({id:'SYN-1',formType:'injection',productName:identity.partName,moduleName:'نام خروجی قابل ویرایش',moldCode:identity.moldCode,result:'',createdAt:'2026-11-01 10:00:00',workDate:'1405/08/10',cycleSeconds:31,operationDetails:JSON.stringify({injection:{consumption:{version:1,pieceWeightGrams:2.5,cavities:8,shots:100,runnerScrapKg:0.125,clumpKg:0.25}}}),...extra});
test('entry defaults use exact injection part plus selected mold, excluding cancelled and unrelated records',()=>{
 const good=row(),invalid=[row({id:'part',productName:identity.partName+' دوم'}),row({id:'mold',moldCode:'SYN-M2'}),row({id:'type',formType:'production'}),row({id:'cancel',result:'cancelled'})];
 assert.deepEqual(injectionEntryDefaults([...invalid,good],identity),{pieceWeightGrams:2.5,cycleSeconds:31,runnerScrapKg:0.125});
 assert.deepEqual(injectionEntryDefaults(invalid,identity),{});
 assert.deepEqual(injectionEntryDefaults([good],{...identity,partName:''}),{});
});
test('captured output identity wins over an injection program label',()=>{
 const detail=JSON.parse(row().operationDetails);
 const observed=row({productName:'نام برنامه',operationDetails:JSON.stringify({...detail,outputItemName:identity.partName})});
 const different=row({operationDetails:JSON.stringify({...detail,outputItemName:'خروجی دیگر'})});
 assert.equal(injectionEntryDefaults([observed,different],identity).pieceWeightGrams,2.5);
 assert.deepEqual(injectionEntryDefaults([different],identity),{});
});
test('latest means createdAt, with SQLite UTC and ISO offsets, independent of list order and work date',()=>{
 const old=row({id:'old',createdAt:'2026-11-01T13:00:00+03:30',workDate:'1405/08/12',cycleSeconds:9});
 const latest=row({id:'latest',createdAt:'2026-11-01 10:00:00',workDate:'1405/08/01'});
 for(const records of [[latest,old],[old,latest]])assert.deepEqual(injectionEntryDefaults(records,identity),{pieceWeightGrams:2.5,cycleSeconds:31,runnerScrapKg:0.125});
 const tied=row({id:'Z',cycleSeconds:45});assert.equal(injectionEntryDefaults([latest,tied],identity).cycleSeconds,45);
});
test('invalid timestamps and impossible dates never become latest defaults',()=>{
 for(const createdAt of ['','yesterday','2026-02-30 10:00:00','2026-11-01','2026-11-01 25:00:00'])assert.deepEqual(injectionEntryDefaults([row({createdAt})],identity),{});
});
test('malformed/legacy consumption can supply a valid cycle while piece falls back to latest valid basis',()=>{
 const old=row(),newer=row({id:'new',createdAt:'2026-11-02 10:00:00',cycleSeconds:42,operationDetails:'{bad'});
 assert.deepEqual(injectionEntryDefaults([old,newer],identity),{pieceWeightGrams:2.5,cycleSeconds:42,runnerScrapKg:0.125});
 for(const consumption of [null,[],{version:2,pieceWeightGrams:5},{version:1,pieceWeightGrams:0},{version:1,pieceWeightGrams:-1},{version:1,pieceWeightGrams:'Infinity'},{version:1,pieceWeightGrams:1e10}]){
  assert.deepEqual(injectionEntryDefaults([row({operationDetails:JSON.stringify({injection:{consumption}})})],identity),{cycleSeconds:31});
 }
});
test('empty, negative, nonfinite and malformed cycles are ignored, while explicit zero is retained',()=>{
 for(const cycleSeconds of ['',null,-1,'Infinity','oops',1e10])assert.deepEqual(injectionEntryDefaults([row({cycleSeconds})],identity),{pieceWeightGrams:2.5,runnerScrapKg:0.125});
 assert.equal(injectionEntryDefaults([row({cycleSeconds:0})],identity).cycleSeconds,0);
});
test('default result never carries previous shots, cavities, counts, clump or legacy aggregate material',()=>{
 const result=injectionEntryDefaults([row({totalCount:800,acceptedCount:700,scrapCount:100,materialKg:99})],identity);
 assert.deepEqual(Object.keys(result).sort(),['cycleSeconds','pieceWeightGrams','runnerScrapKg']);
 assert.deepEqual(injectionEntryDefaults([],identity),{});
});
test('runner defaults retain the recorded whole-report kg amount without multiplying by historical shots',()=>{
 assert.equal(injectionEntryDefaults([row()],identity).runnerScrapKg,0.125);
 const newer=row({id:'new',createdAt:'2026-11-03 08:00:00',operationDetails:JSON.stringify({injection:{consumption:{version:1,pieceWeightGrams:3,runnerScrapKg:0}}})});
 assert.equal(injectionEntryDefaults([row(),newer],identity).runnerScrapKg,0);
 for(const runnerScrapKg of ['',null,-1,'Infinity',1e10])assert.equal(injectionEntryDefaults([row(),{...newer,operationDetails:JSON.stringify({injection:{consumption:{version:1,runnerScrapKg}}})}],identity).runnerScrapKg,0.125);
});
