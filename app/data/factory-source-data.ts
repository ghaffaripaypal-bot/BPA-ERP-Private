// داده‌های مرجع کارخانه از فایل‌های تأییدشده ۱۴۰۵/۰۶/۰۳.
// این فایل تنها نقطهٔ مرجع قالب‌ها، پرسنل و ماژول‌های مونتاژ است تا فرم‌ها از هم واگرا نشوند.

export type InjectionMoldSource = {
  productGroup: string;
  code: string;
  name: string;
  material: string;
  cavities: string;
};

export const authoritativeInjectionMolds: InjectionMoldSource[] = [
  { productGroup: "کلیپس پلیمری", code: "CM01", name: "کلیپس M", material: "POM", cavities: "4" },
  { productGroup: "کلیپس پلیمری", code: "CM02", name: "کارتریج M", material: "ABS-757K", cavities: "4" },
  { productGroup: "کلیپس پلیمری", code: "CM03", name: "هولدر M", material: "PP", cavities: "4" },
  { productGroup: "کلیپس پلیمری", code: "CM04", name: "کلیپس L", material: "POM", cavities: "4" },
  { productGroup: "کلیپس پلیمری", code: "CM05", name: "کارتریج L", material: "ABS-757K", cavities: "4" },
  { productGroup: "کلیپس پلیمری", code: "CM06", name: "هولدر L", material: "PP", cavities: "4" },
  { productGroup: "کلیپس پلیمری", code: "CM07", name: "کلیپس XL", material: "POM", cavities: "4" },
  { productGroup: "کلیپس پلیمری", code: "CM08", name: "کارتریج XL", material: "ABS-757K", cavities: "4" },
  { productGroup: "کلیپس پلیمری", code: "CM09", name: "هولدر XL", material: "PP", cavities: "4" },
  { productGroup: "کلیپس تیتانیومی", code: "CM10", name: "کارتریج S-T", material: "ABS-757K", cavities: "6" },
  { productGroup: "کلیپس تیتانیومی", code: "CM11", name: "هولدر S-T", material: "ABS-757K", cavities: "4" },
  { productGroup: "کلیپس تیتانیومی", code: "CM12", name: "کارتریج M-T", material: "ABS-757K", cavities: "6" },
  { productGroup: "کلیپس تیتانیومی", code: "CM13", name: "هولدر M-T", material: "ABS-757K", cavities: "4" },
  { productGroup: "کلیپس تیتانیومی", code: "CM14", name: "کارتریج ML-T", material: "ABS-757K", cavities: "6" },
  { productGroup: "کلیپس تیتانیومی", code: "CM15", name: "هولدر ML-T", material: "ABS-757K", cavities: "4" },
  { productGroup: "استپلر JNJ", code: "JM01", name: "کارتریج JNJ", material: "LCP", cavities: "1" },
  { productGroup: "استپلر JNJ", code: "JM02", name: "اسلایدر JNJ", material: "PEI-2120", cavities: "4" },
  { productGroup: "استپلر JNJ", code: "JM03", name: "محافظ کارتریج JNJ", material: "ABS-757K", cavities: "2" },
  { productGroup: "استپلر JNJ", code: "JM04", name: "پوشر ۲ چپ آبی سایز ۳٫۸", material: "PEI-2120", cavities: "16" },
  { productGroup: "استپلر JNJ", code: "JM05", name: "پوشر ۲ راست آبی سایز ۳٫۸", material: "PEI-2120", cavities: "16" },
  { productGroup: "استپلر JNJ", code: "JM06", name: "پوشر ۱ آبی سایز ۳٫۸", material: "PEI-2120", cavities: "16" },
  { productGroup: "استپلر JNJ", code: "JM07", name: "پوشر ۲ چپ سبز سایز ۳٫۸", material: "PEI-2120", cavities: "16" },
  { productGroup: "استپلر JNJ", code: "JM08", name: "پوشر ۲ راست سبز سایز ۴٫۱", material: "PEI-2120", cavities: "16" },
  { productGroup: "استپلر JNJ", code: "JM09", name: "پوشر ۱ سبز سایز ۴٫۱", material: "PEI-2120", cavities: "16" },
  { productGroup: "استپلر JNJ", code: "JM10", name: "پوشر ۲ چپ طلایی سایز ۳٫۵", material: "PEI-2120", cavities: "16" },
  { productGroup: "استپلر JNJ", code: "JM11", name: "پوشر ۲ راست طلایی سایز ۳٫۵", material: "PEI-2120", cavities: "16" },
  { productGroup: "استپلر JNJ", code: "JM12", name: "پوشر ۱ طلایی سایز ۳٫۵", material: "PEI-2120", cavities: "16" },
  { productGroup: "استپلر 60P", code: "SM01", name: "کارتریج استپلر ۶۰P", material: "PPA", cavities: "1" },
  { productGroup: "استپلر 60P", code: "SM02", name: "اسلایدر استپلر ۶۰P", material: "PEI-2210", cavities: "4" },
  { productGroup: "استپلر 60P", code: "SM03", name: "پوشر ۳ چپ", material: "PPA", cavities: "12" },
  { productGroup: "استپلر 60P", code: "SM04", name: "پوشر ۳ راست", material: "PPA", cavities: "12" },
  { productGroup: "استپلر 60P", code: "SM05", name: "محافظ شفت کوچک", material: "PPA", cavities: "2" },
  { productGroup: "استپلر 60P", code: "SM06", name: "محافظ شفت بزرگ", material: "PPA", cavities: "2" },
  { productGroup: "استپلر 60P", code: "SM07", name: "قفل ایمنی بالا", material: "PPA", cavities: "2" },
  { productGroup: "استپلر 60P", code: "SM08", name: "قفل زرد", material: "ABS-757K", cavities: "4" },
  { productGroup: "تروکار", code: "TM01", name: "آپرکپ", material: "PC-121R", cavities: "4+4" },
  { productGroup: "تروکار", code: "TM02", name: "U", material: "ABS-757K", cavities: "4+4" },
  { productGroup: "تروکار", code: "TM03", name: "H", material: "PC-121R", cavities: "8" },
  { productGroup: "تروکار", code: "TM04", name: "کلید", material: "ABS-757K", cavities: "8" },
  { productGroup: "تروکار", code: "TM05", name: "محافظ شفت", material: "ABS-757K", cavities: "4+2" },
  { productGroup: "تروکار", code: "TM06", name: "در آپرکپ", material: "PC-121R", cavities: "5+3" },
  { productGroup: "تروکار", code: "TM07", name: "در کانولا ۵", material: "ABS-757K", cavities: "4" },
  { productGroup: "تروکار", code: "TM08", name: "محافظ تیغ", material: "ABS-757K", cavities: "2+2+2" },
  { productGroup: "تروکار", code: "TM09", name: "التراسونیک بالا", material: "ABS-757K", cavities: "4" },
  { productGroup: "تروکار", code: "TM10", name: "هولدر سیلیکون", material: "PPA", cavities: "2+2+2" },
  { productGroup: "تروکار", code: "TM11", name: "ناخنی", material: "LDPE-MG70", cavities: "8" },
  { productGroup: "تروکار", code: "TM12", name: "التراسونیک پایین", material: "ABS-757K", cavities: "4" },
  { productGroup: "تروکار", code: "TM13", name: "درب کانولا ۱۰/۱۲", material: "PC-121R", cavities: "4" },
  { productGroup: "تروکار", code: "TM14", name: "قفل کانولا", material: "ABS-757K", cavities: "8" },
  { productGroup: "تروکار", code: "TM15", name: "کانولا ۵", material: "PC-121R", cavities: "2" },
  { productGroup: "تروکار", code: "TM16", name: "کانولا ۱۰", material: "PC-121R", cavities: "2" },
  { productGroup: "تروکار", code: "TM17", name: "کانولا ۱۲", material: "PC-121R", cavities: "2" },
  { productGroup: "تروکار", code: "TM18", name: "شیر", material: "PC-121R", cavities: "4" },
  { productGroup: "تروکار", code: "TM19", name: "مغزی شیر", material: "ABS-757K", cavities: "8" },
  { productGroup: "تروکار", code: "TM20", name: "هولدر کانولا", material: "TPE-A60", cavities: "1+1+2" },
  { productGroup: "تروکار", code: "TM21", name: "پین و شفت", material: "PC-121R", cavities: "2+2+9" },
  { productGroup: "تروکار اپتیک", code: "TOM01", name: "در اپتیکال", material: "ABS-757K", cavities: "4" },
  { productGroup: "تروکار اپتیک", code: "TOM02", name: "U اپتیکال", material: "ABS-757K", cavities: "4" },
  { productGroup: "تروکار اپتیک", code: "TOM03", name: "کانولا اپتیکال", material: "PC-121R", cavities: "1" },
];

