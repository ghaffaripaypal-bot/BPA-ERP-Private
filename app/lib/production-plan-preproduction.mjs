import {formatStockQuantity} from './stock-quantity.mjs';

const n=value=>formatStockQuantity(value);

export function hasPreproductionContent(detail){
 return Boolean(detail&&(detail.calculationIssues?.length||(Array.isArray(detail.branches)&&detail.branches.length>0)||(Array.isArray(detail.otherAssemblyStock)&&detail.otherAssemblyStock.length>0)));
}

function stockCountText(lotCount,lotQty,baselineQty,withWarehouse){
 if(lotCount>0&&baselineQty>0)return `${n(lotCount)} لات تولیدی ${n(lotQty)} + پایه ${n(baselineQty)}`;
 if(lotCount>0)return `${n(lotCount)} لات${withWarehouse?' در انبار مونتاژ':''}`;
 if(baselineQty>0)return `پایه ${n(baselineQty)}${withWarehouse?' در انبار مونتاژ':''}`;
 return '';
}

export function preproductionStageSubtitle(stage){
 const stock=stockCountText(stage.lotCount,stage.lotQty,stage.baselineQty,stage.depth===0);
 const parent=stage.depth>0&&stage.parentStageName?`زیر ${stage.parentStageName}`:'';
 if(stock&&parent)return `${stock} · ${parent}`;
 return stock||parent||'بدون موجودی در مونتاژ';
}

export function preproductionOtherSubtitle(item){
 const stock=stockCountText(item.lotCount,item.lotQty,item.baselineQty,true);
 return stock||'موجودی در انبار مونتاژ';
}

export function preproductionOtherReasonText(item,bomName=''){
 const reason=String(item?.reason||'');
 if(bomName&&reason.includes('BOM انتخابی'))return reason.replace('BOM انتخابی',bomName);
 return reason;
}
