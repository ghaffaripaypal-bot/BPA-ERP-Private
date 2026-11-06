import test from 'node:test';import assert from 'node:assert/strict';import source from '../app/data/assembly-module-source.json' with {type:'json'};
import {buildAssemblyModuleDefinitions} from '../app/lib/assembly-module-definitions.mjs';
import {assemblyModuleFamily,eligibleAssemblyModules} from '../app/lib/assembly-module-eligibility.mjs';
const modules=buildAssemblyModuleDefinitions(source).modules,names=p=>eligibleAssemblyModules(modules,p).map(m=>m.name);
test('only stapler60P is strict, never JNJ or unrelated products',()=>{assert.equal(assemblyModuleFamily('استپلر ۶۰P'),'stapler');for(const p of ['استپلر JNJ','استپلر','هندل','فورسپس ۲۳','کلیپس تیتانیومی'])assert.equal(assemblyModuleFamily(p),'');});
test('source graph selects size5 PC or steel separately, shared5 offers both and no12',()=>{const pc=names('تروکار 5 سینگل'),steel=names('تروکار 5 سینگل استیل'),shared=names('تروکار 5');assert.ok(pc.includes('مونتاژ تیغ و شفت پلی کربنات سایز 5'));assert.ok(!pc.some(n=>/استیل|سایز 12/.test(n)));assert.ok(steel.includes('مونتاژ تیغ و شفت استیل سایز 5'));assert.ok(!steel.some(n=>/پلی کربنات/.test(n)));assert.ok(shared.includes('مونتاژ تیغ و شفت استیل سایز 5'));});
test('optical inherits12 cannula but only optical ultrasound, both valves unless specified, never double',()=>{const a=names('تروکار اپتیکال');assert.ok(a.includes('پرس کانولا سایز 12'));assert.ok(a.includes('پرس التراسونیک اپتیکال - ولو 4 تکه'));assert.ok(a.includes('پرس التراسونیک اپتیکال - ولو یک تکه'));assert.ok(!a.some(n=>/پرس التراسونیک سایز|سایز 5|سایز 10/.test(n)));assert.equal(names('تروکار اپتیکال دوقلو').length,0);assert.ok(!names('تروکار اپتیکال ولو یک تکه').some(n=>/4 تکه/.test(n)));});
test('clips graph reaches added press and matches exactly the selected size',()=>{assert.deepEqual(names('هموکلیپس XLarge').sort(),['ماژول مونتاژ ایکس لارج','ماژول پرس ایکس لارج','ماژول چسب ایکس لارج'].sort());});
test('catalog component with a module name does not add an unrelated module to product eligibility',()=>{
 const edited=structuredClone(modules),assembly=edited.find(m=>m.name==='ماژول مونتاژ لارج');
 assembly.inputs.push({name:'ماژول مونتاژ مدیوم',catalogItemId:'synthetic-catalog',quantity:1,unit:'عدد',source:'manual'});
 assert.ok(!eligibleAssemblyModules(edited,'کلیپس L').some(m=>m.name==='ماژول مونتاژ مدیوم'));
});
