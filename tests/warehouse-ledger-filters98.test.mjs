import test from 'node:test';
import assert from 'node:assert/strict';
import {warehouseLedgerFixture} from './fixtures/warehouse-ledger98-api.mjs';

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
