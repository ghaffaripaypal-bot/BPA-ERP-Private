import fs from 'node:fs/promises';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url)),file=new URL('../.env.local',import.meta.url);
execFileSync('git',['check-ignore','--quiet','.env.local'],{cwd:root,stdio:'ignore'});
let existing='';try{existing=await fs.readFile(file,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
if(/BPA_VAPID_(?:PUBLIC|PRIVATE)_KEY\s*=/.test(existing))throw Error('PUSH_KEYS_ALREADY_EXIST_PRESERVE');
const require=createRequire(new URL('../deployment/node-host/package.json',import.meta.url)),webpush=require('web-push'),keys=webpush.generateVAPIDKeys();
await fs.appendFile(file,`\n# Private Web Push keys. Disabled until an authorized deployment enables delivery.\nBPA_PUSH_ENABLED=0\nBPA_VAPID_SUBJECT=https://erp.evotecmed.com\nBPA_VAPID_PUBLIC_KEY=${keys.publicKey}\nBPA_VAPID_PRIVATE_KEY=${keys.privateKey}\n`,{mode:0o600});
console.log(JSON.stringify({keysCreated:true,ignored:true,deliveryEnabled:false}));
