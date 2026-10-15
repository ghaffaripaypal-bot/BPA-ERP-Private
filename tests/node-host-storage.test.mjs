import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {FileBucket} from '../deployment/node-host/files.mjs';
let SqliteBinding;
try{({SqliteBinding}=await import('../deployment/node-host/sqlite.mjs'));}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}

test('independent SQL binding defers prepare, keeps atomic batches, constraints, returning and snapshots',{skip:!SqliteBinding&&'Run npm ci --prefix deployment/node-host for host adapter tests'},async t=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-host-sql-'));let db=new SqliteBinding(path.join(folder,'data.sqlite'));
 t.after(async()=>{db.close();await fs.rm(folder,{recursive:true,force:true});});
 await db.batch([db.prepare('CREATE TABLE parent(id INTEGER PRIMARY KEY,value TEXT NOT NULL)'),db.prepare('CREATE TABLE child(id INTEGER PRIMARY KEY,parent_id INTEGER REFERENCES parent(id))')]);
 await db.batch([db.prepare('INSERT INTO parent VALUES(?,?)').bind(1,'آزمایش'),db.prepare('INSERT INTO child VALUES(?,?)').bind(1,1)]);
 await assert.rejects(db.batch([db.prepare('UPDATE parent SET value=? WHERE id=1').bind('must roll back'),db.prepare('INSERT INTO child VALUES(2,999)')]));
 assert.equal(await db.prepare('SELECT value FROM parent WHERE id=?').bind(1).first('value'),'آزمایش');
 const changed=await db.prepare('UPDATE parent SET value=? WHERE id=? RETURNING id').bind('new',1).all();assert.equal(changed.meta.changes,1);assert.equal(changed.results[0].id,1);
 assert.deepEqual(await db.prepare('SELECT id FROM parent').raw({columnNames:true}),[['id'],[1]]);
 await db.snapshot(path.join(folder,'backup.sqlite'));
 db.close();db=new SqliteBinding(path.join(folder,'backup.sqlite'));assert.equal((await db.prepare('SELECT count(*) n FROM child').first()).n,1);
});

test('independent private files retain bytes and metadata through overwrite, listing, pagination and restart',async t=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-host-files-'));t.after(()=>fs.rm(folder,{recursive:true,force:true}));
 let files=new FileBucket(folder);
 await files.put('attachments/purchase/نام.txt','اول',{customMetadata:{kind:'purchase',ownerUserId:'synthetic'},httpMetadata:{contentType:'text/plain'},importedUploaded:'2020-01-01T00:00:00Z'});
 assert.equal((await files.head('attachments/purchase/نام.txt')).uploaded.toISOString(),'2020-01-01T00:00:00.000Z');
 const old=await files.get('attachments/purchase/نام.txt');
 await files.put('attachments/purchase/نام.txt',new TextEncoder().encode('دوم'),{customMetadata:{kind:'purchase'},httpMetadata:{contentType:'text/plain'}});
 assert.equal(await old.text(),'اول');
 files=new FileBucket(folder);const item=await files.get('attachments/purchase/نام.txt');assert.equal(await item.text(),'دوم');assert.equal(item.customMetadata.kind,'purchase');
 const headers=new Headers();item.writeHttpMetadata(headers);assert.equal(headers.get('content-type'),'text/plain');
 await files.put('attachments/purchase/z','last');
 const first=await files.list({prefix:'attachments/',limit:1,include:['customMetadata']});assert.equal(first.objects.length,1);assert.equal(first.truncated,true);
 const last=await files.list({prefix:'attachments/',cursor:first.cursor});assert.equal(last.objects.length,1);
 await files.delete([first.objects[0].key,last.objects[0].key]);assert.equal((await files.list({prefix:'attachments/'})).objects.length,0);
 await assert.rejects(files.get(''));assert.equal(await files.get('../../does-not-map-to-a-local-path'),null);
});
