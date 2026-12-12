import test from 'node:test';
import assert from 'node:assert/strict';
import {editReturnFixture} from './fixtures/production-edit-return-api.mjs';
const endpoint='/api/cleanroom-material-requests';
const request=(qty=4000)=>({action:'create',neededDate:'1405/08/02',lines:[{inventoryItemId:'CLEAN-PART',catalogItemId:'PART',requestedQty:qty}]});
async function setup(t){
 const f=await editReturnFixture();
 t.after(()=>f.sql.close());
 f.sql.exec("UPDATE inventory_items SET current_qty=CASE id WHEN 'CLEAN-PART' THEN 1400 ELSE 3300 END, created_at=CASE id WHEN 'CLEAN-PART' THEN '2026-01-01' ELSE '2026-01-02' END WHERE warehouse_id='CLEAN' AND catalog_item_id='PART'");
 return {...f,post:(p,key)=>f.dispatch(endpoint,'POST',p,key),stock:async()=> (await (await f.dispatch(endpoint)).json()).stock.filter(i=>i.catalogItemId==='PART'),
 held:()=>f.sql.prepare("SELECT coalesce(sum(quantity-fulfilled_qty),0) q FROM stock_reservations WHERE status='active'").get().q};
}
async function ok(r){assert.equal(r.status,200,(await r.clone().text()).slice(0,250));return r.json();}
test('one counted selection reserves two physical lots, delivery and return keep both ledgers',async t=>{
 const f=await setup(t),key=crypto.randomUUID();
 const created=await ok(await f.post(request(),key)),id=created.documentId;
 const doc=created.requests.find(r=>r.id===id);
 assert.deepEqual(doc.lines.map(l=>[l.lotNumber,l.requestedQty]).sort(),[['L1',1400],['L2',2600]]);
 assert.equal(f.held(),4000);
 assert.equal((await f.stock()).reduce((n,i)=>n+i.availableQty,0),700);
 assert.equal((await ok(await f.post(request(),key))).documentId,id);
 assert.equal((await f.post(request(701))).status,409);
 const [first,second]=doc.lines.sort((a,b)=>a.lotNumber.localeCompare(b.lotNumber));
 const deliver=(l,q)=>({action:'deliver',requestId:id,deliveryDate:'1405/08/02',fulfillments:[{lineId:l.id,quantity:q,inventoryItemId:l.inventoryItemId}]});
 assert.equal((await f.post(deliver(first,1400))).status,403);
 f.asVahedi();
 const wrong=deliver(first,100);wrong.fulfillments[0].inventoryItemId=second.inventoryItemId;
 assert.equal((await f.post(wrong)).status,409);
 assert.equal((await f.post(deliver(first,1401))).status,409);
 const dkey=crypto.randomUUID(),partial=await ok(await f.post(deliver(first,1400),dkey));
 assert.equal(partial.requests.find(r=>r.id===id).status,'partially_delivered');
 await ok(await f.post(deliver(first,1400),dkey));assert.equal(f.held(),2600);
 const done=await ok(await f.post(deliver(second,2600)));
 assert.equal(done.requests.find(r=>r.id===id).status,'delivered');assert.equal(f.held(),0);
 assert.deepEqual(f.sql.prepare('SELECT movement_type,lot_number,quantity FROM inventory_movements WHERE reference_no=? ORDER BY movement_type,lot_number').all(doc.requestNo).map(Object.values),[['in','L1',1400],['in','L2',2600],['out','L1',1400],['out','L2',2600]]);
 await ok(await f.post({action:'return',sourceItemId:'CRASM-'+second.id,quantity:200,returnDate:'1405/08/03',reason:'برگشت آزمایشی قطعه'}));
 assert.deepEqual((await f.stock()).map(i=>[i.lotNumber,i.currentQty]).sort(),[['L1',0],['L2',900]]);
});
test('concurrent holds, duplicate identities, invalid units and overbooking cannot consume stock',async t=>{
 const f=await setup(t);
 for(const q of [null,'',0,-1,1.1,true,'100'])assert.equal((await f.post(request(q))).status,400);
 const duplicate=request();duplicate.lines.push({inventoryItemId:'CLEAN-OTHER-LOT'});assert.equal((await f.post(duplicate)).status,400);
 const invalid=request();invalid.lines[0].catalogItemId='DIFFERENT';assert.equal((await f.post(invalid)).status,400);
 assert.equal((await f.post(request(4701))).status,409);
 f.race(()=>f.sql.exec("INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name) VALUES('hold','CLEAN','PART','قطعه آزمون','production_order','other','external',800,'x','x')"));
 assert.equal((await f.post(request())).status,409);assert.equal(f.held(),800);
 const rs=await Promise.all([f.post(request(3000)),f.post(request(3000))]);
 assert.deepEqual(rs.map(r=>r.status).sort(),[200,409]);assert.equal(f.held(),3800);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
});
test('editing notes keeps reservations and cancellation releases only undelivered quantities',async t=>{
 const f=await setup(t),r=await ok(await f.post(request())),doc=r.requests.find(row=>row.id===r.documentId);
 const edit={action:'update',requestId:doc.id,expectedRevision:doc.revision,neededDate:'1405/08/05',notes:'آزمون',reason:'اصلاح شرح آزمایشی',keepLineIds:doc.lines.map(l=>l.id)};
 await ok(await f.post(edit));assert.equal((await f.post(edit)).status,409);assert.equal(f.held(),4000);
 f.asVahedi();const line=doc.lines.find(l=>l.lotNumber==='L1');
 const delivered=await ok(await f.post({action:'deliver',requestId:doc.id,deliveryDate:'1405/08/02',fulfillments:[{lineId:line.id,inventoryItemId:line.inventoryItemId,quantity:500}]}));
 const now=delivered.requests.find(row=>row.id===doc.id);assert.equal(now.status,'partially_delivered');assert.equal(f.held(),3500);
 assert.equal(now.lines.reduce((a,l)=>a+l.requestedQty,0),4000);
 assert.deepEqual(f.sql.prepare("SELECT needed_date FROM stock_reservations WHERE source_id=? AND status='active'").all(doc.id).map(r=>r.needed_date),[edit.neededDate,edit.neededDate]);
 f.state.user.id='usr-milad-zamani';
 await ok(await f.post({action:'cancel',requestId:doc.id,reason:'لغو مانده آزمایشی',expectedLines:now.lines,expectedStatus:now.status,confirmation:doc.requestNo}));
 assert.equal(f.held(),0);assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='CLEAN-PART'").get().q,900);
});
test('picker combines only the same verified item, unit and warehouse and leaves lot rows unchanged',async()=>{
 const {cleanroomOptions}=await import('../app/lib/cleanroom-matching.mjs');
 const row={warehouseId:'CLEAN',catalogItemId:'TEST',itemName:'قطعه آزمون',unit:'عدد',identified:1};
 const rows=[{...row,id:'1',lotNumber:'AAA',currentQty:1400,availableQty:500},{...row,id:'2',lotNumber:'BBB',currentQty:3300,availableQty:3300},
  {...row,id:'3',catalogItemId:'OTHER',currentQty:12},{...row,id:'4',unit:'بسته',currentQty:5},{...row,id:'5',warehouseId:'ASM',currentQty:18},
  {...row,id:'6',catalogItemId:'',currentQty:0},{...row,id:'7',catalogItemId:'',currentQty:900}];
 const before=structuredClone(rows),choices=cleanroomOptions(rows);
 assert.equal(choices.length,6);assert.deepEqual(rows,before);
 assert.equal(choices[0].currentQty,4700);assert.equal(choices[0].availableQty,3800);
 assert.match(choices[0].lots,/AAA.*BBB/);
});
test('existing reservation and zero stock survive, editing cannot re-add another lot of the same identity',async t=>{
 const f=await setup(t);
 f.sql.exec("INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name) VALUES('hold','CLEAN','PART','قطعه آزمون','production_order','other','external',900,'x','x')");
 assert.equal((await f.post(request())).status,409);
 const r=await ok(await f.post(request(500))),doc=r.requests.find(x=>x.id===r.documentId);
 assert.equal((await f.post({action:'update',requestId:doc.id,expectedRevision:doc.revision,neededDate:doc.neededDate,notes:'',reason:'آزمون تکرار سری',keepLineIds:doc.lines.map(l=>l.id),addInventoryItemIds:['CLEAN-OTHER-LOT']})).status,400);
 assert.equal(f.held(),1400);
 f.asVahedi();
 assert.equal((await f.post(request())).status,403);
 assert.equal((await f.post({action:'deliver',requestId:'REQ',deliveryDate:'1405/08/02',fulfillments:[{lineId:'pending',inventoryItemId:'CLEAN-PART',quantity:1}]})).status,409);
 assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='CLEAN-PART'").get().q,1400);
});

