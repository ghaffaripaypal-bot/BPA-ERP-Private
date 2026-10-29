import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
test('optional Netafraz packaging preserves original release and all business transports',t=>{
 const htmlPath=path.join(root,'dist/client/index.html');if(!fs.existsSync(htmlPath)){t.skip('Requires validated release build');return;}
 const before=fs.readFileSync(htmlPath);
 const output=JSON.parse(execFileSync(process.execPath,[path.join(root,'scripts/prepare-netafraz-delivery.mjs')],{encoding:'utf8'}));
 const m=JSON.parse(fs.readFileSync(path.join(output.out,'manifest.json')));
 const packaged=fs.readFileSync(path.join(output.cloudflare,'index.html'),'utf8');
 assert.equal(sha(fs.readFileSync(htmlPath)),sha(before));assert.equal(sha(packaged),m.htmlSha256);
 assert.equal(fs.readFileSync(path.join(output.cloudflare,'cloudflare-shell.html'),'utf8'),before.toString());
 assert.ok(packaged.includes(m.prefix+'/_next/static/'));assert.ok(!packaged.includes('installPreview'));assert.ok(!packaged.includes('connection-probe/erp-api'));assert.ok(!packaged.includes('bpa-netafraz-preview'));
 for(const f of m.files){
  const original=fs.readFileSync(path.join(root,'dist/client',f.path));
  const copied=fs.readFileSync(path.join(output.mirror,f.path));assert.equal(sha(copied),f.sha256);assert.equal(sha(original),f.originalSha256);
  if(f.path.endsWith('.js')){
   const api=s=>s.match(/(?:"|'|`)\/api\/[^"'`\s]*/g)||[];
   assert.deepEqual(api(copied.toString()),api(original.toString()),'API URLs stay unchanged');
  }
 }
 assert.ok(m.files.some(f=>f.path.includes('chat-view-')));assert.ok(m.files.some(f=>f.path.includes('xlsx.min-')));
 const ht=fs.readFileSync(path.join(output.mirror,'.htaccess'),'utf8');assert.match(ht,/immutable/);assert.ok(!/Allow-Credentials/i.test(ht));
 assert.equal(fs.readFileSync(path.join(output.cloudflare,'vinext-client-entry-manifest.json'),'utf8'),fs.readFileSync(path.join(root,'dist/client/vinext-client-entry-manifest.json'),'utf8'));
});
