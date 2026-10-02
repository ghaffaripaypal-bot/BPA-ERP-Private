import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
const root=fileURLToPath(new URL('../',import.meta.url));
const server=await createServer({root,configFile:false,appType:'spa',logLevel:'error',plugins:[{name:'isolated-background-preview',configureServer(server){server.middlewares.use(async(req,res,next)=>{if(req.url?.startsWith('/api/files?key=backgrounds%2FSELF%2Ffixture.png')){res.setHeader('Content-Type','image/png');res.end(await readFile(new URL('../public/persian-arsa-logo.png',import.meta.url)));return;}next();});}}],server:{host:'127.0.0.1',port:63334,strictPort:false}});
await server.listen();
console.log(`CHAT_PREVIEW=http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/chat-redesign.html`);
