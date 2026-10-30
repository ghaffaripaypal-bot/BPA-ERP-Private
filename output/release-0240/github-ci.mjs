import fs from'node:fs/promises';import{spawnSync,execFileSync}from'node:child_process';import{fileURLToPath}from'node:url';import path from'node:path';import assert from'node:assert/strict';
const out=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(out,'../..'),repo='ghaffaripaypal-bot/BPA-ERP-Private',workflow=386455443,mode=process.argv[2];
assert.ok(['--dispatch','--poll'].includes(mode));
const result=spawnSync('git',['credential','fill'],{cwd:root,input:'protocol=https\nhost=github.com\n\n',encoding:'utf8',windowsHide:true});
const credentials=Object.fromEntries((result.stdout||'').trim().split(/\r?\n/).map(l=>{const i=l.indexOf('=');return[l.slice(0,i),l.slice(i+1)]}));assert.ok(credentials.password,'Existing Git credential required');
async function api(resource,{method='GET',body}={}){const r=await fetch('https://api.github.com/repos/'+repo+resource,{method,headers:{Authorization:'Bearer '+credentials.password,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('GITHUB_API_STATUS_'+r.status);return r.status===204?null:r.json();}
const runs=()=>api('/actions/workflows/'+workflow+'/runs?branch=master&per_page=30');
if(mode==='--dispatch'){
 const head=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),remote=execFileSync('git',['ls-remote','github','refs/heads/master'],{cwd:root,encoding:'utf8',windowsHide:true}).trim().split(/\s/)[0];assert.equal(remote,head);
 const before=await runs(),journal={startedAt:new Date().toISOString(),head_sha:head,branch:'master',workflow,baselineIds:before.workflow_runs.map(r=>r.id)};
 await fs.writeFile(path.join(out,'ci-dispatch.json'),JSON.stringify(journal,null,2),{mode:0o600,flag:'wx'});await api('/actions/workflows/'+workflow+'/dispatches',{method:'POST',body:{ref:'master'}});console.log(JSON.stringify({dispatched:true,head_sha:head,workflow}));
}else{
 const start=JSON.parse(await fs.readFile(path.join(out,'ci-dispatch.json'),'utf8'));let last;
 for(let i=0;i<120;i++){
  const data=await runs(),fresh=data.workflow_runs.filter(r=>!start.baselineIds.includes(r.id)&&r.head_sha===start.head_sha&&r.event==='workflow_dispatch'&&Date.parse(r.created_at)>=Date.parse(start.startedAt)-2000);assert.ok(fresh.length<=1,'Ambiguous workflow runs');
  if(fresh.length){const r=fresh[0],safe={id:r.id,workflow_id:r.workflow_id,head_sha:r.head_sha,head_branch:r.head_branch,status:r.status,conclusion:r.conclusion,html_url:r.html_url,created_at:r.created_at,updated_at:r.updated_at};if(r.status!==last){console.log(JSON.stringify({id:r.id,status:r.status,conclusion:r.conclusion}));last=r.status;}if(r.status==='completed'){await fs.writeFile(path.join(out,'ci-result.json'),JSON.stringify(safe,null,2),{mode:0o600,flag:'wx'});assert.equal(r.conclusion,'success','CI_FAILED');process.exit(0);}}
  await new Promise(resolve=>setTimeout(resolve,15000));
 }throw Error('CI_OUTCOME_UNKNOWN');
}
