export function productionSupplyQueue(db:D1Database):Promise<Array<{id:string;dueDate:string;manualPriority:number|null;priorityRevision:number;createdAt:string}>>;
export function setProductionSupplyPriority(db:D1Database,user:{id:string;displayName:string},input:{orderId:string;priority:unknown;expectedRevision:unknown}):Promise<{manualPriority:number|null;priorityRevision:number}>;
