export const approvedReportPersonnel:Record<string,string>;
export function penaltyPeriod(date:string):string;
export function reportPenaltyRial(ordinal:number):number;
export function ensureReportPenaltySchema(db:any):Promise<void>;
export function reportPenaltyAmount(db:any,personnelId:string,period:string):Promise<number>;
export function reportPenaltyFence(db:any,personnelId:string,period:string,amount:number):any;
export function reportPenaltyData(db:any):Promise<any[]>;
export function postDailyReportPenalties(db:any,now?:Date):Promise<any>;
