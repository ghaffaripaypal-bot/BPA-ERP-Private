export const purchaseBuyerNoteStatuses=Object.freeze(['approved','purchasing','awaiting_confirmation','purchased','partially_received','received']);
export const purchaseCanAddBuyerNote=status=>['pending','under_review',...purchaseBuyerNoteStatuses].includes(status);
export const purchaseBuyerMayReceiveNote=(request,userId)=>purchaseBuyerNoteStatuses.includes(request.status)&&(!request.buyerUserId||request.buyerUserId===userId);

const prefix='purchase-buyer-note:';
export const purchaseBuyerNoteKey=(requestId,noteId,userId)=>prefix+[requestId,noteId,userId].map(encodeURIComponent).join(':');
export function purchaseBuyerNoteTarget(key,userId){
 if(!userId||!String(key||'').startsWith(prefix))return null;
 try{
  const [requestId,noteId,recipient,...extra]=key.slice(prefix.length).split(':').map(decodeURIComponent);
  return requestId&&noteId&&recipient===userId&&!extra.length?{requestId,noteId}:null;
 }catch{return null;}
}

export async function readPurchaseBuyerNotes(db,requests,userId,canManage,canBuy){
 const ids=requests.filter(request=>canManage||canBuy&&purchaseBuyerMayReceiveNote(request,userId)).map(request=>request.id);
 if(!ids.length)return;
 const notes=(await db.prepare(`SELECT id,purchase_request_id AS requestId,comment,created_by_name AS author,created_at AS createdAt
  FROM purchase_request_history WHERE action='buyer-note' AND purchase_request_id IN (SELECT value FROM json_each(?))
  ORDER BY rowid DESC`).bind(JSON.stringify(ids)).all()).results;
 const byRequest=new Map();
 for(const {requestId,...note} of notes){
  const list=byRequest.get(requestId);
  if(list)list.push(note);else byRequest.set(requestId,[note]);
 }
 for(const request of requests)if(byRequest.has(request.id))request.buyerNotes=byRequest.get(request.id);
}
