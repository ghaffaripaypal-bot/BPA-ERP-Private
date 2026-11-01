import {assertPreserved}from'./preservation.mjs';
import {compactReleaseMessage}from'./provider-binding.mjs';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),valid=c=>{if(!c)throw Error('ROLLBACK_COMPLETION_CHECKPOINT');};
export const FROZEN_ROLLBACK={version:'0.23.1',commit:'ac0569505b15bcde87ffca0a610cbb5a8c0681c2',contextSha256:'5bd7ce3fb7f05228cde1d71cbd35709152256e39ead52e85291c37730156be68',receiptSha256:'9af23ef416b9295af0eec983f0d9156b8407ae382f22335aa831eed2d3cb6f98'};
export const COMPLETION_HEAD='2652c092483a79eef034772ee8c93b4855d00c80';
export function assertRollbackCompletionCheckpoint({old,before,pre,attempt,journal,terminal,expected,candidate,currentHead}){
 valid(currentHead===COMPLETION_HEAD&&candidate?.descriptor?.commit===currentHead);for(const[k,v]of Object.entries(FROZEN_ROLLBACK))valid(old?.[k]===v);
 const binding={runId:candidate.runId,commit:candidate.descriptor.commit,contextDigest:candidate.snapshot.contextDigest,intent:expected.prepared.id,backupKey:expected.prepared.intent.backup.key,backupSha256:expected.prepared.intent.backup.sha256};for(const x of [expected,before,pre,attempt])valid(same(x?.binding,binding));
 for(const key of ['app','runId','version','commit','contextDigest','intent','message','anchor','startedAt','baselineIds'])valid(same(terminal?.[key],journal?.[key]));
 valid(journal.app==='bpa-erp-copy-20261015'&&journal.runId===binding.runId&&journal.intent===binding.intent&&journal.version===old.version&&journal.commit===old.commit&&journal.contextDigest===old.contextSha256&&journal.message===compactReleaseMessage(journal));valid(terminal.record?.state==='READY'&&terminal.record.type==='DEPLOY');
 valid(attempt.resumed===true&&attempt.terminalReleaseId===terminal.record._id&&pre.verified===true&&pre.actual?.verified===true&&pre.actual.enabled==='0'&&pre.actual.version===old.version);const dates=[terminal.terminalVerifiedAt,pre.at,attempt.at].map(Date.parse);valid(dates.every(Number.isFinite)&&dates[0]<=dates[1]&&dates[1]<=dates[2]);
 assertPreserved(before.full,pre.actual.full);valid(same(before.objects,pre.actual.objects)&&same(before.logicalObjects,pre.actual.logicalObjects));return binding;
}
export function assertObservedRollbackRecord(observed,stored){valid(observed&&stored&&['_id','type','state','createdAt','message'].every(k=>observed[k]===stored[k]));return observed;}
