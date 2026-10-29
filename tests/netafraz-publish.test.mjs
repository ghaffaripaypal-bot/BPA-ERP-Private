import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {publishInOrder,PANEL,REMOTE_ROOT} from '../scripts/lib/netafraz-publish.mjs';
function fixture(t){
 const out=fs.mkdtempSync(path.join(os.tmpdir(),'bpa-publish-'));
 t.after(()=>fs.rmSync(out,{recursive:true,force:true}));
 const release='0.22.13-0123456789ab',mirror=path.join(out,'bpa-erp-assets',release);
 const files=['_next/static/main.js','fonts/Vazir.ttf'].map((name,i)=>{
  const body=Buffer.from(i?'font fixture':'export const ok = true;');
  fs.mkdirSync(path.dirname(path.join(mirror,name)),{recursive:true});fs.writeFileSync(path.join(mirror,name),body);
  return {path:name,sha256:createHash('sha256').update(body).digest('hex'),bytes:body.length};
 });
 fs.writeFileSync(path.join(mirror,'.htaccess'),'Header set Access-Control-Allow-Origin "*"');
 const manifest={release,prefix:'https://avancosmetics.com/bpa-erp-assets/'+release,files};
 fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest));
 const remote=new Map(files.map(f=>[manifest.prefix+'/'+f.path,fs.readFileSync(path.join(mirror,f.path))]));
 const read=async url=>({status:remote.has(url)?200:404,body:remote.get(url)||Buffer.alloc(0),headers:new Headers({'access-control-allow-origin':'*','cache-control':'public, immutable','content-type':url.endsWith('.js')?'application/javascript':'font/ttf'})});
 let deployed=0,verified=0;
 const options={read,deployCloudflare:async()=>{assert.equal(remote.size,files.length);deployed++;},verifyLive:async()=>{assert.equal(deployed,1);verified++;}};
 return {info:{out,mirror},manifest,remote,options,counts:()=>({deployed,verified})};
}
test('complete public mirror needs no password and verifies live only after deployment',async t=>{
 const f=fixture(t);f.options.apiFetch=()=>assert.fail('No authenticated call should be needed');
 assert.equal((await publishInOrder(f.info,f.options)).uploaded,0);assert.deepEqual(f.counts(),{deployed:1,verified:1});
});
test('missing mirror without credential prevents Cloudflare publication',async t=>{
 const f=fixture(t);f.remote.clear();
 await assert.rejects(publishInOrder(f.info,f.options),{code:'NETAFRAZ_AUTH_REQUIRED'});assert.equal(f.counts().deployed,0);
});
test('upload is confined to versioned public paths and verified before publication',async t=>{
 const f=fixture(t);f.remote.clear();const uploads=[];
 f.options.credentials={username:'avancosm',password:'test-only'};
 f.options.apiFetch=async(url,init)=>{
  assert.equal(new URL(url).origin,PANEL);assert.equal(init.redirect,'error');assert.match(init.headers.Authorization,/^Basic /);
  if(url.includes('/mkdir')){assert.ok(JSON.parse(init.body).path.startsWith(REMOTE_ROOT+'/'+f.manifest.release));return new Response(null,{status:204});}
  const u=new URL(url);assert.equal(u.searchParams.get('overwrite'),'false');
  const name=u.searchParams.get('dir')+'/'+u.searchParams.get('name');assert.ok(name.startsWith(REMOTE_ROOT+'/'+f.manifest.release+'/'));
  const relative=name.slice((REMOTE_ROOT+'/'+f.manifest.release+'/').length);uploads.push(relative);
  if(relative!=='.htaccess')f.remote.set(f.manifest.prefix+'/'+relative,Buffer.from(await init.body.get('file').arrayBuffer()));
  return new Response(null,{status:204});
 };
 assert.equal((await publishInOrder(f.info,f.options)).uploaded,2);assert.equal(uploads[0],'.htaccess');assert.equal(f.counts().verified,1);
});
test('existing mismatched immutable content is never overwritten',async t=>{
 const f=fixture(t);f.remote.set([...f.remote.keys()][0],Buffer.from('wrong'));
 f.options.apiFetch=()=>assert.fail('No upload allowed');
 await assert.rejects(publishInOrder(f.info,f.options),/immutable/);assert.equal(f.counts().deployed,0);
});
test('failed panel authentication never publishes Cloudflare or exposes credential',async t=>{
 const f=fixture(t);f.remote.clear();f.options.credentials={username:'avancosm',password:'never-in-error'};
 f.options.apiFetch=async()=>new Response('sensitive panel body',{status:403});
 await assert.rejects(publishInOrder(f.info,f.options),e=>e.message.includes('403')&&!/never-in-error|sensitive/.test(e.message));assert.equal(f.counts().deployed,0);
});
test('missing file after successful upload response prevents Cloudflare publication',async t=>{
 const f=fixture(t);f.remote.clear();f.options.credentials={username:'avancosm',password:'test-only'};f.options.apiFetch=async()=>new Response(null,{status:204});
 await assert.rejects(publishInOrder(f.info,f.options),/متوقف/);assert.equal(f.counts().deployed,0);
});
test('wrong JavaScript MIME and missing CORS block a complete but unusable mirror',async t=>{
 const f=fixture(t),read=f.options.read;
 f.options.read=async url=>{const r=await read(url);r.headers.set('content-type','text/html');return r;};
 await assert.rejects(publishInOrder(f.info,f.options),/محتوا/);assert.equal(f.counts().deployed,0);
 f.options.read=async url=>{const r=await read(url);r.headers.delete('access-control-allow-origin');return r;};
 await assert.rejects(publishInOrder(f.info,f.options),/CORS/);assert.equal(f.counts().deployed,0);
});
