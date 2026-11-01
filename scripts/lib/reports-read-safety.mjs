import {createHash} from 'node:crypto';
export const digest=v=>createHash('sha256').update(typeof v==='string'||Buffer.isBuffer(v)?v:JSON.stringify(v)).digest('hex');
export const API_RULES={
 '/api/appearance':[], '/api/push':[], '/api/material-needs':[], '/api/files':['key','size'],
 '/api/auth/me':[], '/api/production-plans':['report'], '/api/production-orders':['focus','alerts'], '/api/catalog':['alerts'],
 '/api/warehouses':['alerts','report','action','page','pageSize','sort','direction','warehouseId','catalogItemId','q','from','to','type','itemId'],
 '/api/production-kpis':['period','include_overdue','product_id'], '/api/flow-report':['from','to','product'],
 '/api/consumption-variance':['ordersOnly','outputOnly','q','cursor','orderId'],
 '/api/workflow-records':['report','pageSize','cursor'], '/api/module-records':['report','pageSize','cursor','optionsFor'],
 '/api/injection-material-requests':['report','pageSize','cursor'], '/api/quality-releases':['alerts','pageSize','cursor'],
 '/api/qc-inspections':['report','pageSize','cursor'], '/api/nonconformities':['report','pageSize','cursor'],
 '/api/purchase-requests':['alerts','report','pageSize','cursor'], '/api/audit-log':['report','pageSize','cursor','from','to','area','user','q'],
 '/api/daily-reports':['unread','performance','date','mode','offset','reportId','period','authorId','from','to','search'],
 '/api/lot-traceability':['lot'], '/api/sterile-dispatches':['dispatchId'], '/api/component-processing':['id'],
 '/api/cleanroom-material-requests':['pageType','pageSize','cursor'], '/api/notifications':[], '/api/injection-weekly-plans':['pageSize','cursor']
};
const block=reason=>({forward:false,classification:'EXPECTED_READONLY_SAFETY_BLOCK',reason});
export function readDecision(method,u,proof,now=Date.now()){
 if(u.origin!=='https://erp.evotecmed.com')return block('external-origin');
 if(!['GET','HEAD'].includes(method))return block('method-not-read');
 if(!u.pathname.startsWith('/api/'))return {forward:u.pathname==='/'||/^\/(?:assets|_next|fonts)\//.test(u.pathname)||/^\/(?:favicon\.ico|manifest\.json|[^/]+\.(?:js|css|woff2?|png|svg|ico))$/.test(u.pathname),classification:'STATIC_OR_DOCUMENT'};
 const keys=API_RULES[u.pathname];if(!keys)return block('API-path-not-audited');
 const seen=new Set();for(const[k,v]of u.searchParams){if(seen.has(k)||!keys.includes(k)||v.length>4096)return block('API-query-not-audited');seen.add(k);}
 const q=u.searchParams;
 if(q.has('alerts')){
  const shapes={'/api/warehouses':['alerts'],'/api/catalog':['alerts'],'/api/production-orders':['alerts','focus'],'/api/purchase-requests':['alerts'],'/api/quality-releases':['alerts','pageSize','cursor']};
  if(q.get('alerts')!=='1'||!shapes[u.pathname]||[...q.keys()].some(k=>!shapes[u.pathname].includes(k)))return block('alerts-branch-not-audited');
 }

 if(u.pathname==='/api/files'){const key=q.get('key')||'',profile=key.startsWith('profiles/')&&key.length>9,background=key.startsWith('backgrounds/')&&key.length>12;if(!key||Buffer.byteLength(key)>1024||key.includes('\0')||(!profile&&!background)||q.has('size')&&(!profile||q.get('size')!=='avatar'))return block('file-branch-not-audited');}
 if(q.has('report')&&q.get('report')!=='1')return block('report-value-not-audited');
 if(u.pathname==='/api/daily-reports'&&(q.get('reportId')||q.has('discussion')||!((q.get('unread')==='1'&&!q.has('performance'))||(q.get('performance')==='1'&&!q.has('unread')))))return block('daily-read-branch-not-audited');
 if(u.pathname==='/api/cleanroom-material-requests'&&q.has('pageType')&&!['requests','history'].includes(q.get('pageType')))return block('cleanroom-page-not-audited');
 if(u.pathname==='/api/warehouses'&&q.has('action')&&q.get('action')!=='movement-history')return block('warehouse-action-not-audited');
 if(!proof?.validated||proof.paths?.[u.pathname]?.allowed!==true||proof.expiresAt&&now>Date.parse(proof.expiresAt))return block('current-run-schema-proof-unavailable');
 return {forward:true,classification:'AUDITED_READ'};
}
// GET idempotence is controlled by sqlite object name/type and conditional ALTER column names.
// Historical definitions remain bound by the independent full schema SHA, not by initializer SQL text.
export function schemaReady(contract,evidence){const missing=[];for(const o of contract.objects||[])if(!evidence?.objects?.some(x=>x.name===o.name&&x.type===o.type))missing.push('object:'+o.name);for(const[table,columns]of Object.entries(contract.columns||{}))for(const expected of columns){const name=typeof expected==='string'?expected:expected.name;if(!evidence?.columns?.[table]?.some(c=>(typeof c==='string'?c:c.name)===name))missing.push('column:'+table+'.'+name);}return{ready:missing.length===0,missing};}
export function validatePreflightContents(proof,{runId,candidateIntent,runtimeSha256,contract,contractSha256,candidatePinnedSha256,candidatePreservationSha256,now=Date.now()}){
 const problems=[];if(!/^[a-f0-9]{64}$/.test(candidatePinnedSha256||'')||!/^[a-f0-9]{64}$/.test(candidatePreservationSha256||'')||proof?.candidatePinnedSha256!==candidatePinnedSha256||proof?.candidatePreservationSha256!==candidatePreservationSha256)problems.push('candidate-files-binding');if(!runId||!candidateIntent||!/^[a-f0-9]{64}$/.test(runtimeSha256||''))problems.push('required-run-identity');
 if(proof?.runId!==runId||proof?.candidateIntent!==candidateIntent||proof?.runtimeSha256!==runtimeSha256||proof?.version!=='0.24.0'||proof?.contractSha256!==contractSha256)problems.push('identity-mismatch');
 if(proof?.actualHost!==true||proof?.enabled!==1||proof?.observedVersion!=='0.24.0'||proof?.observedRuntimeSha256!==runtimeSha256||!Number.isFinite(Date.parse(proof?.observedAt))||Math.abs(now-Date.parse(proof?.observedAt))>600000)problems.push('actual-enabled-host-not-verified');
 const checked=Date.parse(proof?.checkedAt),finalized=Date.parse(proof?.finalizedAt),expires=Date.parse(proof?.expiresAt);
 if(!Number.isFinite(checked)||!Number.isFinite(finalized)||!Number.isFinite(expires)||finalized>checked||checked>now||now-checked>600000||expires<=now||expires>checked+600000)problems.push('proof-not-current-after-finalize');
 if(proof?.readonly!==true||proof?.queryOnly!==true||proof?.finalized!==true||!/^[a-f0-9]{64}$/.test(proof?.schemaSha256||'')||proof?.schemaSha256!==proof?.preservedBaselineSchemaSha256)problems.push('readonly-schema-identity-unproven');
 for(const path of Object.keys(API_RULES)){if(proof?.paths?.[path]?.allowed!==true)problems.push('path-not-proven:'+path);const ddl=contract.paths[path];if(ddl){const result=schemaReady(ddl,proof?.paths?.[path]?.evidence);if(!result.ready)problems.push(...result.missing.map(x=>path+':'+x));}}
 return {valid:problems.length===0,problems,proof:problems.length?null:{...proof,validated:true}};
}

// Raw JSON is diagnostic evidence only; it cannot authorize authenticated host observation.
export const validatePreflight=()=>({valid:false,problems:['AUTHENTICATED_REMOTE_EXEC_REQUIRED'],proof:null});
