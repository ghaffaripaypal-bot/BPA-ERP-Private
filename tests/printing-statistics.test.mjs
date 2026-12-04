import test from 'node:test';
import assert from 'node:assert/strict';
import {approvedModulePrintContext,moduleContextWithPrintParts} from '../app/lib/module-context.mjs';
import {processingRules} from '../app/lib/component-processing.mjs';
import {resolvePrintingStatisticPart} from '../app/lib/printing-statistics.mjs';

const codes=['ET014','ET050','ET015','ET028','ES024','ES017','ET043','ET045'];
const old=['ET014','ET015','ET050','ET028','ET043','ET045','ES016','ES017','ES008'];
const catalog=[...new Set([...codes,...old,'ES021','ES009','EOT003'])].map(code=>({code,name:code+' source name'}));
const modules=[{label:'چاپ قطعات',parts:['legacy']},{label:'مسیر قبلی',parts:['unchanged']}];
test('statistics print choices are exactly the owner identities for the selected size; physical defaults remain nine',()=>{
 for(const [product,prefix,expected]of [['تروکار ۵ سینگل','ET',['ET014','ET028']],['تروکار 10','ET',['ET050','ET043']],['تروکار ١٢ دوقلو','ET',['ET015','ET045']],['تروکار اپتیکال 12','ET',['ET015','ET045','EOT003']],['استپلر 60P','ES',['ES024','ES017']],['کلیپس لارج','',[]]]){
  const row=approvedModulePrintContext(product,modules,catalog,{recordMode:'statistics_only'})[0];
  assert.deepEqual(row.parts.slice().sort(),expected.map(c=>c+' source name').sort());
  assert.deepEqual(row.printingParts.map(p=>p.code).sort(),expected.slice().sort());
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
test('canonical optical product code supplies size and unchanged historical cross-size observations retain their recorded identity',()=>{
 const productName='تروکار اپتیکال سینگل ولو یک تکه';
 const options=approvedModulePrintContext(productName,modules,catalog,{recordMode:'statistics_only',productCode:'BPO-12'})[0].printingParts;
 assert.deepEqual(options.map(part=>part.code),['ET015','ET045','EOT003']);
 assert.deepEqual(resolvePrintingStatisticPart({code:'EOT003'},{productName,moduleName:'چاپ قطعات',options}),{code:'EOT003',name:'EOT003 source name'});
 assert.throws(()=>resolvePrintingStatisticPart({code:'EOT003'},{productName:'تروکار 12 سینگل',moduleName:'چاپ قطعات',options}),/همین خانواده/);
 assert.ok(!approvedModulePrintContext(productName,modules,catalog.map(item=>item.code==='EOT003'?{...item,isActive:0}:item),
  {recordMode:'statistics_only',productCode:'BPO-12'})[0].printingParts.some(part=>part.code==='EOT003'));
 const previous={code:'ET050',name:'نام تاریخی'};
 const context={productName,moduleName:'چاپ قطعات',options,previous};
 assert.deepEqual(resolvePrintingStatisticPart(undefined,{...context,unchanged:true}),previous);
 assert.throws(()=>resolvePrintingStatisticPart(undefined,context),/فعال و یکتا/);
});
