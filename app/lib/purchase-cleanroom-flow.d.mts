export type Count={id:string;quantity:number;quantity_text:string;movement_id:string;inventory_item_id:string;reason:string;counted_by_name:string;counted_at:string};
export type Handoff={transfer_id:string;transfer_no:string;quantity:number;status:string;dispatched_by_name:string;remainingQuantityText:string;receivedQuantityText:string;counts:Count[]};
export type CustodyRow={sourcePhysicalQuantity:number;protectedQuantityText:string;freeQuantityText:string;id:string;item_name:string;unit:string;lot_number:string;request_no:string;source_name:string;target_name:string;quantity:number;source_warehouse_id:string;target_warehouse_id:string;remainingDispatchQuantityText:string;handoffs:Handoff[]};
export function purchaseCleanroomRows(d1:D1Database):Promise<CustodyRow[]>;
export function purchaseCleanroomScope(d1:D1Database,user:{id:string},row:CustodyRow,receive?:boolean):Promise<boolean>;
export function purchaseCleanroomDispatch(d1:D1Database,user:{id:string;displayName:string},row:CustodyRow,payload:Record<string,unknown>,operation:unknown):Promise<string>;
export function purchaseCleanroomReceive(d1:D1Database,user:{id:string;displayName:string},row:CustodyRow,handoff:Handoff|undefined,payload:Record<string,unknown>,operation:unknown):Promise<string>;
