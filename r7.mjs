import fs from 'node:fs';
const f='tests/purchase-receipts-api.test.mjs';let s=fs.readFileSync(f,'utf8');
s=s.replace("['usr-ghavamzadeh','receive']]);","['usr-ghavamzadeh','receive'],['usr-buyer-two','buy']]);");
const marker="test('invalid negative nonfinite nonnumeric duplicate";
if(!s.includes(marker))throw Error('m');
const t=`test('discrepancy notices follow the request buyer by purchase-stage grant, not by a fixed account',async()=>{
 const doc=await purchased([{...line,quantity:1},{...line,catalogItemId:'D',itemName:'تحویل‌نشده',quantity:1}]);
 assert.equal((await receive(doc,[1,0])).status,200);
 db.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-buyer-two','buyer2','buyer2','buyer'),('usr-no-stage','nostage','nostage','buyer')");
 const payload={action:'report-receipt-discrepancy',id:doc.id};
 db.prepare("UPDATE purchase_requests SET buyer_user_id='usr-no-stage' WHERE id=?").run(doc.id);
 actor.id='usr-ghavamzadeh';
 assert.equal((await post(payload)).status,409);
 assert.equal(db.prepare("SELECT count(*) total FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%'").get().total,0);
 db.prepare("UPDATE purchase_requests SET buyer_user_id='usr-buyer-two' WHERE id=?").run(doc.id);
 const ok=await post(payload);assert.equal(ok.status,200,await ok.clone().text());
 assert.deepEqual(db.prepare("SELECT user_id FROM user_notifications WHERE dedupe_key LIKE 'purchase-receipt-discrepancy:%'").all().map(r=>r.user_id),['usr-buyer-two']);
});

`;
s=s.replace(marker,t+marker);fs.writeFileSync(f,s);
