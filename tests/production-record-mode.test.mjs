import test from 'node:test';
import assert from 'node:assert/strict';
test('independent statistics actor and stored discriminator fail closed', async()=>{
 const mode=await import('../app/lib/production-record-mode.mjs').catch(()=>({}));
 assert.equal(mode.RECORD_MODE_STATISTICS,'statistics_only');
 assert.equal(mode.canRecordIndependentStatistics({id:'usr-azizi'}),true);
 for(const user of [null,{}, {id:'usr-admin'},{id:'usr-azizi-spoof'}])assert.equal(mode.canRecordIndependentStatistics(user),false);
 assert.equal(mode.isStatisticsRecord({record_mode:'statistics_only'}),true);
 assert.equal(mode.isStatisticsRecord({recordMode:'statistics_only'}),true);
 for(const row of [null,{}, {record_mode:'operational',recordMode:'statistics_only'}])assert.equal(mode.isStatisticsRecord(row),false);
});
