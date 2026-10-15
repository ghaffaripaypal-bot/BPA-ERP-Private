import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {handlePreview, PREVIEW_PATH} from './erp-preview-gateway.mjs';
import {installPreview} from './erp-preview-client.mjs';
import * as artifact from '../../output/network-20261015/erp-preview/preview.mjs';
const origin='https://erp.evotecmed.com';
const now=Date.parse('2026-10-15T09:00:00Z');
test('preview cannot send mutations, arbitrary upstream paths or follow redirects',async()=>{
 let calls=0;
 const upstream=async()=>{calls++;return new Response('{}');};
 for(const method of ['POST','PUT','PATCH','DELETE','OPTIONS']){
  for(const path of [PREVIEW_PATH,PREVIEW_PATH+'-api/purchase-requests'])
   assert.equal((await handlePreview(new Request(origin+path,{method}),artifact,upstream,now)).status,423);
 }
 for(const path of ['/auth/login','/auth/logout','/admin/backups','/admin/system-maintenance','/chat','/../../../api/purchase-requests']){
  const r=await handlePreview(new Request(origin+PREVIEW_PATH+'-api'+path),artifact,upstream,now);
  assert.ok(r===null||r.status===403);
 }
 assert.equal(calls,0);
 const redirected=await handlePreview(new Request(origin+PREVIEW_PATH+'-api/auth/me'),artifact,async()=>new Response(null,{status:302,headers:{Location:'https://other.example/'}}),now);
 assert.equal(redirected.status,502);
});
test('read relay keeps auth inside fixed Cloudflare ERP and never forwards response cookies',async()=>{
 const request=new Request(origin+PREVIEW_PATH+'-api/purchase-requests?requestId=existing',{headers:{Cookie:'unrelated=secret; bpa_session=synthetic-test-only',Authorization:'do-not-forward'}});
 let seen;
 const r=await handlePreview(request,artifact,async(url,init)=>{seen={url,init};return new Response('{"requests":[]}',{headers:{'Set-Cookie':'not-forwarded=x','Access-Control-Allow-Origin':'*'}});},now);
 assert.equal(seen.url,'https://bpa-erp.ghaffaripaypal.workers.dev/api/purchase-requests?requestId=existing');
 assert.equal(seen.init.method,'GET');assert.equal(seen.init.redirect,'manual');
 assert.equal(seen.init.headers.Cookie,'bpa_session=synthetic-test-only');assert.equal(seen.init.headers.Authorization,undefined);
 assert.equal(seen.init.body,undefined);assert.equal(r.headers.get('set-cookie'),null);assert.equal(r.headers.get('access-control-allow-origin'),null);
 assert.match(r.headers.get('cache-control'),/private, no-store/);
});
test('preview expires and returns a clear timeout without automatic retries',async()=>{
 let calls=0;const failing=async()=>{calls++;throw Error('network');};
 assert.equal((await handlePreview(new Request(origin+PREVIEW_PATH+'-api/auth/me'),artifact,failing,now)).status,504);
 assert.equal(calls,1);
 assert.equal((await handlePreview(new Request(origin+PREVIEW_PATH),artifact,failing,Date.parse('2026-10-18T00:00:00Z'))).status,410);
 assert.equal(calls,1);
});
test('bootstrap preserves all original RSC scripts with matching CSP, pinned public paths and no data',async()=>{
 const r=await handlePreview(new Request(origin+PREVIEW_PATH),artifact,()=>{throw Error('unexpected upstream');},now);
 const html=await r.text(),csp=r.headers.get('content-security-policy');
 for(const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(m[1]){
  new Function(m[1]);assert.ok(csp.includes(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`));
 }
 assert.match(csp,/form-action 'none'/);assert.match(csp,/connect-src https:\/\/erp.evotecmed.com\/connection-probe\/erp-api\//);
 assert.ok(!csp.includes("connect-src 'self'"));assert.match(html,/erp-assets-02213\/_next\/static\/chunks\/page-bUQH-6eb.js/);
 assert.ok(!/bpa_session=|requestedByUserId|pin_hash/.test(html));
 const manifest=JSON.parse(readFileSync(new URL('../../output/network-20261015/erp-preview/manifest.json',import.meta.url)));
 for(const file of manifest.files){const bytes=readFileSync(new URL('../../output/network-20261015/erp-preview/erp-assets-02213/'+file.path,import.meta.url));assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256);}
 assert.ok(manifest.files.some(f=>f.path.includes('chat-view-')));assert.ok(manifest.files.some(f=>f.path.includes('xlsx.min-')));
 const entry=readFileSync(new URL('../../output/network-20261015/erp-preview/erp-assets-02213/_next/static/chunks/index-BROvNwz7.js',import.meta.url),'utf8');
 assert.ok(entry.includes('Hc=function(e){return"'+manifest.assetBase+'/"+e}'));
});
test('real client writes are rejected locally, GETs routed through read gateway, navigation stays isolated',async()=>{
 const calls=[],navigations=[],events={};
 const location=new URL(origin+PREVIEW_PATH+'?view=dashboard');
 const context={Request,Response,URL,location,history:{pushState:(...args)=>navigations.push(args),replaceState:(...args)=>navigations.push(args)},XMLHttpRequest:function(){},navigator:{},document:{addEventListener:(name,fn)=>events[name]=fn},window:{fetch:async(...args)=>{calls.push(args);return new Response('{}');}}};
 vm.runInNewContext(`(${installPreview.toString()})({prefix:${JSON.stringify(PREVIEW_PATH)},assetBase:'https://avancosmetics.com/public-only'})`,context);
 for(const method of ['POST','PUT','PATCH','DELETE'])assert.equal((await context.window.fetch('/api/purchase-requests',{method,body:'not-sent'})).status,423);
 assert.equal(calls.length,0);
 await context.window.fetch('/api/auth/me');assert.equal(calls[0][0],origin+PREVIEW_PATH+'-api/auth/me');
 assert.equal((await context.window.fetch('https://other.example/api/auth/me')).status,423);
 context.history.pushState({},'','/?view=purchase');assert.equal(navigations[0][2],origin+PREVIEW_PATH+'?view=purchase');
 assert.throws(()=>new context.XMLHttpRequest().open('POST','/api/purchase-requests'));
 assert.equal(context.navigator.sendBeacon('/api/purchase-requests','blocked'),false);
});
