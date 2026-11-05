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
 if(!Array.isArray(modules)||!modules.length)fail('تعریف ماژول خالی است.');
 const index=new Map();
 for(const m of modules){
  if(!families.has(m.family)||!clean(m.name)||packing(m.name)||!['module','qc','disassembly'].includes(m.kind)||!Array.isArray(m.inputs))fail('تعریف ماژول معتبر نیست.');
  const key=moduleId(m.family,m.name);if(index.has(key))fail('ماژول تکراری است.');index.set(key,m);
  const names=new Set();for(const i of m.inputs){if(!clean(i.name)||names.has(canonical(i.name)))fail('جزء تکراری یا نامعتبر است.');names.add(canonical(i.name));if(!Number.isFinite(i.quantity)||i.quantity<0||i.quantity>Number.MAX_SAFE_INTEGER||i.unit!=='عدد')fail('مقدار یا واحد جزء معتبر نیست.');}
 }
 const active=new Set(),visited=new Set();
 function visit(id){if(active.has(id))fail('چرخه در تعریف ماژول وجود دارد.');if(visited.has(id))return;active.add(id);const m=index.get(id);for(const i of m.inputs){const child=moduleId(m.family,i.name);if(i.quantity>0&&index.has(child))visit(child);}active.delete(id);visited.add(id);}
 for(const id of index.keys())visit(id);
 return true;
}

/** One conversion takes direct inputs only; predecessor raw inputs stay inside its WIP. */
export function directModuleRequirements(module,count){
 if(!Number.isSafeInteger(count)||count<=0)fail('تعداد باید عدد صحیح و بیشتر از صفر باشد.');
 if(!module)fail('ماژول انتخاب نشده است.');
 if(module.kind==='qc')return [];
 return module.inputs.filter(i=>i.quantity>0).map(i=>{const quantity=i.quantity*count;if(!Number.isSafeInteger(quantity))fail('تعداد مصرف قابل ثبت نیست.');return {name:i.name,quantity,unit:i.unit};});
}
