// Read-only proof of the actual client bundle; no source/compiler transform.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const normalize=id=>id.replaceAll('\\','/');
export function clientGraph(proof){
 assert.equal(proof.environment,'client');
 const chunks=new Map(proof.chunks.map(chunk=>[chunk.file,chunk]));
 const page=proof.chunks.find(chunk=>normalize(chunk.facadeModuleId||'').endsWith('/app/page.tsx'));
 assert.ok(page,'Actual page entry is missing');
 const files=new Set(),modules=new Set();
 const visit=file=>{if(files.has(file))return;files.add(file);const chunk=chunks.get(file);assert.ok(chunk,'Missing static chunk '+file);for(const id of chunk.modules)modules.add(normalize(id));for(const imported of chunk.imports)visit(imported);};
 visit(page.file);
 return {files,modules,physicalModules:new Set([...modules].filter(id=>/^(?:[A-Za-z]:\/|\/)/.test(id))),chunks};
}

function staticCycles(proof){
 const chunks=new Map(proof.chunks.map(chunk=>[chunk.file,chunk])),active=new Set(),visited=new Set(),cycles=[];
 const walk=(file,stack=[])=>{if(active.has(file)){cycles.push([...stack.slice(stack.indexOf(file)),file]);return;}if(visited.has(file))return;active.add(file);for(const dependency of chunks.get(file).imports)walk(dependency,[...stack,file]);active.delete(file);visited.add(file);};
 for(const file of chunks.keys())walk(file);
 return cycles;
}

export function verifyClientChunks(before,after,{requireGroup=true}={}){
 const old=clientGraph(before),next=clientGraph(after);
 assert.deepEqual([...next.physicalModules].sort(),[...old.physicalModules].sort(),'Grouping changed the initial physical source membership');
 const entries=new Map(after.chunks.filter(chunk=>chunk.facadeModuleId).map(chunk=>[normalize(chunk.facadeModuleId),chunk]));
 let retainedEntries=0;
 for(const original of before.chunks.filter(chunk=>chunk.facadeModuleId&&(chunk.isEntry||chunk.isDynamicEntry))){
  const current=entries.get(normalize(original.facadeModuleId));assert.ok(current,'Lost entry '+original.facadeModuleId);
  for(const name of original.exports)assert.ok(current.exports.includes(name),'Lost entry export '+original.facadeModuleId+' '+name);
  retainedEntries++;
 }
 const groups=[...next.files].filter(file=>/\/initial-local-support-[^/]+\.js$/.test(file));
 if(requireGroup)assert.equal(groups.length,1,'Initial local support is still distributed over separate requests');
 return {beforeInitialRequests:old.files.size,afterInitialRequests:next.files.size,physicalSourceMembershipUnchanged:true,physicalModuleCount:next.physicalModules.size,retainedEntries,groupFiles:groups,beforeStaticChunkCycles:staticCycles(before),afterStaticChunkCycles:staticCycles(after),cycleSafetyRequiresNativeVerification:true};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [before,after,output]=process.argv.slice(2);
 const result=verifyClientChunks(JSON.parse(fs.readFileSync(before,'utf8')),JSON.parse(fs.readFileSync(after,'utf8')));
 if(output)fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(result));
}
