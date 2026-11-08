import {payloadHash} from './operation-payload.mjs';
import {isAssemblyMaintenanceOwner} from './assembly-maintenance-policy.mjs';

export class AssemblyCountBaselineError extends Error {
 constructor(code,status=409){super(code);this.status=status;this.code=code;}
}
const fail=code=>{throw new AssemblyCountBaselineError(code)};
const all=async(db,q,...args)=>(await db.prepare(q).bind(...args).all()).results;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const conflict="json('ASSEMBLY_BASELINE_CONFLICT')";
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const itemColumns=['id','warehouse_id','catalog_item_id','item_name','item_category','unit','lot_number','current_qty','created_at','last_movement_at'];
const facts=r=>Object.fromEntries(itemColumns.map(k=>[k,r[k]??null]));
function sameRow(db,table,row){const cols=Object.keys(row);return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM ${table} WHERE ${cols.map(c=>c+' IS ?').join(' AND ')}) THEN 1 ELSE ${conflict} END`).bind(...cols.map(c=>row[c]));}
function predicate(db,sql,...args){return db.prepare(`SELECT CASE WHEN (${sql}) THEN 1 ELSE ${conflict} END`).bind(...args);}

/** The approval is pinned server-side evidence, never accepted from the HTTP body. */
async function inspect(db,user,payload,approval){
 if(!isAssemblyMaintenanceOwner(user)||!nonempty(user.displayName))fail('OWNER_REQUIRED');
 if(!approval||approval.verifiedDayTehran!==today()||!/^[a-f0-9]{64}$/.test(approval.archiveSha256||'')||approval.archiveSha256!==approval.independentRestoreArchiveSha256||approval.integrity!=='ok'||approval.foreignKeyViolations!==0)fail('SAME_DAY_INDEPENDENT_BACKUP_REQUIRED');
 const m=payload?.manifest;
 if(!m||m.format!=='bpa-erp-approved-corrected-baseline-v1'||await payloadHash(m)!==approval.manifestSha256||m.sourceSha256!==approval.sourceSha256||m.zeroCountNo!==approval.zeroCountNo||m.warehouseId!==approval.warehouseId||m.documentDate!=='1405/08/14')fail('EXACT_APPROVED_MANIFEST_REQUIRED');
 const reason=String(payload.reason||'').trim();if(reason.length<5||reason.length>2000)fail('AUDIT_REASON_REQUIRED');
 if(!Array.isArray(m.rows)||m.rows.length!==105||new Set(m.rows.map(r=>r.sourceRow)).size!==105||m.rows.some((r,n)=>r.sourceRow!==n+2||!Number.isSafeInteger(r.quantity)||r.quantity<=0||r.unit!=='عدد'||!['trocar','stapler','clips'].includes(r.family)||!['raw','module','ready'].includes(r.kind)||!nonempty(r.sourceName)||!nonempty(r.catalogId)||!nonempty(r.catalogCode)||!nonempty(r.catalogName)||!nonempty(r.stageName)))fail('EXACT_105_SOURCE_ROWS_REQUIRED');
 const checksum=m.rows.reduce((a,r)=>a+r.quantity,0);if(checksum!==approval.sourceQtyChecksum)fail('SOURCE_CHECKSUM_CHANGED');
 const prior=await db.prepare("SELECT id FROM audit_events WHERE action='assembly_current_baseline' AND json_extract(after_data,'$.zeroCountNo')=? LIMIT 1").bind(m.zeroCountNo).first();if(prior)fail('BASELINE_ALREADY_RECORDED');
 const wh=await db.prepare("SELECT * FROM warehouses WHERE id=? AND code='WH-ASSEMBLY' AND is_active=1").bind(m.warehouseId).first();if(!wh)fail('ACTIVE_ASSEMBLY_WAREHOUSE_REQUIRED');
 const zero=await db.prepare('SELECT * FROM inventory_counts WHERE count_no=?').bind(m.zeroCountNo).first();
 if(!zero||zero.warehouse_id!==wh.id||zero.status!=='approved'||zero.count_date!==m.documentDate)fail('APPROVED_ZERO_COUNT_REQUIRED');
 const old=(await all(db,'SELECT * FROM inventory_items WHERE warehouse_id=? ORDER BY id',wh.id)).map(facts),lines=await all(db,'SELECT * FROM inventory_count_lines WHERE count_id=? ORDER BY inventory_item_id',zero.id);
 if(!old.length||old.length!==approval.oldPhysicalCount||old.some(r=>r.current_qty!==0))fail('CURRENT_ZERO_BALANCE_REQUIRED');
 if(lines.length!==old.length||lines.some((r,n)=>r.inventory_item_id!==old[n].id||r.actual_qty!==0))fail('APPROVED_ZERO_LINES_REQUIRED');
 if(await db.prepare("SELECT id FROM inventory_counts WHERE warehouse_id=? AND status IN('draft','returned','submitted') LIMIT 1").bind(wh.id).first())fail('OPEN_INVENTORY_COUNT');
 const activeReservationSql="NOT EXISTS(SELECT 1 FROM stock_reservations r WHERE r.status='active' AND (r.warehouse_id=? OR EXISTS(SELECT 1 FROM production_stock_allocations a JOIN inventory_items i ON i.id=a.item_id WHERE a.reservation_id=r.id AND i.warehouse_id=?)))";
 if(!(await db.prepare('SELECT '+activeReservationSql+' ok').bind(wh.id,wh.id).first()).ok)fail('ACTIVE_ASSEMBLY_RESERVATION');
 const noTransferSql="NOT EXISTS(SELECT 1 FROM warehouse_transfers WHERE (source_warehouse_id=? OR target_warehouse_id=?) AND status IN('requested','dispatched'))";
 if(!(await db.prepare('SELECT '+noTransferSql+' ok').bind(wh.id,wh.id).first()).ok)fail('PENDING_ASSEMBLY_TRANSFER');
 // Use the exact same authority head as assemblyRouteOptions. Historical
 // versions may coexist; count classification never creates or switches one.
 const head=await db.prepare('SELECT id FROM assembly_flow_versions LIMIT 1').first();
 if(!head||approval.flowVersionId&&head.id!==approval.flowVersionId)fail('EXISTING_FLOW_CLASSIFICATION_VERSION_REQUIRED');
 const version=await db.prepare('SELECT * FROM assembly_flow_versions WHERE id=?').bind(head.id).first(),catalog=[];
 for(const code of new Set(m.rows.map(r=>r.catalogCode))){const matches=await all(db,'SELECT * FROM inventory_catalog WHERE code=? COLLATE NOCASE',code);if(matches.length!==1)fail('EXACT_CATALOG_CODE_REQUIRED');const c=matches[0];for(const r of m.rows.filter(r=>r.catalogCode===code))if(c.id!==r.catalogId||c.code!==r.catalogCode||c.name!==r.catalogName||c.base_unit!==r.unit||c.is_active!==1)fail('CATALOG_IDENTITY_CHANGED');catalog.push(c);}
 const previewToken=await payloadHash({actor:user.id,manifest:m,reason,zero,old,lines,catalog,version});
 const preview={previewToken,zeroCountId:zero.id,zeroCountNo:zero.count_no,warehouseId:wh.id,documentDate:m.documentDate,sourceSha256:m.sourceSha256,sourceRowCount:105,sourceQtyChecksum:checksum,rows:m.rows,oldPhysicalCount:old.length,oldCurrentTotal:0,warnings:[]};
 const guards=[sameRow(db,'warehouses',wh),sameRow(db,'inventory_counts',zero),predicate(db,'(SELECT COUNT(*) FROM inventory_items WHERE warehouse_id=?)=?',wh.id,old.length),predicate(db,'(SELECT COUNT(*) FROM inventory_count_lines WHERE count_id=?)=?',zero.id,lines.length),...old.map(r=>sameRow(db,'inventory_items',r)),...lines.map(r=>sameRow(db,'inventory_count_lines',r)),...catalog.map(r=>sameRow(db,'inventory_catalog',r)),sameRow(db,'assembly_flow_versions',version),predicate(db,'(SELECT id FROM assembly_flow_versions LIMIT 1)=?',version.id),predicate(db,activeReservationSql,wh.id,wh.id),predicate(db,noTransferSql,wh.id,wh.id),predicate(db,"NOT EXISTS(SELECT 1 FROM inventory_counts WHERE warehouse_id=? AND status IN('draft','returned','submitted'))",wh.id),predicate(db,"NOT EXISTS(SELECT 1 FROM audit_events WHERE action='assembly_current_baseline' AND json_extract(after_data,'$.zeroCountNo')=?)",zero.count_no)];
 return {manifest:m,reason,wh,zero,old,version,preview,guards};
}
export async function previewAssemblyCountBaseline(db,user,payload,approval){return(await inspect(db,user,payload,approval)).preview;}
export async function prepareAssemblyCountBaseline(db,user,payload,approval){
 const s=await inspect(db,user,payload,approval),{manifest:m,wh,zero,version,preview}=s;
 if(payload.previewToken!==preview.previewToken)fail('BASELINE_PREVIEW_CHANGED');
 const id='IC-'+crypto.randomUUID(),countNo='IC-'+Date.now()+'-BASE-'+id.slice(-6),rows=m.rows.map(r=>({...r,itemId:'COUNT-'+crypto.randomUUID(),entityKey:'count-baseline:'+m.sourceSha256.slice(0,16)+':'+r.sourceRow,lotNumber:''}));
 const receipt={id,countNo,zeroCountId:zero.id,zeroCountNo:zero.count_no,warehouseId:wh.id,countDate:m.documentDate,documentDate:m.documentDate,sourceSha256:m.sourceSha256,sourceRowCount:105,sourceQtyChecksum:preview.sourceQtyChecksum,rows,oldPhysicalCount:s.old.length,oldStockModified:false,productionReplayed:false,otherWarehousesChanged:false,reason:s.reason,actor:user.displayName};
 const statements=[...s.guards,db.prepare("INSERT INTO inventory_counts(id,count_no,warehouse_id,warehouse_name,count_date,status,notes,approval_comment,created_by_user_id,created_by_name,submitted_by_name,submitted_at,approved_by_name,approved_at) VALUES(?,?,?,?,?,'approved',?,?,?,?,?,CURRENT_TIMESTAMP,?,CURRENT_TIMESTAMP)").bind(id,countNo,wh.id,wh.name,m.documentDate,'ادامه شمارش مصوب '+zero.count_no,s.reason,user.id,user.displayName,user.displayName,user.displayName)];
 for(const r of rows){
  statements.push(db.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,item_category,unit,lot_number,current_qty,last_movement_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(r.itemId,wh.id,r.catalogId,r.sourceName,'assembly_count_baseline',r.unit,'',r.quantity,m.documentDate),db.prepare('INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES(?,?,?,?,?,?,?,?,?)').bind(version.id,r.entityKey,r.family,r.stageName,r.kind,r.catalogId,r.catalogCode,r.unit,r.provenanceKind==='counted_recovered_holder'?'counted_recovered_holder':'approved_count_baseline'),db.prepare('INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key) VALUES(?,?,?)').bind(r.itemId,version.id,r.entityKey),db.prepare("INSERT INTO inventory_count_lines(id,count_id,inventory_item_id,item_name,lot_number,unit,system_qty,actual_qty,variance_qty,notes,counted_by_user_id,counted_by_name,counted_at) VALUES(?,?,?,?,?,?,0,?,?,?,?,?,CURRENT_TIMESTAMP)").bind('ICL-'+crypto.randomUUID(),id,r.itemId,r.sourceName,'',r.unit,r.quantity,r.quantity,'Corrected!'+r.sourceRow+' · '+r.stageName,user.id,user.displayName),db.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'count_adjustment_in',?,?,?,?,?,?,?,?,?,?,?)").bind('MOV-'+crypto.randomUUID(),wh.id,r.itemId,r.sourceName,r.unit,r.quantity,'',m.documentDate,countNo,'مانده شمارش فعلی Corrected!'+r.sourceRow+'؛ مرجع '+m.sourceSha256,user.id,user.displayName));
 }
 statements.push(db.prepare("INSERT INTO inventory_count_history(id,count_id,action,detail,created_by_user_id,created_by_name) VALUES(?,?,'assembly_current_baseline',?,?,?)").bind('ICH-'+crypto.randomUUID(),id,JSON.stringify(receipt),user.id,user.displayName),db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'inventory','assembly_current_baseline','inventory_count',?,?,?,?,?,?)").bind('AUD-'+crypto.randomUUID(),id,s.reason,JSON.stringify({zeroCountId:zero.id,zeroCountNo:zero.count_no,oldItems:s.old,backupArchiveSha256:approval.archiveSha256}),JSON.stringify(receipt),user.id,user.displayName));
 return {id,receipt,statements};
}
export async function readAssemblyCountBaselineReceipt(db,id){const r=await db.prepare("SELECT detail FROM inventory_count_history WHERE count_id=? AND action='assembly_current_baseline'").bind(id).first();if(!r)fail('BASELINE_RECEIPT_NOT_FOUND');return JSON.parse(r.detail);}
