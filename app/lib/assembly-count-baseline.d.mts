export class AssemblyCountBaselineError extends Error {status:number;code:string;}
export function previewAssemblyCountBaseline(db:D1Database,user:{id:string;displayName:string},payload:unknown,approval:unknown):Promise<Record<string,unknown>>;
export function prepareAssemblyCountBaseline(db:D1Database,user:{id:string;displayName:string},payload:unknown,approval:unknown):Promise<{id:string;receipt:Record<string,unknown>;statements:D1PreparedStatement[]}>;
export function readAssemblyCountBaselineReceipt(db:D1Database,id:string):Promise<Record<string,unknown>>;
