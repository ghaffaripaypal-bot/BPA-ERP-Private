export function mixedCatalogIdentity(itemCode, itemName, catalogByCode, catalogByName) {
  const byCode = itemCode ? catalogByCode.get(itemCode) : undefined;
  const byName = itemName ? catalogByName.get(itemName) : undefined;
  if (byCode && byName && byCode !== byName) {
    return {ok:false, error:`کد «${itemCode}» و نام «${itemName}» به دو کالای متفاوت در شناسنامه اشاره می‌کنند.`};
  }
  return {ok:true, catalogItemId: byCode || byName || null};
}

export const initialStockExistsSql = `SELECT 1 WHERE
  EXISTS(SELECT 1 FROM inventory_items WHERE warehouse_id=?)
  OR EXISTS(SELECT 1 FROM inventory_movements WHERE warehouse_id=?)
  OR EXISTS(SELECT 1 FROM audit_events WHERE entity_id=? AND area='inventory' AND action IN ('import_initial','import_initial_committed'))`;

export function initialImportInserts(d1,{catalog,items,movements}) {
  const inserts=[];
  const tables=[
    ['inventory_catalog','id,code,name,category,base_unit,barcode,created_by_user_id,created_by_name',catalog],
    ['inventory_items','id,warehouse_id,catalog_item_id,item_name,barcode,item_category,unit,supplier,lot_number,current_qty,min_qty,last_movement_at',items],
    ['inventory_movements','id,movement_type,warehouse_id,item_id,item_name,unit,quantity,supplier,lot_number,movement_date,requester_user_id,requester_name,deliverer_user_id,deliverer_name,keeper_user_id,keeper_name,reference_no,notes,created_by_user_id,created_by_name',movements],
  ];
  for (const [table,columns,rows] of tables) {
    const values=columns.split(',').map((_,i)=>`json_extract(value,'$[${i}]')`).join(',');
    const sql=`INSERT INTO ${table} (${columns}) SELECT ${values} FROM json_each(?)`;
    for(let start=0;start<rows.length;start+=100)
      inserts.push(d1.prepare(sql).bind(JSON.stringify(rows.slice(start,start+100))));
  }
  return inserts;
}
