import {bindTerminal}from'./provider-binding.mjs';
const valid=value=>{if(!value)throw Error('ROLLBACK_RESUME_PRECONDITION');},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),sha=s=>/^[a-f0-9]{64}$/.test(s||'');
export function assertRollbackResumeReady({binding,old,baseline,journal,terminal,releases,enableAttemptExists,verifiedExists}){
 valid(enableAttemptExists===false&&verifiedExists===false);valid(binding&&old?.version==='0.23.1'&&baseline?.verified===true&&baseline.enabled==='0'&&same(baseline.binding,binding));valid(sha(baseline.full?.schemaSha256)&&baseline.full.integrity==='ok'&&baseline.full.foreignKeys===0);for(const d of [baseline.objects,baseline.logicalObjects])valid(d&&sha(d.sha256)&&Number.isSafeInteger(d.count)&&d.count>=0);
 valid(journal?.app==='bpa-erp-copy-20261015'&&journal.version===old.version&&journal.commit===old.commit&&journal.contextDigest===old.contextSha256&&journal.runId===binding.runId&&journal.intent===binding.intent);
 for(const key of ['app','runId','version','commit','contextDigest','intent','message','anchor','startedAt','baselineIds'])valid(same(journal[key],terminal?.[key]));valid(terminal?.record?.state==='READY'&&terminal.record.type==='DEPLOY');
 valid(releases.filter(r=>!journal.baselineIds.includes(r._id)).every(r=>r.state==='READY'));const record=bindTerminal({...journal,releases});valid(record.state==='READY'&&['_id','type','state','createdAt','message'].every(k=>record[k]===terminal.record[k]));return record;
}
