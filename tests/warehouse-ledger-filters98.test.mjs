import test from 'node:test';
import assert from 'node:assert/strict';
import {warehouseLedgerFixture} from './fixtures/warehouse-ledger98-api.mjs';

test('unlinked assembly output cardex requires exact routed stock, warehouse and history permission',async()=>{
 const f=await warehouseLedgerFixture();
 try{
  f.db.exec(`UPDATE warehouses SET code='WH-ASSEMBLY' WHERE id='W1';
    INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes)
      VALUES('TEST-MOD','1405/09/02','آزمون','رابط','محصول','آزمون',10,10,'07:00','08:00',60);
    INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','TEST','1405/01/01','آزمون','test','test');
    INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('V','E','stapler','رابط','module','عدد','linked');
    INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('ASMOUT-TEST-MOD','W1','رابط','عدد',8),('ASMOUT-FAKE','W1','رابط','عدد',80);
    INSERT INTO assembly_record_routes VALUES('TEST-MOD','V','E');
    INSERT INTO assembly_flow_stock_entities VALUES('ASMOUT-TEST-MOD','V','E');`);
  for(const [id,item,warehouse,type,quantity] of [
    ['OUTPUT','ASMOUT-TEST-MOD','W1','production_output',10],['USED','ASMOUT-TEST-MOD','W1','out',2],
    ['UNRELATED','ASMOUT-FAKE','W1','in',80],['OTHER-SCOPE','ASMOUT-TEST-MOD','W2','in',100]
  ])f.movement(id,{item,warehouse,type,quantity,reference:id});
  f.state.manager=false;
  const stock=await f.raw('section=stock');
  assert.equal(stock.status,200,await stock.clone().text());
  const stockRows=(await stock.json()).items;
  assert.equal(stockRows.find(i=>i.id==='ASMOUT-TEST-MOD').outputCardex,1);
  assert.equal(stockRows.find(i=>i.id==='ASMOUT-FAKE').outputCardex,0);
  const query='stockItemId=ASMOUT-TEST-MOD&warehouseId=W1';
  const response=await f.raw(query);
  assert.equal(response.status,200,await response.clone().text());
  const {cardex}=await response.json();
  assert.equal(cardex.catalogItem,undefined);
  assert.deepEqual(cardex.stockItem,{id:'ASMOUT-TEST-MOD',name:'رابط',baseUnit:'عدد'});
  assert.deepEqual([cardex.totalIn,cardex.totalOut,cardex.balance,cardex.reconciliationDifference],[10,2,8,0]);
  assert.deepEqual(cardex.reconciliation,[]);
  assert.deepEqual(cardex.entries.map(e=>e.id).sort(),['OUTPUT','USED']);
  assert.equal((await f.raw('stockItemId=ASMOUT-TEST-MOD')).status,400);
  assert.equal((await f.raw(query+'&catalogItemId=CA')).status,400);
  assert.equal((await f.raw('stockItemId=ASMOUT-FAKE&warehouseId=W1')).status,404);
  assert.equal((await f.raw('stockItemId=ASMOUT-TEST-MOD&warehouseId=W2')).status,403);
  f.state.denied.add('warehouse:history:view');
  assert.equal((await f.raw(query)).status,403);
 }finally{f.close();}
});

