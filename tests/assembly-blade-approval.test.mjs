import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveApprovedAssemblyIdentity} from '../app/lib/assembly-source-approvals.mjs';

const entity={entity_key:'trocar:تیغ سایز 5',family:'trocar',name:'تیغ سایز 5',kind:'raw',unit:'عدد',stock_status:'linked',catalog_id:'OLD',catalog_code:'ITM-FE8B5A0C'};
const old={id:'OLD',code:'ITM-FE8B5A0C',base_unit:'عدد',is_active:1};
const approved={id:'NEW',code:'ET001',base_unit:'عدد',is_active:1};
const parents=['trocar:پیش تولید ماژول 1 سایز 5','trocar:پیش تولید ماژول 1 استیل سایز 5','trocar:مونتاژ تیغ و شفت پلی کربنات سایز 5','trocar:مونتاژ تیغ و شفت استیل سایز 5'];

test('blade approval applies to four exact contexts while old revisions keep their original identity',()=>{
 for(const parentKey of parents){
  const current=resolveApprovedAssemblyIdentity(entity,[old,approved],{parentKey});
  assert.equal(current.catalog_id,'NEW');assert.equal(current.catalog_code,'ET001');assert.equal(current.ownerBladeApproval,true);
  const historical=resolveApprovedAssemblyIdentity(entity,[old,approved],{parentKey,legacyRevision:true});
  assert.equal(historical.catalog_id,'OLD');assert.equal(historical.catalog_code,'ITM-FE8B5A0C');
 }
 const unrelated=resolveApprovedAssemblyIdentity(entity,[old,approved],{parentKey:'trocar:دیگر'});
 assert.equal(unrelated.catalog_id,'OLD');
 const explicit=resolveApprovedAssemblyIdentity({...entity,catalog_id:'CUSTOM',catalog_code:'OTHER'},[approved],{parentKey:parents[0]});
 assert.equal(explicit.catalog_code,'OTHER');
});

test('blade approval fails closed for absent, inactive, duplicate or wrong-unit catalog entries',()=>{
 for(const catalog of [[old],[old,{...approved,is_active:0}],[old,approved,{...approved,id:'DUP',code:'et001'}],[old,{...approved,base_unit:'کیلوگرم'}]]){
  const result=resolveApprovedAssemblyIdentity(entity,catalog,{parentKey:parents[0]});
  assert.equal(result.stock_status,'unit_or_code_missing');assert.equal(result.ownerBladeRequired,true);
 }
});
