// One-time owner consent, loopback callback and PKCE. No credentials in terminal output.
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
// The Windows network can reset the Node TLS client while its native Python client works.
// Keep request secrets on stdin, responses private, and certificate validation enabled.
const googleRequest=(url,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{
 const source="import sys,json,urllib.request,urllib.error\np=json.load(sys.stdin)\nr=urllib.request.Request(p['url'],method=p['method'],headers=p['headers'],data=None if p.get('body') is None else p['body'].encode())\ntry:\n with urllib.request.urlopen(r,timeout=40) as f: print(json.dumps({'status':f.status,'data':json.load(f)}))\nexcept urllib.error.HTTPError as e: print(json.dumps({'status':e.code}))\nexcept Exception: print(json.dumps({'status':0}))";
 const child=spawn('python',['-c',source],{stdio:['pipe','pipe','pipe'],windowsHide:true});let result='';
 child.stdout.on('data',chunk=>result+=chunk);child.stderr.resume();child.on('error',()=>reject(Error('Google connection helper unavailable')));
 child.on('close',code=>{try{if(code!==0)throw Error();const data=JSON.parse(result);resolve({ok:data.status>=200&&data.status<300,status:data.status,json:async()=>data.data});}catch{reject(Error('Google connection helper failed'));}});
 child.stdin.end(JSON.stringify({url,method,headers,body:body?.toString()}));
});
const raw=JSON.parse(await fs.readFile(path.join(output,'google-client.private.json'),'utf8')),client=raw.installed||raw.web;
if(!client?.client_id||!client.client_secret)throw Error('Downloaded owner-approved Google OAuth client required');
const state=randomBytes(32).toString('hex'),verifier=randomBytes(48).toString('base64url'),redirect='http://127.0.0.1:8765/';
const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.search=new URLSearchParams({client_id:client.client_id,redirect_uri:redirect,response_type:'code',scope:'https://www.googleapis.com/auth/drive.file',access_type:'offline',prompt:'consent',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();
await fs.writeFile(path.join(output,'google-consent-url.private.json'),JSON.stringify({url:url.href}),{mode:0o600});
let used=false;
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Referrer-Policy','no-referrer');
 if(req.headers.host!=='127.0.0.1:8765'||req.method!=='GET'){res.writeHead(403);res.end();return;}
 const callback=new URL(req.url,redirect);
 if(callback.pathname==='/done'){res.end('<html lang="fa" dir="rtl"><body><h2>مجوز گوگل دریافت شد.</h2><p>در حال تکمیل پوشهٔ بکاپ هستیم؛ این صفحه را می‌توانید ببندید.</p></body></html>');return;}
 const received=Buffer.from(callback.searchParams.get('state')||'');
 if(used||received.length!==64||!timingSafeEqual(received,Buffer.from(state))||!callback.searchParams.get('code')){res.writeHead(400);res.end('درخواست مجوز معتبر نیست.');return;}
 used=true;
 try{
  const response=await googleRequest('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:client.client_id,client_secret:client.client_secret,code:callback.searchParams.get('code'),redirect_uri:redirect,grant_type:'authorization_code',code_verifier:verifier})});
  if(!response.ok)throw Error('Google token exchange failed');const token=await response.json();if(!token.refresh_token)throw Error('Offline backup permission not granted');
  await fs.writeFile(path.join(output,'google-drive-settings.private.json'),JSON.stringify({clientId:client.client_id,clientSecret:client.client_secret,refreshToken:token.refresh_token,scope:token.scope},null,2),{mode:0o600});
  res.writeHead(303,{Location:'/done'});res.end();
  const folder=await googleRequest('https://www.googleapis.com/drive/v3/files?fields=id,webViewLink',{method:'POST',headers:{Authorization:'Bearer '+token.access_token,'Content-Type':'application/json'},body:JSON.stringify({name:'BPA ERP Automatic Backups',mimeType:'application/vnd.google-apps.folder'})});
  if(!folder.ok)throw Error('Google Drive API must be enabled for this client project');const data=await folder.json();
  await fs.writeFile(path.join(output,'google-drive-settings.private.json'),JSON.stringify({clientId:client.client_id,clientSecret:client.client_secret,refreshToken:token.refresh_token,folderId:data.id,scope:token.scope},null,2),{mode:0o600});
  await fs.writeFile(path.join(output,'google-drive-owner-authorization.json'),JSON.stringify({ownerAuthorized:true,scope:'drive.file',folderId:data.id,folderUrl:data.webViewLink,automaticServerConfigured:false,at:new Date().toISOString()},null,2));
  console.log('Google backup permission and private folder are ready. Server configuration still required.');
 }catch(e){if(!res.headersSent){res.writeHead(500);res.end('اتصال گوگل کامل نشد؛ جزئیات خصوصی ثبت شد.');}console.error(e.message);process.exitCode=1;}
 finally{setTimeout(()=>server.close(),10000).unref();}
});
server.listen(8765,'127.0.0.1',()=>console.log('Owner consent callback ready; consent address saved privately.'));
setTimeout(()=>{server.close();process.exitCode=1;},15*60*1000).unref();
