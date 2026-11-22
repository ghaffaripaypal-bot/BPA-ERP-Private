export function mixedCatalogIdentity(itemCode:string, itemName:string, catalogByCode:Map<string,string>, catalogByName:Map<string,string>):{ok:false;error:string}|{ok:true;catalogItemId:string|null};
export const initialStockExistsSql:string;
export function initialImportInserts(d1:D1Database,rows:{catalog:unknown[][];items:unknown[][];movements:unknown[][]}):D1PreparedStatement[];
