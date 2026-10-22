// Reviewed crosswalk, not name/fuzzy matching at runtime.
// Mold identities: factory-source-data.ts, «لیست کل قالب‌ها» (1405/06/03).
// Part identities: existing AnbarOnline-derived inventory_catalog, checked against
// the injection source sheets. A missing or conflicting identity stays unresolved;
// absence here must NEVER automatically create a purchase or change a BOM.
export const injectionMoldCatalog = [
 ['CM01','کلیپس M',['HPA-M']], ['CM02','کارتریج M',['EC004']],
 ['CM04','کلیپس L',['HPA-L']], ['CM05','کارتریج L',['EC005']],
 ['CM07','کلیپس XL',['HPA-XL']], ['CM08','کارتریج XL',['EC006']],
 ['CM10','کارتریج S-T',['ETC003']], ['CM12','کارتریج M-T',['ETC001']],
 ['CM14','کارتریج ML-T',['ETC002']],
 ['JM01','کارتریج JNJ',['EJ021','EJ022','EJ023']], ['JM02','اسلایدر JNJ',['EJ003']],
 ['JM03','محافظ کارتریج JNJ',['EJ001']],
 ['JM04','پوشر ۲ چپ آبی سایز ۳٫۸',['EJ012']], ['JM05','پوشر ۲ راست آبی سایز ۳٫۸',['EJ011']],
 ['JM06','پوشر ۱ آبی سایز ۳٫۸',['EJ010']],
 // JM07 says green 3.8 but EJ015 is left 4.1: unresolved, not guessed.
 ['JM08','پوشر ۲ راست سبز سایز ۴٫۱',['EJ014']], ['JM09','پوشر ۱ سبز سایز ۴٫۱',['EJ013']],
 ['JM10','پوشر ۲ چپ طلایی سایز ۳٫۵',['EJ009']], ['JM11','پوشر ۲ راست طلایی سایز ۳٫۵',['EJ008']],
 ['JM12','پوشر ۱ طلایی سایز ۳٫۵',['EJ007']],
 ['SM01','کارتریج استپلر ۶۰P',['ES010']], ['SM02','اسلایدر استپلر ۶۰P',['ES013']],
 ['SM03','پوشر ۳ چپ',['ES012']], ['SM04','پوشر ۳ راست',['ES011']],
 ['SM05','محافظ شفت کوچک',['ES016']], ['SM06','محافظ شفت بزرگ',['ES017']],
 ['TM01','آپرکپ',['ET014','ET015','ET050']], ['TM02','U',['ET016','ET017']],
 ['TM03','H',['ET013']], ['TM04','کلید',['ET021']],
 ['TM05','محافظ شفت',['ET006','ET007']], ['TM06','در آپرکپ',['ET011','ET012']],
 ['TM07','در کانولا ۵',['ET028']], ['TM08','محافظ تیغ',['ET008','ET009','ET010']],
 ['TM09','التراسونیک بالا',['ET043','ET045']],
 ['TM12','التراسونیک پایین',['ET042','ET044']], ['TM13','درب کانولا ۱۰/۱۲',['ET029']],
 ['TM14','قفل کانولا',['ET031']], ['TM15','کانولا ۵',['ET023']],
 ['TM16','کانولا ۱۰',['ET024']], ['TM17','کانولا ۱۲',['ET025']],
 ['TM18','شیر',['ET026']], ['TM19','مغزی شیر',['ET027']],
 // Owner confirmed PC versus steel identities. Never include ET018/ET004/ET005.
 ['TM21','پین و شفت',['ET051','ET052','ET053']],
 ['TOM02','U اپتیکال',['EOT001']], ['TOM03','کانولا اپتیکال',['EOT002']],
].map(([code,name,catalogCodes])=>({code,name,catalogCodes}));

/** Only active, exact master identities can supply an exact catalog identity. */
export function injectionEligibility(item, definitions){
 const references=injectionMoldCatalog.filter(m=>m.catalogCodes.includes(item.code));
 if(!references.length)return {status:'unmapped',molds:[],reason:'اتصال قطعی این کد به قالب در مرجع تطبیق ندارد؛ کسری در فهرست نیاز مواد باقی است.'};
 if(Number(item.isActive)!==1||item.baseUnit!=='عدد')return {status:'unavailable',molds:[],reason:'کالا باید فعال و واحد پایهٔ آن عدد باشد.'};
 const molds=references.flatMap(ref=>{
  const active=definitions.filter(d=>d.category==='mold'&&d.code===ref.code&&d.name===ref.name&&Number(d.isActive)===1);
  return active.length===1?[{id:active[0].id,code:ref.code,name:ref.name}]:[];
 });
 return molds.length?{status:'eligible',molds,reason:''}:{status:'unavailable',molds:[],reason:'قالب متناظر غیرفعال است یا هویت آن با فهرست مرجع تطبیق ندارد.'};
}

export async function readInjectionEligibility(db){
 const [catalog,definitions]=await Promise.all([
  db.prepare('SELECT id,code,name,base_unit AS baseUnit,is_active AS isActive FROM inventory_catalog').all(),
  db.prepare("SELECT id,category,code,name,is_active AS isActive FROM master_definitions WHERE category='mold'").all(),
 ]);
 return new Map(catalog.results.map(item=>[item.id,{...injectionEligibility(item,definitions.results),catalogCode:item.code}]));
}
