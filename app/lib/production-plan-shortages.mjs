import {supplyForOrder,createSupplyReadCache} from './production-supply.mjs';
import {summarizeSupply} from './production-supply-summary.mjs';
export {planDeadline} from './production-plan-deadline.mjs';
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const schemaFailure=error=>error instanceof Error&&/no such table|no such column/i.test(error.message);

// Separate, read-only all-active-warehouse projection. The operational reservation
// and consumption defaults remain unchanged in production-supply.
export async function readProductionPlanShortages(db){
 const cache=createSupplyReadCache();
 const plans=await all(db,`SELECT id,plan_code planCode,product_id productId,product_name productName,bom_revision_id bomRevisionId,bom_revision_no bomRevisionNo,target_count targetCount,due_date dueDate FROM production_plans WHERE status='active' ORDER BY created_at,id`);
 const orders=await all(db,`SELECT o.id,o.order_code orderCode,o.plan_id planId,o.target_count targetCount,o.status,
  COALESCE((SELECT SUM(w.total_count) FROM workflow_records w WHERE w.form_type='production' AND w.result<>'cancelled' AND w.work_order_code IN (o.id,o.order_code)),0) produced
  FROM production_orders o WHERE o.status<>'cancelled' ORDER BY o.created_at,o.id`);
 const byPlan=new Map(plans.map(p=>[p.id,{plan:p,parts:[],issues:[]}])),virtualUsed=new Map();let sharedUnsafe=false;
 async function append(value,monthlyDemand=false){
  const p=await supplyForOrder(db,value,{stockScope:'all-active',virtualUsed,monthlyDemand,cache});
  // Identical netting to the issued-order projection: own reservations are already
  // excluded from everyone else's free balance; free stock is assigned only once.
  // ownReserved comes from the same stock snapshot already loaded inside supplyForOrder.
  for(const a of p.allocations){const own=Number(p.ownReservedByItemId?.get(a.itemId)||0);virtualUsed.set(a.itemId,(virtualUsed.get(a.itemId)||0)+Math.max(0,a.quantity-own));}
  const selected=byPlan.get(p.planId);if(selected){selected.parts.push(p);selected.issues.push(...p.issues);}return p;
 }
 for(const order of orders.filter(o=>o.status==='released')){
  try{const p=await append(order.id);if(!p.complete)sharedUnsafe=true;}catch(error){if(schemaFailure(error))throw error;sharedUnsafe=true;byPlan.get(order.planId)?.issues.push({reason:'مرجع دقیق BOM یا محاسبهٔ نیاز یکی از دستورهای برنامه معتبر نیست.'});}
 }
 for(const {plan,issues} of byPlan.values()){
  const own=orders.filter(o=>o.planId===plan.id),target=Number(plan.targetCount);
  if(!Number.isSafeInteger(target)||target<0||own.some(o=>!Number.isSafeInteger(Number(o.targetCount))||Number(o.targetCount)<0)){issues.push({reason:'هدف برنامه یا تعداد یکی از دستورهای آن معتبر نیست.'});continue;}
  if(own.reduce((n,o)=>n+Number(o.targetCount),0)>target)issues.push({reason:'جمع تعداد دستورهای قبلی از هدف برنامه بیشتر است؛ نیاز قطعی برنامه باید بررسی شود.'});
  if(own.some(o=>o.status!=='released'&&Number(o.produced)<Number(o.targetCount)))issues.push({reason:'دستور بسته‌شده دارای ماندهٔ تولید است؛ نیاز باقیماندهٔ برنامه قطعی نیست.'});
  const orphan=await db.prepare(`SELECT 1 FROM workflow_records w WHERE w.plan_id=? AND w.form_type='production' AND w.result<>'cancelled' AND NOT EXISTS(SELECT 1 FROM production_orders o WHERE o.plan_id=? AND o.status<>'cancelled' AND w.work_order_code IN (o.id,o.order_code)) LIMIT 1`).bind(plan.id,plan.id).first();
  if(orphan)issues.push({reason:'تولید متصل به برنامه، بدون مرجع قطعی دستور وجود دارد؛ نیاز باقیمانده نامشخص است.'});
  const unissued=Math.max(0,target-own.reduce((n,o)=>n+Number(o.targetCount),0));if(!unissued)continue;
  const revision=plan.bomRevisionId?await db.prepare('SELECT id,product_id productId,revision_no revisionNo FROM bom_revisions WHERE id=?').bind(plan.bomRevisionId).first():null;
  if(!revision||Number(revision.revisionNo)!==Number(plan.bomRevisionNo)||(plan.productId&&revision.productId!==plan.productId)){issues.push({reason:'برای بخش ابلاغ‌نشدهٔ برنامه، نسخهٔ دقیق BOM ثبت نشده یا معتبر نیست.'});continue;}
  if(orphan)continue;
  // This is the existing monthly-plan identity, never a new production order.
  // Only independent, documented pre-production is eligible for unissued demand.
  try{await append({...plan,targetCount:unissued,orderCode:plan.planCode,planId:plan.id,status:'active'},true);}catch(error){if(schemaFailure(error))throw error;issues.push({reason:'محاسبهٔ نیاز بخش ابلاغ‌نشده با مرجع BOM برنامه کامل نشد.'});}
 }
 if([...byPlan.values()].some(value=>value.issues.length))sharedUnsafe=true;
 if(sharedUnsafe)for(const value of byPlan.values())value.issues.push({reason:'منبع بخشی از تقاضای رقیب قطعی نیست؛ پوشش مشترک موجودی نامشخص است.'});
 return {plans:[...byPlan.values()].map(({plan,parts,issues})=>({planId:plan.id,complete:issues.length===0,issues,
  sources:parts.map(p=>({id:p.id,bomRevisionId:p.bomRevisionId,bomRevisionNo:p.bomRevisionNo})),
  lines:summarizeSupply(parts).map(l=>({catalogItemId:l.catalogItemId,itemCode:l.itemCode,itemName:l.itemName,unit:l.unit,required:l.required,moduleOffset:l.moduleOffset,stock:l.stock,reserved:l.reserved,allocated:l.allocated,shortage:l.shortage}))})),basis:'exact-bom-all-active-warehouses-and-documentary-preproduction'};
}
