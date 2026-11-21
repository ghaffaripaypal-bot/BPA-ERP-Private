export type CountDraft=Record<string,{actualQty:string;notes:string}>;
export type CountLine={id:string;countId:string;itemName:string;unit:string;lotNumber:string;systemQty:number;actualQty:number|null;notes:string;warehouseId?:string;catalogItemId?:string;catalogCode?:string;catalogName?:string};
export type CountGroup<T extends CountLine>={key:string;name:string;catalogItemId:string;catalogCode:string;warehouseId:string;unit:string;lines:T[];lots:string[];systemQty:number|null;actualQty:number|null;varianceQty:number|null;counted:number};
export const inventoryCountLineSelect:string;
export function groupInventoryCountLines<T extends CountLine>(lines:T[],draft?:CountDraft,warehouseId?:string):CountGroup<T>[];
export function formatVarianceQuantityByUnit(lines:ReadonlyArray<object>,direction:'increase'|'decrease',formatNumber:(value:number)=>string):string;
export function zeroInventoryCountDraft<T extends Pick<CountLine,'id'|'notes'>>(lines:T[],draft?:CountDraft):CountDraft;
