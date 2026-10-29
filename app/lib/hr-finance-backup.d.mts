export const leaveBackupTables:string[];
export const manualAttendanceBackupTables:string[];
export function prepareHrFinanceBackup(d1:D1Database,target:any,current:any,allowed:string[],invalid:(message:string)=>never):Promise<any>;
