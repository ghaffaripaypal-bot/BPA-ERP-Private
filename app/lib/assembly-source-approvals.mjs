import {resolveApprovedAssemblyUnit} from './bom-unit-approvals.mjs';

// Exact source identities from کلیپس07.05.xlsx, reconciled against the existing
// AnbarOnline masters and owner answers on 1405/08/01. No fuzzy name matching,
// stock creation, or rewrite of the immutable assembly reference is performed.
export const assemblySourceApprovals=Object.freeze([
 Object.freeze({key:'clips:لیبل محصول',family:'clips',name:'لیبل محصول',code:'EL022',source:'تطبیق لیبل محصول کلیپس با کد موجود EL022؛ فایل مرجع و تأیید مدیر ۱۴۰۵/۰۸/۰۱'}),
 Object.freeze({key:'clips:چسب',family:'clips',name:'چسب',code:'EC013',source:'تطبیق چسب کلیپس با کد موجود ec013؛ فایل مرجع و تأیید مدیر ۱۴۰۵/۰۸/۰۱'}),
 Object.freeze({key:'stapler:پین پرچ کارتریج',family:'stapler',name:'پین پرچ کارتریج',code:'ES018',source:'تأیید مدیر ۱۴۰۵/۰۸/۰۱؛ پین پرچ کارتریج همان پرچ بغل است؛ مصرف مستقل دو عدد در مرحلهٔ نهایی'}),
]);
export function resolveApprovedAssemblyIdentity(entity,catalogItems){
 let resolved=entity,catalog=catalogItems.find(c=>c.id===entity.catalog_id);
 if(entity.kind==='raw'&&entity.stock_status==='unit_or_code_missing'&&!entity.catalog_id&&!entity.catalog_code){
  const approval=assemblySourceApprovals.find(a=>a.key===entity.entity_key&&a.family===entity.family&&a.name===entity.name);
  const matches=approval?catalogItems.filter(c=>c.is_active&&String(c.code).toUpperCase()===approval.code):[];
  if(matches.length===1){catalog=matches[0];resolved={...entity,catalog_id:catalog.id,catalog_code:catalog.code,identityApproval:approval,...(catalog.base_unit==='عدد'?{unit:'عدد',stock_status:'linked'}:{})};}
 }
 return resolveApprovedAssemblyUnit(resolved,catalog);
}
