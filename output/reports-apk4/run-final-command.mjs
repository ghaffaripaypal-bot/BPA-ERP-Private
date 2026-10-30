import fs from 'node:fs';
import path from 'node:path';
import {spawnSync,execFileSync} from 'node:child_process';
const root=process.cwd(),out=path.join(root,'output/reports-apk4'),kind=process.argv[2];
if(!['typecheck','build','browser','build-artifacts'].includes(kind))throw Error('Use typecheck, build, or browser');
const command=kind==='build-artifacts'?[process.execPath,['--test','--test-concurrency=2','--test-reporter=tap','tests/rendered-html.test.mjs','tests/mobile-install.test.mjs','tests/netafraz-delivery.test.mjs']]:kind==='browser'?[process.execPath,['scripts/test-browser.mjs','--output','output/reports-apk4/browser-final']]:process.platform==='win32'?[process.env.ComSpec||'cmd.exe',['/d','/s','/c',`pnpm run ${kind}`]]:['pnpm',['run',kind]];
const env={...process.env};
if(kind==='browser'){delete env.BPA_BOM_STAGE_SOURCE;delete env.BPA_READY_COPY_SOURCE;env.BPA_RPT07_OUTPUT='output/reports-apk4/browser-final/rpt07-artifacts';}
const started=new Date().toISOString(),sourceCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const log=fs.openSync(path.join(out,`final-${kind}.log`),'w');
const result=spawnSync(command[0],command[1],{cwd:root,env,stdio:['ignore',log,log],windowsHide:true});fs.closeSync(log);
const proof={sourceCommit,started,finished:new Date().toISOString(),command:kind==='build-artifacts'?'node --test --test-concurrency=2 --test-reporter=tap tests/rendered-html.test.mjs tests/mobile-install.test.mjs tests/netafraz-delivery.test.mjs':kind==='browser'?'node scripts/test-browser.mjs --output output/reports-apk4/browser-final':`pnpm run ${kind}`,exit:result.status,signal:result.signal,error:result.error?.message||null,log:`final-${kind}.log`,privateBrowserInputsSupplied:kind==='browser'?false:undefined};
fs.writeFileSync(path.join(out,`final-${kind}-result.json`),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof,null,2));process.exit(result.status??1);
