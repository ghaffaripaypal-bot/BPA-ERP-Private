import {compareExactQuantity} from './purchase-receipts.mjs';

/** After the caller's quantity validation, bound BOTH the original request and
 * its existing ledger rounding. Only the comparison bound changes, not the
 * quantity saved in the document. Ceil precise decimal text to the next double
 * when Number() rounded it down, so the SQL guard cannot lose that fraction.
 */
export function requiredOutboundStock(raw, ledgerQuantity) {
 const text=String(raw).trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/٫/g,'.').replace(/[,،٬ ]/g,'');
 const value=Number(text),bound=Math.max(ledgerQuantity,value);
 if(!(value>0)||!Number.isFinite(value)||!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text))return bound;
 const decimal=text.replace(/^\+?\./,'0.').replace(/\.(?=e|$)/i,'.0');
 if(compareExactQuantity(decimal,value)<=0)return bound;
 const view=new DataView(new ArrayBuffer(8));view.setFloat64(0,value);
 view.setBigUint64(0,view.getBigUint64(0)+1n);
 return Math.max(bound,view.getFloat64(0));
}
