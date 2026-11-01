export type ActualAllocationDraft={orderId:string;limit:number;quantity:string;label:string};
export type ActualPurchaseDraft={lineId:string;itemName:string;unit:string;requestedQuantity:number;quantity:string;allocations:ActualAllocationDraft[]};
export type ActualPurchaseInput={lineId:string;quantity:number;orderQuantities?:{orderId:string;quantity:number}[];unallocatedQuantity?:number};
export function purchaseActualDraft(value:string|unknown[]):ActualPurchaseDraft[];
export function purchaseActualPayload(rows:ActualPurchaseDraft[]):ActualPurchaseInput[];
export function purchaseActualSummary(item:{quantity:string|number;actualPurchaseVersion?:number;purchasedQuantity?:number}):{requested:number;purchased:number|null;shortage:number|null;extra:number|null};
