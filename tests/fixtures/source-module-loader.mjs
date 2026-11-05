import {existsSync,readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

// Resolve the real TS/TSX dependency graph for isolated component render tests.
export function loadSourceModule(url,{overrides={},globals={},extra='',cache=new Map()}={}) {
 const key=String(url);if(cache.has(key))return cache.get(key).exports;
 const localRequire=createRequire(url),module={exports:{}};cache.set(key,module);
 const source=readFileSync(url,'utf8')+extra;
 const require=name=>{
  if(Object.hasOwn(overrides,name))return overrides[name];
  if(name.endsWith('.css'))return {};
  if(!name.startsWith('.'))return localRequire(name);
  let target=new URL(name,url);
  if(!existsSync(target))target=['.tsx','.ts','.mjs','.js','.json'].map(extension=>new URL(name+extension,url)).find(existsSync);
  if(!target)throw Error(`Cannot resolve actual source module ${name} from ${url}`);
  if(/\.tsx?$/.test(target.pathname))return loadSourceModule(target,{overrides,globals,cache});
  return localRequire(fileURLToPath(target));
 };
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,{module,exports:module.exports,require,console,AbortController,Request,Response,Headers,URL,Intl,Date,Event,CustomEvent,setTimeout,clearTimeout,...globals},{filename:String(url)});
 return module.exports;
}
