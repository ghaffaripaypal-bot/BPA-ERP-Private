import {safeBomAmount} from './bom-amount.mjs';

export class PackagingInputError extends Error {}
export const packagingUnit=value=>String(value||'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\s|\u200c/g,'').toLowerCase();
export function packagingMaterialKind(line){
 const name=String(line.itemName||'');
 if(/لیبل|برچسب|label/i.test(name))return '';
 if(/کارتن|carton/i.test(name))return 'carton';
 if(/جعبه|box/i.test(name))return 'box';
 return '';
}
/** BOM quantities are per one finished product, including explicit fractions.
 * Discrete stock consumes whole containers; continuous stock rounds UP to the
 * inventory precision (0.001), never silently underconsuming a real BOM amount.
 * @param {Array<{id:string,itemName:string,quantity:unknown,unit:string}>} lines
 * @param {number} packedQty
 */
export function calculatePackagingConsumption(lines,packedQty){
 if(!Number.isSafeInteger(packedQty)||packedQty<0)throw new PackagingInputError('تعداد بسته‌بندی باید عدد صحیح نامنفی باشد.');
 /** @type {Record<string,number>} */
 const quantities={};let boxConsumedQty=0,cartonConsumedQty=0;
 for(const line of lines){
  const kind=packagingMaterialKind(line);if(!kind)continue;
  const parsed=safeBomAmount(line),unit=packagingUnit(line.unit);
  if(!parsed.valid||!Number.isFinite(parsed.amount)||parsed.amount<=0)throw new PackagingInputError(`ضریب واقعی BOM قلم «${line.itemName}» معتبر نیست: ${parsed.reason||'مقدار باید بیشتر از صفر باشد.'}`);
  const discrete=['عدد','جعبه','کارتن','بسته'].includes(unit);
  if(!discrete&&!['متر','سانتیمتر','کیلوگرم','گرم','لیتر','میلیلیتر'].includes(unit))throw new PackagingInputError(`واحد BOM قلم «${line.itemName}» برای مصرف خودکار تأیید نشده است: ${line.unit||'نامشخص'}.`);
  const raw=parsed.amount*packedQty,scale=discrete?1:1000;
  const quantity=Math.ceil(raw*scale-Number.EPSILON*Math.max(1,raw*scale)*4)/scale;
  if(!Number.isFinite(quantity)||quantity>Number.MAX_SAFE_INTEGER)throw new PackagingInputError(`مقدار مصرف «${line.itemName}» از محدوده مجاز بیشتر است.`);
  quantities[line.id]=quantity;
  // Counts shown as box/carton only make sense for discrete inventory units.
  if(kind==='box')boxConsumedQty+=quantity;else cartonConsumedQty+=quantity;
 }
 return {quantities,boxConsumedQty,cartonConsumedQty};
}
