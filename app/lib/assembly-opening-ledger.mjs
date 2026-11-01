import {actualDateError,productionDateKey} from './factory-integrity.mjs';
const owner=user=>{if(user?.id!=='usr-milad-zamani')throw Error('ASSEMBLY_FORBIDDEN');};
const finite=n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=1e12;
const required=(v,max=300)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
export async function importAssemblyOpening(db,input,user){
 owner(user);
 if(input?.schema!==1||input.cutoff!=='1405/07/29'||input.policy!=='owner-approved-provisional-negative-to-zero'||!Array.isArray(input.rows)||!input.rows.length||input.rows.length>2000)throw Error('ASSEMBLY_OPENING_INVALID');
 const keys=new Set(),rows=input.rows.map(r=>{
  if(!r||!required(r.name)||!['trocar','stapler','clips'].includes(r.family)||r.itemKey!==r.family+':'+r.name||keys.has(r.itemKey)||!finite(r.rawQuantity)||!finite(r.quantity)||r.quantity!==Math.max(0,r.rawQuantity)||!required(r.sourceFile)||!/^[a-f0-9]{64}$/.test(r.sourceSha256)||!required(r.sourceSheet)||!/^[A-Z]+\d+$/.test(r.sourceCell)||typeof r.sourceFormula!=='string'||r.sourceFormula.length>3000||r.unit!=='')throw Error('ASSEMBLY_OPENING_INVALID');
  keys.add(r.itemKey);
  return {itemKey:r.itemKey,family:r.family,name:r.name,unit:'',rawQuantity:r.rawQuantity,quantity:r.quantity,sourceFile:r.sourceFile,sourceSha256:r.sourceSha256,sourceSheet:r.sourceSheet,sourceCell:r.sourceCell,sourceFormula:r.sourceFormula};
 }).sort((a,b)=>a.itemKey<b.itemKey?-1:1);
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({cutoff:input.cutoff,rows})));
 const hash=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
 const existing=await db.prepare('SELECT id,manifest_hash FROM assembly_opening_batches WHERE cutoff=?').bind(input.cutoff).first();
 if(existing){if(existing.manifest_hash!==hash)throw Error('ASSEMBLY_OPENING_CONFLICT');return {id:existing.id,replayed:true,rows:rows.length};}
 const id='ASM-OPEN-'+hash;
 try{await db.batch([
  db.prepare('INSERT INTO assembly_opening_batches(id,cutoff,manifest_hash,policy,actor_id,actor_name) VALUES(?,?,?,?,?,?)').bind(id,input.cutoff,hash,input.policy,user.id,user.displayName),
  ...rows.map(r=>db.prepare(`INSERT INTO assembly_opening_rows(item_key,batch_id,family,name,unit,raw_quantity,quantity,source_file,source_sha256,source_sheet,source_cell,source_formula) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(r.itemKey,id,r.family,r.name,'',r.rawQuantity,r.quantity,r.sourceFile,r.sourceSha256,r.sourceSheet,r.sourceCell,r.sourceFormula))
 ]);}catch(error){
  const race=await db.prepare('SELECT id,manifest_hash FROM assembly_opening_batches WHERE cutoff=?').bind(input.cutoff).first();
  if(race?.manifest_hash===hash)return {id:race.id,replayed:true,rows:rows.length};
  throw Error('ASSEMBLY_OPENING_CONFLICT',{cause:error});
 }
 return {id,replayed:false,rows:rows.length};
}
export async function countAssemblyStock(db,input,user){
 owner(user);
 if(await db.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_flow_versions'").first()&&await db.prepare('SELECT 1 FROM assembly_flow_versions LIMIT 1').first())throw Error('ASSEMBLY_OPERATIONAL_COUNT_REQUIRED');
 if(!input||!required(input.id,100)||!required(input.itemKey)||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<0||!finite(input.quantity)||input.quantity<0||!required(input.reason,1000)||input.reason.trim().length<5||productionDateKey(input.workDate)!==input.workDate||actualDateError(input.workDate))throw Error('ASSEMBLY_COUNT_INVALID');
 const matches=event=>event&&event.item_key===input.itemKey&&event.expected_version===input.expectedVersion&&event.after_quantity===input.quantity&&event.reason===input.reason.trim()&&event.work_date===input.workDate&&event.actor_id===user.id;
 const replay=await db.prepare('SELECT * FROM assembly_stock_events WHERE id=?').bind(input.id).first();
 if(replay){if(!matches(replay))throw Error('ASSEMBLY_COUNT_CONFLICT');return {replayed:true};}
 const row=await db.prepare('SELECT * FROM assembly_stock_balances WHERE item_key=?').bind(input.itemKey).first();
 if(!row||row.version!==input.expectedVersion||input.workDate<=row.cutoff){
  if(matches(await db.prepare('SELECT * FROM assembly_stock_events WHERE id=?').bind(input.id).first()))return {replayed:true};
  throw Error('ASSEMBLY_COUNT_CONFLICT');
 }
 try{await db.batch([db.prepare(`INSERT INTO assembly_stock_events(id,item_key,expected_version,before_quantity,after_quantity,reason,work_date,actor_id,actor_name) VALUES(?,?,?,?,?,?,?,?,?)`).bind(input.id,input.itemKey,input.expectedVersion,row.current_quantity,input.quantity,input.reason.trim(),input.workDate,user.id,user.displayName)]);}catch(error){
  if(matches(await db.prepare('SELECT * FROM assembly_stock_events WHERE id=?').bind(input.id).first()))return {replayed:true};
  throw Error('ASSEMBLY_COUNT_CONFLICT',{cause:error});
 }
 return {replayed:false};
}
