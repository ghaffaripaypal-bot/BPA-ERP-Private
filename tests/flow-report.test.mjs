import test from 'node:test';import assert from 'node:assert/strict';
import {buildFlowReport,flowReportSheets,flowFilter} from '../app/lib/flow-report.mjs';
import {canReadFlowReport} from '../app/lib/flow-report-policy.mjs';
import {permissionAllows,resolveAccess} from '../app/lib/access-policy.mjs';
import {flowFixture} from './fixtures/flow-report-data.mjs';
const scope={from:'1405/08/01',to:'1405/08/02',product:''};
test('superseded injection target remains historical and is not counted as an active target',()=>{
 const d=flowFixture();
 d.programs=[{id:'old',product_name:'تروکار تست',part_name:'قطعه',target_count:80,status:'superseded',superseded_by:'new',start_date:'1405/08/01'}, {id:'new',product_name:'تروکار تست',part_name:'قطعه',target_count:50,status:'in_progress',start_date:'1405/08/01'}];
 d.injectionLinks=[{program_row_id:'old',order_id:'O',bom_revision_id:'B'},{program_row_id:'new',order_id:'O',bom_revision_id:'B'}];
 const r=buildFlowReport(d,scope),active=r.evidence.filter(e=>e.stage==='injectionPlan'),history=r.evidence.filter(e=>e.stage==='injectionPlanHistory');
 assert.deepEqual(active.map(e=>[e.sourceId,e.quantity]),[['new',50]]);
 assert.deepEqual(history.map(e=>[e.sourceId,e.quantity]),[['old',80]]);
 assert.match(history[0].status,/جایگزین/);
 assert.match(history[0].reason,/آمار و درخواست/);
 delete d.programs[0].superseded_by;assert.equal(buildFlowReport(d,scope).issues.some(i=>i.sourceId==='old'&&i.stage==='injectionPlan'),true);
});
test('explicit workflow program attribution wins over the older material request without rewriting it',()=>{
 const d=flowFixture();d.orders.push({...d.orders[0],id:'O2',order_code:'WO2'});
 d.programs=[{id:'old',product_name:'تروکار تست',target_count:80,status:'superseded',superseded_by:'new',start_date:'1405/08/01'},{id:'new',product_name:'تروکار تست',target_count:50,status:'in_progress',start_date:'1405/08/01'}];
 d.injectionLinks=[{program_row_id:'old',order_id:'O',bom_revision_id:'B'},{program_row_id:'new',order_id:'O2',bom_revision_id:'B'}];d.materialLinks=[{request_id:'r',program_row_id:'old'}];
 d.injections=[{id:'w-old',injection_material_request_id:'r',product_name:'تروکار تست',work_date:'1405/08/01',accepted_count:4,repaired_count:0,material_kg:1,result:'ok'},{id:'w-new',injection_material_request_id:'r',product_name:'تروکار تست',work_date:'1405/08/01',accepted_count:5,repaired_count:0,material_kg:1,result:'ok'}];
 d.injectionWorkflowPrograms=[{workflow_record_id:'w-new',program_row_id:'new'}];
 let r=buildFlowReport(d,scope);assert.equal(r.evidence.find(x=>x.sourceId==='w-old'&&x.stage==='injectionActual').orderId,'O');assert.equal(r.evidence.find(x=>x.sourceId==='w-new'&&x.stage==='injectionActual').orderId,'O2');
 d.injectionWorkflowPrograms[0].program_row_id='missing';r=buildFlowReport(d,scope);assert.equal(r.evidence.find(x=>x.sourceId==='w-new'&&x.stage==='injectionActual').orderId,'');assert.equal(r.issues.some(x=>x.sourceId==='w-new'&&x.stage==='injectionActual'),true);
});
test('forceps QC product defects require a matching movement and are distinct from component scrap',()=>{
 const d=flowFixture(),r={count:2,itemId:'FS',warehouseId:'ASM',catalogId:'FC',productCode:'PA-BF-18',lot:'L1',movementId:'FM'};
 d.modules.push({id:'FQC',record_mode:'statistics_only',module_name:'کنترل کیفیت',product_name:'فورسپس سایز 18',work_order:'',work_date:'1405/08/01',healthy_count:8,scrap_count:0});
 d.operationDetails=[{record_id:'FQC',details_json:JSON.stringify({forcepsDefect:r})}];
 d.movements.push({id:'FM',reference_no:'FQC',movement_type:'production_consume',item_id:'FS',warehouse_id:'ASM',unit:'عدد',quantity:-2,lot_number:'L1',movement_date:'1405/08/01'});
 let report=buildFlowReport(d,scope);assert.equal(report.evidence.filter(e=>e.sourceId==='FQC:forceps-defect').length,1);assert.equal(report.evidence.find(e=>e.sourceId==='FQC:forceps-defect').quantity,2);assert.match(report.evidence.find(e=>e.sourceId==='FQC').status,/کسر محصول معیوب/);
 d.movements.at(-1).quantity=-1;report=buildFlowReport(d,scope);assert.equal(report.evidence.some(e=>e.sourceId==='FQC:forceps-defect'),false);assert.equal(report.issues.some(i=>i.sourceId==='FQC'&&i.stage==='scrap'),true);assert.doesNotMatch(report.evidence.find(e=>e.sourceId==='FQC').status,/بدون اثر انبار/);
});
test('flow distinguishes lifetime30/remaining70 from period10 and real receipts9 packing8 FG8 without join multiplication',()=>{
 const d=flowFixture();d.consumptions=[{id:'C1',packaging_batch_id:'BATCH',quantity:2,unit:'رول'},{id:'C2',packaging_batch_id:'BATCH',quantity:3,unit:'عدد'}];
 const r=buildFlowReport(d,scope),o=r.orders[0];assert.equal(o.lifetimeProduced.value,30);assert.equal(o.remaining.value,70);assert.equal(o.stages.declaration.value,10);assert.equal(o.stages.receipt.value,9);assert.equal(o.stages.packing.value,8);assert.equal(o.stages.fg.value,8);assert.equal(o.stages.sterile.value,null);assert.equal(r.totals.sterile.value,5);assert.equal(r.independent.some(x=>x.id==='U'),true);assert.equal(r.stock.find(x=>x.id==='RAW').reserved,3);assert.equal(r.stock.find(x=>x.id==='RAW').free,17);
 assert.equal(r.evidence.filter(x=>x.sourceId==='MF').length,1);assert.equal(r.evidence.some(x=>x.sourceId==='cancel'),false);assert.equal(flowReportSheets(r)[0].rows.length,2);
});
test('missing receipt unknown, true counted zero preserved, global empty stage measured0 and pending release never physicalFG',()=>{
 const d=flowFixture();d.receipts=[];d.batches=[];d.dispatches=[];d.movements=[];d.releases[1].status='pending_qc';let r=buildFlowReport(d,scope);assert.equal(r.orders[0].stages.receipt.value,null);assert.equal(r.orders[0].stages.fg.value,null);assert.equal(r.totals.receipt.value,0);assert.equal(r.totals.sterile.value,0);
 d.receipts=[{source_release_id:'R',received_qty:0,declared_qty:10,discrepancy_reason:'شمارش صفر',received_at:'2026-10-23 08:00:00'}];r=buildFlowReport(d,scope);assert.equal(r.orders[0].stages.receipt.value,0);assert.equal(r.orders[0].stages.receipt.state,'measured');
});
test('shared injection and orphan lineage survive once, bad order links cannot manufacture remaining; mixed units not summed',()=>{
 const d=flowFixture();d.orders.push({...d.orders[0],id:'O2',order_code:'WO2'});d.programs=[{id:'PR',part_name:'قطعه',target_count:50,start_date:'1405/08/01'}];d.injectionLinks=[{program_row_id:'PR',order_id:'O',catalog_item_id:'RC'},{program_row_id:'PR',order_id:'O2',catalog_item_id:'RC'}];d.declarations.push({id:'BAD',work_order_code:'missing',product_name:'تروکار تست',work_date:'1405/08/01',accepted_count:5,result:'pending_qc'});d.releases.push({id:'ORPHAN',release_no:'QX',source_type:'production',source_record_id:'missing',item_name:'تروکار تست',quantity:1,unit:'عدد',created_at:'2026-10-23 08:00:00'});
 const r=buildFlowReport(d,scope);assert.equal(r.shared.filter(x=>x.id==='PR').length,1);assert.equal(r.orders[0].stages.injection.state,'unknown');assert.equal(r.issues.some(x=>x.sourceId==='BAD'),true);assert.equal(r.issues.some(x=>x.sourceId==='ORPHAN'),true);assert.equal(r.orders.every(o=>o.remaining.value===null),true);assert.equal(r.evidence.some(e=>e.stage==='module'&&e.unit==='عدد فعالیت کانولا'),true);
});
test('ready product is packing-only and product filter still includes unrelated legacy stock only with proved identity',()=>{
 const d=flowFixture();d.products.push({id:'HP',code:'HPB-L',name:'هندل'});d.batches.push({id:'READY',batch_no:'PB2',source_release_id:'ready-stock:IH',source_workflow_record_id:'',product_name:'هندل',packed_qty:10,packaging_date:'1405/08/01'});d.readyEvidence=[{packaging_batch_id:'READY',product_code:'HPB-L',rule_version:'bom'}];
 const r=buildFlowReport(d,{...scope,product:'هندل'});assert.equal(r.orders.length,0);assert.equal(r.ready.length,1);assert.equal(r.ready[0].stages.assembly.state,'not_applicable');assert.equal(r.ready[0].stages.packing.value,10);assert.equal(r.totals.declaration.value,0);
});
test('filter normalizes both numeral sets, rejects reversed/invalid dates, policy denies broad roles and Abdoli',()=>{
 assert.equal(flowFilter(new URLSearchParams({from:'۱۴۰۵/۰۸/۰۱',to:'١٤٠٥/٠٨/٠٢'})).from,'1405/08/01');assert.throws(()=>flowFilter(new URLSearchParams({from:'1405/08/02',to:'1405/08/01'})));assert.throws(()=>flowFilter(new URLSearchParams({from:'invalid'})));for(const id of ['usr-abdoli','usr-danesh','admin',''])assert.equal(canReadFlowReport({id,roleTitle:'مدیر',permissions:[{viewId:'reports',canView:1}]}),false);
});
test('flow report grants are explicit, independent of broad reports export, and intersect with parent visibility',()=>{
 const parent={viewId:'reports',canView:1,canExport:0};
 const explicit={viewId:'reports:flow',canView:1,canExport:1};
 const user=(id,permissions)=>({id,roleTitle:'مدیر',permissions});
 assert.equal(canReadFlowReport(user('first',[parent])),false);
 assert.equal(canReadFlowReport(user('usr-milad-zamani',[parent])),false);
 for(const id of ['first','second']){
  const permissions=resolveAccess('مدیر',[parent],[explicit]);
  assert.equal(canReadFlowReport(user(id,permissions)),true);
  assert.equal(permissionAllows(user(id,permissions),'reports:flow','export'),true);
  assert.equal(permissionAllows(user(id,permissions),'reports:flow','print'),false);
 }
 assert.equal(canReadFlowReport(user('first',resolveAccess('مدیر',[{...parent,canView:0}],[explicit]))),false);
});
test('actual injection and processing retain explicit single-order link, kg independent, shared requests counted once',()=>{
 const d=flowFixture();d.programs=[{id:'PR',product_name:'تروکار تست',part_name:'قطعه',target_count:100,start_date:'1405/08/01'}];d.injectionLinks=[{program_row_id:'PR',order_id:'O'}];d.materialLinks=[{request_id:'IR',program_row_id:'PR'}];d.materialRequests=[{id:'IR',request_no:'IM1',request_date:'1405/08/01',delivered_kg:2,consumed_kg:1}];d.injections=[{id:'IW',injection_material_request_id:'IR',product_name:'قطعه',work_date:'1405/08/01',accepted_count:40,repaired_count:0,scrap_count:3,material_kg:1,result:'pending_qc'}];d.releases.push({id:'IQ',release_no:'QI',source_type:'injection',source_record_id:'IW',item_name:'قطعه',unit:'عدد',quantity:40,status:'received',target_warehouse_id:'CLEAN'});d.items.push({id:'IPART',warehouse_id:'CLEAN',unit:'عدد',current_qty:38});d.movements.push({id:'IMOV',reference_no:'QI',warehouse_id:'CLEAN',item_id:'IPART',unit:'عدد',quantity:38,movement_type:'in',movement_date:'1405/08/01'});d.processing=[{release_id:'IQ',received_quantity:38,scrap_quantity:2,created_at:'2026-10-23 08:00:00'}];
 const r=buildFlowReport(d,scope);assert.equal(r.evidence.filter(e=>e.stage==='injectionActual').length,1);assert.equal(r.evidence.find(e=>e.sourceId==='IW'&&e.stage==='injectionActual').orderId,'O');assert.equal(r.evidence.find(e=>e.sourceId==='IQ'&&e.stage==='injectionReceipt').quantity,38);assert.equal(r.evidence.find(e=>e.stage==='rawDelivery').unit,'کیلوگرم');assert.equal(r.totals.declaration.value,10);
});
test('injection consumption report shows net lots and does not double-count revision events',()=>{
 const d=flowFixture();d.injections=[{id:'IW',injection_material_request_id:'IR',product_name:'قطعه',work_date:'1405/08/01',accepted_count:10,repaired_count:0,scrap_count:0,material_kg:4,result:'pending_qc'}];
 d.injectionAllocations=[{id:'a',workflow_record_id:'IW',request_id:'R1',request_no:'REQ1',material_lot:'LOT1',quantity_delta_kg:3},{id:'b',workflow_record_id:'IW',request_id:'R2',request_no:'REQ2',material_lot:'LOT2',quantity_delta_kg:2},{id:'c',workflow_record_id:'IW',request_id:'R2',request_no:'REQ2',material_lot:'LOT2',quantity_delta_kg:-1}];
 const r=buildFlowReport(d,{from:'',to:'',product:''}),e=r.evidence.find(e=>e.stage==='rawConsumption');
 assert.equal(e.quantity,4);assert.match(e.reason,/REQ1.*LOT1.*3/);assert.match(e.reason,/REQ2.*LOT2.*1/);
});
test('gross frozen demand rejects catalog ambiguity/unknown units and uses approved canonical unit',()=>{
 const d=flowFixture();d.catalog=[{id:'RC',code:'E',name:'قطعه',base_unit:'رول'}];d.bom=[{id:'L',bom_revision_id:'B',item_name:'قطعه',item_code:'E',catalog_item_id:'RC',quantity:1,unit:'عدد'}];let r=buildFlowReport(d,scope);assert.equal(r.orders[0].materials[0].required,null);
 d.bom[0].unit='رول';r=buildFlowReport(d,scope);assert.equal(r.orders[0].materials[0].required,100);assert.equal(r.orders[0].materials[0].unit,'رول');d.bom[0].catalog_item_id='';d.catalog.push({...d.catalog[0],id:'RC2'});r=buildFlowReport(d,scope);assert.equal(r.orders[0].materials[0].required,null);
});

