import {isReadyProduct} from './ready-product-identity.mjs';
import {RECORD_MODE_STATISTICS} from './production-record-mode.mjs';

export const READY_PACKAGING_STATISTICS_MODULE='بسته‌بندی';
export const FORCEPS_QC_STATISTICS_MODULE='کنترل کیفیت';
const handlePackagingQc='کنترل کیفیت بسته‌بندی';
const forcepsStatisticsActivities=['چسباندن لیبل',FORCEPS_QC_STATISTICS_MODULE];
export const isReadyExtraActivity=label=>label===handlePackagingQc||forcepsStatisticsActivities.includes(label);
export const isReadyQualityActivity=label=>label===handlePackagingQc||label===FORCEPS_QC_STATISTICS_MODULE;
export const isForcepsStatisticsProduct=product=>['PA-BF-18','PA-BF-23'].includes(product?.code);
export const isQualityStatisticsPersonnel=person=>Boolean(person.isActive)&&[person.jobTitle,person.department].some(value=>/کنترلکیفیت/.test(String(value??'').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,'')));
export const isReadyPackagingStatisticsManager=user=>user?.id==='usr-milad-zamani';
export const managerReadyPackagingStatistics=(user,product)=>isReadyPackagingStatisticsManager(user)&&Boolean(readyPackagingStatisticsContext(product,RECORD_MODE_STATISTICS)?.routes.length);
// A labor/count observation for existing ready-product masters, never a
// manufacturing route, recipe, stock identity or physical packaging action.
export function readyPackagingStatisticsContext(product,recordMode){
 if(recordMode!==RECORD_MODE_STATISTICS||!isReadyProduct(product))return null;
 const labels=[READY_PACKAGING_STATISTICS_MODULE];
 if(isForcepsStatisticsProduct(product))labels.push(...forcepsStatisticsActivities);
 else if(product.code==='HPB-L')labels.push(handlePackagingQc,'چسباندن لیبل');
 return {active:true,routes:(product.isActive??product.is_active)?labels.map(label=>({label,title:label,group:'packaging',parts:[]})):[]};
}
