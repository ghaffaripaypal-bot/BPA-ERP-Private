import {qcSourceOperationName,qcSourceProductCodes} from './qc-entry.mjs';

// Freeze the controlled in-process sections at report creation. The legacy
// 11 stapler mappings already have approved exact module names; the 40 new
// source references are separate operations for each exact product variant.
export function qcReportOperations(product,sources,templates){
 const names=new Set();
 for(const source of sources){
  const operation=qcSourceOperationName(source);
  if(operation&&qcSourceProductCodes(source).includes(product.code))names.add(operation);
 }
 for(const template of templates){
  if(template.stage==='in_process'&&template.productId===product.id
    &&template.governanceStatus==='Official Controlled Current'&&Number(template.ready)===1
    &&template.modulePattern&&template.modulePattern!=='*')names.add(template.modulePattern);
 }
 return [...names].sort((a,b)=>a.localeCompare(b,'fa'));
}

export function qcReportRemaining(required,links){
 const completed=new Set(links.map(row=>row.operationName));
 return required.filter(name=>!completed.has(name));
}
