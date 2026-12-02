import {accessFields,accessScopeIds,accessSections,emptyAccess,scopeFields} from './access-policy.mjs';
import {warehouseInventoryOutputScope} from './access-operations.mjs';

function fieldDelta(viewId,value) {
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).filter(([field,flag])=>accessFields.includes(field)&&scopeFields(viewId).includes(field)&&[0,1,true,false].includes(flag)).map(([field,flag])=>[field,Number(flag)]));
}
// Persist only fields the operator changed. Never retain an authorization row.
export function updateAccessDraft(changes,viewId,field,value,base,current) {
 if(!accessScopeIds.includes(viewId)||!scopeFields(viewId).includes(field))return changes;
 const delta={...fieldDelta(viewId,changes[viewId]),[field]:Number(value)};
 if(field==='canView'&&!value)Object.assign(delta,emptyAccess);
 else if(value&&!current.canView)delta.canView=1;
 for(const key of Object.keys(delta))if(delta[key]===Number(Boolean(base[key])))delete delta[key];
 const next={...changes};if(Object.keys(delta).length)next[viewId]=delta;else delete next[viewId];return next;
}
// Project deltas over the latest explicit row or latest inherited permissions.
export function projectAccessDraft(rows,effective,changes) {
 const projected=new Map(rows.map(row=>[row.viewId,row]));
 for(const [viewId,value]of Object.entries(changes)){
  if(!accessScopeIds.includes(viewId))continue;
  if(value===null){projected.delete(viewId);continue;}
  const delta=fieldDelta(viewId,value);if(!Object.keys(delta).length)continue;
  const fresh=projected.get(viewId)||effective.find(row=>row.viewId===viewId)||{viewId,...emptyAccess};
  const next={...fresh,...delta,viewId};if(!next.canView)Object.assign(next,emptyAccess);projected.set(viewId,next);
 }
 return [...projected.values()];
}

// A previously closed parent can expose inherited or dormant grants when opened.
// Persist the former effective rights of every sibling alongside the new stock grant.
export function prepareWarehouseStockView(effective) {
 const byId=new Map(effective.map(row=>[row.viewId,row]));
 if(byId.get('warehouse')?.canView!==0)return {};
 const viewOnly={...emptyAccess,canView:1};
 const changes={warehouse:viewOnly,'warehouse:stock':viewOnly};
 for(const [section] of accessSections.warehouse){
  const viewId='warehouse:'+section;
  // The assistant output grant never inherits warehouse permissions.
  if(section==='stock'||viewId===warehouseInventoryOutputScope)continue;
  const previous=byId.get(viewId);
  if(!previous)return {};
  changes[viewId]=Object.fromEntries(scopeFields(viewId).map(field=>[field,Number(Boolean(previous[field]))]));
 }
 return changes;
}
