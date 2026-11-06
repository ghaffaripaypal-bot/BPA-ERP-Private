import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';

const actor={id:'usr-milad-zamani',displayName:'مالک آزمون'};
function fixture(){
  const c=setup();
  c.snapshot=()=>Object.fromEntries([['warehouses','warehouses'],['items','inventory_items'],['catalog','inventory_catalog']].map(([key,table])=>[key,c.sql.prepare('SELECT * FROM '+table).all()]));
  c.approvals=[{sourceRow:1,definitionId:'fixture:approved-stage',name:'قطعه واقعی',unit:'عدد',ownerDecisionId:'fixture-owner-approval',creationAllowed:true}];
  c.requests=[{sourceRow:1,definitionId:'fixture:approved-stage',catalogCode:'ET-REAL',name:'قطعه واقعی',unit:'عدد',lotNumber:'',ownerDecisionId:'fixture-owner-approval'}];
  c.catalogCountBefore=c.sql.prepare('SELECT COUNT(*) n FROM inventory_catalog').get().n;
  return c;
}
function officiallyIssued(c){
  c.approvals[0].name='قطعه مصوب جدید';
  c.requests[0]={...c.requests[0],name:'قطعه مصوب جدید',catalogCode:'FORMAL-ISSUED-1',externalProductId:'123',codeSource:'ANBAR_ONLINE_ASSIGNED',codeWitness:'fixture:successful-product-readback'};
}
async function prepare(c,requests=c.requests,approvals=c.approvals){
  const {prepareAssemblyStockDestinations}=await import('../app/lib/assembly-stock-destinations.mjs');
  return prepareAssemblyStockDestinations(c.db,c.snapshot(),{warehouseId:'assembly',requests,approvals,reason:'ساخت مقصد موجودی مصوب در آزمون'},actor);
}

test('reuse an exact existing master and prepare a zero-balance warehouse row without writing or producing anything',async()=>{
  const c=fixture();try{
    const before=c.sql.prepare('SELECT total_changes() n').get().n,plan=await prepare(c);
    assert.equal(c.sql.prepare('SELECT total_changes() n').get().n,before);
    assert.equal(plan.destinations[0].catalogId,'C');
    assert.equal(plan.executionExposed,false);
    await c.db.batch(plan.statements);
    const row=c.sql.prepare('SELECT * FROM inventory_items WHERE warehouse_id=?').get('assembly');
    assert.equal(row.catalog_item_id,'C');assert.equal(row.current_qty,0);assert.equal(row.unit,'عدد');assert.equal(row.lot_number,'');
    assert.equal(c.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='S'").get().current_qty,100);
    assert.equal(c.sql.prepare('SELECT COUNT(*) n FROM inventory_catalog').get().n,c.catalogCountBefore);
    assert.equal(c.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
    assert.equal(c.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,1);
  }finally{c.sql.close();}
});

test('a new business code must be formally issued and its master, zero row and provenance audit commit together',async()=>{
  const c=fixture();try{
    officiallyIssued(c);
    const plan=await prepare(c);await c.db.batch(plan.statements);
    const row=c.sql.prepare('SELECT * FROM inventory_catalog WHERE code=?').get('FORMAL-ISSUED-1');assert.equal(row.name,'قطعه مصوب جدید');assert.equal(row.base_unit,'عدد');
    assert.equal(c.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(plan.destinations[0].inventoryId).current_qty,0);
    const audit=JSON.parse(c.sql.prepare('SELECT after_data FROM audit_events').get().after_data);assert.equal(audit.sourceRow,1);assert.equal(audit.externalProductId,'123');assert.equal(audit.stockQuantity,0);assert.equal(audit.ownerDecisionId,'fixture-owner-approval');
  }finally{c.sql.close();}
});

test('an approval to create is not a guessed code, inferred stage or unknown lot permission',async()=>{
  const c=fixture();try{
    await assert.rejects(()=>prepare(c,[{...c.requests[0],catalogCode:'GUESS-1'}]),/OFFICIALLY_ISSUED_CODE_REQUIRED/);
    await assert.rejects(()=>prepare(c,[{...c.requests[0],catalogCode:''}]),/EXACT_BUSINESS_CODE_REQUIRED/);
    await assert.rejects(()=>prepare(c,[{...c.requests[0],definitionId:'different-stage'}]),/APPROVED_IDENTITY_REQUIRED/);
    await assert.rejects(()=>prepare(c,[{...c.requests[0],lotNumber:undefined}]),/EXPLICIT_LOT_REQUIRED/);
    await assert.rejects(()=>prepare(c,c.requests,[]),/APPROVED_IDENTITY_REQUIRED/);
    await assert.rejects(()=>prepare(c,[c.requests[0],c.requests[0]]),/DUPLICATE_SOURCE_DESTINATION/);
    assert.equal(c.sql.prepare('SELECT COUNT(*) n FROM inventory_items').get().n,1);
  }finally{c.sql.close();}
});

test('an existing master with a different name/unit or existing physical rows is never silently renamed or duplicated',async()=>{
  const c=fixture();try{
    c.sql.exec("UPDATE inventory_catalog SET name='هویت دیگری' WHERE id='C'");await assert.rejects(()=>prepare(c),/CATALOG_IDENTITY_CHANGED/);
    c.sql.exec("UPDATE inventory_catalog SET name='قطعه واقعی',base_unit='رول' WHERE id='C'");await assert.rejects(()=>prepare(c),/CATALOG_IDENTITY_CHANGED/);
    c.sql.exec("UPDATE inventory_catalog SET base_unit='عدد' WHERE id='C';INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('OLD','assembly','C','قطعه واقعی','عدد',0,'existing-lot')");
    await assert.rejects(()=>prepare(c),/EXISTING_ASSEMBLY_DESTINATION_REQUIRES_MAPPING/);
  }finally{c.sql.close();}
});

test('concurrent catalog or physical creation and audit failure roll back every prepared insertion',async()=>{
  for(const mutation of ['catalog','physical','audit']){const c=fixture();try{
    officiallyIssued(c);
    const plan=await prepare(c);
    if(mutation==='catalog')c.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('RACE','FORMAL-ISSUED-1','قطعه مصوب جدید','عدد')");
    if(mutation==='physical')c.sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('${plan.destinations[0].catalogId}','FORMAL-ISSUED-1','قطعه مصوب جدید','عدد');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('RACE','assembly','${plan.destinations[0].catalogId}','قطعه مصوب جدید','عدد',0)`);
    if(mutation==='audit')c.sql.exec("CREATE TRIGGER deny_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'AUDIT_REJECTED');END");
    await assert.rejects(()=>c.db.batch(plan.statements),/CONFLICT|JSON|AUDIT_REJECTED/);
    assert.equal(c.sql.prepare('SELECT COUNT(*) n FROM inventory_items WHERE id=?').get(plan.destinations[0].inventoryId).n,0);
    if(mutation==='audit')assert.equal(c.sql.prepare("SELECT COUNT(*) n FROM inventory_catalog WHERE code='FORMAL-ISSUED-1'").get().n,0);
  }finally{c.sql.close();}}
});

test('a formally issued code cannot silently duplicate an existing different-code name',async()=>{
  const c=fixture();try{
    c.requests[0]={...c.requests[0],catalogCode:'FORMAL-ISSUED-1',externalProductId:'123',codeSource:'ANBAR_ONLINE_ASSIGNED',codeWitness:'fixture:readback'};
    await assert.rejects(()=>prepare(c),/CATALOG_NAME_REQUIRES_IDENTITY_REVIEW/);
  }finally{c.sql.close();}
});
