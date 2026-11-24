import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import {actualDateError,productionDateKey} from './factory-integrity.mjs';
const fail=m=>{throw Error(m);};
const pressedBatch=`FROM module_records m
 JOIN assembly_record_routes r ON r.record_id=m.id AND ${activeModuleRecordSql('m.id')}
 JOIN assembly_flow_entities e ON e.version_id=r.version_id AND e.entity_key=r.entity_key
 JOIN inventory_items i ON i.id='ASMOUT-'||m.id
 JOIN assembly_flow_stock_entities s ON s.item_id=i.id AND s.version_id=r.version_id AND s.entity_key=r.entity_key
 JOIN warehouses wh ON wh.id=i.warehouse_id AND wh.code='WH-ASSEMBLY' AND wh.is_active=1
 WHERE e.family='clips' AND e.kind='module' AND e.entity_key='clips:'||e.name AND e.name=m.module_name
 AND (m.product_name,m.module_name) IN (('هموکلیپس Large','ماژول پرس لارج'),('هموکلیپس Medium','ماژول پرس مدیوم'),('هموکلیپس XLarge','ماژول پرس ایکس لارج'))`;
export async function clipWashBatches(db){
 if(!await db.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_module_washes'").first())return [];
 return (await db.prepare(`SELECT i.id,m.product_name AS productName,m.module_name AS moduleName,m.work_date AS workDate,m.healthy_count AS quantity,i.lot_number AS lotNumber ${pressedBatch} AND m.healthy_count>0 AND i.current_qty=m.healthy_count AND NOT EXISTS(SELECT 1 FROM assembly_module_washes w WHERE w.item_id=i.id) ORDER BY m.work_date,m.id`).all()).results;
}
export async function washClipModule(db,input,user){
 if(!['usr-milad-zamani','usr-yazdan','usr-azizi'].includes(user?.id))fail('دسترسی ثبت شست‌وشوی ماژول ندارید.');
 if(!input||typeof input.id!=='string'||!input.id||input.id.length>100||typeof input.itemId!=='string'||!input.itemId||![input.good,input.scrap].every(n=>Number.isSafeInteger(n)&&n>=0)||input.good+input.scrap<=0||actualDateError(input.workDate)||typeof input.reason!=='string'||input.reason.trim().length<5||input.reason.length>2000)fail('اطلاعات شست‌وشوی ماژول معتبر نیست.');
 const saved=await db.prepare('SELECT * FROM assembly_module_washes WHERE id=?').bind(input.id).first();const match=w=>w&&w.item_id===input.itemId&&w.good===input.good&&w.scrap===input.scrap&&w.actor_id===user.id&&w.work_date===input.workDate&&w.reason===input.reason.trim();if(saved){if(!match(saved))fail('شناسه شست‌وشو با اطلاعات دیگری ثبت شده است.');return{replayed:true};}
 const source=await db.prepare(`SELECT i.*,m.product_name,m.module_name,m.work_date,m.healthy_count,r.version_id,r.entity_key ${pressedBatch} AND i.id=?`).bind(input.itemId).first();if(!source||source.unit!=='عدد'||source.current_qty!==source.healthy_count||input.good+input.scrap!==source.healthy_count||productionDateKey(input.workDate)<productionDateKey(source.work_date))fail('منبع یا تعداد شست‌وشو معتبر نیست؛ کل بچ پرس‌شده را تعیین تکلیف کنید.');
 const ss=[db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 ${pressedBatch} AND i.id=? AND i.current_qty=? AND m.healthy_count=? AND m.product_name=? AND m.module_name=? AND m.work_date=? AND r.version_id=? AND r.entity_key=?) THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`).bind(source.id,source.healthy_count,source.healthy_count,source.product_name,source.module_name,source.work_date,source.version_id,source.entity_key),db.prepare('INSERT INTO assembly_module_washes(id,item_id,source_quantity,good,scrap,source_product,source_module,source_work_date,work_date,reason,actor_id,actor_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(input.id,source.id,source.healthy_count,input.good,input.scrap,source.product_name,source.module_name,source.work_date,input.workDate,input.reason.trim(),user.id,user.displayName)];
 if(input.scrap)ss.push(db.prepare('UPDATE inventory_items SET current_qty=current_qty-?,last_movement_at=? WHERE id=? AND current_qty=?').bind(input.scrap,input.workDate,source.id,source.healthy_count),db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'processing_scrap',?,?,?,'عدد',?,?,?,?,?,?,?)`).bind('ASMW-'+input.id,source.warehouse_id,source.id,source.item_name,-input.scrap,source.lot_number,input.workDate,input.id,'ضایعات شست‌وشوی کلیپس پرس‌شده؛ '+input.reason.trim(),user.id,user.displayName));
 try{await db.batch(ss);}catch {if(match(await db.prepare('SELECT * FROM assembly_module_washes WHERE id=?').bind(input.id).first()))return{replayed:true};fail('بچ شست‌وشو هم‌زمان تغییر کرده است؛ تازه‌سازی کنید.');}return{replayed:false};
}
