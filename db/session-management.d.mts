export type SessionMetadata={device:string;browser:string};
export type ManagedSession={id:string;device:string;browser:string;ip:string;createdAt:string|null;lastActiveAt:string|null;expiresAt:string;current:boolean};
export function sessionCookieId(request:Request):string;
export function sessionRequestMetadata(request?:Request):SessionMetadata;
export function listManagedSessions(db:D1Database,actor:{id:string;displayName:string},request:Request,targetUserId?:string):Promise<{sessions:ManagedSession[]}>;
export function revokeManagedSessions(db:D1Database,actor:{id:string;displayName:string},request:Request,payload:Record<string,unknown>,targetUserId?:string):Promise<{revoked:number;loggedOut:boolean}>;

export const browserSessionDuration:string;
export const browserSessionMaxAge:number;
export function browserSessionCookie(request:Request,id:string):string;
export function credentialSessionRevocations(db:D1Database,userId:string,keepSessionId?:string):Promise<D1PreparedStatement[]>;
