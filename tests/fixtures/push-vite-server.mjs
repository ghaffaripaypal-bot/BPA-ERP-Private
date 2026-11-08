import {createServer as createHttpServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,basename,resolve} from 'node:path';
import {createServer} from 'vite';

export async function startPushFixtureServer({workerSource,dependencyEntries,stableRun=false}={}){
 const root=fileURLToPath(new URL('../../',import.meta.url));
 const cacheDir=await mkdtemp(join(tmpdir(),'bpa-push-vite-'));
 const optimizeDeps=dependencyEntries?{noDiscovery:true,include:dependencyEntries}:{entries:['tests/fixtures/push-preferences.html','tests/fixtures/workspace-design.html'],include:['react','react-dom/client']};
 let vite;
 const http=createHttpServer((request,response)=>{
  if(workerSource&&request.url==='/sw.js'){response.writeHead(200,{'Content-Type':'application/javascript','Cache-Control':'no-store'});response.end(workerSource());}
  else vite.middlewares(request,response);
 });
 vite=await createServer({
  root,cacheDir,configFile:root+'tests/fixtures/operation-vite.config.mjs',optimizeDeps,css:{postcss:{plugins:[]}},
  server:{
   middlewareMode:{server:http},
   // Vite can open its default WebSocket port in middleware mode even with HMR disabled.
   ...(stableRun?{hmr:false,ws:false}:{hmr:{server:http,overlay:false}}),
   watch:{ignored:["**/output/**","**/.git/**","**/.wrangler/**",...(stableRun?["**/docs/**"]:[])]},
  },
 });
 await new Promise((resolve,reject)=>{http.once('error',reject);http.listen(0,'127.0.0.1',resolve);});
 return{url:'http://127.0.0.1:'+http.address().port,async close(){
  await vite.close();await new Promise((resolve,reject)=>http.close(error=>error?reject(error):resolve()));
  if(dirname(resolve(cacheDir))!==resolve(tmpdir())||!basename(cacheDir).startsWith('bpa-push-vite-'))throw Error('Unexpected fixture cache path');
  await rm(cacheDir,{recursive:true,force:true});
 }};
}
