import type {PushCandidate} from './push-outbox.mjs';
export function routePushNotice(db:D1Database,user:{id:string;displayName?:string},notice:Record<string,unknown>,can:(view:string,action?:string)=>Promise<boolean>,options?:{executorId?:string;ncrOwner?:boolean;globalWarehouse?:boolean}):Promise<PushCandidate|null>;
