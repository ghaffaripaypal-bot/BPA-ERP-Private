import test from 'node:test';
import assert from 'node:assert/strict';
import {injectionOutputOptions} from '../app/lib/injection-output-options.mjs';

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
