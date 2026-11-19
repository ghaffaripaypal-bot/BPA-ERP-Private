import {createHash} from 'node:crypto';

/** Read the actual archive, independently of its staging directory. */
export async function verifyManagerArchive({tar,file,expected}){
 const actual={},seen=new Set(),failures=[];
 await tar.t({file,strict:true,onentry:entry=>{
  const name=entry.path.replace(/^\.\//,''),valid=entry.type==='File'&&!entry.path.startsWith('/')&&!entry.path.includes('\\')&&!name.split('/').some(p=>!p||p==='.'||p==='..')&&!seen.has(name)&&Object.hasOwn(expected,name)&&Number.isSafeInteger(entry.size)&&entry.size>=0&&entry.size<=64*1024**2;
  if(!valid)failures.push('entry');seen.add(name);
  const hash=createHash('sha256');let bytes=0;
  entry.on('data',chunk=>{bytes+=chunk.length;hash.update(chunk);});
  entry.on('end',()=>{const digest=hash.digest('hex');if(bytes!==entry.size||expected[name]!==digest)failures.push('content');actual[name]=digest;});
 }});
 if(failures.length||Object.keys(actual).length!==Object.keys(expected).length||Object.keys(expected).some(n=>actual[n]!==expected[n]))throw Error('MANAGER_ARCHIVE_CONTENT_OR_MANIFEST');
 return {verified:true,files:Object.keys(actual).length};
}
