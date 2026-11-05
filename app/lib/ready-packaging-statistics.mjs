import {isReadyProduct} from './ready-product-identity.mjs';
import {RECORD_MODE_STATISTICS} from './production-record-mode.mjs';

export const READY_PACKAGING_STATISTICS_MODULE='بسته‌بندی';
export const isReadyPackagingStatisticsManager=user=>user?.id==='usr-milad-zamani';
export const managerReadyPackagingStatistics=(user,product)=>isReadyPackagingStatisticsManager(user)&&Boolean(readyPackagingStatisticsContext(product,RECORD_MODE_STATISTICS)?.routes.length);
// A labor/count observation for existing ready-product masters, never a
// manufacturing route, recipe, stock identity or physical packaging action.
export function readyPackagingStatisticsContext(product,recordMode){
 if(recordMode!==RECORD_MODE_STATISTICS||!isReadyProduct(product))return null;
 return {active:true,routes:(product.isActive??product.is_active)?[{label:READY_PACKAGING_STATISTICS_MODULE,title:READY_PACKAGING_STATISTICS_MODULE,group:'packaging',parts:[]}]:[]};
}
