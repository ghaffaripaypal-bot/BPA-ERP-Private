import {productionDateKey} from './factory-integrity.mjs';
import {cleanroomMatches} from './cleanroom-matching.mjs';
import {safeBomAmount} from './bom-amount.mjs';
export class CleanroomEditError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(message,status=400)=>{throw new CleanroomEditError(message,status);};
const list=async(db,q,...args)=>(await db.prepare(q).bind(...args).all()).results;
async function snapshot(db,table,order,id){
 const columns=(await list(db,'PRAGMA table_info('+table+')')).map(c=>c.name);
 const query=`SELECT COALESCE(json_group_array(json_object(${columns.flatMap(k=>["'"+k+"'",k]).join(',')})),'[]') value FROM (SELECT * FROM ${table} WHERE request_id=? ORDER BY ${order})`;
 const value=(await db.prepare(query).bind(id).first()).value;return{query,value,rows:JSON.parse(value)};
}
export async function editCleanroomRequest(db,user,input,commit,{allowAll=false,warehouseId=''}={}){
 const id=String(input.requestId||'').trim(),reason=String(input.reason||'').trim(),neededDate=productionDateKey(input.neededDate),notes=String(input.notes||'').trim();
 if(!neededDate||reason.length<5||reason.length>1000||notes.length>5000)fail('تاریخ نیاز، توضیحات و علت ویرایش معتبر را وارد کنید.');
 if(['lines','requestedQty','deliveredQty','quantity','productId','productionOrderId','lotNumber'].some(k=>input[k]!==undefined))fail('ویرایش درخواست، مقدار تحویل یا هویت محصول و Lot را تغییر نمی‌دهد.');
 const before=await db.prepare('SELECT * FROM cleanroom_material_requests WHERE id=?').bind(id).first();if(!before)fail('درخواست پیدا نشد.',404);
 if(!allowAll&&before.requested_by_user_id!==user.id)fail('اجازهٔ ویرایش درخواست کاربر دیگر را ندارید.',403);
 if(before.cleanroom_warehouse_id!==warehouseId)fail('انبار درخواست با انبار فعال یکسان نیست؛ سابقه قابل بازنویسی نیست.',409);
 if(before.status==='cancelled')fail('درخواست لغوشده فقط قابل مشاهده است.',409);
 const lineSnapshot=await snapshot(db,'cleanroom_material_request_lines','id',id),omissionSnapshot=await snapshot(db,'cleanroom_material_request_omissions','line_id',id),lines=lineSnapshot.rows,omissions=omissionSnapshot.rows;
 const revision=Number((await db.prepare('SELECT count(*) n FROM cleanroom_material_request_history WHERE request_id=?').bind(id).first()).n);
 if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision!==revision)fail('درخواست هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);
 const keep=input.keepLineIds,add=input.addInventoryItemIds??[];
 if(!Array.isArray(keep)||!Array.isArray(add)||keep.some(k=>typeof k!=='string')||add.some(k=>typeof k!=='string'||!k)||new Set(keep).size!==keep.length||new Set(add).size!==add.length||add.length>500)fail('فهرست اقلام درخواست معتبر نیست.');
 const omitted=new Set(omissions.map(o=>o.line_id));
 if(keep.some(k=>!lines.some(l=>l.id===k)||omitted.has(k)))fail('ردیف انتخاب‌شده متعلق به اقلام باز این درخواست نیست.');
 const removed=lines.filter(l=>!omitted.has(l.id)&&!keep.includes(l.id));
 if(removed.some(l=>Number(l.delivered_qty)>0))fail('اقلام تحویل‌شده قابل حذف یا تغییر نیستند؛ برگشت قطعه را جداگانه ثبت کنید.',409);
 if(before.status==='delivered'&&(removed.length||add.length))fail('درخواست تکمیل‌شده فقط تاریخ نیاز و توضیحات قابل ویرایش دارد؛ برای اقلام تازه درخواست جدید بسازید.',409);
 if(!keep.length&&!add.length)fail('حداقل یک قلم درخواست باید باقی بماند.');
 const bom=before.bom_revision_id?await list(db,'SELECT b.id,b.bom_revision_id AS bomRevisionId,b.section,b.item_name AS itemName,b.item_code AS itemCode,b.catalog_item_id AS catalogItemId,b.unit,b.quantity,b.notes,p.policy el009LinePolicy FROM bom_lines b LEFT JOIN el009_line_policy p ON p.line_id=b.id WHERE b.bom_revision_id=?',before.bom_revision_id):[];
 const identities=new Set(lines.filter(l=>keep.includes(l.id)&&l.item_code).map(l=>JSON.stringify([l.item_code,l.unit])));
 const added=[],sourceKeys=new Set(lines.filter(l=>keep.includes(l.id)).map(l=>l.bom_line_id||l.inventory_item_id).filter(Boolean));
 for(const itemId of add){
  if(lines.some(l=>keep.includes(l.id)&&(l.bom_line_id===itemId||l.inventory_item_id===itemId)))fail('قلم تکراری است؛ همان ردیف موجود را حفظ کنید.');
  const item=await db.prepare('SELECT i.*,c.code AS catalogCode,c.base_unit AS baseUnit,c.is_active AS catalogActive FROM inventory_items i LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE i.id=? AND i.warehouse_id=?').bind(itemId,warehouseId).first();
  if(!item||Number(item.current_qty)<0)fail('قلم تازه باید از موجودی فعلی کلین‌روم انتخاب شود.');
  if(item.catalogCode){
   const key=JSON.stringify([item.catalogCode,item.unit]);
   if(identities.has(key))fail('این قطعه از قبل در درخواست وجود دارد.');
   identities.add(key);
  }
  const matched=bom.find(b=>cleanroomMatches(b,{itemName:item.item_name,unit:item.unit,catalogCode:item.catalogCode}));
  if(before.bom_revision_id&&!matched)fail('قطعهٔ تازه با BOM همین درخواست تطابق ندارد.');
  const sourceKey=matched?.id||item.id;if(sourceKeys.has(sourceKey))fail('قطعهٔ تکراری متعلق به همان ردیف منبع است؛ یک ردیف را انتخاب کنید.');sourceKeys.add(sourceKey);
  const amount=matched?safeBomAmount({...matched,productName:before.product_name},[{id:item.catalog_item_id,code:item.catalogCode,baseUnit:item.unit}]):null;
  if(amount&&!amount.valid)fail('مقدار یا واحد ردیف BOM معتبر نیست؛ ویرایش ثبت نشد.',422);
  added.push({item,matched,quantity:amount?.amount||0});
 }
 // Compare complete preflight snapshots; a simultaneous delivery, omission or
 // metadata revision cannot be erased by this inventory-free edit.
 const terms=Object.keys(before).map(k=>`${k} IS ?`).join(' AND ');
 const statements=[db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_requests WHERE id=? AND ${terms}) AND (SELECT count(*) FROM cleanroom_material_request_history WHERE request_id=?)=? AND (${lineSnapshot.query})=? AND (${omissionSnapshot.query})=? THEN 1 ELSE json('CLEANROOM_EDIT_CONFLICT') END`).bind(id,...Object.values(before),id,revision,id,lineSnapshot.value,id,omissionSnapshot.value)];
 statements.push(db.prepare('UPDATE cleanroom_material_requests SET needed_date=?,notes=? WHERE id=?').bind(neededDate,notes,id));
 for(const line of removed)statements.push(db.prepare('INSERT INTO cleanroom_material_request_omissions(line_id,request_id,created_by_user_id,created_by_name) VALUES(?,?,?,?)').bind(line.id,id,user.id,user.displayName),db.prepare("UPDATE stock_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE source_type='cleanroom_request' AND source_id=? AND source_line_id=? AND status='active'").bind(id,line.id));
 if(neededDate!==before.needed_date && lines.some(l=>l.id.startsWith('CRL-COUNT-'))) {
  statements.push(db.prepare(`UPDATE stock_reservations SET needed_date=?,updated_at=CURRENT_TIMESTAMP
   WHERE source_type='cleanroom_request' AND source_id=? AND warehouse_id=? AND status='active'
   AND source_line_id GLOB 'CRL-COUNT-*'`).bind(neededDate,id,warehouseId));
 }
 for(const {item,matched,quantity}of added){
  if(String(item.catalogCode||'').toUpperCase()==='EL009')statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM el009_line_policy WHERE line_id=? AND policy=?) THEN 1 ELSE json('CLEANROOM_EDIT_CONFLICT') END").bind(matched?.id,matched?.el009LinePolicy));
  statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND catalog_item_id=? AND item_name=? AND unit=? AND lot_number=?) THEN 1 ELSE json('CLEANROOM_EDIT_CONFLICT') END").bind(item.id,warehouseId,item.catalog_item_id,item.item_name,item.unit,item.lot_number));
  statements.push(db.prepare('INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,section,item_name,item_code,unit,per_product_qty,requested_qty) VALUES(?,?,?,?,?,?,?,?,0)').bind('CRL-'+crypto.randomUUID(),id,matched?.id||item.id,matched?.section||'',matched?.itemName||item.item_name,matched?.itemCode||item.catalogCode||'',item.unit,quantity));
 }
 if(removed.length||added.length)statements.push(db.prepare(`UPDATE cleanroom_material_requests SET
 status=CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_request_lines l WHERE l.request_id=? AND l.delivered_qty=0 AND NOT EXISTS(SELECT 1 FROM cleanroom_material_request_omissions o WHERE o.line_id=l.id)) THEN status WHEN EXISTS(SELECT 1 FROM cleanroom_material_request_lines WHERE request_id=? AND delivered_qty>0) THEN 'delivered' ELSE 'cancelled' END,
 completed_by_user_id=CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_request_lines l WHERE l.request_id=? AND l.delivered_qty=0 AND NOT EXISTS(SELECT 1 FROM cleanroom_material_request_omissions o WHERE o.line_id=l.id)) THEN completed_by_user_id ELSE ? END,
 completed_by_name=CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_request_lines l WHERE l.request_id=? AND l.delivered_qty=0 AND NOT EXISTS(SELECT 1 FROM cleanroom_material_request_omissions o WHERE o.line_id=l.id)) THEN completed_by_name ELSE ? END,
 completed_at=CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_request_lines l WHERE l.request_id=? AND l.delivered_qty=0 AND NOT EXISTS(SELECT 1 FROM cleanroom_material_request_omissions o WHERE o.line_id=l.id)) THEN completed_at ELSE CURRENT_TIMESTAMP END WHERE id=?`).bind(id,id,id,user.id,id,user.displayName,id,id));
 const after={neededDate,notes,keptLineIds:keep,omittedLineIds:removed.map(l=>l.id),addedItemIds:add,reason};
 statements.push(db.prepare("INSERT INTO cleanroom_material_request_history(id,request_id,action,detail,created_by_user_id,created_by_name) VALUES(?,?,'edited',?,?,?)").bind('CRH-'+crypto.randomUUID(),id,'ویرایش درخواست بدون تغییر تحویل و موجودی؛ '+reason,user.id,user.displayName),db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'inventory','edit_cleanroom_request','cleanroom_request',?,'ویرایش درخواست بدون بازنویسی تحویل',?,?,?,?)").bind(crypto.randomUUID(),id,JSON.stringify({header:before,lines,omissions}),JSON.stringify(after),user.id,user.displayName));
 await commit(statements,{id});return id;
}
