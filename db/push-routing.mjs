import {workbenchTarget} from '../app/lib/workbench-navigation.mjs';
export async function routePushNotice(db,user,n,can,{executorId='usr-arefnia',ncrOwner=false,globalWarehouse=false}={}){
 const id=String(n.targetRecordId||''),view=String(n.targetView||''),key=String(n.dedupeKey||n.requestKey||n.id||'');if(!id||!key||!await can(view))return null;
 let category='action',current=false;
 const one=(sql,...args)=>db.prepare(sql).bind(...args).first();
 if(view==='purchase'){
  const row=await one('SELECT status FROM purchase_requests WHERE id=?',id);if(!row)return null;
  if(key.startsWith('purchase-approve-')){current=user.id==='usr-milad-zamani'&&row.status==='pending'&&await can(view,'approve');category='approval';}
  else if(key.startsWith('purchase-buy-'))current=user.id==='usr-saghian'&&row.status==='approved'&&await can(view,'record');
  else if(key.startsWith('purchase-receive-')){current=user.id==='usr-ghavamzadeh'&&row.status==='purchased'&&await can(view,'record');category='purchase';}
 }else if(view==='nonconformities'){
  const row=await one('SELECT status,assigned_to_user_id FROM quality_nonconformities WHERE id=?',id);category='ncr';
  current=!!row&&(row.status==='rework_assigned'&&row.assigned_to_user_id===user.id||row.status==='awaiting_disposition'&&ncrOwner)&&await can(view,'record');
 }else if(view==='injection-plan'){
  const row=await one('SELECT status FROM injection_weekly_plans WHERE id=?',id);
  if(user.id==='usr-yazdan'){current=!!row&&['pending_approval','announced'].includes(row.status)&&await can(view,'approve');category='approval';}
  else current=user.id===executorId&&row?.status==='approved'&&await can(view,'record');
 }else if(view==='work-orders'){
  current=!!await one("SELECT id FROM production_orders WHERE id=? AND status='released' AND responsible_name=?",id,user.displayName)&&await can('forms','record');
 }else if(view==='cleanroom-requests'||view==='injection-materials'){
  const material=view==='injection-materials',scope=material?'warehouse:injection':view;
  if(!await can(scope,'approve'))return null;
  const join=material?'JOIN inventory_items i ON i.id=r.material_item_id JOIN warehouses w ON w.id=i.warehouse_id':'JOIN warehouses w ON w.id=r.cleanroom_warehouse_id';
  current=!!await one(`SELECT r.id FROM ${material?'injection_material_requests':'cleanroom_material_requests'} r ${join}
   WHERE r.id=? AND r.status IN (${material?"'requested','approved'":"'requested','partially_delivered'"}) AND w.is_active=1
   AND (w.keeper_user_id=? OR ?=1 OR EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1 AND a.can_approve=1))`,id,user.id,Number(globalWarehouse),user.id);
 }else if(view==='transfer'){
  const quality=key.startsWith('quality-');if(quality&&key.startsWith('quality-review-')&&user.id==='usr-milad-zamani')return null;
  if(!await can('transfer','approve'))return null;
  const scope=`(w.keeper_user_id=? OR ?=1 OR EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1 AND a.can_approve=1))`;
  if(quality&&key.startsWith('quality-review-'))current=await can('qc-inspections','approve')&&!!await one("SELECT id FROM quality_releases WHERE id=? AND status='pending_qc'",id);
  else if(quality&&key.startsWith('quality-receive-'))current=!!await one(`SELECT q.id FROM quality_releases q JOIN warehouses w ON w.id=q.target_warehouse_id WHERE q.id=? AND q.status='qc_approved' AND w.is_active=1 AND ${scope}`,id,user.id,Number(globalWarehouse),user.id);
  else if(key.startsWith('transfer-requested-')||key.startsWith('transfer-dispatched-')){const incoming=key.startsWith('transfer-dispatched-');current=!!await one(`SELECT t.id FROM warehouse_transfers t JOIN warehouses w ON w.id=t.${incoming?'target':'source'}_warehouse_id WHERE t.id=? AND t.status=? AND w.is_active=1 ${incoming?"AND t.qc_status IN ('approved','not_required')":''} AND ${scope}`,id,incoming?'dispatched':'requested',user.id,Number(globalWarehouse),user.id);}
  else if(key.startsWith('transfer-quality-'))current=await can('qc-inspections','approve')&&!!await one("SELECT id FROM warehouse_transfers WHERE id=? AND status='dispatched' AND qc_status='pending'",id);
 }
 if(!current)return null;
 return{key,category,target:workbenchTarget({id,targetView:view,targetRecordType:n.targetRecordType||'',section:view==='injection-plan'?(category==='approval'?'approval':'schedule'):''})};
}
