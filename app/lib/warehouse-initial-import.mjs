export function mixedCatalogIdentity(itemCode, itemName, catalogByCode, catalogByName) {
  const byCode = itemCode ? catalogByCode.get(itemCode) : undefined;
  const byName = itemName ? catalogByName.get(itemName) : undefined;
  if (byCode && byName && byCode !== byName) {
    return {ok:false, error:`کد «${itemCode}» و نام «${itemName}» به دو کالای متفاوت در شناسنامه اشاره می‌کنند.`};
  }
  return {ok:true, catalogItemId: byCode || byName || null};
}

export function canRetryInitialImport({existingCount, completedAudit, laterMovement}) {
  if (!Number(existingCount)) return {retry:false, blocked:false};
  if (completedAudit || laterMovement) return {retry:false, blocked:true};
  return {retry:true, blocked:false};
}

export function initialImportCompensationPlan({referenceNo, warehouseId, itemIds=[]}) {
  const plan=[{sql:'DELETE FROM inventory_movements WHERE reference_no = ?', binds:[referenceNo]}];
  for (let start=0; start<itemIds.length; start+=100) {
    const chunk=itemIds.slice(start, start+100);
    plan.push({
      sql:`DELETE FROM inventory_items WHERE warehouse_id = ? AND id IN (${chunk.map(()=>'?').join(',')})`,
      binds:[warehouseId, ...chunk],
    });
  }
  return plan;
}

export function applyInitialImportCompensation(d1, plan) {
  return d1.batch(plan.map(({sql,binds})=>d1.prepare(sql).bind(...binds)));
}
