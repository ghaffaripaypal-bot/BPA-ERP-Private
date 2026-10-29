export type DailyLogRow={id:string;source:string;area:string;action:string;reference:string;actor:string;status:string;createdAt:string};
export function readManagerDailyLog(db:any,options:{date:string;cursor?:string;kind?:string}):Promise<{rows:DailyLogRow[];nextCursor:string|null}>;
