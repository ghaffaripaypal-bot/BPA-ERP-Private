export type OutboundLotMetadata={blocked:boolean;qcStatus:'blocked'|'unknown'|'informational';sources:{kind:'release'|'transfer'|'inspection'|'ncr';id:string;status:string}[];issues:string[];inspectionResults:string[];reason:string;fifoAt:string|null;expiryDate:null};
export type OutboundLotState={snapshot:{items:Record<string,unknown>[]};metadata:Map<string,OutboundLotMetadata>;related:Map<string,Set<string>>};
export function buildOutboundLotState(snapshot:Record<string,Record<string,unknown>[]>):OutboundLotState;
export function sortOutboundLots<T extends {createdAt?:string;outboundLot?:OutboundLotMetadata}>(items:T[]):T[];
export function outboundLotSummary(metadata?:OutboundLotMetadata):string;
export class OutboundLotError extends Error{code:string;constructor(message:string,code?:string);}
export function readOutboundLotState(db:D1Database):Promise<OutboundLotState>;
export function prepareOutboundLotGuard(db:D1Database,itemId:string):Promise<{metadata:OutboundLotMetadata;guard:D1PreparedStatement}>;
