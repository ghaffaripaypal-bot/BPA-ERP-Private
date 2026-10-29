// Invoked after the existing PowerShell release verification/schema gates.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {publishInOrder,publicRead} from './lib/netafraz-publish.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
if(!process.argv.includes('--prepared'))throw Error('Use pnpm run deploy:production to run the complete release gates.');
let credentials;
if(process.argv.includes('--credentials-stdin')){
 let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>12000)throw Error('Credential input too large');}
 credentials=JSON.parse(input);input='';
}
const run=args=>new Promise((resolve,reject)=>{
 const child=spawn(process.execPath,[path.join(root,'node_modules/wrangler/bin/wrangler.js'),...args],{cwd:root,stdio:'inherit',windowsHide:true});
 child.on('error',()=>reject(Error('Wrangler could not start')));child.on('exit',code=>code===0?resolve():reject(Error('Wrangler failed; check its output.')));
});
try{
 const info=JSON.parse(execFileSync(process.execPath,[path.join(root,'scripts/prepare-netafraz-delivery.mjs')],{cwd:root,encoding:'utf8'}));
 const args=['--config','wrangler.production.jsonc','--assets',info.cloudflare];
 await run(['deploy','--dry-run',...args]);
 const result=await publishInOrder(info,{credentials,log:console.log,
  deployCloudflare:()=>run(['deploy',...args]),
  verifyLive:async manifest=>{
   for(const origin of ['https://erp.evotecmed.com','https://kavkanabadi.site']){
    let matched=false;
    for(let attempt=0;attempt<3;attempt++){
     const r=await publicRead(origin+'/');matched=r.status===200&&createHash('sha256').update(r.body).digest('hex')===manifest.htmlSha256;
     if(matched)break;await new Promise(r=>setTimeout(r,1500));
    }
    if(!matched)throw Error('انتشار انجام شد ولی تطبیق زنده تأیید نشد؛ نسخه را موفق اعلام نکنید: '+origin);
   }
  },
 });
 fs.writeFileSync(path.join(info.out,'unified-publication.json'),JSON.stringify({release:result.manifest.release,uploaded:result.uploaded,verifiedAt:new Date().toISOString()},null,2));
 console.log('انتشار یکپارچهٔ نت‌افراز و Cloudflare و تطبیق زنده موفق بود.');
}catch(e){
 if(e.code==='NETAFRAZ_AUTH_REQUIRED'){console.error('NETAFRAZ_AUTH_REQUIRED: رمز فقط در ورودی مخفی PowerShell وارد شود.');process.exitCode=78;}
 else{console.error(e.message);process.exitCode=1;}
}finally{if(credentials)credentials.password='';credentials=undefined;}
