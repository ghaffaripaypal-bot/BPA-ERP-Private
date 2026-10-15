import test from 'node:test';
import assert from 'node:assert/strict';
import {requireCutoverAcceptance,requireFinalSnapshot} from '../scripts/lib/liara-cutover-gates.mjs';
test('production cutover refuses missing acceptance, invalid/future/expired freezes and snapshots from before the freeze',()=>{
 const now=Date.parse('2026-10-15T18:00:00Z'),frozen=now-60000;
 const proof={copyApiAccepted:true,copyUiAccepted:true,copyRestartAccepted:true,encryptedOffDiskRestoreAccepted:true,offInstanceLocalCopyAccepted:true,directSmsAccepted:true,sourceFrozen:true,sourceStableAfterDrain:true,sourceFrozenAt:new Date(frozen).toISOString()};
 assert.equal(requireCutoverAcceptance(proof,now),frozen);
 for(const key of Object.keys(proof).filter(key=>key!=='sourceFrozenAt'))assert.throws(()=>requireCutoverAcceptance({...proof,[key]:false},now),/acceptance missing/);
 for(const at of ['invalid',new Date(now+1).toISOString(),new Date(now-1800001).toISOString()])assert.throws(()=>requireCutoverAcceptance({...proof,sourceFrozenAt:at},now),/fresh frozen/);
 const verified={readOnly:true,missingReferences:0,tablesVerified:88,rowsVerified:15272,objectsVerified:23,at:new Date(now).toISOString()};requireFinalSnapshot(verified,frozen,now);
 for(const patch of [{readOnly:false},{missingReferences:1},{tablesVerified:0},{at:'invalid'},{at:new Date(frozen-1).toISOString()},{at:new Date(now+1).toISOString()}])assert.throws(()=>requireFinalSnapshot({...verified,...patch},frozen,now),/verification required/);
});
