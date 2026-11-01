// Approved product-master identities; display names are not manufacturing policy.
export const readyProductCodes=Object.freeze(['HPB-L','PA-BF-18','PA-BF-23']);
export const isReadyProduct=product=>readyProductCodes.includes(product?.code);
const authenticityNames=new Set(['برچسب اصالت','لیبل اصالت','لیبل اصالت کالا','برچسب اصالت کالا']);
export const readyCanonicalName=value=>String(value||'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\u200c/g,' ').replace(/\s+/g,' ').trim();
export const isReadyAuthenticityLine=(productCode,line)=>readyProductCodes.includes(productCode)&&!line.catalogItemId&&!String(line.itemCode||'').trim()&&authenticityNames.has(readyCanonicalName(line.itemName));
