/** Exact persisted work-order codes are the legacy relation. Ambiguity fails closed. */
export async function attachWorkflowOrderIds(db,rows){
 const codes=[...new Set(rows.filter(r=>r.formType==='production'&&r.workOrderCode).map(r=>r.workOrderCode))];
 const result=codes.length?await db.prepare(`SELECT MIN(id) AS id,order_code AS code FROM production_orders WHERE order_code IN (${codes.map(()=>'?').join(',')}) GROUP BY order_code HAVING COUNT(*)=1`).bind(...codes).all():{results:[]};
 const ids=new Map(result.results.map(r=>[r.code,r.id]));
 return rows.map(row=>({...row,productionOrderId:row.formType==='production'?ids.get(row.workOrderCode)||'':''}));
}
