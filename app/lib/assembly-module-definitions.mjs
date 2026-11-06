const families=new Set(['stapler','trocar','clips']);
const ownerSource='تصمیم مالک ۱۴۰۵/۰۸/۱۴';
const clean=value=>String(value??'').trim().replace(/\s+/g,' ');
const canonical=value=>['10/12 سایزU','U سایز10/12','U سایز 10/12'].includes(clean(value))?'U سایز 10/12':clean(value);
const moduleId=(family,name)=>family+':'+canonical(name);
const packing=name=>/^بسته[\s‌]*بندی/.test(name);
const fail=message=>{throw new Error(message);};
function input(name,quantity,source){return {name:canonical(name),quantity,unit:'عدد',source};}

/** Definitions are source-only. This module cannot query or import inventory. */
export function buildAssemblyModuleDefinitions(document){
 if(document?.schemaVersion!==1||!Array.isArray(document.sources))fail('مرجع تعریف ماژول معتبر نیست.');
 const modules=new Map();
 for(const source of document.sources){
  if(!families.has(source.family)||!Array.isArray(source.rows))fail('خانواده یا ردیف‌های مرجع معتبر نیست.');
  for(const row of source.rows){
   const name=canonical(row.ParentItemCode),part=canonical(row.ComponentItemCode),quantity=row.QtyPer;
   if(!name||!part||name.length>300||part.length>300)fail('نام ماژول یا جزء معتبر نیست.');
   if(typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<0||quantity>Number.MAX_SAFE_INTEGER)fail('مقدار جزء معتبر نیست.');
   if(packing(name))continue;
   const id=moduleId(source.family,name);
   if(!modules.has(id))modules.set(id,{id,family:source.family,name,kind:name==='تست عملکرد 1'?'qc':'module',inputs:[],references:[],source:{file:source.file,sheet:source.sheet,sha256:source.sha256}});
   const definition=modules.get(id);
   if(definition.inputs.some(i=>i.name===part))fail('جزء تکراری در تعریف ماژول وجود دارد.');
   definition.inputs.push(input(part,quantity,{file:source.file,sheet:source.sheet,row:row.row}));
  }
 }
 const add=(family,name,inputs,extra={})=>{const id=moduleId(family,name);if(modules.has(id))fail('ماژول افزوده‌شده در مرجع تکراری است.');const value={id,family,name,kind:'module',inputs:inputs.map(([n,q])=>input(n,q,ownerSource)),references:[],source:ownerSource,...extra};modules.set(id,value);return value;};
 const get=(family,name)=>modules.get(moduleId(family,name))||fail('ماژول مورد انتظار در مرجع وجود ندارد: '+name);
 // A QC test references physical inputs but neither consumes nor produces stock.
 add('stapler','ماژول فایر',[],{kind:'qc',displayName:'QC فایر',references:['مونتاژ هولدر فلزی فایر','مونتاژ فک فلزی']});
 add('stapler','QC قفل',[],{kind:'qc',references:['ماژول فایر'],referenceStatus:'healthy'});
 // Only the assembled WIP is debited. Its already consumed inner parts are
 // disposal references, never a second debit of the original raw inventory.
 add('stapler','دمونتاژ کارتریج',[['مونتاژ هولدر فلزی فایر',1]],{kind:'disassembly',outputs:[{name:'هولدر کارتریج استپلر',quantity:1,unit:'عدد',disposition:'reusable'}],scrapReferences:['کارتریج استپلر','پوشر سه دندانه چپ','پوشر سه دندانه راست','اسلایدر']});
 get('stapler','مونتاژ هولدر فلزی محصول نهایی').reusePredecessor='دمونتاژ کارتریج';
 for(const size of ['لارج','مدیوم','ایکس لارج']){
  const press='ماژول پرس '+size,montage='ماژول مونتاژ '+size;
  get('clips',montage);add('clips',press,[[montage,1]]);
  const glue=get('clips','ماژول چسب '+size),previous=glue.inputs.find(i=>i.name===montage);
  if(!previous||previous.quantity!==1)fail('مرجع مرحله چسب با ترتیب مصوب سازگار نیست.');
  previous.name=press;previous.source={original:previous.source,override:ownerSource};
 }
 for(const [variant,shaft,parent] of [['پلی کربنات','شفت پلی کربنات 5','پیش تولید ماژول 1 سایز 5'],['استیل','شفت استیل سایز 5','پیش تولید ماژول 1 استیل سایز 5']]){
  const name='مونتاژ تیغ و شفت '+variant+' سایز 5',pre=get('trocar',parent);
  for(const part of ['تیغ سایز 5',shaft])if(pre.inputs.find(i=>i.name===part)?.quantity!==1)fail('مرجع تیغ و شفت با مرحله مصوب سازگار نیست.');
  add('trocar',name,[['تیغ سایز 5',1],[shaft,1]],{productScope:{size:5,shaft:variant,blade:'steel'}});
  const at=pre.inputs.findIndex(i=>i.name==='تیغ سایز 5');pre.inputs=pre.inputs.filter(i=>!['تیغ سایز 5',shaft].includes(i.name));pre.inputs.splice(at,0,input(name,1,ownerSource));
 }
 for(const valve of ['یک تکه','4 تکه']){
  const original=get('trocar','پرس التراسونیک سایز 12 - ولو '+valve);
  add('trocar','پرس التراسونیک اپتیکال - ولو '+valve,original.inputs.map(i=>[i.name==='التراسونیک بالا سایز 12'?'التراسونیک بالا اپتیکال':i.name,i.quantity]),{productScope:{variant:'optical',singleOnly:true}});
 }
 validateAssemblyModuleDefinitions([...modules.values()]);
 return {schemaVersion:1,modules:[...modules.values()],aliases:{'پوشر سه دندانه چپ':['پوشر زرد'],'پوشر سه دندانه راست':['پوشر نارنجی'],'U سایز 10/12':['10/12 سایزU','U سایز10/12']}};
}