export type AssemblyModuleSource = { family: "trocar5" | "trocar1012" | "stapler" | "clip"; moduleNo: string; title: string; parts: string[] };

export const assemblyModuleCatalog: AssemblyModuleSource[] = [
  { family: "trocar5", moduleNo: "1", title: "تیغ و شفت", parts: ["تیغ", "شفت PC", "استیل شفت", "فلزی پین", "پین PC", "در آپرکپ", "محافظ شفت", "محافظ تیغ"] },
  { family: "trocar5", moduleNo: "2", title: "ماندرن", parts: ["آپرکپ", "U", "کلید", "کف فنر", "کلید فنر", "پین فنر", "پین PC", "پین استیل"] },
  { family: "trocar5", moduleNo: "3", title: "شیر و کانولا", parts: ["شیر", "کانولا"] },
  { family: "trocar5", moduleNo: "4", title: "مغزی", parts: ["مغزی"] },
  { family: "trocar5", moduleNo: "5", title: "درب و سیلیکون کانولا", parts: ["در کانولا ۵", "سیلیکون بزرگ ۵", "سیلیکون کوچک ۵"] },
  { family: "trocar1012", moduleNo: "1", title: "تیغ و شفت", parts: ["تیغ", "شفت استیل", "محافظ شفت", "محافظ تیغ", "در آپرکپ", "شفت PC"] },
  { family: "trocar1012", moduleNo: "2", title: "ماندرن", parts: ["آپرکپ", "U", "کلید", "فنر و پین", "فنر کلید", "فنر کف", "پین PC", "پین استیل"] },
  { family: "trocar1012", moduleNo: "3", title: "شیر و کانولا", parts: ["کانولا", "شیر"] },
  { family: "trocar1012", moduleNo: "4", title: "مغزی", parts: ["مغزی"] },
  { family: "trocar1012", moduleNo: "5", title: "فنر و درب کانولا", parts: ["فنر کانولا", "درب کانولا"] },
  { family: "trocar1012", moduleNo: "6", title: "قفل و سیلیکون کانولا", parts: ["سیلیکون کانولا", "قفل کانولا"] },
  { family: "trocar1012", moduleNo: "7", title: "ولو چهار تکه", parts: ["سیلیکون ناخنی", "سیلیکون کف", "سیلیکون ۱ تکه", "هولدر نهایی", "هولدر میانی", "هولدر کف", "سیلیکون ۴ تکه", "سیلیکون ساپورت"] },
  { family: "trocar1012", moduleNo: "8", title: "التراسونیک", parts: ["التراسونیک بالا", "التراسونیک پایین"] },
  { family: "trocar1012", moduleNo: "بسته‌بندی", title: "بسته‌بندی اولیه", parts: ["تایوک", "لیبل ۴ تکه", "لیبل اندیکاتور", "هولدر نگهدارنده"] },
  { family: "stapler", moduleNo: "1", title: "ربات پوشر", parts: ["کارتریج", "پوشر راست", "پوشر چپ"] },
  { family: "stapler", moduleNo: "2", title: "ربات سوزن", parts: ["ربات پوشر", "منگنه سایز ۳", "منگنه سایز ۳٫۵", "منگنه سایز ۴"] },
  { family: "stapler", moduleNo: "3", title: "مونتاژ هولدر فلزی محصول نهایی", parts: ["ربات سوزن", "فنر کارتریج", "هولدر کارتریج", "اسلایدر"] },
  { family: "stapler", moduleNo: "4", title: "مونتاژ هولدر فلزی فایر", parts: ["ربات سوزن", "هولدر کارتریج", "اسلایدر"] },
  { family: "stapler", moduleNo: "5", title: "پیش تولید انویل", parts: ["انویل", "رابط فک کوچک", "اتصال رابط فک"] },
  { family: "stapler", moduleNo: "6", title: "پیش تولید رابط بزرگ", parts: ["رابط فک بزرگ", "اتصال رابط فک"] },
  { family: "stapler", moduleNo: "7", title: "پیش تولید اچ", parts: ["اچ کوچک", "اچ بزرگ"] },
  { family: "stapler", moduleNo: "8", title: "پیش تولید تیغ", parts: ["تیغ استپلر", "قفل"] },
  { family: "stapler", moduleNo: "9", title: "مونتاژ فک فلزی", parts: ["پیش تولید انویل", "پیش تولید رابط بزرگ", "پیش تولید اچ", "پیش تولید تیغ", "شفت", "محافظ شفت کوچک", "محافظ شفت بزرگ", "لوله فلزی", "کلاهک ایمنی"] },
  { family: "stapler", moduleNo: "10", title: "پرچ بغل", parts: ["مونتاژ فک فلزی", "پین پرچ بغل"] },
  { family: "stapler", moduleNo: "11", title: "تست عملکرد 1", parts: ["لوله نصفه"] },
  { family: "stapler", moduleNo: "12", title: "پرچ نهایی هولدر و فک فلزی", parts: ["پرچ بغل", "مونتاژ هولدر فلزی محصول نهایی", "پین پرچ کارتریج"] },
  { family: "stapler", moduleNo: "13", title: "بسته بندی", parts: ["پرچ نهایی هولدر و فک فلزی", "ماژول فایر", "بلیستر", "تایوک", "اندیکاتور", "لیبل محصول", "لیبل ۴ تکه", "محافظ قفل", "برچسب اصالت"] },
  { family: "clip", moduleNo: "1", title: "مونتاژ کلیپس", parts: ["کلیپس L", "کارتریج L", "کاور L", "کلیپس M", "کارتریج M", "کاور M", "کلیپس XL", "کارتریج XL", "کاور XL"] },
  { family: "clip", moduleNo: "2", title: "بسته‌بندی کلیپس", parts: ["چسب کلیپس", "بلیستر", "لیبل محصول", "اندیکاتور", "کاغذ گرید پیپر", "تایوک"] },
];

