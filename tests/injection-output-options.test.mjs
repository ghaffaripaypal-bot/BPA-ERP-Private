import test from 'node:test';
import assert from 'node:assert/strict';
import {injectionOutputOptions} from '../app/lib/injection-output-options.mjs';

import {injectionEligibility} from '../app/lib/injection-mold-catalog.mjs';

const db=(molds,catalog)=>({prepare:sql=>({all:async()=>({results:sql.includes('master_definitions')?molds:catalog})})});

test('reviewed multiple-output mold exposes the exact active counted catalog choices',async()=>{
 const result=await injectionOutputOptions(db([{code:'TM01',name:'آپرکپ'}],[
  {id:'one',code:'ET014',name:'آپرکپ ۵'}, {id:'two',code:'ET015',name:'آپرکپ ۱۰'},
 ]));
 assert.deepEqual(result.outputCatalogByMold.TM01.map(x=>x.id),['one','two']);
 assert.ok(result.outputMoldsRequiringChoice.includes('TM01'));
});

test('conflicting catalog codes and nonunique mold identities are never offered',async()=>{
 const catalog=[{id:'a',code:'ET014',name:'الف'},{id:'b',code:'ET014',name:'ب'},{id:'c',code:'ET015',name:'ده'}];
 const one=await injectionOutputOptions(db([{code:'TM01',name:'آپرکپ'}],catalog));
 assert.deepEqual(one.outputCatalogByMold.TM01.map(x=>x.id),['c']);
 const duplicate=await injectionOutputOptions(db([{code:'TM01',name:'آپرکپ'},{code:'TM01',name:'آپرکپ'}],catalog));
 assert.equal(duplicate.outputCatalogByMold.TM01,undefined);
});

const clips=[['CM01','M','EC001','CAT-6F8CE2D3-F'],['CM04','L','EC002','CAT-1C49E196-B'],['CM07','XL','EC003','CAT-34145F52-F']];

test('clip molds expose only the verified warehouse identity across each independent code cutover',async()=>{
 for(const [code,size,part,id] of clips){
  const mold={id:code,category:'mold',code,name:`کلیپس ${size}`,isActive:1};
  const old={id,code:`HPA-${size}`,name:`کلیپس سایز ${size}`,baseUnit:'عدد',isActive:1};
  const newPart={...old,code:part};
  const final={...old,id:`FINAL-${size}`,name:`هموکلیپس ${size}`};
  const mislabeled={...newPart,id:`IMPOSTOR-${size}`};
  const option=row=>({id:row.id,code:row.code,name:row.name});
  const outputs=async rows=>(await injectionOutputOptions(db([mold],rows))).outputCatalogByMold[code];
  assert.deepEqual(await outputs([old]),[option(old)]);
  assert.deepEqual(await outputs([final,newPart]),[option(newPart)]);
  assert.equal(await outputs([final,mislabeled]),undefined);
  assert.equal(await outputs([mislabeled,newPart]),undefined,'duplicate active clip codes stay out');
  for(const candidate of [old,newPart])assert.deepEqual(injectionEligibility(candidate,[mold]).molds.map(row=>row.code),[code]);
  for(const candidate of [final,mislabeled])assert.equal(injectionEligibility(candidate,[mold]).status,'unmapped');
 }
});
