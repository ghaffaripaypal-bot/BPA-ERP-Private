import {injectionMoldCatalog,matchesInjectionCatalogItem} from './injection-mold-catalog.mjs';

// Only expose reviewed mappings whose exact mold and counted catalog identities
// remain unique and active. No identity is created or inferred from a label.
export async function injectionOutputOptions(db){
 const [moldResult,catalogResult]=await Promise.all([
  db.prepare("SELECT code,name FROM master_definitions WHERE category='mold' AND is_active=1").all(),
  db.prepare("SELECT id,code,name FROM inventory_catalog WHERE is_active=1 AND base_unit='عدد'").all(),
 ]);
 const molds=moldResult.results||[],catalog=catalogResult.results||[];
 /** @type {Record<string,{id:string,code:string,name:string}[]>} */
 const out={};
 for(const ref of injectionMoldCatalog){
  if(injectionMoldCatalog.filter(x=>x.code===ref.code).length!==1||molds.filter(x=>x.code===ref.code&&x.name===ref.name).length!==1)continue;
  const choices=catalog.filter(row=>matchesInjectionCatalogItem(ref,row)&&catalog.filter(item=>item.code===row.code).length===1)
   .sort((a,b)=>ref.catalogCodes.indexOf(a.code)-ref.catalogCodes.indexOf(b.code));
  if(choices.length)out[ref.code]=choices.map(({id,code,name})=>({id,code,name}));
 }
 return {outputCatalogByMold:out,outputMoldsRequiringChoice:injectionMoldCatalog.filter(x=>x.catalogCodes.length>1).map(x=>x.code)};
}
