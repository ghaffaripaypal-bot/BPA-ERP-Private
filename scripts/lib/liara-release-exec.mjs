import {liaraMaintenanceCommand} from './liara-maintenance-command.mjs';
import {releasePaths} from './liara-release-intent.mjs';

const reasons=new Set(['matched','maintenance-environment','hash-mismatch','missing-file','invalid-file','file-read','version-mismatch','intent-or-operation-failed','transport','timeout','output-limit','missing-result','invalid-result']);
export function safeAttempt(result){
 const safe={matched:result?.matched===true&&result?.reason==='matched',reason:reasons.has(result?.reason)?result.reason:'invalid-result'};
 if(releasePaths.includes(result?.file)){safe.file=result.file;for(const k of ['expected','actual'])if(/^[a-f0-9]{64}$/.test(result[k]||''))safe[k]=result[k];}
 return safe;
}
export function createReleaseRemote({WebSocket,token,log=()=>{},startDelay=1000,timeoutMs=120000}){
 return async function remote(script){
  const url=new URL('wss://api.iran.liara.ir/v1/exec');url.search=new URLSearchParams({token,cmd:liaraMaintenanceCommand(script),project_id:'bpa-erp-copy-20261015',teamID:''}).toString();
  let bytes=0,closeCode=null,settled=false;const chunks=[],started=Date.now();
  return await new Promise((resolve,reject)=>{
   const ws=new WebSocket(url,{handshakeTimeout:15000,family:4});let timer;
   const finish=(reason,result)=>{
    if(settled)return;settled=true;clearTimeout(timer);
    log({exec:true,durationMs:Date.now()-started,bytes,closeCode,reason:reason||'result'});
    if(reason){const error=Error('Private release exec '+reason);error.reason=reason;reject(error);}else resolve(result);
    if(ws.readyState===WebSocket.OPEN)ws.close();
   };
   const parse=(closed=false)=>{
    const text=chunks.join(''),match=text.match(closed?/BPA_RELEASE_RESULT (\{[^\r\n]+\})(?:[\r\n]|$)/:/BPA_RELEASE_RESULT (\{[^\r\n]+\})[\r\n]/);
    if(!match)return false;
    try{finish(null,JSON.parse(match[1]));}catch{finish('invalid-result');}return true;
   };
   timer=setTimeout(()=>{finish('timeout');ws.terminate();},timeoutMs);
   ws.on('open',async()=>{await new Promise(r=>setTimeout(r,startDelay));if(!settled&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({action:'start',cols:120,rows:30}));});
   ws.on('message',data=>{if(settled)return;bytes+=data.length;if(bytes>1024*1024){finish('output-limit');ws.terminate();return;}chunks.push(data.toString());parse();});
   ws.on('error',()=>finish('transport'));
   ws.on('close',code=>{closeCode=Number.isInteger(code)?code:null;if(!settled&&!parse(true))finish('missing-result');});
  });
 };
}
export async function verifyWithRetries({remote,script,log=()=>{},pause=()=>new Promise(r=>setTimeout(r,2000))}){
 for(let n=0;n<30;n++){
  let result;try{result=safeAttempt(await remote(script));}catch(error){result=safeAttempt({reason:error.reason});}
  log({artifactVerification:true,attempt:n+1,...result});if(result.matched)return result;
  await pause();
 }
 throw Error('Actual running container verification failed; maintenance retained');
}
