export type PushCandidate={key:string;category:string;target:string};
export function collectPushWork(db:D1Database,users:{userId:string;notices:PushCandidate[]}[],now?:number):Promise<void>;
export function deliverPushWork(db:D1Database,options:{now?:number;candidates:(userId:string)=>Promise<PushCandidate[]>;send:(subscription:unknown,payload:string,options:unknown)=>Promise<unknown>;limit?:number}):Promise<void>;
