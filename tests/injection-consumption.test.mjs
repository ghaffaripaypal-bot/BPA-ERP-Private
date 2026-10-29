import test from 'node:test';
import assert from 'node:assert/strict';
import {injectionConsumption} from '../app/lib/injection-consumption.mjs';
const formula={version:1,pieceWeightGrams:'۲٫۵',cavities:'۴',shots:'۱۰۰',runnerScrapKg:'۰٫۱',clumpKg:'۰٫۰۵'};
const counts={totalCount:400,acceptedCount:380,scrapCount:20};
test('shot mass includes rejected pieces once, plus runners and extra purge; return/PS are separate',()=>{
 const r=injectionConsumption({...formula,returnedMaterialKg:10,polystyreneKg:5},counts);
 assert.equal(r.materialKg,1.15);assert.equal(r.partsKg,1);assert.equal(r.rejectMassKg,0.05);assert.equal(r.totalCount,400);
});
test('count balance, finite positive weights and integer cavities/shots are mandatory',()=>{
 for(const value of [{...formula,cavities:0},{...formula,shots:1.5},{...formula,pieceWeightGrams:-1},{...formula,pieceWeightGrams:'Infinity'},{...formula,runnerScrapKg:-1},{...formula,version:2}])assert.throws(()=>injectionConsumption(value,counts));
 assert.throws(()=>injectionConsumption(formula,{...counts,totalCount:401}));assert.throws(()=>injectionConsumption(formula,{...counts,acceptedCount:399}));
});
test('sub-gram pieces keep mass precision and non-formula legacy records remain explicit',()=>{
 assert.equal(injectionConsumption({...formula,pieceWeightGrams:0.125,runnerScrapKg:0,clumpKg:0},counts).materialKg,0.05);
 assert.equal(injectionConsumption(undefined,counts),null);
});
