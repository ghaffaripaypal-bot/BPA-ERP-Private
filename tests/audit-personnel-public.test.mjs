import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
const esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));

test('public assembly selector bundle contains no fixed personnel names',async()=>{
 const result=await esbuild.build({stdin:{contents:"import {isAssemblyPersonnel} from './app/data/factory-source-data.ts'; globalThis.selectAssembly=isAssemblyPersonnel;",resolveDir:process.cwd()},bundle:true,write:false,minify:true,charset:'utf8',platform:'browser'});
 assert.equal(result.outputFiles[0].text.includes('فاطمه رستمی'),false,'personnel seed must stay in the authenticated server boundary');
 assert.equal(result.outputFiles[0].text.includes('زهرا منصوری'),false,'assembly fallback must not publish personnel names');
});


test('entire public page dependency bundle excludes the private personnel reference',async()=>{
 const {authoritativePersonnel}=await import('../db/personnel-source.mjs');
 const result=await esbuild.build({entryPoints:['app/page.tsx'],bundle:true,write:false,outdir:'output/audit-public-bundle',minify:true,charset:'utf8',platform:'browser',packages:'external',loader:{'.css':'empty'}});
 for(const output of result.outputFiles){for(const person of authoritativePersonnel)assert.equal(output.text.includes(person.fullName),false,'a fixed personnel identity leaked into the public page bundle');}
});
