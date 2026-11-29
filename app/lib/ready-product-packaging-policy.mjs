import {safeBomAmount} from './bom-amount.mjs';
import {packagingMaterialKind,packagingUnit} from './packaging-consumption.mjs';
import {readyCanonicalName,isReadyAuthenticityLine} from './ready-product-identity.mjs';
export const READY_BOM_VERSION='selected-ready-bom-v2';
// Historical marker only; committed replay never recalculates a recipe.
export const READY_PACKING_VERSION='owner-ready-packing-14050802-v1';
export const readyProducts=Object.freeze([
 {code:'HPB-L',name:'هندل کارتریج استپلر سایز لارج',bulkCodes:['EHL001'],outputCode:'HPB-L',modules:[]},
 {code:'PA-BF-18',name:'فورسپس سایز ۱۸',bulkCodes:['PA-BF-18'],outputCode:'PA-BF-18',modules:[]},
 // Owner supplied this official code; preserve the existing legacy catalog ID
 // instead of creating a duplicate or adopting the unused EFC02 definition.
 {code:'PA-BF-23',name:'فورسپس سایز ۲۳',bulkCodes:['PA-BF-23','ITM-E72434FC'],outputCode:'PA-BF-23',outputCodes:['PA-BF-23','ITM-E72434FC'],legacyCatalogId:'CAT-FD96CD1D-2',modules:[]},
].map(p=>Object.freeze(p)));
export function uniqueReadyProductCatalog(rows,codes,legacyId){
 const found=rows.filter(row=>codes.includes(legacyId?String(row.code).toUpperCase():row.code));
 if(found.length!==1||!found[0].is_active||!codes.includes(found[0].code))return null;
 if(found[0].code==='ITM-E72434FC'&&found[0].id!==legacyId)return null;
 return found[0];
}
const integer=n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
export function readyBomPlan(code,count,bom,catalogItems=[]){
 const product=readyProducts.find(p=>p.code===code);
 if(!product||!integer(count)||!count)throw Error('محصول و تعداد صحیح بسته‌بندی را انتخاب کنید.');
 if(!bom?.id||!Number.isSafeInteger(bom.revisionNo)||bom.revisionNo<1||bom.productCode!==code||!bom.productActive||bom.status!=='active')throw Error('نسخهٔ فعال و منطبق BOM همین محصول را انتخاب کنید.');
 if(!Array.isArray(bom.lines)||!bom.lines.length)throw Error('BOM بسته‌بندی کامل نیست؛ ردیف‌های واقعی را در محصولات و BOM تکمیل کنید.');
 const lines=[],nonInventoryLines=[],sourceLines=[],ids=new Set();let boxes=0,cartons=0;
 for(const rawLine of bom.lines){
  if(!rawLine.id||ids.has(rawLine.id))throw Error('شناسهٔ ردیف BOM معتبر و یکتا نیست.');ids.add(rawLine.id);
  const name=readyCanonicalName(rawLine.itemName),auth=isReadyAuthenticityLine(code,rawLine);
  const catalog=catalogItems.find(c=>c.id===rawLine.catalogItemId);
  if(/اصالت/.test(name+' '+readyCanonicalName(catalog?.name))&&(rawLine.catalogItemId||String(rawLine.itemCode||'').trim()))throw Error('برچسب اصالت هندل و فورسپس غیرانباری است؛ اتصال به کد اصالت محصول دیگر مجاز نیست.');
  // The frozen Forceps23 input line may retain the former code of this same stock identity.
  const renamedForcepsInput=product.legacyCatalogId&&catalog?.id===product.legacyCatalogId
   &&catalog.id===bom.bulkCatalogItemId&&catalog.code===product.code&&rawLine.itemCode==='ITM-E72434FC'
   &&catalogItems.filter(c=>product.bulkCodes.includes(String(c.code).toUpperCase())).length===1;
  if(!auth&&(!catalog||!catalog.isActive||catalogItems.filter(c=>c.code===catalog.code).length!==1||(!renamedForcepsInput&&rawLine.itemCode!==catalog.code)||rawLine.itemName!==catalog.name))throw Error(`نگاشت ردیف «${rawLine.itemName}» به کالای فعال و یکتای انبار کامل نیست؛ محصولات و BOM را اصلاح کنید.`);
  const parsed=safeBomAmount({...rawLine,bomRevisionId:bom.id,productCode:code},auth?[]:catalogItems),unit=auth?'عدد':catalog.baseUnit;
  if(!parsed.valid||!Number.isFinite(parsed.amount)||parsed.amount<=0||auth&&packagingUnit(rawLine.unit)!=='عدد')throw Error(`مقدار یا واحد BOM ردیف «${rawLine.itemName}» معتبر نیست: ${parsed.reason||'مقدار باید مثبت و واحد تأییدشده باشد.'}`);
  if(!auth&&catalog.id===bom.bulkCatalogItemId){
   if(parsed.amount!==1||unit!=='عدد'||sourceLines.length)throw Error('ردیف محصول آماده در BOM باید دقیقاً یک محصول ورودی برای یک محصول بسته‌بندی باشد؛ مغایرت مرجع را اصلاح کنید.');
   sourceLines.push({...rawLine,quantity:count,amountPerProduct:parsed.amount,rawLine});continue;
  }
  const discrete=['عدد','جعبه','کارتن','بسته'].includes(packagingUnit(unit));
  if(!discrete&&!['رول','متر','سانتیمتر','کیلوگرم','گرم','لیتر','میلیلیتر'].includes(packagingUnit(unit)))throw Error(`واحد پایهٔ «${rawLine.itemName}» برای مصرف خودکار تأیید نشده است.`);
  // Inventory stores six decimals. Round each purpose before shared-stock aggregation.
  const scale=discrete?1:1e6,raw=parsed.amount*count*scale,quantity=Math.ceil(raw-Number.EPSILON*Math.max(1,Math.abs(raw))*4)/scale;
  if(!Number.isFinite(quantity)||!Number.isSafeInteger(Math.round(quantity*1e6)))throw Error('مقدار مصرف BOM از محدودهٔ مجاز بیشتر است.');
  const line={notes:rawLine.notes||'',id:rawLine.id,bomLineId:rawLine.id,code:catalog?.code||'',name:rawLine.itemName,itemName:rawLine.itemName,catalogItemId:catalog?.id||'',unit,quantity,amountPerProduct:parsed.amount,conversion:parsed.conversion||null,amountApproval:parsed.amountApproval||null,rawLine};
  if(auth){nonInventoryLines.push(line);continue;}
  lines.push(line);const kind=packagingMaterialKind(line);if(discrete&&kind==='box')boxes+=quantity;if(discrete&&kind==='carton')cartons+=quantity;
 }
 if(!lines.length)throw Error('BOM بسته‌بندی باید ردیف مصرفی انباری معتبر داشته باشد.');
 return{product,ruleVersion:READY_BOM_VERSION,bomRevisionId:bom.id,bomRevisionNo:bom.revisionNo,count,boxes,cartons,lines,sourceLines,nonInventoryLines,authenticityLabelCount:nonInventoryLines.reduce((s,l)=>s+l.quantity,0)};
}
