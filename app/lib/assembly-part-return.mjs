import {activeCleanroomCustody} from './cleanroom-custody.mjs';
import {reservationStock} from './production-supply.mjs';
import {actualDateError} from './factory-integrity.mjs';
import {compareExactQuantity,exactQuantityDifference,exactQuantitySum} from './purchase-receipts.mjs';
import {exactTransferBalance} from './warehouse-transfer-exact.mjs';
import {STAPLER_WIP_ITEMS} from './stapler-pilot.mjs';
export class AssemblyPartReturnError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(message,status=400)=>{throw new AssemblyPartReturnError(message,status);};
const all=async(db,q,...args)=>(await db.prepare(q).bind(...args).all()).results;
const kind='assembly_part_return';
const sourceQuery=`SELECT i.*,c.code AS catalogCode,c.base_unit AS catalogUnit,c.is_active AS catalogActive,c.category AS catalogCategory,
 (SELECT count(*) FROM inventory_catalog peer WHERE upper(peer.code)=upper(c.code) AND peer.is_active=1) AS codeCount,
 EXISTS(SELECT 1 FROM products p WHERE upper(p.code)=upper(c.code)) AS productIdentity,
 EXISTS(SELECT 1 FROM assembly_flow_entities e WHERE e.catalog_id=c.id AND e.kind<>'raw') AS intermediateIdentity,
 EXISTS(SELECT 1 FROM assembly_flow_entities e WHERE e.catalog_id=c.id AND e.kind='raw') AS rawIdentity,
 EXISTS(SELECT 1 FROM bom_lines b JOIN bom_revisions r ON r.id=b.bom_revision_id WHERE b.catalog_item_id=c.id AND r.status='active') AS bomInput,
 COALESCE((SELECT e.kind FROM assembly_flow_stock_entities link JOIN assembly_flow_entities e ON e.version_id=link.version_id AND e.entity_key=link.entity_key WHERE link.item_id=i.id),'') AS flowKind
 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id
 WHERE w.code='WH-ASSEMBLY' AND w.is_active=1`;
