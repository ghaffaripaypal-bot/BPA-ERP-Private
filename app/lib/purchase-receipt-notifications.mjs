/** Select each unseen per-line state and store that evidence in the same transaction as the notice. */
export function purchaseReceiptNotificationStatements(d1,{request,user,action,comment,episode,discrepancies,manual=false}){
 const historyId=`PRH-${crypto.randomUUID()}`;
 const keyPrefix=`purchase-receipt-discrepancy:${request.id}:`,key=keyPrefix+episode+':'+request.buyerUserId;
 const eligible=`
   SELECT json_group_array(json_remove(c.value,'$.legacyEpisodes')) FROM json_each(?) c
   WHERE NOT EXISTS (
     SELECT 1 FROM purchase_request_history h, json_each(CASE WHEN json_valid(h.after_data) THEN h.after_data ELSE '{}' END,'$.receiptDiscrepancies') d
     WHERE h.purchase_request_id=p.id
       AND json_extract(d.value,'$.lineId')=json_extract(c.value,'$.lineId')
       AND json_extract(d.value,'$.state')=json_extract(c.value,'$.state')
   )
   AND NOT EXISTS (
     SELECT 1 FROM json_each(c.value,'$.legacyEpisodes') e
     JOIN user_notifications n ON n.dedupe_key=?||e.value||':'||p.buyer_user_id
     WHERE n.user_id=p.buyer_user_id AND n.target_view='purchase'
       AND NOT EXISTS (
         SELECT 1 FROM purchase_request_history h WHERE h.purchase_request_id=p.id
           AND CASE WHEN json_valid(h.after_data) THEN json_extract(h.after_data,'$.receiptDiscrepancyKey') END=n.dedupe_key
       )
   )`;
 return [
  d1.prepare(`WITH report AS (
    SELECT p.*, CASE WHEN EXISTS (SELECT 1 FROM factory_users u WHERE u.id=p.buyer_user_id AND u.is_active=1)
      THEN (${eligible}) ELSE '[]' END AS unseen
    FROM purchase_requests p WHERE p.id=?
   )
   INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,comment,before_data,after_data,created_by_user_id,created_by_name)
   SELECT ?,id,request_no,?,
     CASE WHEN ?=1 THEN (SELECT group_concat(json_extract(value,'$.detail'),' · ') FROM json_each(unseen)) ELSE ? END,
     ?,json_object('status',status,'subject',subject,'items',items,'notes',notes,'approvalComment',approval_comment,'warehouseId',warehouse_id,
       'receiptDiscrepancyKey',CASE WHEN json_array_length(unseen)>0 THEN ? ELSE '' END,'receiptDiscrepancies',json(unseen)),?,?
   FROM report WHERE ?=0 OR json_array_length(unseen)>0`).bind(
     JSON.stringify(discrepancies),keyPrefix,request.id,historyId,action,manual?1:0,comment,JSON.stringify(request),key,user.id,user.displayName,manual?1:0,
   ),
  d1.prepare(`INSERT INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
    SELECT ?,?,(SELECT buyer_user_id FROM purchase_requests WHERE id=h.purchase_request_id),'مغایرت در تحویل خرید',h.request_no||' · '||
      (SELECT group_concat(json_extract(value,'$.detail'),' · ') FROM json_each(h.after_data,'$.receiptDiscrepancies')),'purchase'
    FROM purchase_request_history h WHERE h.id=? AND json_array_length(h.after_data,'$.receiptDiscrepancies')>0`).bind(
      `NTF-${crypto.randomUUID()}`,key,historyId,
    ),
 ];
}
