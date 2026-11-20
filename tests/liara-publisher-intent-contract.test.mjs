import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
test('publisher freezes reviewed stage and persists independent intent before CLI deployment',async()=>{
 const source=await fs.readFile(new URL('../scripts/publish-liara-release.mjs',import.meta.url),'utf8');
 const offline=source.indexOf('prepare:()=>prepareOfflineDependencies('),snapshot=source.indexOf('await snapshotStage(stage)'),backup=source.indexOf('const backup=acceptedBackup||await remote'),independent=source.indexOf('await downloadAndVerifyPredeployBackup('),persist=source.indexOf('await persistPreparedIntent({remote,prepared,log})'),freeze=source.indexOf('await assertStageFrozen(stage,snapshot)',persist),deploy=source.indexOf("await run(process.execPath"),finalize=source.indexOf('await remote(finalizeIntentScript(');
 for(const [name,index]of Object.entries({offline,snapshot,backup,independent,persist,freeze,deploy,finalize}))assert.ok(index>=0,name+' boundary must exist');
 assert.ok(offline<snapshot&&snapshot<backup&&backup<independent&&independent<persist&&persist<freeze&&freeze<deploy&&deploy<finalize,'independent restored backup, immutable intent and frozen stage must precede deployment/finalization');
 assert.match(source,/if\(artifact\.version==='0\.25\.0'\)/);assert.match(source,/independent\.proof\.restored!==true/);
 assert.match(source,/finalizeIntentScript\(prepared\.id,\['0\.25\.0','0\.25\.1'\]\.includes\(artifact\.version\)\?\{version:artifact\.version\}:undefined\)/);
 assert.match(source,/BPA_PRODUCTION_ENABLED'\)!=='1'/);
 assert.match(source,/verifyWithRetries/);assert.match(source,/finalizeIntentScript/);
});
test('resume is an explicit intent operation that cannot stage or deploy an image',async()=>{
 const source=await fs.readFile(new URL('../scripts/resume-liara-release.mjs',import.meta.url),'utf8').catch(()=> '');
 assert.match(source,/--intent/);assert.match(source,/BPA_PRODUCTION_ENABLED'\)!=='0'/);assert.match(source,/await probe\(503\)/);
 assert.match(source,/resumePreparedRelease/);
 const shared=await fs.readFile(new URL('../scripts/lib/liara-release-resume.mjs',import.meta.url),'utf8');assert.match(shared,/verifyIntentScript/);assert.match(shared,/finalizeIntentScript/);assert.match(shared,/verified!==true/);
 assert.doesNotMatch(source,/prepareOfflineDependencies|spawn\(|'deploy'/);
 const verify=shared.indexOf('await verifyWithRetries('),backup=shared.indexOf('const backup=await remote(backupScript)'),independent=shared.indexOf('await verifyIndependentBackup(backup)'),proof=shared.indexOf('await saveProof('),finalize=shared.indexOf('await remote(finalizeIntentScript('),enable=shared.indexOf('await enable(result)');
 for(const [name,index]of Object.entries({verify,backup,independent,proof,finalize,enable}))assert.ok(index>=0,name+' resume boundary must exist');
 assert.ok(verify<backup&&backup<independent&&independent<proof&&proof<finalize&&finalize<enable);
 assert.match(shared,/finalizeIntentScript\(intent,\{resumeBackup:backup,\.\.\.\(version\?\{version\}:\{\}\)\}\)/);
 assert.match(shared,/version==='0\.25\.0'/);assert.match(shared,/independent\.proof\.restored!==true/);assert.match(shared,/independent\.proof\.backupKey!==backup\.key/);
});

test('publisher proves only the reviewed recovery baseline before maintenance and never derives old identity from a candidate',async()=>{
 const source=await fs.readFile(new URL('../scripts/publish-liara-release.mjs',import.meta.url),'utf8');
 assert.match(source,/import\s*\{[^}]*reviewedCurrentRecoveryBaseline[^}]*\}\s*from\s*['"]\.\/lib\/liara-release-recovery\.mjs['"]/);
 assert.match(source,/const oldVersion=reviewedCurrentRecoveryBaseline\.version/);
 assert.match(source,/oldProof\.commit!==reviewedCurrentRecoveryBaseline\.commit/);
 assert.doesNotMatch(source,/const oldVersion\s*=\s*(?:artifact|snapshot|prepared|project|active)\./);
 const proof=source.indexOf('oldProof.commit!==reviewedCurrentRecoveryBaseline.commit'),maintenance=source.indexOf("await setEnabled('0')");assert.ok(proof>=0&&maintenance>=0&&proof<maintenance);
});
