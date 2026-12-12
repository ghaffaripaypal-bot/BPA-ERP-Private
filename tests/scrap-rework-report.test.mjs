import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {ensureBomRuntimeColumns} from './helpers/bom-runtime-columns.mjs';
import {filterNcrCases,ncrWorkbookRows} from '../app/lib/ncr-register.mjs';
import {buildMonthlyProductionReport} from '../app/lib/monthly-production-report.mjs';
import {modulePerformance} from '../app/lib/module-performance.mjs';
import {flowReportSheets} from '../app/lib/flow-report.mjs';

const day='1405/08/30',next='1405/09/01',product='محصول آزمایشی';
const before='2026-11-21 20:29:00',after='2026-11-21 20:30:00';
const sql=new DatabaseSync(':memory:');
const dir=new URL('../drizzle/',import.meta.url);
for(const file of readdirSync(dir).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort())sql.exec(readFileSync(new URL(file,dir),'utf8'));
ensureBomRuntimeColumns(sql);
test.after(()=>sql.close());
const db={prepare(q){let values=[];return{
 bind(...args){values=args;return this;},
 async first(){return sql.prepare(q).get(...values);},
 async all(){return {results:sql.prepare(q).all(...values)};}
};}};
function insert(table,record){
 const row={...record};
 for(const c of sql.prepare('PRAGMA table_info('+table+')').all()){
  if(c.notnull&&c.dflt_value===null&&!(c.name in row))row[c.name]=/INT|REAL/.test(c.type)?0:'';
 }
 const keys=Object.keys(row);
 sql.prepare('INSERT INTO '+table+'('+keys.join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').run(...Object.values(row));
}
test.beforeEach(()=>sql.exec('SAVEPOINT example'));
test.afterEach(()=>sql.exec('ROLLBACK TO example; RELEASE example'));
const routeFile=new URL('../app/api/flow-report/route.ts',import.meta.url),require=createRequire(routeFile),route={exports:{}};
const auth={requireSessionUser:async()=>({id:'usr-milad-zamani',permissions:[{viewId:'reports',canView:1},{viewId:'reports:flow',canView:1}]})};
new Function('require','module','exports',ts.transpileModule(readFileSync(routeFile,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(key=>key==='../../../db'?{getD1:()=>db}:key==='../../../db/auth'?auth:require(key),route,route.exports);
async function flow(from,to=from,name=product){
 const res=await route.exports.GET(new Request('http://localhost/api/flow-report?'+new URLSearchParams({from,to,product:name})));
 assert.equal(res.status,200,await res.clone().text());
 return (await res.json()).report;
}
function original(){
 insert('production_orders',{id:'O',order_code:'WO',work_date:day,product_name:product,target_count:100});
 // Historical document: six product rejects explicitly recorded on this source.
 insert('workflow_records',{id:'W',work_order_code:'WO',form_type:'production',product_name:product,work_date:day,shift:'1',accepted_count:94,total_count:100,scrap_count:6,result:'pending_qc'});
 insert('quality_releases',{id:'R',release_no:'QR',source_record_id:'W',source_type:'production',item_name:product,quantity:94,unit:'عدد',lot_number:'L',status:'qc_rejected',target_warehouse_id:'A',created_at:before});
}
const ncr={id:'N',ncr_no:'NC',inspection_id:'QC',source_release_id:'R',product_name:product,source_type:'production',lot_number:'L',unit:'عدد',created_at:before};
test('legacy and current final NCRs agree across register, export and monthly closing; unknown stays open',async()=>{
 original();
 const cases=['closed_disposed','closed_released','closed','scrapped','reopened','awaiting_reinspection','unexpected'].map((status,i)=>({id:'N'+i,ncrNo:'NC'+i,status}));
 for(const row of cases)insert('quality_nonconformities',{...ncr,id:row.id,ncr_no:row.ncrNo,status:row.status});
 const month=await buildMonthlyProductionReport(db,'آبان 1405');
 assert.equal(month.blockers.openNcr,3);
 assert.deepEqual(filterNcrCases([...cases,{status:null}],'open').map(r=>r.status),['reopened','awaiting_reinspection','unexpected',null]);
 assert.deepEqual(ncrWorkbookRows(filterNcrCases(cases,'closed'),String,{},{}).map(r=>r.شماره),['NC0','NC1','NC2','NC3']);
});

test('statistics shift with unknown cause, zero and damaged details reconciles with assembly month and performance',async()=>{
 const row={record_mode:'statistics_only',work_date:day,shift:'1',product_name:product,module_name:'مرحله نمونه',total_count:94,healthy_count:93,repair_pending_count:1,repaired_count:3};
 insert('module_records',{...row,id:'M',scrap_count:6,scrap_details:JSON.stringify([{kind:'waste',part:'قطعه',count:6,reason:''}])});
 insert('module_records',{...row,id:'ZERO',scrap_count:0,scrap_details:'[]'});
 insert('module_records',{...row,id:'BAD',scrap_count:0,scrap_details:'broken'});
 insert('module_records',{...row,id:'DAMAGED',scrap_count:0,scrap_details:'[null]'});
 const report=await flow(day),scrap=report.evidence.filter(e=>e.stage==='scrap');
 assert.equal(scrap.find(e=>e.sourceId==='M:waste:0')?.quantity,6);
 assert.match(scrap.find(e=>e.sourceId==='M:waste:0').status,/شیفت 1/);
 assert.equal(report.evidence.find(e=>e.sourceId==='M'&&e.stage==='تعمیر در انتظار').quantity,1);
 assert.equal(report.evidence.find(e=>e.sourceId==='M'&&e.stage==='تعمیر انجام‌شده').quantity,3);
 assert.match(scrap.find(e=>e.sourceId==='M:waste:0').reason,/علت ثبت نشده/);
 assert.equal(scrap.some(e=>e.sourceId==='ZERO'),false);
 assert.equal(scrap.find(e=>e.sourceId==='BAD')?.quantity,null);
 assert.equal(scrap.find(e=>e.sourceId==='DAMAGED')?.quantity,null);
 const month=await buildMonthlyProductionReport(db,'آبان 1405');
 assert.equal(month.totals.modulePartScrap,6);
 assert.equal(month.totals.scrap,0);
 assert.equal(month.totals.production,0);
 const scored={id:'M',operatorName:'آزمون',operatorPersonnelId:'A',workDate:day,startTime:'08:00',endTime:'09:00',actualMinutes:60,downtimeMinutes:0,performanceState:'approved',healthyCount:row.healthy_count,repairedCount:3,repairPendingCount:1,performanceMinPerHour:93,performanceMaxPerHour:93};
 const score=modulePerformance([scored,scored]);
 assert.equal(score.rows[0].output,93);
 assert.equal(score.months[0].efficiency,100);
 assert.equal(score.months[0].eligibleMinutes,60);
});

function rework(){
 original();
 const qc={product_name:product,lot_number:'L',inspected_at:before,source_release_id:'R',received_qty:94,sample_size:94,accepted_qty:90,rejected_qty:4,result:'fail'};
 insert('qc_inspections',{...qc,id:'QC',inspection_no:'QI'});
 insert('quality_nonconformities',{...ncr,status:'awaiting_reinspection',rejected_qty:4,followup_release_id:'FIX'});
 const child={source_record_id:'N',item_name:product,lot_number:'L',unit:'عدد',created_at:after};
 insert('quality_releases',{...child,id:'FIX',release_no:'QR-FIX',quantity:3,source_type:'production',status:'pending_qc',target_warehouse_id:'A'});
 return {qc,child};
}
test('correction and disposal carry into their own Tehran month without inflating the initial declaration',async()=>{
 const {qc,child}=rework();
 const first=await flow(day),initial=first.evidence;
 assert.equal(initial.find(e=>e.sourceId==='QC'&&e.stage==='کنترل اولیه')?.quantity,90);
 assert.equal(initial.find(e=>e.sourceId==='N'&&e.stage==='عدم انطباق')?.quantity,4);
 assert.equal(initial.find(e=>e.stage==='scrap')?.quantity,6);
 assert.equal(initial.some(e=>e.sourceId==='FIX'),false);
 const pending=await flow(next);
 assert.match(pending.evidence.find(e=>e.sourceId==='FIX')?.status||'',/انتظار/);
 assert.equal(pending.issues.some(e=>e.sourceId==='FIX'),false);
 insert('qc_inspections',{...qc,id:'RECHECK',inspection_no:'QI2',source_release_id:'FIX',inspected_at:after,sample_size:3,received_qty:3,accepted_qty:3,rejected_qty:0,result:'pass',finalized_release:1});
 insert('qc_inspection_visits',{inspection_id:'RECHECK',row_no:0,inspection_date:day,inspection_time:'23:55',sample_size:3});
 sql.exec("UPDATE quality_releases SET status='qc_approved' WHERE id='FIX'; UPDATE quality_nonconformities SET status='closed_disposed', inspection_id='RECHECK',disposition='scrap',rejected_qty=1,followup_release_id='S' WHERE id='N'");
 insert('quality_releases',{...child,id:'S',release_no:'QR-S',source_type:'ncr_disposal',quantity:1,target_warehouse_id:'SCRAP',status:'received',received_at:after});
 insert('inventory_movements',{id:'MOV',movement_type:'in',item_name:product,reference_no:'QR-S',warehouse_id:'SCRAP',unit:'عدد',quantity:1,lot_number:'L',movement_date:next});
 const later=await flow(next),all=await flow(day,next);
 const pass=later.evidence.find(e=>e.sourceId==='FIX'),waste=later.evidence.find(e=>e.sourceId==='S');
 assert.equal(pass.quantity,3);assert.equal(pass.stage,'کنترل مجدد');assert.equal(pass.orderId,'O');assert.match(pass.status,/قبول/);
 assert.equal(pass.date,next);assert.match(pass.reason,/تاریخ ثبت بازرسی/);
 assert.equal(waste.quantity,1);assert.equal(waste.stage,'scrap');assert.match(waste.reason,/MOV/);
 assert.equal(all.evidence.filter(e=>e.stage==='scrap').reduce((n,e)=>n+e.quantity,0),7);
 assert.equal(all.evidence.find(e=>e.stage==='کنترل اولیه').quantity+pass.quantity,93);
 assert.equal(later.totals.declaration.value,0);assert.equal(later.orders[0].lifetimeProduced.value,94);
 assert.equal((await buildMonthlyProductionReport(db,'آبان 1405')).totals.production,94);
 assert.equal((await buildMonthlyProductionReport(db,'آذر 1405')).totals.production,0);
 assert.equal((await flow(day,next,'نام دیگر')).evidence.length,0);
 assert.ok(flowReportSheets(later)[1].rows.some(row=>row[1]==='FIX'&&row[6]===3));
 sql.exec("UPDATE inventory_movements SET lot_number='OTHER'");
 assert.equal((await flow(next)).evidence.find(e=>e.sourceId==='S').quantity,null);
});
test('partial sampling never establishes a full-lot pass, and unrelated units cannot be recovered',async()=>{
 rework();
 sql.exec("UPDATE qc_inspections SET sample_size=10,accepted_qty=6;UPDATE quality_releases SET unit='kg' WHERE id='FIX'");
 const r=await flow(day,next);
 assert.equal(r.evidence.find(e=>e.stage==='کنترل اولیه')?.quantity,null);
 assert.equal(r.evidence.find(e=>e.sourceId==='FIX')?.quantity,null);
 assert.ok(r.issues.some(i=>i.sourceId==='FIX'));
});