export type PersonnelSource = { fullName: string; jobTitle: string; workplace: string };

export const authoritativePersonnel: PersonnelSource[] = [
  ["فاطمه رستمی", "کارمند اداری", "اداری"], ["سکینه عبدلی", "کنترل کیفیت", "کلین روم"], ["نگار قوام زاده", "انباردار", "سوله"],
  ["قربانعلی مومیوند", "تاسیسات", "سوله"], ["مژگان عزیزی", "سرپرست مونتاژ", "کلین روم"], ["شیوا رجبی", "مونتاژکار", "کلین روم"],
  ["خاطره کریمی", "کنترل کیفیت", "کلین روم"], ["امیرحسین امینی", "خدمات", "کلین روم"], ["ناصر رحیمی", "نگهبان", "سوله"],
  ["محمدولی باجلان", "تاسیسات", "سوله"], ["زهرا منصوری", "مونتاژکار", "کلین روم"], ["محمد عارف نیا", "تزریق کار", "کلین روم"],
  ["سمیه خزائی", "مونتاژکار", "کلین روم"], ["فیروزه بهرامی رضایی", "مونتاژکار", "کلین روم"], ["سمانه ملک زاده", "کنترل کیفیت", "کلین روم"],
  ["یاسمین سقائیان", "کارمند اداری", "اداری"], ["مهرسا محمدی", "مونتاژکار", "کلین روم"], ["مینا باریکانی", "مسئول فنی", "اداری"],
  ["مهتاب قوردوئی میلان", "مونتاژکار", "کلین روم"], ["اسحاق اسماعیل پورپنجک", "خدمات", "اداری"], ["یزدان شش یکانی", "سرپرست تولید", "کلین روم"],
  ["مریم خوشدل کیسم جوکل", "مونتاژکار", "کلین روم"], ["مهوش یوسفوند", "مونتاژکار", "کلین روم"], ["زهره قدیانی", "مونتاژکار", "کلین روم"],
  ["میترا محمدی", "مونتاژکار", "کلین روم"], ["مصطفی شعبانپور", "مدیر پروژه دندانی", "آزمایشگاه"], ["خدیجه برکی", "مونتاژکار", "کلین روم"],
  ["ساناز حقیقت نیا", "مونتاژکار", "کلین روم"], ["فاطمه ارغون دو", "مونتاژکار", "کلین روم"], ["حدیثه حبیب خدایی", "مونتاژکار", "کلین روم"],
  ["شیوا غابشی پور", "مونتاژکار", "کلین روم"], ["زهرا امیری", "مونتاژکار", "کلین روم"], ["مریم وحدتی", "مونتاژکار", "کلین روم"],
  ["محبوبه باقری", "مونتاژکار", "کلین روم"], ["سمیه ساعی کوسه صفر", "مونتاژکار", "کلین روم"], ["عاطفه کیانی", "مونتاژکار", "کلین روم"],
  ["آمنه دانشی کهن", "بسته بندی", "سوله"], ["فرزانه شیخ مطهر واحدی", "انباردار", "کلین روم"], ["زهره عزیزی", "مونتاژکار", "کلین روم"],
  ["زهرا کیانی", "مونتاژکار", "کلین روم"], ["افسانه سادات کبیری", "مونتاژکار", "کلین روم"], ["مریم پرنیا جمایران", "مونتاژکار", "کلین روم"],
  ["لیلا معرف زاده", "مونتاژکار", "کلین روم"], ["امیرمهدی عارف نیا", "تزریق کار", "کلین روم"], ["احسان پهلون زاده", "خدمات", "سوله"],
  ["امین فلاحی غیاث آبادی", "تزریق کار", "کلین روم"],
].map(([fullName, jobTitle, workplace]) => ({ fullName, jobTitle, workplace }));

