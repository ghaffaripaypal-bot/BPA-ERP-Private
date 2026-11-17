// Use SheetJS's ESM entry so the host's ESM route bundle does not emit an
// unsupported dynamic require of Node built-ins during application startup.
import * as XLSX from 'xlsx/xlsx.mjs';
import {weightManifestFromWorkbook} from './injection-weight-workbook.mjs';

const invalid=()=>{throw Error('INJECTION_WEIGHT_INVALID');};
const maxBytes=1_000_000,maxInflated=8_000_000,maxEntry=4_000_000;
function bytesFromBase64(value){
 if(typeof value!=='string'||!value||value.length>Math.ceil(maxBytes/3)*4||value.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))invalid();
 let raw;try{raw=atob(value);}catch{invalid();}
 if(raw.length>maxBytes||btoa(raw)!==value)invalid();return Uint8Array.from(raw,c=>c.charCodeAt(0));
}

// Read the ZIP central directory before XLSX expands it. Reject ZIP64,
// encryption, duplicate/path-traversal entries and oversized inflated data.
export async function validateWeightWorkbookZip(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<22||bytes.length>maxBytes)invalid();
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
 let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){end=i;break;}
 if(end<0||u16(end+4)!==0||u16(end+6)!==0||u16(end+8)!==u16(end+10))invalid();
 const count=u16(end+10),size=u32(end+12),offset=u32(end+16);
 if(!count||count>128||offset+size!==end||offset>bytes.length||size>1_000_000)invalid();
 const decoder=new TextDecoder('utf-8',{fatal:true}),seen=new Set(),spans=[];let at=offset,total=0;
 for(let i=0;i<count;i++){
  if(at+46>end||u32(at)!==0x02014b50)invalid();
  const flags=u16(at+8),method=u16(at+10),compressed=u32(at+20),inflated=u32(at+24),nameLen=u16(at+28),extraLen=u16(at+30),commentLen=u16(at+32),disk=u16(at+34),local=u32(at+42),next=at+46+nameLen+extraLen+commentLen;
  if(flags&0x2041||![0,8].includes(method)||disk!==0||compressed===0xffffffff||inflated===0xffffffff||local===0xffffffff||!nameLen||next>end||inflated>maxEntry||(!compressed&&inflated))invalid();
  let name;try{name=decoder.decode(bytes.subarray(at+46,at+46+nameLen));}catch{invalid();}
  const parts=name.replaceAll('\\','/').split('/'),key=name.toLowerCase();
  if(name.includes('\0')||name.startsWith('/')||name.startsWith('\\')||/^[A-Za-z]:/.test(name)||parts.includes('..')||seen.has(key))invalid();seen.add(key);
  if(local+30>offset||u32(local)!==0x04034b50)invalid();
  const localName=u16(local+26),localExtra=u16(local+28),dataStart=local+30+localName+localExtra;
  let dataEnd=dataStart+compressed;
  if(dataEnd>offset||localName!==nameLen||u16(local+6)!==flags||u16(local+8)!==method)invalid();
  if(flags&8){
   if(dataEnd+12>offset)invalid();if(u32(dataEnd)===0x08074b50)dataEnd+=4;
   if(dataEnd+12>offset||u32(dataEnd)!==u32(at+16)||u32(dataEnd+4)!==compressed||u32(dataEnd+8)!==inflated)invalid();dataEnd+=12;
  }else if(u32(local+14)!==u32(at+16)||u32(local+18)!==compressed||u32(local+22)!==inflated)invalid();
  if(spans.some(([a,b])=>local<b&&dataEnd>a))invalid();
  for(let n=0;n<nameLen;n++)if(bytes[local+30+n]!==bytes[at+46+n])invalid();
  spans.push([local,dataEnd]);
  if(method===0){if(compressed!==inflated)invalid();}else{
   let stream;try{stream=new Blob([bytes.subarray(dataStart,dataStart+compressed)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));}catch{invalid();}
   let length=0;const reader=stream.getReader();try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>maxEntry||length>inflated){await reader.cancel();invalid();}}}catch{invalid();}
   if(length!==inflated)invalid();
  }
  total+=inflated;if(total>maxInflated)invalid();at=next;
 }
 if(at!==end||!seen.has('[content_types].xml')||!seen.has('xl/workbook.xml'))invalid();
}
export async function weightManifestFromFile(input){
 if(!input||typeof input!=='object'||Array.isArray(input))invalid();
 const allowed=new Set(['action','sourceName','workbookBase64','effectiveDate','reason','previewHash','acknowledgeNotes']);
 if(Object.keys(input).some(key=>!allowed.has(key))||!['preview','apply'].includes(input.action))invalid();
 if(input.action==='preview'&&(input.previewHash!==undefined||input.acknowledgeNotes!==undefined))invalid();
 const bytes=bytesFromBase64(input.workbookBase64);await validateWeightWorkbookZip(bytes);
 const sourceSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 let workbook;try{workbook=XLSX.read(bytes,{type:'array',cellFormula:true});}catch{invalid();}
 let manifest;try{manifest=weightManifestFromWorkbook(workbook,{operationId:'IWS-'+sourceSha256,sourceName:input.sourceName,sourceSha256,effectiveDate:input.effectiveDate,reason:input.reason});}catch{invalid();}
 return {...manifest,previewHash:input.previewHash,acknowledgeNotes:input.acknowledgeNotes};
}
