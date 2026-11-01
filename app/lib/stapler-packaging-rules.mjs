import {packagingMaterialKind,PackagingInputError,packagingUnit} from './packaging-consumption.mjs';
import {safeBomAmount} from './bom-amount.mjs';

// Owner-confirmed 2026-10-22: BOTH existing C/AZ boxes hold six products;
// twenty boxes per carton means 120 products per carton. These are alternative
// stock identities for ONE box requirement, never two cumulative BOM lines.
export const STAPLER_PACKAGING_RULE_SOURCE='owner-approved-stapler-20261022';
export const STAPLER_BOX_CATALOG_IDS=['CAT-CDE0D828-B','CAT-FE5713E0-B'];
export const STAPLER_CARTON_CATALOG_ID='CAT-23C332BC-A';

/** @typedef {{id:string,section:string,itemName:string,itemCode:string,catalogItemId:string,quantity:string,unit:string,allowedCatalogIds?:string[],ruleSource?:string,virtual?:boolean}} PackagingRequirement */
/** Read-only requirements overlay: original master BOMs and their historical
 * references remain intact. Existing real container lines stay authoritative.
 * The server resolves productCode from the source BOM's actual Product Master.
 * @param {{productCode?:string}} source
 * @param {PackagingRequirement[]} bomLines
 * @returns {PackagingRequirement[]}
 */
export function withStaplerPackagingRequirements(source,bomLines){
 const lines=[...bomLines];
 if(source?.productCode!=='STP-60P')return lines;
 for(const [kind,approved] of [['box',1/6],['carton',1/120]]){
  const real=lines.filter(line=>packagingMaterialKind(line)===kind),label=kind==='box'?'جعبه':'کارتن';
  if(real.length>1)throw new PackagingInputError(`در BOM استپلر بیش از یک ردیف ${label} وجود دارد؛ برای جلوگیری از مصرف هم‌زمان انواع مختلف، ابتدا تخصیص آن اصلاح شود.`);
  if(real.length){const parsed=safeBomAmount(real[0]);if(!parsed.valid||packagingUnit(real[0].unit)!=='عدد'||Math.abs(parsed.amount-Number(approved))>1e-12)throw new PackagingInputError(`ضریب ${label} در BOM استپلر با تأیید مالک (6 محصول در جعبه و 120 محصول در کارتن) سازگار نیست؛ ابتدا BOM بررسی شود.`);}
 }
 if(!lines.some(line=>packagingMaterialKind(line)==='box'))lines.push({id:'STP-PACK-BOX-6',section:'بسته‌بندی',itemName:'جعبه استپلر',itemCode:'',catalogItemId:'',quantity:'1/6',unit:'عدد',allowedCatalogIds:[...STAPLER_BOX_CATALOG_IDS],ruleSource:STAPLER_PACKAGING_RULE_SOURCE,virtual:true});
 if(!lines.some(line=>packagingMaterialKind(line)==='carton'))lines.push({id:'STP-PACK-CARTON-120',section:'بسته‌بندی',itemName:'کارتن مادر استپلر',itemCode:'',catalogItemId:'',quantity:'1/120',unit:'عدد',allowedCatalogIds:[STAPLER_CARTON_CATALOG_ID],ruleSource:STAPLER_PACKAGING_RULE_SOURCE,virtual:true});
 return lines;
}
