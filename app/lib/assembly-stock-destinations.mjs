import {isAssemblyMaintenanceOwner} from './assembly-maintenance-policy.mjs';

export class AssemblyDestinationError extends Error {
  constructor(code,status=409){super(code);this.name='AssemblyDestinationError';this.status=status;}
}
const fail=code=>{throw new AssemblyDestinationError(code);};
const text=value=>typeof value==='string'&&value.trim()===value&&value.length>0&&value.length<=500;
const conflict="json('ASSEMBLY_DESTINATION_CONFLICT')";

/** Prepare only. The snapshot, approvals and code witnesses must be verified
 * server evidence, never claims accepted from an HTTP payload. This module
 * does not publish a write route, execute statements or verify live backup.
 * New catalog + zero stock row + audit belong to the caller's one atomic,
 * idempotent operation. A subsequent correction supplies counted quantities.
 */
export async function prepareAssemblyStockDestinations(db,snapshot,request,user){
 if(!isAssemblyMaintenanceOwner(user)||!text(user.displayName))throw new AssemblyDestinationError('OWNER_REQUIRED',403);
  if(!snapshot||['warehouses','catalog','items'].some(k=>!Array.isArray(snapshot[k])))fail('COMPLETE_DESTINATION_SNAPSHOT_REQUIRED');
  for(const key of ['warehouses','catalog','items'])if(new Set(snapshot[key].map(r=>r.id)).size!==snapshot[key].length||snapshot[key].some(r=>!text(r.id)))fail('DUPLICATE_OR_MISSING_SNAPSHOT_ID');
  const wh=snapshot.warehouses.filter(w=>w.id===request?.warehouseId&&w.code==='WH-ASSEMBLY'&&w.is_active===1);
  if(wh.length!==1)fail('ACTIVE_ASSEMBLY_WAREHOUSE_REQUIRED');
  if(!Array.isArray(request.requests)||!request.requests.length||!Array.isArray(request.approvals)||!text(request.reason)||request.reason.length<5)fail('EXPLICIT_DESTINATIONS_AND_REASON_REQUIRED');
  const sourceRows=new Set(),codes=new Set(),names=new Set(),destinations=[],statements=[];
  if(new Set(request.approvals.map(a=>a.sourceRow)).size!==request.approvals.length)fail('DUPLICATE_OWNER_APPROVAL');
  statements.push(db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='WH-ASSEMBLY' AND is_active=1) THEN 1 ELSE ${conflict} END`).bind(wh[0].id));
  for(const r of request.requests){
    if(!Number.isSafeInteger(r.sourceRow)||r.sourceRow<1||sourceRows.has(r.sourceRow))fail('DUPLICATE_SOURCE_DESTINATION');sourceRows.add(r.sourceRow);
    const a=request.approvals.find(a=>a.sourceRow===r.sourceRow);
    if(!a||a.creationAllowed!==true||!text(a.ownerDecisionId)||!text(a.definitionId)||!text(a.name)||!text(a.unit)||r.ownerDecisionId!==a.ownerDecisionId||r.definitionId!==a.definitionId||r.name!==a.name||r.unit!==a.unit)fail('APPROVED_IDENTITY_REQUIRED');
    if(typeof r.lotNumber!=='string'||r.lotNumber.length>200)fail('EXPLICIT_LOT_REQUIRED');
    if(!text(r.catalogCode)||!/^[A-Z0-9-]+$/.test(r.catalogCode))fail('EXACT_BUSINESS_CODE_REQUIRED');
    if(codes.has(r.catalogCode))fail('DUPLICATE_CATALOG_DESTINATION');codes.add(r.catalogCode);
    if(names.has(r.name))fail('DUPLICATE_CATALOG_DESTINATION');names.add(r.name);
    const matches=snapshot.catalog.filter(c=>String(c.code).toUpperCase()===r.catalogCode);
    if(matches.length>1)fail('CATALOG_CODE_NOT_UNIQUE');
    const c=matches[0];
    if(c&&(c.code!==r.catalogCode||c.name!==r.name||c.base_unit!==r.unit||c.is_active!==1))fail('CATALOG_IDENTITY_CHANGED');
    if(!c&&(r.codeSource!=='ANBAR_ONLINE_ASSIGNED'||!/^\d+$/.test(r.externalProductId||'')||!text(r.codeWitness)))fail('OFFICIALLY_ISSUED_CODE_REQUIRED');
    if(!c&&snapshot.catalog.some(item=>item.name===r.name))fail('CATALOG_NAME_REQUIRES_IDENTITY_REVIEW');
    if(c&&snapshot.items.some(i=>i.warehouse_id===wh[0].id&&i.catalog_item_id===c.id))fail('EXISTING_ASSEMBLY_DESTINATION_REQUIRES_MAPPING');
    const catalogId=c?.id||'CAT-'+crypto.randomUUID(),inventoryId='ITEM-'+crypto.randomUUID();
    if(c)statements.push(db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM inventory_catalog WHERE code=? COLLATE NOCASE)=1 AND EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND name=? AND base_unit=? AND is_active=1) THEN 1 ELSE ${conflict} END`).bind(r.catalogCode,c.id,c.code,c.name,c.base_unit));
    else statements.push(
      db.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM inventory_catalog WHERE code=? COLLATE NOCASE OR name=?) THEN 1 ELSE ${conflict} END`).bind(r.catalogCode,r.name),
      db.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit,description,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?)').bind(catalogId,r.catalogCode,r.name,r.unit,'مرجع کد واقعی: '+r.codeWitness,user.id,user.displayName),
    );
    statements.push(
      db.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM inventory_items WHERE warehouse_id=? AND catalog_item_id=?) THEN 1 ELSE ${conflict} END`).bind(wh[0].id,catalogId),
      db.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES(?,?,?,?,?,?,0)').bind(inventoryId,wh[0].id,catalogId,r.name,r.unit,r.lotNumber),
    );
    const result={sourceRow:r.sourceRow,definitionId:r.definitionId,ownerDecisionId:r.ownerDecisionId,catalogCode:r.catalogCode,catalogId,inventoryId,warehouseId:wh[0].id,name:r.name,unit:r.unit,lotNumber:r.lotNumber,stockQuantity:0,catalogWasCreated:!c,externalProductId:r.externalProductId||null,codeWitness:r.codeWitness||null};
    destinations.push(result);
    statements.push(db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'inventory','create_assembly_destination','inventory_item',?,?,?,?,?,?)")
      .bind('AUD-'+crypto.randomUUID(),inventoryId,request.reason,JSON.stringify({catalog:c||null,inventory:null}),JSON.stringify(result),user.id,user.displayName));
  }
  return {statements,destinations,executionExposed:false,stockMovementsCreated:0,requiresBeforeExecution:['CURRENT_WRITE_ROLE_AND_WAREHOUSE_PERMISSION','VERIFIED_OWNER_IDENTITY_AND_ACTUAL_CODE_WITNESS','REVIEWED_COMPLETE_CORRECTION_PLAN','SAME_DAY_BACKUP_AND_INDEPENDENT_RESTORE_PROOF']};
}
