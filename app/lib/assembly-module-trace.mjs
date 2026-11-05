import {AssemblyModuleError,moduleSchemaReady} from './assembly-module-store.mjs';
import {assemblyModuleFamily} from './assembly-module-eligibility.mjs';
import {stockTransactionGuard} from './stock-transaction-guard.mjs';
const all=async(db,q,...args)=>(await db.prepare(q).bind(...args).all()).results;
const fail=(message,status=422)=>{throw new AssemblyModuleError(message,status,'MODULE_TRACE_INVALID');};
const sourceNames={holder:['هولدر کارتریج استپلر','مونتاژ هولدر فلزی فایر','مونتاژ هولدر فلزی محصول نهایی'],anvil:['انویل','پیش تولید انویل','مونتاژ فک فلزی','پرچ بغل']};
const bindingSql="SELECT COALESCE(json_group_array(json_object('identityId',identity_id,'pairId',pair_code)),'[]') value FROM (SELECT * FROM assembly_module_trace_bindings ORDER BY identity_id)";
export async function assemblyTraceOptions(db){
 if(!await moduleSchemaReady(db))return {sources:[],pairs:[]};
 const stock=await all(db,"SELECT i.id,i.item_name,i.current_qty FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE w.code='WH-ASSEMBLY' AND w.is_active=1 AND i.unit='عدد' AND i.current_qty>0 ORDER BY i.created_at,i.id");
 const sources=Object.entries(sourceNames).flatMap(([role,names])=>stock.filter(s=>names.includes(s.item_name)).map(s=>({itemId:s.id,name:s.item_name,role,available:s.current_qty,label:s.item_name+' · '+s.id+' · '+s.current_qty+' عدد'})));
 const pairs=await all(db,"SELECT p.*,h.code holderCode,a.code anvilCode FROM assembly_module_trace_pairs p JOIN assembly_module_trace_identities h ON h.id=p.holder_identity_id JOIN assembly_module_trace_identities a ON a.id=p.anvil_identity_id WHERE EXISTS(SELECT 1 FROM assembly_module_trace_bindings b WHERE b.identity_id=h.id AND b.pair_code=p.pair_code) AND EXISTS(SELECT 1 FROM assembly_module_trace_bindings b WHERE b.identity_id=a.id AND b.pair_code=p.pair_code) ORDER BY p.created_at,p.pair_code");
 return {sources,pairs:pairs.map(p=>({...p,pairId:p.pair_code,label:'هولدر '+p.holderCode+' ↔ انویل '+p.anvilCode}))};
}
export async function itemHasTraceRoot(db,itemId,rootId,visited=new Set()){
 if(itemId===rootId)return true;if(visited.has(itemId))return false;visited.add(itemId);
 const link=await db.prepare('SELECT r.receipt_json FROM assembly_module_output_links l JOIN assembly_module_receipts r ON r.id=l.receipt_id WHERE l.item_id=?').bind(itemId).first();
 if(!link)return false;
 for(const input of JSON.parse(link.receipt_json).allocations)if(await itemHasTraceRoot(db,input.itemId,rootId,visited))return true;
 return false;
}
/** Laser has no stock effect. Codes are operator supplied; each physical identity is stable. */
export async function planAssemblyMarking(db,user,p){
 if(assemblyModuleFamily(p.productName)!=='stapler'||!['لیزر لوله','لیزر کارتریج','لیزر فک فلزی'].includes(p.moduleName))return [];
 if(!await moduleSchemaReady(db))fail('ساختار ردیابی ماژول نصب نشده است.',503);
 if(!Number.isSafeInteger(p.totalCount)||p.totalCount<=0)fail('تعداد لیزر باید صحیح مثبت باشد.');
 if(p.moduleName==='لیزر لوله'){
  const brand=String(p.traceBrandText||'').trim();if(!brand||brand.length>200)fail('متن واقعی برند روی لوله را وارد کنید.');
  if(String(p.tracePairRows||'').trim())fail('لیزر لوله فقط برند است؛ کد ردیابی جفت برای لوله ثبت نمی‌شود.');
  return [db.prepare('INSERT INTO assembly_module_brand_marks(record_id,brand_text,quantity) VALUES(?,?,?)').bind(p.recordId,brand,p.totalCount)];
 }
 const options=await assemblyTraceOptions(db),holder=options.sources.find(s=>s.role==='holder'&&s.itemId===p.traceHolderSourceId),anvil=options.sources.find(s=>s.role==='anvil'&&s.itemId===p.traceAnvilSourceId);
 if(!holder||!anvil||holder.available<p.totalCount||anvil.available<p.totalCount)fail('مرجع واقعی هولدر و انویل با تعداد کافی را انتخاب کنید.');
 const reason=String(p.traceReason||'').trim();if(reason.length<5||reason.length>1000)fail('دلیل ثبت یا جفت‌سازی باید حداقل پنج حرف باشد.');
 const rows=String(p.tracePairRows||'').trim().split(/\r?\n/).map(line=>line.split('|').map(s=>s.trim()));
 if(rows.length!==p.totalCount||rows.some(r=>r.length!==2||r.some(c=>!c||c.length>120||[...c].some(char=>char.charCodeAt(0)<32)))||new Set(rows.map(r=>r[0])).size!==rows.length||new Set(rows.map(r=>r[1])).size!==rows.length)fail('برای هر قطعه یک ردیف کد هولدر | کد انویل، بدون تکرار در همان نقش وارد کنید.');
 const identities=await all(db,'SELECT * FROM assembly_module_trace_identities'),bindings=await all(db,'SELECT * FROM assembly_module_trace_bindings'),positions=await all(db,'SELECT * FROM assembly_module_trace_positions'),fence=(await db.prepare(bindingSql).first()).value;
 const replacements=p.traceReplacePairIds||[];if(!Array.isArray(replacements)||replacements.some(r=>typeof r!=='string')||new Set(replacements).size!==replacements.length)fail('فهرست جفت‌های قبلی معتبر نیست.');
 const conflicting=new Set(),plans=[],newIdentities=[];
 for(const row of rows){const identityPair=[];for(const [index,role,source] of [[0,'holder',holder],[1,'anvil',anvil]]){
  let identity=identities.find(i=>i.role===role&&i.code===row[index]);
  if(identity){if(positions.find(position=>position.identity_id===identity.id)?.item_id!==source.itemId)fail('کد '+row[index]+' در اختیار قطعه ورودی دیگری است.');}
  else{identity={id:'AMID-'+crypto.randomUUID(),role,code:row[index],root_item_id:source.itemId};newIdentities.push(identity);}
  identityPair.push(identity);
 }const holderBinding=bindings.find(b=>b.identity_id===identityPair[0].id),anvilBinding=bindings.find(b=>b.identity_id===identityPair[1].id),samePair=holderBinding&&anvilBinding&&holderBinding.pair_code===anvilBinding.pair_code;if(!samePair){if(holderBinding)conflicting.add(holderBinding.pair_code);if(anvilBinding)conflicting.add(anvilBinding.pair_code);}plans.push({pairId:samePair?holderBinding.pair_code:'AMPAIR-'+crypto.randomUUID(),existing:Boolean(samePair),holder:identityPair[0],anvil:identityPair[1]});}
 if(conflicting.size!==replacements.length||replacements.some(id=>!conflicting.has(id)))fail('کد قبلاً جفت شده است؛ برای جفت‌سازی مجدد، همان جفت قبلی و دلیل صریح را انتخاب کنید.',409);
 const statements=[db.prepare(`SELECT CASE WHEN (${bindingSql})=? THEN 1 ELSE json('ASSEMBLY_TRACE_CONFLICT') END`).bind(fence),stockTransactionGuard(db,holder.itemId,(await db.prepare('SELECT warehouse_id FROM inventory_items WHERE id=?').bind(holder.itemId).first()).warehouse_id,p.totalCount),stockTransactionGuard(db,anvil.itemId,(await db.prepare('SELECT warehouse_id FROM inventory_items WHERE id=?').bind(anvil.itemId).first()).warehouse_id,p.totalCount)];
 for(const source of [holder,anvil]){const add=newIdentities.filter(i=>i.root_item_id===source.itemId&&i.role===source.role).length,existing=positions.filter(position=>position.item_id===source.itemId&&identities.some(i=>i.id===position.identity_id&&i.role===source.role)).length;if(add&&existing+add>source.available)fail('تعداد کد جدید بیشتر از ظرفیت قطعات مرجع است.');statements.push(db.prepare("SELECT CASE WHEN (SELECT COUNT(*) FROM assembly_module_trace_identities i JOIN assembly_module_trace_positions p ON p.identity_id=i.id WHERE p.item_id=? AND i.role=?)=? AND EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND item_name=? AND unit='عدد' AND current_qty>=?) THEN 1 ELSE json('ASSEMBLY_TRACE_CONFLICT') END").bind(source.itemId,source.role,existing,source.itemId,source.name,add?existing+add:p.totalCount));}
 for(const plan of plans)for(const identity of [plan.holder,plan.anvil])if(!newIdentities.includes(identity)){const position=positions.find(p=>p.identity_id===identity.id);statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM assembly_module_trace_positions WHERE identity_id=? AND item_id=? AND receipt_id=? AND movement_count=?) AND (SELECT COUNT(*) FROM inventory_movements WHERE item_id=?)=? THEN 1 ELSE json('ASSEMBLY_TRACE_CONFLICT') END").bind(identity.id,position.item_id,position.receipt_id,position.movement_count,position.item_id,position.movement_count));}
 for(const identity of newIdentities)statements.push(db.prepare('INSERT INTO assembly_module_trace_identities(id,role,code,root_item_id,created_record_id) VALUES(?,?,?,?,?)').bind(identity.id,identity.role,identity.code,identity.root_item_id,p.recordId),db.prepare('INSERT INTO assembly_module_trace_positions(identity_id,item_id,movement_count) VALUES(?,?,(SELECT COUNT(*) FROM inventory_movements WHERE item_id=?))').bind(identity.id,identity.root_item_id,identity.root_item_id));
 for(const id of replacements)statements.push(db.prepare('DELETE FROM assembly_module_trace_bindings WHERE pair_code=?').bind(id));
 for(const plan of plans){if(!plan.existing)statements.push(db.prepare('INSERT INTO assembly_module_trace_pairs(pair_code,holder_identity_id,anvil_identity_id,holder_source_item_id,anvil_source_item_id,record_id,reason,replaced_pairs_json) VALUES(?,?,?,?,?,?,?,?)').bind(plan.pairId,plan.holder.id,plan.anvil.id,holder.itemId,anvil.itemId,p.recordId,reason,JSON.stringify(replacements)),...([plan.holder,plan.anvil].map(i=>db.prepare('INSERT INTO assembly_module_trace_bindings(identity_id,pair_code) VALUES(?,?)').bind(i.id,plan.pairId))));statements.push(db.prepare("INSERT INTO assembly_module_trace_uses(id,record_id,pair_code,event) VALUES(?,?,?,'mark')").bind(crypto.randomUUID(),p.recordId,plan.pairId));}
 statements.push(db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) VALUES(?,'production','pair_trace','module',?,?,?,?,?)").bind(crypto.randomUUID(),p.recordId,reason,JSON.stringify({pairs:plans.map(p=>p.pairId),replaced:replacements}),user.id,user.displayName));
 return statements;
}

