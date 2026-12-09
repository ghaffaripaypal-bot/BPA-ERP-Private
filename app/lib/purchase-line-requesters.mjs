import {OperationError} from './operation-state.mjs';

const fail=(message,status=400)=>{throw new OperationError(message,status);};
const text=(value,max=120)=>typeof value==='string'&&value.trim()&&value.trim().length<=max?value.trim():'';

/** Active accounts that may be named as the person a purchase line is bought for. */
export async function purchaseRequesterOptions(db){
 const {results}=await db.prepare(`SELECT id,display_name AS name FROM factory_users WHERE is_active=1 ORDER BY display_name,id`).all();
 return results.map(row=>({id:String(row.id),name:String(row.name||'')}));
}

/**
 * Keep one requester on every purchase line, resolved against active accounts.
 * A line that names nobody keeps its historical emptiness unless a default applies;
 * the stored name always comes from the account row, never from the client.
 * @param {any} db @param {any[]} items
 * @param {{defaultUserId?:string,defaultUserName?:string,previousItems?:any[]}} defaults
 */
export async function resolvePurchaseLineRequesters(db,items,{defaultUserId='',defaultUserName='',previousItems=[]}={}){
 if(!Array.isArray(items))return items;
 const named=[...new Set(items.map(item=>text(item?.requesterUserId)).filter(Boolean))];
 const rows=named.length
  ?(await db.prepare(`SELECT id,display_name AS name FROM factory_users WHERE is_active=1 AND id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(named)).all()).results
  :[];
 const accounts=new Map(rows.map(row=>[String(row.id),String(row.name||'')]));
 return items.map((item,index)=>{
  if(!item||typeof item!=='object')return item;
  const id=text(item.requesterUserId);
  if(!id){
   if(!defaultUserId){delete item.requesterUserId;delete item.requesterName;return item;}
   item.requesterUserId=defaultUserId;
   item.requesterName=defaultUserName;
   return item;
  }
  if(!accounts.has(id)){
   // A retained line keeps its historical snapshot even if that account was since deactivated.
   const retained=item.lineId?previousItems.find(row=>row?.lineId===item.lineId):previousItems[index];
   if(retained?.requesterUserId===id){item.requesterName=typeof retained.requesterName==='string'?retained.requesterName:'';return item;}
   fail(`درخواست‌کنندهٔ ردیف ${index+1} بین حساب‌های فعال نیست؛ دوباره انتخاب کنید.`,400);
  }
  item.requesterUserId=id;
  item.requesterName=accounts.get(id);
  return item;
 });
}