test('malformed or missing source counts remain unknown, not measured0; absent stock balance has no free quantity',()=>{
 const d=flowFixture();d.declarations[1].accepted_count='not-a-number';d.receipts[0].received_qty=null;d.batches[0].packed_qty='';d.items[0].current_qty=null;const r=buildFlowReport(d,scope);assert.equal(r.totals.declaration.value,null);assert.equal(r.totals.receipt.value,null);assert.equal(r.totals.packing.value,null);assert.equal(r.orders[0].stages.receipt.state,'unknown');assert.equal(r.stock.find(s=>s.id==='IF').free,null);
});
test('QC-only fire and historical activity are not WIP; physical module needs exact route and real output proof',()=>{
 const d=flowFixture();d.modules.push({id:'FIRE',module_name:'ماژول فایر',product_name:'تروکار تست',work_order:'WO',work_date:'1405/08/01',healthy_count:100,scrap_count:0});let r=buildFlowReport(d,scope);assert.match(r.evidence.find(e=>e.sourceId==='FIRE').status,/موجودی نیست/);assert.match(r.evidence.find(e=>e.sourceId==='M').status,/موجودی نیست/);
 d.routes=[{record_id:'M',version_id:'V',entity_key:'module:canula'}];d.entities=[{version_id:'V',entity_key:'module:canula',kind:'module'}];d.movements.push({id:'OUTM',reference_no:'M',movement_type:'production_output',item_id:'ASMOUT-M',quantity:15,movement_date:'1405/08/01'});r=buildFlowReport(d,scope);assert.match(r.evidence.find(e=>e.sourceId==='M').status,/خروجی موجودی مستند/);assert.equal(r.totals.declaration.value,10);
});
test('legacy blank-catalog reservation and allocation unit mismatch never claim zero reserved/full free',()=>{
 const d=flowFixture();d.reservations.push({id:'LEG',warehouse_id:'CLEAN',catalog_item_id:'',item_name:'قطعه',quantity:5,fulfilled_qty:0,status:'active'});let r=buildFlowReport(d,scope);assert.equal(r.stock.find(s=>s.id==='RAW').free,null);assert.equal(r.stock.find(s=>s.id==='RAW').reserved,null);
 d.reservations.pop();d.allocations[0].unit='رول';r=buildFlowReport(d,scope);assert.equal(r.stock.find(s=>s.id==='RAW').free,null);assert.equal(r.stock.find(s=>s.id==='RAW').reserved,null);
});
test('undated/orphan records remain visible and make affected period totals unknown instead of measured0',()=>{
 const d=flowFixture();d.receipts=[{source_release_id:'ORPHAN-R',received_qty:4,received_at:'2026-10-23 08:00:00'}];d.dispatches=[{id:'UNDATE',item_name:'تروکار تست',unit:'عدد',quantity:3,dispatch_date:''}];let r=buildFlowReport(d,scope);assert.equal(r.evidence.some(e=>e.sourceId==='ORPHAN-R'),true);assert.equal(r.unplaced.some(e=>e.sourceId==='UNDATE'),true);assert.equal(r.totals.receipt.value,null);assert.equal(r.totals.sterile.value,null);r=buildFlowReport(d);assert.equal(r.evidence.some(e=>e.sourceId==='UNDATE'),true);
});
test('legacy stapler physicalFG counted once and remains unassigned; export includes gross BOM/legacy holds/shared/readyNA',()=>{
 const d=flowFixture();d.releases.push({id:'LEGFG',release_no:'LEG-FG',source_type:'module_stapler_packaging',source_record_id:'LEG-M',target_warehouse_id:'FG',item_name:'تروکار تست',unit:'عدد',quantity:6,status:'received'});d.movements.push({id:'LEG-MOV',reference_no:'LEG-FG',warehouse_id:'FG',movement_type:'in',item_id:'LEG-I',unit:'عدد',quantity:6,movement_date:'1405/08/01'});d.bom=[{id:'L',bom_revision_id:'B',item_name:'قطعه',item_code:'R',catalog_item_id:'RC',quantity:2,unit:'عدد'}];d.catalog=[{id:'RC',code:'R',base_unit:'عدد'}];d.reservations.push({id:'LEG',warehouse_id:'CLEAN',item_name:'قطعه',quantity:1,fulfilled_qty:0});let r=buildFlowReport(d,scope);assert.equal(r.totals.fg.value,14);assert.equal(r.evidence.find(e=>e.sourceId==='LEG-MOV').orderId,'');const sheets=flowReportSheets(r);assert.equal(sheets.find(s=>s.name==='مواد و نیاز ناخالص').rows[1][4],200);assert.equal(sheets.find(s=>s.name==='رزروهای قدیمی').rows[1][0],'LEG');assert.equal(sheets.some(s=>s.name==='برنامه مشترک'),true);assert.equal(sheets.some(s=>s.name==='مسیر محصول آماده'),true);
});

