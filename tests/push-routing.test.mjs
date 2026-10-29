import test from 'node:test';import assert from 'node:assert/strict';
import {routePushNotice} from '../db/push-routing.mjs';
test('purchase under review keeps the managers existing approval push actionable without buyer access',async()=>{
 const db={prepare(){return{bind(){return this;},async first(){return{status:'under_review'};}};}};
 const notice={targetView:'purchase',targetRecordId:'PR-1',dedupeKey:'purchase-approve-PR-1-usr-milad-zamani'};
 assert.equal((await routePushNotice(db,{id:'usr-milad-zamani'},notice,async()=>true))?.category,'approval');
 assert.equal(await routePushNotice(db,{id:'usr-saghian'},{...notice,dedupeKey:'purchase-buy-PR-1-usr-saghian'},async()=>true),null);
});
test('push routing requires current record assignment and action permission, never view alone',async()=>{
 let row={status:'pending'},permission=true;const db={prepare(){return{bind(){return this;},async first(){return row;}};}};const can=async()=>permission;
 const n={targetView:'purchase',targetRecordId:'PR-1',dedupeKey:'purchase-approve-PR-1-usr-milad-zamani'};
 assert.equal((await routePushNotice(db,{id:'usr-milad-zamani'},n,can)).category,'approval');
 assert.equal(await routePushNotice(db,{id:'OTHER'},n,can),null);permission=false;assert.equal(await routePushNotice(db,{id:'usr-milad-zamani'},n,can),null);permission=true;row={status:'received'};assert.equal(await routePushNotice(db,{id:'usr-milad-zamani'},n,can),null);
 row={status:'purchased'};assert.equal((await routePushNotice(db,{id:'usr-ghavamzadeh'},{...n,dedupeKey:'purchase-receive-PR-1-usr-ghavamzadeh'},can)).category,'purchase');
 row={status:'rework_assigned',assigned_to_user_id:'SELF'};const ncr={targetView:'nonconformities',targetRecordId:'N-1',dedupeKey:'ncr-assigned:N-1:SELF'};assert.equal((await routePushNotice(db,{id:'SELF'},ncr,can)).category,'ncr');assert.equal(await routePushNotice(db,{id:'OTHER'},ncr,can),null);
 assert.equal(await routePushNotice(db,{id:'usr-milad-zamani'},{targetView:'transfer',targetRecordId:'Q-1',dedupeKey:'quality-review-Q-1-usr-milad-zamani'},can),null);
});
