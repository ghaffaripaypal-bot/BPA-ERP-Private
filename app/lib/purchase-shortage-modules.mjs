export const UNKNOWN_SUPPLY_MODULE='ماژول / مرحله نامشخص';

/** @typedef {{orderId:string;orderCode:string;bomRevisionId:string;section:string;lineIds:string[]}} SupplyModuleSource */
// Display lineage only: never split, round or reallocate the canonical shortage.
/** @returns {Map<string,SupplyModuleSource[]>} */
export function supplyModuleSources(orders,bomLines=[]){
 const bySource=new Map(),result=new Map();
 for(const source of bomLines){
  const key=JSON.stringify([source.bomRevisionId,source.id]);
  const matches=bySource.get(key)||[];matches.push(source);bySource.set(key,matches);
 }
 for(const order of orders)for(const line of order.lines||[]){
  const key=line.catalogItemId+'|'+line.unit,sources=result.get(key)||[];
  const ids=[...new Set(line.lineIds||[])];
  for(const id of ids.length?ids:[null]){
   const matches=id&&order.bomRevisionId?bySource.get(JSON.stringify([order.bomRevisionId,id])):null;
   const section=matches?.length===1&&String(matches[0].section||'').trim()?matches[0].section:UNKNOWN_SUPPLY_MODULE;
   let source=sources.find(s=>s.orderId===order.id&&s.section===section);
   if(!source){source={orderId:order.id,orderCode:order.orderCode,bomRevisionId:order.bomRevisionId||'',section,lineIds:[]};sources.push(source);}
   if(id&&!source.lineIds.includes(id))source.lineIds.push(id);
  }
  result.set(key,sources);
 }
 return result;
}
