import {operationFields} from '../app/lib/access-operations.mjs';
import {isProtectedAccessScope} from '../app/lib/access-policy.mjs';
export async function operationRows(db,kind,id){
 const present=await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='access_operation_grants'").first();
 if(present?.name!=='access_operation_grants')return [];
 const rows=(await db.prepare('SELECT scope,action,allowed FROM access_operation_grants WHERE subject_type=? AND subject_id=? ORDER BY scope,action').bind(kind,id).all()).results;
 const result=new Map();
 for(const row of rows){const field=operationFields[row.action];if(!field)continue;const entry=result.get(row.scope)||{viewId:row.scope};entry[field]=Number(row.allowed===1);result.set(row.scope,entry);}
 return [...result.values()];
}
export function mergeOperationRows(rows,operations,baseline=[]){
 const map=new Map(rows.map(row=>[row.viewId,{...row}]));
 const inherited=new Map(baseline.map(row=>[row.viewId,row]));
 for(const row of operations){
  const parent=row.viewId.split(':')[0];
  const source=map.get(row.viewId)||inherited.get(row.viewId)||(isProtectedAccessScope(row.viewId)?undefined:map.get(parent)||inherited.get(parent));
  if(isProtectedAccessScope(row.viewId)&&!source)continue;
  map.set(row.viewId,{...source,...row});
 }
 return [...map.values()];
}
