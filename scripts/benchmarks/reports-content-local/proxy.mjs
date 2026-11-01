import http from 'node:http';
const upstream=Number(process.argv[2]),port=Number(process.argv[3]);
if(![upstream,port].every(p=>Number.isSafeInteger(p)&&p>1024&&p<65536)||upstream===port)throw Error('Distinct loopback ports required');
const allowed=new Set(['/api/auth/me','/api/appearance','/api/push','/api/material-needs','/api/files','/api/notifications','/api/daily-reports','/api/audit-log','/api/warehouses','/api/production-plans','/api/module-records']);
const stats={forwardedGets:0,forwardedWrites:0,locallyFulfilledActivity:0,blocked:0};
http.createServer((req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');
 if(u.pathname==='/__local_reports_benchmark/status'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(stats));return;}
 if(req.method==='POST'&&u.pathname==='/api/auth/activity'){stats.locallyFulfilledActivity++;res.writeHead(200,{'content-type':'application/json'});res.end('{"ok":true}');return;}
 const api=u.pathname.startsWith('/api/');
 const dailySafe=u.pathname!=='/api/daily-reports'||u.searchParams.get('unread')==='1'||(u.searchParams.get('performance')==='1'&&!u.searchParams.get('reportId'));
 const auditSafe=u.pathname!=='/api/audit-log'||u.searchParams.get('report')==='1';
 if(req.method!=='GET'||api&&(!allowed.has(u.pathname)||!dailySafe||!auditSafe)){stats.blocked++;res.writeHead(403,{'content-type':'application/json'});res.end('{"error":"LOCAL_REPORTS_BENCHMARK_READONLY"}');return;}
 stats.forwardedGets++;
 const headers={...req.headers,...(req.headers.origin==='http://127.0.0.1:'+port?{origin:'http://127.0.0.1:'+upstream}:{})};
 const target=http.request({hostname:'127.0.0.1',port:upstream,path:req.url,method:'GET',headers},response=>{res.writeHead(response.statusCode,response.headers);response.pipe(res);});
 target.on('error',()=>{res.writeHead(502);res.end();});target.end();
}).listen(port,'127.0.0.1',()=>console.log('LOCAL_REPORTS_READONLY_PROXY_READY'));
