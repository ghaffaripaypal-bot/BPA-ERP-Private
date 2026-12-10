import {injectionClipByCode} from './injection-clip-identities.mjs';

export const hemoclipIdentities = [
 {size:'M',stage:'مدیوم',sourceRow:9},
 {size:'L',stage:'لارج',sourceRow:3},
 {size:'XL',stage:'ایکس لارج',sourceRow:6},
].map(({size,stage,sourceRow})=>{
 const finalCode='HPA-'+size;
 return {
  productId:'PRD-HMC-'+size,legacyProductCode:'HMC-'+size,finalCode,
  ...injectionClipByCode(finalCode),parentKey:'clips:ماژول مونتاژ '+stage,componentKey:'clips:کلیپس '+stage,
  sourceRow,quantity:6,unit:'عدد',
 };
});

export function hemoclipByProductId(id){
 return hemoclipIdentities.find(clip=>clip.productId===id);
}

export function hemoclipProductCodeMatches(clip,code){
 return Boolean(clip&&(code===clip.legacyProductCode||code===clip.finalCode));
}

export function currentHemoclipProduct(product){
 const clip=hemoclipByProductId(product?.id);
 return hemoclipProductCodeMatches(clip,product?.code)?clip:null;
}

export function hemoclipAssemblyInput(parentKey,componentKey){
 return hemoclipIdentities.find(clip=>clip.parentKey===parentKey&&clip.componentKey===componentKey);
}

export function exactHemoclipComponent(clip,catalog){
 const current=catalog.find(row=>row.id===clip.catalogItemId);
 if(!current?.is_active||current.base_unit!==clip.unit||!hemoclipComponentCodeMatches(clip,current.code))return null;
 const matches=catalog.filter(row=>row.is_active&&String(row.code).toUpperCase()===current.code);
 return matches.length===1?current:null;
}

export function hemoclipComponentCodeMatches(clip,code){
 return code===clip.legacyCode||code===clip.partCode;
}
