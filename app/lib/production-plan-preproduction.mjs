import {formatStockQuantity} from './stock-quantity.mjs';

const n=value=>formatStockQuantity(value);

export function hasPreproductionContent(detail){
 return Boolean(detail&&(detail.ambiguous||(Array.isArray(detail.branches)&&detail.branches.length>0)||(Array.isArray(detail.otherAssemblyStock)&&detail.otherAssemblyStock.length>0)));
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

export function preproductionMobileSubtitle(stage){
 if(stage.depth===0){
  const stock=stockCountText(stage.lotCount,stage.lotQty,stage.baselineQty,false);
  const mult=`ضریب ×${n(stage.multiplier)}`;
  return stock?`${stock} در مونتاژ · ${mult}`:mult;
 }
 const base=preproductionStageSubtitle(stage);
 if(stage.stageNeed>0&&stage.stageNeed<stage.grossNeed)return `${base} (از ${n(stage.grossNeed)} کل)`;
 if(stage.stageNeed===0&&stage.grossNeed>0)return `${base} (تأمین از بالا)`;
 return base;
}

export function preproductionOtherSubtitle(item){
 const stock=stockCountText(item.lotCount,item.lotQty,item.baselineQty,true);
 return stock||'موجودی در انبار مونتاژ';
}

export function preproductionOtherCompactMeta(item){
 if(item.lotCount>0&&item.baselineQty>0)return `${n(item.lotCount)} لات + پایه`;
 if(item.lotCount>0)return `${n(item.lotCount)} لات`;
 if(item.baselineQty>0)return 'پایه';
 return 'مونتاژ';
}

export function preproductionOtherReasonText(item,bomName=''){
 const reason=String(item?.reason||'');
 if(bomName&&reason.includes('BOM انتخابی'))return reason.replace('BOM انتخابی',bomName);
 return reason;
}

const STATUS_META={
 full_coverage:{desktop:'تأمین کامل از مونتاژ',mobile:'تأمین کامل از مونتاژ',tone:'ok'},
 partial_cascade:{desktop:'پوشش جزئی ← انتقال به مرحلهٔ قبل',mobile:'انتقال به مرحلهٔ قبل',tone:'info'},
 cascade_to_child:{desktop:'انتقال به مرحلهٔ قبل',mobile:'انتقال به مرحلهٔ قبل',tone:'info'},
 build_from_raw:{desktop:'ساخت از قطعهٔ خام',mobile:'ساخت از خام',tone:'warn'},
 no_new_need:{desktop:'بدون نیاز جدید',mobile:'بدون نیاز جدید',tone:'neutral'},
 uncertain:{desktop:'نیازمند بررسی',mobile:'نیازمند بررسی',tone:'warn'},
};

export function preproductionStatusMeta(status){
 return STATUS_META[status]||STATUS_META.uncertain;
}

export function preproductionKpiCards(detail){
 const summary=detail?.summary||{};
 const branches=Array.isArray(detail?.branches)?detail.branches:[];
 const breakdown=Array.isArray(summary.branchCoverageBreakdown)?summary.branchCoverageBreakdown:[];
 const branchNames=branches.map(b=>b.shortTitle).filter(Boolean);
 const card1=detail?.ambiguous
  ?{tone:'blue',label:'پیش‌تولیدهای موجود در مونتاژ',value:'نیازمند بررسی',sub:'مسیر مصرف قطعی انتخاب نشده است'}
  :{tone:'blue',label:'پیش‌تولیدهای موجود در مونتاژ',value:`${n(summary.stageCount||0)} مرحله`,sub:branchNames.length?`در شاخهٔ ${branchNames.join(' و ')}`:'بدون مرحلهٔ پیش‌تولید فعال'};
 const card2=detail?.uncertain||summary.totalCoveredUnits===null||summary.totalCoveredUnits===undefined
  ?{tone:'ok',label:'تأمین مستقیم از انبار مونتاژ',value:'نامشخص',sub:'پوشش بخشی از مراحل نیازمند بررسی است'}
  :{tone:'ok',label:'تأمین مستقیم از انبار مونتاژ',value:`${n(summary.totalCoveredUnits)} واحد`,sub:summary.totalCoveredUnits===0?'بدون موجودی قابل تخصیص در مونتاژ':breakdown.filter(b=>b.covered>0).map(b=>`${n(b.covered)} ${b.shortTitle}`).join(' + ')};
 let card3;
 if(detail?.uncertain||summary.totalRemainingRawUnits===null||summary.totalRemainingRawUnits===undefined){
  card3={tone:'warn',label:'مانده برای ساخت از قطعهٔ خام',value:'نامشخص',sub:'بررسی موجودی یا مسیر تولید لازم است'};
 }else if(summary.totalRemainingRawUnits===0){
  card3={tone:'warn',label:'مانده برای ساخت از قطعهٔ خام',value:'۰ واحد',sub:branchNames.length?'همهٔ شاخه‌ها ۱۰۰٪ از مونتاژ تأمین است':'نیاز ساخت پیش‌تولید وجود ندارد'};
 }else{
  const short=breakdown.filter(b=>b.remainingRawBuild>0);
  const full=breakdown.filter(b=>b.remainingRawBuild===0);
  if(short.length===1){
   card3={tone:'warn',label:'مانده برای ساخت از قطعهٔ خام',value:`${n(short[0].remainingRawBuild)} عدد ${short[0].shortTitle}`,sub:full.length?`${full.map(b=>b.shortTitle).join(' و ')} ۱۰۰٪ تأمین است`:'ساخت از قطعهٔ خام این شاخه'};
  }else{
   card3={tone:'warn',label:'مانده برای ساخت از قطعهٔ خام',value:`${n(summary.totalRemainingRawUnits)} واحد`,sub:short.map(b=>`${n(b.remainingRawBuild)} ${b.shortTitle}`).join(' + ')};
  }
 }
 return [card1,card2,card3];
}

export function preproductionDetailsSummaryText(detail){
 const summary=detail?.summary||{};
 if(detail?.ambiguous)return 'جزئیات پیش‌تولیدهای انبار مونتاژ · نیازمند بررسی مسیر';
 if(!summary.stageCount)return 'سایر موجودی‌های هم‌محصول در انبار مونتاژ';
 if(detail?.uncertain||summary.totalCoveredUnits===null||summary.totalCoveredUnits===undefined){
  return `جزئیات پیش‌تولیدهای انبار مونتاژ · ${n(summary.stageCount)} مرحله · نیازمند بررسی`;
 }
 return `جزئیات پیش‌تولیدهای انبار مونتاژ · ${n(summary.stageCount)} مرحله · تأمین ${n(summary.totalCoveredUnits)} واحد`;
}
