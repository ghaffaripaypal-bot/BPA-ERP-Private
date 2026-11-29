import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {gzip as gzipCallback,createGzip} from 'node:zlib';
import {promisify} from 'node:util';
import {createHash,createHmac,timingSafeEqual,randomBytes} from 'node:crypto';
import {avatarResponse} from './avatar.mjs';
import {eventTimeResponse} from './event-wire-time.mjs';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.ttf':'font/ttf','.woff2':'font/woff2','.woff':'font/woff','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.webp':'image/webp','.avif':'image/avif','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.txt':'text/plain; charset=utf-8','.map':'application/json'};
const equal=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
const gzip=promisify(gzipCallback);
const assistantPath='/api/erp-assistant';
// Match the limits and error contract of the assistant JSON and raw image handlers.
const assistantBodies=new Map([
 [assistantPath,{limit:4096,code:'REQUEST_TOO_LARGE',message:'پرسش طولانی است. آن را کوتاه‌تر کنید.'}],
 [assistantPath+'/image',{limit:4*1024*1024,code:'IMAGE_TOO_LARGE',message:'حجم تصویر باید حداکثر ۴ مگابایت باشد.'}],
 [assistantPath+'/aliases',{limit:1024,code:'ALIAS_BODY_TOO_LARGE',message:'ورودی نام مستعار بیش از حد طولانی است.'}],
]);
function acceptsGzip(header=''){
 const encodings=new Map(String(header).toLowerCase().split(',').map(value=>{const [name,...params]=value.trim().split(';');const q=params.find(p=>p.trim().startsWith('q='));const quality=q?Number(q.trim().slice(2)):1;return[name.trim(),Number.isFinite(quality)&&quality>=0&&quality<=1?quality:0];}));
 return (encodings.get('gzip')??encodings.get('*')??0)>0;
}
const page='<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>نسخهٔ محافظت‌شدهٔ انتقال</title><style>body{font:16px/2 Tahoma;background:#eef3f5;color:#17343b;max-width:420px;margin:15vh auto;padding:24px}input,button{box-sizing:border-box;width:100%;padding:14px;margin:8px 0;border:1px solid #9bacb0;border-radius:8px}button{background:#156976;color:white}</style><h1>آزمون انتقال ERP</h1><p>این نسخه شامل کپی اطلاعات است. رمز دسترسی انتقال را وارد کنید؛ سپس با حساب ERP وارد شوید.</p><form method="post" action="/migration-access"><input name="token" type="password" autocomplete="off" required aria-label="رمز انتقال"><button>ورود به نسخهٔ آزمون</button></form></html>';
export function createHost({routes,publicDirectory,origin,environment,gateHash,gateSecret,barrier,maintenance=false,logger=console}){
 const copy=environment==='liara-copy',base=new URL(origin),root=path.resolve(publicDirectory);
 if(!['liara-copy','liara-production'].includes(environment))throw Error('ENVIRONMENT_REQUIRED');
 if(copy&&(!/^[a-f0-9]{64}$/.test(gateHash||'')||!gateSecret||gateSecret.length<32))throw Error('COPY_GATE_REQUIRED');
 const sign=value=>createHmac('sha256',gateSecret||'').update(value).digest('base64url');
 const sessions=new Map();
 const compressedAssets=new Map();let compressedBytes=0;const compressionLimit=16*1024*1024;
 const validGate=cookie=>{const token=/(?:^|;\s*)bpa_migration=([^;]+)/.exec(cookie||'')?.[1]||'';const [expiry,nonce,signature]=token.split('.');return Number(expiry)>Date.now()&&!!nonce&&equal(signature||'',sign(expiry+'.'+nonce));};
 const reply=async(res,response,method,apiEncoding)=>{
  res.statusCode=response.status;
  for(const [name,value] of response.headers)if(name!=='set-cookie')res.setHeader(name,value);
  const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies);
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  res.setHeader('X-BPA-Environment',environment);
  if(!response.headers.has('cache-control'))res.setHeader('Cache-Control','no-store');
  if(method==='HEAD'||!response.body){res.end();return;}
  // Compress only the two measured large reads, after their authorization and
  // masking. Stream each response independently; never cache private bytes.
  if(apiEncoding!==undefined&&response.status===200&&/^application\/json\b/i.test(response.headers.get('content-type')||'')&&!response.headers.has('content-encoding')&&!response.headers.has('content-range')&&!/\bno-transform\b/i.test(response.headers.get('cache-control')||'')){
   res.setHeader('Cache-Control','no-store');
   res.setHeader('Vary',[response.headers.get('vary'),'Accept-Encoding'].filter(Boolean).join(', '));
   if(acceptsGzip(apiEncoding)){
    res.removeHeader('Content-Length');res.setHeader('Content-Encoding','gzip');
    await pipeline(Readable.fromWeb(response.body),createGzip({level:6}),res);return;
   }
  }
  await pipeline(Readable.fromWeb(response.body),res);
 };
 const replyAssistant=async(res,handler,url,options)=>{
  const disconnected=new AbortController();
  const onClose=()=>{if(!res.writableFinished)disconnected.abort();};
  res.once('close',onClose);
  if(res.destroyed)onClose();
  const operation=async()=>{
   if(disconnected.signal.aborted)return;
   const request=new Request(url,{...options,signal:disconnected.signal});
   const response=await eventTimeResponse(await handler(request));
   if(disconnected.signal.aborted){
    await response.body?.cancel(disconnected.signal.reason);
    return;
   }
   await reply(res,response,'POST');
  };
  try{
   // Pulling or cancelling this response can still write history and usage.
   await (barrier?barrier.run(operation):operation());
  }catch(error){
   if(!disconnected.signal.aborted)throw error;
  }finally{res.off('close',onClose);}
 };
 let active=0,activeFiles=0;
 const server=http.createServer(async(req,res)=>{
  let counted=false,countedFile=false;
  try{
   // The configured public origin is authoritative; do not trust forwarded Host.
   if(!req.url?.startsWith('/')||req.url.startsWith('//'))return await reply(res,new Response('Bad request',{status:400}),req.method);
   const url=new URL(req.url,base),method=req.method||'GET';
   if(url.origin!==base.origin)return await reply(res,new Response('Bad request',{status:400}),method);
   if(url.pathname==='/healthz')return await reply(res,Response.json({ok:true,environment}),method);
   const fileRequest=url.pathname==='/api/files';
   if(active>=32||(fileRequest&&activeFiles>=2))return await reply(res,new Response('سامانه مشغول است؛ چند لحظه بعد تلاش کنید.',{status:503,headers:{'Retry-After':'2'}}),method);
   active++;counted=true;if(fileRequest){activeFiles++;countedFile=true;}
   const requestOrigin=req.headers.origin;
   if(requestOrigin&&requestOrigin!==base.origin)return await reply(res,new Response('Origin rejected',{status:403}),method);
   let body;
   if(!['GET','HEAD'].includes(method)){
    const assistantBody=method==='POST'||(method==='DELETE'&&url.pathname===assistantPath+'/aliases')?assistantBodies.get(url.pathname):undefined;
    const weightEndpoint=url.pathname==='/api/injection-weight-standards';
    const bounded=Boolean(assistantBody||weightEndpoint);
    const bodyLimit=assistantBody?.limit??(weightEndpoint?1_400_000:52*1024*1024);
    const rejectBoundedBody=async()=>{
     res.setHeader('Connection','close');req.resume();
     const error=assistantBody?{code:assistantBody.code,message:assistantBody.message}:'حجم فایل بیش از حد مجاز است.';
     const headers=assistantBody?{'Cache-Control':'private, no-store','Vary':'Cookie','Cross-Origin-Resource-Policy':'same-origin'}:undefined;
     await reply(res,Response.json({error},{status:413,headers}),method);
    };
    if(Number(req.headers['content-length']||0)>bodyLimit){
     if(bounded)return await rejectBoundedBody();
     throw Object.assign(Error('BODY_TOO_LARGE'),{status:413});
    }
    const chunks=[];
    let size=0;
    const stream=bounded?req.iterator({destroyOnReturn:false}):req;
    for await(const chunk of stream){
     size+=chunk.length;
     if(size>bodyLimit){
      if(bounded)return await rejectBoundedBody();
      throw Object.assign(Error('BODY_TOO_LARGE'),{status:413});
     }
     chunks.push(chunk);
    }
    body=Buffer.concat(chunks);
   }
   if(copy&&url.pathname==='/migration-access'){
    if(method==='GET')return await reply(res,new Response(page,{headers:{'Content-Type':mime['.html'],'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}}),method);
    if(method!=='POST')return await reply(res,new Response('',{status:405}),method);
    const address=req.socket.remoteAddress||'unknown',now=Date.now(),state=sessions.get(address)||{at:now,count:0};
    if(now-state.at>900000){state.at=now;state.count=0;}
    state.count++;sessions.set(address,state);
    if(sessions.size>5000)for(const [key,value] of sessions)if(now-value.at>900000)sessions.delete(key);
    if(state.count>30)return await reply(res,new Response('تلاش بیش از حد؛ بعداً تلاش کنید.',{status:429}),method);
    const token=new URLSearchParams(body?.toString()).get('token')||'';
    if(!equal(createHash('sha256').update(token).digest('hex'),gateHash))return await reply(res,new Response('رمز انتقال صحیح نیست.',{status:403}),method);
    const value=(now+43200000)+'.'+randomBytes(16).toString('hex');
    const secure=base.protocol==='https:'?'; Secure':'';
    return await reply(res,new Response(null,{status:303,headers:{Location:'/', 'Set-Cookie':`bpa_migration=${value}.${sign(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}`}}),method);
   }
   if(copy&&!validGate(req.headers.cookie))return await reply(res,url.pathname.startsWith('/api/')?Response.json({error:'ابتدا رمز دسترسی انتقال را وارد کنید.'},{status:401}):new Response(null,{status:303,headers:{Location:'/migration-access'}}),method);
   if(copy&&url.pathname==='/api/auth/pin-recovery')return await reply(res,Response.json({error:'بازیابی و ارسال پیامک در نسخهٔ انتقال غیرفعال است.'},{status:403}),method);
   if(url.pathname.startsWith('/api/')){
    if(maintenance)return await reply(res,Response.json({error:'سامانه در حال انتقال است؛ لطفاً پس از پایان انتقال دوباره تلاش کنید.',code:'MIGRATION_MAINTENANCE'},{status:503,headers:{'Retry-After':'120'}}),method);
    // Exact routes retain method/priority semantics; only API v1 uses this catchall.
    const route=routes[url.pathname]||(url.pathname.startsWith('/api/v1/')?routes['/api/v1/[...resource]']:undefined),handler=route?.[method];
    if(!handler)return await reply(res,Response.json({error:route?'روش مجاز نیست.':'مسیر پیدا نشد.'},{status:route?405:404}),method);
    const options={method,headers:req.headers,...(body?{body}: {})};
    if(method==='POST'&&url.pathname===assistantPath)return await replyAssistant(res,handler,url,options);
    const request=new Request(url,options);
    const response=await eventTimeResponse(await(barrier?barrier.run(()=>handler(request)):handler(request)));
    return await reply(res,method==='GET'?await avatarResponse(url,response):response,method,method==='GET'&&['/api/warehouses','/api/payroll'].includes(url.pathname)?req.headers['accept-encoding']||'':undefined);
   }
   if(!['GET','HEAD'].includes(method))return await reply(res,new Response('',{status:405}),method);
   let name;try{name=decodeURIComponent(url.pathname);}catch{return await reply(res,new Response('',{status:400}),method);}
   if(name.split('/').some(part=>part.startsWith('.')||part==='..')||name.includes('\\')||name.includes('\0'))return await reply(res,new Response('',{status:404}),method);
   if(name==='/')name='/index.html';
   let file=path.resolve(root,'.'+name);
   if(!file.startsWith(root+path.sep))return await reply(res,new Response('',{status:404}),method);
   let stat;try{stat=await fs.stat(file);}catch(e){if(e.code!=='ENOENT')throw e;}
   // Query-view navigation uses the root shell; never expose arbitrary missing files.
   if(!stat?.isFile())return await reply(res,new Response('Not found',{status:404}),method);
   const actual=await fs.realpath(file);if(!actual.startsWith(root+path.sep))return await reply(res,new Response('',{status:404}),method);
   const bytes=await fs.readFile(actual),extension=path.extname(file),headers={'Content-Type':mime[extension.toLowerCase()]||'application/octet-stream','Cache-Control':/[.-][a-zA-Z0-9_-]{8,}\.(js|css)$/.test(file)?'public, max-age=31536000, immutable':'no-cache'};
   if(name==='/sw.js'){headers['Cache-Control']='no-store';headers['Service-Worker-Allowed']='/';}
   let payload=bytes;
   // Public static assets use a bounded cache, separate from private streams above.
   if(/\.(html|js|css|json|webmanifest|svg|ttf)$/.test(file)&&bytes.length>=1024&&bytes.length<=8*1024*1024){
    headers.Vary='Accept-Encoding';
    if(acceptsGzip(req.headers['accept-encoding'])){
     const version=stat.size+':'+stat.mtimeMs,entry=compressedAssets.get(actual);
     const encoded=entry?.version===version?entry.bytes:await gzip(bytes,{level:6});
     if(encoded.length<bytes.length){
      if(entry?.version!==version){const stored=compressedAssets.get(actual);if(stored){compressedBytes-=stored.bytes.length;compressedAssets.delete(actual);}while(compressedBytes+encoded.length>compressionLimit||compressedAssets.size>=64){const key=compressedAssets.keys().next().value;if(key===undefined)break;compressedBytes-=compressedAssets.get(key).bytes.length;compressedAssets.delete(key);}compressedAssets.set(actual,{version,bytes:encoded});compressedBytes+=encoded.length;}
      payload=encoded;headers['Content-Encoding']='gzip';
     }
    }
   }
   headers['Content-Length']=String(payload.length);
   return await reply(res,new Response(payload,{headers}),method);
  }catch(error){logger.error('HOST_REQUEST_FAILED',{code:error.code||error.name});if(!res.headersSent)await reply(res,Response.json({error:'درخواست انجام نشد؛ دوباره تلاش کنید.'},{status:error.status||500}),req.method).catch(()=>res.destroy());else res.destroy();}
  finally{if(counted)active--;if(countedFile)activeFiles--;}
 });
 server.requestTimeout=60000;server.headersTimeout=15000;server.maxConnections=128;
 return server;
}
