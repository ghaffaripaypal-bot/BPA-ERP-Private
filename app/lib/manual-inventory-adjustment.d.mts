export type AdjustmentActor={id:string;displayName:string};
export type AdjustmentReceipt={id?:string;countNo?:string;warehouseId:string;catalogItemId:string;itemId:string;direction:string;quantity:number;reason:string;code:string;itemName:string;warehouseName:string;lotNumber:string;unit:string;beforeQuantity:number;afterQuantity:number;reservedQuantity:number;previewToken?:string};
export class InventoryAdjustmentError extends Error {status:number;constructor(message:string,status?:number);}
export function previewInventoryAdjustment(db:D1Database,user:AdjustmentActor,payload:Record<string,unknown>):Promise<AdjustmentReceipt>;
export function prepareInventoryAdjustment(db:D1Database,user:AdjustmentActor,payload:Record<string,unknown>):Promise<{id:string;receipt:AdjustmentReceipt;statements:D1PreparedStatement[]}>;
export function readInventoryAdjustment(db:D1Database,id:string):Promise<AdjustmentReceipt>;
