import assert from'node:assert/strict';import path from'node:path';
export const evidenceNames=Object.freeze(['ci-result.json','final-gates-source.json','final-unit-summary.json','final-unit.log','portable-branch-result.json','portable-branch-final.log','browser-aggregate.json','build-result.json','typecheck-result.json']);
export function assertSourcePaths(tracked,files){assert.ok(Array.isArray(tracked)&&tracked.length>0);assert.ok(files&&typeof files==='object');assert.deepEqual(Object.keys(files).sort(),[...tracked].sort());for(const n of tracked)assert.ok(!path.isAbsolute(n)&&!n.split(/[\\/]/).includes('..'));return true;}
export function assertEvidenceNames(evidence){assert.ok(evidence&&typeof evidence==='object');assert.deepEqual(Object.keys(evidence).sort(),[...evidenceNames].sort());return true;}
export function assertDispatchProof(persistence,binding){assert.equal(persistence?.persisted,true);assert.deepEqual(persistence.binding,binding);return true;}
