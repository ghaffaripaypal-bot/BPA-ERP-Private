// A follow-up carries the case id, not a workflow id. Its pointer on the case
// can move after a partial pass, so recover history through source_record_id.
export function addNcrEvidence({ncrs,checks,releases,movements,releaseMap,releaseOrders,add,issue}){
 const linked=(release,n)=>release&&!['cancelled','voided'].includes(release.status)
  && n.product_name && release.item_name===n.product_name && n.unit && release.unit===n.unit
  && n.lot_number && release.lot_number===n.lot_number && release.quantity>0;
 const inspectionFor=q=>{
  const rows=checks.filter(i=>i.source_release_id===q.id);
  if(rows.length!==1)return null;
  const [i]=rows;
  return i.product_name===q.item_name&&i.lot_number===q.lot_number&&i.received_qty===q.quantity
   &&i.sample_size>0&&i.sample_size<=i.received_qty&&i.accepted_qty>=0&&i.rejected_qty>=0
   &&i.accepted_qty+i.rejected_qty===i.sample_size?i:null;
 };
 for(const n of ncrs){
  const root=releaseMap.get(n.source_release_id);
  const original=linked(root,n)&&ncrs.filter(x=>x.source_release_id===root.id).length===1?inspectionFor(root):null;
  const rejected=original?.result==='fail'&&original.rejected_qty>0?original.rejected_qty:null;
  const order=rejected?releaseOrders.get(root.id)||'':'';
  const ref=[n.ncr_no,root?.release_no,n.lot_number].filter(Boolean).join(' · ');
  const source={...n,release_no:n.ncr_no};
  if(rejected){
   const full=original.sample_size===root.quantity;
   add('کنترل اولیه',source,full?original.accepted_qty:null,n.unit,order,ref+' · تاریخ ثبت بازرسی',
    full?'قبول در کنترل کامل':'فقط نمونه بررسی شده است. تعداد سالم کل سری نامشخص است.',original.inspected_at,original.id);
  }else issue(n.id,'پیوند یکتای عدم انطباق با بازرسی و سری مرجع اثبات نشد.','عدم انطباق');
  add('عدم انطباق',source,rejected,n.unit,order,ref,'تعداد مردود هنگام ثبت پرونده',n.created_at);
  const children=releases.filter(q=>q.source_record_id===n.id&&!['cancelled','voided'].includes(q.status));
  const results=children.map(q=>({q,check:inspectionFor(q)}));
  const approved=({q,check})=>q.source_type!=='ncr_disposal'&&check?.result==='pass'&&check.finalized_release===1&&check.rejected_qty===0;
  const passed=results.filter(approved)
   .reduce((sum,{q})=>sum+q.quantity,0);
  for(const {q,check} of results){
   const disposal=q.source_type==='ncr_disposal';
   const valid=rejected&&linked(q,n)&&q.quantity<=rejected&&n.rejected_qty>=0&&passed+n.rejected_qty===rejected
    &&(disposal?q.id===n.followup_release_id&&q.quantity===n.rejected_qty
     :q.source_type===root.source_type&&q.target_warehouse_id===root.target_warehouse_id);
   if(!valid){
    issue(q.id,'هویت، واحد، سری یا تعداد بچ با پرونده تطبیق ندارد.','عدم انطباق');
    add('عدم انطباق',source,null,n.unit,'',ref,'ارتباط با سند مرجع نامشخص است.',q.created_at,q.id);
    continue;
   }
   releaseOrders.set(q.id,order);
   if(disposal){
    if(q.status!=='received'){
     add('عدم انطباق',q,q.quantity,q.unit,order,ref,'در انتظار تحویل به انبار',q.created_at);
     continue;
    }
    const moves=movements.filter(m=>m.reference_no===q.release_no&&m.movement_type==='in');
    const [m]=moves;
    const matched=moves.length===1&&m.warehouse_id===q.target_warehouse_id&&m.lot_number===q.lot_number
     &&m.unit===q.unit&&m.quantity===q.quantity&&m.item_name===q.item_name&&n.status==='closed_disposed';
    if(!matched)issue(q.id,'گردش دریافت ضایعات قابل تطبیق نیست.','scrap');
    add('scrap',q,matched?q.quantity:null,q.unit,order,matched?ref+' · '+m.id:ref,
     matched?(n.disposition==='mill'?'تحویل به آسیاب':'تحویل به انبار ضایعات'):'تحویل نامشخص',matched?m.movement_date:q.received_at);
   }else{
    const pending=q.id===n.followup_release_id&&n.status==='awaiting_reinspection';
    const status=approved({q,check})?'قبول اصلاح، زیرمجموعهٔ خروج قبلی':check?.result==='fail'?'مردود در کنترل مجدد':
     pending?'در انتظار کنترل مجدد':'نتیجهٔ کنترل نامشخص';
    add('کنترل مجدد',q,check||pending?q.quantity:null,q.unit,order,
     ref+(check?' · تاریخ ثبت بازرسی':' · تاریخ ثبت اصلاح'),status,check?.inspected_at||q.created_at);
   }
  }
 }
}
