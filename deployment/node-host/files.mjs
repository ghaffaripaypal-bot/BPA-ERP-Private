import fs from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import path from 'node:path';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createHash,randomUUID} from 'node:crypto';
const hash=value=>createHash('sha256').update(value).digest('hex');
const keyOf=value=>{if(typeof value!=='string'||!value||Buffer.byteLength(value)>1024||value.includes('\0'))throw Error('OBJECT_KEY_INVALID');return value;};
const headerNames={contentType:'Content-Type',contentDisposition:'Content-Disposition',contentLanguage:'Content-Language',contentEncoding:'Content-Encoding',cacheControl:'Cache-Control',cacheExpiry:'Expires'};
export class FileBucket {
 constructor(directory){this.directory=path.resolve(directory);}
 ref(key){return path.join(this.directory,'refs',hash(keyOf(key))+'.json');}
 async init(){await fs.mkdir(path.join(this.directory,'refs'),{recursive:true});await fs.mkdir(path.join(this.directory,'blobs'),{recursive:true});}
 async head(key,attempt=0){
  let data;try{data=JSON.parse(await fs.readFile(this.ref(key),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}
  if(data.key!==key||!/^[-a-z0-9]+$/.test(data.blob))throw Error('OBJECT_METADATA_INVALID');
  // A ref alone is not an available object (for example after a failed disk restore).
  // Retry an overwrite race, but do not certify a missing or truncated document.
  let stat;try{stat=await fs.stat(path.join(this.directory,'blobs',data.blob));}
  catch(error){if(error.code==='ENOENT')return attempt<2?this.head(key,attempt+1):null;throw error;}
  if(!stat.isFile()||stat.size!==Number(data.size))return null;
  return this.object(data);
 }
 object(data){return {...data,uploaded:new Date(data.uploaded),httpEtag:'"'+data.etag+'"',writeHttpMetadata(headers){for(const [key,name] of Object.entries(headerNames))if(data.httpMetadata?.[key])headers.set(name,data.httpMetadata[key]);}};}
 async get(key,attempt=0){
  const metadata=await this.head(key);if(!metadata)return null;
  const target=path.join(this.directory,'blobs',metadata.blob);
  let bytes;try{bytes=await fs.readFile(target);}catch(e){if(e.code==='ENOENT'&&attempt<2)return this.get(key,attempt+1);throw e;}
  return {...metadata,body:Readable.toWeb(Readable.from([bytes])),bodyUsed:false,
   async arrayBuffer(){return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);},
   async text(){return bytes.toString('utf8');},async json(){return JSON.parse(bytes.toString('utf8'));}};
 }
 async put(key,value,options={}){
  keyOf(key);await this.init();
  const old=await this.head(key),blob=randomUUID(),file=path.join(this.directory,'blobs',blob);
  const digest=createHash('sha256');let size=0;
  const meter=new Transform({transform(chunk,_encoding,callback){size+=chunk.length;digest.update(chunk);callback(null,chunk);}});
  let input;
  if(value instanceof ReadableStream)input=Readable.fromWeb(value);
  else if(value instanceof Readable)input=value;
  else if(typeof value==='string'||Buffer.isBuffer(value)||ArrayBuffer.isView(value))input=Readable.from([value]);
  else if(value instanceof ArrayBuffer)input=Readable.from([Buffer.from(value)]);
  else throw Error('OBJECT_BODY_INVALID');
  const temporary=this.ref(key)+'.'+blob+'.tmp';
  try{
   await pipeline(input,meter,createWriteStream(file,{flags:'wx',mode:0o600}));
   const uploaded=options.importedUploaded?new Date(options.importedUploaded).toISOString():new Date().toISOString();
   const data={key,blob,size,etag:digest.digest('hex'),version:blob,uploaded,httpMetadata:options.httpMetadata||{},customMetadata:options.customMetadata||{}};
   // Metadata switch is atomic; readers see the previous or complete new object.
   await fs.writeFile(temporary,JSON.stringify(data),{mode:0o600});
   await fs.rename(temporary,this.ref(key));
   if(old)await fs.unlink(path.join(this.directory,'blobs',old.blob)).catch(e=>{if(e.code!=='ENOENT')throw e;});
   return this.object(data);
  }catch(e){await fs.unlink(temporary).catch(()=>{});if(!(await this.head(key))?.blob?.includes(blob))await fs.unlink(file).catch(()=>{});throw e;}
 }
 async delete(keys){for(const key of Array.isArray(keys)?keys:[keys]){const item=await this.head(key);if(!item)continue;await fs.unlink(this.ref(key));await fs.unlink(path.join(this.directory,'blobs',item.blob)).catch(e=>{if(e.code!=='ENOENT')throw e;});}}
 async list({prefix='',cursor,limit=1000,include=[]}={}){
  await this.init();limit=Math.max(1,Math.min(1000,limit));
  const after=cursor?Buffer.from(cursor,'base64url').toString('utf8'):'';
  const values=[];
  for(const name of await fs.readdir(path.join(this.directory,'refs'))){if(!/^[a-f0-9]{64}\.json$/.test(name))continue;const data=JSON.parse(await fs.readFile(path.join(this.directory,'refs',name),'utf8'));if(data.key.startsWith(prefix)&&data.key>after)values.push(data);}
  values.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);const truncated=values.length>limit;
  const objects=values.slice(0,limit).map(data=>{const result=this.object(data);if(!include.includes('customMetadata'))delete result.customMetadata;if(!include.includes('httpMetadata'))delete result.httpMetadata;return result;});
  return {objects,truncated,delimitedPrefixes:[],...(truncated?{cursor:Buffer.from(objects.at(-1).key).toString('base64url')}:{})};
 }
}
