import fs from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import path from 'node:path';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const hash=value=>createHash('sha256').update(value).digest('hex');
const keyOf=value=>{if(typeof value!=='string'||!value||Buffer.byteLength(value)>1024||value.includes('\0'))throw Error('OBJECT_KEY_INVALID');return value;};
const headerNames={contentType:'Content-Type',contentDisposition:'Content-Disposition',contentLanguage:'Content-Language',contentEncoding:'Content-Encoding',cacheControl:'Cache-Control',cacheExpiry:'Expires'};
export class FileBucket {
 constructor(directory){this.directory=path.resolve(directory);}
 // The standalone Node host has no Workers per-request subrequest budget.
 get rateLeaseAttemptLimit(){return 60;}
 ref(key){return path.join(this.directory,'refs',hash(keyOf(key))+'.json');}
 async init(){await fs.mkdir(path.join(this.directory,'refs'),{recursive:true});await fs.mkdir(path.join(this.directory,'blobs'),{recursive:true});}
 async lock(key){
  const target=this.ref(key)+'.lock',deadline=performance.now()+10_000;
  // mkdir is exclusive across instances and OS processes on the private volume.
  // Never steal an aged lock: a paused writer could still commit its old ref.
  // A crashed holder leaves this key fail-closed until explicit maintenance.
  for(;;){
   try{await fs.mkdir(target,{mode:0o700});return ()=>fs.rmdir(target);}
   catch(error){if(error.code!=='EEXIST'&&!(process.platform==='win32'&&error.code==='EPERM'))throw error;}
   if(performance.now()>=deadline)throw Error('OBJECT_LOCK_TIMEOUT');
   await delay(5+Math.floor(Math.random()*16));
  }
 }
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
 get supportsStreamingUploads(){return true;}
 async openBody(key,attempt=0){
  const metadata=await this.head(key);if(!metadata)return null;
  let handle;
  try{handle=await fs.open(path.join(this.directory,'blobs',metadata.blob),'r');}
  catch(error){if(error.code==='ENOENT'&&attempt<2)return this.openBody(key,attempt+1);throw error;}
  return {...metadata,body:Readable.toWeb(handle.createReadStream())};
 }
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
  const unlock=await this.lock(key);
  try{return await this.putLocked(key,value,options);}finally{await unlock();}
 }
 async putLocked(key,value,options){
  const old=await this.head(key),blob=randomUUID(),file=path.join(this.directory,'blobs',blob);
  const condition=options.onlyIf;
  if(condition){
   // Fail closed for conditions this filesystem adapter does not implement.
   if(typeof condition!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(condition))||Object.keys(condition).some(name=>!['etagMatches','etagDoesNotMatch'].includes(name)))throw Error('OBJECT_CONDITION_UNSUPPORTED');
   const matches=etag=>etag==='*'?!!old:!!old&&old.etag===etag.replace(/^"|"$/g,'');
   if(condition.etagMatches!==undefined&&!matches(condition.etagMatches))return null;
   if(condition.etagDoesNotMatch!==undefined&&matches(condition.etagDoesNotMatch))return null;
  }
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
 async delete(keys){await this.init();for(const key of Array.isArray(keys)?keys:[keys]){const unlock=await this.lock(key);try{const item=await this.head(key);if(!item)continue;await fs.unlink(this.ref(key));await fs.unlink(path.join(this.directory,'blobs',item.blob)).catch(e=>{if(e.code!=='ENOENT')throw e;});}finally{await unlock();}}}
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
