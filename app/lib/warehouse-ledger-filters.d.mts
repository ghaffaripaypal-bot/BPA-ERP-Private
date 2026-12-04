export type WarehouseLedgerFilters={type:string;warehouseId:string;catalogItemId:string;from:string;to:string;q:string;sort:'type'|'date'|'warehouse'|'item'|'quantity'|'lot'|'requester'|'deliverer'|'keeper';direction:'asc'|'desc'};
export function readWarehouseLedgerFilters(params:URLSearchParams,prefix?:string):{filters:WarehouseLedgerFilters;error:string};
export function writeWarehouseLedgerFilters(params:URLSearchParams,filters:WarehouseLedgerFilters,prefix?:string):URLSearchParams;
export const warehouseTransferEvidenceSql:string;
export const warehouseLedgerTypeSql:string;
export function productionConsumptionMovementLabel(quantity:number):string;
export const warehouseLedgerDateSql:string;
export function warehouseLedgerPredicate(filters:WarehouseLedgerFilters,scope:string,scopeArgs:unknown[]):{where:string;args:unknown[]};

export const warehouseLedgerSortDateSql:string;