const confirmedPart=s=>Boolean(s.catalog_item_id&&s.catalogCode&&s.catalogActive&&s.codeCount===1&&s.item_name&&s.unit===s.catalogUnit&&!s.productIdentity&&!s.intermediateIdentity&&!STAPLER_WIP_ITEMS.some(([code])=>code===s.catalogCode)&&!['assembly_module','WIP استپلر 60P'].includes(s.item_category)&&!/میان[\s‌]?ساخت|WIP|محصول\s*نهایی/i.test(s.catalogCategory||'')&&!s.id.startsWith('ASMOUT-')&&(!s.flowKind||s.flowKind==='raw')&&(s.rawIdentity||s.bomInput));
const snapshotFields=['id','warehouse_id','catalog_item_id','item_name','unit','lot_number','item_category','supplier','current_qty'];
const itemGuard=(db,item)=>db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE ${snapshotFields.map(k=>k+' IS ?').join(' AND ')}) THEN 1 ELSE json('ASSEMBLY_RETURN_CONFLICT') END`).bind(...snapshotFields.map(k=>item[k]));
export async function attachAssemblyPartReturns(db,lines){
 if(!lines.length)return lines;
 const installed=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='warehouse_transfers'").first();
 const returns=installed?await all(db,"SELECT json_extract(t.notes,'$.lineId') lineId,t.quantity FROM warehouse_transfers t JOIN cleanroom_material_request_lines l ON t.item_id='CRASM-'||l.id JOIN cleanroom_material_requests r ON r.id=l.request_id AND r.cleanroom_warehouse_id=t.target_warehouse_id WHERE t.status='received' AND json_valid(t.notes) AND json_extract(t.notes,'$.kind')=? AND json_extract(t.notes,'$.lineId')=l.id AND l.id IN(SELECT value FROM json_each(?)) ORDER BY t.id",kind,JSON.stringify(lines.map(l=>l.id))):[];
 return lines.map(line=>{const returned=exactQuantitySum(returns.filter(r=>r.lineId===line.id).map(r=>r.quantity)),remaining=exactQuantityDifference(exactQuantityDifference(line.deliveredQty,line.consumedQty||0),returned);return{...line,returnedQty:Number(returned),remainingQty:Number(remaining)};});
}
async function linkedDelivery(db,source){
 if(!source.id.startsWith('CRASM-'))return null;
 const line=await db.prepare(`SELECT l.*,r.cleanroom_warehouse_id,r.request_no FROM cleanroom_material_request_lines l JOIN cleanroom_material_requests r ON r.id=l.request_id WHERE l.id=?`).bind(source.id.slice(6)).first();
 if(!line||line.delivered_qty<=0||line.item_name!==source.item_name||line.unit!==source.unit||line.lot_number!==source.lot_number)fail('منشأ تحویل این قطعهٔ مونتاژ روشن نیست؛ ابتدا سابقه را بررسی کنید.',409);
 const returnQuery="SELECT COALESCE(json_group_array(json_object('id',id,'quantity',quantity)),'[]') value FROM (SELECT id,quantity FROM warehouse_transfers WHERE item_id=? AND status='received' AND json_valid(notes) AND json_extract(notes,'$.kind')=? ORDER BY id)",returnSnapshot=(await db.prepare(returnQuery).bind(source.id,kind).first()).value,returns=JSON.parse(returnSnapshot),returned=exactQuantitySum(returns.map(r=>r.quantity));
 return{line,returnQuery,returnSnapshot,returned,remaining:exactQuantityDifference(line.delivered_qty,returned)};
}
// Match reservationStock's allocation/legacy FIFO budget, keeping the original
// decimal quantities throughout. Do not change the shared production planner.
async function exactFreeQuantities(db,stocks){
 const allocated=await all(db,"SELECT r.quantity,r.fulfilled_qty,a.item_id,a.unit FROM stock_reservations r JOIN production_stock_allocations a ON a.reservation_id=r.id WHERE r.status='active'"),legacy=await all(db,"SELECT * FROM stock_reservations r WHERE r.status='active' AND NOT EXISTS(SELECT 1 FROM production_stock_allocations a WHERE a.reservation_id=r.id)");
 const remaining=r=>{if(![r.quantity,r.fulfilled_qty].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0))fail('مقادیر رزرو قطعه معتبر نیست؛ موجودی آزاد قابل تشخیص نیست.',409);const n=exactQuantityDifference(r.quantity,r.fulfilled_qty);return compareExactQuantity(n,0)>0?n:'0';};
 const pending=new Map();for(const r of legacy){const key=r.warehouse_id+'|'+(r.catalog_item_id||r.item_name);pending.set(key,exactQuantitySum([pending.get(key)||'0',remaining(r)]));}
 const result=new Map();for(const stock of stocks){const holds=allocated.filter(r=>r.item_id===stock.id);if(holds.some(r=>r.unit!==stock.unit))fail('واحد رزرو و موجودی قطعه تطابق ندارد.',409);const held=exactQuantitySum(holds.map(remaining)),free=exactQuantityDifference(stock.current_qty,held),key=stock.warehouse_id+'|'+(stock.catalog_item_id||stock.item_name),old=pending.get(key)||'0',capacity=compareExactQuantity(free,0)>0?free:'0',used=compareExactQuantity(capacity,old)<0?capacity:old;pending.set(key,exactQuantityDifference(old,used));result.set(stock.id,exactQuantityDifference(capacity,used));}return result;
}
async function sourceCapacity(db,source,stocks){
 if(!confirmedPart(source)||!Number.isFinite(source.current_qty)||source.current_qty<=0)return null;
 const stock=stocks.find(s=>s.id===source.id);if(!stock||!Number.isFinite(stock.available))return null;
 const free=stocks.exactFree?.get(source.id)??(await exactFreeQuantities(db,stocks)).get(source.id);if(!free||compareExactQuantity(free,0)<=0)return null;
 const linked=await linkedDelivery(db,source),availableText=linked&&compareExactQuantity(linked.remaining,free)<0?linked.remaining:free;return{source,linked,availableText,available:Number(availableText)};
}
export async function assemblyPartReturnData(db,user,{search='',cursor=''}={}){
 const cleanroom=await activeCleanroomCustody(db);if(!cleanroom||cleanroom.keeperUserId!==user.id)fail('برگشت قطعه فقط برای مسئول فعال انبار کلین‌روم مجاز است.',403);
 const stocks=await reservationStock(db);stocks.exactFree=await exactFreeQuantities(db,stocks);const query=String(search).trim().slice(0,200),values=[String(cursor),query,query,query,query];
 const rows=await all(db,sourceQuery+" AND i.id>? AND (?='' OR i.item_name LIKE '%'||?||'%' OR c.code LIKE '%'||?||'%' OR i.lot_number LIKE '%'||?||'%') ORDER BY i.id LIMIT 101",...values),sources=[];
 for(const row of rows.slice(0,100)){let capacity;try{capacity=await sourceCapacity(db,row,stocks);}catch(e){if(e instanceof AssemblyPartReturnError)continue;throw e;}if(capacity?.available>0)sources.push({id:row.id,itemName:row.item_name,catalogCode:row.catalogCode,unit:row.unit,lotNumber:row.lot_number,supplier:row.supplier,availableQty:capacity.available,requestId:capacity.linked?.line.request_id||'',lineId:capacity.linked?.line.id||''});}
 const transfers=await all(db,"SELECT id,transfer_no AS transferNo,item_name AS itemName,unit,quantity,lot_number AS lotNumber,received_by_name AS actorName,notes FROM warehouse_transfers WHERE target_warehouse_id=? AND status='received' AND json_valid(notes) AND json_extract(notes,'$.kind')=? ORDER BY received_at DESC,id DESC LIMIT 50",cleanroom.id,kind);
 return{sources,nextCursor:rows.length>100?rows[99].id:null,history:transfers.map(r=>{const d=JSON.parse(r.notes);return{...r,notes:undefined,returnDate:d.returnDate,reason:d.reason};})};
}
export async function returnAssemblyPart(db,user,input,commit){
 const cleanroom=await activeCleanroomCustody(db);if(!cleanroom||cleanroom.keeperUserId!==user.id)fail('برگشت قطعه فقط برای مسئول فعال انبار کلین‌روم مجاز است.',403);
 const revision=await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first();if(!revision)fail('مرجع کنترل موجودی آماده نیست؛ ثبت انجام نشد.',409);
 const source=await db.prepare(sourceQuery+' AND i.id=?').bind(String(input.sourceItemId||'')).first();if(!source||!confirmedPart(source))fail('قطعهٔ عملیاتی با هویت و واحد روشن را از موجودی مونتاژ انتخاب کنید.');
 const date=String(input.returnDate||'').trim(),dateError=actualDateError(date),reason=String(input.reason||'').trim();if(dateError)fail(dateError);if(reason.length<5||reason.length>1000)fail('علت برگشت باید بین ۵ تا ۱۰۰۰ نویسه باشد.');
 const raw=input.quantity;if(!['number','string'].includes(typeof raw)||!String(raw).trim()||!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(String(raw).trim()))fail('مقدار برگشت باید عدد مثبت باشد.');
 const quantity=Number(raw),spelling=String(raw).trim().replace(/^\+/,'').replace(/^\./,'0.').replace(/\.(?=e|$)/i,'.0');
 if(!Number.isFinite(quantity)||quantity<=0||quantity>Number.MAX_SAFE_INTEGER||compareExactQuantity(spelling,quantity)!==0||(['عدد','کارتن','بسته','ست'].includes(source.unit)&&!Number.isSafeInteger(quantity)))fail('تعداد برگشت با واحد قطعه معتبر نیست؛ برای واحد شمارشی عدد صحیح وارد کنید.');
 const capacity=await sourceCapacity(db,source,await reservationStock(db));if(!capacity||compareExactQuantity(quantity,capacity.availableText)>0)fail('مقدار برگشت بیشتر از موجودی آزاد همان قطعه و Lot در مونتاژ است؛ رزرو و مصرف قبلی حفظ می‌شوند.',409);
 const linked=capacity.linked;
 if(linked&&linked.line.cleanroom_warehouse_id!==cleanroom.id)fail('انبار منشأ تحویل با انبار فعال یکسان نیست.',409);
 const targets=linked?[await db.prepare('SELECT * FROM inventory_items WHERE id=? AND warehouse_id=?').bind(linked.line.inventory_item_id,cleanroom.id).first()].filter(Boolean):await all(db,'SELECT * FROM inventory_items WHERE warehouse_id=? AND catalog_item_id=? AND item_name=? AND unit=? AND lot_number=?',cleanroom.id,source.catalog_item_id,source.item_name,source.unit,source.lot_number);
 if(targets.length>1)fail('بیش از یک موجودی مقصد با همین هویت وجود دارد؛ پیش از برگشت بررسی کنید.',409);
 const target=targets[0];if(linked&&!target)fail('موجودی منشأ تحویل پیدا نشد؛ مقصد فرضی ساخته نشد.',409);
 if(target&&(target.catalog_item_id!==source.catalog_item_id||target.item_name!==source.item_name||target.unit!==source.unit||target.lot_number!==source.lot_number))fail('هویت، واحد یا Lot مقصد با قطعهٔ مونتاژ تطابق ندارد.',409);
 const id='CRRET-'+crypto.randomUUID(),transferNo='RET-'+crypto.randomUUID(),targetId=target?.id||'RETSTOCK-'+crypto.randomUUID(),sourceBalance=exactTransferBalance(db,source.id,source.warehouse_id,source.current_qty,-quantity),targetBalance=target?exactTransferBalance(db,target.id,target.warehouse_id,target.current_qty,quantity):null;
 const detail={kind,sourceItemId:source.id,targetItemId:targetId,requestId:linked?.line.request_id||'',lineId:linked?.line.id||'',catalogItemId:source.catalog_item_id,returnDate:date,reason};
 const statements=[db.prepare("SELECT CASE WHEN (SELECT revision FROM production_supply_revision WHERE id=1)=? AND EXISTS(SELECT 1 FROM warehouses w JOIN factory_users u ON u.id=w.keeper_user_id AND u.is_active=1 WHERE w.id=? AND w.code='WH-CLEAN' AND w.is_active=1 AND w.keeper_user_id=?) AND EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='WH-ASSEMBLY' AND is_active=1) AND EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND base_unit=? AND is_active=1) AND (SELECT count(*) FROM inventory_catalog WHERE upper(code)=upper(?) AND is_active=1)=1 THEN 1 ELSE json('ASSEMBLY_RETURN_CONFLICT') END").bind(revision.revision,cleanroom.id,user.id,source.warehouse_id,source.catalog_item_id,source.catalogCode,source.unit,source.catalogCode),itemGuard(db,source),sourceBalance.guard];
 // Snapshot classification as well as quantities. Updating a BOM/route or
 // declaring a catalog code to be a product cannot convert WIP into a part.
 statements.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM (${sourceQuery} AND i.id=?) x WHERE x.productIdentity=? AND x.intermediateIdentity=? AND x.rawIdentity=? AND x.bomInput=? AND x.flowKind=?) THEN 1 ELSE json('ASSEMBLY_RETURN_CONFLICT') END`).bind(source.id,source.productIdentity,source.intermediateIdentity,source.rawIdentity,source.bomInput,source.flowKind));
 if(linked){const l=linked.line;statements.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_request_lines WHERE id=? AND request_id=? AND delivered_qty=? AND inventory_item_id=? AND unit=? AND lot_number=?) AND (${linked.returnQuery})=? THEN 1 ELSE json('ASSEMBLY_RETURN_CONFLICT') END`).bind(l.id,l.request_id,l.delivered_qty,l.inventory_item_id,l.unit,l.lot_number,source.id,kind,linked.returnSnapshot));}
 if(target)statements.push(itemGuard(db,target),targetBalance.guard);else statements.push(db.prepare('SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM inventory_items WHERE warehouse_id=? AND catalog_item_id=? AND item_name=? AND unit=? AND lot_number=?) THEN 1 ELSE json(\'ASSEMBLY_RETURN_CONFLICT\') END').bind(cleanroom.id,source.catalog_item_id,source.item_name,source.unit,source.lot_number));
 statements.push(db.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=? AND current_qty=?').bind(sourceBalance.nextQuantity,date,source.id,source.current_qty));
 if(target)statements.push(db.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=? AND current_qty=?').bind(targetBalance.nextQuantity,date,target.id,target.current_qty));else statements.push(db.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,item_category,unit,supplier,lot_number,current_qty,last_movement_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(targetId,cleanroom.id,source.catalog_item_id,source.item_name,source.item_category,source.unit,source.supplier,source.lot_number,quantity,date));
 statements.push(db.prepare("INSERT INTO warehouse_transfers(id,transfer_no,status,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,supplier,notes,requested_by_user_id,requested_by_name,dispatched_by_user_id,dispatched_by_name,received_by_user_id,received_by_name,dispatched_at,received_at) VALUES(?,?,'received',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").bind(id,transferNo,source.warehouse_id,cleanroom.id,source.id,source.item_name,source.unit,quantity,source.lot_number,source.supplier,JSON.stringify(detail),user.id,user.displayName,user.id,user.displayName,user.id,user.displayName));
 for(const [type,warehouse,item]of [['out',source.warehouse_id,source.id],['in',cleanroom.id,targetId]])statements.push(db.prepare('INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind('MOV-'+crypto.randomUUID(),type,warehouse,item,source.item_name,source.unit,quantity,source.lot_number,date,transferNo,'برگشت قطعه از مونتاژ به کلین‌روم؛ '+reason,user.id,user.displayName));
 statements.push(db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'inventory','return_assembly_part','warehouse_transfer',?,'برگشت اتمی قطعه از مونتاژ به کلین‌روم',?,?,?,?)").bind(crypto.randomUUID(),id,JSON.stringify({source,target:target||null}),JSON.stringify({...detail,quantity,transferNo,sourceAfter:sourceBalance.nextQuantity,targetAfter:targetBalance?.nextQuantity??quantity}),user.id,user.displayName));
 if(linked)statements.push(db.prepare("INSERT INTO cleanroom_material_request_history(id,request_id,action,detail,created_by_user_id,created_by_name) VALUES(?,?,'part_return',?,?,?)").bind('CRH-'+crypto.randomUUID(),linked.line.request_id,`${source.item_name} · ${quantity} ${source.unit} · Lot ${source.lot_number||'بدون Lot'} · ${transferNo} · ${reason}`,user.id,user.displayName));
 await commit(statements,{id});return id;
}
