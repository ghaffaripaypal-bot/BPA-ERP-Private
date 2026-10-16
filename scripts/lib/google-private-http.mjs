// Local setup helper only. Credentials travel over stdin and verified HTTPS.
import {spawn} from 'node:child_process';
export const googlePrivateRequest=(url,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{
 const target=new URL(url);if(target.protocol!=='https:'||!['oauth2.googleapis.com','www.googleapis.com'].includes(target.hostname))return reject(Error('Google setup endpoint invalid'));
 const source="import sys,json,urllib.request,urllib.error\np=json.load(sys.stdin)\nr=urllib.request.Request(p['url'],method=p['method'],headers=p['headers'],data=None if p.get('body') is None else p['body'].encode())\ntry:\n with urllib.request.urlopen(r,timeout=40) as f: print(json.dumps({'status':f.status,'data':json.load(f)}))\nexcept urllib.error.HTTPError as e: print(json.dumps({'status':e.code}))\nexcept Exception: print(json.dumps({'status':0}))";
 const child=spawn('python',['-c',source],{stdio:['pipe','pipe','pipe'],windowsHide:true,timeout:50000});let result='';
 child.stdout.on('data',chunk=>result+=chunk);child.stderr.resume();child.on('error',()=>reject(Error('Google connection helper unavailable')));
 child.on('close',code=>{try{if(code!==0)throw Error();const data=JSON.parse(result);resolve({ok:data.status>=200&&data.status<300,status:data.status,json:async()=>data.data});}catch{reject(Error('Google connection helper failed'));}});
 child.stdin.end(JSON.stringify({url,method,headers,body:body?.toString()}));
});
