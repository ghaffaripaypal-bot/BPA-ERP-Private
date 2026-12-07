const oldCatalogId='CAT-4b748789-2';
const plateCatalogId='CAT-4ABC6C58-6';
const oldCode='ITM-9ADAADDF';
const plateCode='EO1456';
const pieces='عدد';

export const isCodedPlateReceipt = item =>
  item.catalogItemId===plateCatalogId&&item.itemCode===plateCode&&item.unit===pieces;

/** Ordinary ambiguity still fails unless the approved merge proves which rows were relinked. */
export async function planConsolidatedPlateReceipt(db,{requestId,lineId,warehouseId,lot,supplier,ordinaryOrigin}) {
  const query=`SELECT json_object('auditId',p.audit_id,'evidence',p.before_data,
    'stock',json((SELECT json_group_array(json_object('id',id,'catalogId',catalog_item_id,'name',item_name,'unit',unit,'quantity',current_qty))
      FROM (SELECT * FROM inventory_items WHERE warehouse_id=? AND catalog_item_id=? AND lot_number=? AND supplier=? AND ${ordinaryOrigin} ORDER BY id))),
    'priorReceipts',json((SELECT json_group_array(json_object('id',id,'stockId',inventory_item_id,'catalogId',catalog_item_id,'code',item_code))
      FROM (SELECT * FROM purchase_receipt_lines WHERE request_id=? AND request_line_id=? AND warehouse_id=? AND lot_number=?
        AND supplier_name=? AND unit=? ORDER BY id)))) AS snapshot
    FROM inventory_catalog_consolidation_active p JOIN inventory_catalog c ON c.id=p.target_id
    JOIN warehouses w ON w.id=? AND w.code='WH-CONS' AND w.is_active=1
    WHERE p.source_id=? AND p.source_code=? AND p.target_id=? AND p.target_code=? AND p.unit=? AND p.history_policy='purchase-opening'
    AND c.code=p.target_code AND c.base_unit=p.unit AND c.is_active=1
    AND NOT EXISTS(SELECT 1 FROM inventory_catalog retired WHERE retired.id=p.source_id OR upper(trim(retired.code))=p.source_code)`;
  const args=[warehouseId,plateCatalogId,lot,supplier,requestId,lineId,warehouseId,lot,supplier,pieces,
    warehouseId,oldCatalogId,oldCode,plateCatalogId,plateCode,pieces];
  const result=await db.prepare(query).bind(...args).first();
  if(!result) return null;
  const {auditId,evidence,stock,priorReceipts}=JSON.parse(result.snapshot);
  let moved;
  try {moved=JSON.parse(evidence)?.lotIds;} catch {return null;}
  if(!auditId||!Array.isArray(moved)||!moved.length||new Set(moved).size!==moved.length
    ||moved.some(id=>typeof id!=='string'||!id)||stock.length<2||stock.some(row=>row.unit!==pieces)) return null;
  const originals=stock.filter(row=>!moved.includes(row.id));
  if(originals.length!==1) return null;

  const priorStockIds=new Set(priorReceipts.map(row=>row.stockId));
  if(priorStockIds.size>1||priorReceipts.some(row=>row.catalogId!==plateCatalogId||row.code!==plateCode)) return null;
  const existing=priorStockIds.size?stock.find(row=>priorStockIds.has(row.id)):originals[0];
  if(!existing) return null;
  const guard=db.prepare(`SELECT CASE WHEN (SELECT snapshot FROM (${query}))=? THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`)
    .bind(...args,result.snapshot);
  return {existing,guard};
}