const sourcePositionsSql="SELECT COALESCE(json_group_array(json_object('identityId',identity_id,'itemId',item_id,'receiptId',receipt_id,'movementCount',movement_count)),'[]') value FROM (SELECT * FROM assembly_module_trace_positions WHERE item_id=? ORDER BY identity_id)";
/** Keep the remaining serials on a partially consumed source aligned only with
 * explicitly owned stock movements, never with an arbitrary external change. */
async function sourceRefreshPlan(db,allocations,{refund=false}={}){
 const before=[],after=[],sources=[];
 for(const itemId of new Set(allocations.map(a=>a.itemId))){
  const snapshot=(await db.prepare(sourcePositionsSql).bind(itemId).first()).value,rows=JSON.parse(snapshot),count=Number((await db.prepare('SELECT COUNT(*) n FROM inventory_movements WHERE item_id=?').bind(itemId).first()).n),movementIds=allocations.filter(a=>a.itemId===itemId).map(a=>a.movementId);
  if(rows.some(row=>row.movementCount!==count))fail('گردش موجودی قطعه ردیابی‌شده خارج از زنجیره ثبت شده؛ هویت و مالکیت آن باید تطبیق داده شود.',409);
  const identityIds=rows.map(row=>row.identityId);sources.push({itemId,previousMovementCount:count,identityIds,movementIds});
  before.push(db.prepare(`SELECT CASE WHEN (${sourcePositionsSql})=? AND (SELECT COUNT(*) FROM inventory_movements WHERE item_id=?)=? THEN 1 ELSE json('ASSEMBLY_TRACE_CONFLICT') END`).bind(itemId,snapshot,itemId,count+(refund?movementIds.length:0)));
  after.push(db.prepare('UPDATE assembly_module_trace_positions SET movement_count=(SELECT COUNT(*) FROM inventory_movements WHERE item_id=?) WHERE item_id=? AND identity_id IN(SELECT value FROM json_each(?))').bind(itemId,itemId,JSON.stringify(identityIds)));
 }
 return {before,after,sources};
}

