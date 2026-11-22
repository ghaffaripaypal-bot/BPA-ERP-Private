/* eslint-disable @typescript-eslint/no-explicit-any -- declarations for untyped .mjs domain modules; rows and payloads are dynamic ERP records */
export const approvedReportPersonnel:Record<string,string>;
export function penaltyPeriod(date:string):string;
export function reportPenaltyRial(ordinal:number):number;
export function syncReportPenaltyLinks(db:any):Promise<void>;
export function ensureReportPenaltySchema(db:any):Promise<void>;
export function reportPenaltyAmount(db:any,personnelId:string,period:string):Promise<number>;
export function reportPenaltyFence(db:any,personnelId:string,period:string,amount:number):any;
export function reportPenaltyData(db:any):Promise<any[]>;
export function postDailyReportPenalties(db:any,now?:Date):Promise<any>;
export function penaltyJalaliDate(date:string):string;
export function approvedReportLeaveAvailable(db:D1Database):Promise<boolean>;
export function approvedReportLeaveSql(personnel:string,date:string):string;
export function prepareLeavePenaltyRelief(db:D1Database,leave:Record<string,unknown>,now?:Date):Promise<D1PreparedStatement[]>;
