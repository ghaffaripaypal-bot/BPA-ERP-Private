const fail=()=>{throw Error('INJECTION_WEIGHT_INVALID');};
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');

// A manual entry has its own provenance. Its digest is of the canonical input,
// not a claimed workbook hash, and is stable across a retry after a lost reply.
export async function manualWeightManifest(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||input.mode!=='manual'||!['preview','apply'].includes(input.action))fail();
 const keys=new Set(['mode','action','operationId','partCode','moldCode','materialId','materialName','gramsPerPiece','effectiveDate','reason','note','previewHash','acknowledgeNotes']);
 if(Object.keys(input).some(k=>!keys.has(k))||input.action==='preview'&&(input.previewHash!==undefined||input.acknowledgeNotes!==undefined))fail();
 if(typeof input.operationId!=='string'||!/^IWM-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.operationId)||typeof input.partCode!=='string'||typeof input.moldCode!=='string'||typeof input.materialId!=='string'||!input.materialId.trim()||input.materialId.length>200||typeof input.materialName!=='string'||typeof input.gramsPerPiece!=='number'||typeof input.effectiveDate!=='string'||typeof input.reason!=='string'||input.note!==undefined&&typeof input.note!=='string')fail();
 const row={partCode:input.partCode.trim().toUpperCase(),moldCode:input.moldCode.trim().toUpperCase(),materialId:input.materialId.trim(),materialName:input.materialName.trim(),gramsPerPiece:input.gramsPerPiece,note:String(input.note||'').trim(),sourceSheet:'ثبت دستی',sourceRow:1};
 const content={kind:'manual',effectiveDate:input.effectiveDate,reason:input.reason.trim(),row};const sourceSha256=await digest(JSON.stringify(content));
 return {sourceType:'manual',operationId:input.operationId,sourceName:'ثبت دستی در سامانه',sourceSha256,effectiveDate:content.effectiveDate,reason:content.reason,rows:[row],previewHash:input.previewHash,acknowledgeNotes:input.acknowledgeNotes};
}
