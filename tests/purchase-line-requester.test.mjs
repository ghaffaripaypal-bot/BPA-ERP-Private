import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

// Reuse the existing purchase API fixture (real migrations in node:sqlite, stubbed auth).
async function fixtureApi(){
 const file=new URL('./purchase-receipts-api.test.mjs',import.meta.url);
 let source=fs.readFileSync(file,'utf8').split('\ntest(')[0];
 source=source.replace('const root=new URL(\'../\',import.meta.url)',`const root=new URL(${JSON.stringify(new URL('../',import.meta.url).href)})`).replace(/from (['"])(\.\.?\/[^'"]+)\1/g,(_,q,p)=>'from '+JSON.stringify(new URL(p,file).href)).replace("from 'typescript'",'from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
 return import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {api,fixture,post,line,stored};export const sql=()=>db;export const setActor=id=>{actor={...actor,id}};').toString('base64'));
}
const requester={id:'usr-line-requester',username:'line-requester',displayName:'درخواست‌کنندهٔ خط',roleTitle:'اپراتور تولید'};
function addRequester(db,{active=1}={}){
 db.prepare('INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES(?,?,?,?,?)').run(requester.id,requester.username,requester.displayName,requester.roleTitle,active);
}
async function create(f,items,key=crypto.randomUUID()){
 const response=await f.post({action:'create',items},key);
 return {response,body:await response.clone().json()};
}

test('a new purchase line stores the requester with the account name, not the posted label',async()=>{
 const f=await fixtureApi();f.fixture();const db=f.sql();
   addRequester(db);
  const {response}=await create(f,[{...f.line,requesterUserId:requester.id,requesterName:'نام جعلی'}]);
  assert.equal(response.status,201,await response.clone().text());
  const item=db.prepare('SELECT items FROM purchase_requests').get().items;
  const [stored]=JSON.parse(item);
  assert.equal(stored.requesterUserId,requester.id);
  assert.equal(stored.requesterName,requester.displayName);
});

test('requester identity must be an active account and a rejected line writes nothing',async()=>{
 const f=await fixtureApi();f.fixture();const db=f.sql();
   addRequester(db,{active:0});
  let result=await create(f,[{...f.line,requesterUserId:requester.id}]);
  assert.equal(result.response.status,400,await result.response.clone().text());
  assert.match(result.body.error,/درخواست‌کنندهٔ ردیف 1/);
  result=await create(f,[{...f.line,requesterUserId:'usr-does-not-exist'}]);
  assert.equal(result.response.status,400,await result.response.clone().text());
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM purchase_requests').get().n,0);
});

test('a line without a requester stays empty for old documents and is never invented on edit',async()=>{
 const f=await fixtureApi();f.fixture();const db=f.sql();
   addRequester(db);
  const id='PR-LEGACY-LINE',legacy={...f.line,lineId:'LINE-LEGACY',itemName:'قطعهٔ قدیمی',catalogItemId:'',freeTextVersion:1};
  db.prepare('INSERT INTO purchase_requests(id,request_no,status,subject,warehouse_id,items,notes,requested_by_user_id,requested_by_name) VALUES(?,?,?,?,?,?,?,?,?)')
   .run(id,id,'pending','قدیمی','W',JSON.stringify([legacy]),'','usr-milad-zamani','سرپرست قدیمی');
  const read=await f.api.GET(new Request('http://localhost/api/purchase-requests?requestId='+id));
  const [request]=(await read.json()).requests;
  const [readItem]=JSON.parse(request.items);
  assert.equal(readItem.requesterUserId,undefined);
  assert.equal(readItem.requesterName,undefined);
  const edit=await f.post({action:'edit-request',id,priority:'normal',notes:'ویرایش',items:[{...readItem,quantity:3}]});
  assert.equal(edit.status,200,await edit.clone().text());
  const [edited]=f.stored(id);
  assert.equal(edited.requesterUserId,undefined);
  assert.equal(edited.requesterName,undefined);
});

test('receiving a purchased line hands the stock to that line requester and keeps the request header',async()=>{
 const f=await fixtureApi();f.fixture();const db=f.sql();
   addRequester(db);
  const {response,body}=await create(f,[{...f.line,quantity:4,requesterUserId:requester.id}]);
  assert.equal(response.status,201,await response.clone().text());
  const documentId=body.documentId;
  db.prepare("UPDATE purchase_requests SET status='purchased',buyer_user_id='usr-saghian',buyer_name='خریدار آزمون' WHERE id=?").run(documentId);
  const [item]=f.stored(documentId);
  f.setActor('usr-ghavamzadeh');
  const received=await f.post({action:'mark-received',id:documentId,receiptLines:[{lineId:item.lineId,quantity:4,lotNumber:'LOT-LINE'}]});
  assert.equal(received.status,200,await received.clone().text());
  const movement=db.prepare('SELECT requester_user_id AS userId,requester_name AS name FROM inventory_movements').get();
  assert.equal(movement.userId,requester.id);
  assert.equal(movement.name,requester.displayName);
  assert.equal(db.prepare('SELECT requested_by_user_id FROM purchase_requests WHERE id=?').get(documentId).requested_by_user_id,'usr-milad-zamani');
});

test('the requester picker reads the active account list from the purchase endpoint',async()=>{
 const f=await fixtureApi();f.fixture();const db=f.sql();
 addRequester(db);
 db.prepare('INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES(?,?,?,?,0)').run('usr-retired','retired','حساب غیرفعال','اپراتور');
 const response=await f.api.GET(new Request('http://localhost/api/purchase-requests?requesters=1'));
 assert.equal(response.status,200,await response.clone().text());
 const {requesters}=await response.json();
 assert.deepEqual(requesters,[{id:requester.id,name:requester.displayName}]);
});
