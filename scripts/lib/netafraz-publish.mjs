import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
export const PANEL='https://server131e.irwebspace.com:2223';
export const REMOTE_ROOT='/domains/avancosmetics.com/public_html/bpa-erp-assets';
const sha=b=>createHash('sha256').update(b).digest('hex');
export async function publicRead(url){
 const {stdout}=await exec(process.platform==='win32'?'curl.exe':'curl',['--silent','--show-error','--compressed','--suppress-connect-headers','--include','--connect-timeout','8','--max-time','25',url],{encoding:'buffer',maxBuffer:5*1024*1024});
 const cut=stdout.indexOf('\r\n\r\n');if(cut<0)throw Error('پاسخ بررسی فایل معتبر نیست.');
 const head=stdout.subarray(0,cut).toString(),status=Number(head.split('\r\n')[0].split(' ')[1]);
 const headers=new Headers();for(const line of head.split('\r\n').slice(1)){const at=line.indexOf(':');if(at>0)headers.append(line.slice(0,at),line.slice(at+1).trim());}
 return {status,headers,body:stdout.subarray(cut+4)};
}
export function validatePackage(info){
 const manifest=JSON.parse(fs.readFileSync(path.join(info.out,'manifest.json'),'utf8'));
 if(!/^[0-9]+\.[0-9]+\.[0-9]+-[a-f0-9]{12}(?:-[a-z0-9-]{1,24})?$/.test(manifest.release))throw Error('شناسهٔ انتشار معتبر نیست.');
 if(manifest.prefix!=='https://avancosmetics.com/bpa-erp-assets/'+manifest.release)throw Error('مقصد انتشار معتبر نیست.');
 const expected=path.resolve(info.out,'bpa-erp-assets',manifest.release);
 if(path.resolve(info.mirror)!==expected)throw Error('پوشهٔ انتشار معتبر نیست.');
 for(const f of manifest.files){
  if(!/^(?:_next\/[a-zA-Z0-9_./-]+\.(?:js|css)|fonts\/[a-zA-Z0-9_.-]+\.ttf|persian-arsa-logo\.png)$/.test(f.path)||f.path.split('/').includes('..'))throw Error('فایل خارج از فهرست عمومی مجاز نیست.');
  const target=path.resolve(expected,f.path);if(!target.startsWith(expected+path.sep)||fs.lstatSync(target).isSymbolicLink()||sha(fs.readFileSync(target))!==f.sha256)throw Error('فایل محلی با بستهٔ تأییدشده مطابقت ندارد.');
 }
 return manifest;
}
async function inspect(file,manifest,read){
 const r=await read(manifest.prefix+'/'+file.path);
 if(r.status===404)return 'missing';
 if(r.status!==200)throw Error('دریافت فایل عمومی ناموفق است؛ HTTP '+r.status+'؛ انتشار Cloudflare متوقف شد.');
 if(sha(r.body)!==file.sha256)throw Error('فایل موجود با نسخه هماهنگ نیست؛ بازنویسی مسیر immutable ممنوع است.');
 const mime=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
 if((file.path.endsWith('.js')&&!['application/javascript','text/javascript'].includes(mime))||(file.path.endsWith('.css')&&mime!=='text/css'))throw Error('نوع محتوای فایل عمومی برای مرورگر معتبر نیست.');
 if(r.headers.get('access-control-allow-origin')!=='*'||!r.headers.get('cache-control')?.includes('immutable'))throw Error('هدر CORS/cache فایل عمومی صحیح نیست.');
 return 'ok';
}
export async function publishNetafraz(info,{credentials,read=publicRead,apiFetch=fetch,log=()=>{}}={}){
 const manifest=validatePackage(info),missing=[];
 for(const f of manifest.files)if(await inspect(f,manifest,read)==='missing')missing.push(f);
 if(!missing.length){log('تمام فایل‌های این نسخه از قبل صحیح‌اند؛ آپلود لازم نیست.');return {manifest,uploaded:0};}
 if(!credentials?.password){const e=Error('برای آپلود نسخهٔ جدید، رمز پنل نت‌افراز لازم است.');e.code='NETAFRAZ_AUTH_REQUIRED';throw e;}
 if(credentials.username!=='avancosm')throw Error('حساب انتشار باید همان حساب مجاز نت‌افراز باشد.');
 const auth='Basic '+Buffer.from(credentials.username+':'+credentials.password).toString('base64');
 const releaseRoot=REMOTE_ROOT+'/'+manifest.release;
 const api=async(endpoint,init={})=>{
  let r;try{r=await apiFetch(PANEL+endpoint,{...init,headers:{...init.headers,Authorization:auth},redirect:'error',signal:AbortSignal.timeout(45000)});}catch{throw Error('ارتباط امن با پنل نت‌افراز برقرار نشد.');}
  if(!r.ok&&r.status!==409)throw Error('پنل نت‌افراز عملیات را نپذیرفت؛ HTTP '+r.status+'؛ انتشار Cloudflare متوقف شد.');
  return r;
 };
 const directories=new Set([releaseRoot]);for(const f of missing)directories.add(path.posix.dirname(releaseRoot+'/'+f.path));
 for(const dir of [...directories].sort((a,b)=>a.length-b.length)){
  if(dir!==releaseRoot&&!dir.startsWith(releaseRoot+'/'))throw Error('مسیر آپلود خارج از انتشار است.');
  const r=await api('/api/filemanager-actions/mkdir',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:dir})});
  if(r.status===409){const s=await api('/api/filemanager/stat?path='+encodeURIComponent(dir));const data=await s.json();if(!s.ok||data.info?.type!=='dir'||data.info.symlink)throw Error('پوشهٔ مقصد معتبر نیست.');}
 }
 const uploads=[{path:'.htaccess'},...missing];
 for(const f of uploads){
  const form=new FormData();form.set('file',new Blob([fs.readFileSync(path.join(info.mirror,f.path))]),path.posix.basename(f.path));
  const params=new URLSearchParams({dir:path.posix.dirname(releaseRoot+'/'+f.path),name:path.posix.basename(f.path),overwrite:'false',perm:'0644'});
  const r=await api('/api/filemanager-actions/upload?'+params,{method:'POST',body:form});
  if(r.status===409&&f.path!=='.htaccess'&&await inspect(f,manifest,read)!=='ok')throw Error('فایل مقصد موجود است و بازنویسی نمی‌شود.');
  log('آپلود عمومی: '+f.path);
 }
 for(const f of manifest.files)if(await inspect(f,manifest,read)!=='ok')throw Error('تمام فایل‌های نت‌افراز کامل نشدند؛ انتشار Cloudflare متوقف شد.');
 return {manifest,uploaded:missing.length};
}
export async function publishInOrder(info,options){
 const result=await publishNetafraz(info,options);
 await options.deployCloudflare(info,result.manifest);
 await options.verifyLive(result.manifest);
 return result;
}
