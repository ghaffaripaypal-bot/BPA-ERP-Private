import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {warehouseLedgerFixture} from './fixtures/warehouse-ledger98-api.mjs';

// Reuse the existing purchase API fixture (real migrations in node:sqlite, stubbed auth).
async function purchaseFixture(){
 const file=new URL('./purchase-receipts-api.test.mjs',import.meta.url);
 let source=fs.readFileSync(file,'utf8').split('\ntest(')[0];
 source=source.replace('const root=new URL(\'../\',import.meta.url)',`const root=new URL(${JSON.stringify(new URL('../',import.meta.url).href)})`).replace(/from (['"])(\.\.?\/[^'"]+)\1/g,(_,q,p)=>'from '+JSON.stringify(new URL(p,file).href)).replace("from 'typescript'",'from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 return import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {api,fixture,post,line,stored};export const sql=()=>db;export const setActor=id=>{actor={...actor,id}};').toString('base64'));
}

test('a purchase receipt stores its invoice number on every received movement, not only on the header',async()=>{
 const f=await purchaseFixture();f.fixture();const db=f.sql();
 const created=await f.post({action:'create',items:[{...f.line,quantity:2},{...f.line,catalogItemId:'D',itemName:'دیگر',quantity:3}]});
 assert.equal(created.status,201,await created.clone().text());
 const id=(await created.clone().json()).documentId;
 db.prepare("UPDATE purchase_requests SET status='purchased',buyer_user_id='usr-saghian',buyer_name='خریدار آزمون' WHERE id=?").run(id);
 f.setActor('usr-ghavamzadeh');
 const receiptLines=f.stored(id).map((item,index)=>({lineId:item.lineId,quantity:index?3:2,lotNumber:'INV-LOT-'+index}));
 const received=await f.post({action:'mark-received',id,receiptLines,invoiceNo:'  ۰۰۲۳/ب  '});
 assert.equal(received.status,200,await received.clone().text());
 const movements=db.prepare('SELECT reference_no AS referenceNo,invoice_no AS invoiceNo FROM inventory_movements ORDER BY lot_number').all();
 assert.equal(movements.length,2,'each received line gets its own movement');
 assert.deepEqual(movements.map(row=>row.invoiceNo),['۰۰۲۳/ب','۰۰۲۳/ب']);
 assert.ok(movements.every(row=>row.referenceNo&&row.referenceNo!==row.invoiceNo),'the purchase request number stays the document reference');
 assert.equal(db.prepare('SELECT invoice_no FROM purchase_receipts').get().invoice_no,'۰۰۲۳/ب');
});

test('the item cardex returns the invoice number and keeps rows without one valid and empty',async()=>{
 const f=await warehouseLedgerFixture();
 try{
  f.db.exec(`INSERT INTO inventory_catalog(id,code,name) VALUES('CP','CP','قطعهٔ خرید');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
      VALUES('P1','W1','CP','قطعهٔ خرید','عدد','LOT-P',12);`);
  f.db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,invoice_no,created_by_user_id,created_by_name)
    VALUES('INV-IN','in','W1','P1','قطعهٔ خرید','عدد',5,'LOT-P','1405/09/01','PR-100','00034/ب','RELEASE-TEST','آزمایش')`).run();
  f.movement('LEGACY-IN',{item:'P1',quantity:7,lot:'LOT-P',reference:'PR-OLD'});
  const response=await f.raw('catalogItemId=CP&warehouseId=W1');
  assert.equal(response.status,200,await response.clone().text());
  const {cardex}=await response.json();
  const byId=new Map(cardex.entries.map(entry=>[entry.id,entry]));
  assert.equal(byId.get('INV-IN').invoiceNo,'00034/ب');
  assert.equal(byId.get('INV-IN').referenceNo,'PR-100');
  assert.equal(byId.get('LEGACY-IN').invoiceNo,'');
  assert.equal(byId.get('LEGACY-IN').referenceNo,'PR-OLD');
  assert.deepEqual([cardex.totalIn,cardex.totalOut,cardex.balance,cardex.reconciliationDifference],[12,0,12,0]);
 }finally{f.close()}
});

test('an ordinary inbound entry keeps the typed invoice number in both the document and the invoice value',async()=>{
 const f=await warehouseLedgerFixture();
 try{
  f.db.exec(`INSERT INTO inventory_catalog(id,code,name) VALUES('CP','CP','قطعهٔ خرید');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
      VALUES('P1','W1','CP','قطعهٔ خرید','عدد','LOT-P',10);`);
  const response=await f.post({action:'record-movement',movementType:'in',warehouseId:'W1',catalogItemId:'CP',lotNumber:'LOT-P',quantity:2,movementDate:'1405/09/02',referenceNo:' 00051/ب '});
  assert.equal(response.status,201,await response.clone().text());
  const row=f.db.prepare("SELECT reference_no AS referenceNo,invoice_no AS invoiceNo FROM inventory_movements WHERE movement_date='1405/09/02'").get();
  assert.deepEqual({...row},{referenceNo:'00051/ب',invoiceNo:'00051/ب'});
  const {cardex}=await (await f.raw('catalogItemId=CP&warehouseId=W1')).json();
  assert.equal(cardex.entries.at(-1).invoiceNo,'00051/ب');
  // A blank invoice field must not invent text for later rows.
  const blank=await f.post({action:'record-movement',movementType:'in',warehouseId:'W1',catalogItemId:'CP',lotNumber:'LOT-P',quantity:1,movementDate:'1405/09/03',referenceNo:''});
  assert.equal(blank.status,201,await blank.clone().text());
  assert.equal(f.db.prepare("SELECT invoice_no FROM inventory_movements WHERE movement_date='1405/09/03'").get().invoice_no,'');
 }finally{f.close()}
});
