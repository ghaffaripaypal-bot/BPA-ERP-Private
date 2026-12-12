/* eslint-disable @typescript-eslint/no-explicit-any -- declarations for untyped .mjs domain modules; rows and payloads are dynamic ERP records */
export class ProductionRevisionError extends Error {status:number;constructor(message:string,status?:number);}
export function revisionFields(table:string,type:string):string;
export function ensureProductionRevisions(d1:D1Database):Promise<void>;
export function editModuleRecord(d1:D1Database,user:{id:string;displayName:string},input:Record<string,unknown>,rebuild:(before:any,after:any,restored:Map<string,number>,hasOutput:boolean)=>Promise<D1PreparedStatement[]>,commit:(statements:D1PreparedStatement[],result:{id:string})=>Promise<void>,resolveContext?:(before:any,input:any,removedLastHelper:boolean)=>Promise<any>):Promise<string>;
export function editProductionOutput(d1:D1Database,user:{id:string;displayName:string},input:Record<string,unknown>,commit:(statements:D1PreparedStatement[],result:{id:string})=>Promise<void>):Promise<string>;

export function cancelDuplicateProduction(d1:any,user:any,input:any,commit:any):Promise<string>;
export function reviewModulePerformance(d1:D1Database,user:{id:string;displayName:string},input:{recordId:string;performanceState:string;expectedRevision:unknown},commit:(statements:D1PreparedStatement[],result:{id:string})=>Promise<void>):Promise<void>;
