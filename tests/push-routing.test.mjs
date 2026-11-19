import test from 'node:test';import assert from 'node:assert/strict';
import {routePushNotice} from '../db/push-routing.mjs';
const decisionGrant=[{viewId:'purchase:decision',canView:1}];
const owner={id:'usr-milad-zamani',roleTitle:'ممیز جامع سامانه',permissions:decisionGrant,accessResolved:true};
test('factory-manager approval push is tied to the recipient, decision grant and still-open request',async()=>{
 let status='pending',decisionAllowed=true;
 const db={prepare(){return{bind(){return this;},async first(){return{status};}};}};
 const manager={...owner,id:'new-factory-manager',roleTitle:'مدیر کارخانه'};
 const can=async scope=>scope==='purchase'||scope==='purchase:decision'&&decisionAllowed;
 const notice={targetView:'purchase',targetRecordId:'PR-1',dedupeKey:'purchase-approve-PR-1-new-factory-manager'};
 assert.equal((await routePushNotice(db,manager,notice,can))?.category,'approval');
 assert.equal(await routePushNotice(db,owner,notice,can),null);
 assert.equal(await routePushNotice(db,manager,{...notice,targetRecordId:'PR-2'},can),null);
 assert.equal(await routePushNotice(db,{...manager,roleTitle:'مدیر خرید'},notice,can),null);
 decisionAllowed=false;
 assert.equal(await routePushNotice(db,manager,notice,can),null);
 decisionAllowed=true;status='approved';
 assert.equal(await routePushNotice(db,manager,notice,can),null);
});
test('purchase under review keeps the managers existing approval push actionable without buyer access',async()=>{
 const db={prepare(){return{bind(){return this;},async first(){return{status:'under_review'};}};}};
 const notice={targetView:'purchase',targetRecordId:'PR-1',dedupeKey:'purchase-approve-PR-1-usr-milad-zamani'};
 assert.equal((await routePushNotice(db,owner,notice,async()=>true))?.category,'approval');
 assert.equal(await routePushNotice(db,{id:'usr-saghian'},{...notice,dedupeKey:'purchase-buy-PR-1-usr-saghian'},async()=>true),null);
});
test('push routing requires current record assignment and action permission, never view alone',async()=>{
 let row={status:'pending'},permission=true;const db={prepare(){return{bind(){return this;},async first(){return row;}};}};const can=async()=>permission;
 const n={targetView:'purchase',targetRecordId:'PR-1',dedupeKey:'purchase-approve-PR-1-usr-milad-zamani'};
 assert.equal((await routePushNotice(db,owner,n,can)).category,'approval');
 assert.equal(await routePushNotice(db,{id:'OTHER'},n,can),null);permission=false;assert.equal(await routePushNotice(db,owner,n,can),null);permission=true;row={status:'received'};assert.equal(await routePushNotice(db,owner,n,can),null);
 row={status:'purchased'};assert.equal((await routePushNotice(db,{id:'usr-ghavamzadeh'},{...n,dedupeKey:'purchase-receive-PR-1-usr-ghavamzadeh'},can)).category,'purchase');
 row={status:'rework_assigned',assigned_to_user_id:'SELF'};const ncr={targetView:'nonconformities',targetRecordId:'N-1',dedupeKey:'ncr-assigned:N-1:SELF'};assert.equal((await routePushNotice(db,{id:'SELF'},ncr,can)).category,'ncr');assert.equal(await routePushNotice(db,{id:'OTHER'},ncr,can),null);
 assert.equal(await routePushNotice(db,{id:'usr-milad-zamani'},{targetView:'transfer',targetRecordId:'Q-1',dedupeKey:'quality-review-Q-1-usr-milad-zamani'},can),null);
});