test('after refresh only open quantities go to the second delivery review',async()=>{
 const {openDeliveryDraft,validDelivery}=await import('../app/lib/cleanroom-matching.mjs');
 const item={itemName:'قطعه',unit:'عدد',id:'stock',currentQty:3300};
 const lines=[{...item,id:'first',deliveredQty:1400},{...item,id:'skipped',omitted:true},{...item,id:'second',deliveredQty:0}];
 const saved={first:{quantity:'۱۴۰۰'},skipped:{removed:true},second:{inventoryItemId:'stock',quantity:'۲۶۰۰'}};
 assert.equal(validDelivery({lines},[item],saved),false);
 const active=openDeliveryDraft(lines,saved);
 assert.deepEqual(active,{second:saved.second});
 assert.equal(validDelivery({lines},[item],active),true);
});

test('blank lots with one catalog ID stay distinct on edit, delivery and return',async t=>{
 const f=await setup(t);
 f.sql.exec("UPDATE inventory_items SET lot_number='' WHERE warehouse_id='CLEAN' AND catalog_item_id='PART';UPDATE inventory_items SET item_name='قطعه آزمون قدیمی' WHERE id='CLEAN-OTHER-LOT'");
 const {cleanroomOptions}=await import('../app/lib/cleanroom-matching.mjs');
 assert.deepEqual(cleanroomOptions(await f.stock()).map(i=>i.availableQty),[4700]);
 const result=await ok(await f.post(request())),doc=result.requests.find(r=>r.id===result.documentId);
 const keep=doc.lines.find(l=>l.inventoryItemId==='CLEAN-OTHER-LOT');
 await ok(await f.post({action:'update',requestId:doc.id,expectedRevision:doc.revision,neededDate:doc.neededDate,notes:'',reason:'حذف فقط ردیف اول',keepLineIds:[keep.id]}));
 assert.equal(f.held(),2600);
 f.asVahedi();
 await ok(await f.post({action:'deliver',requestId:doc.id,deliveryDate:'1405/08/02',fulfillments:[{lineId:keep.id,quantity:2600,inventoryItemId:keep.inventoryItemId}]}));
 assert.equal(f.held(),0);
 await ok(await f.post({action:'return',sourceItemId:'CRASM-'+keep.id,quantity:10,returnDate:'1405/08/03',reason:'برگشت آزمایشی قطعه'}));
 assert.deepEqual((await f.stock()).map(i=>[i.id,i.currentQty]).sort(),[['CLEAN-OTHER-LOT',710],['CLEAN-PART',1400]]);
});
