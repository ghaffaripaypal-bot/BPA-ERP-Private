// Owner decision 2026-11-03: quantity and effective receivable amount may become
// one for this exact legacy row. Live execution needs separate confirmation.
// This helper only prepares a proposal; it performs no I/O or data mutation.
export function preparePurchaseAc06Decision(snapshot,{cutoff}={}){
 const fail=()=>{throw Error('AC06_TARGET_CHANGED_OR_AMBIGUOUS')};
 if(!Array.isArray(snapshot?.requests))fail();
 const matches=snapshot.requests.filter(row=>row?.request_no==='DRK-2026-794847');
 if(matches.length!==1)fail();const request=matches[0];
 if(typeof request.id!=='string'||!request.id||request.status!=='purchased'||request.receipt_tracking_version!==0)fail();
 let items;try{items=JSON.parse(request.items)}catch{fail()}
 if(!Array.isArray(items))fail();
 const targets=items.map((item,index)=>({item,index})).filter(({item})=>item?.itemName==='تست 11');
 if(targets.length!==1)fail();const {item,index}=targets[0];
 if(item.unit!=='عدد'||item.quantity!==.001)fail();
 return {migrationId:'pur08-ac06-20261103',cutoff,roundingApprovals:[{requestId:request.id,index,from:.001,to:1}],liveApplyAuthorization:'requires_separate_owner_confirmation'};
}