export function isAssemblyPersonnel(person: { fullName: string; department: string; jobTitle: string; isActive: number | boolean }) {
  if (!person.isActive) return false;
  const normalize = (value: string) => value.replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[\s‌‍]+/g, "");
  const title = normalize(person.jobTitle);
  const department = normalize(person.department);
  const assemblyTitle = /مونتاژ|بستهبندی|سرپرستتولید/.test(title);
  const otherTitle = /انبار|تزریق|کنترلکیفیت|خدمات|اداری|نگهبان|تاسیسات|مسئولفنی/.test(title);
  if (otherTitle) return false;
  if (assemblyTitle || /مونتاژ/.test(department)) return true;
  // Generic titles may have replaced the imported job title; match the exact
  // authoritative identity, never manufacture a personnel record or guess names.
  const source = authoritativePersonnel.find(row => normalize(row.fullName) === normalize(person.fullName));
  return Boolean(source && /مونتاژ|بستهبندی|سرپرستتولید/.test(normalize(source.jobTitle)));
}

export function assemblyFamilyForProduct(productName: string): AssemblyModuleSource["family"] | "" {
  const normalized = productName.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).toLowerCase();
  if (/استپلر|stapler|60p/.test(normalized)) return "stapler";
  if (/کلیپس|هموکلیپس|hemoclip/.test(normalized)) return "clip";
  if (/تروکار|trocar/.test(normalized)) return /(^|\D)5(\D|$)/.test(normalized) && !/اپتیک|optic/.test(normalized) ? "trocar5" : "trocar1012";
  return "";
}

