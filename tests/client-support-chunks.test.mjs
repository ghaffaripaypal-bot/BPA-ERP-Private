import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {clientSupportChunks,initialSupportModules} from '../build/client-support-chunks.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
test('the support group captures exact existing module IDs and preserves client framework groups',()=>{
 const framework={name:()=> 'framework'},output={chunkFileNames:'unchanged',codeSplitting:{minSize:10000,groups:[framework]}};
 const config={build:{rolldownOptions:{output}}};
 clientSupportChunks({root}).configEnvironment('client',config);
 const actual=config.build.rolldownOptions,next=actual.output,group=next.codeSplitting.groups[0];
 assert.equal(actual.preserveEntrySignatures,'allow-extension');assert.equal(next.strictExecutionOrder,true);
 assert.equal(next.chunkFileNames,'unchanged');assert.equal(next.codeSplitting.minSize,10000);
 assert.equal(next.codeSplitting.includeDependenciesRecursively,false);assert.equal(next.codeSplitting.groups[1],framework);
 for(const file of initialSupportModules){const id=path.resolve(root,file);assert.ok(group.test(id));assert.ok(group.test(id.replaceAll('/','\\')));assert.equal(group.test(id+'?client-proxy'),false);assert.equal(group.test(id+'.unreviewed'),false);}
 for(const file of ['app/page.tsx','app/components/workspaces/WorkspacePrivate.tsx','app/components/workspaces/ManagementReportsView.tsx','app/sections/DailyWorkReports.tsx','node_modules/xlsx-js-style/index.js','node_modules/qrcode/index.js'])assert.equal(group.test(path.resolve(root,file)),false);
});
test('server environments and development are outside the client grouping',()=>{
 const plugin=clientSupportChunks({root});assert.equal(plugin.apply,'build');assert.equal(plugin.enforce,'post');
 for(const name of ['rsc','ssr','worker']){const config={build:{rolldownOptions:{output:{codeSplitting:{groups:[]}}}}},before=structuredClone(config);plugin.configEnvironment(name,config);assert.deepEqual(config,before);}
});
test('every grouped source is already in the actual initial page runtime graph',async()=>{
 const require=createRequire(import.meta.url),esbuild=require(require.resolve('esbuild',{paths:[require.resolve('wrangler/package.json')]}));
 const result=await esbuild.build({absWorkingDir:root,entryPoints:['app/page.tsx'],bundle:true,write:false,metafile:true,minify:true,splitting:true,format:'esm',outdir:'output/support-graph-only',platform:'browser',target:'es2022',charset:'utf8',define:{'process.env.NODE_ENV':'"production"'},loader:{'.css':'empty'},logLevel:'silent'});
 const entries=Object.entries(result.metafile.outputs),outputs=new Map(entries),seen=new Set(),sources=new Set();
 const visit=file=>{if(seen.has(file))return;seen.add(file);const output=outputs.get(file);for(const [id,input]of Object.entries(output.inputs))if(input.bytesInOutput>0&&id.startsWith('app/')&&id!=='app/page.tsx')sources.add(id);for(const dependency of output.imports)if(dependency.kind==='import-statement'&&!dependency.external)visit(dependency.path);};
 visit(entries.find(([,value])=>value.entryPoint==='app/page.tsx')[0]);
 assert.deepEqual(initialSupportModules.filter(file=>!file.endsWith('.css')).sort(),[...sources].sort(),'A stale group member would make deferred source eager; review the exact static closure');
 // CSS produces no esbuild bytes above, but Rolldown still emits an initializer.
 // Putting the inbox initializer in page makes support import its own caller.
 const inbox=result.metafile.inputs['app/components/NotificationsInbox.tsx'];
 const styles=inbox.imports.filter(entry=>entry.kind==='import-statement'&&entry.path.endsWith('.css'));
 assert.ok(styles.length,'The inbox must retain its eager stylesheet');
 for(const style of styles){
  assert.ok(initialSupportModules.includes(style.path),style.path+' must load with NotificationsInbox');
 }
});
