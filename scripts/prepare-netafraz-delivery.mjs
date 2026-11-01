// Package an existing, validated ERP release. Never rebuild or mutate dist or data.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url));
const clientRoot=path.join(root,'dist/client');
const originalHtml=fs.readFileSync(path.join(clientRoot,'index.html'),'utf8');
const sha=b=>createHash('sha256').update(b).digest('hex');
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version;
const revisionArg=process.argv[2]||'';
if(revisionArg && !/^--revision=[a-z0-9-]{1,24}$/.test(revisionArg))throw Error('Use --revision=nf2 for a new delivery namespace');
const revision=revisionArg.replace('--revision=','');
const release=version+'-'+sha(originalHtml).slice(0,12)+(revision?'-'+revision:'');
const out=path.join(root,'output/netafraz-delivery',release);
const prefix='https://avancosmetics.com/bpa-erp-assets/'+release;
const mirror=path.join(out,'bpa-erp-assets',release);
const cloudflare=path.join(out,'cloudflare-client');
const manifest=[];
const previousManifestPath=path.join(out,'manifest.json');
const previous=fs.existsSync(previousManifestPath)?JSON.parse(fs.readFileSync(previousManifestPath,'utf8')):null;
fs.mkdirSync(mirror,{recursive:true});fs.cpSync(clientRoot,cloudflare,{recursive:true});
const entry=JSON.parse(fs.readFileSync(path.join(clientRoot,'vinext-client-entry-manifest.json'),'utf8')).appBrowserEntry;
if(!entry.startsWith('_next/static/chunks/') || entry.includes('..'))throw Error('Invalid release entry');
function copy(relative){
 const input=fs.readFileSync(path.join(clientRoot,relative));let output=input;
 if(/\.(?:js|css)$/.test(relative))output=Buffer.from(input.toString('utf8').replaceAll('/fonts/',prefix+'/fonts/').replaceAll('/persian-arsa-logo.png',prefix+'/persian-arsa-logo.png'));
 if(relative===entry){
  const text=output.toString('utf8');
  const helper=/\b([\w$]+)=function\(([\w$]+)\)\{return`\/`\+\2\}/g;
  const matches=[...text.matchAll(helper)];if(matches.length!==1)throw Error('Review changed Vite asset-base helper');
  output=Buffer.from(text.replace(helper,(_,name,arg)=>name+'=function('+arg+'){return'+JSON.stringify(prefix+'/')+'+'+arg+'}'));
 }
 if(previous && previous.files.find(f=>f.path===relative)?.sha256!==sha(output))throw Error('Immutable namespace already contains other bytes; use a fresh --revision');
 fs.mkdirSync(path.dirname(path.join(mirror,relative)),{recursive:true});fs.writeFileSync(path.join(mirror,relative),output);
 manifest.push({path:relative,bytes:output.length,sha256:sha(output),originalSha256:sha(input)});
}
function tree(relative){for(const e of fs.readdirSync(path.join(clientRoot,relative),{withFileTypes:true})){const p=path.posix.join(relative,e.name);if(e.isDirectory())tree(p);else copy(p);}}
tree('_next');tree('fonts');copy('persian-arsa-logo.png');
fs.writeFileSync(path.join(mirror,'.htaccess'),`Options -Indexes\n<IfModule mod_headers.c>\nHeader set Access-Control-Allow-Origin "*"\nHeader set Cache-Control "public, max-age=31536000, immutable"\nHeader set X-Content-Type-Options "nosniff"\nHeader set X-Robots-Tag "noindex, nofollow"\n</IfModule>\nAddType application/javascript .js\nAddType text/css .css\nAddType font/ttf .ttf\n`);
const html=originalHtml.replaceAll('/_next/',prefix+'/_next/').replaceAll('/persian-arsa-logo.png',prefix+'/persian-arsa-logo.png');
if(html.includes('connection-probe/erp-api') || html.includes('bpa-netafraz-preview'))throw Error('Preview guards must never ship in production');
fs.writeFileSync(path.join(cloudflare,'index.html'),html);
// Keep an emergency same-origin native shell; original dist is also kept intact for rollback.
fs.writeFileSync(path.join(cloudflare,'cloudflare-shell.html'),originalHtml);
fs.appendFileSync(path.join(cloudflare,'_headers'),'\n/cloudflare-shell\n  Cache-Control: no-store\n/cloudflare-shell.html\n  Cache-Control: no-store\n');
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({version,release,prefix,originalHtmlSha256:sha(originalHtml),htmlSha256:sha(html),files:manifest},null,2));
console.log(JSON.stringify({release,out,mirror,cloudflare,publicFiles:manifest.length}));
