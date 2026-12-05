import {miladNotificationMuted} from './milad-notification-policy.mjs';
import {INJECTION_EXECUTOR_ID,injectionReviewerUserId} from './injection-workflow-policy.mjs';
import {pendingInjectionReturnsSql} from './injection-report-return.mjs';
import {qcReceiptAllowedSql} from './qc-receipt-policy.mjs';
export function injectionStageNotices({action,id,partName,executorId=null,reviewerId=null,creatorId='',eventId=id}) {
  const recipients=action==='submit'?[reviewerId]:action==='approve'?[executorId,creatorId]:action==='complete'?[creatorId,reviewerId]:[];
  const title=action==='submit'?'برنامه تزریق منتظر تأیید':action==='approve'?'برنامه تزریق تأیید شد؛ آماده اجرا':'برنامه تزریق تکمیل شد';
  return [...new Set(recipients.filter(Boolean))].map(userId=>({userId,dedupeKey:`injection:${action}:${id}:${eventId}:${userId}`,title,detail:partName||'برنامه تزریق',targetView:'injection-plan'}));
}
export function assignmentStatements(d1,notices) {
  return notices.map(notice=>d1.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
    SELECT ?,?,id,?,?,? FROM factory_users WHERE id=? AND is_active=1`).bind(`NTF-${crypto.randomUUID()}`,notice.dedupeKey,notice.title,notice.detail,notice.targetView,notice.userId));
}
// Recover only actual assignments. This function performs SELECTs only; GET
// must never emit historical SMS or mutate an operational document.
export async function pendingAssignments(d1,user,canView,executorId,globalWarehouse=false) {
  const tables=new Set((await d1.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(row=>row.name));
  const notices=[];
  const add=(id,key,title,detail,targetView,createdAt)=>notices.push({id:`ASSIGNMENT:${key}`,dedupeKey:key,title,detail,targetView,targetRecordId:id,targetRecordType:key.startsWith('quality-')?'quality-release':'',isRead:0,readAt:'',createdAt,requestKey:key});
  if(tables.has('production_orders')&&await canView('work-orders')) {
    const orders=await d1.prepare(`SELECT id,order_code as orderCode,product_name as productName,created_at as createdAt
      FROM production_orders WHERE status='released' AND responsible_name=?
      AND ?=(SELECT id FROM factory_users WHERE display_name=responsible_name AND is_active=1 AND (role_title LIKE '%سرپرست تولید%' OR role_title LIKE '%کمک%سرپرست تولید%') LIMIT 1)
      AND NOT EXISTS(SELECT 1 FROM user_notifications WHERE user_id=? AND dedupe_key='production-order:'||production_orders.id||':'||?) ORDER BY julianday(created_at) DESC, id DESC`).bind(user.displayName,user.id,user.id,user.id).all();
    for(const row of orders.results)add(row.id,`production-order:${row.id}:${user.id}`,'دستور تولید ابلاغ‌شده',`${row.orderCode} · ${row.productName}`,'work-orders',row.createdAt);
  }
  if(tables.has('injection_weekly_plans')&&await canView('injection-plan')) {
    const states=user.id===await injectionReviewerUserId(d1)?['pending_approval','announced']:user.id===executorId?['approved']:[];
    if(states.length) {
      const action=states.includes('approved')?'approve':'submit';
      const rows=await d1.prepare(`SELECT id,part_name as partName,status,created_at as createdAt FROM injection_weekly_plans WHERE status IN (${states.map(()=>'?').join(',')})
        AND (?='approve' OR batch_id='' OR NOT EXISTS(SELECT 1 FROM injection_weekly_plans earlier WHERE earlier.batch_id=injection_weekly_plans.batch_id AND earlier.status IN ('pending_approval','announced') AND (earlier.batch_row_no<injection_weekly_plans.batch_row_no OR (earlier.batch_row_no=injection_weekly_plans.batch_row_no AND earlier.id<injection_weekly_plans.id))))
        AND NOT EXISTS(SELECT 1 FROM user_notifications WHERE user_id=? AND dedupe_key='injection:'||?||':'||injection_weekly_plans.id||':'||injection_weekly_plans.id||':'||?)
        ORDER BY julianday(created_at) DESC, id DESC`).bind(...states,action,user.id,action,user.id).all();
      for(const row of rows.results){const action=states.includes('approved')?'approve':'submit',key=`injection:${action}:${row.id}:${row.id}:${user.id}`;
        add(row.id,key,action==='approve'?'برنامه تزریق آماده اجرا':'برنامه تزریق منتظر تأیید',row.partName,'injection-plan',row.createdAt);
      }
    }
  }
  if(tables.has('quality_nonconformities')&&await canView('nonconformities')) {
    const rows=await d1.prepare(`SELECT id,ncr_no as ncrNo,product_name as productName,created_at as createdAt FROM quality_nonconformities
      WHERE assigned_to_user_id=? AND status='rework_assigned'
      AND NOT EXISTS(SELECT 1 FROM user_notifications WHERE user_id=? AND dedupe_key='ncr-assigned:'||quality_nonconformities.id||':'||?) ORDER BY julianday(created_at) DESC, id DESC`).bind(user.id,user.id,user.id).all();
    for(const row of rows.results)add(row.id,`ncr-assigned:${row.id}:${user.id}`,'اقدام اصلاحی ارجاع‌شده',`${row.ncrNo} · ${row.productName}`,'nonconformities',row.createdAt);
  }
  // Warehouse tasks follow the same warehouse scope as the action API.
  // Permission to view the module alone does not make the user its assignee.
  const warehouseScope=`(w.keeper_user_id=? OR ?=1 OR EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1 AND a.can_approve=1))`;
  const scopeArgs=[user.id,globalWarehouse?1:0,user.id];
  if(tables.has('warehouse_transfers')&&tables.has('warehouses')&&await canView('transfer')&&await canView('transfer','approve')) {
    for(const [stage,warehouseColumn,title] of [['requested','source_warehouse_id','درخواست خروج از انبار'],['dispatched','target_warehouse_id','محموله منتظر دریافت']]) {
      const rows=await d1.prepare(`SELECT t.id,t.transfer_no as transferNo,t.item_name as itemName,t.requested_at as createdAt FROM warehouse_transfers t
        JOIN warehouses w ON w.id=t.${warehouseColumn} WHERE t.status=? AND w.is_active=1 AND ${warehouseScope}

        AND NOT EXISTS(SELECT 1 FROM user_notifications n WHERE n.user_id=? AND n.dedupe_key='transfer-'||?||'-'||t.id||'-'||?)
        ORDER BY julianday(t.requested_at) DESC, t.id DESC`).bind(stage,...scopeArgs,user.id,stage,user.id).all();
      for(const row of rows.results)add(row.id,`transfer-${stage}-${row.id}-${user.id}`,title,`${row.transferNo} · ${row.itemName}`,'transfer',row.createdAt);
    }
    if(tables.has('quality_releases')) {
      const rows=await d1.prepare(`SELECT q.id,q.release_no as releaseNo,q.item_name as itemName,q.created_at as createdAt FROM quality_releases q
        JOIN warehouses w ON w.id=q.target_warehouse_id WHERE ${qcReceiptAllowedSql('q')} AND w.is_active=1 AND ${warehouseScope}
        AND NOT EXISTS(SELECT 1 FROM user_notifications n WHERE n.user_id=? AND n.dedupe_key='quality-receive-'||q.id||'-'||?) ORDER BY julianday(q.created_at) DESC, q.id DESC`).bind(...scopeArgs,user.id,user.id).all();
      for(const row of rows.results)add(row.id,`quality-receive-${row.id}-${user.id}`,'بچ آماده دریافت فیزیکی',`${row.releaseNo} · ${row.itemName}`,'transfer',row.createdAt);
    }
  }
  if(tables.has('injection_material_requests')&&tables.has('inventory_items')&&tables.has('warehouses')&&await canView('warehouse:injection')&&await canView('warehouse:injection','approve')) {
    const rows=await d1.prepare(`SELECT r.id,r.request_no as requestNo,r.material_name as materialName,r.status,r.created_at as createdAt FROM injection_material_requests r
      JOIN inventory_items i ON i.id=r.material_item_id JOIN warehouses w ON w.id=i.warehouse_id
      WHERE r.status IN ('requested','approved') AND w.is_active=1 AND ${warehouseScope}
      AND NOT EXISTS(SELECT 1 FROM user_notifications n WHERE n.user_id=? AND n.dedupe_key='injection-material:'||r.status||':'||r.id||':'||?) ORDER BY julianday(r.created_at) DESC, r.id DESC`).bind(...scopeArgs,user.id,user.id).all();
    for(const row of rows.results)add(row.id,`injection-material:${row.status}:${row.id}:${user.id}`,row.status==='requested'?'درخواست مواد تزریق منتظر تأیید':'مواد تزریق منتظر تحویل',`${row.requestNo} · ${row.materialName}`,'injection-materials',row.createdAt);
  }
  if(user.id==='usr-ghavamzadeh'&&['warehouses','warehouse_user_access','workflow_records','record_operation_details','inventory_catalog','audit_events'].every(table=>tables.has(table))&&
     await canView('warehouse','approve')&&await canView('warehouse:injection')&&await canView('warehouse:injection','approve')&&
     await d1.prepare(`SELECT w.id FROM warehouses w WHERE w.code='WH-RAW' AND w.is_active=1 AND ${warehouseScope}`).bind(...scopeArgs).first()) {
    const rows=await d1.prepare(`SELECT r.id,r.materialName,r.reportedBy,r.reportedAt,n.is_read AS isRead,n.read_at AS readAt
      FROM (${pendingInjectionReturnsSql()}) r
      LEFT JOIN user_notifications n ON n.user_id=? AND n.target_view='injection-materials' AND n.dedupe_key='injection-material:return:'||r.id||':'||?
      WHERE r.reporterId=?`).bind(user.id,user.id,INJECTION_EXECUTOR_ID).all();
    for(const row of rows.results){
      const key=`injection-material:return:${row.id}:${user.id}`;
      notices.push({id:`ASSIGNMENT:${key}`,dedupeKey:key,title:'برگشت مواد تزریق منتظر تأیید',detail:`${row.materialName} · ${row.reportedBy}`,
        targetView:'injection-materials',targetRecordId:row.id,targetRecordType:'',isRead:row.isRead??0,readAt:row.readAt??'',createdAt:row.reportedAt,requestKey:key});
    }
  }
  return notices.filter(notice=>!miladNotificationMuted(user.id,notice));
}
