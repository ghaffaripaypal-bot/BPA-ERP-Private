// Administrative migration checks on the production host, via the official exec protocol.
// The API key is read privately and is never placed in process arguments or output.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {liaraMaintenanceCommand} from './lib/liara-maintenance-command.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const output=path.join(root,'output/liara-migration');
if(process.argv.length!==3)throw Error('One private production migration script required');
const file=path.resolve(process.argv[2]);
if(path.dirname(file)!==output||!/^remote-production-[a-z0-9-]+\.private\.cjs$/.test(path.basename(file)))throw Error('Private acceptance script path required');
const receipt=JSON.parse(await fs.readFile(path.join(output,'production-maintenance-deployed.json'),'utf8'));
if(receipt.productionEnabled!==false)throw Error('Initial maintenance deployment receipt required');
const script=Buffer.concat([Buffer.from("if(process.env.BPA_ENVIRONMENT!=='liara-production')throw Error('Production environment required');\n"),await fs.readFile(file)]),auth=JSON.parse(await fs.readFile(path.join(os.homedir(),'.liara-auth.json'),'utf8'));
const key=auth.accounts?.['bpa-erp-migration']?.api_token;
if(!key)throw Error('Named local Liara account required');
const require=createRequire(new URL('../deployment/liara-tools/package.json',import.meta.url)),WebSocket=require('ws');
const command=liaraMaintenanceCommand(script.toString());
const url=new URL('wss://api.iran.liara.ir/v1/exec');
url.search=new URLSearchParams({token:key,cmd:command,project_id:'bpa-erp-copy-20261015',teamID:''}).toString();
const download=path.basename(file)==='remote-production-backup-download.private.cjs';
const limit=(download?80:2)*1024*1024;
const chunks=[];let length=0;
await new Promise((resolve,reject)=>{
 const ws=new WebSocket(url,{handshakeTimeout:15000,family:4}),timer=setTimeout(()=>{ws.terminate();reject(Error('Production exec timed out'));},120000);
 // Match the official CLI: the exec bridge needs one second before start.
 ws.on('open',async()=>{await new Promise(r=>setTimeout(r,1000));if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({action:'start',cols:120,rows:30}));});
 ws.on('message',data=>{
  length+=data.length;if(length>limit){ws.terminate();reject(Error('Production exec output exceeded private limit'));return;}
  chunks.push(Buffer.from(data));const captured=Buffer.concat(chunks).toString();const match=captured.match(/BPA_PRODUCTION_RESULT (\{[^\r\n]+\})[\r\n]/);
  if(match){try{JSON.parse(match[1]);ws.close();}catch{ /* best-effort: failure is intentionally ignored */ }}else if(/BPA_FAILURE [^\r\n]+[\r\n]/.test(captured))ws.close();
 });
 ws.on('error',()=>{clearTimeout(timer);reject(Error('Liara production exec transport failed'));});
 ws.on('close',()=>{clearTimeout(timer);resolve();});
});

const result=Buffer.concat(chunks);
await fs.writeFile(path.join(output,path.basename(file,'.cjs')+'.result.txt'),result,{mode:0o600});
console.log(JSON.stringify({production:true,outputSavedPrivately:true,bytes:result.length}));
if(!result.includes('BPA_PRODUCTION_RESULT'))throw Error('Remote acceptance did not return its result marker');
