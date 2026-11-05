export function exactTransferAvailability(db:D1Database,itemId:string,warehouseId:string,quantity:number):Promise<{currentQuantity:number;freeQuantityText:string;guards:D1PreparedStatement[]}>;
export function exactTransferBalance(db:D1Database,itemId:string,warehouseId:string,currentQuantity:number,delta:number,allowLegacyRoundoff?:boolean):{nextQuantity:number;guard:D1PreparedStatement};
