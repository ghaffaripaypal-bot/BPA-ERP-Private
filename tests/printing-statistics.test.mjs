import test from 'node:test';
import assert from 'node:assert/strict';
import {approvedModulePrintContext,moduleContextWithPrintParts} from '../app/lib/module-context.mjs';
import {processingRules} from '../app/lib/component-processing.mjs';

const codes=['ET050','ET015','ET028','ES024','ES017','ET043','ET045'];
const old=['ET014','ET015','ET050','ET028','ET043','ET045','ES016','ES017','ES008'];
const catalog=[...new Set([...codes,...old,'ES021','ES009'])].map(code=>({code,name:code+' source name'}));
const modules=[{label:'چاپ قطعات',parts:['legacy']},{label:'مسیر قبلی',parts:['unchanged']}];
test('statistics print choices are exactly the seven owner identities in their current family; physical defaults remain nine',()=>{
 for(const [product,prefix]of [['تروکار 10','ET'],['استپلر 60P','ES'],['کلیپس لارج','']]){
  const row=approvedModulePrintContext(product,modules,catalog,{recordMode:'statistics_only'})[0];
  assert.deepEqual(row.parts.slice().sort(),codes.filter(c=>prefix&&c.startsWith(prefix)).map(c=>c+' source name').sort());
  assert.deepEqual(row.printingParts.map(p=>p.code).sort(),codes.filter(c=>prefix&&c.startsWith(prefix)).sort());
  assert.deepEqual(approvedModulePrintContext(product,modules,catalog)[0].parts.slice().sort(),old.filter(c=>prefix&&c.startsWith(prefix)).map(c=>c+' source name').sort());
 }
 assert.deepEqual(processingRules.filter(r=>r.print).map(r=>r.code).sort(),old.slice().sort());
 assert.deepEqual(modules[0].parts,['legacy']);
});
test('statistics choices omit ambiguous or missing catalog codes and inactive overlay carries only print metadata',()=>{
 const catalog2=[...catalog,{code:'et050',name:'duplicate'}];
 const approved=approvedModulePrintContext('تروکار 10',modules,catalog2,{recordMode:'statistics_only'});
 assert.equal(approved[0].printingParts.some(r=>r.code==='ET050'),false);
 const overlay=moduleContextWithPrintParts(modules,approved);
 assert.deepEqual(overlay[0].printingParts,approved[0].printingParts);
 assert.deepEqual(overlay[1],modules[1]);
});
