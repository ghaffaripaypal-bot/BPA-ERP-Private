export function injectionStageNotices({action,id,partName,executorId=null,creatorId='',eventId=id}) {
  const recipients=action==='submit'?['usr-yazdan']:action==='approve'?[executorId,creatorId]:action==='complete'?[creatorId,'usr-yazdan']:[];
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
      AND NOT EXISTS(SELECT 1 FROM user_notifications WHERE user_id=? AND dedupe_key='production-order:'||production_orders.id||':'||?) ORDER BY julianday(created_at) DESC, id DESC LIMIT 100`).bind(user.displayName,user.id,user.id,user.id).all();
    for(const row of orders.results)add(row.id,`production-order:${row.id}:${user.id}`,'دستور تولید ابلاغ‌شده',`${row.orderCode} · ${row.productName}`,'work-orders',row.createdAt);
  }
  if(tables.has('injection_weekly_plans')&&await canView('injection-plan')) {
    const states=user.id==='usr-yazdan'?['pending_approval','announced']:user.id===executorId?['approved']:[];
    if(states.length) {
      const action=states.includes('approved')?'approve':'submit';
      const rows=await d1.prepare(`SELECT id,part_name as partName,status,created_at as createdAt FROM injection_weekly_plans WHERE status IN (${states.map(()=>'?').join(',')}) AND (batch_id='' OR batch_row_no=1)
        AND NOT EXISTS(SELECT 1 FROM user_notifications WHERE user_id=? AND dedupe_key='injection:'||?||':'||injection_weekly_plans.id||':'||injection_weekly_plans.id||':'||?)
        ORDER BY julianday(created_at) DESC, id DESC LIMIT 100`).bind(...states,user.id,action,user.id).all();
      for(const row of rows.results){const action=states.includes('approved')?'approve':'submit',key=`injection:${action}:${row.id}:${row.id}:${user.id}`;
        add(row.id,key,action==='approve'?'برنامه تزریق آماده اجرا':'برنامه تزریق منتظر تأیید',row.partName,'injection-plan',row.createdAt);
      }
    }
  }
  if(tables.has('quality_nonconformities')&&await canView('nonconformities')) {
    const rows=await d1.prepare(`SELECT id,ncr_no as ncrNo,product_name as productName,created_at as createdAt FROM quality_nonconformities
      WHERE assigned_to_user_id=? AND status='rework_assigned'
      AND NOT EXISTS(SELECT 1 FROM user_notifications WHERE user_id=? AND dedupe_key='ncr-assigned:'||quality_nonconformities.id||':'||?) ORDER BY julianday(created_at) DESC, id DESC LIMIT 100`).bind(user.id,user.id,user.id).all();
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
        ${stage==='dispatched'?"AND t.qc_status IN ('approved','not_required')":''}
        AND NOT EXISTS(SELECT 1 FROM user_notifications n WHERE n.user_id=? AND n.dedupe_key='transfer-'||?||'-'||t.id||'-'||?)
        ORDER BY julianday(t.requested_at) DESC, t.id DESC LIMIT 100`).bind(stage,...scopeArgs,user.id,stage,user.id).all();
      for(const row of rows.results)add(row.id,`transfer-${stage}-${row.id}-${user.id}`,title,`${row.transferNo} · ${row.itemName}`,'transfer',row.createdAt);
    }
    if(await canView('qc-inspections','approve')) {
      const rows=await d1.prepare(`SELECT id,transfer_no as transferNo,item_name as itemName,requested_at as createdAt FROM warehouse_transfers t
        WHERE status='dispatched' AND qc_status='pending'
        AND NOT EXISTS(SELECT 1 FROM user_notifications n WHERE n.user_id=? AND n.dedupe_key='transfer-quality-'||t.id||'-'||?) ORDER BY julianday(requested_at) DESC, id DESC LIMIT 100`).bind(user.id,user.id).all();
      for(const row of rows.results)add(row.id,`transfer-quality-${row.id}-${user.id}`,'حواله منتظر QC',`${row.transferNo} · ${row.itemName}`,'transfer',row.createdAt);
    }
    if(tables.has('quality_releases')) {
      const rows=await d1.prepare(`SELECT q.id,q.release_no as releaseNo,q.item_name as itemName,q.created_at as createdAt FROM quality_releases q
        JOIN warehouses w ON w.id=q.target_warehouse_id WHERE q.status='qc_approved' AND w.is_active=1 AND ${warehouseScope}
        AND NOT EXISTS(SELECT 1 FROM user_notifications n WHERE n.user_id=? AND n.dedupe_key='quality-receive-'||q.id||'-'||?) ORDER BY julianday(q.created_at) DESC, q.id DESC LIMIT 100`).bind(...scopeArgs,user.id,user.id).all();
      for(const row of rows.results)add(row.id,`quality-receive-${row.id}-${user.id}`,'بچ QC شده آماده دریافت',`${row.releaseNo} · ${row.itemName}`,'transfer',row.createdAt);
      // The owner opted out of batch-review reminders, not QC access or other warehouse notices.
      if(user.id!=='usr-milad-zamani'&&await canView('qc-inspections','approve')) {
        const pending=await d1.prepare(`SELECT id,release_no as releaseNo,item_name as itemName,created_at as createdAt FROM quality_releases q WHERE status='pending_qc'
          AND NOT EXISTS(SELECT 1 FROM user_notifications n WHERE n.user_id=? AND n.dedupe_key='quality-review-'||q.id||'-'||?) ORDER BY julianday(created_at) DESC, id DESC LIMIT 100`).bind(user.id,user.id).all();
        for(const row of pending.results)add(row.id,`quality-review-${row.id}-${user.id}`,'بچ منتظر تأیید QC',`${row.releaseNo} · ${row.itemName}`,'transfer',row.createdAt);
      }
    }
  }
  if(tables.has('injection_material_requests')&&tables.has('inventory_items')&&tables.has('warehouses')&&await canView('warehouse:injection')&&await canView('warehouse:injection','approve')) {
    const rows=await d1.prepare(`SELECT r.id,r.request_no as requestNo,r.material_name as materialName,r.status,r.created_at as createdAt FROM injection_material_requests r
      JOIN inventory_items i ON i.id=r.material_item_id JOIN warehouses w ON w.id=i.warehouse_id
      WHERE r.status IN ('requested','approved') AND w.is_active=1 AND ${warehouseScope}
      AND NOT EXISTS(SELECT 1 FROM user_notifications n WHERE n.user_id=? AND n.dedupe_key='injection-material:'||r.status||':'||r.id||':'||?) ORDER BY julianday(r.created_at) DESC, r.id DESC LIMIT 100`).bind(...scopeArgs,user.id,user.id).all();
    for(const row of rows.results)add(row.id,`injection-material:${row.status}:${row.id}:${user.id}`,row.status==='requested'?'درخواست مواد تزریق منتظر تأیید':'مواد تزریق منتظر تحویل',`${row.requestNo} · ${row.materialName}`,'injection-materials',row.createdAt);
  }
  return notices;
}