test('assembly output and cardex share only the unambiguous prior code for the exact routed stage',async()=>{
 const f=await warehouseLedgerFixture();
 try{
  f.db.exec(`DELETE FROM inventory_movements;
    UPDATE warehouses SET code='WH-ASSEMBLY' WHERE id='W1';
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
      ('CANNULA','WIP-CANNULA','کانولا شیرخورده سایز 10','عدد'),('ALT','WIP-ALT','کالای متعارض','عدد');
    INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','TEST','1405/01/01','آزمون','test','test');
    INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES
      ('V','CANNULA-STAGE','trocar','کانولا شیرخورده سایز 10','module','عدد','linked'),
      ('V','OTHER-STAGE','trocar','مرحلهٔ دیگری','module','عدد','linked');`);
  const insertModule=f.db.prepare(`INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes,record_mode)
    VALUES(?,'1405/09/03','آزمون','کانولا شیرخورده سایز 10','تروکار 10','',10,10,'07:00','08:00',60,'operational')`);
  const stock=f.db.prepare(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty,item_category)
    VALUES(?,?,?,'کانولا شیرخورده سایز 10','عدد',?,?,'assembly_module')`);
  const route=f.db.prepare('INSERT INTO assembly_record_routes VALUES(?,\'V\',?)');
  const stockEntity=f.db.prepare('INSERT INTO assembly_flow_stock_entities VALUES(?,\'V\',?)');
  const movement=f.db.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name,created_at)
    VALUES(?,'production_output',?,?,'کانولا شیرخورده سایز 10','عدد',?,?,'1405/09/03',?,'TEST','آزمون',?)`);
  const add=({record,warehouse='W1',catalog='',stage='CANNULA-STAGE',quantity,lot,date,outputLot=lot})=>{
   const item='ASMOUT-'+record;
   insertModule.run(record);stock.run(item,warehouse,catalog,lot,quantity);route.run(record,stage);stockEntity.run(item,stage);
   movement.run('MOV-'+record,warehouse,item,quantity,outputLot,record,date);
  };
  add({record:'OLD',catalog:'CANNULA',quantity:11,lot:'LOT-OLD',date:'2026-12-05 08:00:00'});
  add({record:'NEW',quantity:8,lot:'LOT-NEW',date:'2026-12-06 08:00:00'});
  add({record:'WRONG-LOT',quantity:5,lot:'LOT-OTHER',outputLot:'UNRELATED-LOT',date:'2026-12-06 08:00:00'});
  add({record:'WRONG-STAGE',stage:'OTHER-STAGE',quantity:6,lot:'LOT-STAGE',date:'2026-12-06 08:00:00'});
  add({record:'WRONG-WAREHOUSE',warehouse:'W2',quantity:7,lot:'LOT-WAREHOUSE',date:'2026-12-06 08:00:00'});
  add({record:'TOO-EARLY',quantity:9,lot:'LOT-BEFORE',date:'2026-12-04 08:00:00'});
  const before=f.db.prepare('SELECT * FROM inventory_items ORDER BY id').all();
  const movementsBefore=f.db.prepare('SELECT * FROM inventory_movements ORDER BY id').all();
  const readItems=async()=>{
   const response=await f.raw('section=stock');assert.equal(response.status,200,await response.clone().text());
   return (await response.json()).items.filter(item=>item.id.startsWith('ASMOUT-'));
  };
  const items=await readItems();
  assert.deepEqual(items.filter(item=>item.assemblyDisplayCatalogItemId).map(item=>[item.id,item.assemblyDisplayCatalogItemId]),[['ASMOUT-NEW','CANNULA']]);
  assert.deepEqual(items.filter(item=>item.id==='ASMOUT-NEW').map(({catalogItemId,currentQty,lotNumber,outputCardex})=>({catalogItemId,currentQty,lotNumber,outputCardex})),[{catalogItemId:'',currentQty:8,lotNumber:'LOT-NEW',outputCardex:1}]);
  const cardexQuery='catalogItemId=CANNULA&warehouseId=W1';
  const response=await f.raw(cardexQuery);assert.equal(response.status,200,await response.clone().text());
  const {cardex}=await response.json();
  assert.equal(cardex.balance,19);
  assert.equal(cardex.reconciliationDifference,0);
  assert.deepEqual(cardex.entries.map(({id,lotNumber})=>[id,lotNumber]),[['MOV-NEW','LOT-NEW'],['MOV-OLD','LOT-OLD']]);
  const direct=await(await f.raw('stockItemId=ASMOUT-NEW&warehouseId=W1')).json();
  assert.equal(direct.cardex.balance,8);
  assert.deepEqual(direct.cardex.entries.map(row=>row.id),['MOV-NEW']);
  assert.deepEqual(f.db.prepare('SELECT * FROM inventory_items ORDER BY id').all(),before);
  assert.deepEqual(f.db.prepare('SELECT * FROM inventory_movements ORDER BY id').all(),movementsBefore);
  add({record:'CONFLICT',catalog:'ALT',quantity:3,lot:'LOT-CONFLICT',date:'2026-12-05 11:00:00'});
  assert.equal((await readItems()).find(item=>item.id==='ASMOUT-NEW').assemblyDisplayCatalogItemId,undefined);
  assert.equal((await(await f.raw(cardexQuery)).json()).cardex.balance,11);
 }finally{f.close();}
});

