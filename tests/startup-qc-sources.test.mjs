import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import test from 'node:test';
import sources from '../app/data/qc-source-templates.json' with {type:'json'};
import {qcProductionChoices,qcSourceOperationName,qcSourceProductCodes} from '../app/lib/qc-entry.mjs';

const compactUrl=new URL('../app/data/qc-production-sources.json',import.meta.url);

test('startup QC metadata preserves every production operation from the authoritative sources',()=>{
  assert.ok(existsSync(compactUrl),'compact startup operation metadata must exist');
  const compact=JSON.parse(readFileSync(compactUrl,'utf8'));
  const expected=sources.filter(source=>qcSourceOperationName(source)).map(({key,stage,entityCode,moduleLabel})=>({key,stage,entityCode,moduleLabel}));
  assert.deepEqual(compact,expected,'regenerate compact metadata when authoritative QC sources change');
  const codes=[...new Set(sources.flatMap(qcSourceProductCodes)),'UNMAPPED'];
  for(const code of codes){
    for(const family of ['استپلر','هموکلیپس','تروکار','سایر']){
      const products=[{id:'PRODUCT',code,name:code,family}];
      const modules=[{productId:'PRODUCT',moduleName:'مواد اولیه'},{productId:'PRODUCT',moduleName:'مونتاژ بدنه'}];
      assert.deepEqual(qcProductionChoices(products,modules,compact),qcProductionChoices(products,modules,sources),`operation choices changed for ${code}/${family}`);
    }
  }
  assert.ok(readFileSync(compactUrl).length<10000,'startup metadata must stay compact');
});
