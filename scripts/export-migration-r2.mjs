// Read-only migration export using the documented Wrangler remote-binding SDK.
// This script never calls put/delete and never prints keys, data or credentials.
import {getPlatformProxy} from 'wrangler';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {FileBucket} from '../deployment/node-host/files.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const target=path.resolve(root,process.argv[2]||'output/liara-migration/snapshot-initial');
if(!target.startsWith(path.join(root,'output/liara-migration')+path.sep))throw Error('Migration output must stay in its private workspace directory');
await fs.mkdir(target,{recursive:true});
const config=path.join(target,'remote-read.json');
await fs.writeFile(config,JSON.stringify({name:'bpa-migration-read',account_id:'9fca0545a974ba0713c190e76d8f06b0',compatibility_date:'2026-05-15',r2_buckets:[{binding:'SOURCE',bucket_name:'bpa-erp-files',remote:true}]}));
let proxy;
try {
 proxy=await getPlatformProxy({configPath:config,persist:false,remoteBindings:true});
 const source=proxy.env.SOURCE,destination=new FileBucket(path.join(target,'objects'));await destination.init();
 let cursor;const manifest=[];
 do {
  const page=await source.list({cursor,limit:100,include:['httpMetadata','customMetadata']});
  for(const entry of page.objects){
   const value=await source.get(entry.key);if(!value)throw Error('An object changed during export; retry after cutover freeze');
   const stored=await destination.put(entry.key,value.body,{httpMetadata:value.httpMetadata,customMetadata:value.customMetadata,importedUploaded:value.uploaded.toISOString()});
   if(stored.size!==value.size)throw Error('Object size mismatch');
   manifest.push({key:entry.key,size:stored.size,sha256:stored.etag,sourceEtag:value.etag,sourceUploaded:value.uploaded.toISOString()});
  }
  cursor=page.truncated?page.cursor:undefined;
 }while(cursor);
 await fs.writeFile(path.join(target,'object-manifest.private.json'),JSON.stringify(manifest,null,2));
 const summary={readOnlySource:true,objects:manifest.length,bytes:manifest.reduce((n,o)=>n+o.size,0),at:new Date().toISOString()};
 await fs.writeFile(path.join(target,'object-summary.json'),JSON.stringify(summary,null,2));
 console.log(JSON.stringify(summary));
}finally{await proxy?.dispose();}
