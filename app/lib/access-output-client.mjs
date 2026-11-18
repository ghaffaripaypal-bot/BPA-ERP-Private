import {pettyCashLedgerExportScope} from './access-operations.mjs';

export function activeAccessScope(){return typeof document==='undefined'?'':document.querySelector('[data-access-scope-root]')?.getAttribute('data-access-scope-root')||'';}
export function visibleOutputScopes(){
 if(typeof document==='undefined')return [];
 const active=activeAccessScope(),scopes=new Set();
 const tables=Array.from(document.querySelectorAll('.content table')).filter(table=>table.getClientRects().length);
 for(const table of tables){const scope=table.closest('[data-output-scope]')?.getAttribute('data-output-scope')||active;if(scope)scopes.add(scope);}
 if(!tables.length&&active)scopes.add(active);
 return [...scopes];
}
export async function authorizeOutput(action,scope=undefined,fetcher=fetch,accountId=undefined){
 const scopes=scope?[scope]:visibleOutputScopes();
 for(const id of scopes){
  const query=new URLSearchParams({scope:id,action});
  if(id===pettyCashLedgerExportScope&&accountId)query.set('accountId',accountId);
  const response=await fetcher('/api/access-operation?'+query,{cache:'no-store'});
  if(!response.ok)throw new Error('مجوز '+(action==='print'?'چاپ':'خروجی')+' این بخش فعال نیست.');
 }
}
export async function authorizedPrint(scope=undefined){
 try{if(scope)await authorizeOutput('print',scope);await authorizeOutput('print');window.print();}
 catch(error){window.alert(error instanceof Error?error.message:'چاپ مجاز نیست.');}
}
