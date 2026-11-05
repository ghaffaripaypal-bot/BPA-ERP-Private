import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildAssemblyModuleDefinitions,directModuleRequirements,validateAssemblyModuleDefinitions} from '../app/lib/assembly-module-definitions.mjs';
const source=JSON.parse(readFileSync(new URL('../app/data/assembly-module-source.json',import.meta.url),'utf8'));
const definitions=()=>buildAssemblyModuleDefinitions(source);
const find=(family,name)=>definitions().modules.find(m=>m.family===family&&m.name===name);
const requirements=(family,name,count)=>directModuleRequirements(find(family,name),count);
test('three source manifests contain only the permitted BOM fields and provenance',()=>{
 assert.deepEqual(source.sources.map(s=>s.family),['stapler','trocar','clips']);
 assert.deepEqual(source.sources.map(s=>s.rows.length),[56,359,60]);
 for(const s of source.sources)for(const r of s.rows)assert.deepEqual(Object.keys(r).sort(),['ComponentItemCode','ParentItemCode','QtyPer','row']);
});
test('ten pusher robots consume exactly cartridge10 left150 right150',()=>{
 assert.deepEqual(requirements('stapler','ربات پوشر',10),[{name:'پوشر سه دندانه چپ',quantity:150,unit:'عدد'},{name:'کارتریج استپلر',quantity:10,unit:'عدد'},{name:'پوشر سه دندانه راست',quantity:150,unit:'عدد'}]);
});
test('needle robots consume direct predecessor and three needles without repeating raw pusher inputs',()=>{
 const rows=requirements('stapler','ربات سوزن',10);assert.equal(rows.length,4);assert.equal(rows.find(r=>r.name==='ربات پوشر').quantity,10);
 for(const size of ['3','3.5','4'])assert.equal(rows.find(r=>r.name==='منگنه استپلر سایز '+size).quantity,300);
 assert.ok(rows.every(r=>!['کارتریج استپلر','پوشر سه دندانه چپ','پوشر سه دندانه راست'].includes(r.name)));
});
test('intentional zero rows remain documented but never consume and QC has no stock requirements',()=>{
 const holder=find('stapler','مونتاژ هولدر فلزی محصول نهایی');assert.equal(holder.inputs.find(r=>r.name==='هولدر کارتریج استپلر').quantity,0);
 assert.ok(directModuleRequirements(holder,10).every(r=>r.name!=='هولدر کارتریج استپلر'));
 assert.equal(find('stapler','تست عملکرد 1').inputs[0].quantity,0);
 const fire=find('stapler','ماژول فایر');assert.equal(fire.kind,'qc');assert.equal(fire.displayName,'QC فایر');assert.deepEqual(directModuleRequirements(fire,10),[]);assert.deepEqual(fire.references,['مونتاژ هولدر فلزی فایر','مونتاژ فک فلزی']);
});
test('clips all sizes use assembly then separate press then glue with one countable adhesive',()=>{
 for(const size of ['لارج','مدیوم','ایکس لارج']){
  assert.deepEqual(requirements('clips','ماژول پرس '+size,10),[{name:'ماژول مونتاژ '+size,quantity:10,unit:'عدد'}]);
  assert.deepEqual(requirements('clips','ماژول چسب '+size,10),[{name:'ماژول پرس '+size,quantity:10,unit:'عدد'},{name:'چسب',quantity:10,unit:'عدد'}]);
 }
});
test('dismantling consumes only the actual holder WIP and returns its metal holder once, separate from reassembly',()=>{
 const m=find('stapler','دمونتاژ کارتریج');assert.equal(m.kind,'disassembly');
 assert.deepEqual(directModuleRequirements(m,10),[{name:'مونتاژ هولدر فلزی فایر',quantity:10,unit:'عدد'}]);
 assert.deepEqual(m.outputs,[{name:'هولدر کارتریج استپلر',quantity:1,unit:'عدد',disposition:'reusable'}]);
 assert.deepEqual(requirements('stapler','مونتاژ هولدر فلزی فایر',10).map(r=>r.name),['ربات سوزن','هولدر کارتریج استپلر','اسلایدر']);
 assert.deepEqual(directModuleRequirements(find('stapler','QC قفل'),10),[]);
});
test('size5 blade shaft stage is separate for PC and steel and preproduction never repeats them',()=>{
 for(const [suffix,shaft,parent] of [['پلی کربنات','شفت پلی کربنات 5','پیش تولید ماژول 1 سایز 5'],['استیل','شفت استیل سایز 5','پیش تولید ماژول 1 استیل سایز 5']]){
  const name='مونتاژ تیغ و شفت '+suffix+' سایز 5';assert.deepEqual(requirements('trocar',name,10),[{name:'تیغ سایز 5',quantity:10,unit:'عدد'},{name:shaft,quantity:10,unit:'عدد'}]);
  const rows=requirements('trocar',parent,10);assert.equal(rows.find(r=>r.name===name).quantity,10);assert.ok(rows.every(r=>r.name!==shaft&&r.name!=='تیغ سایز 5'));
 }
});
test('optical is single with both valve options, only upper differs from size12',()=>{
 for(const valve of ['یک تکه','4 تکه']){
  const m=find('trocar','پرس التراسونیک اپتیکال - ولو '+valve);assert.deepEqual(m.productScope,{variant:'optical',singleOnly:true});
  assert.deepEqual(m.inputs.map(r=>r.name),['پیش تولید ولو '+valve,'التراسونیک کف سایز 12','التراسونیک بالا اپتیکال']);
 }
 assert.deepEqual(requirements('trocar','ماژول 1 اپتیکال',1).map(r=>r.name),['U اپتیکال','کانولا اپتیکال','آپرکپ اپتیکال']);
});
test('packing and JNJ never appear as assembly definitions and owner aliases are exact',()=>{
 const d=definitions();assert.ok(d.modules.every(m=>!m.name.startsWith('بسته بندی')&&!/JNJ/.test(m.name)));
 assert.deepEqual(d.aliases['پوشر سه دندانه چپ'],['پوشر زرد']);assert.deepEqual(d.aliases['پوشر سه دندانه راست'],['پوشر نارنجی']);
 assert.ok(d.modules.flatMap(m=>m.inputs).every(r=>r.name!=='10/12 سایزU'));
});
test('all four source U10/12 spellings resolve to the same owner-approved component',()=>{
 const rows=definitions().modules.flatMap(m=>m.inputs).filter(i=>/U/.test(i.name)&&/10\/12/.test(i.name));
 assert.equal(rows.length,4);assert.deepEqual([...new Set(rows.map(i=>i.name))],['U سایز 10/12']);
});
test('invalid or cyclic edited definitions fail before use; quantity must be positive integer',()=>{
 const bad=structuredClone(source);bad.sources[0].rows[0].QtyPer=-1;assert.throws(()=>buildAssemblyModuleDefinitions(bad),/مقدار/);
 const cycle=structuredClone(source);cycle.sources[0].rows.push({row:999,ParentItemCode:'ربات پوشر',ComponentItemCode:'ربات سوزن',QtyPer:1});assert.throws(()=>buildAssemblyModuleDefinitions(cycle),/چرخه/);
 for(const qty of [0,-1,Infinity,NaN,1.5])assert.throws(()=>requirements('stapler','ربات پوشر',qty),/تعداد/);
});
test('edited definitions cannot forge identity, outputs, QC consumption or input-free production',()=>{
 const edits=[m=>m.id='forged',m=>m.inputs=[],m=>m.inputs.forEach(i=>i.quantity=0),m=>m.inputs[0].quantity=.5,m=>m.inputs[0].name=' ',m=>m.outputs=[{name:'invented',quantity:1,unit:'عدد',disposition:'reusable'}],m=>m.references=[{}],m=>m.displayName=' ',m=>m.kind='qc'];
 for(const edit of edits){const modules=definitions().modules;edit(modules.find(m=>m.name==='ربات پوشر'));assert.throws(()=>validateAssemblyModuleDefinitions(modules));}
 for(const quantity of [0,-1,.5,Infinity,Number.MAX_SAFE_INTEGER+1]){const modules=definitions().modules;modules.find(m=>m.kind==='disassembly').outputs[0].quantity=quantity;assert.throws(()=>validateAssemblyModuleDefinitions(modules));}
 const modules=definitions().modules;modules.find(m=>m.kind==='qc').outputs=[{name:'fake',quantity:1,unit:'عدد',disposition:'reusable'}];assert.throws(()=>validateAssemblyModuleDefinitions(modules));
});

test('display labels cannot select two different definitions in one family',()=>{const modules=definitions().modules;modules.find(m=>m.name==='ربات سوزن').displayName='ربات پوشر';assert.throws(()=>validateAssemblyModuleDefinitions(modules),/نمایشی/);});
