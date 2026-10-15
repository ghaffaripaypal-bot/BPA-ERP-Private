import test from 'node:test';
import assert from 'node:assert/strict';
import {migrationFrozen,migrationBlocksRequest,migrationFreezeResponse} from '../app/lib/migration-freeze.mjs';
test('migration freeze is opt-in, blocks all APIs including GET side effects and preserves static access',async()=>{
 for(const value of [undefined,'0','false','',1])assert.equal(migrationFrozen({BPA_MIGRATION_READ_ONLY:value}),false);
 for(const method of ['POST','PUT','PATCH','DELETE']){
  assert.equal(migrationBlocksRequest({method},{BPA_MIGRATION_READ_ONLY:'1'}),true);
  assert.equal(migrationBlocksRequest({method},{}),false);
 }
 for(const method of ['GET','HEAD','OPTIONS'])assert.equal(migrationBlocksRequest({method},{BPA_MIGRATION_READ_ONLY:'1'}),false);
 for(const method of ['GET','HEAD','POST','OPTIONS'])assert.equal(migrationBlocksRequest({method,url:'https://erp.evotecmed.com/api/catalog'},{BPA_MIGRATION_READ_ONLY:'1'}),true);
 const response=migrationFreezeResponse();assert.equal(response.status,503);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal((await response.json()).code,'MIGRATION_READ_ONLY');
});
