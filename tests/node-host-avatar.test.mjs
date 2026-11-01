import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import sharp from '../deployment/node-host/node_modules/sharp/lib/index.js';
import {avatarResponse} from '../deployment/node-host/avatar.mjs';
test('authenticated profile thumbnail is 96px WebP and leaves original bytes unchanged',async()=>{
 const original=await sharp({create:{width:815,height:816,channels:3,background:'#163b50'}}).jpeg().toBuffer();const hash=createHash('sha256').update(original).digest('hex');
 const response=await avatarResponse(new URL('https://erp.example/api/files?key=profiles/user/avatar.jpg&size=avatar'),new Response(original,{headers:{'Content-Type':'image/jpeg','Cache-Control':'private, no-store','Content-Length':String(original.length)}}));
 assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/webp');assert.equal(response.headers.get('Content-Length'),null);
 const bytes=Buffer.from(await response.arrayBuffer()),meta=await sharp(bytes).metadata();assert.equal(meta.width,96);assert.equal(meta.height,96);assert.equal(meta.format,'webp');assert.ok(bytes.length<original.length);assert.equal(createHash('sha256').update(original).digest('hex'),hash);
});
test('denied and non-profile file responses are never transformed or exposed through thumbnail cache',async()=>{
 const url=new URL('https://erp.example/api/files?key=profiles/user/avatar.jpg&size=avatar'),denied=Response.json({error:'denied'},{status:403});assert.equal(await avatarResponse(url,denied),denied);
 const attachment=new Response('secret',{headers:{'Content-Type':'image/png'}});assert.equal(await avatarResponse(new URL('https://erp.example/api/files?key=attachments/a&size=avatar'),attachment),attachment);
});
