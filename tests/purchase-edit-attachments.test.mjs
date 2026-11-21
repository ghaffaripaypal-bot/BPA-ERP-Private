import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

async function fixtureApi(){
  const file=new URL('./purchase-actual-api.test.mjs',import.meta.url);
  let source=fs.readFileSync(file,'utf8').split('\ntest(')[0];
  source=source.replace('const root=new URL(\'../\',import.meta.url)',`const root=new URL(${JSON.stringify(new URL('../',import.meta.url).href)})`).replace(/from (['"])(\.\.?\/[^'"]+)\1/g,(_,q,p)=>'from '+JSON.stringify(new URL(p,file).href)).replace("from 'typescript'",'from '+JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('typescript')).href));
  return import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {api,fixture,post,line};export const sql=()=>db;').toString('base64'));
}

test('editing a purchase from the redacted list keeps stored item attachments', async () => {
  const f=await fixtureApi();
  f.fixture();
  const db=f.sql();
  try {
    const attachmentData='data:text/plain;base64,QQ==';
    const storedItems=[{
      catalogItemId:'C', itemCode:'EC1', lineId:'LINE-1', snapshotVersion:1,
      itemName:'قطعه', unit:'عدد', quantity:2, description:'', warehouseId:'W', supplierName:'',
      attachmentUrl:'', attachmentName:'spec.txt', attachmentType:'text/plain', attachmentData,
    }];
    db.prepare("INSERT INTO purchase_requests(id,request_no,status,subject,warehouse_id,items,notes,attachment_data,requested_by_user_id,requested_by_name) VALUES(?,?,'pending',?,'W',?,?,'','usr-milad-zamani','synthetic')")
      .run('PR-ATT-1','PR-ATT-1','قطعه',JSON.stringify(storedItems),'یادداشت قبلی');

    const list=await f.api.GET(new Request('http://test.invalid/api/purchase-requests?detailPage=1&page=1&pageSize=20'));
    assert.equal(list.status,200,await list.clone().text());
    const listed=(await list.json()).requests.find((row)=>row.id==='PR-ATT-1');
    assert.ok(listed, 'list should include the request');
    const redacted=JSON.parse(listed.items);
    assert.equal(redacted[0].attachmentData,'');
    assert.equal(redacted[0].lineId,'LINE-1');

    const edited=await f.post({
      action:'edit-request',
      id:'PR-ATT-1',
      priority:'normal',
      notes:'یادداشت تازه',
      editComment:'اصلاح توضیحات بدون تغییر پیوست',
      items:redacted,
    });
    assert.equal(edited.status,200,await edited.clone().text());

    const detail=await f.api.GET(new Request('http://test.invalid/api/purchase-requests?requestId=PR-ATT-1'));
    assert.equal(detail.status,200,await detail.clone().text());
    const detailed=(await detail.json()).requests[0];
    const items=JSON.parse(detailed.items);
    assert.equal(items[0].attachmentData,attachmentData);
    assert.equal(items[0].attachmentName,'spec.txt');
    assert.equal(detailed.notes,'یادداشت تازه');
  } finally {
    db.close();
  }
});