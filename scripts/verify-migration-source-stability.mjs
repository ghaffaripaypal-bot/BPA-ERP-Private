// Source remains frozen; prove the second D1 export and a fresh R2 listing
// still match the complete final snapshot. No source writes are performed.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {getPlatformProxy} from 'wrangler';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration');
const freeze=JSON.parse(await fs.readFile(path.join(output,'source-freeze.json'),'utf8'));
if(freeze.sourceFrozen!==true||Date.now()-Date.parse(freeze.sourceFrozenAt)<90000)throw Error('Frozen source must drain for at least 90 seconds');
for(const origin of ['https://erp.evotecmed.com','https://kavkanabadi.site']){
 const r=await fetch(origin+'/api/auth/me',{signal:AbortSignal.timeout(15000)});
 if(r.status!==503||(await r.json()).code!=='MIGRATION_READ_ONLY')throw Error('Source API no longer frozen');
}
const final=path.join(output,'snapshot-final');
const first=JSON.parse(await fs.readFile(path.join(final,'database-manifest.private.json'),'utf8'));
const second=JSON.parse(await fs.readFile(path.join(output,'snapshot-stability/database-manifest.private.json'),'utf8'));
if(first.schemaSha256!==second.schemaSha256||JSON.stringify(first.tableManifest)!==JSON.stringify(second.tableManifest))throw Error('Source database changed during final export');
const expected=JSON.parse(await fs.readFile(path.join(final,'object-manifest.private.json'),'utf8'));
const normalize=rows=>rows.map(x=>({key:x.key,size:x.size,etag:x.sourceEtag||x.etag,uploaded:new Date(x.sourceUploaded||x.uploaded).toISOString()})).sort((a,b)=>a.key.localeCompare(b.key));
let proxy;
try{
 proxy=await getPlatformProxy({configPath:path.join(final,'remote-read.json'),persist:false,remoteBindings:true});
 const objects=[];let cursor;
 do{const page=await proxy.env.SOURCE.list({cursor,limit:100});objects.push(...page.objects);cursor=page.truncated?page.cursor:undefined;}while(cursor);
 if(JSON.stringify(normalize(expected))!==JSON.stringify(normalize(objects)))throw Error('Source objects changed during final export');
 await fs.writeFile(path.join(output,'source-stable.json'),JSON.stringify({sourceStableAfterDrain:true,sourceFrozenAt:freeze.sourceFrozenAt,tables:first.tableManifest.length,objects:objects.length,readOnlySource:true,at:new Date().toISOString()},null,2));
 console.log(JSON.stringify({sourceStableAfterDrain:true,tables:first.tableManifest.length,objects:objects.length,readOnlySource:true}));
}finally{await proxy?.dispose();}
