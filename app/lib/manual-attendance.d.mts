export const manualAttendanceReasons:Record<string,string>;
export const manualAttendanceStatus:Record<string,string>;
export class ManualAttendanceError extends Error {status:number;constructor(message:string,status?:number);}
export function validateManualAttendance(payload:Record<string,unknown>):{kind:string;personnelId:string;workDate:string;firstIn:string;lastOut:string;reason:string;notes:string;sourceId:string;workedMinutes:number};
export function attendanceSourceFence(db:D1Database,personnelId:string,workDate:string,source:Record<string,unknown>|null):D1PreparedStatement;
export function manualAttendanceImportFence(db:D1Database,deviceCode:string,workDate:string,personnelId?:string):D1PreparedStatement;
export function decorateManualAttendance<T extends {id?:unknown}>(db:D1Database,rows:T[]):Promise<T[]>;
