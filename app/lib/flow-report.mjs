import {reportDate,reportRangeError,inReportRange,normalizeReportBound} from './management-report-filters.mjs';
import {formatReportInstant} from './report-time.mjs';
import {approvedBomSource} from './bom-source-approvals.mjs';
import {safeBomAmount} from './bom-amount.mjs';
import {addNcrEvidence} from './flow-report-ncr.mjs';
import {decodeModuleDetails} from './module-context.mjs';
import {isStatisticsRecord} from './production-record-mode.mjs';
import {forcepsDefect} from './forceps-defect-report.mjs';
const number=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
const unique=(rows,key='id')=>[...new Map((rows||[]).map(r=>[r[key],r])).values()];
const sum=(rows,key)=>rows.some(r=>number(r[key])===null)?null:rows.reduce((n,r)=>n+Number(r[key]),0);
const measured=(value,unit='عدد محصول')=>value===null?{value:null,unit,state:'unknown',reason:'مقدار منبع ناقص یا نامعتبر است.'}:{value,unit,state:'measured',reason:''};
const unknown=reason=>({value:null,unit:'عدد محصول',state:'unknown',reason});
const na=()=>({value:null,unit:'',state:'not_applicable',reason:'این مسیر مرحلهٔ تولید/مونتاژ ندارد.'});
function sterileMismatch(s,move,item){
 if(!move?.id)return 'گردش خروج یکتا برای حواله پیدا نشد.';
 if(!item||!s.inventory_item_id||move.item_id!==s.inventory_item_id)return 'ردیف کالا با حواله تطابق ندارد.';
 if(!s.warehouse_id||item.warehouse_id!==s.warehouse_id||move.warehouse_id!==s.warehouse_id)return 'انبار خروج با حواله تطابق ندارد.';
 if(!s.unit||item.unit!==s.unit||move.unit!==s.unit)return 'واحد خروج با حواله تطابق ندارد.';
 if(!s.item_name||s.item_name!==move.item_name)return 'نام کالا با حواله تطابق ندارد.';
 if((s.lot_number||'')!==(move.lot_number||''))return 'سری ساخت گردش خروج و حواله یکسان نیست.';
 const day=reportDate(s.dispatch_date);
 if(!day||day!==reportDate(move.movement_date))return 'تاریخ خروج و حواله تطابق ندارد یا معتبر نیست.';
 if(!(number(s.quantity)>0)||number(move.quantity)!==number(s.quantity))return 'مقدار خروج و حواله تطابق ندارد یا معتبر نیست.';
 return '';
}
export function flowFilter(params){
 const from=normalizeReportBound(params.get('from')),to=normalizeReportBound(params.get('to')),product=(params.get('product')||'').trim();
 const error=reportRangeError(from,to);if(error)throw Error(error);if(product.length>200)throw Error('محصول معتبر انتخاب کنید.');return {from,to,product};
}
export function buildFlowReport(input,scope={}){
 const d=new Proxy(input,{get:(t,k)=>t[k]||[]}),{from='',to='',product=''}=scope;
 const inPeriod=value=>inReportRange(value,from,to),matches=name=>!product||name===product;
 const evidence=[],unplaced=[],issues=[],independent=[],shared=[],ready=[];
 const issue=(sourceId,reason,stage='lineage')=>issues.push({sourceId,reason,stage});
 const add=(stage,row,quantity,unit,orderId='',reason='',status='',date=row.work_date||row.packaging_date||row.dispatch_date||row.movement_date||row.received_at||row.created_at,sourceId=row.id||row.source_release_id)=>{
  const e={stage,sourceId,document:row.order_code||row.batch_no||row.release_no||row.dispatch_no||row.request_no||sourceId,productName:row.product_name||row.item_name||row.part_name||'',quantity:number(quantity),unit,orderId,date:reportDate(date),reason,status};if(!e.date){unplaced.push(e);issue(sourceId,'تاریخ مرحله معتبر نیست؛ انتساب این فعالیت به بازه نامشخص است.',stage);if(!from&&!to)evidence.push(e);}else if(inPeriod(date))evidence.push(e);return e;
 };
 const orders=unique(d.orders).filter(o=>matches(o.product_name)),orderMap=new Map(orders.map(o=>[o.id,o]));
 const findOrder=code=>{const found=orders.filter(o=>code&&(o.id===code||o.order_code===code));return found.length===1?found[0]:null;};
 const consumptionFor=id=>d.optionalReceipts.filter(r=>r.record_id===id).sort((a,b)=>b.revision-a.revision)[0];
 const cutovers=d.bomCutovers||[];
 const declarationOrder=new Map(),validDeclarations=unique(d.declarations).filter(w=>w.result!=='cancelled'&&(matches(w.product_name)||findOrder(w.work_order_code)));
 const brokenProducts=new Set(),brokenOrderIds=new Set();
 for(const w of validDeclarations){
  if(isStatisticsRecord(w)){const applied=consumptionFor(w.id)?.status==='applied';add('declaration',w,number(w.total_count),'عدد محصول','',applied?'ثبت آمار تولید همراه مصرف مستند منبع آماده؛ بدون دریافت یا تأیید QC.':'ثبت مستقل آمار تولید؛ فاقد اثر دریافت، مصرف یا تأیید QC.',applied?'آمار مستقل تولید؛ مصرف واقعی ورودی ثبت شد':'آمار مستقل تولید؛ بدون اثر انبار');continue;}
  const o=findOrder(w.work_order_code),valid=o&&o.product_name===w.product_name&&(!w.bom_revision_id||w.bom_revision_id===o.bom_revision_id||cutovers.some(c=>c.order_id===o.id&&c.revision_id===w.bom_revision_id));
  if(valid)declarationOrder.set(w.id,o.id);else{issue(w.id,'شناسهٔ دستور/محصول/نسخهٔ منبع وجود ندارد یا یکتا نیست.','declaration');brokenProducts.add(w.product_name);if(o)brokenOrderIds.add(o.id);}
  const value=number(w.accepted_count)!==null&&number(w.repaired_count)!==null?Number(w.accepted_count)+Number(w.repaired_count):null;
  if(value===null)issue(w.id,'تعداد معتبر اعلام تولید کامل نیست.','declaration');
  add('declaration',w,product&&!matches(w.product_name)?null:value,'عدد محصول',valid?o.id:'',!valid?'مقدار ثبت‌شدهٔ منبع '+String(value??'نامشخص')+'؛ محصول/دستور/نسخه متناقض یا اثبات‌نشده است.':'','اعلام تولید؛ مستقل از دریافت انبار');
  if(number(w.scrap_count)>0)add('scrap',w,w.scrap_count,'عدد محصول',valid?o.id:'','علت در ردیف‌های ضایعات بررسی شود.','ضایعات اعلام تولید');
 }
 const moduleDetails=(m,oid)=>{
  const stage=(m.module_name||'ماژول')+(m.shift?' · شیفت '+m.shift:'');
  if(number(m.repair_pending_count)>0)add('تعمیر در انتظار',m,m.repair_pending_count,'عدد',oid,stage,'هنوز سالم محسوب نشده است.');
  if(number(m.repaired_count)>0)add('تعمیر انجام‌شده',m,m.repaired_count,'عدد',oid,stage,'زیرمجموعهٔ سالم همین ثبت');
  let parts;
  try{parts=JSON.parse(m.scrap_details??'[]');}catch{parts=null;}
  const {waste}=decodeModuleDetails(parts);
  const incomplete=!Array.isArray(parts)||parts.some(w=>!w||typeof w.part!=='string'||
   (w.kind==='waste'&&(!w.part.trim()||!Number.isSafeInteger(w.count)||w.count<=0)))
   ||(waste.length&&sum(waste,'count')!==number(m.scrap_count));
  // A legacy projection with no count and no waste detail provides no scrap evidence.
  if(!incomplete&&m.scrap_count===undefined&&!waste.length)return;
  if(incomplete||number(m.scrap_count)<0||number(m.scrap_count)===null){
   issue(m.id,'جزئیات ضایعات قطعه با مقدار ثبت‌شده تطبیق ندارد.','scrap');
   add('scrap',m,null,'عدد قطعه',oid,stage,'اطلاعات ضایعات ناقص است.');
  }else if(waste.length){
   for(const [i,w]of waste.entries())add('scrap',m,w.count,'عدد '+w.part,oid,String(w.reason||'').trim()||'علت ثبت نشده است.','ضایعات قطعه · '+stage,m.work_date,m.id+':waste:'+i);
  }else if(number(m.scrap_count)>0)add('scrap',m,m.scrap_count,'عدد قطعه',oid,'علت جزئی ثبت نشده است.','ضایعات ماژول · '+stage);
 };
 const declarationMap=new Map(validDeclarations.filter(w=>!isStatisticsRecord(w)).map(w=>[w.id,w]));
 for(const m of unique(d.modules).filter(m=>matches(m.product_name)||findOrder(m.work_order))){
  const defect=forcepsDefect(d.operationDetails.find(x=>x.record_id===m.id)?.details_json,m.id,d.movements);
  if(defect.present&&!defect.valid)issue(m.id,'رسید محصول معیوب با گردش انبار تطابق ندارد.','scrap');
  if(defect.valid)add('scrap',m,defect.receipt.count,'عدد محصول','', 'کسر مستند محصول معیوب از انبار مونتاژ','ضایعات محصول فورسپس',m.work_date,m.id+':forceps-defect');
  const o=isStatisticsRecord(m)?null:findOrder(m.work_order),oid=o&&o.product_name===m.product_name?o.id:'';
  if(o&&!oid)brokenOrderIds.add(o.id);
  if(isStatisticsRecord(m)){const applied=consumptionFor(m.id)?.status==='applied';const row=add('module',m,m.healthy_count,'عدد فعالیت '+(m.module_name||'ماژول'),'',defect.valid?'آمار کنترل کیفیت؛ کسر محصول معیوب با رسید جداگانه ثبت شد.':applied?'آمار مستقل ماژول همراه مصرف مستند ورودی؛ خروجی فیزیکی ایجاد نمی‌کند.':'ثبت مستقل آمار ماژول؛ موجودی یا خروجی فیزیکی ایجاد نمی‌کند.',defect.valid?'آمار کنترل کیفیت؛ کسر محصول معیوب مستند':defect.present?'آمار کنترل کیفیت؛ رسید معیوب نیازمند بررسی':applied?'آمار مستقل ماژول؛ مصرف واقعی ورودی ثبت شد':'آمار مستقل ماژول؛ بدون اثر انبار');if(inPeriod(m.work_date))independent.push({...row,id:m.id});moduleDetails(m,oid);continue;}
  const route=d.routes.find(r=>r.record_id===m.id),entity=route&&d.entities.find(e=>e.version_id===route.version_id&&e.entity_key===route.entity_key);
  const output=d.movements.find(v=>v.reference_no===m.id&&v.movement_type==='production_output'&&v.item_id==='ASMOUT-'+m.id&&number(v.quantity)!==null);
  const physical=entity&&['module','ready'].includes(entity.kind)&&output;
  const row=add('module',m,physical?output.quantity:m.healthy_count,'عدد '+(physical?'':'فعالیت ')+(m.module_name||'ماژول'),oid,physical?'':'بدون مسیر و سند خروج معتبر، شمار فعالیت است و WIP اثبات‌شده نیست.',physical?'خروجی موجودی مستند؛ محصول نهایی نیست':'آمار فعالیت؛ موجودی نیست');
  if(!oid&&inPeriod(m.work_date))independent.push({...row,id:m.id,reason:m.work_order?'دستور ثبت‌شده قابل اثبات نیست.':'پیش‌تولید مستقل؛ دستور تخصیص نیافته است.'});
  if(m.work_order&&!oid)issue(m.id,'ارتباط آمار ماژول با دستور معتبر نیست.','module');
  moduleDetails(m,oid);
 }
 const consumptionMoves=new Set();
 for(const receipt of unique(d.optionalReceipts).filter(r=>['applied','reversed'].includes(r.status))){
  const source=(receipt.source_type==='module'?d.modules:d.declarations).find(r=>r.id===receipt.record_id&&isStatisticsRecord(r));if(!source||!matches(source.product_name))continue;
  for(const line of unique(d.optionalLines).filter(l=>l.receipt_id===receipt.id)){
   const mov=d.movements.find(m=>m.id===line.movement_id),sign=receipt.status==='applied'?-1:1;
   if(!mov||mov.reference_no!==source.id||mov.item_id!==line.item_id||mov.warehouse_id!==line.warehouse_id||mov.unit!==line.unit||number(mov.quantity)!==sign*number(line.quantity)||mov.movement_type!=='production_consume'){issue(receipt.id,'گردش دقیق مصرف اختیاری با رسید و واحد تطابق ندارد.','inputConsumption');continue;}
   if(consumptionMoves.has(mov.id))continue;consumptionMoves.add(mov.id);
   add('inputConsumption',{...mov,product_name:source.product_name},-mov.quantity,line.unit+' '+line.item_name,'','رسید '+receipt.id+'؛ '+(receipt.status==='reversed'?'برگشت دقیق مصرف قبلی':'مصرف واقعی ورودی؛ بدون ایجاد خروجی یا QC'),receipt.status==='reversed'?'برگشت مصرف مستند':'مصرف واقعی مستند',mov.movement_date,mov.id);
  }
 }
 const releases=unique(d.releases),releaseMap=new Map(releases.map(q=>[q.id,q])),releaseOrders=new Map();
 for(const q of releases){
  if(q.status==='cancelled')continue;
  if(q.source_type==='production'&&!d.ncrs.some(n=>n.id===q.source_record_id)){
   const w=declarationMap.get(q.source_record_id);if(w&&w.product_name===q.item_name)releaseOrders.set(q.id,declarationOrder.get(w.id)||'');
   else if(matches(q.item_name))issue(q.id,'منبع اعلام تولید مفقود، ابطال‌شده یا مغایر است.','release');
  }
 }
 addNcrEvidence({ncrs:d.ncrs,checks:d.checks,releases,movements:d.movements,releaseMap,releaseOrders,add,issue});
 const movementFor=q=>unique(d.movements).filter(m=>m.reference_no===q.release_no&&m.warehouse_id===q.target_warehouse_id&&m.unit===q.unit&&m.movement_type==='in'&&number(m.quantity)>=0);
 for(const r of unique(d.receipts,'source_release_id')){
  const q=releaseMap.get(r.source_release_id);if(!q||q.status==='cancelled'){issue(r.source_release_id,'رسید شمارش‌شده منبع معتبر ندارد؛ واحد و انتساب محصول/دستور نامشخص است.','receipt');add('receipt',r,r.received_qty,'','','منبع و واحد قابل اثبات نیست.','رسید با منبع مفقود',r.received_at,r.source_release_id);continue;}if(!matches(q.item_name))continue;
  const moves=movementFor(q),date=moves.length===1?moves[0].movement_date:r.received_at;
  add('receipt',{...r,product_name:q.item_name,release_no:q.release_no},r.received_qty,q.unit==='عدد'?'عدد محصول':q.unit,releaseOrders.get(q.id)||'',r.discrepancy_reason||'',Number(r.declared_qty)!==Number(r.received_qty)?'مغایرت شمارش با علت ثبت‌شده':'شمارش ثبت‌شده',date);
  if(Number(r.declared_qty)!==Number(r.received_qty)&&!r.discrepancy_reason)issue(q.id,'مغایرت شمارش بدون علت ثبت‌شده است.','receipt');
 }
 for(const t of unique(d.transfers)){
  const master=d.products.find(p=>p.code===t.ready_product_code),name=master?.name||t.ready_product_name;if(product&&!matches(name))continue;
  const target=d.warehouses.find(w=>w.id===t.target_warehouse_id),moves=unique(d.movements).filter(m=>m.reference_no===t.transfer_no&&m.warehouse_id===t.target_warehouse_id&&m.movement_type==='in'&&m.unit===t.unit);
  const destinations=moves.map(m=>d.items.find(i=>i.id===m.item_id&&i.warehouse_id===t.target_warehouse_id&&i.catalog_item_id===t.catalog_item_id&&i.unit===t.unit));
  const valid=target?.code==='WH-PACK'&&t.status==='received'&&t.unit==='عدد'&&t.source_item_unit==='عدد'&&moves.length===1&&destinations.every(Boolean)&&number(moves[0].quantity)===number(t.quantity)&&d.transfers.filter(r=>r.transfer_no===t.transfer_no).length===1;
  const m=moves.length===1?moves[0]:null,qty=valid?number(m.quantity):null,date=m?.movement_date||t.received_at;
  if(!valid)issue(t.id,'حوالهٔ محصول آماده، واحد یا سند ورود شمارش‌شده یکتا و منطبق نیست.','receipt');
  add('receipt',{...t,product_name:name,release_no:t.transfer_no},qty,'عدد محصول','','دریافت شمارشی محصول آماده؛ بدون دستور یا مونتاژ ساختگی.','دریافت دانش از حوالهٔ محصول آماده',date,m?.id||t.id);
  if(inPeriod(date)||!reportDate(date))ready.push({id:t.id,productName:name||'نامشخص',document:t.transfer_no,stages:{assembly:na(),declaration:na(),receipt:measured(qty),packing:unknown('این سند دریافت است؛ بسته‌بندی فقط از بچ واقعی گزارش می‌شود.')}});
 }
 const batchOrders=new Map();
 for(const b of unique(d.batches).filter(b=>matches(b.product_name)&&b.status!=='cancelled')){
  let oid='';const isReady=String(b.source_release_id).startsWith('ready-stock:'),q=releaseMap.get(b.source_release_id);
  if(isReady){const proof=d.readyEvidence.find(r=>r.packaging_batch_id===b.id);if(!proof||!['HPB-L','PA-BF-18','PA-BF-23'].includes(proof.product_code)||b.source_workflow_record_id)issue(b.id,'هویت واقعی محصول آماده/مدرک بسته‌بندی قابل اثبات نیست.','packing');
   if(inPeriod(b.packaging_date))ready.push({id:b.id,productName:b.product_name,document:b.batch_no,stages:{assembly:na(),declaration:na(),packing:measured(number(b.packed_qty))}});
  }else if(q&&q.status!=='cancelled'&&q.source_type==='production'&&q.item_name===b.product_name&&q.source_record_id===b.source_workflow_record_id)oid=releaseOrders.get(q.id)||'';
  else issue(b.id,'منبع بسته‌بندی مفقود یا مغایر است.','packing');
  batchOrders.set(b.id,oid);add('packing',b,b.packed_qty,'عدد محصول',oid,'','بسته‌بندی ثبت‌شده؛ تحویل فیزیکی جداست');
  for(const [field,label]of [['scrap_qty','ضایعات بسته‌بندی'],['returned_to_assembly_qty','مرجوعی به مونتاژ'],['discrepancy_qty','مغایرت بسته‌بندی']])if(number(b[field])>0)add(field==='scrap_qty'?'scrap':'difference',b,b[field],'عدد محصول',oid,'علت/رفع نهایی از این سند به‌تنهایی قابل اثبات نیست.',label,b.packaging_date,b.id+':'+field);
  for(const [field,unit]of [['box_scrap_qty','عدد جعبه'],['carton_scrap_qty','عدد کارتن']])if(number(b[field])>0)add('scrap',b,b[field],unit,oid,'علت در سند بسته‌بندی ثبت نشده است.','ضایعات ملزومات',b.packaging_date,b.id+':'+field);
 }
 const batchMap=new Map(d.batches.map(b=>[b.id,b])),fgIds=new Set();
 for(const q of releases){
  if(!matches(q.item_name)||q.status==='cancelled')continue;
  const wh=d.warehouses.find(w=>w.id===q.target_warehouse_id),batch=batchMap.get(q.source_record_id);
  const finalWarehouse=wh&&(wh.warehouse_type==='finished'||['FP','WH-FIN','WH-FG','WH-FINAL','FIN'].includes(wh.code));
  const final=finalWarehouse&&['packaging','production','module_stapler_packaging'].includes(q.source_type);
  if(!final)continue;
  const oid=q.source_type==='packaging'&&batch?.status!=='cancelled'&&batch?.product_name===q.item_name?batchOrders.get(q.source_record_id)||'':q.source_type==='production'?releaseOrders.get(q.id)||'':'';
  if(q.source_type==='packaging'&&!batch)issue(q.id,'بچ بسته‌بندی رسید نهایی پیدا نشد.','fg');
  if(releases.filter(r=>r.release_no===q.release_no).length!==1){issue(q.id,'شمارهٔ سند ورود نهایی یکتا نیست.','fg');continue;}
  if(q.status!=='received')continue;
  for(const m of movementFor(q)){if(fgIds.has(m.id))continue;fgIds.add(m.id);add('fg',{...m,item_name:q.item_name,release_no:q.release_no},m.quantity,q.unit==='عدد'?'عدد محصول':q.unit,oid,q.source_type==='module_stapler_packaging'?'منبع قدیمی استپلر؛ دستور تخصیص نیافته است.':'','رسید فیزیکی انبار محصول نهایی');}
 }
 for(const s of unique(d.dispatches).filter(s=>s.status!=='cancelled'&&matches(s.item_name))){
  const moves=unique(d.movements.filter(m=>m.reference_no===s.dispatch_no&&m.movement_type==='out'));
  const move=moves.length===1?moves[0]:null;
  const mismatch=!s.dispatch_no||d.dispatches.filter(t=>t.dispatch_no===s.dispatch_no).length!==1
   ?'شمارهٔ حوالهٔ استریل خالی یا تکراری است.'
   :sterileMismatch(s,move,d.items.find(i=>i.id===s.inventory_item_id));
  if(mismatch)issue(s.id,mismatch,'sterile');
  const lot=s.lot_number?'سری ساخت حواله '+s.lot_number:'سری ساخت ثبت نشده در حواله';
  const reason=['مقدار حواله '+String(s.quantity),lot,move?.id&&'سند حرکت '+move.id,mismatch,'موجودی تجمیعی است و سهم هر دستور مستند نیست.'].filter(Boolean).join(' · ');
  const row=add('sterile',s,mismatch?null:move.quantity,s.unit==='عدد'?'عدد محصول':s.unit,'',reason,mismatch?'حواله بدون اثبات خروج انباری':'خروج انباری مستند',s.dispatch_date);
  row.dispatchTime=s.dispatch_time||'';
  if(!mismatch && s.movement_id===move.id && s.actualExitAt){
   row.actualExitAt=s.actualExitAt;
   row.gatePermitNo=s.gatePermitNo;
   row.gateActorName=s.gateActorName;
  }
 }
 for(const p of unique(d.programs)){
  const links=unique(d.injectionLinks.filter(l=>l.program_row_id===p.id),'order_id'),valid=links.filter(l=>orderMap.has(l.order_id));if(!valid.length&&!matches(p.product_name)&&product)continue;
  if(p.status==='superseded'){
   const oid=links.length===1&&valid.length===1?valid[0].order_id:'';
   if(!p.superseded_by)issue(p.id,'پیوند نسخهٔ بعدی برنامه موجود نیست؛ وضعیت برنامه نیازمند بررسی است.','injectionPlan');
   add('injectionPlanHistory',p,p.target_count,'عدد قطعه؛ هدف تاریخی برنامه',oid,p.superseded_by?'این نسخه جایگزین شده؛ هدف آن در برنامهٔ فعال شمارش نمی‌شود و آمار و درخواست‌های تاریخی حفظ شده‌اند.':'پیوند نسخهٔ بعدی نامشخص است؛ این ردیف نیازمند بررسی است.',p.superseded_by?'نسخهٔ جایگزین‌شدهٔ برنامه':'نسخهٔ نامشخص برنامه',p.start_date||p.created_at);
   continue;
  }
  if(links.length!==1&&inPeriod(p.start_date||p.created_at))shared.push({id:p.id,productName:p.part_name||p.product_name,quantity:number(p.target_count),unit:'عدد قطعه؛ هدف برنامه',reason:links.length?'برنامهٔ مشترک؛ مقدار هر دستور تفکیک نشده است.':'ارتباط دستور ثبت نشده است.'});
  const oid=links.length===1&&valid.length===1?valid[0].order_id:'';
  add('injectionPlan',p,p.target_count,'عدد قطعه؛ هدف برنامه',oid,'هدف برنامه، آمار واقعی تزریق نیست.','برنامهٔ تزریق',p.start_date||p.created_at);
 }
 const injectionOrders=new Map();
 const programOrder=programIds=>{const links=d.injectionLinks.filter(l=>programIds.includes(l.program_row_id)),ids=[...new Set(links.map(l=>l.order_id))];return programIds.length&&ids.length===1&&orderMap.has(ids[0])&&!links.some(l=>l.bom_revision_id&&l.bom_revision_id!==orderMap.get(ids[0]).bom_revision_id)?ids[0]:'';};
 const requestOrder=id=>{
  const programIds=[...new Set(d.materialLinks.filter(l=>l.request_id===id).map(l=>l.program_row_id))];
  return programOrder(programIds);
 };
 for(const w of unique(d.injections).filter(w=>w.result!=='cancelled')){
  const explicit=d.injectionWorkflowPrograms.filter(a=>a.workflow_record_id===w.id),oid=explicit.length===1?programOrder([explicit[0].program_row_id]):explicit.length?'':requestOrder(w.injection_material_request_id);if(product&&!oid&&!matches(w.product_name))continue;
  if(explicit.length&&!oid)issue(w.id,'ارتباط صریح آمار با نسخهٔ برنامه یا دستور قابل اثبات نیست.','injectionActual');
  injectionOrders.set(w.id,oid);add('injectionActual',w,number(w.accepted_count)!==null?Number(w.accepted_count)+(number(w.repaired_count)??0):null,'عدد '+w.product_name,oid,oid?'':'ارتباط یکتای برنامه/درخواست مواد با دستور اثبات نشده است.','آمار واقعی تزریق');
  const sourceEvents=d.injectionAllocations.filter(a=>a.workflow_record_id===w.id);
  const shares=new Map();
  for(const event of sourceEvents){const old=shares.get(event.request_id)||{quantity:0,requestNo:event.request_no||event.request_id,lot:event.material_lot};old.quantity+=Number(event.quantity_delta_kg);shares.set(event.request_id,old);}
  const detail=[...shares.values()].filter(a=>a.quantity>1e-9).map(a=>`${a.requestNo}، Lot ${a.lot||'نامشخص'}: ${Math.round(a.quantity*1e9)/1e9} کیلوگرم`).join('؛ ');
  const total=[...shares.values()].reduce((sum,a)=>sum+a.quantity,0);
  if(sourceEvents.length&&Math.abs(total-Number(w.material_kg))>1e-8)issue(w.id,'جمع سهم تحویل‌های ماده با مصرف ثبت‌شده یکسان نیست.','rawConsumption');
  add('rawConsumption',w,w.material_kg,'کیلوگرم',oid,sourceEvents.length?`سهم تحویل‌ها: ${detail}`:'مصرف همان آمار جاری؛ جزئیات تخصیص تاریخی ثبت نشده است.','مصرف واقعی ماده',w.work_date,w.id+':material');
  if(number(w.scrap_count)>0)add('scrap',w,w.scrap_count,'عدد '+w.product_name,oid,'علت تزریق در این آمار تفکیک نشده است.','ضایعات تزریق',w.work_date,w.id+':scrap');
 }
 for(const r of unique(d.materialRequests)){
  const oid=requestOrder(r.id);if(product&&!oid)continue;
  add('rawDelivery',{...r,product_name:orderMap.get(oid)?.product_name},r.delivered_kg,'کیلوگرم',oid,'تحویل ماده به تزریق؛ تعداد قطعه نیست.','تحویل واقعی ماده',r.delivered_at||r.request_date);
  // consumed_kg is cumulative mutable request context, never dated activity.

 }
 for(const q of releases.filter(q=>q.source_type==='injection'&&q.status!=='cancelled')){
  const w=d.injections.find(w=>w.id===q.source_record_id&&w.result!=='cancelled'),oid=injectionOrders.get(q.source_record_id)||'';
  if(!w){issue(q.id,'منبع تزریق قابل اثبات نیست.','injectionReceipt');continue;}if(product&&!oid&&!matches(w.product_name))continue;
  for(const p of d.processingEvents.filter(p=>p.release_id===q.id)){
   const stage={wash:'شست‌وشو',print:'چاپ',laser:'لیزر'}[p.stage]||p.stage;
   add('processing',{...p,item_name:q.item_name},p.good,q.unit,oid,p.reason||'',stage,p.work_date);
   if(number(p.scrap)>0)add('scrap',{...p,item_name:q.item_name},p.scrap,q.unit,oid,p.reason||'علت ثبت نشده است.','ضایعات '+stage,p.work_date,p.id+':scrap');
  }
  if(q.status==='received'){
   const moves=movementFor(q).filter(m=>d.items.some(i=>i.id===m.item_id&&i.warehouse_id===q.target_warehouse_id&&i.unit===q.unit)),receipt=d.processing.find(p=>p.release_id===q.id),valid=moves.length===1;
   if(!valid)issue(q.id,'رسید فیزیکی قطعه به کلین‌روم با حرکت موجودی یکتا اثبات نشده است.','injectionReceipt');
   add('injectionReceipt',{id:q.id,item_name:q.item_name,release_no:q.release_no},valid?moves[0].quantity:null,q.unit,oid,valid?'ورود فیزیکی با سند '+moves[0].id+'؛ بدون نیاز به ردیف رسید عملیات برای منابع تاریخی.':'شمارش دریافت از وضعیت بچ به‌تنهایی قابل اثبات نیست.','دریافت قطعه کلین‌روم',valid?moves[0].movement_date:q.received_at||receipt?.created_at);
  }
 }
 const bridges=[...new Map(d.readyAllocations.map(r=>[r.workflow_id+'|'+r.module_id+'|'+r.item_id,r])).values()];
 for(const r of bridges){const w=declarationMap.get(r.workflow_id),m=d.modules.find(m=>m.id===r.module_id),oid=declarationOrder.get(r.workflow_id)||'';if(!w){issue(r.workflow_id,'تخصیص منبع تولید به اعلام معتبر متصل نیست.','moduleAllocation');continue;}const valid=m&&r.item_id==='ASMOUT-'+r.module_id;if(!valid)issue(r.module_id,'منبع صریح تخصیص ماژول مفقود یا مغایر است.','moduleAllocation');add('moduleAllocation',{id:r.workflow_id+'|'+r.module_id+'|'+r.item_id,product_name:w.product_name},valid?r.quantity:null,'عدد خروجی کامل '+(m?.module_name||'نامشخص'),oid,'تخصیص ثبت‌شده به اعلام تولید؛ آمار مستقل اولیه دوباره به دستور نسبت داده نشده است.','مصرف منبع صریح',w.work_date);}
 for(const c of unique(d.consumptions)){const b=batchMap.get(c.packaging_batch_id);if(!b||b.status==='cancelled'){issue(c.id,'مصرف بسته‌بندی بچ معتبر ندارد.','packingMaterial');continue;}if(!matches(b.product_name)&&!batchOrders.get(b.id))continue;add('packingMaterial',{...c,product_name:c.item_name},c.quantity,c.unit,batchOrders.get(b.id)||'','مصرف واقعی بسته‌بندی؛ کالا '+(c.inventory_item_id||'نامشخص')+'؛ ردیف BOM '+(c.bom_line_id||'نامشخص'),'مصرف ملزومات؛ محصول نهایی نیست',b.packaging_date);}
 for(const r of unique(d.supplyRequests)){
  const o=orderMap.get(r.production_order_id);if(r.status==='cancelled'||(!o&&!matches(r.product_name)))continue;if(!o)issue(r.id,'درخواست قطعه فاقد ارتباط معتبر با دستور است.','supply');
  for(const l of d.supplyLines.filter(l=>l.request_id===r.id)){
   const moves=unique(d.movements).filter(m=>m.reference_no===r.request_no&&m.item_id==='CRASM-'+l.id&&m.movement_type==='in'&&m.unit===l.unit);
   for(const m of moves)add('supply',{...m,request_no:r.request_no,product_name:o?.product_name||r.product_name},m.quantity,m.unit,o?.id||'','سند ورود واقعی همین ردیف به مونتاژ؛ مقدار هر تحویل، مستقل از جمع تجمعی درخواست.','تحویل قطعه به مونتاژ',m.movement_date,m.id);
   if(number(l.delivered_qty)>0&&!moves.length)issue(l.id,'مقدار تجمعی تحویل ثبت شده، اما سند/تاریخ هر تحویل به این ردیف قابل اثبات نیست.','supply');
  }
 }
 for(const w of unique(d.waste)){const source=declarationMap.get(w.workflow_record_id);if(source)add('scrap',{...w,product_name:source.product_name},w.quantity,'عدد '+w.item_name,declarationOrder.get(source.id)||'',w.reason||'علت ثبت نشده است.','ضایعات ردیف منبع',source.work_date,w.id);}
 const rows=orders.map(o=>{
  const declared=validDeclarations.filter(w=>declarationOrder.get(w.id)===o.id),broken=brokenOrderIds.has(o.id)||brokenProducts.has(o.product_name)||declared.some(w=>number(w.accepted_count)===null||number(w.repaired_count)===null);
  const lifetime=broken?unknown('اعلام تولید بدون ارتباط/تعداد معتبر در همین محصول وجود دارد.'):measured(declared.reduce((n,w)=>n+Number(w.accepted_count)+Number(w.repaired_count),0));
  const stages={};for(const stage of ['declaration','receipt','packing','fg']){const events=evidence.filter(e=>e.orderId===o.id&&e.stage===stage&&e.unit==='عدد محصول');stages[stage]=events.length?measured(sum(events,'quantity')):stage==='declaration'?measured(0):unknown('در بازهٔ انتخاب‌شده سند مرتبط و شمارش/ورود قابل اثبات موجود نیست.');}
  if(broken)stages.declaration=unknown('اعلام/منبع مرتبط با این دستور دارای محصول یا ارتباط متناقض است.');
  stages.injection=unknown('تعداد واقعی تزریق به تفکیک این دستور قابل اثبات نیست.');stages.sterile=unknown('خروج استریل به موجودی تجمیعی متصل است؛ سهم دستور مستند نیست.');
  const materials=[];
  const history=cutovers.filter(c=>c.order_id===o.id).map(c=>({revisionId:c.revision_id,units:Number(c.processed)}));
  const segments=[...history,{revisionId:o.bom_revision_id,units:Math.max(0,Number(o.target_count)-history.reduce((n,item)=>n+item.units,0))}];
  for(const segment of segments){
   const revision=d.revisions.find(r=>r.id===segment.revisionId&&(r.id!==o.bom_revision_id||Number(r.revision_no)===Number(o.bom_revision_no)));
   if(revision){const catalog=d.catalog.map(c=>({...c,baseUnit:c.base_unit}));const approved=approvedBomSource({bomRevisionId:segment.revisionId},d.bom.filter(l=>l.bom_revision_id===segment.revisionId).map(l=>({...l,itemName:l.item_name,itemCode:l.item_code,catalogItemId:l.catalog_item_id})),catalog,{entities:d.entities,edges:d.edges});
    for(const l of approved.lines){if(l.moduleReference){materials.push({sourceId:l.id,itemName:l.itemName,unit:'عدد ماژول',required:null,reason:'مرجع ماژول کامل؛ قطعات دوباره جمع نمی‌شوند.'});continue;}const matches=l.catalogItemId?catalog.filter(c=>c.id===l.catalogItemId):catalog.filter(c=>l.itemCode&&String(c.code).toUpperCase()===String(l.itemCode).toUpperCase()),c=matches.length===1?matches[0]:null;
     const isEl009=String(c?.code||'').toUpperCase()==='EL009',policy=isEl009?d.el009Policies.find(p=>p.order_id===o.id)?.policy:null;
     const a=safeBomAmount({...l,catalogItemId:c?.id||'',productName:o.product_name,el009Policy:policy,el009LinePolicy:d.el009LinePolicies.find(p=>p.line_id===l.id)?.policy},catalog),policyMissing=isEl009&&!['legacy-v1','owner-500-v1'].includes(policy);
     materials.push({sourceId:l.id,itemName:l.itemName,catalogId:c?.id||'',unit:c?.baseUnit||l.unit,required:c&&!l.sourceIssue&&a.valid&&!policyMissing?a.amount*l.stageMultiplier*segment.units:null,reason:l.sourceIssue||(!c?'اتصال یکتای کاتالوگ قابل اثبات نیست.':policyMissing?'نسخهٔ مبنای لیبل برای این دستور ثبت نشده؛ مقدار تاریخی نامشخص است.':!a.valid?a.reason:isEl009?(policy==='legacy-v1'?'نیاز نظری با مبنای ابلاغ پیش از تصمیم ۵۰۰تایی؛ نیاز آتی جدا محاسبه می‌شود.':'نیاز نظری با مبنای مصوب ۵۰۰ لیبل در هر رول.'):'نیاز ناخالص کل دستور از نسخهٔ ابلاغ‌شده؛ موجودی/رزرو جدا نمایش داده می‌شود.')});}
    for(const a of approved.issues)issue(a.lineId,a.reason,'bom');
   }else issue(o.id,'نسخهٔ BOM ابلاغ‌شده پیدا نشد یا شمارهٔ آن مغایر است.','bom');
  }
  const target=number(o.target_count);return {id:o.id,orderCode:o.order_code,productName:o.product_name,planId:d.plans.find(p=>p.id===o.plan_id)?.id||'',planCode:d.plans.find(p=>p.id===o.plan_id)?.plan_code||'نامشخص',scheduleDate:reportDate(o.work_date),target:measured(target),lifetimeProduced:lifetime,remaining:lifetime.value===null||target===null?unknown(lifetime.reason||'هدف دستور معتبر نیست.'):measured(Math.max(0,target-lifetime.value)),surplus:lifetime.value===null||target===null?null:Math.max(0,lifetime.value-target),bomRevision:o.bom_revision_id,status:o.status,stages,materials};
 }).filter(o=>inPeriod(o.scheduleDate)||evidence.some(e=>e.orderId===o.id)||unplaced.some(e=>e.orderId===o.id));
 const stock=unique(d.items).map(i=>{
  const holds=d.allocations.filter(a=>a.item_id===i.id).map(a=>d.reservations.find(r=>r.id===a.reservation_id&&r.status==='active')).filter(Boolean),reserved=holds.reduce((n,r)=>n+Math.max(0,Number(r.quantity)-Number(r.fulfilled_qty)),0);
  const legacy=d.reservations.filter(r=>r.status==='active'&&!d.allocations.some(a=>a.reservation_id===r.id)&&r.warehouse_id===i.warehouse_id&&(r.catalog_item_id?r.catalog_item_id===i.catalog_item_id:r.item_name===i.item_name));
  const invalid=d.allocations.filter(a=>a.item_id===i.id).some(a=>{const r=d.reservations.find(r=>r.id===a.reservation_id);return !r||(r.status==='active'&&(a.unit!==i.unit||number(r.quantity)===null||number(r.fulfilled_qty)===null));});
  const balance=number(i.current_qty),warehouse=d.warehouses.find(w=>w.id===i.warehouse_id);return {warehouseName:warehouse?.name||warehouse?.code||i.warehouse_id,warehouseCode:warehouse?.code||'',warehouseActive:warehouse?.is_active!==0,id:i.id,itemName:i.item_name,catalogId:i.catalog_item_id,warehouseId:i.warehouse_id,unit:i.unit,physical:balance,reserved:legacy.length||invalid?null:reserved,free:legacy.length||invalid||balance===null?null:Math.max(0,balance-reserved),reason:invalid?'واحد یا مقدار تخصیص رزرو با موجودی تطبیق ندارد.':legacy.length?'رزرو قدیمی بدون تخصیص دقیق به این ردیف موجودی؛ آزاد نامشخص است.':balance===null?'موجودی فیزیکی منبع معتبر نیست.':''};
 });
 const totals={};for(const stage of ['declaration','receipt','packing','fg','sterile']){const rows=evidence.filter(e=>e.stage===stage),uncertain=unplaced.some(e=>e.stage===stage)||rows.some(e=>e.unit!=='عدد محصول');totals[stage]=uncertain?unknown('تاریخ، واحد یا انتساب محصولِ بخشی از اسناد قابل اثبات نیست؛ صفر جایگزین نشده است.'):measured(sum(rows,'quantity'));}
 return {scope:{from,to,product,dateBasis:'فعالیت مستند هر مرحله با تاریخ خودش؛ زمینهٔ کل عمر دستور و موجودی کنونی جداست.'},observedAt:new Date().toISOString(),products:unique(d.products).map(p=>p.name).sort((a,b)=>a.localeCompare(b,'fa')),orders:rows,evidence,unplaced,totals,stock,independent,shared,ready,issues,legacyReservations:d.reservations.filter(r=>!d.allocations.some(a=>a.reservation_id===r.id)).map(r=>({id:r.id,warehouseId:r.warehouse_id,catalogId:r.catalog_item_id,itemName:r.item_name,quantity:number(r.quantity),fulfilled:number(r.fulfilled_qty),status:r.status})),countBasis:'مقادیر مراحل مختلف را با هم جمع نکنید. خروج استریل فقط حواله‌های دارای گردش خروج منطبق را می‌سنجد. زمان عبور در مجوز نگهبانیِ پیوندشده کنار همان حواله می‌آید و خروج تازه‌ای ایجاد نمی‌کند. نبود حواله به معنی صفر بودن خروج واقعی کارخانه نیست.'};
}
export function flowReportSheets(r){return [
 {name:'دستورها و وضعیت کل عمر',rows:[['دستور','محصول','برنامه','هدف','تولید کل عمر','مانده کل عمر','علت نامشخص','تاریخ برنامه'],...r.orders.map(o=>[o.orderCode,o.productName,o.planCode,o.target.value,o.lifetimeProduced.value??'نامشخص',o.remaining.value??'نامشخص',o.remaining.reason,o.scheduleDate])]},
 {name:'فعالیت بازه و شواهد',rows:[['مرحله','شناسه سند','مرجع سند','دستور','محصول','تاریخ مرحله','مقدار','واحد','وضعیت','علت','ساعت حوالهٔ استریل','عبور واقعی','مجوز خروج','مسئول عبور'],...r.evidence.map(e=>[e.stage,e.sourceId,e.document,e.orderId||'تخصیص نیافته',e.productName,e.date,e.quantity??'نامشخص',e.unit,e.status,e.reason,e.dispatchTime||'',e.actualExitAt||'',e.gatePermitNo||'',e.gateActorName||''])]},
 {name:'موجودی کنونی',rows:[['شناسه کالا','کاتالوگ','محصول یا قطعه','انبار','واحد','موجودی فیزیکی','رزرو','آزاد','علت'],...r.stock.map(s=>[s.id,s.catalogId,s.itemName,s.warehouseId,s.unit,s.physical??'نامشخص',s.reserved??'نامشخص',s.free??'نامشخص',s.reason])]},
 {name:'مغایرت منبع',rows:[['شناسه منبع','مرحله','علت'],...r.issues.map(i=>[i.sourceId,i.stage,i.reason])]},
 {name:'مواد و نیاز ناخالص',rows:[['دستور','شناسه منبع BOM','قطعه','واحد','نیاز ناخالص کل هدف','مبنای مقدار'],...r.orders.flatMap(o=>o.materials.map(m=>[o.orderCode,m.sourceId,m.itemName,m.unit,m.required??'نامشخص',m.reason]))]},
 {name:'انتساب مراحل به دستور',rows:[['دستور','محصول','مرحله','مقدار بازه','واحد','وضعیت','علت نامشخص'],...r.orders.flatMap(o=>Object.entries(o.stages).map(([stage,m])=>[o.orderCode,o.productName,stage,m.value??'نامشخص',m.unit,m.state,m.reason]))]},
 {name:'رزروهای قدیمی',rows:[['شناسه رزرو','کالا','کاتالوگ','انبار','مقدار رزرو','مقدار انجام شده','وضعیت','علت'],...r.legacyReservations.map(x=>[x.id,x.itemName,x.catalogId,x.warehouseId,x.quantity??'نامشخص',x.fulfilled??'نامشخص',x.status,'فاقد تخصیص دقیق به ردیف موجودی/واحد؛ آزاد از این مقدار استنتاج نمی‌شود.'])]},
 {name:'برنامه مشترک',rows:[['شناسه برنامه','قطعه','مقدار هدف','واحد','علت'],...r.shared.map(x=>[x.id,x.productName,x.quantity??'نامشخص',x.unit,x.reason])]},
 {name:'مسیر محصول آماده',rows:[['شناسه بچ','محصول','سند','مونتاژ','اعلام تولید','دریافت شمارشی','مقدار بسته‌بندی','واحد','علت'],...r.ready.map(x=>[x.id,x.productName,x.document,'کاربرد ندارد','کاربرد ندارد',x.stages.receipt?.value??'نامشخص',x.stages.packing.value??'نامشخص',x.stages.packing.unit,x.stages.packing.reason])]},
 {name:'منابع بدون تاریخ',rows:[['شناسه منبع','مرحله','محصول','مقدار','واحد','علت'],...r.unplaced.map(x=>[x.sourceId,x.stage,x.productName,x.quantity??'نامشخص',x.unit,'تاریخ نامشخص؛ در فعالیت بازه انتساب قطعی ندارد. '+x.reason])]},
 {name:'دامنه گزارش',rows:[['عنوان','مقدار'],['شروع',r.scope.from||'همه'],['پایان',r.scope.to||'همه'],['محصول',r.scope.product||'همه'],['مبنای تاریخ',r.scope.dateBasis],['زمان موجودی کنونی',formatReportInstant(r.observedAt)],['مبنای تعداد',r.countBasis],['نامشخص','ارتباط یا اندازه‌گیری قابل اثبات نیست؛ صفر جایگزین نشده است.']]}
];}