// Removing a predicate must expose extra rows; literals below are hand-counted synthetic cohorts.
test('ledger combined canonical ID, warehouse, direction, inclusive Jalali dates and text share count and paged rows',async()=>{
 const f=await warehouseLedgerFixture();try{
  const q='type=out&warehouseId=W1&catalogItemId=CA&from=1405/08/01&to=1405/08/02&q='+encodeURIComponent('گروه اصلی');
  const r=await f.get(q+'&pageSize=25&sort=date&direction=asc');assert.equal(r.status,200);const data=await r.json();assert.equal(data.total,42);assert.equal(data.movements.length,25);assert.equal(data.movements[0].id,'M043');assert.equal(data.movements[24].id,'M091');
  const second=await(await f.get(q+'&pageSize=25&page=1&sort=date&direction=asc')).json();assert.equal(second.total,42);assert.equal(second.movements.length,17);assert.equal(second.movements.at(-1).id,'M125');assert.equal(new Set([...data.movements,...second.movements].map(x=>x.id)).size,42);
 }finally{f.close();}
});
test('canonical identity covers lots and warehouses but never matches historical names or unknown item IDs',async()=>{
 const f=await warehouseLedgerFixture();try{
  const r=await(await f.get('catalogItemId=CA&pageSize=100')).json();assert.equal(r.total,135);assert.ok(r.movements.every(x=>!['SAME-NAME','UNKNOWN','MISSING'].includes(x.id)));
  const w=await(await f.get('catalogItemId=CA&warehouseId=W2')).json();assert.deepEqual(w.movements.map(x=>x.id).sort(),['HIDDEN','TRANSFER-IN']);assert.equal(w.total,2);
  for(const q of ['catalogItemId=NO-SUCH-ID','catalogItemId=CA%27OR1%3D1','warehouseId=NO-SUCH-ID']){const empty=await(await f.get(q)).json();assert.equal(empty.total,0,q);assert.deepEqual(empty.movements,[]);}
 }finally{f.close();}
});
test('only unique exact dispatched or received transfer evidence classifies real in/out rows as transfer',async()=>{
 const f=await warehouseLedgerFixture();try{
  const r=await(await f.get('type=transfer')).json();assert.equal(r.total,2);assert.deepEqual(r.movements.map(x=>x.id).sort(),['TRANSFER-IN','TRANSFER-OUT']);assert.ok(r.movements.every(x=>x.ledgerType==='transfer'));
  const ordinary=await(await f.get('type=out&q=DOC-')).json();assert.equal(ordinary.total,4);assert.ok(ordinary.movements.every(x=>x.ledgerType==='out'));
  const other=await(await f.get('type=other')).json();assert.deepEqual(other.movements.map(x=>x.id),['OTHER']);
 }finally{f.close();}
});
test('transfer text search preserves visible incoming and outgoing labels with combined type and unknown associations',async()=>{
 const f=await warehouseLedgerFixture();try{
  const cases=[
   ['type=transfer','خروج',['TRANSFER-OUT']],
   ['type=transfer','ورود',['TRANSFER-IN']],
   ['type=transfer','انتقال',['TRANSFER-IN','TRANSFER-OUT']],
   ['type=transfer&warehouseId=W1&catalogItemId=CA&from=1405/08/01&to=1405/08/01','انتقال — خروج',['TRANSFER-OUT']],
   ['type=transfer&warehouseId=W2&catalogItemId=CA','انتقال — ورود',['TRANSFER-IN']],
   ['type=in','خروج',[]],['type=out','ورود',[]],['type=out','انتقال',[]],
  ];
  for(const [filters,q,ids]of cases){const response=await f.get(filters+'&q='+encodeURIComponent(q));assert.equal(response.status,200);const r=await response.json();assert.equal(r.total,ids.length,filters+' '+q);assert.deepEqual(r.movements.map(x=>x.id).sort(),ids,filters+' '+q);}
  const outgoing=await(await f.get('type=out&pageSize=100&q='+encodeURIComponent('خروج'))).json();assert.equal(outgoing.total,68);assert.equal(outgoing.movements.length,68);assert.ok(['PREFIX','WRONG-QTY','AMBIGUOUS-1','AMBIGUOUS-2','NOT-DISPATCHED'].every(id=>outgoing.movements.some(row=>row.id===id)));assert.ok(!outgoing.movements.some(row=>row.id==='TRANSFER-OUT'));
  f.movement('RAW-UNCLASSIFIED',{type:'transfer'});const raw=await(await f.get('type=other&q=transfer')).json();assert.equal(raw.total,1);assert.equal(raw.movements[0].id,'RAW-UNCLASSIFIED');assert.equal(raw.movements[0].ledgerType,'other');
 }finally{f.close();}
});
test('invalid type or date fails closed, localized dates normalize and end day is inclusive',async()=>{
 const f=await warehouseLedgerFixture();try{
  for(const q of ['type=bogus','from=1405/13/01','from=1405/08/03&to=1405/08/01','from=1405/08/01&from=1405/07/01'])assert.equal((await f.get(q)).status,400,q);
  f.movement('PERSIAN-DATE',{date:'۱۴۰۵/۰۸/۰۲',notes:'بازه فارسی'});const r=await(await f.get('from='+encodeURIComponent('۱۴۰۵/۰۸/۰۲')+'&to=1405/08/02&q='+encodeURIComponent('بازه فارسی'))).json();assert.equal(r.total,1);assert.equal(r.movements[0].id,'PERSIAN-DATE');
 }finally{f.close();}
});
test('transfer association rejects a source item belonging to another warehouse and a target Lot mismatch',async()=>{
 const f=await warehouseLedgerFixture();try{
  f.transfer('T-WRONG-ITEM','DOC-WRONG-ITEM');f.db.exec("UPDATE warehouse_transfers SET item_id='A3' WHERE id='T-WRONG-ITEM'");f.movement('WRONG-SOURCE-ITEM',{type:'out',item:'A3',quantity:7,reference:'DOC-WRONG-ITEM'});
  f.transfer('T-WRONG-LOT','DOC-WRONG-LOT');f.db.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number) VALUES('A4','W2','CA','عنوان تاریخی مشترک','عدد','L2')");f.movement('WRONG-TARGET-LOT',{item:'A4',warehouse:'W2',quantity:7,reference:'DOC-WRONG-LOT'});
  const r=await(await f.get('type=transfer')).json();assert.equal(r.total,2);assert.deepEqual(r.movements.map(x=>x.id).sort(),['TRANSFER-IN','TRANSFER-OUT']);
 }finally{f.close();}
});
test('scope and explicit view permission stay fail closed in both count and rows; read is immutable',async()=>{
 const f=await warehouseLedgerFixture();try{
  const fingerprint=()=>JSON.stringify(f.db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name").all().map(t=>[t.name,f.db.prepare('SELECT * FROM "'+t.name+'"').all()]));const before=fingerprint();
  f.state.manager=false;const empty=await(await f.get('warehouseId=W2&catalogItemId=CA')).json();assert.equal(empty.total,0);assert.deepEqual(empty.movements,[]);
  assert.equal(fingerprint(),before);f.state.denied.add('warehouse:history:view');assert.equal((await f.get('')).status,403);f.state.denied.clear();f.state.denied.add('warehouse:view');assert.equal((await f.get('')).status,403);assert.equal(fingerprint(),before);
 }finally{f.close();}
});

test('ledger mixed Gregorian and Jalali dates sort by actual day without changing saved dates',async()=>{const f=await warehouseLedgerFixture();try{f.movement('GREG',{date:'2026-10-22',notes:'mixed-calendar'});f.movement('JALALI',{date:'۱۴۰۵/۰۸/۰۲',notes:'mixed-calendar'});for(const direction of['asc','desc']){const r=await(await f.get('q=mixed-calendar&sort=date&direction='+direction)).json();assert.deepEqual(r.movements.map(x=>x.id),direction==='asc'?['GREG','JALALI']:['JALALI','GREG']);}assert.equal(f.db.prepare("SELECT movement_date FROM inventory_movements WHERE id='JALALI'").get().movement_date,'۱۴۰۵/۰۸/۰۲');}finally{f.close()}});

test('ledger order follows official Persian new year rather than text year',async()=>{const f=await warehouseLedgerFixture();try{for(const[id,date]of[['BEFORE','2025-03-19'],['LEAP','1403/12/30'],['AFTER','۱۴۰۴/۰۱/۰۱']])f.movement(id,{date,notes:'nowruz-edge'});const r=await(await f.get('q=nowruz-edge&sort=date&direction=asc')).json();assert.deepEqual(r.movements.map(x=>x.id),['BEFORE','LEAP','AFTER']);}finally{f.close()}});

test('assembly ES018 stock classifies physical raw and side-stage rows without expanding warehouse scope',async()=>{
 const f=await warehouseLedgerFixture();
 try {
  f.db.exec(`UPDATE warehouses SET code='WH-ASSEMBLY' WHERE id='W1';
    UPDATE inventory_catalog SET code='ES018',base_unit='عدد' WHERE id='CA';
    UPDATE inventory_items SET current_qty=5962 WHERE id='A1';
    UPDATE inventory_items SET current_qty=52 WHERE id='A2';
    INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','T','1405/01/01','آزمون','test','test');
    INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('V','stapler:پرچ بغل','stapler','پرچ بغل','module','عدد','linked');
    INSERT INTO assembly_flow_stock_entities VALUES('A2','V','stapler:پرچ بغل');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,item_category,unit,current_qty) VALUES('ASMOUT-UNKNOWN','W1','CA','پرچ بغل','assembly_module','عدد',3);`);
  f.state.manager=false;
  const response=await f.raw('section=stock');
  assert.equal(response.status,200,await response.clone().text());
  const {items}=await response.json();
  const rows=items.filter(i=>i.catalogItemId==='CA');
  assert.deepEqual(rows.map(i=>[i.id,i.rivetStockStage,i.currentQty]).sort(),[['A1','raw',5962],['A2','side',52],['ASMOUT-UNKNOWN','other',3]]);
  assert.equal(items.find(i=>i.id==='B1').rivetStockStage,null);
 }finally{f.close();}
});

test('split rivet inventory and cardex project only traced legacy rows into the new ready group',async()=>{
 const f=await warehouseLedgerFixture();
 try{
  f.db.exec(`DELETE FROM inventory_movements;
    UPDATE warehouses SET code='WH-ASSEMBLY' WHERE id='W1';
    UPDATE inventory_catalog SET code='ES018',name='پین پرچ بغل',base_unit='عدد' WHERE id='CA';
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CW','WIP-STP-SIDE-RIVET','پرچ بغل آماده','عدد');
    UPDATE inventory_items SET current_qty=5942,item_name='پرچ بغل' WHERE id='A1';
    UPDATE inventory_items SET current_qty=42,item_name='پرچ بغل',item_category='assembly_module' WHERE id='A2';
    INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name) VALUES('V','T','1405/01/01','آزمون','test','test');
    INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,unit,stock_status) VALUES('V','stapler:پرچ بغل','stapler','پرچ بغل','module','عدد','linked');
    INSERT INTO assembly_flow_stock_entities VALUES('A2','V','stapler:پرچ بغل'),('B1','V','stapler:پرچ بغل');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,item_category,unit,current_qty) VALUES
      ('ASMOUT-UNKNOWN','W1','CA','پرچ بغل','assembly_module','عدد',3),
      ('WIP-CANONICAL','W1','CW','پرچ بغل آماده','assembly_module','عدد',5);`);
  for(const [id,item,type,quantity] of [
    ['RIVET-RAW','A1','in',5942],['RIVET-LEGACY-OUT','A2','production_output',100],
    ['RIVET-LEGACY-USE','A2','production_consume',-58],['RIVET-CANONICAL-OUT','WIP-CANONICAL','production_output',5],
    ['RIVET-UNPROVEN','ASMOUT-UNKNOWN','in',3],
  ])f.movement(id,{item,type,quantity,reference:id});
  f.state.manager=false;
  const stock=await f.raw('section=stock');
  assert.equal(stock.status,200,await stock.clone().text());
  const items=(await stock.json()).items;
  assert.deepEqual(items.find(i=>i.id==='A2')?.rivetDisplayCatalogItemId,'CW');
  assert.equal(items.find(i=>i.id==='A2')?.catalogItemId,'CA');
  assert.equal(items.find(i=>i.id==='A2')?.itemName,'پرچ بغل');
  assert.equal(items.find(i=>i.id==='A1')?.rivetDisplayCatalogItemId,undefined);
  assert.equal(items.find(i=>i.id==='ASMOUT-UNKNOWN')?.rivetDisplayCatalogItemId,undefined);
  const raw=(await(await f.raw('catalogItemId=CA&warehouseId=W1')).json()).cardex;
  const wip=(await(await f.raw('catalogItemId=CW&warehouseId=W1')).json()).cardex;
  assert.deepEqual(raw.entries.map(x=>x.id).sort(),['RIVET-RAW','RIVET-UNPROVEN']);
  assert.deepEqual(wip.entries.map(x=>x.id).sort(),['RIVET-CANONICAL-OUT','RIVET-LEGACY-OUT','RIVET-LEGACY-USE']);
  assert.equal(wip.balance,47);
  assert.equal(wip.ledgerBalance,47);
  assert.equal((await f.raw('catalogItemId=CW&warehouseId=W2')).status,403);
  f.db.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='CW'");
  const retained=(await(await f.raw('section=stock')).json()).items;
  assert.equal(retained.find(i=>i.id==='A2').rivetDisplayCatalogItemId,undefined);
 }finally{f.close();}
});

test('unlinked or broken references stay in history without crediting either same-name candidate',async t=>{
 const f=await warehouseLedgerFixture();t.after(()=>f.close());
 f.db.exec("DELETE FROM inventory_movements; UPDATE inventory_items SET current_qty=CASE WHEN id='A1' THEN 100 ELSE 0 END");
 f.movement('linked',{quantity:60});
 f.movement('old',{quantity:40,item:''});
 for(const item of ['','gone']){
  f.db.prepare("UPDATE inventory_movements SET item_id=? WHERE id='old'").run(item);
  const history=await (await f.get('warehouseId=W1')).json();
  assert.equal(history.total,2);
  assert.equal(history.movements.reduce((sum,m)=>sum+m.quantity,0),100);
  for(const catalog of ['CA','CB']){
   const {cardex}=await (await f.raw('warehouseId=W1&catalogItemId='+catalog)).json();
   assert.deepEqual(cardex.entries.map(e=>e.id),catalog==='CA'?['linked']:[]);
   assert.deepEqual([cardex.balance,cardex.ledgerBalance,cardex.reconciliationDifference],catalog==='CA'?[100,60,40]:[0,0,0]);
  }
 }
});

test('changing work date across midnight never moves or duplicates the saved stock documents',async t=>{
 const f=await warehouseLedgerFixture();t.after(()=>f.close());
 f.db.exec(`DELETE FROM inventory_movements;
 INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes)
 VALUES('M10','1405/09/09','آزمون','آزمون','آزمون','',600,600,'23:30','23:59',29)`);
 for(const [id,item,quantity,date] of [['H','A1',-700,'1405/09/10'],['BLADE','A2',-350,'1405/09/10'],['OUTPUT','B1',600,'1405/09/16']])
  f.movement(id,{item,quantity,date,reference:'M10',type:quantity<0?'production_consume':'production_output',lot:item==='A2'?'L2':'L1'});
 for(const day of ['09','17']){
  f.db.prepare("UPDATE module_records SET work_date=? WHERE id='M10'").run('1405/09/'+day);
  for(const [date,expected] of [['09',[]],['10',[-700,-350]],['16',[600]],['17',[]]]){
   const data=await (await f.get('warehouseId=W1&from=1405/09/'+date+'&to=1405/09/'+date)).json();
   assert.deepEqual(data.movements.map(m=>m.quantity).sort((a,b)=>a-b),expected);
  }
  for(const [catalog,balance] of [['CA',-1050],['CB',600]]){
   const {cardex}=await (await f.raw('warehouseId=W1&catalogItemId='+catalog)).json();
   assert.equal(cardex.ledgerBalance,balance);
  }
 }
});

test('unlinked review is scoped, signed, paginated and never credits a candidate',async t=>{
 const f=await warehouseLedgerFixture();t.after(()=>f.close());
 f.state.manager=false;
 f.db.exec("DELETE FROM inventory_movements; UPDATE inventory_items SET current_qty=CASE WHEN id='A1' THEN 100 ELSE 0 END");
 f.movement('linked',{quantity:60});
 f.movement('old',{quantity:40,item:'',reference:'DOC-40'});
 const query='action=unlinked-movements&warehouseId=W1&reviewItemId=A1';
 const review=async(extra='')=>{const r=await f.raw(query+extra);assert.equal(r.status,200);return r.json();};
 const before=await(await f.raw('warehouseId=W1&catalogItemId=CA')).json();
 const initial=await review('&catalogItemId=CA');
 assert.equal(initial.total,1);
 const [row]=initial.movements;
 assert.deepEqual([row.id,row.referenceNo,row.signedQuantity,row.unit,row.lotNumber,row.linkIssue,row.candidateCount],
  ['old','DOC-40',40,'عدد','L1','missing',3]);
 assert.ok(row.movementDate&&row.createdAt);
 assert.deepEqual(await(await f.raw('warehouseId=W1&catalogItemId=CA')).json(),before);
 assert.equal(before.cardex.ledgerBalance,60);
 assert.equal(before.cardex.balance,100);
 assert.equal((await(await f.get('warehouseId=W1')).json()).movements.reduce((s,v)=>s+v.quantity,0),100);
 f.movement('hidden',{item:'',warehouse:'W2',reference:'SECRET'});
 f.movement('broken',{item:'gone',type:'out',quantity:7,reference:'DOC-7'});
 f.movement('wrong-lot',{item:'',lot:'L2'});
 f.movement('wrong-unit',{item:''});
 f.db.exec("UPDATE inventory_movements SET unit='کیلو' WHERE id='wrong-unit'");
 f.movement('wrong-name',{item:''});
 f.db.exec("UPDATE inventory_movements SET item_name='کالای دیگر' WHERE id='wrong-name'");
 f.movement('earlier',{item:'',date:'1405/07/30'});
 f.movement('opening',{item:'A1',quantity:11,date:'1405/07/30',reference:'OPEN'});
 const snapshot=async()=> (await (await f.raw('warehouseId=W1&catalogItemId=CA')).json()).cardex;
 const original=await snapshot();
 assert.deepEqual(original.entries.map(m=>[m.id,m.runningBalance]),[['linked',71],['opening',11]]);
 const change=f.db.prepare('select total_changes() n').get().n;
 const range='&from=1405/08/01&to=1405/08/01&sort=quantity&direction=asc&pageSize=1';
 const first=await review(range);
 assert.equal(first.total,2);
 assert.deepEqual(first.movements.map(m=>[m.id,m.linkIssue,m.signedQuantity]),[['broken','invalid',-7]]);
 assert.deepEqual((await review(range+'&page=1')).movements.map(m=>m.id),['old']);
 assert.equal((await review(range+'&page=2')).movements.length,0);
 assert.equal((await review(range+'&type=in&q=DOC-40')).total,1);
 assert.equal((await review(range+'&type=out&q=DOC-40')).total,0);
 assert.equal((await review('&catalogItemId=CB')).total,0);
 assert.equal((await review('&q=SECRET')).total,0);
 assert.equal((await review('&to=1405/07/30')).total,1);
 const single=await(await f.raw('action=unlinked-movements&warehouseId=W1&reviewItemId=A2')).json();
 assert.deepEqual(single.movements.map(m=>[m.id,m.candidateCount]),[['wrong-lot',1]]);
 assert.deepEqual(await snapshot(),original);
 assert.equal((await(await f.get('warehouseId=W1&catalogItemId=CA')).json()).total,2);
 assert.equal((await(await f.raw('action=unlinked-movements&warehouseId=W2&reviewItemId=A3')).json()).total,0);
 for(const extra of ['&warehouseId=W2','&reviewItemId=A3','&from=bad'])assert.equal((await f.raw(query+extra)).status,400);
 assert.equal((await f.raw('action=unlinked-movements')).status,400);
 for(const permission of ['warehouse:history:view','warehouse:view']){
  f.state.denied.add(permission);assert.equal((await f.raw(query)).status,403);f.state.denied.clear();
 }
 assert.equal(f.db.prepare('select total_changes() n').get().n,change);
});
