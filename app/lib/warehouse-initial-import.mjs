export function mixedCatalogIdentity(itemCode, itemName, catalogByCode, catalogByName) {
  const byCode = itemCode ? catalogByCode.get(itemCode) : undefined;
  const byName = itemName ? catalogByName.get(itemName) : undefined;
  if (byCode && byName && byCode !== byName) {
    return {ok:false, error:`کد «${itemCode}» و نام «${itemName}» به دو کالای متفاوت در شناسنامه اشاره می‌کنند.`};
  }
  return {ok:true, catalogItemId: byCode || byName || null};
}

export function normalizedInitialCode(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

// Match SQLite's ASCII upper(trim(...)) without removing physical barcode characters.
export const initialImportBarcodeKey = value => String(value ?? '').replace(/^ +| +$/g,'').replace(/[a-z]/g,char=>char.toUpperCase());

// Preview and apply generate different physical ids for new masters.
export const initialImportNewIdentity = (code, itemName) => JSON.stringify(['new',code,itemName]);

const initialImportBarcodePairsSql = `SELECT barcode, identity FROM (
  SELECT barcode, id AS identity FROM inventory_catalog
   WHERE upper(trim(barcode)) IN (SELECT value FROM labels)
  UNION
  SELECT barcode, COALESCE(NULLIF(catalog_item_id,''),'physical:'||id)
    FROM inventory_items WHERE upper(trim(barcode)) IN (SELECT value FROM labels)
) ORDER BY barcode, identity`;

export const initialImportIdentitySnapshotSql = `WITH input AS (SELECT ? AS keys),
  codes AS (SELECT value FROM input,json_each(keys,'$.codes')),
  names AS (SELECT value FROM input,json_each(keys,'$.names')),
  labels AS (SELECT value FROM input,json_each(keys,'$.labels'))
  SELECT json_object(
    'catalog',json((SELECT json_group_array(json_object('id',id,'name',name,'code',code)) FROM (
      SELECT id,name,code FROM inventory_catalog
      WHERE upper(trim(code)) IN (SELECT value FROM codes) OR name IN (SELECT value FROM names)
      ORDER BY id
    ))),
    'barcodes',json((SELECT json_group_array(json_object('barcode',barcode,'identity',identity))
      FROM (${initialImportBarcodePairsSql})))
  )`;

export function initialImportBarcodeIdentities(rows) {
  const identities = new Map();
  for (const {barcode,identity} of rows) {
    const key = initialImportBarcodeKey(barcode);
    if (!key) continue;
    if (!identities.has(key)) identities.set(key, new Set());
    identities.get(key).add(identity);
  }
  return identities;
}

export function initialImportIdentity({explicitCode,barcode,itemName,catalogByCode,catalogByName,catalogNames,ambiguousCodes,barcodeIdentities,catalogIdentityKeys}) {
  const itemCode = normalizedInitialCode(explicitCode || barcode);
  if (!itemCode) {
    return {ok:false,error:`کد کالای «${itemName}» در فایل وارد نشده است. کد انبار آنلاین را در ستون «کد کالا» انتخاب کنید.`};
  }
  if (ambiguousCodes.has(itemCode)) {
    return {ok:false,error:`کد «${itemCode}» در شناسنامه یکتا نیست. کد یکتای کالا را در فایل وارد کنید.`};
  }
  const byCode = catalogByCode.get(itemCode);
  const sharedBarcode = [explicitCode || barcode, barcode].find(value => {
    const key = initialImportBarcodeKey(value);
    if (!key) return false;
    const matches = new Set(barcodeIdentities.get(key));
    const aliasCode = normalizedInitialCode(value);
    const byAliasCode = catalogByCode.get(aliasCode);
    if (byAliasCode) matches.add(catalogIdentityKeys.get(byAliasCode) || byAliasCode);
    return ambiguousCodes.has(aliasCode) || matches.size > 1;
  });
  if ((!explicitCode || !byCode) && sharedBarcode) {
    return {ok:false,error:`بارکد «${sharedBarcode}» به چند کالا مربوط است. کد شناسنامهٔ دقیق را در ستون «کد کالا» وارد کنید.`};
  }
  if (explicitCode && byCode && catalogNames.get(byCode) !== itemName) {
    return {ok:false,error:`کد کالای «${itemCode}» با نام «${itemName}» در شناسنامه مطابقت ندارد.`};
  }
  const result = mixedCatalogIdentity(itemCode,itemName,catalogByCode,catalogByName);
  return {...result,itemCode};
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
