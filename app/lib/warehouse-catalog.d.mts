export function warehouseCatalog<T extends {id:string;name:string;baseUnit:string}>(catalog:T[],items:Array<{warehouseId:string;catalogItemId?:string;itemName:string;unit:string;currentQty:number}>,warehouseId:string,options?:{includeNew?:boolean}):(T&{onHandQty?:number})[];
export function unreceivedWarehouseItems(
 catalog: import('../components/workspaces/WorkspaceTypes').InventoryCatalogItem[],
 items: import('../components/workspaces/WorkspaceTypes').InventoryItem[]
): import('../components/workspaces/WorkspaceTypes').InventoryItem[];
