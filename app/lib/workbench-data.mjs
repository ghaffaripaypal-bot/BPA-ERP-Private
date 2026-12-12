import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import {reportDayBounds} from './report-day-bounds.mjs';
import {workbenchOrderedTasks} from './workbench-navigation.mjs';
import {qcReceiptAllowedSql} from './qc-receipt-policy.mjs';
import {activeCleanroomCustody} from "./cleanroom-custody.mjs";
import {openStateSql} from './factory-integrity.mjs';
import {normalizeDateSql, productionPeriod, productionMonthForDate} from './production-period.mjs';
import {purchaseStageAllows} from './purchase-stage-access.mjs';
import {injectionWorkflowCapabilities,legacyInjectionWorkflowStages} from './injection-workflow-policy.mjs';

const tehranCalendar = new Intl.DateTimeFormat('en-US-u-ca-persian', {year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tehran'});
export function workbenchPeriod(mode = 'today', now = new Date()) {
  if (!['today','week','month'].includes(mode)) throw new Error('بازهٔ خلاصه معتبر نیست.');
  const parts=Object.fromEntries(tehranCalendar.formatToParts(now).map(part=>[part.type,part.value]));
  const today=`${parts.year}/${parts.month}/${parts.day}`;
  const month=productionPeriod(productionMonthForDate(today));
  const gregorian=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tehran'}).format(now).replaceAll('-','/');
  const day=new Date(gregorian.replaceAll('/','-')+'T12:00:00Z');
  day.setUTCDate(day.getUTCDate()-((day.getUTCDay()+1)%7));
  const weekGregorian=day.toISOString().slice(0,10).replaceAll('-','/');
  const weekParts=Object.fromEntries(tehranCalendar.formatToParts(day).map(part=>[part.type,part.value]));
  const weekStart=`${weekParts.year}/${weekParts.month}/${weekParts.day}`;
  return {mode,today,start:mode==='today'?today:mode==='week'?weekStart:month.start,end:today,gregorianStart:mode==='today'?gregorian:mode==='week'?weekGregorian:month.gregorianStart,gregorianEnd:gregorian};
}

// Every source is an open operational state, never an unread notification.
// COUNT is over the entire permitted set; only the preview is paginated.
export async function loadWorkbench(d1, user, can, {executorId=null,globalWarehouse=false,qaOwner=false,period='today',group='',offset=0,part='all',filter='all',metric='',now=new Date()}={}) {
  if(!['all','tasks','metrics'].includes(part))throw new Error('WORKBENCH_PART_INVALID');
  if(!['all','overdue','due-today'].includes(filter))throw new Error('WORKBENCH_PART_INVALID');
  const range=workbenchPeriod(period,now);
  const tables=new Set((await d1.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(row=>row.name));
  const windowSql=field=>`(${normalizeDateSql(field)} BETWEEN ? AND ? OR ${normalizeDateSql(field)} BETWEEN ? AND ?)`;
  const liveModule=tables.has('record_operation_details')?activeModuleRecordSql('m.id'):'1=1';
  const dateArgs=[range.start,range.end,range.gregorianStart,range.gregorianEnd];
  const utcStart=reportDayBounds(range.start).start,utcEnd=reportDayBounds(range.end).end;
  const qcWindow=`((length(q.inspected_at)>10 AND julianday(q.inspected_at)>=julianday(?) AND julianday(q.inspected_at)<julianday(?)) OR (length(q.inspected_at)<=10 AND ${windowSql('q.inspected_at')}))`;
  const qcDates=[utcStart,utcEnd,...dateArgs];
  const definitions={
    'module-records':{view:'module',table:'module_records',sql:`SELECT m.id,m.work_date AS date,m.product_name AS label,1 AS value FROM module_records m WHERE ${liveModule} AND ${windowSql('m.work_date')}`},
    'labor-hours':{view:'module',table:'module_records',sql:`SELECT m.id,m.work_date AS date,m.product_name AS label,(m.actual_minutes+${tables.has('module_record_helpers')?'COALESCE((SELECT SUM(h.actual_minutes) FROM module_record_helpers h WHERE h.module_record_id=m.id),0)':'0'})/60.0 AS value FROM module_records m WHERE ${liveModule} AND ${windowSql('m.work_date')}`},
    'qc-inspections':{view:'qc-inspections',table:'qc_inspections',args:qcDates,sql:`SELECT q.id,q.inspected_at AS date,q.product_name AS label,1 AS value FROM qc_inspections q WHERE ${qcWindow}`},
    ...Object.fromEntries(['receipts','expenses'].map(kind=>['finance-'+kind,{view:'finance',table:'finance_transactions',sql:`SELECT f.id,f.transaction_date AS date,f.description AS label,${kind==='receipts'?'f.debit':'f.credit'} AS value FROM finance_transactions f WHERE ${tables.has('finance_transaction_cancellations')?'NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=f.id) AND ':''}${windowSql('f.transaction_date')} AND ${kind==='receipts'?'f.debit':'f.credit'}>0`}]))
  };
  if(metric){
    const source=definitions[metric];if(!source||!can(source.view))throw new Error('WORKBENCH_GROUP_DENIED');
    if(!tables.has(source.table))throw new Error('WORKBENCH_SOURCE_UNAVAILABLE');
    const results=await d1.batch([d1.prepare(`SELECT COUNT(*) AS total FROM (${source.sql})`).bind(...(source.args||dateArgs)),d1.prepare(`SELECT * FROM (${source.sql}) ORDER BY date DESC,id ASC LIMIT 20 OFFSET ?`).bind(...(source.args||dateArgs),offset)]);
    const total=Number(results[0].results[0]?.total||0),rows=results[1].results;
    return {userId:user.id,range,groups:[],totalTasks:0,metrics:[],generatedAt:now.toISOString(),page:null,detail:{metric,rows,total,nextOffset:offset+rows.length<total?offset+rows.length:null}};
  }
  const custody=tables.has('warehouses')&&tables.has('factory_users')?await activeCleanroomCustody(d1):null;
  const groups=[],queries=[];
  const add=(id,title,view,section,recordType,from,where,values,fields)=>{
    groups.push({id,title,view,section,recordType});
    queries.push({id,sql:`SELECT '${id}' AS groupId,'${view}' AS targetView,'${section}' AS section,'${recordType}' AS targetRecordType,${fields} FROM ${from} WHERE ${where}`,values});
  };
  const warehouseScope=`((w.code='WH-CLEAN' AND w.id=? AND ?='usr-vahedi') OR (w.code<>'WH-CLEAN' AND (w.keeper_user_id=? OR ?=1 OR EXISTS (SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1 AND a.can_approve=1))))`;
  const warehouseArgs=[custody?.id||'',user.id,user.id,Number(globalWarehouse),user.id];
  if(tables.has('purchase_requests')&&can('purchase')) {
    const fields=`p.id,p.request_no AS label,p.subject||' · '||p.requested_by_name AS detail,p.status,p.created_at AS createdAt,'' AS dueDate`;
    if(purchaseStageAllows(user,'decision',can)) add('purchase-approve','خریدهای منتظر تأیید','purchase','','','purchase_requests p',"p.status IN ('pending','under_review')",[],fields);
    if(purchaseStageAllows(user,'buy',can)) add('purchase-buy','اقدام خرید','purchase','','','purchase_requests p',"(p.status='approved' AND (COALESCE(p.buyer_user_id,'')='' OR p.buyer_user_id=?)) OR (p.status IN ('purchasing','awaiting_confirmation') AND p.buyer_user_id=?)",[user.id,user.id],fields);
    if(purchaseStageAllows(user,'receive',can)) add('purchase-receive','خریدهای منتظر ورود به انبار','purchase','','','purchase_requests p',"p.status IN ('purchased','partially_received')",[],fields);
  }
  if(tables.has('cleanroom_material_requests')&&tables.has('warehouses')&&tables.has('factory_users')&&can('cleanroom-requests')&&can('cleanroom-requests','approve')) {
    if(custody?.keeperUserId===user.id) {
    add('cleanroom-deliver','تحویل قطعات کلین‌روم','cleanroom-requests','','','cleanroom_material_requests r JOIN warehouses w ON w.id=r.cleanroom_warehouse_id',
      `${openStateSql('cleanroom','r.status')} AND w.id=?`,
      [custody.id],
      `r.id,r.request_no AS label,r.requested_by_name||' · '||w.name AS detail,r.status,r.created_at AS createdAt,r.needed_date AS dueDate`);
    }
  }
  if(tables.has('production_orders')&&can('work-orders')&&can('work-orders','record')) {
    add('production-execute','دستورهای اجرایی من','work-orders','','','production_orders p',
      `p.status='released' AND p.responsible_name=? AND ?=(SELECT id FROM factory_users WHERE display_name=p.responsible_name AND is_active=1 AND (role_title LIKE '%سرپرست تولید%' OR role_title LIKE '%کمک%سرپرست تولید%') ORDER BY id LIMIT 1)`,
      [user.displayName,user.id],`p.id,p.order_code AS label,p.product_name AS detail,p.status,p.created_at AS createdAt,p.work_date AS dueDate`);
  }
  if(tables.has('injection_weekly_plans')&&can('injection-plan')) {
    const fields=`p.id,p.part_name AS label,p.machine_code||' · '||p.product_name AS detail,p.status,p.created_at AS createdAt,p.end_date AS dueDate`;
    const rights=await injectionWorkflowCapabilities(user,can,legacyInjectionWorkflowStages(user,{qa:qaOwner,executorId}));
    if(rights.canReview||rights.canReviewShortage){
      const eligible=(alias)=>{
        const linked=tables.has('injection_supply_links')?`EXISTS(SELECT 1 FROM injection_supply_links s WHERE s.program_row_id=${alias}.id)`:'0';
        return `${alias}.status IN ('pending_approval','announced') AND (${rights.canReview&&rights.canReviewShortage?'1':rights.canReview?`NOT ${linked}`:linked})`;
      };
      add('injection-approve','تأیید برنامهٔ تزریق','injection-plan','approval','','injection_weekly_plans p',
        `${eligible('p')} AND (p.batch_id='' OR NOT EXISTS(SELECT 1 FROM injection_weekly_plans earlier
          WHERE earlier.batch_id=p.batch_id AND (${eligible('earlier')})
          AND (earlier.batch_row_no<p.batch_row_no OR (earlier.batch_row_no=p.batch_row_no AND earlier.id<p.id))))`,[],fields);
    }
    if(rights.canExecute)add('injection-execute','اجرای برنامهٔ تزریق','injection-plan','schedule','','injection_weekly_plans p',"p.status IN ('approved','in_progress')",[],fields);
  }
  if(tables.has('module_records')&&can('module')&&can('performance')&&can('performance','approve')) {
    add('performance-review','بررسی عملکرد پرسنل','performance','','','module_records m',
      `${liveModule} AND m.performance_state='pending_supervisor' AND m.performance_max_per_hour>0${tables.has('module_record_helpers')?' AND NOT EXISTS (SELECT 1 FROM module_record_helpers h WHERE h.module_record_id=m.id)':''}`,[],
      `m.id,m.operator_name AS label,m.product_name||' · '||m.module_name AS detail,m.performance_state AS status,m.created_at AS createdAt,m.work_date AS dueDate`);
  }
  if(tables.has('quality_nonconformities')&&can('nonconformities')&&(/QC|سرپرست تولید|کمک.?سرپرست تولید|تزریق|انبار/.test(user.roleTitle)||globalWarehouse)) {
    add('ncr-rework','اصلاح‌های ارجاع‌شده به من','nonconformities','','','quality_nonconformities n',"n.status='rework_assigned' AND n.assigned_to_user_id=?",[user.id],
      `n.id,n.ncr_no AS label,n.product_name AS detail,n.status,n.created_at AS createdAt,n.due_date AS dueDate`);
  }
  if(tables.has('warehouse_transfers')&&tables.has('warehouses')&&can('transfer')&&can('transfer','approve')) {
    add('transfer-return','برگشت‌های منتظر وصول در مبدأ','transfer','','',
      'warehouse_transfers t JOIN warehouses w ON w.id=t.source_warehouse_id',
      `t.status='returning' AND w.is_active=1 AND w.keeper_user_id=? AND ${warehouseScope}`,[user.id,...warehouseArgs],
      `t.id,t.transfer_no AS label,t.item_name||' · '||w.name AS detail,t.status,t.requested_at AS createdAt,'' AS dueDate`);
    for(const [id,status,column,title] of [['transfer-dispatch','requested','source_warehouse_id','حواله‌های منتظر ارسال'],['transfer-receive','dispatched','target_warehouse_id','حواله‌های منتظر دریافت']]) {
      add(id,title,'transfer','','',`warehouse_transfers t JOIN warehouses w ON w.id=t.${column}`,
        `t.status=? AND w.is_active=1 AND ${warehouseScope}`,[status,...warehouseArgs],
        `t.id,t.transfer_no AS label,t.item_name||' · '||w.name AS detail,t.status,t.requested_at AS createdAt,'' AS dueDate`);
    }
  }
  if(tables.has('quality_releases')&&tables.has('warehouses')&&can('transfer')) {
    if(can('transfer','approve'))add('quality-receive','بچ‌های منتظر دریافت فیزیکی','transfer','','quality-release','quality_releases q JOIN warehouses w ON w.id=q.target_warehouse_id',
      `${qcReceiptAllowedSql('q')} AND w.is_active=1 AND ${warehouseScope}`,warehouseArgs,
      `q.id,q.release_no AS label,q.item_name||' · '||w.name AS detail,q.status,q.created_at AS createdAt,'' AS dueDate`);
  }
  if(tables.has('injection_material_requests')&&tables.has('inventory_items')&&tables.has('warehouses')&&can('warehouse:injection')&&can('warehouse:injection','approve'))add('injection-material','تأیید و تحویل مواد تزریق','injection-materials','','','injection_material_requests r JOIN inventory_items i ON i.id=r.material_item_id JOIN warehouses w ON w.id=i.warehouse_id',
    `r.status IN ('requested','approved') AND w.is_active=1 AND ${warehouseScope}`,warehouseArgs,
    `r.id,r.request_no AS label,r.material_name||' · '||w.name AS detail,r.status,r.created_at AS createdAt,'' AS dueDate`);

  const dueSql=normalizeDateSql('dueDate');
  const overdueSql=`${dueSql}<>'' AND (CASE WHEN SUBSTR(${dueSql},1,4)<'1700' THEN ${dueSql}<'${range.today}' ELSE ${dueSql}<'${range.gregorianEnd}' END)`;
  const todaySql=`(${dueSql}='${range.today}' OR ${dueSql}='${range.gregorianEnd}')`;
  if(filter!=='all')for(const query of queries)query.sql=`SELECT * FROM (${query.sql}) WHERE ${query.id==='ncr-rework'?(filter==='overdue'?overdueSql:todaySql):'0'}`;
  if(group&&!groups.some(item=>item.id===group))throw new Error('WORKBENCH_GROUP_DENIED');
  let counts=[],tasks=[];
  if(queries.length) {
    // Keep each source independent: production D1 rejects large compound SELECTs.
    // One read-only batch still gives counts and preview rows one transaction.
    const countStatements=queries.map(query=>d1.prepare(`SELECT COUNT(*) AS total,${query.id==='ncr-rework'?`COALESCE(SUM(CASE WHEN ${overdueSql} THEN 1 ELSE 0 END),0)`:'0'} AS overdue,${query.id==='ncr-rework'?`COALESCE(SUM(CASE WHEN ${todaySql} THEN 1 ELSE 0 END),0)`:'0'} AS dueToday FROM (${query.sql})`).bind(...query.values));
    const previewQueries=part==='metrics'?[]:group?[queries[groups.findIndex(item=>item.id===group)]]:queries;
    // NCR dates may be Jalali or Gregorian: a lexical LIMIT can hide overdue work.
    // Read only this actor's NCR queue and apply the same chronological comparator.
    const previewStatements=previewQueries.map(query=>query.id==='ncr-rework'
      ?d1.prepare(`SELECT * FROM (${query.sql})`).bind(...query.values)
      :d1.prepare(`SELECT * FROM (${query.sql}) ORDER BY CASE WHEN length(createdAt)>10 THEN julianday(createdAt) END IS NULL,CASE WHEN length(createdAt)>10 THEN julianday(createdAt) END ASC,createdAt ASC,id ASC LIMIT ? OFFSET ?`).bind(...query.values,group?20:4,group?offset:0));
    const results=await d1.batch([...countStatements,...previewStatements]);
    counts=results.slice(0,groups.length).map((result,index)=>({groupId:groups[index].id,total:Number(result.results[0]?.total||0),overdue:Number(result.results[0]?.overdue||0),dueToday:Number(result.results[0]?.dueToday||0)}));
    tasks=results.slice(groups.length).flatMap((result,index)=>{
      const query=previewQueries[index];if(query.id!=='ncr-rework')return result.results;
      const sorted=workbenchOrderedTasks([{id:query.id,view:'nonconformities',tasks:result.results}],new Set(['nonconformities']),range.today,now.getTime()).map(item=>item.task);
      return sorted.slice(group?offset:0,(group?offset:0)+(group?20:4));
    });
  }
  const metrics=[];
  const window=(field)=>`(${normalizeDateSql(field)} BETWEEN ? AND ? OR ${normalizeDateSql(field)} BETWEEN ? AND ?)`;
  const dates=[range.start,range.end,range.gregorianStart,range.gregorianEnd];
  if(part!=='tasks'&&can('module')) {
    if(!tables.has('module_records'))metrics.push({id:'module-records',label:'ثبت آمار ماژول',value:null,unit:'ثبت',detail:'منبع اطلاعات در دسترس نیست.'});
    else {
      const helper=tables.has('module_record_helpers')?'COALESCE((SELECT SUM(h.actual_minutes) FROM module_record_helpers h WHERE h.module_record_id=m.id),0)':'0';
      const data=await d1.prepare(`SELECT COUNT(*) AS records,COALESCE(SUM(m.actual_minutes+${helper}),0) AS minutes FROM module_records m WHERE ${liveModule} AND ${window('m.work_date')}`).bind(...dates).first();
      metrics.push({id:'module-records',label:'ثبت آمار ماژول',value:Number(data.records),unit:'ثبت',detail:'تعداد ثبت‌ها؛ نه تعداد محصول نهایی',view:'module'},
        {id:'labor-hours',label:'کارکرد نفرات',value:Math.round(Number(data.minutes)/60*10)/10,unit:'نفر‌ساعت',detail:'شامل نفر اصلی و نفرات کمکی همان ثبت‌ها',view:'module'});
    }
  }
  if(part!=='tasks'&&can('qc-inspections')) {
    const data=tables.has('qc_inspections')?await d1.prepare(`SELECT COUNT(*) AS total FROM qc_inspections q WHERE ${qcWindow}`).bind(...qcDates).first():null;
    metrics.push({id:'qc-inspections',label:'بازرسی‌های ثبت‌شده',value:data?Number(data.total):null,unit:'بازرسی',detail:data?'تعداد سوابق QC در بازهٔ انتخابی':'منبع اطلاعات در دسترس نیست.',view:'qc-inspections'});
  }
  if(part!=='tasks'&&can('finance')) {
    const data=tables.has('finance_transactions')?await d1.prepare(`SELECT COUNT(*) AS total,COALESCE(SUM(debit),0) AS receipts,COALESCE(SUM(credit),0) AS expenses FROM finance_transactions f WHERE ${tables.has('finance_transaction_cancellations')?'NOT EXISTS(SELECT 1 FROM finance_transaction_cancellations c WHERE c.transaction_id=f.id) AND ':''}${window('f.transaction_date')}`).bind(...dates).first():null;
    metrics.push({id:'finance-receipts',label:'دریافت ثبت‌شده',value:data?Number(data.receipts):null,unit:'ریال',detail:'جمع دفتر گردش در بازهٔ انتخابی',view:'finance',section:'ledger'},
      {id:'finance-expenses',label:'پرداخت ثبت‌شده',value:data?Number(data.expenses):null,unit:'ریال',detail:'جمع دفتر گردش در بازهٔ انتخابی',view:'finance',section:'ledger'});
  }
  if(part!=='tasks'&&(metrics.length||groups.length)){
    const taskMetrics=[
      {id:'open-tasks',label:'کارهای منتظر اقدام من',value:counts.reduce((sum,row)=>sum+row.total,0),unit:'کار',detail:'تعداد تمام کارهای باز در محدودهٔ مسئولیت و مجوز حساب',filter:'all'},
      {id:'overdue-tasks',label:'کارهای دارای مهلت گذشته',value:counts.reduce((sum,row)=>sum+row.overdue,0),unit:'کار',detail:'فقط مهلت واقعی عدم انطباق؛ تاریخ برنامه و SLA تعیین‌نشده محاسبه نمی‌شوند',filter:'overdue'},
      {id:'due-today-tasks',label:'کارهای با مهلت امروز',value:counts.reduce((sum,row)=>sum+row.dueToday,0),unit:'کار',detail:'مهلت واقعی در روز جاری تهران؛ کارهای بدون مهلت شامل نیستند',filter:'due-today'},
    ];
    for(const item of metrics){item.scope='سوابق مجاز برای نقش حساب فعلی';item.period={start:range.start,end:range.end,zone:'Asia/Tehran'};item.calculation=item.detail;item.drilldown={metric:item.id,period};}
    for(const item of taskMetrics){item.scope='کارهای باز تخصیص‌یافته به همین حساب';item.period={start:null,end:range.today,zone:'Asia/Tehran'};item.calculation=item.detail;item.drilldown={filter:item.filter};}
    const selected=[...metrics,...taskMetrics].slice(0,Math.min(5,Math.max(3,metrics.length)));
    metrics.splice(0,metrics.length,...selected);
  }
  const resultGroups=groups.map(item=>({...item,total:Number(counts.find(count=>count.groupId===item.id)?.total||0),tasks:tasks.filter(task=>task.groupId===item.id)}));
  return {userId:user.id,filter,range,groups:resultGroups,totalTasks:resultGroups.reduce((sum,item)=>sum+item.total,0),metrics,generatedAt:now.toISOString(),page:group?{group,offset,nextOffset:offset+tasks.length<Number(counts.find(item=>item.groupId===group)?.total||0)?offset+tasks.length:null}:null};
}
