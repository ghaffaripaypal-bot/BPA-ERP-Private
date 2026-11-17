// Owner 1405/08/26: EL009 has 500 pieces per roll; the earlier EL012 decision
// is unchanged. This does not rename stock units or rewrite frozen BOMs.
export const bomUnitApprovals=Object.freeze([
 Object.freeze({code:'EL009',from:'عدد',to:'رول',factor:1/500,source:'تأیید مدیر ۱۴۰۵/۰۸/۲۶؛ هر رول لیبل ۸×۱۰ شامل ۵۰۰ عدد'}),
 Object.freeze({code:'EL012',from:'عدد',to:'رول',factor:1,source:'تأیید مدیر ۱۴۰۵/۰۸/۰۱؛ پاسخ ۱ برای ضریب هر رول'}),
 Object.freeze({code:'EL022',from:'عدد',to:'رول',factor:1/5000,source:'تأیید مدیر ۱۴۰۵/۰۸/۰۱؛ هر رول لیبل پنج‌ونیم در پنج ۵۰۰۰ عدد'}),
 Object.freeze({code:'EC013',from:'عدد',to:'رول',factor:1/10000,source:'تأیید مدیر ۱۴۰۵/۰۸/۰۱؛ هر رول چسب کلیپس ۱۰۰۰۰ عدد و مصرف دانه‌ای در خط'}),
 Object.freeze({code:'EO863',from:'عدد',to:'رول',factor:1/1000,source:'تأیید مدیر ۱۴۰۵/۰۸/۰۴؛ هر دو اندیکاتور چسب‌دار و غیرچسب‌دار، هر رول ۱۰۰۰ عدد؛ فقط برای موجودی با واحد رول'}),
 Object.freeze({code:'EO864',from:'عدد',to:'رول',factor:1/1000,source:'تأیید مدیر ۱۴۰۵/۰۸/۰۴؛ هر دو اندیکاتور چسب‌دار و غیرچسب‌دار، هر رول ۱۰۰۰ عدد؛ محتوای واحد بسته از این پاسخ استنتاج نمی‌شود'}),
 Object.freeze({code:'EO864',from:'عدد',to:'بسته',factor:1/1000,source:'تأیید مدیر ۱۴۰۵/۰۸/۱۹؛ هر بسته اندیکاتور غیرچسب‌دار EO864 یک رول هزار عددی است'}),
]);
export function approvedBomUnitConversion(code,from,to){
 return bomUnitApprovals.find(rule=>rule.code===String(code||'').toUpperCase()&&rule.from===from&&rule.to===to)||null;
}
export function resolveApprovedAssemblyUnit(entity,catalog){
 const approval=catalog?.is_active&&entity.kind==='raw'&&entity.catalog_id===catalog.id&&entity.catalog_code===catalog.code
  &&entity.stock_status==='unit_or_code_missing'?approvedBomUnitConversion(catalog.code,'عدد',catalog.base_unit):null;
 return approval?{...entity,unit:approval.to,stock_status:'linked',unitApproval:approval}:entity;
}
