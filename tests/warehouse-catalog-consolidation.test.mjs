import assert from 'node:assert/strict';
import {test} from 'node:test';
import {warehouseLedgerFixture} from './fixtures/warehouse-ledger98-api.mjs';
import {inventoryCountLineSelect,groupInventoryCountLines} from '../app/lib/inventory-count-groups.mjs';
import {purchaseReceiptCatalog} from '../app/lib/purchase-catalog.mjs';
import {prepareBackupRestore} from '../app/lib/backup-restore-plan.mjs';

const source = 'CAT-E439A4E4-B';
const target = 'CAT-EE20C015-6';
const lot = 'TYVEK-SOURCE';
const action = 'inventory-catalog-consolidation';
const defaultCode='EP045';
const grantOwner = f => {
  f.state.user.id = 'usr-milad-zamani';
  f.state.user.roleTitle = 'ممیز جامع سامانه';
  f.state.user.permissions = [{viewId:'admin',canView:1},{viewId:'admin:system-owner',canView:1}];
};

async function fixture() {
  const f = await warehouseLedgerFixture();
  grantOwner(f);
  f.db.exec(`
    UPDATE inventory_items SET catalog_item_id='CB' WHERE id='U1';
    INSERT INTO inventory_catalog(id,code,name,base_unit,barcode) VALUES
      ('${source}','EP045','تایوک چاپدار تروکار سایز 12','عدد','EP045'),
      ('${target}','ET056','تایوک چاپ‌دار تروکار سایز 12','عدد','ET056'),
      ('EP049-UNRELATED','EP049','کالای دیگر','عدد','EP049'),
      ('HISTORIC-UNRELATED','ITM-UNRELATED','بارکد پیشین','عدد','EP045');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES
      ('${lot}','W1','${source}','تایوک چاپدار تروکار سایز 12','عدد','FIRST',25),
      ('TYVEK-SOURCE-ZERO','W2','${source}','تایوک چاپدار تروکار سایز 12','عدد','FOURTH',0),
      ('TYVEK-TARGET','W1','${target}','تایوک چاپ‌دار تروکار سایز 12','عدد','SECOND',3),
      ('TYVEK-OTHER-WAREHOUSE','W2','${target}','تایوک چاپ‌دار تروکار سایز 12','عدد','THIRD',2);
    INSERT INTO products(id,code,name,bom_status) VALUES('THE-PRODUCT','BPD-12','تروکار دوقلو ۱۲','active');
    INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('APPROVED-BOM','THE-PRODUCT',5,'active');
    INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,catalog_item_id,quantity,unit)
      VALUES('APPROVED-LINE','APPROVED-BOM','تایوک چاپ‌دار تروکار سایز 12','ET056','${target}',1,'عدد');
    INSERT INTO inventory_counts(id,count_no,warehouse_id,warehouse_name,count_date,status,created_by_user_id,created_by_name)
      VALUES('TYVEK-COUNT','TYVEK-COUNT','W2','انبار دوم','1405/08/01','approved','RELEASE-TEST','آزمون');
    INSERT INTO inventory_count_lines(id,count_id,inventory_item_id,item_name,unit,system_qty,actual_qty,variance_qty)
      VALUES('TYVEK-COUNT-LINE','TYVEK-COUNT','TYVEK-SOURCE-ZERO','تایوک چاپدار تروکار سایز 12','عدد',0,0,0);
  `);
  f.movement('ORIGINAL',{type:'initial_import',item:lot,quantity:25,lot:'FIRST',reference:'OPENING'});
  f.movement('CANONICAL-IN',{item:'TYVEK-TARGET',quantity:7,lot:'SECOND',reference:'IN'});
  f.movement('CANONICAL-OUT',{type:'out',item:'TYVEK-TARGET',quantity:4,lot:'SECOND',reference:'OUT'});
  f.movement('CANONICAL-OTHER',{warehouse:'W2',item:'TYVEK-OTHER-WAREHOUSE',quantity:2,lot:'THIRD',reference:'IN2'});
  return f;
}

async function snapshot(f,sourceCode=defaultCode) {
  const response = await f.post({action,mode:'preview',sourceCode});
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
}

const operation = (f,mode,token,sourceCode=defaultCode) => f.post({action,mode,token,sourceCode});

