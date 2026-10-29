import sharp from 'sharp';
import {createHash} from 'node:crypto';
const cache=new Map();
/** Called only after the normal file handler has authenticated and authorized the read. */
export async function avatarResponse(url,response){
 if(url.pathname!=='/api/files'||url.searchParams.get('size')!=='avatar'||!url.searchParams.get('key')?.startsWith('profiles/')||response.status!==200||!/^image\/(jpeg|png|webp)$/.test(response.headers.get('content-type')||''))return response;
 if(Number(response.headers.get('content-length'))>8*1024*1024)return response;
 try{
  const input=Buffer.from(await response.clone().arrayBuffer());if(input.length>8*1024*1024)return response;
  const hash=createHash('sha256').update(input).digest('hex');let bytes=cache.get(hash);
  if(!bytes){bytes=await sharp(input,{limitInputPixels:16000000}).rotate().resize(96,96,{fit:'cover',withoutEnlargement:true}).webp({quality:78}).toBuffer();if(cache.size>=32)cache.delete(cache.keys().next().value);cache.set(hash,bytes);}
  const headers=new Headers(response.headers);headers.delete('content-length');headers.delete('content-encoding');headers.delete('content-range');headers.set('content-type','image/webp');headers.set('etag',`"avatar-v1-${hash}"`);headers.set('cache-control','private, no-store');
  return new Response(bytes,{status:200,headers});
 }catch{return response;}
}
