import assert from'node:assert/strict';import{assertPreserved,assertOldCellsPreserved}from'./preservation.mjs';
export function assertRollbackBaseline({before,expected,binding,enableAttempt=null,preservationProof=null,checked=null}){
 assert.ok([expected.baseline.schemaSha256,expected.expected.schemaSha256].includes(before.full.schemaSha256));
 assert.equal(before.full.integrity,'ok');assert.equal(before.full.foreignKeys,0);
 if(enableAttempt){assert.deepEqual(enableAttempt.binding,binding);assert.deepEqual(preservationProof?.binding,binding);assert.equal(preservationProof.verified,true);assert.equal(enableAttempt.terminalReleaseId,preservationProof.terminalReleaseId);}
 else{if(before.full.schemaSha256===expected.baseline.schemaSha256)assertPreserved(expected.baseline,before.full);else{assert.ok(checked);assertPreserved(expected.expected,checked.full);assertOldCellsPreserved(expected.baseline,checked.projected,{requiredMarkers:['0116-audit-report-keyset','0117-monthly-plan-product']});}assert.deepEqual(expected.objects,before.objects);}
 return true;
}
