import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';

const fixture=()=>Array.from({length:13},(_,n)=>({id:'LINE-'+n,countId:'COUNT',warehouseId:'ASSEMBLY',inventoryItemId:'RECEIPT-'+n,catalogItemId:'CAT-ES015',catalogCode:'ES015',catalogName:'Cتیغ استپلر',itemName:'Cتیغ استپلر',barcode:'',lotNumber:n<6?'LOT-A':'LOT-B',unit:'عدد',systemQty:10,actualQty:null,notes:'یادداشت '+n}));
async function module(){const m=await import('../app/lib/inventory-count-groups.mjs');assert.equal(typeof m.groupInventoryCountLines,'function','physical count lines must have a grouped presentation');return m;}
test('13 receipts become one ES015 group with exact13 IDs, visible Lots and partial counts never shown as a complete total',async()=>{
 const {groupInventoryCountLines}=await module(),rows=fixture(),before=structuredClone(rows),groups=groupInventoryCountLines(rows,{'LINE-0':{actualQty:'0',notes:'شرح'}});
 assert.equal(groups.length,1);const g=groups[0];assert.equal(g.catalogCode,'ES015');assert.equal(g.name,'Cتیغ استپلر');assert.equal(g.systemQty,130);assert.equal(g.actualQty,null);assert.equal(g.counted,1);assert.deepEqual(g.lots,['LOT-A','LOT-B']);assert.deepEqual(g.lines.map(l=>l.inventoryItemId),Array.from({length:13},(_,n)=>'RECEIPT-'+n));assert.deepEqual(rows,before);
});
test('different warehouse/unit/count/catalog and unmapped legacy lines are never merged by name or barcode',async()=>{
 const {groupInventoryCountLines}=await module(),row=fixture()[0];const lines=[row,{...row,id:'WH2',warehouseId:'OTHER'},{...row,id:'UNIT',unit:'بسته'},{...row,id:'COUNT2',countId:'OTHER'},{...row,id:'CAT2',catalogItemId:'CAT-OTHER'},...['LEGACY1','LEGACY2'].map(id=>({...row,id,catalogItemId:'',catalogCode:'',barcode:'ES015'}))];
 const groups=groupInventoryCountLines(lines,{});assert.equal(groups.length,7);assert.equal(groups.filter(g=>!g.catalogCode).length,2);
});
test('zeroing group/all writes per-line zero once, preserves notes and other drafts, and keeps the existing rows payload identity',async()=>{
 const {groupInventoryCountLines,zeroInventoryCountDraft}=await module(),rows=fixture(),draft={'LINE-0':{actualQty:'9',notes:'نگه دار'},OTHER:{actualQty:'5',notes:'دست نزن'}},before=structuredClone(draft);
 const zero=zeroInventoryCountDraft(rows,draft);assert.deepEqual(draft,before);assert.deepEqual(zero,zeroInventoryCountDraft(rows,zero));assert.deepEqual(zero.OTHER,draft.OTHER);assert.equal(zero['LINE-0'].notes,'نگه دار');assert.equal(zero['LINE-12'].notes,'یادداشت 12');
 const payload=rows.map(l=>({id:l.id,actualQty:zero[l.id].actualQty,notes:zero[l.id].notes}));assert.equal(payload.length,13);assert.equal(new Set(payload.map(r=>r.id)).size,13);assert.ok(payload.every(r=>r.actualQty==='0'));const g=groupInventoryCountLines(rows,zero)[0];assert.equal(g.actualQty,0);assert.equal(g.varianceQty,-130);assert.equal(g.counted,13);
});
test('actual API read projection returns real catalogcode while blank barcode and unmapped legacy remain distinct',async()=>{
 const {inventoryCountLineSelect}=await module();const db=new DatabaseSync(':memory:');try{
 db.exec(`CREATE TABLE inventory_counts(id TEXT,warehouse_id TEXT);CREATE TABLE inventory_count_lines(id TEXT,count_id TEXT,inventory_item_id TEXT,item_name TEXT,barcode TEXT,lot_number TEXT,unit TEXT,system_qty REAL,actual_qty REAL,variance_qty REAL,notes TEXT,counted_by_name TEXT,counted_at TEXT);CREATE TABLE inventory_items(id TEXT,warehouse_id TEXT,catalog_item_id TEXT);CREATE TABLE inventory_catalog(id TEXT,code TEXT,name TEXT);INSERT INTO inventory_counts VALUES('COUNT','ASSEMBLY');INSERT INTO inventory_items VALUES('ITEM','ASSEMBLY','CAT');INSERT INTO inventory_catalog VALUES('CAT','ES015','Cتیغ استپلر');INSERT INTO inventory_count_lines VALUES('LINE','COUNT','ITEM','Cتیغ استپلر','','','عدد',10,NULL,0,'','',''),('OLD','COUNT','MISSING','Cتیغ استپلر','ES015','','عدد',1,NULL,0,'','','');`);
 const rows=db.prepare(inventoryCountLineSelect+' WHERE c.warehouse_id=? ORDER BY l.id').all('ASSEMBLY');assert.equal(rows.length,2);const row=rows.find(r=>r.id==='LINE');assert.equal(row.catalogCode,'ES015');assert.equal(row.catalogItemId,'CAT');assert.equal(row.barcode,'');assert.equal(row.inventoryItemId,'ITEM');assert.equal(rows.find(r=>r.id==='OLD').catalogCode,'');assert.equal(rows.find(r=>r.id==='OLD').catalogItemId,'');
 }finally{db.close();}
});

test('historical signed system balance remains visible; zero yields positive variance without changing history, unknown stays unknown',async()=>{
 const {groupInventoryCountLines}=await module(),row={...fixture()[0],systemQty:-5,actualQty:0},before=structuredClone(row);
 const g=groupInventoryCountLines([row],{})[0];assert.equal(g.systemQty,-5);assert.equal(g.actualQty,0);assert.equal(g.varianceQty,5);assert.deepEqual(row,before);
 for(const systemQty of [null,'',NaN]){const unknown=groupInventoryCountLines([{...row,systemQty}],{})[0];assert.equal(unknown.systemQty,null);assert.equal(unknown.varianceQty,null);}
 const invalidActual=groupInventoryCountLines([{...row,actualQty:-1}],{})[0];assert.equal(invalidActual.actualQty,null);assert.equal(invalidActual.counted,0);
});

test('count variance cards never add quantities that use different units',async()=>{
 const {varianceQuantityByUnit,formatVarianceQuantityByUnit}=await module();
 const lines=[
  {actualQty:12,varianceQty:2,unit:'کیلوگرم'},
  {actualQty:20,varianceQty:10,unit:'عدد'},
  {actualQty:5,varianceQty:0,unit:'عدد'},
  {actualQty:1,varianceQty:-3,unit:'عدد'},
 ];
 assert.deepEqual(varianceQuantityByUnit(lines,'increase'),[{unit:'کیلوگرم',qty:2},{unit:'عدد',qty:10}]);
 assert.deepEqual(varianceQuantityByUnit(lines,'decrease'),[{unit:'عدد',qty:3}]);
 assert.equal(formatVarianceQuantityByUnit(lines,'increase',String),'2 کیلوگرم، 10 عدد');
 assert.equal(formatVarianceQuantityByUnit(lines,'decrease',String),'3 عدد');
 assert.equal(formatVarianceQuantityByUnit([],'increase',String),'0');
});
