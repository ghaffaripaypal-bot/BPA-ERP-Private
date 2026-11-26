export const sideRivetCode='WIP-STP-SIDE-RIVET';
export const sideRivetStockName='پرچ بغل آماده';
export const sideRivetStage='پرچ بغل';

export function requireSideRivetCatalog(catalog){
 const matches=catalog.filter(row=>String(row.code).toUpperCase()===sideRivetCode);
 const row=matches[0];
 if(matches.length!==1||row.code!==sideRivetCode||!row.is_active||row.name!==sideRivetStockName||row.base_unit!=='عدد')
  throw Error('شناسنامهٔ فعال «پرچ بغل آماده» با کد WIP-STP-SIDE-RIVET و واحد عدد را بررسی کنید.');
 return row;
}
export function sideRivetCatalogFence(db,id){
 return db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND name=? AND base_unit='عدد' AND is_active=1) AND (SELECT count(*) FROM inventory_catalog WHERE upper(code)=?)=1 THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END").bind(id,sideRivetCode,sideRivetStockName,sideRivetCode);
}