test('one canonical code shows all independent signed movements and separate Lots, with original rows preserved', async () => {
  const f = await fixture();
  try {
    const immutableRows = () => Object.fromEntries(['inventory_movements','inventory_count_lines','bom_lines'].map(table => [table,f.db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()]));
    const before = immutableRows();
    const stockRows = () => f.db.prepare('SELECT * FROM inventory_items ORDER BY id').all().map(row => ({...row}));
    const originalLots = stockRows();
    const originalCatalog = f.db.prepare('SELECT rowid,* FROM inventory_catalog ORDER BY rowid').all();
    const {token} = await snapshot(f);
    const applied = await operation(f,'apply',token);
    assert.equal(applied.status,200,await applied.clone().text());
    assert.equal((await applied.json()).state,'applied');
    assert.equal((await (await operation(f,'apply',token)).json()).state,'already-applied');
    const response = await (await f.raw(`catalogItemId=${target}`)).json();
    assert.equal(response.cardex.catalogItem.code,'ET056');
    assert.deepEqual([response.cardex.balance,response.cardex.totalIn,response.cardex.totalOut],[30,34,4]);
    assert.deepEqual(response.cardex.entries.map(row => [row.id,row.lotNumber,row.movementDate,Boolean(row.createdAt),row.incomingQty,row.outgoingQty]).sort(),[
      ['CANONICAL-IN','SECOND','1405/08/01',true,7,0],['CANONICAL-OTHER','THIRD','1405/08/01',true,2,0],
      ['CANONICAL-OUT','SECOND','1405/08/01',true,0,4],['ORIGINAL','FIRST','1405/08/01',true,25,0]
    ]);
    assert.deepEqual(immutableRows(),before);
    assert.deepEqual(stockRows(),originalLots.map(row => row.catalog_item_id===source?{...row,catalog_item_id:target}:row));
    assert.equal(f.db.prepare('SELECT id FROM inventory_catalog WHERE id=?').get(source),undefined);
    assert.equal(f.db.prepare("SELECT is_active AS active FROM inventory_catalog WHERE code='EP049'").get().active,1);
    assert.equal((await (await f.raw(`catalogItemId=${target}&warehouseId=W1`)).json()).cardex.balance,28);
    assert.equal((await (await f.raw(`catalogItemId=${target}&warehouseId=W2`)).json()).cardex.balance,2);
    assert.deepEqual((await (await f.raw(`catalogItemId=${source}`)).json()).cardex,response.cardex);
    const list = await (await f.raw()).json();
    assert.deepEqual(list.catalogItems.filter(row=>[source,target].includes(row.id)&&row.isActive).map(row=>[row.code,row.onHandQty]),[['ET056',30]]);
    const countLines = f.db.prepare(`${inventoryCountLineSelect} WHERE l.count_id='TYVEK-COUNT'`).all();
    const [count] = groupInventoryCountLines(countLines);
    assert.equal(count.catalogCode,'ET056');
    assert.equal(count.lines[0].id,'TYVEK-COUNT-LINE');
    assert.equal(count.lines[0].itemName,'تایوک چاپدار تروکار سایز 12');
    f.state.manager = false;
    f.state.user.id = 'RELEASE-TEST';
    f.state.user.roleTitle = 'انباردار';
    f.state.user.permissions = [];
    assert.equal((await f.raw(`catalogItemId=${source}&warehouseId=W2`)).status,403);
    assert.equal((await (await f.raw(`catalogItemId=${source}&warehouseId=W1`)).json()).cardex.balance,28);
    f.state.manager = true;
    grantOwner(f);
    assert.equal((await f.post({action:'set-catalog-item-active',id:source,isActive:true})).status,404);
    assert.equal((await f.post({action:'create-catalog-item',code:'EP045',name:'تعریف مجدد تایوک',baseUnit:'عدد'})).status,409);
    assert.equal((await f.post({action:'create-catalog-item',code:'ITM-OTHER',name:'تایوک چاپدار تروکار سایز 12',baseUnit:'عدد'})).status,409);
    assert.equal((await f.post({action:'update-catalog-item',id:'EP049-UNRELATED',code:'EP049',name:'تایوک چاپدار تروکار سایز 12',baseUnit:'عدد'})).status,409);
    assert.equal((await f.post({action:'set-catalog-item-active',id:target,isActive:false})).status,409);
    assert.throws(() => f.db.prepare('UPDATE inventory_items SET catalog_item_id=? WHERE id=?').run(source,lot),/INVENTORY_CATALOG_RETIRED/);
    assert.throws(() => f.db.prepare(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit)
      VALUES('STALE-STOCK','W1',?,'تایوک چاپدار تروکار سایز 12','عدد')`).run(source),/INVENTORY_CATALOG_RETIRED/);
    assert.throws(() => f.db.prepare('UPDATE bom_lines SET catalog_item_id=? WHERE id=?').run(source,'APPROVED-LINE'),/INVENTORY_CATALOG_RETIRED/);
    assert.throws(() => f.db.prepare('UPDATE bom_lines SET item_code=? WHERE id=?').run('EP045','APPROVED-LINE'),/INVENTORY_CATALOG_RETIRED/);
    assert.throws(() => f.db.prepare('DELETE FROM inventory_catalog WHERE id=?').run(target),/INVENTORY_CATALOG_CONSOLIDATION_LOCKED/);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM audit_events WHERE action=?').get(`${action}:apply`).n,1);
    const reversed = await operation(f,'reverse',(await snapshot(f)).token);
    assert.equal(reversed.status,200,await reversed.clone().text());
    assert.equal((await reversed.json()).state,'reversed');
    assert.deepEqual(stockRows(),originalLots);
    assert.deepEqual(f.db.prepare('SELECT rowid,* FROM inventory_catalog ORDER BY rowid').all(),originalCatalog);
    assert.deepEqual(immutableRows(),before);
  } finally { f.close(); }
});

test('old operational references and new activity on a merged lot prevent changing its identity', async () => {
  const f = await fixture();
  try {
    f.db.exec(`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,status,created_by_user_id,created_by_name)
      VALUES('TYVEK-FROZEN','W1','${source}','تایوک', 'seed','ORDER','LINE',1,'cancelled','RELEASE-TEST','آزمون')`);
    const ref = await f.post({action,mode:'preview',sourceCode:defaultCode});
    assert.equal(ref.status,409);
    assert.equal((await ref.json()).code,'INVENTORY_CONSOLIDATION_DEPENDENCY_CONFLICT');
    f.db.exec("DELETE FROM stock_reservations WHERE id='TYVEK-FROZEN'");
    assert.equal((await operation(f,'apply',(await snapshot(f)).token)).status,200);
    f.movement('NEW-OUT',{type:'out',item:lot,quantity:1,lot:'FIRST',reference:'NEW'});
    const reversal = await f.post({action,mode:'preview',sourceCode:defaultCode});
    assert.equal(reversal.status,409);
    assert.equal((await reversal.json()).code,'INVENTORY_CONSOLIDATION_DEPENDENCY_CONFLICT');
    assert.equal(f.db.prepare('SELECT catalog_item_id AS id FROM inventory_items WHERE id=?').get(lot).id,target);
  } finally { f.close(); }
});

test('a stale normal receipt cannot recreate the old stock and name-only seeds do not guess an identity', async () => {
  const f = await fixture();
  try {
    const {token} = await snapshot(f);
    let mergedBeforeReceiptWrite = false;
    f.beforeWrite(async () => {
      assert.equal((await operation(f,'apply',token)).status,200);
      mergedBeforeReceiptWrite = true;
    });
    const incoming = await f.post({action:'record-movement',movementType:'in',warehouseId:'W1',catalogItemId:source,
      lotNumber:'NEW-LOT',quantity:1,movementDate:'1405/08/05'});
    assert.ok(mergedBeforeReceiptWrite);
    assert.equal(incoming.status,409,await incoming.clone().text());
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM inventory_items WHERE lot_number='NEW-LOT'").get().n,0);
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE lot_number='NEW-LOT'").get().n,0);
    f.db.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,barcode,current_qty) VALUES
      ('UNLINKED-OLD-LABEL','W1','تایوک چاپدار تروکار سایز 12','عدد','',0),
      ('UNLINKED-OLD-BARCODE','W1','برچسب فیزیکی ناشناس','عدد','EP045',0),
      ('UNLINKED-OTHER','W1','کالای قابل نگاشت','عدد','',6);`);
    assert.equal((await f.post({action:'set-catalog-item-active',id:'EP049-UNRELATED',isActive:true})).status,200);
    assert.equal(f.db.prepare("SELECT catalog_item_id AS id FROM inventory_items WHERE id='UNLINKED-OLD-LABEL'").get().id,'');
    assert.equal(f.db.prepare("SELECT catalog_item_id AS id FROM inventory_items WHERE id='UNLINKED-OLD-BARCODE'").get().id,'');
    assert.equal(f.db.prepare("SELECT code FROM inventory_catalog WHERE id='HISTORIC-UNRELATED'").get().code,'ITM-UNRELATED');
    assert.notEqual(f.db.prepare("SELECT catalog_item_id AS id FROM inventory_items WHERE id='UNLINKED-OTHER'").get().id,'');
    await assert.rejects(purchaseReceiptCatalog(f.state.adapter,{itemName:'تایوک چاپدار تروکار سایز 12',unit:'عدد',freeTextVersion:1},
      f.state.user,new Map(),'REQUEST'),/ET056/);
    const explicit = await purchaseReceiptCatalog(f.state.adapter,{catalogItemId:target,itemName:'تایوک چاپ‌دار تروکار سایز 12',unit:'عدد'},f.state.user,new Map(),'REQUEST');
    assert.equal(explicit.item.catalogItemId,target);
    assert.equal((await f.post({action:'create-catalog-item',code:'EP051',name:'تایوک چاپدار تروکار سایز 12',baseUnit:'رول'})).status,200);
  } finally { f.close(); }
});

