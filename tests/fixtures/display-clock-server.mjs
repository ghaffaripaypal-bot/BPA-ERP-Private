import {createServer as createHttpServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,basename,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import ts from 'typescript';
import react from '@vitejs/plugin-react';
export async function startDisplayClockFixture({apiHandler}={}){
 const root=fileURLToPath(new URL('../../',import.meta.url)),cacheDir=await mkdtemp(join(tmpdir(),'bpa-display-clock-'));
 const source=(await readFile(join(root,'app/page.tsx'),'utf8')).replace(/\r\n/g,'\n');
 const stateStart=source.indexOf('  const displayClockOwner=useRef'),stateEnd=source.indexOf('  const [sessionExpired',stateStart);
 const tickEnd=source.indexOf('\n\n  useEffect(() => {\n    let active = true;',stateEnd),tickStart=source.lastIndexOf('  useEffect(() => {',tickEnd);
 const markupStart=source.indexOf('<div className="top-date">'),markupEnd=source.indexOf('</div>',markupStart)+6;
 if([stateStart,stateEnd,tickStart,tickEnd,markupStart,markupEnd].some(n=>n<0))throw Error('Production header extraction failed');
 const header=`import {useRef,useState,useMemo,useEffect} from 'react';import {bindDisplayClockLifecycle,displayClockLabel} from '/app/lib/display-clock.mjs';export function ActualDisplayHeader({displayClock}){const currentUser={id:'LOCAL'};${source.slice(stateStart,stateEnd)}${source.slice(tickStart,tickEnd)}return (${source.slice(markupStart,markupEnd)});}`;
 const vite=await createServer({root,cacheDir,configFile:false,plugins:[{name:'actual-production-clock-header',resolveId:id=>id==='virtual:display-clock-header'?'\0display-clock-header.tsx':null,load(id){if(id==='\0display-clock-header.tsx')return ts.transpileModule(header,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText;}},react()],logLevel:'error',css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']},server:{middlewareMode:true,hmr:false}});
 const http=createHttpServer((request,response)=>{if(request.url.startsWith('/api/')){if(apiHandler){void Promise.resolve(apiHandler(request,response)).catch(error=>{response.writeHead(500,{'content-type':'application/json'});response.end(JSON.stringify({error:error.message}));});}else{response.writeHead(500);response.end('Fixture forbids real APIs');}}else vite.middlewares(request,response);});
 await new Promise((yes,no)=>{http.once('error',no);http.listen(0,'127.0.0.1',yes);});
 return {url:'http://127.0.0.1:'+http.address().port,async close(){await vite.close();await new Promise((yes,no)=>http.close(error=>error?no(error):yes()));if(dirname(resolve(cacheDir))!==resolve(tmpdir())||!basename(cacheDir).startsWith('bpa-display-clock-'))throw Error('Unsafe fixture cache');await rm(cacheDir,{recursive:true,force:true});}};
}
