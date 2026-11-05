export type AssemblyTraceSource={itemId:string;name:string;role:'holder'|'anvil';available:number;label:string};
export type AssemblyTracePair={pairId:string;holderCode:string;anvilCode:string;label:string};
export function assemblyTraceOptions(db:D1Database):Promise<{sources:AssemblyTraceSource[];pairs:AssemblyTracePair[]}>;
export function planAssemblyMarking(db:D1Database,user:{id:string;displayName:string},input:Record<string,unknown>):Promise<D1PreparedStatement[]>;
