/* eslint-disable @typescript-eslint/no-explicit-any -- declarations for untyped .mjs domain modules; rows and payloads are dynamic ERP records */
export const leaveBackupTables:string[];
export const manualAttendanceBackupTables:string[];
export function prepareHrFinanceBackup(d1:D1Database,target:any,current:any,allowed:string[],invalid:(message:string)=>never):Promise<any>;
