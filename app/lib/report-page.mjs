import {reportPageCursor} from './management-report-filters.mjs';
import {reportWireRows} from './report-time.mjs';
// Only callers supply SQL identifiers; all request values are bound parameters.
export async function readReportPage(db,select,dateColumn,params,instantFields=[]){
 const cursor=reportPageCursor(params.get('cursor'));
 const size=Math.min(200,Math.max(1,Number.parseInt(params.get('pageSize')||'100',10)||100));
 const where=cursor?` WHERE (${dateColumn} < ? OR (${dateColumn} = ? AND id < ?))`:'';
 const result=await db.prepare(`${select}${where} ORDER BY ${dateColumn} DESC,id DESC LIMIT ?`).bind(...(cursor?[cursor[0],cursor[0],cursor[1]]:[]),size+1).all();
 const rows=result.results.slice(0,size),last=rows.at(-1);
 return {rows:reportWireRows(rows,instantFields),nextCursor:result.results.length>size&&last?JSON.stringify([last.pageAt,last.id]):null};
}
