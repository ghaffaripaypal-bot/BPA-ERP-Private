const next={'await-confirmation':'awaiting_confirmation','under-review':'under_review',approve:'approved',reject:'rejected','start-purchase':'purchasing','mark-purchased':'purchased','mark-received':'received'};
const progress={pending:0,under_review:.5,approved:1,purchasing:2,awaiting_confirmation:2,purchased:3,partially_received:3.5,received:4};
export function committedPurchase(request,action,data){
 const status=action==='buyer-note'?request.status:next[action];if(!status)throw Error('Unknown purchase transition');
 const returned=data.purchaseRequest;
 if(returned&&returned.id!==request.id)throw Error('پاسخ تأیید مربوط به این درخواست نیست؛ رسید را بررسی کنید.');
 return {...request,...returned,status:returned?.status||status};
}
export function purchaseSnapshotCaughtUp(incoming,confirmed){
 try{const actual=JSON.parse(confirmed.items||'[]').filter(row=>row.actualPurchaseVersion===1);if(actual.length){const values=JSON.parse(incoming?.items||'[]');if(actual.some(row=>!values.some(other=>String(other.lineId||'')===String(row.lineId||'')&&other.actualPurchaseVersion===1&&other.purchasedQuantity===row.purchasedQuantity)))return false;}}catch{return false;}
 if(incoming?.status!==confirmed.status&&['purchasing','awaiting_confirmation'].includes(incoming?.status)&&['purchasing','awaiting_confirmation'].includes(confirmed.status))return false;

 const receiptIds=confirmed.receiptState?.receipts?.map(receipt=>receipt.id)||[];
 if(receiptIds.length&&!receiptIds.every(id=>incoming?.receiptState?.receipts?.some(receipt=>receipt.id===id)))return false;
 for(const receipt of confirmed.receiptState?.receipts??[]){
  const incomingDiscrepancies=incoming?.receiptState?.receipts?.find(row=>row.id===receipt.id)?.discrepancies;
  if(incomingDiscrepancies?.some(row=>{
   const saved=receipt.discrepancies?.find(discrepancy=>discrepancy.lineId===row.lineId)?.note;
   return saved&&(row.note?.revision??0)<saved.revision;
  }))return false;
 }
 const latestBuyerNote=confirmed.buyerNotes?.[0];
 if(latestBuyerNote&&!incoming?.buyerNotes?.some(note=>note.id===latestBuyerNote.id))return false;
 return incoming?.status===confirmed.status || incoming?.status==='rejected'&&confirmed.status==='under_review' || (progress[incoming?.status]!==undefined && progress[confirmed.status]!==undefined && progress[incoming.status]>progress[confirmed.status]);
}
export function mergeCommittedPurchases(requests,confirmed){
 return requests.map(row=>confirmed[row.id]&&!purchaseSnapshotCaughtUp(row,confirmed[row.id])?confirmed[row.id]:row);
}
