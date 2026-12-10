export function mixedCatalogIdentity(itemCode:string, itemName:string, catalogByCode:Map<string,string>, catalogByName:Map<string,string>):{ok:false;error:string}|{ok:true;catalogItemId:string|null};
export function normalizedInitialCode(value:unknown):string;
export function initialImportBarcodeKey(value:unknown):string;
export function initialImportNewIdentity(code:string,itemName:string):string;
export const initialImportIdentitySnapshotSql:string;
export function initialImportBarcodeIdentities(rows:{barcode:string;identity:string}[]):Map<string,Set<string>>;
export function initialImportIdentity(input:{
  explicitCode:string;
  barcode:string;
  itemName:string;
  catalogByCode:Map<string,string>;
  catalogByName:Map<string,string>;
  catalogNames:Map<string,string>;
  ambiguousCodes:Set<string>;
  barcodeIdentities:Map<string,Set<string>>;
  catalogIdentityKeys:Map<string,string>;
}):{ok:false;error:string;itemCode?:string}|{ok:true;itemCode:string;catalogItemId:string|null};
export const initialStockExistsSql:string;
export function initialImportInserts(d1:D1Database,rows:{catalog:unknown[][];items:unknown[][];movements:unknown[][]}):D1PreparedStatement[];
