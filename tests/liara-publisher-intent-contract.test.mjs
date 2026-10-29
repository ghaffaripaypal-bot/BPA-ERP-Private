import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
test('publisher freezes reviewed stage and persists independent intent before CLI deployment',async()=>{
 const source=await fs.readFile(new URL('../scripts/publish-liara-release.mjs',import.meta.url),'utf8');
 const snapshot=source.indexOf('await snapshotStage(stage)'),backup=source.indexOf('const backup=await remote'),persist=source.indexOf('await persistPreparedIntent({remote,prepared,log})'),deploy=source.indexOf("await run(process.execPath");
 assert.ok(snapshot>source.indexOf('await prepareOfflineDependencies'));
 assert.ok(persist>backup&&persist<deploy,'intent must be persisted after backup and before deploy');
 assert.ok(source.indexOf('await assertStageFrozen(stage,snapshot)',persist)<deploy);
 assert.match(source,/BPA_PRODUCTION_ENABLED'\)!=='1'/);
 assert.match(source,/verifyWithRetries/);assert.match(source,/finalizeIntentScript/);
});
test('resume is an explicit intent operation that cannot stage or deploy an image',async()=>{
 const source=await fs.readFile(new URL('../scripts/resume-liara-release.mjs',import.meta.url),'utf8').catch(()=> '');
 assert.match(source,/--intent/);assert.match(source,/BPA_PRODUCTION_ENABLED'\)!=='0'/);assert.match(source,/await probe\(503\)/);
 assert.match(source,/resumePreparedRelease/);
 const shared=await fs.readFile(new URL('../scripts/lib/liara-release-resume.mjs',import.meta.url),'utf8');assert.match(shared,/verifyIntentScript/);assert.match(shared,/finalizeIntentScript/);assert.match(shared,/verified!==true/);
 assert.doesNotMatch(source,/prepareOfflineDependencies|spawn\(|'deploy'/);
 assert.ok(shared.indexOf('finalizeIntentScript(intent,{resumeBackup:backup})')<shared.indexOf('await enable(result)'));
});

test('publisher proves only the reviewed current97 baseline before maintenance and never derives old identity from a candidate',async()=>{
 const source=await fs.readFile(new URL('../scripts/publish-liara-release.mjs',import.meta.url),'utf8');
 assert.match(source,/import\s*\{[^}]*reviewedCurrentRecoveryBaseline[^}]*\}\s*from\s*['"]\.\/lib\/liara-release-recovery\.mjs['"]/);
 assert.match(source,/const oldVersion=reviewedCurrentRecoveryBaseline\.version/);
 assert.match(source,/oldProof\.commit!==reviewedCurrentRecoveryBaseline\.commit/);
 assert.doesNotMatch(source,/const oldVersion\s*=\s*(?:artifact|snapshot|prepared|project|active)\./);
 assert.ok(source.indexOf('oldProof.commit!==reviewedCurrentRecoveryBaseline.commit')<source.indexOf("await setEnabled('0')"));
});
