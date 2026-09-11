import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const base=path.dirname(fileURLToPath(import.meta.url));
const font=path.resolve(base,'../../../public/fonts/Vazir.ttf');
const types={'.html':'text/html; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.ttf':'font/ttf','.md':'text/plain; charset=utf-8','.log':'text/plain; charset=utf-8','.mjs':'text/plain; charset=utf-8'};
const server=http.createServer((req,res)=>{try{const name=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);const file=name==='/public/fonts/Vazir.ttf'?font:path.resolve(base,'.'+(name==='/'?'/audit.html':name));if(file!==font&&!file.startsWith(base+path.sep)){res.writeHead(403).end();return;}if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return;}res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});fs.createReadStream(file).pipe(res);}catch{res.writeHead(400).end();}});
server.listen(0,'127.0.0.1',()=>console.log('REPORT_PREVIEW http://127.0.0.1:'+server.address().port+'/audit.html'));