/** Move existing serial custody with the real direct input/output transaction. */
export async function planAssemblyTraceUse(db,p,definition,receipt,receiptId){
 if(definition.kind==='qc')return [];
 const options=await assemblyTraceOptions(db),positions=await all(db,'SELECT * FROM assembly_module_trace_positions');
 const byItem=new Map();for(const a of receipt.allocations)byItem.set(a.itemId,(byItem.get(a.itemId)||0)+a.quantity);
 const related=options.pairs.filter(pair=>positions.some(position=>[pair.holder_identity_id,pair.anvil_identity_id].includes(position.identity_id)&&byItem.has(position.item_id)));
 const selected=p.tracePairIds||[],repair=p.traceRepairPairIds||[];
 if(!Array.isArray(selected)||!Array.isArray(repair)||new Set(selected).size!==selected.length||new Set(repair).size!==repair.length)fail('فهرست کدهای جفت معتبر نیست.');
 if(!selected.length&&!related.length){receipt.tracePairIds=[];receipt.tracePositionMoves=[];return [];}
 if(selected.length!==p.totalCount||selected.some(id=>!related.some(pair=>pair.pairId===id))||repair.length!==p.totalCount-p.healthyCount||repair.some(id=>!selected.includes(id)))fail('برای هر قطعه جفت واقعی ورودی و کدهای تعمیری را دقیقاً انتخاب کنید.');
 const usedByItem=new Map(),moves=[],statements=[];
 for(const pairId of selected){
  const pair=related.find(pair=>pair.pairId===pairId),destination=receipt.outputs.find(o=>repair.includes(pairId)?o.disposition==='repair':o.disposition!=='repair');
  if(!destination)fail('خروجی دارای مالکیت کد برای این قطعه پیدا نشد.');
  for(const identityId of [pair.holder_identity_id,pair.anvil_identity_id]){
   const position=positions.find(position=>position.identity_id===identityId);if(!position||!byItem.has(position.item_id))continue;
   const count=Number((await db.prepare('SELECT COUNT(*) n FROM inventory_movements WHERE item_id=?').bind(position.item_id).first()).n);
   if(count!==position.movement_count)fail('گردش موجودی قطعه ردیابی‌شده خارج از زنجیره ثبت شده؛ هویت و مالکیت آن باید تطبیق داده شود.',409);
   const key=position.item_id+'|'+(identityId===pair.holder_identity_id?'holder':'anvil');usedByItem.set(key,(usedByItem.get(key)||0)+1);if(usedByItem.get(key)>byItem.get(position.item_id))fail('تعداد کدهای انتخاب‌شده بیشتر از ورودی واقعی همان قطعه است.');
   moves.push({identityId,pairId,fromItemId:position.item_id,fromReceiptId:position.receipt_id,toItemId:destination.itemId});
   // Execute before the input debit; the position update below runs after stock writes.
   statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM assembly_module_trace_positions WHERE identity_id=? AND item_id=? AND receipt_id=? AND movement_count=?) AND (SELECT COUNT(*) FROM inventory_movements WHERE item_id=?)=? AND EXISTS(SELECT 1 FROM assembly_module_trace_bindings WHERE identity_id=? AND pair_code=?) THEN 1 ELSE json('ASSEMBLY_TRACE_CONFLICT') END").bind(identityId,position.item_id,position.receipt_id,position.movement_count,position.item_id,count,identityId,pairId));
  }
  destination.tracePairIds=[...(destination.tracePairIds||[]),pairId];
 }
 receipt.tracePairIds=selected;receipt.traceRepairPairIds=repair;receipt.tracePositionMoves=moves;
 const refresh=await sourceRefreshPlan(db,receipt.allocations.filter(a=>positions.some(position=>position.item_id===a.itemId)));statements.push(...refresh.before);receipt.traceSourceRefreshes=refresh.sources;
 const after=moves.map(m=>db.prepare('UPDATE assembly_module_trace_positions SET item_id=?,receipt_id=?,movement_count=(SELECT COUNT(*) FROM inventory_movements WHERE item_id=?) WHERE identity_id=?').bind(m.toItemId,receiptId,m.toItemId,m.identityId));
 for(const pairId of selected){const pair=related.find(pair=>pair.pairId===pairId),cartridge=/مونتاژ هولدر فلزی/.test(definition.name)?pair.holderCode:'';after.push(db.prepare("INSERT INTO assembly_module_trace_uses(id,record_id,receipt_id,pair_code,cartridge_code,event) VALUES(?,?,?,?,?,'use')").bind(crypto.randomUUID(),p.recordId,receiptId,pairId,cartridge));}
 return {before:statements,after:[...after,...refresh.after]};
}