test('processing precedes receipt, grandfathered receipt uses physical IN, explicit bridges and packing materials retain own units',()=>{
 const d=flowFixture();d.injections=[{id:'IW',product_name:'قطعه',injection_material_request_id:'',work_date:'1405/08/01',accepted_count:40,repaired_count:0,material_kg:1,result:'pending_qc'}];d.releases.push({id:'IQ',release_no:'IQ-NO',source_type:'injection',source_record_id:'IW',item_name:'قطعه',unit:'عدد',quantity:40,status:'pending_qc',target_warehouse_id:'CLEAN'});d.processingEvents=[{id:'PE',release_id:'IQ',stage:'wash',good:38,scrap:2,reason:'علت واقعی شستشو',work_date:'1405/08/01'}];d.readyAllocations=[{workflow_id:'D',module_id:'M',item_id:'ASMOUT-M',quantity:10}];d.consumptions=[{id:'PC1',packaging_batch_id:'BATCH',item_name:'رول',unit:'رول',quantity:0.2},{id:'PC2',packaging_batch_id:'BATCH',item_name:'جعبه',unit:'عدد',quantity:2}];let r=buildFlowReport(d,scope);assert.equal(r.evidence.find(e=>e.sourceId==='PE').quantity,38);assert.equal(r.evidence.filter(e=>e.stage==='moduleAllocation').length,1);assert.equal(r.evidence.filter(e=>e.stage==='packingMaterial').length,2);
 d.releases.at(-1).status='received';d.movements.push({id:'IMOV',reference_no:'IQ-NO',warehouse_id:'CLEAN',movement_type:'in',item_id:'IPART',unit:'عدد',quantity:38,movement_date:'1405/08/02'});d.items.push({id:'IPART',item_name:'قطعه',warehouse_id:'CLEAN',unit:'عدد',current_qty:38});r=buildFlowReport(d,scope);assert.equal(r.evidence.find(e=>e.stage==='injectionReceipt').quantity,38);
});
test('sterile document without matching OUT item/warehouse/unit is unverified, not measured physical dispatch',()=>{
 const d=flowFixture();d.movements=d.movements.filter(m=>m.id!=='MOUT');let r=buildFlowReport(d,scope);assert.equal(r.totals.sterile.value,null);assert.equal(r.evidence.find(e=>e.stage==='sterile').quantity,null);d.movements.push({id:'BAD-OUT',reference_no:'SD1',movement_type:'out',warehouse_id:'OTHER',item_id:'IF',unit:'عدد',quantity:5,movement_date:'1405/08/02'});r=buildFlowReport(d,scope);assert.equal(r.totals.sterile.value,null);
});
test('legacy sterile dispatch without a lot has no inferred lot and an ambiguous OUT is not counted',()=>{
 const d=flowFixture(),out=d.movements.find(m=>m.id==='MOUT');
 d.dispatches[0].status='dispatched_closed';
 d.items.find(i=>i.id==='IF').lot_number='NEW-LOT';
 const legacy=buildFlowReport(d,scope);
 assert.equal(legacy.totals.sterile.value,5);
 const evidence=legacy.evidence.find(e=>e.stage==='sterile');
 assert.match(evidence.reason,/سری ساخت ثبت نشده/);
 assert.doesNotMatch(evidence.reason,/NEW-LOT/);
 d.movements.push({...out,id:'UNRELATED',reference_no:'GATE-DOC'});
 assert.equal(buildFlowReport(d,scope).totals.sterile.value,5);
 const noDispatch=buildFlowReport({...d,dispatches:[]},scope);
 assert.equal(noDispatch.totals.sterile.value,0);
 assert.match(noDispatch.countBasis,/خروج استریل.*مجوز نگهبانی.*صفر/);
 assert.equal(flowReportSheets(noDispatch).find(s=>s.name==='دامنه گزارش').rows.find(row=>row[0]==='مبنای تعداد')[1],noDispatch.countBasis);
 d.movements.push({...out,id:'ANOTHER',item_id:'OTHER'});
 assert.equal(buildFlowReport(d,scope).totals.sterile.value,null);
});
