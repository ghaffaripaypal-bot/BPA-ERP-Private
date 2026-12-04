import {isReadyProduct,readyCanonicalName} from './ready-product-identity.mjs';
import {RECORD_MODE_STATISTICS} from './production-record-mode.mjs';

export const READY_PACKAGING_STATISTICS_MODULE='بسته‌بندی';
export const FORCEPS_QC_STATISTICS_MODULE='کنترل کیفیت';
export const LABEL_ATTACHMENT_MODULE='چسباندن لیبل';
export const isLabelAttachmentModule=label=>['چسباندن لیبل','نصب لیبل محصول'].includes(readyCanonicalName(label));
const handlePackagingQc='کنترل کیفیت بسته‌بندی';
const handleProductCheck='چک محصول';
// BOM-HandleL.pdf rows 2–3 list Tyvek and blister. These observation
// categories carry counts only; physical packaging uses its own BOM and ledger.
const handlePackagingWaste=Object.freeze(['تایوک','بلیستر']);
const forcepsStatisticsActivities=[LABEL_ATTACHMENT_MODULE,FORCEPS_QC_STATISTICS_MODULE];
export const isReadyExtraActivity=label=>[handlePackagingQc,handleProductCheck,...forcepsStatisticsActivities].includes(label);
export const isReadyQualityActivity=label=>[handlePackagingQc,handleProductCheck,FORCEPS_QC_STATISTICS_MODULE].includes(label);
export const isForcepsStatisticsProduct=product=>['PA-BF-18','PA-BF-23'].includes(product?.code);
export const isQualityStatisticsPersonnel=person=>Boolean(person.isActive)&&[person.jobTitle,person.department].some(value=>/کنترلکیفیت/.test(String(value??'').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,'')));
export const isReadyPackagingStatisticsManager=user=>user?.id==='usr-milad-zamani';
export const managerReadyPackagingStatistics=(user,product)=>isReadyPackagingStatisticsManager(user)&&Boolean(readyPackagingStatisticsContext(product,RECORD_MODE_STATISTICS)?.routes.length);
// A labor/count observation for existing ready-product masters, never a
// manufacturing route, recipe, stock identity or physical packaging action.
export function readyPackagingStatisticsContext(product,recordMode){
 if(recordMode!==RECORD_MODE_STATISTICS||!isReadyProduct(product))return null;
 const labels=[READY_PACKAGING_STATISTICS_MODULE];
 const isHandle=product.code==='HPB-L';
 if(isForcepsStatisticsProduct(product))labels.push(...forcepsStatisticsActivities);
 else if(isHandle)labels.push(handlePackagingQc,handleProductCheck,LABEL_ATTACHMENT_MODULE);
 return {active:true,routes:(product.isActive??product.is_active)?labels.map(label=>({
  label,title:label,group:'packaging',parts:[],
  ...(isHandle&&label===READY_PACKAGING_STATISTICS_MODULE&&{wasteParts:[...handlePackagingWaste]}),
 })):[]};
}
