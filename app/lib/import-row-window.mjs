export const ATTENDANCE_IMPORT_ROW_LIMIT=10000;
export const PAYROLL_IMPORT_ROW_LIMIT=5000;
export function importRowWindow(rows,limit){
 const submitted=Array.isArray(rows)?rows:[];
 const cap=Number(limit);
 if(!Number.isSafeInteger(cap)||cap<0)throw Error('سقف ورود ردیف معتبر نیست.');
 return {rows:submitted.slice(0,cap),omittedRows:Math.max(0,submitted.length-cap)};
}
