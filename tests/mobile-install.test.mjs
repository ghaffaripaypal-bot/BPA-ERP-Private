import {createHash} from 'node:crypto';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {fileURLToPath}from'node:url';import{createHost}from'../deployment/node-host/http.mjs';
test('installed app exposes a manifest, real square PNGs and Apple touch icon without authentication',async t=>{
 const folder=fileURLToPath(new URL('../public',import.meta.url)),manifest=JSON.parse(await fs.readFile(new URL('../public/site.webmanifest',import.meta.url),'utf8'));assert.equal(manifest.scope,'/');assert.equal(manifest.display,'standalone');assert.equal(manifest.id,'/');assert.ok(manifest.icons.some(x=>x.purpose.includes('maskable')));
 const server=createHost({routes:{},publicDirectory:folder,origin:'http://localhost',environment:'liara-production'});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));const base='http://127.0.0.1:'+server.address().port;
 const response=await fetch(base+'/site.webmanifest');assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/application\/manifest\+json/);
 for(const[file,size]of[['app-icon-192.png',192],['app-icon-512.png',512],['apple-touch-icon.png',180]]){const r=await fetch(base+'/'+file),bytes=Buffer.from(await r.arrayBuffer());assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/image\/png/);assert.equal(bytes.subarray(1,4).toString(),'PNG');assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);assert.ok(bytes.length>1000);}
 const html=await fs.readFile(new URL('../dist/client/index.html',import.meta.url),'utf8');assert.match(html,/rel="manifest"[^>]*site\.webmanifest|href="\/site\.webmanifest"[^>]*rel="manifest"/);assert.match(html,/apple-touch-icon\.png/);

 const favicon='/favicon-evotec-76fca67a.png';
 const prerender=await fs.readFile(new URL('../dist/server/prerendered-routes/index.html',import.meta.url),'utf8');
 for(const page of [html,prerender]){
  const links=page.match(/<link\b[^>]*>/g) || [];
  for(const rel of ['icon','shortcut icon']){
   const hrefs=links.filter(tag=>tag.includes('rel="'+rel+'"')).map(tag=>/\bhref="([^"]+)"/.exec(tag)?.[1]);
   assert.deepEqual([...new Set(hrefs)],[favicon],'browser icon in the prerendered shell');
  }
 }
 assert.deepEqual(manifest.icons.map(icon=>icon.src),['/app-icon-192.png','/app-icon-512.png']);
 const browserIcon=await fetch(base+favicon);
 assert.equal(browserIcon.status,200);
 assert.match(browserIcon.headers.get('content-type'),/image\/png/);
 const bytes=Buffer.from(await browserIcon.arrayBuffer());
 assert.equal(createHash('sha256').update(bytes).digest('hex'),'76fca67ae50338b1d8ac2a570948ebdadc42089b0fdd21dc4791cd8273a5be62');
 assert.deepEqual(await fs.readFile(new URL('../dist/client'+favicon,import.meta.url)),bytes);
});
