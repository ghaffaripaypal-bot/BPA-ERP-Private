import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
const root=new URL('../',import.meta.url),data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let db,actor,denied="";
const adapter={prepare(sql){let args=[];return {sql,bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return db.prepare(sql).run(...args);}};},async batch(items){db.exec('BEGIN');try{for(const s of items)await (/^\s*(SELECT|PRAGMA)/.test(s.sql)?s.all():s.run());db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__crCustody={audit:0,adapter,get user(){return actor;},allow(v,a){return `${v}:${a}`!==denied;}};

const auth=data('export const requireSessionUser=async()=>globalThis.__crCustody.user;export const requireRolePermission=async(u,v,a)=>{if(!globalThis.__crCustody.allow(v,a))throw new Error("ROLE_PERMISSION_DENIED")};export const hasRolePermission=async(u,v,a)=>globalThis.__crCustody.allow(v,a);export const isProductionManager=u=>u.id==="manager";');
let scopeSource=readFileSync(new URL('db/warehouse-access.ts',root),'utf8').replace('"./auth"',JSON.stringify(auth)).replace('"../app/lib/cleanroom-custody.mjs"',JSON.stringify(new URL('app/lib/cleanroom-custody.mjs',root).href));
const scopeUrl=data(ts.transpileModule(scopeSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
async function loadRoute(path){let s=readFileSync(new URL(path,root),'utf8').replace('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__crCustody.adapter;'))).replace('"../../../db/runtime-schema"',JSON.stringify(data('export const getRuntimeD1=()=>globalThis.__crCustody.adapter;export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';'))).replace('"../../../db/audit"',JSON.stringify(data('export const writeAudit=async()=>{globalThis.__crCustody.audit++};'))).replace('"../../../db/auth"',JSON.stringify(auth)).replace('"../../../db/warehouse-access"',JSON.stringify(scopeUrl)).replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL(path,root)).href));return import(data(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
const api=await loadRoute('app/api/warehouses/route.ts'),transfers=await loadRoute('app/api/warehouse-transfers/route.ts');

const post=(api,payload)=>api.POST(new Request('http://localhost/api',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(payload)}));
function fixture(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','vahedi','واحدی','انبار کلین‌روم'),('usr-ghavamzadeh','ghavam','قوام','سرپرست انبارها');INSERT INTO warehouses(id,code,name,warehouse_type,keeper_user_id,keeper_name) VALUES('clean','WH-CLEAN','کلین‌روم','cleanroom','usr-vahedi','واحدی'),('assembly','WH-ASSEMBLY','مونتاژ','assembly','','');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('stock','clean','قطعه','عدد',100,'L1');INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name,status) VALUES('req','CR-1','','','محصول','',0,'clean','1405/08/01','supervisor','سرپرست','partially_delivered');INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty,delivered_qty,inventory_item_id,lot_number) VALUES('prior','req','','قطعه','عدد',20,20,'stock','L1'),('pending','req','','قطعه','عدد',0,0,'','');`);actor={id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'};denied="";}

const movement=(warehouseId='clean')=>({action:'record-movement',warehouseId,movementType:'in',itemId:'stock',quantity:3,movementDate:'1405/08/01'});

const snapshot=()=>({tables:['inventory_items','inventory_movements','warehouse_transfers','inventory_catalog','operation_requests','warehouse_user_access','warehouses'].filter(t=>db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(t)).map(t=>[t,db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()]),audit:globalThis.__crCustody.audit});

test('AUD04 legacy transfer dispatch and receipt reject invalid primary quantities without physical or document writes',async()=>{
 fixture();
 const created=await post(transfers,{action:'create',sourceWarehouseId:'clean',targetWarehouseId:'assembly',itemId:'stock',quantity:2,movementDate:'1405/08/01'});assert.equal(created.status,200,await created.clone().text());const id=(await created.json()).documentId;
 for(const action of ['receive','dispatch'])for(const quantity of [0,-1,'bad']){
  actor=action==='dispatch'?{id:'usr-vahedi',roleTitle:'انبار کلین‌روم',displayName:'واحدی'}:{id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};
  db.prepare('UPDATE warehouse_transfers SET status=?,quantity=? WHERE id=?').run(action==='dispatch'?'requested':'dispatched',quantity,id);const before=snapshot();
  const response=await post(transfers,{action,id});assert.equal(response.status,action==='receive'?400:409,action+' '+quantity+': '+await response.clone().text());if(action==='receive')assert.match((await response.json()).error,/مقدار|تعداد/);assert.deepEqual(snapshot(),before);
 }
});

test('AUD04 warehouse new Lot movements reject nonpositive quantities and preserve positive fractions',async()=>{
 fixture();assert.equal((await post(api,movement())).status,201);db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CNEW','TEST-NEW','قلم آزمون جدید','عدد')");const before=snapshot();
 for(const movementType of ['in','return'])for(const quantity of [0,-1,'0','',null,false,[],{},'NaN']){
  const response=await post(api,{...movement(),movementType,itemId:'',catalogItemId:'CNEW',lotNumber:'NEW-LOT',quantity});assert.ok([400,422].includes(response.status),await response.clone().text());assert.deepEqual(snapshot(),before);
 }
 const response=await post(api,{...movement(),itemId:'',catalogItemId:'CNEW',lotNumber:'NEW-LOT',quantity:'1.125'});assert.equal(response.status,201,await response.clone().text());assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE lot_number='NEW-LOT'").get().current_qty,1.125);
});
test('invalid scalar quantities fail before inventory, documents or audit writes',async()=>{
 for(const quantity of ['Infinity','1e309','NaN','abc',true,[],[2],{},'0x10',Number.MAX_VALUE,Number.MAX_SAFE_INTEGER+1]){
  for(const movementType of ['in','out','return']){fixture();const before=snapshot();const response=await post(api,{...movement(),movementType,quantity});assert.equal(response.status,422,`${movementType} ${JSON.stringify(quantity)}: ${await response.text()}`);assert.deepEqual(snapshot(),before);}
  fixture();const before=snapshot();const response=await post(transfers,{action:'create',sourceWarehouseId:'clean',targetWarehouseId:'assembly',itemId:'stock',quantity,movementDate:'1405/08/01'});assert.equal(response.status,422,JSON.stringify(quantity));assert.deepEqual(snapshot(),before);
 }
});
test('fractional movement and transfer quantities and optional zero reorder remain valid',async()=>{
 fixture();for(const movementType of ['in','out','return']){const response=await post(api,{...movement(),movementType,quantity:'1.125'});assert.equal(response.status,201,await response.text());}
 assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='stock'").get().q,101.125);
 const response=await post(transfers,{action:'create',sourceWarehouseId:'clean',targetWarehouseId:'assembly',itemId:'stock',quantity:'2.125',movementDate:'1405/08/01'});assert.equal(response.status,200);const created=await response.json();assert.equal((await post(transfers,{action:'dispatch',id:created.documentId})).status,200);actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};const received=await post(transfers,{action:'receive',id:created.documentId});assert.equal(received.status,200,await received.text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE warehouse_id='assembly' AND lot_number='L1'").get().q,2.125);
 actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};const reorder=await post(api,{action:'set-reorder',itemId:'stock',minQty:0,reorderQty:''});assert.equal(reorder.status,200,await reorder.text());
});

test('invalid new-item receipt, import and thresholds leave the database and audit unchanged',async()=>{
 fixture();let before=snapshot();let response=await post(api,{...movement(),itemId:'',itemName:'new invalid',quantity:'Infinity'});assert.equal(response.status,422);assert.deepEqual(snapshot(),before);
 actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};before=snapshot();response=await post(api,{action:'set-reorder',itemId:'stock',minQty:'bad',reorderQty:0});assert.equal(response.status,422);assert.deepEqual(snapshot(),before);
 db.exec("INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('raw-empty','TEST-RAW','synthetic raw','raw')");const raw={id:'raw-empty'};before=snapshot();response=await post(api,{action:'import-initial',warehouseId:raw.id,movementDate:'1405/08/01',rows:[{itemCode:'VALID',itemName:'valid',quantity:2},{itemCode:'INVALID',itemName:'invalid',quantity:'1e309'}]});assert.equal(response.status,422);assert.deepEqual(snapshot(),before);
 response=await post(api,{action:'import-initial',warehouseId:raw.id,movementDate:'1405/08/01',rows:[{itemCode:'ZERO',itemName:'zero',quantity:0},{itemCode:'DEFAULT',itemName:'default'}]});assert.equal(response.status,201,await response.text());assert.deepEqual(db.prepare('SELECT current_qty q FROM inventory_items WHERE warehouse_id=? ORDER BY item_name').all(raw.id).map(x=>x.q),[0,0]);
});
test('zero, negative and excessive outgoing quantities retain business validation without writes',async()=>{
 fixture();await api.GET(new Request('http://localhost/api')); // GET never bootstraps; warm bootstrap through a valid receipt.
 assert.equal((await post(api,{...movement(),quantity:1})).status,201);
 for(const quantity of [0,-1,102]){const before=snapshot();const response=await post(api,{...movement(),movementType:'out',quantity});assert.equal(response.status,quantity===102?422:400,await response.text());assert.deepEqual(snapshot(),before);}
});

test('transfer cannot round an overstock request down to the available source balance',async()=>{
 fixture();db.exec("UPDATE inventory_items SET current_qty=2.25 WHERE id='stock'");
 const before=snapshot();
 for(const quantity of [2.2504,'2.2500000000000000001']){
  const response=await post(transfers,{action:'create',sourceWarehouseId:'clean',targetWarehouseId:'assembly',itemId:'stock',quantity,movementDate:'1405/08/01'});
  assert.equal(response.status,400);assert.match((await response.json()).error,/موجودی.*کافی نیست/);assert.deepEqual(snapshot(),before);
 }
});

test('safe large whole quantities remain valid without a new business cap',async()=>{
 fixture();for(const quantity of ['10000000000000',String(Number.MAX_SAFE_INTEGER)]){
 const response=await post(api,{...movement(),itemId:'',itemName:'large '+quantity,quantity});assert.equal(response.status,400); // Unknown catalog identity still uses its original guard.
 }
 db.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('LARGE','LARGE','large safe','عدد')");
 const response=await post(api,{...movement(),itemId:'',catalogItemId:'LARGE',quantity:String(Number.MAX_SAFE_INTEGER)});assert.equal(response.status,201,await response.text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE catalog_item_id='LARGE'").get().q,Number.MAX_SAFE_INTEGER);
});

test('unsafe fractional strings never enter the safe-whole fast path or mutate stock and documents',async()=>{
 fixture();const quantity='9007199254740991.1';
 for(const movementType of ['in','out','return']){const before=snapshot();const response=await post(api,{...movement(),movementType,quantity});assert.equal(response.status,422,await response.text());assert.deepEqual(snapshot(),before);}
 let before=snapshot();let response=await post(api,{...movement(),itemId:'',catalogItemId:'KNOWN',quantity});assert.equal(response.status,422);assert.deepEqual(snapshot(),before);
 before=snapshot();response=await post(transfers,{action:'create',sourceWarehouseId:'clean',targetWarehouseId:'assembly',itemId:'stock',quantity,movementDate:'1405/08/01'});assert.equal(response.status,422);assert.deepEqual(snapshot(),before);
 actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};before=snapshot();response=await post(api,{action:'set-reorder',itemId:'stock',minQty:quantity});assert.equal(response.status,422);assert.deepEqual(snapshot(),before);
 for(const minQty of ['9007199254740991.000','9007199254740991000e-3',String(Number.MAX_SAFE_INTEGER),Number.MAX_SAFE_INTEGER]){response=await post(api,{action:'set-reorder',itemId:'stock',minQty});assert.equal(response.status,200,await response.text());assert.equal(db.prepare("SELECT min_qty q FROM inventory_items WHERE id='stock'").get().q,Number.MAX_SAFE_INTEGER);}
 before=snapshot();response=await post(api,{action:'set-reorder',itemId:'stock',minQty:'1.2345'});assert.equal(response.status,422,await response.clone().text());assert.match((await response.json()).error,/مقدار|دقت قابل ثبت/);assert.deepEqual(snapshot(),before);
});

test('safe incoming operands cannot create an unsafe balance, with no document or audit write',async()=>{
 for(const movementType of ['in','return']){
  fixture();await post(api,{...movement(),quantity:1});
  db.prepare("UPDATE inventory_items SET current_qty=? WHERE id='stock'").run(Number.MAX_SAFE_INTEGER);
  const before=snapshot();const response=await post(api,{...movement(),movementType,quantity:1});
  assert.equal(response.status,409,await response.text());assert.deepEqual(snapshot(),before);
 }
});

test('transfer receive overflow rolls back stock, ledger, transfer state and idempotency claim',async()=>{
 fixture();const created=await (await post(transfers,{action:'create',sourceWarehouseId:'clean',targetWarehouseId:'assembly',itemId:'stock',quantity:1,movementDate:'1405/08/01'})).json();
 assert.equal((await post(transfers,{action:'dispatch',id:created.documentId})).status,200);
 db.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('target','assembly','قطعه','عدد',?,'L1')").run(Number.MAX_SAFE_INTEGER);
 actor={id:'manager',roleTitle:'مدیر تولید',displayName:'مدیر'};const before=snapshot();
 const response=await post(transfers,{action:'receive',id:created.documentId});assert.equal(response.status,409,await response.text());assert.deepEqual(snapshot(),before);
});

test('serialized concurrent receipt batches admit only the addition that fits the safe balance',async()=>{
 fixture();await post(api,{...movement(),quantity:1});db.prepare("UPDATE inventory_items SET current_qty=? WHERE id='stock'").run(Number.MAX_SAFE_INTEGER-1);
 // Model D1 batch serialization while allowing both requests to read the same initial balance.
 const original=adapter.batch;let tail=Promise.resolve();adapter.batch=function(items){const next=tail.then(()=>original.call(adapter,items));tail=next.catch(()=>{});return next;};
 try {const before=db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n;
 const responses=await Promise.all([post(api,{...movement(),quantity:1}),post(api,{...movement(),quantity:1})]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='stock'").get().q,Number.MAX_SAFE_INTEGER);assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,before+1);
 } finally {adapter.batch=original;}
});

function openingFixture() {
  fixture();
  actor = { id: 'manager', roleTitle: 'مدیر تولید', displayName: 'مدیر' };
  db.exec(`
    INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('opening-raw','WH-RAW','مواد اولیه','raw');
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
      ('opening-ppa2','EW061','PPA2','کیلوگرم'),
      ('opening-other','TEST-RAW-OTHER','ماده آزمایشی','کیلوگرم'),
      ('opening-unassigned','TEST-RAW-UNASSIGNED','ماده بدون تخصیص','کیلوگرم');
    INSERT INTO warehouse_catalog_assignments(warehouse_id,catalog_item_id) VALUES
      ('opening-raw','opening-ppa2'),('opening-raw','opening-other');
  `);
}

const firstReceipt = (overrides = {}) => ({
  action: 'record-movement',
  warehouseId: 'opening-raw',
  movementType: 'in',
  catalogItemId: 'opening-ppa2',
  firstReceipt: true,
  quantity: '2.125',
  movementDate: '1405/08/01',
  lotNumber: 'TEST-OPENING-LOT',
  notes: 'علت آزمایشی ثبت موجودی',
  ...overrides,
});

const openingStock = () => db.prepare(`
  SELECT catalog_item_id AS catalog, lot_number AS lot, unit, current_qty AS quantity
  FROM inventory_items WHERE warehouse_id='opening-raw' ORDER BY catalog_item_id
`).all().map(row => ({ ...row }));

test('ordinary inbound retains optional invoice text for authorized raw and consumable movements in history', async () => {
  openingFixture();
  db.exec(`
    INSERT INTO warehouses(id,code,name,warehouse_type) VALUES('receipt-cons','WH-CONS','مصرفی آزمایشی','consumable');
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('receipt-cons-item','TEST-CONS-ITEM','قلم مصرفی','عدد');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number)
      VALUES('OLD-STOCK','opening-raw','opening-other','ماده آزمایشی','کیلوگرم',7,'OLD-LOT');
    INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
      VALUES('OLD-MOV','in','opening-raw','OLD-STOCK','ماده آزمایشی','کیلوگرم',7,'OLD-LOT','1405/07/01','OLD-REF','old','old');
  `);
  const raw = firstReceipt({ firstReceipt: undefined, referenceNo: ' 0007-F ' });
  const consumables = {...raw, warehouseId: 'receipt-cons', catalogItemId: 'receipt-cons-item',
    lotNumber: '', quantity: 2, referenceNo: '۰۰۴۸/ق'};
  for (const payload of [raw, consumables, {...consumables, referenceNo: ''}]) {
    const response = await post(api, payload);
    assert.equal(response.status, 201, await response.text());
  }
  const historyRequest = () => new Request('http://localhost/api/warehouses?action=movement-history&pageSize=100');
  let response = await api.GET(historyRequest());
  assert.equal(response.status, 200, await response.clone().text());
  const {movements} = await response.json();
  const records = new Map(movements.map(movement => [movement.referenceNo, movement]));
  for (const [reference, warehouseId, lot, quantity, unit] of [
    ['0007-F', 'opening-raw', 'TEST-OPENING-LOT', 2.125, 'کیلوگرم'],
    ['۰۰۴۸/ق', 'receipt-cons', '', 2, 'عدد'],
    ['', 'receipt-cons', '', 2, 'عدد'],
    ['OLD-REF', 'opening-raw', 'OLD-LOT', 7, 'کیلوگرم'],
  ]) {
    const row = records.get(reference);
    assert.ok(row, reference);
    assert.deepEqual([row.warehouseId,row.lotNumber,row.quantity,row.unit,row.movementType], [warehouseId,lot,quantity,unit,'in']);
  }
  assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE warehouse_id='receipt-cons'").get().current_qty, 4);

  actor = {id: 'raw-reader', roleTitle: 'کارمند', displayName: 'آزمایشی'};
  db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('raw-reader','raw-reader','آزمایشی','کارمند')");
  db.exec("INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record) VALUES('RAW-VIEW','opening-raw','raw-reader',1,0)");
  const before = snapshot();
  assert.equal((await post(api, {...consumables, referenceNo: 'DENIED'})).status, 403);
  assert.deepEqual(snapshot(), before);
  response = await api.GET(historyRequest());
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual((await response.json()).movements.map(row => row.referenceNo).sort(), ['0007-F','OLD-REF']);
});

test('first receipt uses the assigned raw catalog and ordinary ledger once, including real zero rows', async () => {
  openingFixture();
  const invalid = [
    [firstReceipt({ lotNumber: ' ' }), 400],
    [firstReceipt({ notes: {} }), 400],
    [firstReceipt({ firstReceipt: 'true' }), 400],
    [firstReceipt({ warehouseId: 'assembly' }), 400],
    [firstReceipt({ catalogItemId: 'opening-unassigned' }), 409],
  ];
  for (const [payload, status] of invalid) {
    const response = await post(api, payload);
    assert.equal(response.status, status);
  }
  denied = 'warehouse:in:record';
  assert.equal((await post(api, firstReceipt())).status, 403);
  denied = '';
  const owner = actor;
  actor = { id: 'unscoped', roleTitle: 'کارمند', displayName: 'آزمایشی' };
  assert.equal((await post(api, firstReceipt())).status, 403);
  actor = owner;
  assert.deepEqual(openingStock(), []);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM inventory_movements').get().n, 0);

  for (const catalogItemId of ['opening-ppa2', 'opening-other']) {
    const referenceNo = catalogItemId === 'opening-ppa2' ? '0008-OPEN' : '';
    const response = await post(api, firstReceipt({ catalogItemId, referenceNo }));
    assert.equal(response.status, 201, await response.text());
  }
  assert.deepEqual(openingStock(), ['opening-other', 'opening-ppa2'].map(catalog => ({
    catalog, lot: 'TEST-OPENING-LOT', unit: 'کیلوگرم', quantity: 2.125,
  })));
  const ledger = () => db.prepare('SELECT movement_type, quantity, notes, reference_no FROM inventory_movements ORDER BY rowid').all().map(row => ({ ...row }));
  const expectedLedger = ['0008-OPEN', ''].map(reference_no => ({
    movement_type: 'in', quantity: 2.125, notes: 'علت آزمایشی ثبت موجودی', reference_no,
  }));
  assert.deepEqual(ledger(), expectedLedger);

  db.prepare("UPDATE inventory_items SET current_qty=0 WHERE catalog_item_id='opening-other'").run();
  const before = openingStock();
  for (const catalogItemId of ['opening-ppa2', 'opening-other']) {
    const response = await post(api, firstReceipt({ catalogItemId, lotNumber: 'TEST-ANOTHER-LOT' }));
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, 'FIRST_RECEIPT_CONFLICT');
  }
  assert.deepEqual(openingStock(), before);
  assert.deepEqual(ledger(), expectedLedger);
});

test('a receipt committed after first receipt validation blocks the opening within its stock batch', async () => {
  openingFixture();
  const original = adapter.batch;
  adapter.batch = async function (statements) {
    if (statements.some(statement => statement.sql.includes('INSERT INTO inventory_movements'))) {
      adapter.batch = original;
      const concurrent = await post(api, firstReceipt({ firstReceipt: undefined, lotNumber: 'TEST-ALREADY-RECEIVED' }));
      assert.equal(concurrent.status, 201, await concurrent.text());
    }
    return original.call(this, statements);
  };
  try {
    const response = await post(api, firstReceipt());
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, 'FIRST_RECEIPT_CONFLICT');
    assert.deepEqual(openingStock(), [
      { catalog: 'opening-ppa2', lot: 'TEST-ALREADY-RECEIVED', unit: 'کیلوگرم', quantity: 2.125 },
    ]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM inventory_movements').get().n, 1);
  } finally {
    adapter.batch = original;
  }
});

test('existing stock can reach the exact safe boundary without a business cap',async()=>{
 fixture();const response=await post(api,{...movement(),quantity:String(Number.MAX_SAFE_INTEGER-100)});
 assert.equal(response.status,201,await response.text());assert.equal(db.prepare("SELECT current_qty q FROM inventory_items WHERE id='stock'").get().q,Number.MAX_SAFE_INTEGER);
});

test('fractional additions at the safe boundary cannot silently round back to the old balance',async()=>{
 fixture();await post(api,{...movement(),quantity:1});db.prepare("UPDATE inventory_items SET current_qty=? WHERE id='stock'").run(Number.MAX_SAFE_INTEGER);
 const before=snapshot();const response=await post(api,{...movement(),quantity:'0.125'});assert.equal(response.status,409,await response.text());assert.deepEqual(snapshot(),before);
});

test('unchanged assembly grant bootstrap preserves full snapshot across a real timestamp boundary',async()=>{
 fixture();assert.equal((await post(api,{...movement(),quantity:1})).status,201);
 const before=snapshot();
 await new Promise(resolve=>setTimeout(resolve,1100));
 const response=await post(api,{...movement(),movementType:'out',quantity:0});
 assert.equal(response.status,400,await response.text());
 assert.deepEqual(snapshot(),before);
});

test('assembly grant bootstrap still restores changed permissions and updates its timestamp',async()=>{
 fixture();assert.equal((await post(api,{...movement(),quantity:1})).status,201);
 const id='ACCESS-WHS-WH-ASSEMBLY-usr-yazdan';
 db.prepare('UPDATE warehouse_user_access SET can_record=0 WHERE id=?').run(id);
 const before=db.prepare('SELECT * FROM warehouse_user_access WHERE id=?').get(id);
 await new Promise(resolve=>setTimeout(resolve,1100));
 assert.equal((await post(api,{...movement(),quantity:1})).status,201);
 const after=db.prepare('SELECT * FROM warehouse_user_access WHERE id=?').get(id);
 assert.deepEqual([after.can_view,after.can_record,after.can_edit,after.can_approve],[1,1,1,1]);
 assert.notEqual(after.updated_at,before.updated_at);
 assert.equal(after.updated_by_user_id,before.updated_by_user_id);
});