/** Also applied to edited revisions before they become authoritative. */
export function validateAssemblyModuleDefinitions(modules){
 if(!Array.isArray(modules)||!modules.length||modules.length>500)fail('تعریف ماژول خالی یا بیش از حد مجاز است.');
 const index=new Map(),labels=new Set(),codes=new Set();
 const validName=n=>typeof n==='string'&&n===canonical(n)&&n.length>0&&n.length<=300&&![...n].some(c=>c.charCodeAt(0)<32);
 for(const m of modules){
  if(!m||!families.has(m.family)||!validName(m.name)||packing(m.name)||/JNJ/i.test(m.name)||!['module','qc','disassembly'].includes(m.kind)||!Array.isArray(m.inputs)||m.inputs.length>200||m.id!==moduleId(m.family,m.name)||(m.displayName!==undefined&&!validName(m.displayName)))fail('تعریف ماژول معتبر نیست.');
  const key=moduleId(m.family,m.name);if(index.has(key))fail('ماژول تکراری است.');index.set(key,m);
  if(m.code!==undefined){if(typeof m.code!=='string'||m.code!==m.code.trim()||m.code.length>100||[...m.code].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))fail('کد ماژول معتبر نیست.');if(m.code){const code=m.code.toLocaleUpperCase('en-US');if(codes.has(code))fail('کد ماژول تکراری است.');codes.add(code);}}
  const label=moduleId(m.family,m.displayName||m.name);if(labels.has(label))fail('نام نمایشی ماژول تکراری است.');labels.add(label);
  const names=new Set(),refs=new Set();for(const i of m.inputs){if(!i||!validName(i.name)||names.has(i.name))fail('جزء تکراری یا نامعتبر است.');names.add(i.name);if(!Number.isSafeInteger(i.quantity)||i.quantity<0||i.unit!=='عدد')fail('مقدار یا واحد جزء معتبر نیست.');
   for(const key of ['moduleId','catalogItemId'])if(i[key]!==undefined&&(typeof i[key]!=='string'||!i[key]||i[key].length>500||[...i[key]].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127)))fail('شناسه جزء معتبر نیست.');
   if(i.moduleId&&i.catalogItemId)fail('جزء باید فقط یک مرجع داشته باشد.');const ref=i.moduleId?'module:'+i.moduleId:i.catalogItemId?'catalog:'+i.catalogItemId:null;if(ref&&refs.has(ref))fail('مرجع جزء تکراری است.');if(ref)refs.add(ref);
  }
  for(const refs of [m.references,m.scrapReferences??[]])if(!Array.isArray(refs)||refs.length>200||refs.some(n=>!validName(n))||new Set(refs).size!==refs.length)fail('مرجع ماژول معتبر نیست.');
  if(m.kind==='qc'){if(m.inputs.some(i=>i.quantity>0)||(m.outputs??[]).length)fail('آزمون کنترل کیفیت مصرف یا خروجی موجودی ندارد.');}
  else if(!m.inputs.some(i=>i.quantity>0))fail('ماژول فیزیکی باید ورودی مثبت داشته باشد.');
  if(m.kind!=='disassembly'&&m.outputs!==undefined)fail('خروجی ماژول عادی از نام همان ماژول تعیین می‌شود.');
  if(m.kind==='disassembly'){
   if(!Array.isArray(m.outputs)||!m.outputs.length||m.outputs.length>100)fail('خروجی دمونتاژ الزامی است.');
   const seen=new Set();for(const o of m.outputs){if(!o||!validName(o.name)||seen.has(o.name)||!Number.isSafeInteger(o.quantity)||o.quantity<=0||o.unit!=='عدد'||o.disposition!=='reusable')fail('خروجی دمونتاژ معتبر نیست.');seen.add(o.name);}
  }
 }
 for(const m of modules)for(const i of m.inputs)if(i.moduleId){const child=index.get(i.moduleId);if(!child||child.family!==m.family||child.kind!=='module'||child.name!==i.name)fail('ماژول جزء باید از ماژول‌های مونتاژ همین خانواده باشد.');}
 const active=new Set(),visited=new Set();
 function visit(id){if(active.has(id))fail('چرخه در تعریف ماژول وجود دارد.');if(visited.has(id))return;active.add(id);const m=index.get(id);for(const i of m.inputs){const child=i.moduleId||(!i.catalogItemId?moduleId(m.family,i.name):null);if((i.moduleId||i.quantity>0)&&index.has(child))visit(child);}active.delete(id);visited.add(id);}
 for(const id of index.keys())visit(id);
 return true;
}

/** One conversion takes direct inputs only; predecessor raw inputs stay inside its WIP. */
export function directModuleRequirements(module,count){
 if(!Number.isSafeInteger(count)||count<=0)fail('تعداد باید عدد صحیح و بیشتر از صفر باشد.');
 if(!module)fail('ماژول انتخاب نشده است.');
 if(module.kind==='qc')return [];
 return module.inputs.filter(i=>i.quantity>0).map(i=>{const quantity=i.quantity*count;if(!Number.isSafeInteger(quantity))fail('تعداد مصرف قابل ثبت نیست.');return {name:i.name,quantity,unit:i.unit,...(i.moduleId?{moduleId:i.moduleId}:{}),...(i.catalogItemId?{catalogItemId:i.catalogItemId}:{})};});
}
