import {parseIntegerInput} from './integer-input.mjs';
export function moneyEdit(raw,position=raw.length){
 const digitCount=raw.slice(0,position).replace(/[^0-9۰-۹٠-٩]/g,'').length;
 const parsed=parseIntegerInput(raw.replace(/[,٬]/g,''),0);
 if(!parsed.valid)return {valid:false,text:raw,caret:position};
 const text=parsed.text.replace(/\B(?=(\d{3})+(?!\d))/g,',');
 let caret=0,count=0;while(caret<text.length&&count<digitCount){if(/\d/.test(text[caret]))count++;caret++;}
 return {valid:true,text,caret};
}
export const normalizeFinanceSearch=value=>String(value??'').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[,٬]/g,'').trim().toLowerCase();