test('a write-side discrepancy rolls back the catalog deletion, stock, and audit as one unit', async () => {
  const f = await fixture();
  try {
    f.db.exec(`CREATE TRIGGER unintended_scope_mutation AFTER DELETE ON inventory_catalog
      WHEN OLD.id='${source}' BEGIN UPDATE inventory_items SET current_qty=24 WHERE id='${lot}'; END;`);
    const {token}=await snapshot(f);
    const response=await operation(f,'apply',token);
    assert.equal(response.status,409,await response.clone().text());
    assert.equal(f.db.prepare('SELECT code FROM inventory_catalog WHERE id=?').get(source).code,'EP045');
    assert.equal(f.db.prepare('SELECT catalog_item_id AS id FROM inventory_items WHERE id=?').get(lot).id,source);
    assert.equal(f.db.prepare('SELECT current_qty AS qty FROM inventory_items WHERE id=?').get(lot).qty,25);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM audit_events WHERE action=?').get(`${action}:apply`).n,0);
  } finally {f.close();}
});

test('all six reviewed tool pairs atomically retain distinct stock rows and signed balances', async () => {
  const f=await fixture();
  try{
    const pairs=f.db.prepare("SELECT * FROM inventory_catalog_consolidation_pairs WHERE history_policy='stock' ORDER BY source_code").all();
    assert.deepEqual(pairs.map(p=>[p.source_code,p.target_code]),[
      ['EO1016','EO1011'],['EO946','EO933'],['EO967','EO952'],['EO966','EO962'],['EO974','EO942'],['EO981','EO935']
    ].sort((a,b)=>a[0].localeCompare(b[0])));
    const insertMaster=f.db.prepare('INSERT INTO inventory_catalog(id,code,name,barcode,category,base_unit) VALUES(?,?,?,?,?,?)');
    const insertStock=f.db.prepare(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
      VALUES(?,?,?,?,?,?,?)`);
    for (const [index,pair] of pairs.entries()) {
      assert.equal(pair.unit,'عدد');
      for (const side of ['source','target'])insertMaster.run(...['id','code','name','barcode','category'].map(field=>pair[`${side}_${field}`]),pair.unit);
      insertStock.run(`L-${index}-old`,'W1',pair.source_id,pair.source_name,pair.unit,`LOT-${index}-OLD`,-index);
      insertStock.run(`L-${index}-new`,'W1',pair.target_id,pair.target_name,pair.unit,`LOT-${index}-NEW`,2*index);
    }
    const read=data=>f.db.prepare(`SELECT rowid,* FROM ${data} ORDER BY rowid`).all().map(row=>({...row}));
    const beforeStock=read('inventory_items'),beforeCatalog=read('inventory_catalog'),beforeHistory=read('inventory_movements');
    for (const [index,pair] of pairs.entries()) {
      const {token,balances}=await snapshot(f,pair.source_code);
      assert.deepEqual(balances,[{warehouseId:'W1',quantity:index}]);
      const apply=await operation(f,'apply',token,pair.source_code);
      assert.equal(apply.status,200,await apply.clone().text());
      assert.equal((await(await operation(f,'apply',token,pair.source_code)).json()).state,'already-applied');
      assert.equal((await(await f.raw(`catalogItemId=${pair.source_id}`)).json()).cardex.balance,index);
      assert.equal(f.db.prepare('SELECT id FROM inventory_catalog WHERE id=?').get(pair.source_id),undefined);
    }
    assert.deepEqual(read('inventory_movements'),beforeHistory);
    assert.deepEqual(read('inventory_items'),beforeStock.map(row=>{
      const pair=pairs.find(value=>value.source_id===row.catalog_item_id);
      return pair?{...row,catalog_item_id:pair.target_id}:row;
    }));
    for (const pair of pairs.toReversed()) {
      const reversed=await operation(f,'reverse',(await snapshot(f,pair.source_code)).token,pair.source_code);
      assert.equal(reversed.status,200,await reversed.clone().text());
    }
    assert.deepEqual(read('inventory_items'),beforeStock);
    assert.deepEqual(read('inventory_catalog'),beforeCatalog);
    assert.equal((await f.post({action,mode:'preview',sourceCode:'EP049'})).status,404);
  }finally{f.close();}
});

test('one pair reverses safely when an unrelated JSON restore reused its old SQLite rowid', async () => {
  const f=await fixture();
  try{
    const pair=f.db.prepare("SELECT * FROM inventory_catalog_consolidation_pairs WHERE source_code='EO946'").get();
    const master=f.db.prepare('INSERT INTO inventory_catalog(id,code,name,barcode,category,base_unit) VALUES(?,?,?,?,?,?)');
    for (const side of ['target','source'])master.run(...['id','code','name','barcode','category'].map(field=>pair[`${side}_${field}`]),pair.unit);
    f.db.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES(?,?,?,?,?,?)')
      .run('TOOL-OLD','W1',pair.source_id,pair.source_name,pair.unit,4);
    const {rowid:oldRowId,...original}=f.db.prepare('SELECT rowid,* FROM inventory_catalog WHERE id=?').get(pair.source_id);
    for(const code of [defaultCode,pair.source_code])assert.equal((await operation(f,'apply',(await snapshot(f,code)).token,code)).status,200);
    const current={system:'BPA ERP',format:'bpa-backup-v1',tables:['inventory_catalog'],data:{inventory_catalog:f.db.prepare('SELECT * FROM inventory_catalog ORDER BY rowid').all()}};
    const newSnapshot=structuredClone(current);
    newSnapshot.data.inventory_catalog.find(row=>row.code==='EP049').description='تغییر بی‌ارتباط';
    const plan=await prepareBackupRestore(f.state.adapter,newSnapshot,current,current.tables);
    await f.state.adapter.batch(plan.statements);
    const occupant=f.db.prepare('SELECT rowid,* FROM inventory_catalog WHERE rowid=?').get(oldRowId);
    assert.ok(occupant);
    const reversal=await operation(f,'reverse',(await snapshot(f,pair.source_code)).token,pair.source_code);
    assert.equal(reversal.status,200,await reversal.clone().text());
    assert.deepEqual(f.db.prepare('SELECT rowid,* FROM inventory_catalog WHERE rowid=?').get(oldRowId),occupant);
    assert.deepEqual({...f.db.prepare('SELECT * FROM inventory_catalog WHERE id=?').get(pair.source_id)},original);
    assert.equal(f.db.prepare('SELECT catalog_item_id AS id FROM inventory_items WHERE id=?').get('TOOL-OLD').id,pair.source_id);
    assert.equal(f.db.prepare('SELECT 1 FROM inventory_catalog WHERE id=?').get(source),undefined);
  }finally{f.close();}
});

test('rejects unauthorized users, conflicting identities and edits immediately before the write', async () => {
  const f = await fixture();
  try {
    f.state.user.id='RELEASE-TEST';
    f.state.user.permissions=[];
    assert.equal((await f.post({action,mode:'preview',sourceCode:defaultCode})).status,403);
    grantOwner(f);
    f.db.prepare("UPDATE inventory_catalog SET base_unit='رول' WHERE id=?").run(source);
    assert.equal((await f.post({action,mode:'preview',sourceCode:defaultCode})).status,409);
    f.db.prepare("UPDATE inventory_catalog SET base_unit='عدد' WHERE id=?").run(source);
    const {token} = await snapshot(f);
    f.beforeWrite(() => f.db.prepare('UPDATE inventory_items SET current_qty=24 WHERE id=?').run(lot));
    assert.equal((await operation(f,'apply',token)).status,409);
    assert.equal(f.db.prepare('SELECT catalog_item_id AS id FROM inventory_items WHERE id=?').get(lot).id,source);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM audit_events WHERE action=?').get(`${action}:apply`).n,0);
  } finally { f.close(); }
});
