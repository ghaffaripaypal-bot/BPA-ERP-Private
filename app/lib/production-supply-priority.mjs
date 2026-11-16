import {productionDateKey} from './factory-integrity.mjs';

const schema = `CREATE TABLE IF NOT EXISTS production_supply_priorities (
 order_id TEXT PRIMARY KEY NOT NULL REFERENCES production_orders(id),
 manual_priority INTEGER CHECK(manual_priority IS NULL OR manual_priority BETWEEN 1 AND 1000000),
 revision INTEGER NOT NULL CHECK(revision > 0)
)`;

export async function productionSupplyQueue(db) {
 const installed=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='production_supply_priorities'").first();
 const fields=installed?'r.manual_priority AS manualPriority, COALESCE(r.revision,0) AS priorityRevision':'NULL AS manualPriority, 0 AS priorityRevision';
 const join=installed?'LEFT JOIN production_supply_priorities r ON r.order_id=o.id':'';
 const {results}=await db.prepare(`SELECT o.id,o.created_at AS createdAt,p.due_date AS dueDate,${fields}
   FROM production_orders o LEFT JOIN production_plans p ON p.id=o.plan_id ${join} WHERE o.status='released'`).all();
 return results.map(row=>({...row,dueDate:productionDateKey(row.dueDate)})).sort((a,b)=>
  (a.manualPriority??Number.MAX_SAFE_INTEGER)-(b.manualPriority??Number.MAX_SAFE_INTEGER)
  || (a.dueDate||'9999/99/99').localeCompare(b.dueDate||'9999/99/99')
  || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export async function setProductionSupplyPriority(db,user,{orderId,priority,expectedRevision}) {
 const conflict=()=>Object.assign(Error('اولویت یا وضعیت دستور هم‌زمان تغییر کرد. فهرست را تازه کنید.'),{status:409});
 if(typeof orderId!=='string'||!orderId||!Number.isSafeInteger(expectedRevision)||expectedRevision<0
   ||(priority!==null&&(!Number.isSafeInteger(priority)||priority<1||priority>1000000))){
  throw Object.assign(Error('شماره اولویت باید عدد صحیح بین ۱ و ۱٬۰۰۰٬۰۰۰ یا خالی باشد.'),{status:400});
 }
 await db.prepare(schema).run();
 const before=await db.prepare(`SELECT o.id,r.manual_priority AS manualPriority,COALESCE(r.revision,0) AS priorityRevision
  FROM production_orders o LEFT JOIN production_supply_priorities r ON r.order_id=o.id
  WHERE o.id=? AND o.status='released'`).bind(orderId).first();
 if(!before||before.priorityRevision!==expectedRevision)throw conflict();
 if(before.manualPriority===priority)return {manualPriority:priority,priorityRevision:expectedRevision};
 const after={manualPriority:priority,priorityRevision:expectedRevision+1};
 try{
  await db.batch([
   db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM production_orders WHERE id=? AND status='released')
     AND COALESCE((SELECT revision FROM production_supply_priorities WHERE order_id=?),0)=?
     THEN 1 ELSE json('PRODUCTION_SUPPLY_PRIORITY_CONFLICT') END`).bind(orderId,orderId,expectedRevision),
   db.prepare(`INSERT INTO production_supply_priorities(order_id,manual_priority,revision) VALUES(?,?,?)
     ON CONFLICT(order_id) DO UPDATE SET manual_priority=excluded.manual_priority,revision=excluded.revision`)
     .bind(orderId,priority,after.priorityRevision),
   db.prepare('UPDATE production_supply_revision SET revision=revision+1 WHERE id=1'),
   db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
     VALUES(?,'production','set_supply_priority','production_order',?,?,?,?,?,?)`)
     .bind('AUD-'+crypto.randomUUID(),orderId,'تغییر اولویت پوشش کسری دستور',JSON.stringify(before),JSON.stringify(after),user.id,user.displayName),
  ]);
 }catch(error){
  if(error instanceof Error&&/malformed JSON|PRODUCTION_SUPPLY_PRIORITY_CONFLICT/.test(error.message))throw conflict();
  throw error;
 }
 return after;
}
