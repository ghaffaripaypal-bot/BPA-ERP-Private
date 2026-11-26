import {resolveApprovedAssemblyUnit} from './bom-unit-approvals.mjs';

// Exact source identities from کلیپس07.05.xlsx, reconciled against the existing
// AnbarOnline masters and owner answers on 1405/08/01. No fuzzy name matching,
// stock creation, or rewrite of the immutable assembly reference is performed.
export const assemblySourceApprovals=Object.freeze([
 Object.freeze({key:'clips:لیبل محصول',family:'clips',name:'لیبل محصول',code:'EL022',source:'تطبیق لیبل محصول کلیپس با کد موجود EL022؛ فایل مرجع و تأیید مدیر ۱۴۰۵/۰۸/۰۱'}),
 Object.freeze({key:'clips:چسب',family:'clips',name:'چسب',code:'EC013',source:'تطبیق چسب کلیپس با کد موجود ec013؛ فایل مرجع و تأیید مدیر ۱۴۰۵/۰۸/۰۱'}),
 Object.freeze({key:'stapler:پین پرچ کارتریج',family:'stapler',name:'پین پرچ کارتریج',code:'ES018',source:'تأیید مدیر ۱۴۰۵/۰۸/۰۱؛ پین پرچ کارتریج همان پرچ بغل است؛ مصرف مستقل دو عدد در مرحلهٔ نهایی'}),
]);
export function sideRivetShortageNote(family, sourceStage) {
 if (family !== 'stapler' || sourceStage !== 'پرچ بغل') return '';
 return ' برای این ردیف، خروجی ثبت‌شدهٔ مرحلهٔ «پرچ بغل» لازم است. پین خام ES018 مصرف جداگانه دارد. ماندهٔ خام و نیمه‌ساخته را در ریز گردش انبار بررسی کنید.';
}
// Owner answers identify these two otherwise unlinked legacy inputs only in
// the named operations. They do not override a future explicit recipe link.
export const longBottomSpringParents=Object.freeze(['trocar:ماندرن پلی کربنات سایز 5','trocar:ماندرن استیل سایز 5']);
export const contextualAssemblySourceApprovals=Object.freeze([
 Object.freeze({key:'trocar:سیلیکون کانولا',family:'trocar',name:'سیلیکون کانولا',code:'ET034',parents:Object.freeze(['trocar:پرس کانولا سایز 10']),source:'تأیید مالک در گفت‌وگوی جاری ۱۴۰۵/۰۸/۱۲: «بله، همان ET034 است»؛ سیلیکون کانولا در پرس کانولا ۱۰ همان سیلیکون ۱۰–۱۲ (ولو ۱) است'}),
 Object.freeze({key:'trocar:فنر کف کوتاه',family:'trocar',name:'فنر کف کوتاه',code:'ET020',parents:Object.freeze(['trocar:ماندرن سایز 10','trocar:ماندرن استیل سایز 10','trocar:ماندرن سایز 12','trocar:ماندرن استیل سایز 12']),source:'تأیید مالک در گفت‌وگوی جاری ۱۴۰۵/۰۸/۱۲: «بله، همان ET020 است»؛ فنر کف کوتاه در ماژول ۲ همان فنر وسط سایز ۵–۱۰–۱۲ است'}),
 Object.freeze({key:'trocar:فنر کف بلند',family:'trocar',name:'فنر کف بلند',code:'ET020',parents:longBottomSpringParents,source:'تأیید مالک: فنر کف بلند ماندرن سایز ۵، پلی‌کربنات (۱۴۰۵/۰۸/۱۸) و استیل (۱۴۰۵/۰۹/۰۱، ردیف ۲۷)، یک عدد ET020 است'}),
]);
const mandrelSpringParents=Object.freeze(['trocar:ماندرن پلی کربنات سایز 5','trocar:ماندرن استیل سایز 5','trocar:ماندرن سایز 10','trocar:ماندرن استیل سایز 10','trocar:ماندرن سایز 12','trocar:ماندرن استیل سایز 12']);
export function resolveApprovedAssemblyIdentity(entity,catalogItems,{parentKey,legacyRevision=false}={}){
 let resolved=entity,catalog=catalogItems.find(c=>c.id===entity.catalog_id);
 const bladeParents=['trocar:پیش تولید ماژول 1 سایز 5','trocar:پیش تولید ماژول 1 استیل سایز 5','trocar:مونتاژ تیغ و شفت پلی کربنات سایز 5','trocar:مونتاژ تیغ و شفت استیل سایز 5'];
 if(!legacyRevision&&bladeParents.includes(parentKey)&&entity.entity_key==='trocar:تیغ سایز 5'&&entity.family==='trocar'&&entity.kind==='raw'&&entity.name==='تیغ سایز 5'&&((!entity.catalog_id&&!entity.catalog_code)||entity.catalog_code==='ITM-FE8B5A0C')){
  const matches=catalogItems.filter(c=>c.is_active&&String(c.code).toUpperCase()==='ET001');
  if((!entity.unit||entity.unit==='عدد')&&matches.length===1&&matches[0].base_unit==='عدد'){
   catalog=matches[0];resolved={...entity,catalog_id:catalog.id,catalog_code:catalog.code,unit:'عدد',stock_status:'linked',ownerBladeApproval:true,ownerBladeRequired:true,identityApproval:{source:'تأیید میلاد ۱۴۰۵/۰۸/۲۷: تیغ مصرفی سایز ۵ کد ET001 است'}};
  }else return {...entity,stock_status:'unit_or_code_missing',ownerBladeRequired:true};
 }
 // Owner confirmed the key spring for these exact mandrel stages. Preserve
 // explicitly identified future recipes and old revisions without a marker.
 if(!legacyRevision&&mandrelSpringParents.includes(parentKey)&&entity.entity_key==='trocar:فنر کلید'&&entity.family==='trocar'&&entity.kind==='raw'&&entity.name==='فنر کلید'&&((!entity.catalog_id&&!entity.catalog_code)||entity.catalog_code==='ITM-55B210CF')){
  if(entity.unit&&entity.unit!=='عدد')return {...entity,stock_status:'unit_or_code_missing',ownerSpringRequired:true};
  const matches=catalogItems.filter(c=>c.is_active&&String(c.code).toUpperCase()==='ET022');
  if(matches.length===1&&matches[0].base_unit==='عدد'){catalog=matches[0];resolved={...entity,catalog_id:catalog.id,catalog_code:catalog.code,unit:'عدد',stock_status:'linked',ownerSpringApproval:true,ownerSpringRequired:true,identityApproval:{source:'تأیید میلاد ۱۴۰۵/۰۸/۱۸: فنر کلید ماندرن سایز ۵، ۱۰ و ۱۲ همان ET022 است'}};}
  else return {...entity,stock_status:'unit_or_code_missing',ownerSpringRequired:true};
 }
 if(!legacyRevision&&longBottomSpringParents.includes(parentKey)&&entity.entity_key==='trocar:فنر کف بلند'&&entity.family==='trocar'&&entity.kind==='raw'&&entity.name==='فنر کف بلند'&&!entity.catalog_id&&!entity.catalog_code&&entity.unit&&entity.unit!=='عدد')return {...entity,stock_status:'unit_or_code_missing',ownerSpringRequired:true};
 // The owner identified the actual one-piece valve on 1405/08/03. This
 // correction applies to this legacy recipe only, never its separate opening
 // ledger or the global product master.
 if(entity.entity_key==='trocar:سیلیکون یک تکه'&&entity.family==='trocar'&&entity.kind==='raw'&&entity.name==='سیلیکون یک تکه'
   &&entity.catalog_id==='CAT-353BFB88-F'&&entity.catalog_code==='ET078'&&catalog?.code==='ET078'){
  const matches=catalogItems.filter(c=>c.is_active&&c.code==='ET049'&&c.base_unit==='عدد');
  if(matches.length===1){catalog=matches[0];resolved={...entity,catalog_id:catalog.id,catalog_code:catalog.code,unit:'عدد',stock_status:'linked',
   identityApproval:{source:'تأیید مدیر ۱۴۰۵/۰۸/۰۳؛ قطعه مصرفی پرس ولو یک‌تکه، سیلیکون یک‌تکه کامل مشکی سایز ۱۰–۱۲ با کد ET049 است'}};}
  else resolved={...entity,stock_status:'unit_or_code_missing'};
 }
 if(resolved===entity&&entity.kind==='raw'&&entity.stock_status==='unit_or_code_missing'&&!entity.catalog_id&&!entity.catalog_code){
  const approval=assemblySourceApprovals.find(a=>a.key===entity.entity_key&&a.family===entity.family&&a.name===entity.name);
  const matches=approval?catalogItems.filter(c=>c.is_active&&String(c.code).toUpperCase()===approval.code):[];
  if(matches.length===1){catalog=matches[0];resolved={...entity,catalog_id:catalog.id,catalog_code:catalog.code,identityApproval:approval,...(catalog.base_unit==='عدد'?{unit:'عدد',stock_status:'linked'}:{})};}
  if(!approval&&(!entity.unit||entity.unit==='عدد')){
   const contextual=contextualAssemblySourceApprovals.find(a=>a.key===entity.entity_key&&a.family===entity.family&&a.name===entity.name&&a.parents.includes(parentKey)&&!(legacyRevision&&a.key==='trocar:فنر کف بلند'));
   const candidates=contextual?catalogItems.filter(c=>c.is_active&&String(c.code).toUpperCase()===contextual.code):[];
   if(candidates.length===1&&candidates[0].base_unit==='عدد'){catalog=candidates[0];resolved={...entity,catalog_id:catalog.id,catalog_code:catalog.code,unit:'عدد',stock_status:'linked',identityApproval:contextual,...(contextual.key==='trocar:فنر کف بلند'?{ownerSpringApproval:true}:{})};}
   else if(contextual?.key==='trocar:فنر کف بلند')return {...entity,ownerSpringRequired:true};
  }
 }
 return resolveApprovedAssemblyUnit(resolved,catalog);
}
