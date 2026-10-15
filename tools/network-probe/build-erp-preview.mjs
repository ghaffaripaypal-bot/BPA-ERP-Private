import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {installPreview} from './erp-preview-client.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const out=path.join(root,'output/network-20261015/erp-preview');
const prefix='/connection-probe/erp';
const assetBase='https://avancosmetics.com/bpa-network-check-20261015/erp-assets-02213';
const hash=b=>createHash('sha256').update(b).digest('hex');
const clientRoot=path.join(root,'dist/client');
const originalHtml=fs.readFileSync(path.join(clientRoot,'index.html'),'utf8');
const bootstrapAssets=[...new Set([...originalHtml.matchAll(/(?:href|src)="(\/_next\/static\/[^" ]+\.(?:css|js))"/g)].map(m=>m[1]))];
if(bootstrapAssets.length!==8)throw Error('Release bootstrap changed; review preview first');
if(JSON.parse(fs.readFileSync(path.join(root,'package.json'))).version!=='0.22.13')throw Error('Release changed; review preview first');
const mirrorRoot=path.join(out,'erp-assets-02213'); fs.mkdirSync(mirrorRoot,{recursive:true});
const manifest=[];
function copyTree(dir){
 for(const entry of fs.readdirSync(path.join(clientRoot,dir),{withFileTypes:true})){
  const relative=path.posix.join(dir,entry.name);
  if(entry.isDirectory()){copyTree(relative);continue;}
  const bytes=fs.readFileSync(path.join(clientRoot,relative));
  let output=bytes;
  // Only public asset addressing changes; all operational application logic stays intact.
  if(/\.(?:js|css)$/.test(relative))output=Buffer.from(bytes.toString('utf8').replaceAll('/fonts/',assetBase+'/fonts/').replaceAll('/persian-arsa-logo.png',assetBase+'/persian-arsa-logo.png'));
  if(relative==='_next/static/chunks/index-BROvNwz7.js'){
   const preload='Hc=function(e){return`/`+e}';
   if(output.toString('utf8').split(preload).length!==2)throw Error('Vite preload helper changed; review asset base');
   output=Buffer.from(output.toString('utf8').replace(preload,'Hc=function(e){return'+JSON.stringify(assetBase+'/')+'+e}'));
  }
  fs.mkdirSync(path.dirname(path.join(mirrorRoot,relative)),{recursive:true});fs.writeFileSync(path.join(mirrorRoot,relative),output);
  manifest.push({path:relative,bytes:output.length,sha256:hash(output),originalSha256:hash(bytes)});
 }
}
copyTree('_next');copyTree('fonts');
const logo=fs.readFileSync(path.join(clientRoot,'persian-arsa-logo.png'));fs.writeFileSync(path.join(mirrorRoot,'persian-arsa-logo.png'),logo);manifest.push({path:'persian-arsa-logo.png',bytes:logo.length,sha256:hash(logo),originalSha256:hash(logo)});
fs.writeFileSync(path.join(mirrorRoot,'.htaccess'),`Options -Indexes\n<IfModule mod_headers.c>\nHeader set Access-Control-Allow-Origin "https://erp.evotecmed.com"\nHeader set Cache-Control "no-store"\nHeader set X-Content-Type-Options "nosniff"\nHeader set X-Robots-Tag "noindex, nofollow"\n</IfModule>\nAddType application/javascript .js\nAddType text/css .css\nAddType font/ttf .ttf\n`);
const guard=`(${installPreview.toString()})(${JSON.stringify({prefix,assetBase})});`;
const style=`#bpa-netafraz-preview{position:fixed;inset:0 0 auto;z-index:2147483647;padding:7px 12px;background:#fff1cf;color:#513900;font:12px/1.8 Vazir,Tahoma;direction:rtl;text-align:center;border-bottom:1px solid #d9ad50;pointer-events:none}body{padding-top:54px!important}`;
let html=originalHtml.replaceAll('/_next/',assetBase+'/_next/').replaceAll('/persian-arsa-logo.png',assetBase+'/persian-arsa-logo.png');
html=html.replace('<head>','<head><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><script>'+guard+'</script><style>'+style+'</style>');
const scriptHashes=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].filter(m=>m[1]).map(m=>`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
const csp=`default-src 'none'; script-src ${assetBase}/ ${scriptHashes.join(' ')}; style-src 'unsafe-inline' ${assetBase}/; font-src ${assetBase}/; img-src 'self' ${assetBase}/ data: blob:; connect-src https://erp.evotecmed.com${prefix}-api/ ${assetBase}/; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; worker-src 'none'`;
fs.writeFileSync(path.join(out,'preview.mjs'),`export const html=${JSON.stringify(html)};\nexport const csp=${JSON.stringify(csp)};\n`);
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({version:'0.22.13',prefix,assetBase,htmlSha256:hash(html),files:manifest},null,2));
console.log(JSON.stringify({out,files:manifest.length,htmlBytes:Buffer.byteLength(html)}));
