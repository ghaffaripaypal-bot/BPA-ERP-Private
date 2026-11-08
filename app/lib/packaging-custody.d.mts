export function physicalPackagingCustody(db:D1Database,userId:string,warehouseId?:string|null):Promise<{id:string;keeperUserId:string;keeperName:string}|null>;
export function physicalPackagingCustodyFence(db:D1Database,userId:string,warehouseId:string,keeperId?:string|null):D1PreparedStatement;
export function cartonWarehouseCustody(db:D1Database,userId:string):Promise<{id:string}|null>;
