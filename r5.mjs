import fs from 'node:fs';
const rep=(f,pairs)=>{let s=fs.readFileSync(f,'utf8');for(const [a,b] of pairs){if(!s.includes(a))throw Error(f+' missing '+a.slice(0,60));s=s.split(a).join(b);}fs.writeFileSync(f,s);};
rep('app/lib/purchase-receipt-notifications.mjs',[
["key=keyPrefix+episode+':usr-saghian';","key=keyPrefix+episode+':'+request.buyerUserId;"],
["JOIN user_notifications n ON n.dedupe_key=?||e.value||':usr-saghian'\n     WHERE n.user_id='usr-saghian' AND","JOIN user_notifications n ON n.dedupe_key=?||e.value||':'||p.buyer_user_id\n     WHERE n.user_id=p.buyer_user_id AND"],
["WHERE u.id=p.buyer_user_id AND u.id='usr-saghian' AND u.is_active=1)","WHERE u.id=p.buyer_user_id AND u.is_active=1)"],
["SELECT ?,?,'usr-saghian','مغایرت در تحویل خرید'","SELECT ?,?,(SELECT buyer_user_id FROM purchase_requests WHERE id=h.purchase_request_id),'مغایرت در تحویل خرید'"],
]);
rep('app/api/purchase-requests/route.ts',[
["if(current!.buyerUserId!=='usr-saghian'||!await d1.prepare(\"SELECT id FROM factory_users WHERE id='usr-saghian' AND is_active=1\").first())","if(!current!.buyerUserId||!(await purchaseBuyers(d1,current!.buyerUserId)).length)"],
["WHERE p.id=? AND u.id='usr-saghian' AND u.is_active=1)","WHERE p.id=? AND u.is_active=1)"],
["if(discrepancyDetails.length&&current!.buyerUserId==='usr-saghian'){","if(discrepancyDetails.length&&current!.buyerUserId&&(await purchaseBuyers(d1,current!.buyerUserId)).length){"],
]);
rep('app/components/workspaces/PurchaseView.tsx',[["canRecordPurchase&&detailRequest.buyerUserId==='usr-saghian'&&","canRecordPurchase&&!!detailRequest.buyerUserId&&"]]);