export async function reverseAssemblyTraceUse(db,before,{cancel=false,compensationAllocations=[]}={}){
 if(!(before.receipt.tracePairIds||[]).length)return {statements:[],sourceRefreshes:[]};
 if(!cancel)fail('تغییر تعداد ثبت دارای کد ردیابی مجاز نیست؛ ابتدا ثبت بدون سند وابسته را ابطال و دوباره ثبت کنید.',409);
 const sourceIds=new Set(before.receipt.tracePositionMoves.map(m=>m.fromItemId)),refresh=await sourceRefreshPlan(db,compensationAllocations.filter(a=>sourceIds.has(a.itemId)),{refund:true}),statements=[...refresh.before];
 for(const move of before.receipt.tracePositionMoves){const current=await db.prepare('SELECT * FROM assembly_module_trace_positions WHERE identity_id=?').bind(move.identityId).first();if(!current||current.item_id!==move.toItemId||current.receipt_id!==before.id)fail('مالکیت کد ردیابی به مرحله بعد منتقل شده است.',409);
  statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM assembly_module_trace_positions WHERE identity_id=? AND item_id=? AND receipt_id=?) THEN 1 ELSE json('ASSEMBLY_TRACE_CONFLICT') END").bind(move.identityId,move.toItemId,before.id),db.prepare('UPDATE assembly_module_trace_positions SET item_id=?,receipt_id=?,movement_count=(SELECT COUNT(*) FROM inventory_movements WHERE item_id=?) WHERE identity_id=?').bind(move.fromItemId,move.fromReceiptId,move.fromItemId,move.identityId));
 }
 for(const pairId of before.receipt.tracePairIds)statements.push(db.prepare("INSERT INTO assembly_module_trace_uses(id,record_id,receipt_id,pair_code,event) VALUES(?,?,?,?,'release')").bind(crypto.randomUUID(),before.record_id,before.id,pairId));
 return {statements:[...statements,...refresh.after],sourceRefreshes:refresh.sources};
}
