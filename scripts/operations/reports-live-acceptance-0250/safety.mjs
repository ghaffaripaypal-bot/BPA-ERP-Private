// Local acceptance-only boundaries. Never imported by the ERP application.
const ORIGIN='https://erp.evotecmed.com';
const rules={
 '/api/auth/me':[], '/api/appearance':[], '/api/push':[], '/api/notifications':[],
 '/api/production-kpis':['period','include_overdue','product_id'],
 '/api/production-plans':['report'], '/api/production-orders':['focus','alerts'],
 '/api/production-progress':['from','to','product'], '/api/flow-report':['from','to','product'],
 '/api/consumption-variance':['ordersOnly','outputOnly','q','cursor','orderId'],
 '/api/workflow-records':['report','pageSize','cursor'], '/api/module-records':['report','pageSize','cursor','optionsFor'],
 '/api/injection-material-requests':['report','pageSize','cursor'], '/api/injection-weekly-plans':['pageSize','cursor'],
 '/api/catalog':['alerts'], '/api/warehouses':['alerts','report','action','page','pageSize','sort','direction','warehouseId','catalogItemId','q','from','to','type','itemId'],
 '/api/purchase-requests':['alerts','report','pageSize','cursor'], '/api/quality-releases':['alerts','pageSize','cursor'],
 '/api/qc-inspections':['report','pageSize','cursor'], '/api/nonconformities':['report','pageSize','cursor'],
 '/api/daily-reports':['unread','performance','date','mode','offset','period','authorId','from','to','search'],
 '/api/audit-log':['report','pageSize','cursor','from','to','area','user','q'],
 '/api/lot-traceability':['lot'], '/api/sterile-dispatches':['dispatchId'], '/api/component-processing':['id'],
 '/api/cleanroom-material-requests':['pageType','pageSize','cursor'], '/api/material-needs':[]
};
const safeAreas=new Set(['production','production-plans','production-orders','workflow','workflow-records','module','module-records','injection','warehouse','purchase','qc','qc-inspections','nonconformities','bom','daily-reports']);
const safeViews=new Set(['reports','performance','system-alerts','consumption-variance','progress','plan','work-orders','production-dossier','lot-traceability']);
export function getDecision(method,u){
 const deny=reason=>({allow:false,reason});if(u.origin!==ORIGIN)return deny('external-origin');if(method!=='GET')return deny('non-GET');
 if(!u.pathname.startsWith('/api/')){
  if(u.pathname==='/'){if(u.searchParams.has('view')&&!safeViews.has(u.searchParams.get('view')))return deny('private-view');return {allow:true};}
  return {allow:/^\/(?:assets|_next|fonts)\//.test(u.pathname)||/^\/(?:favicon\.ico|manifest\.json|[^/]+\.(?:js|css|woff2?|png|svg|ico))$/.test(u.pathname)};
 }
 const keys=rules[u.pathname];if(!keys)return deny('unaudited-api');const seen=new Set();for(const[k,v]of u.searchParams){if(seen.has(k)||!keys.includes(k)||v.length>4096)return deny('unaudited-query');seen.add(k);}
 const q=u.searchParams;if(q.has('report')&&q.get('report')!=='1')return deny('report-branch');
 if(u.pathname==='/api/daily-reports'&&!((q.get('performance')==='1'&&!q.has('unread'))||(q.get('unread')==='1'&&!q.has('performance'))))return deny('daily-branch');
 if(u.pathname==='/api/audit-log'&&!safeAreas.has(q.get('area')))return deny('private-audit-area');
 if(u.pathname==='/api/warehouses'&&q.has('action')&&q.get('action')!=='movement-history')return deny('warehouse-action');
 if(q.has('alerts')&&q.get('alerts')!=='1')return deny('alerts-branch');
 return {allow:true};
}
const netCodes=new Set(['UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','ECONNRESET','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ETIMEDOUT','ERR_CERT_AUTHORITY_INVALID','ERR_CONNECTION_CLOSED','ERR_CONNECTION_RESET','ERR_TIMED_OUT']);
export function preciseFailure(stage,{status,path,cause,code}={}){
 if(status===401||status===403)return {code:status===401?'AUTHENTICATION_REQUIRED':'ACCESS_DENIED',stage,path,status,retryable:false};
 const c=cause?.code||code;if(netCodes.has(c))return {code:'NETWORK_PATH_FAILURE',stage,causeCode:c,serverFailureProven:false,retryable:true};
 if(Number.isInteger(status))return {code:status>=500?'HTTP_SERVER_ERROR':'HTTP_UNEXPECTED_STATUS',stage,path,status,retryable:status>=500};
 return {code:'LOCAL_ACCEPTANCE_ERROR',stage,reason:['INVALID_JSON','VERSION_MISMATCH','SCHEMA_UNPROVEN','BODY_INCOMPLETE','DOM_MISMATCH'].includes(code)?code:'UNCLASSIFIED_LOCAL_ERROR',retryable:false};
}
export function maskEvidence(value,names=new Set()){
 const norm=s=>s.normalize('NFKC').replaceAll('ي','ی').replaceAll('ك','ک');const variants=[...names].filter(x=>typeof x==='string'&&x.length>1).sort((a,b)=>b.length-a.length);
 const text=s=>{let t=norm(s);for(const n of variants)t=t.split(norm(n)).join('[نام پوشانده‌شده]');return t.replace(/usr-[a-zA-Z0-9_-]+/g,'[شناسه پوشانده‌شده]');};
 const walk=(v,k='')=>{
  if(/password|pin(?:hash|salt|iterations)?$|token|cookie|authorization|session|email|mobile|phone|iban|salary|family/i.test(k))return '[حذف‌شده]';
  if(/^(?:userId|authorId|createdByUserId|recipientUserId|username)$/i.test(k))return '[شناسه پوشانده‌شده]';
  if(Array.isArray(v))return v.map(x=>walk(x));if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([key,x])=>[key,walk(x,key)]));return typeof v==='string'?text(v):v;
 };return walk(value);
}
export function stats(values){if(!Array.isArray(values)||!values.length||values.some(x=>!Number.isFinite(x)||x<0))throw Error('INVALID_TIMING_SAMPLES');const x=[...values].sort((a,b)=>a-b),n=x.length;return {n,median:n%2?x[(n-1)/2]:(x[n/2-1]+x[n/2])/2,p95:x[Math.ceil(.95*n)-1],min:x[0],max:x.at(-1),below2000:x.filter(v=>v<2000).length};}
