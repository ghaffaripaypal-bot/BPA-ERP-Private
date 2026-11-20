/* eslint-disable @typescript-eslint/no-explicit-any -- declarations for untyped .mjs domain modules; rows and payloads are dynamic ERP records */
export type EntitlementBasis={effectiveFrom:string;openingMinutes:number;annualMinutes:number;carryMinutes:number;revision:number};
export type EntitlementBalance={personnelId:string;known:boolean;revision:number;effectiveFrom:string|null;openingMinutes:number|null;annualMinutes:number|null;carryMinutes:number|null;consumedMinutes:number|null;availableMinutes:number|null;dayMinutes:number};
export type LeaveAllocation={known:boolean;annualMinutes:number|null;unpaidMinutes:number|null;portions:Array<{date:string;annualMinutes:number;unpaidMinutes:number}>;basisRevision:number};
export class LeaveEntitlementError extends Error {status:number;constructor(message:string,status?:number);}
export const ENTITLEMENT_DAY_MINUTES:number;
export function ensureLeaveEntitlementSchema(db:D1Database):Promise<void>;
export function leaveEntitlementSummary(db:D1Database,personnelId:string):Promise<EntitlementBalance>;
export function leaveEntitlementData(db:D1Database,user:{id:string},access:{all:boolean;personnelIds?:string[];personnelId?:string}):Promise<{balances:EntitlementBalance[];canManage:boolean;dayMinutes:number}>;
export function saveLeaveEntitlement(db:D1Database,user:{id:string;displayName:string},input:Record<string,unknown>):Promise<EntitlementBalance>;
export function prepareLeaveAllocation(db:D1Database,input:{before?:Record<string,any>|null;after?:Record<string,any>|null}):Promise<{fences:D1PreparedStatement[];statements:D1PreparedStatement[];allocation:LeaveAllocation|null;warning:string}>;