export function moduleLabel(module: AssemblyModuleSource, productName: string) {
  const normalized = productName.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
  const size = ["5", "10", "12"].find((value) => new RegExp(`(^|\\D)${value}(\\D|$)`).test(normalized));
  const suffix = module.family.startsWith("trocar") && size ? ` — سایز ${size}` : module.family === "stapler" ? " — استپلر ۶۰P" : module.family === "clip" ? " — هموکلیپس" : "";
  const displayNo = module.moduleNo.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
  return `${module.moduleNo === "بسته‌بندی" ? "مرحله" : "ماژول"} ${displayNo} — ${module.title}${suffix}`;
}

export function modulesForProduct(productName: string) {
  const family = assemblyFamilyForProduct(productName);
  const clipSize = /\b(XLarge|XL)\b/i.test(productName) ? "XL"
    : /\b(Large|L)\b/i.test(productName) ? "L"
      : /\b(Medium|M)\b/i.test(productName) ? "M" : "";
  return family ? assemblyModuleCatalog.filter((module) => module.family === family).map((module) => ({
    ...module,
    parts: family === "clip" && clipSize ? module.parts.filter(part => !/\s(M|L|XL)$/.test(part) || part.endsWith(` ${clipSize}`)) : module.parts,
    label: moduleLabel(module, productName),
  })) : [];
}
