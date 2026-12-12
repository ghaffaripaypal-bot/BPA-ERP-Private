import {ensureBomRuntimeColumns} from './helpers/bom-runtime-columns.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {DatabaseSync} from 'node:sqlite';import ts from 'typescript';import {createRequire} from 'node:module';
import {readFlowSnapshot} from '../app/lib/flow-report-data.mjs';import {buildFlowReport,flowReportSheets} from '../app/lib/flow-report.mjs';
const d=new DatabaseSync(':memory:');for(const f of fs.readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort())d.exec(fs.readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
ensureBomRuntimeColumns(d);
const consumptionMetadataSql="SELECT 1 FROM sqlite_master WHERE type='table' AND name='production_consumption_receipts'";
let businessReads=0,metadataReads=0;
const adapter={prepare(sql){
 if(sql===consumptionMetadataSql||sql==="SELECT 1 FROM sqlite_master WHERE type='table' AND name='exit_permit_history'"||sql==="SELECT 1 FROM sqlite_master WHERE type='table' AND name='record_operation_details'"||sql==="SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_material_allocations'"||sql==="SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_plan_successions'"||sql==="SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_workflow_program_links'"||sql==="SELECT 1 FROM sqlite_master WHERE type='table' AND name='el009_order_policy'"||sql==="SELECT 1 FROM sqlite_master WHERE type='table' AND name='el009_line_policy'")metadataReads++;else{assert.match(sql,/^WITH /);businessReads++;}
 assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE)\b/i);
 return{first:async()=>d.prepare(sql).get(),bind(...args){return{first:async()=>d.prepare(sql).get(...args)}}};
}};
test('atomic source read retains over200 scoped orders and orphan source IDs without DDL, finance or mutation',async()=>{
 for(let i=0;i<205;i++)d.prepare("INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,status,notes,created_by_user_id,created_by_name) VALUES(?,?,'','','محصول','','1','1405/08/01',10,'','released','','','')").run('O'+i,'WO'+i);
 d.exec("INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,packaging_date,created_by_user_id,created_by_name) VALUES('B','PB','missing','missing','','محصول','',1,'','',4,'1405/08/01','','')");
 const before=JSON.stringify(d.prepare('SELECT * FROM production_orders').all());businessReads=0;metadataReads=0;const snapshot=await readFlowSnapshot(adapter,{from:'1405/08/01',to:'1405/08/02',product:'محصول'});assert.equal(businessReads,1);assert.equal(metadataReads,8);assert.equal(snapshot.orders.length,205);assert.equal(snapshot.batches[0].source_release_id,'missing');assert.equal(JSON.stringify(d.prepare('SELECT * FROM production_orders').all()),before);assert.equal(JSON.stringify(snapshot).includes('created_by_name'),false);const r=buildFlowReport(snapshot,{from:'1405/08/01',to:'1405/08/02',product:'محصول'});assert.equal(r.orders.length,205);assert.equal(r.issues.some(i=>i.sourceId==='B'),true);
 const other=await readFlowSnapshot(adapter,{from:'1405/08/01',to:'1405/08/02',product:'بیگانه'});assert.equal(other.orders.length,0);assert.equal(other.batches.length,0);
});
test('reader applies operational and Tehran timestamp boundaries without losing prior lifetime context',async()=>{
 d.exec("INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,notes,created_by_user_id,created_by_name) VALUES('OLD','WO-OLD','','','قدیمی','',1,'1405/07/01',10,'','','','')");
 const source="INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,shift,module_name,machine_code,mold_code,material_name,material_lot,qc_stage,planned_count,total_count,accepted_count,repaired_count,scrap_count,rejected_count,cycle_seconds,material_kg,start_time,end_time,result,notes,created_by_user_id,created_by_name) VALUES(?,'production','','','WO-OLD','قدیمی',?,'','','','','','','',10,2,2,0,0,0,0,0,'','','pending_qc','','','')";d.prepare(source).run('W-old','1405/07/05');d.prepare(source).run('W-new','1405/08/01');
 const data=await readFlowSnapshot(adapter,{from:'۱۴۰۵/۰۸/۰۱',to:'1405/08/02',product:'قدیمی'});assert.equal(data.orders.length,1);assert.equal(data.declarations.length,2);assert.equal(buildFlowReport(data,{from:'1405/08/01',to:'1405/08/02'}).orders[0].lifetimeProduced.value,4);
});
test('route denies anonymous, Abdoli and broad roles before business reads, manager malformed filters400 and no-store success',async()=>{
 let user=null;const require=createRequire(new URL('../app/api/flow-report/route.ts',import.meta.url)),mod={exports:{}};
 new Function('require','module','exports',ts.transpileModule(fs.readFileSync(new URL('../app/api/flow-report/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(name=>name==='../../../db'?{getD1:()=>adapter}:name==='../../../db/auth'?{requireSessionUser:async()=>{if(!user)throw Error('AUTH_REQUIRED');return user;}}:require(name),mod,mod.exports);
 businessReads=0;metadataReads=0;let response=await mod.exports.GET(new Request('https://local/api/flow-report'));assert.equal(response.status,401);for(const id of ['usr-abdoli','usr-danesh','admin']){user={id,roleTitle:'مدیر',permissions:[{viewId:'reports',canView:1}]};assert.equal((await mod.exports.GET(new Request('https://local/api/flow-report'))).status,403);}assert.equal(businessReads,0);assert.equal(metadataReads,0);
 user={id:'usr-milad-zamani',permissions:[{viewId:'reports',canView:1},{viewId:'reports:flow',canView:1}]};assert.equal((await mod.exports.GET(new Request('https://local/api/flow-report?from=wrong'))).status,400);assert.equal(businessReads,0);assert.equal(metadataReads,0);response=await mod.exports.GET(new Request('https://local/api/flow-report'));assert.equal(response.status,200);assert.equal(businessReads,1);assert.equal(metadataReads,8);assert.match(response.headers.get('cache-control'),/private.*no-store/);
});
const insert=(table,row)=>{for(const c of d.prepare('PRAGMA table_info('+table+')').all())if(c.notnull&&c.dflt_value===null&&!(c.name in row))row[c.name]=/INT|REAL/.test(c.type)?0:'';const keys=Object.keys(row);d.prepare('INSERT INTO '+table+'('+keys.join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').run(...Object.values(row));};
test('one Tehran day includes each dated order regardless of padding or numeral script',async()=>{
 const product='آزمون تاریخ تطبیق';
 const orders=[
  ['short','۱۴۰۵/۹/۳'],['padded','۱۴۰۵/۰۹/۰۳'],['mixed','١٤٠٥-٩-٠٣'],
  ['prior','1405/9/2'],['next','1405/9/4'],['bad','1405/9/3x']
 ];
 for(const [id,date] of orders){
  insert('production_orders',{id:'range-'+id,order_code:'range-'+id,product_name:product,work_date:date,target_count:1});
 }
 const scope={from:'۱۴۰۵/۹/۳',to:'۱۴۰۵/۰۹/۰۳',product};
 const report=buildFlowReport(await readFlowSnapshot(adapter,scope),scope);
 assert.deepEqual(report.orders.map(order=>order.id).sort(),['range-mixed','range-padded','range-short']);
 assert.ok(report.orders.every(order=>order.scheduleDate==='1405/09/03'));
});
test('shared material request attributes historical and successor workflows to their own programs in SQLite',async()=>{
 insert('production_orders',{id:'ANCH-O1',order_code:'ANCH-WO1',product_name:'Anchor Product',target_count:80,work_date:'1405/07/01'});
 insert('production_orders',{id:'ANCH-O2',order_code:'ANCH-WO2',product_name:'Anchor Product',target_count:50,work_date:'1405/07/01'});
 insert('inventory_catalog',{id:'ANCH-C',code:'ANCH-C',name:'Anchor Part',base_unit:'???'});
 insert('injection_weekly_plans',{id:'ANCH-P1',product_name:'Anchor Product',target_count:80,status:'superseded',start_date:'1405/07/01'});
 insert('injection_weekly_plans',{id:'ANCH-P2',product_name:'Anchor Product',target_count:50,status:'in_progress',start_date:'1405/07/01'});
 insert('injection_plan_successions',{old_program_id:'ANCH-P1',new_program_id:'ANCH-P2',created_by_user_id:'u',created_by_name:'u'});
 for(const [p,o] of [['ANCH-P1','ANCH-O1'],['ANCH-P2','ANCH-O2']])insert('injection_supply_links',{program_row_id:p,order_id:o,catalog_item_id:'ANCH-C',source_shortage:80});
 insert('injection_material_requests',{id:'ANCH-R',request_no:'ANCH-MR',request_date:'1405/07/01',delivered_at:'2026-10-01 08:00:00',delivered_kg:5});insert('injection_material_program_links',{request_id:'ANCH-R',program_row_id:'ANCH-P1'});
 for(const [id,n] of [['ANCH-W1',4],['ANCH-W2',5]])insert('workflow_records',{id,form_type:'injection',injection_material_request_id:'ANCH-R',product_name:'Anchor Product',work_date:'1405/08/01',accepted_count:n,result:'ok'});
 insert('injection_workflow_program_links',{workflow_record_id:'ANCH-W2',program_row_id:'ANCH-P2',created_by_user_id:'u',created_by_name:'u'});
 const q={from:'1405/08/01',to:'1405/08/02',product:'Anchor Product'},s=await readFlowSnapshot(adapter,q),r=buildFlowReport(s,q);
 assert.equal(r.evidence.find(x=>x.sourceId==='ANCH-W1'&&x.stage==='injectionActual').orderId,'ANCH-O1');assert.equal(r.evidence.find(x=>x.sourceId==='ANCH-W2'&&x.stage==='injectionActual').orderId,'ANCH-O2');
});
test('late FG receipt retains old declaration, old packing batch and old scheduled order by explicit ancestor closure',async()=>{
 insert('warehouses',{id:'FG',code:'WH-FIN',name:'محصول نهایی',warehouse_type:'finished',is_active:1});
 insert('production_orders',{id:'OL',order_code:'LATE',product_name:'دیررس',target_count:10,work_date:'1405/07/01'});insert('workflow_records',{id:'WL',form_type:'production',work_order_code:'LATE',product_name:'دیررس',work_date:'1405/07/01',result:'pending_qc',accepted_count:4,repaired_count:0});
 insert('quality_releases',{id:'QL',release_no:'Q-L',source_type:'production',source_record_id:'WL',item_name:'دیررس',unit:'عدد',quantity:4,status:'received',created_at:'2026-10-01 08:00:00',received_at:'2026-10-01 08:00:00'});
 insert('packaging_batches',{id:'BL',batch_no:'B-L',source_release_id:'QL',source_workflow_record_id:'WL',product_name:'دیررس',packed_qty:4,packaging_date:'1405/07/05',status:'pending_final_qc'});
 insert('quality_releases',{id:'FL',release_no:'Q-FL',source_type:'packaging',source_record_id:'BL',target_warehouse_id:'FG',item_name:'دیررس',unit:'عدد',quantity:4,status:'received',created_at:'2026-10-01 08:00:00',received_at:'2026-10-24 08:00:00'});insert('inventory_movements',{id:'ML',reference_no:'Q-FL',movement_type:'in',warehouse_id:'FG',item_id:'IL',item_name:'دیررس',unit:'عدد',quantity:4,movement_date:'1405/08/02'});
 const scope={from:'1405/08/02',to:'1405/08/02',product:'دیررس'},snapshot=await readFlowSnapshot(adapter,scope);assert.equal(snapshot.orders.length,1);assert.equal(snapshot.batches.length,1);const r=buildFlowReport(snapshot,scope);assert.equal(r.orders[0].stages.fg.value,4);assert.equal(r.orders[0].stages.declaration.value,0);assert.equal(r.orders[0].lifetimeProduced.value,4);
});
test('late injection material delivery and late CR actual delivery retain old order/program/request ancestors',async()=>{
 insert('production_orders',{id:'OI',order_code:'LATE-I',product_name:'تزریق دیررس',target_count:10,work_date:'1405/07/01'});insert('injection_weekly_plans',{id:'PI',product_name:'تزریق دیررس',start_date:'1405/07/01',created_at:'2026-10-01 08:00:00'});insert('inventory_catalog',{id:'IC',code:'INJ-C',name:'قطعه',base_unit:'عدد'});insert('injection_supply_links',{program_row_id:'PI',order_id:'OI',catalog_item_id:'IC',source_shortage:10});insert('injection_material_requests',{id:'RI',request_no:'MR-LATE',request_date:'1405/07/01',delivered_at:'2026-10-24 08:00:00',delivered_kg:2});insert('injection_material_program_links',{request_id:'RI',program_row_id:'PI'});
 let scope={from:'1405/08/02',to:'1405/08/02',product:'تزریق دیررس'},s=await readFlowSnapshot(adapter,scope);assert.equal(s.orders.length,1);assert.equal(s.programs.length,1);assert.equal(buildFlowReport(s,scope).evidence.find(e=>e.stage==='rawDelivery').quantity,2);
 insert('production_orders',{id:'OC',order_code:'LATE-C',product_name:'قطعه دیررس',target_count:10,work_date:'1405/07/01'});insert('cleanroom_material_requests',{id:'CR',request_no:'CR-LATE',production_order_id:'OC',product_name:'قطعه دیررس',status:'completed',created_at:'2026-10-01 08:00:00',completed_at:'2026-10-24 08:00:00'});insert('cleanroom_material_request_lines',{id:'CRL',request_id:'CR',unit:'عدد',item_name:'قطعه',delivered_qty:5});insert('inventory_movements',{id:'CR-M',reference_no:'CR-LATE',item_id:'CRASM-CRL',movement_type:'in',item_name:'قطعه',unit:'عدد',quantity:5,movement_date:'1405/08/02'});scope={...scope,product:'قطعه دیررس'};s=await readFlowSnapshot(adapter,scope);assert.equal(s.orders.length,1);assert.equal(buildFlowReport(s,scope).evidence.find(e=>e.stage==='supply').quantity,5);
});

test('partial CR line delivery uses each CRASM line movement day and quantity rather than cumulative quantity or request creation',async()=>{
 insert('production_orders',{id:'OP',order_code:'PARTIAL',product_name:'تحویل بخشی',target_count:10,work_date:'1405/07/01'});insert('cleanroom_material_requests',{id:'RP',request_no:'PART-CR',production_order_id:'OP',product_name:'تحویل بخشی',status:'partially_delivered',created_at:'2026-10-01 08:00:00',completed_at:''});insert('cleanroom_material_request_lines',{id:'LP',request_id:'RP',unit:'عدد',item_name:'قطعه',delivered_qty:7});for(const [id,qty,date]of [['PM1',3,'1405/07/05'],['PM2',4,'1405/08/02']])insert('inventory_movements',{id,reference_no:'PART-CR',item_id:'CRASM-LP',movement_type:'in',unit:'عدد',quantity:qty,movement_date:date});
 const scope={from:'1405/08/02',to:'1405/08/02',product:'تحویل بخشی'},s=await readFlowSnapshot(adapter,scope),r=buildFlowReport(s,scope);assert.equal(s.orders.length,1);assert.equal(r.evidence.filter(e=>e.stage==='supply').length,1);assert.equal(r.evidence.find(e=>e.stage==='supply').quantity,4);assert.equal(r.evidence.find(e=>e.stage==='supply').sourceId,'PM2');
});
test('orphan receipt and undated source survive one-statement projection; material consumption uses each current noncancelled injection date',async()=>{
 insert('packaging_receipts',{source_release_id:'R-ORPHAN',declared_qty:4,received_qty:4,received_at:'2026-10-24 08:00:00'});insert('sterile_dispatches',{id:'UN-D',dispatch_no:'UN-DOC',item_name:'نامعلوم تاریخ',unit:'عدد',quantity:4,dispatch_date:''});
 let scope={from:'1405/08/02',to:'1405/08/02',product:''},s=await readFlowSnapshot(adapter,scope);assert.equal(s.receipts.some(r=>r.source_release_id==='R-ORPHAN'),true);assert.equal(s.dispatches.some(r=>r.id==='UN-D'),true);
 insert('workflow_records',{id:'IN-OLD',form_type:'injection',injection_material_request_id:'RI',product_name:'قطعه تزریق',work_date:'1405/07/05',material_kg:7,result:'pending_qc'});insert('workflow_records',{id:'IN-NEW',form_type:'injection',injection_material_request_id:'RI',product_name:'قطعه تزریق',work_date:'1405/08/02',material_kg:3,result:'pending_qc'});d.prepare('UPDATE injection_material_requests SET consumed_kg=10 WHERE id=?').run('RI');scope={...scope,product:'تزریق دیررس'};s=await readFlowSnapshot(adapter,scope);let r=buildFlowReport(s,scope);assert.equal(r.evidence.filter(e=>e.stage==='rawConsumption').length,1);assert.equal(r.evidence.find(e=>e.stage==='rawConsumption').quantity,3);
 d.prepare('UPDATE workflow_records SET material_kg=2 WHERE id=?').run('IN-NEW');d.prepare('UPDATE injection_material_requests SET consumed_kg=9 WHERE id=?').run('RI');s=await readFlowSnapshot(adapter,scope);r=buildFlowReport(s,scope);assert.equal(r.evidence.find(e=>e.stage==='rawConsumption').quantity,2);
});

test('old legacy release with current physical FG movement stays visible once without invented order',async()=>{
 insert('quality_releases',{id:'LEGF',release_no:'LEG-F',source_type:'module_stapler_packaging',source_record_id:'LEGACY',target_warehouse_id:'FG',item_name:'استپلر قدیمی',unit:'عدد',quantity:6,status:'received',created_at:'2026-10-01 08:00:00',received_at:'2026-10-01 08:00:00'});insert('inventory_movements',{id:'LEGFM',reference_no:'LEG-F',warehouse_id:'FG',item_id:'OLD-FG',movement_type:'in',unit:'عدد',quantity:6,movement_date:'1405/08/02'});
 const scope={from:'1405/08/02',to:'1405/08/02',product:'استپلر قدیمی'},s=await readFlowSnapshot(adapter,scope);assert.equal(s.releases.length,1);const r=buildFlowReport(s,scope);assert.equal(r.totals.fg.value,6);assert.equal(r.orders.length,0);assert.equal(r.evidence.filter(e=>e.sourceId==='LEGFM').length,1);assert.equal(r.evidence.find(e=>e.sourceId==='LEGFM').orderId,'');
});
test('contradictory product on explicitly linked declaration survives filtered read and makes actual linked order remaining unknown',async()=>{
 insert('production_orders',{id:'OM',order_code:'MISMATCH',product_name:'محصول دستور',target_count:10,work_date:'1405/08/02'});insert('workflow_records',{id:'WM',form_type:'production',work_order_code:'MISMATCH',product_name:'محصول متناقض',work_date:'1405/08/02',accepted_count:3,repaired_count:0,result:'pending_qc'});
 for(const product of ['','محصول دستور']){const scope={from:'1405/08/02',to:'1405/08/02',product},s=await readFlowSnapshot(adapter,scope);assert.equal(s.declarations.some(w=>w.id==='WM'),true);const r=buildFlowReport(s,scope),o=r.orders.find(o=>o.id==='OM');assert.equal(o.remaining.value,null);assert.equal(o.stages.declaration.value,null);assert.equal(r.issues.some(i=>i.sourceId==='WM'),true);}
});
test('ready Handle bulk EHL001 counted transfer before any packing survives output-product filter and exports receipt with no fake production',async()=>{
 insert('products',{id:'H-PRD',code:'HPB-L',name:'هندل نهایی'});insert('inventory_catalog',{id:'H-BULK',code:'EHL001',name:'هندل بالک',base_unit:'عدد',is_active:1});insert('inventory_catalog',{id:'H-OUT',code:'HPB-L',name:'هندل نهایی',base_unit:'عدد',is_active:1});insert('warehouses',{id:'H-RAW',code:'H-RAW',warehouse_type:'raw',is_active:1});insert('warehouses',{id:'H-PACK',code:'WH-PACK',warehouse_type:'packaging',is_active:1});insert('inventory_items',{id:'H-SRC',warehouse_id:'H-RAW',catalog_item_id:'H-BULK',item_name:'هندل بالک',unit:'عدد',current_qty:0});insert('inventory_items',{id:'H-DST',warehouse_id:'H-PACK',catalog_item_id:'H-BULK',item_name:'هندل بالک',unit:'عدد',current_qty:7});
 insert('warehouse_transfers',{id:'H-TR',transfer_no:'H-TR-NO',source_warehouse_id:'H-RAW',target_warehouse_id:'H-PACK',item_id:'H-SRC',item_name:'هندل بالک',unit:'عدد',quantity:7,status:'received',received_at:'2026-10-24 08:00:00'});insert('inventory_movements',{id:'H-MOV',reference_no:'H-TR-NO',warehouse_id:'H-PACK',item_id:'H-DST',item_name:'هندل بالک',unit:'عدد',quantity:7,movement_type:'in',movement_date:'1405/08/02'});
 const scope={from:'1405/08/02',to:'1405/08/02',product:'هندل نهایی'},s=await readFlowSnapshot(adapter,scope);assert.equal(s.transfers.length,1);assert.equal(s.movements.some(m=>m.id==='H-MOV'),true);const r=buildFlowReport(s,scope);assert.equal(r.orders.length,0);assert.equal(r.evidence.find(e=>e.sourceId==='H-MOV').quantity,7);assert.equal(r.ready.length,1);assert.equal(r.ready[0].stages.receipt.value,7);assert.equal(r.ready[0].stages.assembly.state,'not_applicable');assert.equal(r.ready[0].stages.packing.value,null);assert.equal(r.evidence.find(e=>e.sourceId==='H-MOV').document,'H-TR-NO');assert.equal(flowReportSheets(r).find(s=>s.name==='مسیر محصول آماده').rows[1][5],7);
});
test('old unassigned CR request retained by actual current partial line movement without creating order',async()=>{
 insert('cleanroom_material_requests',{id:'UCR',request_no:'UCR-NO',production_order_id:'',product_name:'قطعه مستقل',status:'partially_delivered',created_at:'2026-10-01 08:00:00'});insert('cleanroom_material_request_lines',{id:'UCL',request_id:'UCR',unit:'عدد',delivered_qty:5});insert('inventory_movements',{id:'UCM',reference_no:'UCR-NO',item_id:'CRASM-UCL',movement_type:'in',unit:'عدد',quantity:5,movement_date:'1405/08/02'});const scope={from:'1405/08/02',to:'1405/08/02',product:'قطعه مستقل'},s=await readFlowSnapshot(adapter,scope);assert.equal(s.supplyRequests.length,1);const r=buildFlowReport(s,scope);assert.equal(r.orders.length,0);assert.equal(r.evidence.find(e=>e.sourceId==='UCM').quantity,5);assert.equal(r.evidence.find(e=>e.sourceId==='UCM').orderId,'');
});
test('current processing and grandfathered physical receipt retain old unassigned injection ancestor without processing receipt row',async()=>{
 insert('workflow_records',{id:'PW',form_type:'injection',product_name:'قطعه پردازش قدیمی',work_date:'1405/07/01',accepted_count:40,result:'pending_qc'});insert('quality_releases',{id:'PQ',release_no:'PQ-NO',source_type:'injection',source_record_id:'PW',target_warehouse_id:'P-CLEAN',item_name:'قطعه پردازش قدیمی',unit:'عدد',quantity:40,status:'pending_qc',created_at:'2026-10-01 08:00:00'});insert('component_processing_batches',{release_id:'PQ',catalog_code:'PART',item_name:'قطعه پردازش قدیمی',unit:'عدد',source_quantity:40,context_json:'{}',stages_json:'["wash"]',rule_version:'fixture'});insert('component_processing_events',{id:'P-EVENT',release_id:'PQ',stage:'wash',good:38,scrap:2,stage_capacity:40,reason:'علت واقعی شستشو',work_date:'1405/08/02'});
 const scope={from:'1405/08/02',to:'1405/08/02',product:'قطعه پردازش قدیمی'};let s=await readFlowSnapshot(adapter,scope);assert.equal(s.injections.length,1);assert.equal(s.processingEvents.length,1);assert.equal(buildFlowReport(s,scope).evidence.find(e=>e.sourceId==='P-EVENT').quantity,38);
 insert('inventory_items',{id:'P-ITEM',warehouse_id:'P-CLEAN',item_name:'قطعه پردازش قدیمی',unit:'عدد',current_qty:38});insert('inventory_movements',{id:'P-MOV',reference_no:'PQ-NO',warehouse_id:'P-CLEAN',item_id:'P-ITEM',item_name:'قطعه پردازش قدیمی',unit:'عدد',quantity:38,movement_type:'in',movement_date:'1405/08/02'});d.prepare("UPDATE quality_releases SET status='received' WHERE id='PQ'").run();s=await readFlowSnapshot(adapter,scope);assert.equal(s.processing.length,0);assert.equal(buildFlowReport(s,scope).evidence.find(e=>e.stage==='injectionReceipt').quantity,38);
});
test('old independent module remains source ancestor of current explicit allocation without rewriting its order',async()=>{
 insert('production_orders',{id:'BO',order_code:'BRIDGE-ORDER',product_name:'پل قدیمی',target_count:10,work_date:'1405/07/01'});insert('workflow_records',{id:'BW',form_type:'production',work_order_code:'BRIDGE-ORDER',product_name:'پل قدیمی',work_date:'1405/08/02',accepted_count:2,repaired_count:0,result:'pending_qc'});insert('module_records',{id:'BM',work_order:'',product_name:'پل قدیمی',module_name:'خروجی کامل',work_date:'1405/07/01',healthy_count:3});insert('inventory_items',{id:'ASMOUT-BM',warehouse_id:'ASSEMBLY',unit:'عدد',current_qty:1});insert('assembly_ready_allocations',{workflow_id:'BW',module_id:'BM',item_id:'ASMOUT-BM',quantity:2});const scope={from:'1405/08/02',to:'1405/08/02',product:'پل قدیمی'},s=await readFlowSnapshot(adapter,scope);assert.equal(s.modules.some(m=>m.id==='BM'),true);assert.equal(s.modules.find(m=>m.id==='BM').work_order,'');const r=buildFlowReport(s,scope);assert.equal(r.evidence.find(e=>e.stage==='moduleAllocation').quantity,2);assert.equal(r.evidence.find(e=>e.stage==='moduleAllocation').orderId,'BO');
});
test('cancelled modules and their historical debits do not inflate current flow metrics or expose the cancellation reason',async()=>{
  insert('module_records',{id:'CANCELLED-FLOW',product_name:'محصول لغوشده',module_name:'مونتاژ',work_date:'1405/08/02',healthy_count:5});
  insert('record_operation_details',{record_id:'CANCELLED-FLOW',record_type:'module',details_json:JSON.stringify({moduleCancellation:{status:'cancelled',reason:'دلیل داخلی نمونه'}})});
  insert('inventory_movements',{id:'CANCELLED-DEBIT',reference_no:'CANCELLED-FLOW',movement_type:'production_consume',quantity:-5});
  const snapshot=await readFlowSnapshot(adapter,{from:'1405/08/01',to:'1405/08/03',product:'محصول لغوشده'});
  assert.equal(snapshot.modules.some(row=>row.id==='CANCELLED-FLOW'),false);
  assert.equal(snapshot.movements.some(row=>row.id==='CANCELLED-DEBIT'),false);
  assert.equal(JSON.stringify(snapshot).includes('دلیل داخلی نمونه'),false);
});

test('sterile dispatch keeps its lot and stays unknown on a conflicting OUT even beyond the report day',async()=>{
 const scope={from:'1405/09/02',to:'1405/09/02',product:'محصول آزمون استریل'};
 const item={warehouse_id:'ST-WH',item_name:scope.product,unit:'عدد',lot_number:'001A'};
 insert('warehouses',{id:item.warehouse_id,code:'ST-WH',warehouse_type:'finished'});
 insert('inventory_items',{...item,id:'ST-I',current_qty:5});
 insert('sterile_dispatches',{...item,id:'ST-D',inventory_item_id:'ST-I',dispatch_no:'ST-DOC',quantity:4,dispatch_date:scope.from,status:'dispatched_open',destination_name:'مقصد خصوصی'});
 insert('inventory_movements',{...item,id:'ST-M',item_id:'ST-I',reference_no:'ST-DOC',quantity:4,movement_type:'out',movement_date:'۱۴۰۵/۹/۲'});
 const snapshot=await readFlowSnapshot(adapter,scope);
 const report=buildFlowReport(snapshot,scope);
 assert.equal(report.totals.sterile.value,4);
 assert.equal(snapshot.dispatches[0].lot_number,'001A');
 assert.match(report.evidence.find(e=>e.stage==='sterile').reason,/001A.*ST-M/);
 assert.equal(JSON.stringify(snapshot).includes('مقصد خصوصی'),false);
 for(const [change,reason] of [
  [{lot_number:'001B'},/سری/],[{lot_number:''},/سری/],[{movement_date:'1405/09/03'},/تاریخ/],
  [{item_name:'محصول دیگر'},/نام/],[{item_name:''},/نام/],[{quantity:5},/مقدار/],[{unit:'بسته'},/واحد/]
 ]){
  const rows=snapshot.movements.map(m=>m.id==='ST-M'?{...m,...change}:m);
  const result=buildFlowReport({...snapshot,movements:rows},scope);
  assert.equal(result.totals.sterile.value,null,JSON.stringify(change));
  assert.match(result.issues.find(i=>i.sourceId==='ST-D').reason,reason);
  const source=result.evidence.find(e=>e.stage==='sterile');
  assert.equal(source.quantity,null);
  assert.equal(source.date,scope.from);
  assert.equal(flowReportSheets(result).find(s=>s.name==='فعالیت بازه و شواهد').rows.find(row=>row[1]==='ST-D')[6],'نامشخص');
 }
});

test('missing required source schema fails explicitly and never returns empty measured totals or repairs schema',async()=>{
 d.exec('DROP TABLE ready_packaging_evidence');await assert.rejects(()=>readFlowSnapshot(adapter,{from:'',to:'',product:''}),/no such table/);assert.equal(d.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='ready_packaging_evidence'").get().n,0);
});
