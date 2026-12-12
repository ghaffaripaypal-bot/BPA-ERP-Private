import {formatStockQuantity} from '../lib/stock-quantity.mjs';
import {purchaseShortageDisplay} from '../lib/purchase-shortage-presentation.mjs';

type BalanceRow={unit:string;required:number|null;moduleOffset:number|null;rawRequired:number|null;allocated:number|null;shortage:number|null;stockUncertain?:boolean;purchaseCoverageUncertain?:boolean;purchaseCoverageLegacyBlocked?:boolean;purchaseUncoveredQuantity:number|null;openPurchases?:Array<{requestId?:string;requestNo?:string;blocked?:boolean}>};
const valid=(value:number|null)=>typeof value==='number'&&Number.isFinite(value)&&value>=0;

export function SupplyPhysicalShortage({row,completeStockScope}:{row:BalanceRow;completeStockScope:boolean}){
 const known=completeStockScope&&!row.stockUncertain&&valid(row.shortage);
 return <><strong title={known?`مقدار دقیق کسری: ${row.shortage} ${row.unit}`:undefined} className={'supply-physical-shortage '+(known&&row.shortage!>0?'red-text':'')}>{known?purchaseShortageDisplay(row.shortage!,row.unit):'نامشخص'}</strong><small className="table-subline">{row.unit}</small></>;
}

export function SupplyPurchaseReferences({row}:{row:BalanceRow}){
 return row.openPurchases?.length?<details className="supply-open-purchases"><summary>درخواست‌های خرید مرتبط</summary><ul>{row.openPurchases.map((purchase,index)=><li key={purchase.requestId||index}>{purchase.blocked?'درخواست مرتبط با دسترسی محدود':<bdi dir="ltr">{purchase.requestNo||'درخواست خرید باز'}</bdi>}</li>)}</ul></details>:null;
}

export function SupplyMaterialBalance({row,completeStockScope}:{row:BalanceRow;completeStockScope:boolean}){
 const value=(amount:number|null,known=true)=>known&&valid(amount)?<>{formatStockQuantity(amount!)} {row.unit}</>:<>نامشخص</>;
 const known=completeStockScope&&!row.stockUncertain;
 return <dl className="supply-balance-values" aria-label="مبنای نیاز و سهم پوشش">
  <div><dt>نیاز طبق نسخهٔ ساخت</dt><dd>{value(row.required)}</dd></div>
  <div><dt>پوشش ماژول و آماده</dt><dd>{value(row.moduleOffset,known)}</dd></div>
  <div><dt>نیاز قطعه پس از پوشش آماده</dt><dd>{value(row.rawRequired,known)}</dd></div>
  <div><dt>سهم پوشش موجودی</dt><dd>{value(row.allocated,known)}</dd></div>
  <div><dt>کسری فیزیکی</dt><dd>{value(row.shortage,known)}</dd></div>
 </dl>;
}

export function SupplyPurchaseBalance({row,completeStockScope}:{row:BalanceRow;completeStockScope:boolean}){
 const known=completeStockScope&&!row.stockUncertain&&!row.purchaseCoverageUncertain&&!row.purchaseCoverageLegacyBlocked&&valid(row.purchaseUncoveredQuantity);
 return <div className="supply-purchase-balance">
  <span className="table-subline">ماندهٔ قابل درخواست</span>
  <strong>{known?<>{purchaseShortageDisplay(row.purchaseUncoveredQuantity!,row.unit)} {row.unit}</>:'نامشخص'}</strong>
  {known&&<small className="table-subline">پس از احتساب پوشش معتبر خرید</small>}
  <SupplyPurchaseReferences row={row}/>
  <SupplyPurchaseWarning row={row}/>
 </div>;
}

export function SupplyPurchaseWarning({row}:{row:BalanceRow}){
 if(row.purchaseCoverageLegacyBlocked)return <small className="table-subline">سهم دستورها در درخواست خرید قبلی تفکیک نشده است</small>;
 if(row.purchaseCoverageUncertain)return <small className="table-subline">پوشش خرید نامشخص است. پیوند درخواست و رسید را بررسی کنید.</small>;
 return null;
}
