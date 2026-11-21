export function mixedCatalogIdentity(itemCode:string, itemName:string, catalogByCode:Map<string,string>, catalogByName:Map<string,string>):{ok:false;error:string}|{ok:true;catalogItemId:string|null};
export function canRetryInitialImport(input:{existingCount:number;completedAudit:unknown;laterMovement:unknown}):{retry:boolean;blocked:boolean};
export function initialImportCompensationPlan(input:{referenceNo:string;warehouseId:string;itemIds?:ReadonlyArray<string>}):Array<{sql:string;binds:unknown[]}>;
export function applyInitialImportCompensation(d1:{batch:(statements:any)=>any}, plan:Array<{sql:string;binds:unknown[]}>):any;
