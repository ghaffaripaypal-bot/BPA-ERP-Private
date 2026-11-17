import {displayDigits} from '../lib/display-format.mjs';
import {safeBomAmount} from '../lib/bom-amount.mjs';
export function BomCalculationWarning({productIds,products,revisions,lines,catalogItems}:{productIds:string[];products?:Array<{id:string;code:string}>;revisions:Array<{id:string;productId:string;status:string;revisionNo:number}>;lines:Array<{id:string;bomRevisionId:string;quantity:string;unit:string;catalogItemId:string;itemName:string}>;catalogItems:Array<{id:string;baseUnit:string}>}){
 const activeProducts=new Set(productIds.filter(Boolean));
 const selected=new Set([...activeProducts].flatMap(id=>revisions.filter(r=>r.productId===id).sort((a,b)=>(a.status==='active'?-1:0)-(b.status==='active'?-1:0)||b.revisionNo-a.revisionNo).slice(0,1).map(r=>r.id)));
 const issues=lines.filter(line=>selected.has(line.bomRevisionId)).flatMap(line=>{const revision=revisions.find(r=>r.id===line.bomRevisionId),product=products?.find(p=>p.id===revision?.productId);const amount=safeBomAmount({...line,productCode:product?.code},catalogItems);return amount.valid?[]:[{line,reason:amount.reason}];});
 if(!issues.length)return null;
 return <div className="notice bom-calculation-warning" role="alert"><div><b>محاسبهٔ نیاز مواد کامل نیست: {issues.length.toLocaleString('fa-IR')} ردیف نیازمند اصلاح مقدار یا واحد است.</b><p>جمع هر ماده‌ای که ردیف متناقض دارد، تا اصلاح همهٔ ردیف‌های آن از محاسبه کنار گذاشته شده است؛ نتیجه مبنای قطعی خرید نیست. هیچ ضریب تبدیلی حدس زده نشده و دادهٔ مرجع تغییر نکرده است.</p><details><summary>مشاهدهٔ ردیف‌های نیازمند بررسی</summary><ul>{issues.map(({line,reason})=><li key={line.id}>{line.itemName} — {displayDigits(line.quantity)} / {line.unit} — {reason}</li>)}</ul></details></div></div>;
}
