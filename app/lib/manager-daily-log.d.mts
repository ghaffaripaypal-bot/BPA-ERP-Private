/* eslint-disable @typescript-eslint/no-explicit-any -- declarations for untyped .mjs domain modules; rows and payloads are dynamic ERP records */
export type DailyLogRow={id:string;source:string;area:string;action:string;reference:string;actor:string;status:string;createdAt:string};
export function readManagerDailyLog(db:any,options:{date:string;cursor?:string;kind?:string}):Promise<{rows:DailyLogRow[];nextCursor:string|null}>;
