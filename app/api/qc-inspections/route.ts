import { validateQcVisits } from "../../lib/qc-visits.mjs";
import { getD1 } from "../../../db";
import { writeAudit } from "../../../db/audit";
import { AuthUser, hasRolePermission, isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import incomingSeedData from "./incoming-seeds.generated.json";

type TemplateSeed = { id: string; name: string; stage: string; productPattern: string; modulePattern?: string; sourceType: string; items: Array<[string, string, string, string, number | null, number | null, string, string?, string?]> };
const OFFICIAL_CONTROLLED_CURRENT = "Official Controlled Current";

const seeds: TemplateSeed[] = [
  { id: "QCT-INCOMING-GENERAL", name: "کنترل کیفی اقلام ورودی", stage: "incoming", productPattern: "*", sourceType: "", items: [
    ["شکل ظاهری", "سلامت ظاهری", "عدم شکستگی، ترک، پلیسه، آلودگی یا آسیب ظاهری", "pass_fail", null, null, ""],
    ["شکل ظاهری", "تزریق کامل", "قطعه کامل تزریق شده و کسری تزریق نداشته باشد", "pass_fail", null, null, ""],
    ["شکل ظاهری", "تطابق رنگ", "رنگ قطعه با نمونه یا مشخصات فنی مصوب مطابقت داشته باشد", "pass_fail", null, null, ""],
    ["آزمون", "تست پرس التراسونیک", "پس از پرس التراسونیک شکستگی یا آسیب ایجاد نشود", "pass_fail", null, null, ""],
    ["مدارک", "تطابق مشخصات و Lot", "نام، کد، تأمین‌کننده، Lot و تعداد با مدارک ورودی تطابق داشته باشد", "pass_fail", null, null, ""],
  ]},
  { id: "QCT-INJECTION-GENERAL", name: "کنترل قطعات تزریقی", stage: "injection", productPattern: "*", sourceType: "injection", items: [
    ["ظاهری", "سلامت سطح و شکل قطعه", "بدون پلیسه، ترک، سوختگی، تغییر رنگ، حفره یا دفرمگی", "pass_fail", null, null, ""],
    ["تزریق", "کامل بودن تزریق", "تمام جزئیات و نواحی قطعه کامل تزریق شده باشد", "pass_fail", null, null, ""],
    ["ابعادی", "ابعاد بحرانی", "مطابق نقشه و پروتکل کنترل قطعه", "pass_fail", null, null, ""],
    ["عملکرد", "مونتاژ یا فیت آزمایشی", "قطعه بدون گیر، شکستگی یا لقی غیرمجاز مونتاژ شود", "pass_fail", null, null, ""],
    ["مواد", "تطابق ماده و رنگ", "گرید ماده، مستربچ/پیگمنت و Lot با برنامه تزریق مطابق باشد", "pass_fail", null, null, ""],
  ]},
  { id: "QCT-TROCAR-INPROCESS", name: "بازرسی حین تولید تروکار 5/10/12", stage: "in_process", productPattern: "تروکار", sourceType: "production", items: [
    ["مونتاژ", "پرس التراسونیک", "جوش صحیح؛ قطعات و سیلیکون دفرمه یا شکسته نشوند", "pass_fail", null, null, ""],
    ["مونتاژ", "کانولا و قفل کانولا", "مونتاژ صحیح، سلامت ظاهری و عملکرد روان", "pass_fail", null, null, ""],
    ["مونتاژ", "ولو و سیلیکون", "قرارگیری صحیح، بدون پارگی، آلودگی یا نشتی", "pass_fail", null, null, ""],
    ["عملکرد", "ماندرن و کلید", "ماندرن روان، کلید بدون هرزی و اجزای متحرک سالم باشند", "pass_fail", null, null, ""],
    ["نشتی", "آزمون نشتی", "عدم نشتی کانولا، شیر، مغزی و محل پرس التراسونیک", "pass_fail", null, null, ""],
    ["نشتی", "فشار آزمون", "فشار 10 تا 60 Pa به مدت 12 ثانیه و کنترل در چهار جهت", "number", 10, 60, "Pa"],
    ["نهایی", "روغن‌کاری", "روغن‌کاری به اندازه و صحیح انجام شده باشد", "pass_fail", null, null, ""],
    ["نهایی", "چاپ و ظاهر", "چاپ سایز و برند خوانا؛ محصول تمیز و بدون پلیسه یا زدگی", "pass_fail", null, null, ""],
  ]},
  { id: "QCT-TROCAR-FINAL-10", name: "کنترل نهایی تروکار سایز 10", stage: "final", productPattern: "تروکار 10", sourceType: "packaging", items: [
    ["جعبه", "چاپ جعبه", "اطلاعات چاپ‌شده دقیق، کامل و خوانا باشد", "pass_fail", null, null, ""],
    ["جعبه", "برچسب کف جعبه", "در محل صحیح نصب و اطلاعات آن دقیق و خوانا باشد", "pass_fail", null, null, ""],
    ["جعبه", "چیدمان محصول", "6 عدد محصول به‌درستی در جعبه قرار گرفته باشد", "pass_fail", null, null, ""],
    ["جعبه", "سلامت جعبه", "بدون پارگی، آلودگی یا آسیب ظاهری", "pass_fail", null, null, ""],
    ["جعبه", "وزن جعبه تکمیل‌شده", "840 ± 20 گرم", "number", 820, 860, "گرم"],
    ["کارتن مادر", "برچسب کارتن مادر", "در محل صحیح نصب و اطلاعات چاپ‌شده دقیق و خوانا باشد", "pass_fail", null, null, ""],
    ["کارتن مادر", "سلامت کارتن مادر", "بدون پارگی و آلودگی باشد", "pass_fail", null, null, ""],
    ["کارتن مادر", "تعداد جعبه", "12 عدد جعبه در کارتن مادر قرار گرفته باشد", "pass_fail", null, null, ""],
    ["کارتن مادر", "برچسب تعیین سایز", "برچسب سایز صحیح و خوانا نصب شده باشد", "pass_fail", null, null, ""],
  ]},
  { id: "QCT-TROCAR-FINAL-12", name: "کنترل نهایی تروکار سایز 12", stage: "final", productPattern: "تروکار 12", sourceType: "packaging", items: [
    ["جعبه", "چاپ و لیبل جعبه", "اطلاعات چاپ و لیبل دقیق، کامل و خوانا باشد", "pass_fail", null, null, ""],
    ["جعبه", "چیدمان محصول", "تعداد محصول مطابق دستور بسته‌بندی و چیدمان صحیح باشد", "pass_fail", null, null, ""],
    ["جعبه", "سلامت جعبه", "بدون پارگی، آلودگی یا آسیب ظاهری", "pass_fail", null, null, ""],
    ["جعبه", "وزن جعبه تکمیل‌شده", "مطابق استاندارد وزن مصوب تروکار 12", "pass_fail", null, null, ""],
    ["کارتن مادر", "برچسب و سلامت کارتن", "برچسب صحیح؛ کارتن بدون پارگی و آلودگی باشد", "pass_fail", null, null, ""],
    ["کارتن مادر", "تعداد جعبه", "مطابق دستور بسته‌بندی محصول", "pass_fail", null, null, ""],
  ]},
  { id: "QCT-TROCAR-5-INPROCESS", name: "بازرسی حین تولید تروکار سایز 5", stage: "in_process", productPattern: "تروکار 5", sourceType: "production", items: [
    ["ظاهری", "سلامت و تمیزی قطعات", "بدون پلیسه، شکستگی، آلودگی، زدگی یا تغییر رنگ", "pass_fail", null, null, "", "بازرسی چشمی", "هر ساعت"],
    ["مونتاژ", "صحت مونتاژ ماژول", "ترتیب و جهت قطعات مطابق دستورالعمل ماژول", "pass_fail", null, null, "", "نمونه مرجع", "هر ساعت"],
    ["عملکرد", "حرکت ماندرن و کلید", "حرکت روان، بدون گیر و لقی غیرمجاز", "pass_fail", null, null, "", "تست دستی", "هر ساعت"],
    ["عملکرد", "قفل کانولا", "قفل و آزادسازی صحیح و ایمن", "pass_fail", null, null, "", "تست عملکرد", "هر ساعت"],
    ["نشتی", "آزمون نشتی", "بدون نشتی در محل ولو، کانولا و پرس", "pass_fail", null, null, "", "دستگاه تست نشتی", "ابتدا و هر ساعت"],
  ]},
  { id: "QCT-TROCAR-10-INPROCESS", name: "بازرسی حین تولید تروکار سایز 10", stage: "in_process", productPattern: "تروکار 10", sourceType: "production", items: [
    ["ظاهری", "سلامت و تمیزی قطعات", "بدون پلیسه، شکستگی، آلودگی یا دفرمگی", "pass_fail", null, null, "", "بازرسی چشمی", "هر ساعت"],
    ["پرس", "پرس التراسونیک", "جوش کامل و یکنواخت؛ بدون سوختگی یا شکستگی", "pass_fail", null, null, "", "بازرسی و تست دستی", "ابتدا و هر ساعت"],
    ["مونتاژ", "ولو و سیلیکون چهار تکه", "قرارگیری صحیح، بدون پارگی، پیچش یا آلودگی", "pass_fail", null, null, "", "لوپ و نمونه مرجع", "هر ساعت"],
    ["عملکرد", "ماندرن، کانولا و قفل", "حرکت روان و قفل‌شدن صحیح", "pass_fail", null, null, "", "تست دستی", "هر ساعت"],
    ["نشتی", "فشار آزمون", "کنترل نشتی طبق پروتکل مصوب", "number", 10, 60, "Pa", "دستگاه تست نشتی", "ابتدا و هر ساعت"],
  ]},
  { id: "QCT-TROCAR-12-INPROCESS", name: "بازرسی حین تولید تروکار سایز 12", stage: "in_process", productPattern: "تروکار 12", sourceType: "production", items: [
    ["ظاهری", "سلامت و تمیزی قطعات", "بدون پلیسه، شکستگی، آلودگی یا دفرمگی", "pass_fail", null, null, "", "بازرسی چشمی", "هر ساعت"],
    ["پرس", "پرس التراسونیک", "جوش کامل و یکنواخت؛ بدون سوختگی یا شکستگی", "pass_fail", null, null, "", "بازرسی و تست دستی", "ابتدا و هر ساعت"],
    ["مونتاژ", "ولو، سیلیکون و کانولا", "جهت و تعداد قطعات صحیح؛ بدون پارگی و آلودگی", "pass_fail", null, null, "", "لوپ و نمونه مرجع", "هر ساعت"],
    ["عملکرد", "ماندرن، کلید و قفل کانولا", "حرکت روان و قفل‌شدن صحیح", "pass_fail", null, null, "", "تست دستی", "هر ساعت"],
    ["نشتی", "آزمون نشتی", "عدم نشتی در چهار جهت طبق پروتکل", "pass_fail", null, null, "", "دستگاه تست نشتی", "ابتدا و هر ساعت"],
  ]},
  { id: "QCT-HEMOCLIP-INPROCESS", name: "بازرسی حین تولید هموکلیپس", stage: "in_process", productPattern: "هموکلیپس", sourceType: "production", items: [
    ["ظاهری", "سلامت کلیپس‌ها", "بدون شکستگی، پلیسه، تابیدگی یا آلودگی", "pass_fail", null, null, "", "لوپ و بازرسی چشمی", "هر ساعت"],
    ["ابعادی", "تطابق سایز Medium/Large/XLarge", "ابعاد و رنگ مطابق نمونه مصوب", "pass_fail", null, null, "", "کولیس و نمونه مرجع", "هر بچ"],
    ["مونتاژ", "قرارگیری کلیپس در کارتریج", "جهت، تعداد و نشستن کلیپس‌ها صحیح باشد", "pass_fail", null, null, "", "بازرسی چشمی", "هر ساعت"],
    ["عملکرد", "تست باز و بسته شدن", "عملکرد روان و بسته‌شدن کامل کلیپس", "pass_fail", null, null, "", "ابزار تست عملکرد", "هر ساعت"],
  ]},
  { id: "QCT-STAPLER-INPROCESS", name: "بازرسی حین تولید استپلر 60P", stage: "in_process", productPattern: "استپلر 60P", sourceType: "production", items: [
    ["ظاهری", "سلامت قطعات و بدنه", "بدون ترک، پلیسه، شکستگی، آلودگی یا تغییر رنگ", "pass_fail", null, null, "", "بازرسی چشمی", "هر ساعت"],
    ["مونتاژ", "مونتاژ شفت، دسته و مکانیزم", "ترتیب قطعات، پین‌ها و فنرها مطابق دستورالعمل", "pass_fail", null, null, "", "نمونه مرجع", "هر ساعت"],
    ["کارتریج", "نصب و قفل کارتریج 60P", "نصب، قفل و آزادسازی صحیح", "pass_fail", null, null, "", "تست دستی", "هر ساعت"],
    ["عملکرد", "شلیک و برگشت مکانیزم", "شلیک کامل، حرکت روان و بازگشت صحیح", "pass_fail", null, null, "", "فیکسچر تست", "هر ساعت"],
  ]},
  { id: "QCT-STAPLER-FINAL", name: "کنترل نهایی استپلر 60P", stage: "final", productPattern: "استپلر 60P", sourceType: "packaging", items: [
    ["بسته", "سلامت Tyvek و سیل", "چاپ، سیل و پاکت سالم و بدون آلودگی", "pass_fail", null, null, "", "بازرسی چشمی", "هر بچ"],
    ["جعبه", "تعداد بسته در جعبه", "6 بسته در هر جعبه", "pass_fail", null, null, "", "شمارش", "هر جعبه"],
    ["جعبه", "وزن جعبه", "600 ± 20 گرم", "number", 580, 620, "گرم", "ترازو", "هر جعبه"],
    ["کارتن", "تعداد جعبه در کارتن", "20 جعبه در کارتن مادر", "pass_fail", null, null, "", "شمارش", "هر کارتن"],
    ["کارتن", "وزن کارتن مادر", "12165 ± 20 گرم", "number", 12145, 12185, "گرم", "ترازو", "هر کارتن"],
  ]},
  { id: "QCT-HEMOCLIP-FINAL", name: "کنترل نهایی هموکلیپس", stage: "final", productPattern: "هموکلیپس", sourceType: "packaging", items: [
    ["چاپ", "چاپ جت و لیبل", "اطلاعات محصول، سایز و Lot کامل و خوانا", "pass_fail", null, null, "", "بازرسی چشمی", "هر بچ"],
    ["جعبه", "تعداد بسته در جعبه", "14 بسته در جعبه", "pass_fail", null, null, "", "شمارش", "هر جعبه"],
    ["جعبه", "وزن جعبه Large", "600 ± 20 گرم", "number", 580, 620, "گرم", "ترازو", "هر جعبه"],
    ["کارتن", "تعداد جعبه در کارتن", "50 جعبه در کارتن مادر", "pass_fail", null, null, "", "شمارش", "هر کارتن"],
    ["کارتن", "وزن کارتن Large", "9250 ± 20 گرم", "number", 9230, 9270, "گرم", "ترازو", "هر کارتن"],
  ]},
  { id: "QCT-FINAL-GENERAL", name: "کنترل نهایی عمومی محصول", stage: "final", productPattern: "*", sourceType: "packaging", items: [
    ["محصول", "تطابق محصول و Lot", "نام، مدل، تعداد و Lot با بچ بسته‌بندی مطابق باشد", "pass_fail", null, null, ""],
    ["بسته‌بندی", "سلامت بسته‌بندی و لیبل", "بسته‌بندی سالم و اطلاعات لیبل کامل و خوانا باشد", "pass_fail", null, null, ""],
    ["کارتن", "چیدمان و کارتن مادر", "چیدمان، تعداد و کارتن مطابق دستورالعمل مصوب محصول باشد", "pass_fail", null, null, ""],
  ]},
];

seeds.push(...incomingSeedData.map((template) => ({
  id: template.id,
  name: template.name,
  stage: "incoming",
  productPattern: template.productPattern,
  modulePattern: "*",
  sourceType: "",
  items: template.items.map((item) => [item.category, item.criterion, item.specification, "pass_fail", null, null, "", item.methodTool, item.checkFrequency]),
} satisfies TemplateSeed)));

const hourly = "هر ساعت / نمونه ۱۰ عددی";
const trocarSharedModules: Array<{ modulePattern: string; title: string; items: TemplateSeed["items"] }> = [
  { modulePattern: "ماژول ۱", title: "تیغ و شفت", items: [
    ["مونتاژ", "قرار دادن تیغ در شفت", "تیغ درست در شفت قرار گرفته باشد", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
    ["مونتاژ", "جاگذاری محافظ تیغ در محافظ شفت", "هنگام جاگذاری شکستگی ایجاد نشود", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
    ["مونتاژ", "جاگذاری درب آپرکپ روی محافظ شفت", "درب آپرکپ روی محافظ شفت روان باشد", "pass_fail", null, null, "", "تست دستی", hourly],
    ["مونتاژ", "مونتاژ تیغ و شفت درون محافظ", "تیغ و شفت درون محافظ شفت روان باشد", "pass_fail", null, null, "", "تست دستی", hourly],
    ["پرس", "پرس قطعه H روی شفت", "جاگذاری صحیح؛ H شل یا دفرمه نشود", "pass_fail", null, null, "", "بازرسی چشمی و تست دستی", hourly],
  ]},
  { modulePattern: "ماژول ۲", title: "ماندرن", items: [
    ["مونتاژ", "مونتاژ کلید روی آپرکپ", "کلید هرز نباشد و تأخیر نداشته باشد", "pass_fail", null, null, "", "تست دستی", hourly],
    ["پرس", "پرس درب آپرکپ روی آپرکپ", "درب کامل و بدون درز بسته شود؛ قطعات دفرمه نشوند و پرس و فیکسچر تنظیم باشد", "pass_fail", null, null, "", "بازرسی چشمی و فیکسچر", hourly],
    ["عملکرد", "تست ماندرن", "ماندرن داخل کانولا روان حرکت کند", "pass_fail", null, null, "", "تست دستی", hourly],
    ["ظاهری", "چاپ سایز", "چاپ سایز موجود و خوانا باشد", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
  ]},
  { modulePattern: "ماژول ۳", title: "شیر", items: [
    ["مونتاژ", "نصب شیر روی کانولا", "شیر کج نباشد، کامل روی کانولا جاگذاری شود و مقدار حلال برای نصب مناسب باشد", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
  ]},
  { modulePattern: "ماژول ۴", title: "مغزی شیر", items: [
    ["مونتاژ", "نصب مغزی شیر", "روغن سیلیکون کافی باشد و مغزی شیر روان باز و بسته شود", "pass_fail", null, null, "", "بازرسی چشمی و تست دستی", hourly],
  ]},
  { modulePattern: "ماژول ۵", title: "فنر و درب کانولا", items: [
    ["مونتاژ", "جاگذاری فنرها درون درب کانولا", "فنرها روی پایه‌های صحیح قرار گیرند، دفرمه نباشند و پایه‌های فنر کامل تزریق شده باشند", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
  ]},
  { modulePattern: "ماژول ۶", title: "قفل و پرس کانولا", items: [
    ["مونتاژ", "جاگذاری قفل‌های کانولا روی فنرها", "قفل‌ها صحیح جاگذاری شوند و فنر داخل قفل سفت یا گیرکرده نباشد", "pass_fail", null, null, "", "بازرسی چشمی و تست دستی", hourly],
    ["مونتاژ", "قرارگیری صحیح سیلیکون", "سیلیکون بدون پارگی، آلودگی و کثیفی و با جهت صحیح مونتاژ شود", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
    ["پرس", "پرس کانولا", "درب کانولا پس از پرس باز نشود، قطعات دفرمه نشوند و پرس و فیکسچر تنظیم باشند", "pass_fail", null, null, "", "پرس و فیکسچر", hourly],
  ]},
  { modulePattern: "ماژول ۷", title: "ولو", items: [
    ["مونتاژ", "مونتاژ ناخنی و سیلیکون کف روی هولدر", "قطعات تمیز و بدون پلیسه یا شکستگی و سیلیکون بدون پارگی باشد", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
    ["مونتاژ", "مونتاژ سیلیکون ۴تکه روی هولدر", "چیدمان صحیح و بدون پارگی، آلودگی یا شکستگی هولدر باشد", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
  ]},
  { modulePattern: "ماژول ۸", title: "التراسونیک", items: [
    ["پرس", "پرس التراسونیک ۴تکه و ناخنی", "قطعات و سیلیکون هنگام پرس دفرمه نشوند", "pass_fail", null, null, "", "بازرسی چشمی و تست دستی", hourly],
    ["پرس", "پرس التراسونیک یک‌تکه و ناخنی", "قطعات و سیلیکون هنگام پرس دفرمه نشوند", "pass_fail", null, null, "", "بازرسی چشمی و تست دستی", hourly],
    ["پرس", "پرس التراسونیک پایین و بالا", "جوش صحیح و بدون درز باشد و ولو روان حرکت کند", "pass_fail", null, null, "", "بازرسی و تست عملکرد", hourly],
  ]},
  { modulePattern: "ماژول ۹", title: "تست عملکرد", items: [
    ["ظاهری", "چک ظاهری", "محصول تمیز، بدون زدگی یا پلیسه و مونتاژ نهایی صحیح باشد", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
    ["عملکرد", "چک عملکرد تروکار", "کلید هرز نباشد؛ ماندرن روان باشد؛ درب کانولا باز و ماندرن خارج نشود؛ سیلیکون‌ها سالم باشند", "pass_fail", null, null, "", "تست دستی", hourly],
  ]},
  { modulePattern: "ماژول ۱۰", title: "تست نشتی", items: [
    ["نشتی", "تست نشتی", "کانولا، شیر، مغزی و محل‌های التراسونیک نشتی نداشته باشند", "pass_fail", null, null, "", "دستگاه تست نشتی", "ابتدای کار و هر ساعت / نمونه ۱۰ عددی"],
    ["نشتی", "فشار آزمون", "فشار ۱۰ تا ۶۰ Pa به مدت ۱۲ ثانیه، با شفت ۵ میلی‌متر و در چهار جهت", "number", 10, 60, "Pa", "دستگاه تست نشتی", "ابتدای کار و هر ساعت / نمونه ۱۰ عددی"],
    ["نهایی", "روغن نهایی", "روغن‌کاری به اندازه و صحیح انجام شود", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
  ]},
];

for (const size of [10, 12]) {
  for (const [index, module] of trocarSharedModules.entries()) {
    seeds.push({
      id: `QCT-FR-QC-02-TROCAR-${size}-M${String(index + 1).padStart(2, "0")}`,
      name: `FR-QC-02 · بازنگری 02 · تروکار سایز ${size} · ${module.title}`,
      stage: "in_process", productPattern: `تروکار ${size}`, modulePattern: module.modulePattern,
      sourceType: "production", items: module.items,
    });
  }
}

const trocar5Modules: Array<{ modulePattern: string; title: string; items: TemplateSeed["items"] }> = [
  ...trocarSharedModules.slice(0, 4),
  { modulePattern: "ماژول ۵", title: "سیلیکون و پرس کانولا", items: [
    ["مونتاژ", "قرارگیری صحیح سیلیکون‌ها", "سیلیکون‌ها در محل صحیح و بدون پارگی یا آلودگی قرار گیرند", "pass_fail", null, null, "", "بازرسی چشمی", hourly],
    ["پرس", "جاگذاری درب و پرس کانولا", "درب صحیح جاگذاری و پرس کامل و بدون دفرمگی باشد", "pass_fail", null, null, "", "پرس و فیکسچر", hourly],
  ]},
  { modulePattern: "ماژول ۶", title: "تست عملکرد", items: trocarSharedModules[8].items },
  { modulePattern: "ماژول ۷", title: "تست نشتی", items: [
    ["نشتی", "تست نشتی", "کانولا، شیر و مغزی نشتی نداشته باشند", "pass_fail", null, null, "", "دستگاه تست نشتی", "ابتدای کار و هر ساعت / نمونه ۱۰ عددی"],
    ["نشتی", "فشار آزمون", "فشار سایز ۵ از ۵ تا ۲۰ Pa به مدت ۱۰ ثانیه", "number", 5, 20, "Pa", "دستگاه تست نشتی", "ابتدای کار و هر ساعت / نمونه ۱۰ عددی"],
  ]},
];
for (const [index, module] of trocar5Modules.entries()) {
  seeds.push({ id: `QCT-FR-QC-02-TROCAR-5-M${String(index + 1).padStart(2, "0")}`,
    name: `FR-QC-02 · بازنگری 02 · تروکار سایز 5 · ${module.title}`,
    stage: "in_process", productPattern: "تروکار 5", modulePattern: module.modulePattern,
    sourceType: "production", items: module.items });
}

function canInspect(user: AuthUser) { return user.roleTitle.includes("QC"); }
function canManage(user: AuthUser) { return isProductionManager(user) || /سرپرست.*QC/.test(user.roleTitle); }
function text(payload: Record<string, unknown>, key: string) { return String(payload[key] ?? "").trim(); }

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_templates (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL,
      stage TEXT NOT NULL, product_pattern TEXT NOT NULL DEFAULT '*', module_pattern TEXT NOT NULL DEFAULT '*', source_type TEXT NOT NULL DEFAULT '',
      governance_status TEXT NOT NULL DEFAULT 'Candidate', erp_ready INTEGER NOT NULL DEFAULT 0,
      product_id TEXT NOT NULL DEFAULT '', product_family TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1, created_by_user_id TEXT NOT NULL DEFAULT 'system',
      created_by_name TEXT NOT NULL DEFAULT 'سیستم', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_template_items (id TEXT PRIMARY KEY NOT NULL, template_id TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0, category TEXT NOT NULL DEFAULT '', criterion TEXT NOT NULL,
      specification TEXT NOT NULL DEFAULT '', result_type TEXT NOT NULL DEFAULT 'pass_fail',
      options_json TEXT NOT NULL DEFAULT '[]', min_value REAL, max_value REAL, unit TEXT NOT NULL DEFAULT '',
      method_tool TEXT NOT NULL DEFAULT '', check_frequency TEXT NOT NULL DEFAULT '',
      is_required INTEGER NOT NULL DEFAULT 1)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_inspections (id TEXT PRIMARY KEY NOT NULL,
      inspection_no TEXT NOT NULL UNIQUE, template_id TEXT NOT NULL, template_name TEXT NOT NULL,
      stage TEXT NOT NULL, source_release_id TEXT NOT NULL DEFAULT '', product_name TEXT NOT NULL,
      lot_number TEXT NOT NULL DEFAULT '', supplier_name TEXT NOT NULL DEFAULT '', module_name TEXT NOT NULL DEFAULT '', part_name TEXT NOT NULL DEFAULT '', trace_reference TEXT NOT NULL DEFAULT '',
      source_machine TEXT NOT NULL DEFAULT '', source_material TEXT NOT NULL DEFAULT '',
      source_operator_personnel_id TEXT NOT NULL DEFAULT '', source_operator TEXT NOT NULL DEFAULT '', stop_form_no TEXT NOT NULL DEFAULT '',
      production_date TEXT NOT NULL DEFAULT '', batch_counter TEXT NOT NULL DEFAULT '', inspection_time TEXT NOT NULL DEFAULT '', received_qty REAL NOT NULL DEFAULT 0,
      sample_size INTEGER NOT NULL DEFAULT 0, accepted_qty REAL NOT NULL DEFAULT 0, rejected_qty REAL NOT NULL DEFAULT 0,
      result TEXT NOT NULL, finalized_release INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', inspected_by_user_id TEXT NOT NULL,
      inspected_by_name TEXT NOT NULL, inspected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_inspection_results (id TEXT PRIMARY KEY NOT NULL,
      inspection_id TEXT NOT NULL, template_item_id TEXT NOT NULL, criterion TEXT NOT NULL,
      specification TEXT NOT NULL DEFAULT '', result_value TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '')`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_seed_versions (seed_key TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS quality_nonconformities (
      id TEXT PRIMARY KEY NOT NULL, ncr_no TEXT NOT NULL UNIQUE, inspection_id TEXT NOT NULL,
      source_release_id TEXT NOT NULL, product_name TEXT NOT NULL, lot_number TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'عدد', rejected_qty REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'awaiting_disposition', disposition TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '',
      assigned_to_user_id TEXT NOT NULL DEFAULT '', assigned_to_name TEXT NOT NULL DEFAULT '', due_date TEXT NOT NULL DEFAULT '',
      disposition_notes TEXT NOT NULL DEFAULT '', followup_release_id TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, closed_by_name TEXT NOT NULL DEFAULT '', closed_at TEXT NOT NULL DEFAULT '')`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS quality_nonconformity_history (
      id TEXT PRIMARY KEY NOT NULL, ncr_id TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_qc_templates_stage_active ON qc_templates(stage, is_active)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_qc_template_items_template_sort ON qc_template_items(template_id, sort_order)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_qc_inspections_release_created ON qc_inspections(source_release_id, inspected_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_qc_inspections_lot_created ON qc_inspections(lot_number, inspected_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_qc_inspection_results_inspection ON qc_inspection_results(inspection_id)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_quality_ncr_status_created ON quality_nonconformities(status, created_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_quality_ncr_followup_release ON quality_nonconformities(followup_release_id)"),
  ]);
  const templateColumns = await d1.prepare("PRAGMA table_info(qc_templates)").all<{ name: string }>();
  const templateAdditions = [
    ["module_pattern", "ALTER TABLE qc_templates ADD COLUMN module_pattern TEXT NOT NULL DEFAULT '*'"],
    ["governance_status", "ALTER TABLE qc_templates ADD COLUMN governance_status TEXT NOT NULL DEFAULT 'Candidate'"],
    ["erp_ready", "ALTER TABLE qc_templates ADD COLUMN erp_ready INTEGER NOT NULL DEFAULT 0"],
    ["product_id", "ALTER TABLE qc_templates ADD COLUMN product_id TEXT NOT NULL DEFAULT ''"],
    ["product_family", "ALTER TABLE qc_templates ADD COLUMN product_family TEXT NOT NULL DEFAULT ''"],
  ] as const;
  const missingTemplateAdditions = templateAdditions.filter(([name]) => !templateColumns.results.some((column: { name: string }) => column.name === name));
  if (missingTemplateAdditions.length) await d1.batch(missingTemplateAdditions.map(([, sql]) => d1.prepare(sql)));
  await d1.prepare(`CREATE INDEX IF NOT EXISTS idx_qc_templates_official_product
    ON qc_templates(stage, governance_status, erp_ready, product_id, product_family, is_active)`).run();
  const itemColumns = await d1.prepare("PRAGMA table_info(qc_template_items)").all<{ name: string }>();
  const itemAdditions = [
    ["method_tool", "ALTER TABLE qc_template_items ADD COLUMN method_tool TEXT NOT NULL DEFAULT ''"],
    ["check_frequency", "ALTER TABLE qc_template_items ADD COLUMN check_frequency TEXT NOT NULL DEFAULT ''"],
  ] as const;
  const missingItemAdditions = itemAdditions.filter(([name]) => !itemColumns.results.some((column: { name: string }) => column.name === name));
  if (missingItemAdditions.length) await d1.batch(missingItemAdditions.map(([, sql]) => d1.prepare(sql)));
  const inspectionColumns = await d1.prepare("PRAGMA table_info(qc_inspections)").all<{ name: string }>();
  const inspectionAdditions = [
    ["module_name", "ALTER TABLE qc_inspections ADD COLUMN module_name TEXT NOT NULL DEFAULT ''"],
    ["part_name", "ALTER TABLE qc_inspections ADD COLUMN part_name TEXT NOT NULL DEFAULT ''"],
    ["trace_reference", "ALTER TABLE qc_inspections ADD COLUMN trace_reference TEXT NOT NULL DEFAULT ''"],
    ["production_date", "ALTER TABLE qc_inspections ADD COLUMN production_date TEXT NOT NULL DEFAULT ''"],
    ["batch_counter", "ALTER TABLE qc_inspections ADD COLUMN batch_counter TEXT NOT NULL DEFAULT ''"],
    ["inspection_time", "ALTER TABLE qc_inspections ADD COLUMN inspection_time TEXT NOT NULL DEFAULT ''"],
    ["finalized_release", "ALTER TABLE qc_inspections ADD COLUMN finalized_release INTEGER NOT NULL DEFAULT 0"],
    ["source_machine", "ALTER TABLE qc_inspections ADD COLUMN source_machine TEXT NOT NULL DEFAULT ''"],
    ["source_material", "ALTER TABLE qc_inspections ADD COLUMN source_material TEXT NOT NULL DEFAULT ''"],
    ["source_operator_personnel_id", "ALTER TABLE qc_inspections ADD COLUMN source_operator_personnel_id TEXT NOT NULL DEFAULT ''"],
    ["source_operator", "ALTER TABLE qc_inspections ADD COLUMN source_operator TEXT NOT NULL DEFAULT ''"],
    ["stop_form_no", "ALTER TABLE qc_inspections ADD COLUMN stop_form_no TEXT NOT NULL DEFAULT ''"],
  ] as const;
  const missingInspectionAdditions = inspectionAdditions.filter(([name]) => !inspectionColumns.results.some((column: { name: string }) => column.name === name));
  if (missingInspectionAdditions.length) await d1.batch(missingInspectionAdditions.map(([, sql]) => d1.prepare(sql)));
  // v2 re-runs INSERT OR IGNORE for the 84 part-specific incoming templates and
  // the module-specific in-process templates. Existing forms and records remain untouched.
  const seedKey = "qc-form-seeds-fr01-fr02-v2";
  const seeded = await d1.prepare("SELECT seed_key FROM qc_seed_versions WHERE seed_key = ?").bind(seedKey).first();
  if (!seeded) {
    const seedStatements: D1PreparedStatement[] = [];
    for (const template of seeds) {
      seedStatements.push(d1.prepare(`INSERT OR IGNORE INTO qc_templates (id, name, stage, product_pattern, module_pattern, source_type)
        VALUES (?, ?, ?, ?, ?, ?)`).bind(template.id, template.name, template.stage, template.productPattern, template.modulePattern || "*", template.sourceType));
      seedStatements.push(...template.items.map((item, index) => {
        const [category, criterion, specification, resultType, minValue, maxValue, unit, methodTool = "", checkFrequency = ""] = item;
        return d1.prepare(`INSERT OR IGNORE INTO qc_template_items
          (id, template_id, sort_order, category, criterion, specification, result_type, min_value, max_value, unit, method_tool, check_frequency)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(`${template.id}-${index + 1}`, template.id, index + 1,
            category, criterion, specification, resultType, minValue, maxValue, unit, methodTool, checkFrequency);
      }));
    }
    for (let index = 0; index < seedStatements.length; index += 75) await d1.batch(seedStatements.slice(index, index + 75));
    await d1.batch([
      d1.prepare("UPDATE qc_template_items SET specification = '910 ± 20 گرم', min_value = 890, max_value = 930 WHERE id = 'QCT-TROCAR-FINAL-10-5'"),
      d1.prepare(`INSERT OR IGNORE INTO qc_template_items (id, template_id, sort_order, category, criterion, specification, result_type, min_value, max_value, unit, method_tool, check_frequency)
        VALUES ('QCT-TROCAR-FINAL-10-10', 'QCT-TROCAR-FINAL-10', 10, 'کارتن مادر', 'وزن کارتن مادر', '11000 ± 20 گرم', 'number', 10980, 11020, 'گرم', 'ترازو', 'هر کارتن')`),
      d1.prepare("INSERT OR IGNORE INTO qc_seed_versions (seed_key) VALUES (?)").bind(seedKey),
    ]);
  }
  // The signed FR-QC-02 source workbooks define a distinct sequence for each
  // trocar module. Refresh only these system templates so historical completed
  // inspections stay intact while new inspections use the exact source order.
  const sourceAlignedSeedKey = "qc-form-seeds-fr02-trocar-source-aligned-v3";
  const sourceAligned = await d1.prepare("SELECT seed_key FROM qc_seed_versions WHERE seed_key = ?").bind(sourceAlignedSeedKey).first();
  if (!sourceAligned) {
    const trocarModuleSeeds = seeds.filter((template) => template.id.startsWith("QCT-FR-QC-02-TROCAR-"));
    const ids = trocarModuleSeeds.map((template) => template.id);
    if (ids.length) {
      const placeholders = ids.map(() => "?").join(", ");
      await d1.batch([
        d1.prepare(`DELETE FROM qc_template_items WHERE template_id IN (${placeholders})`).bind(...ids),
        d1.prepare(`DELETE FROM qc_templates WHERE id IN (${placeholders})`).bind(...ids),
      ]);
    }
    const statements: D1PreparedStatement[] = [];
    for (const template of trocarModuleSeeds) {
      statements.push(d1.prepare(`INSERT INTO qc_templates (id, name, stage, product_pattern, module_pattern, source_type)
        VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(template.id, template.name, template.stage, template.productPattern, template.modulePattern || "*", template.sourceType));
      statements.push(...template.items.map((item, index) => {
        const [category, criterion, specification, resultType, minValue, maxValue, unit, methodTool = "", checkFrequency = ""] = item;
        return d1.prepare(`INSERT INTO qc_template_items
          (id, template_id, sort_order, category, criterion, specification, result_type, min_value, max_value, unit, method_tool, check_frequency)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(`${template.id}-${index + 1}`, template.id, index + 1, category, criterion, specification, resultType, minValue, maxValue, unit, methodTool, checkFrequency);
      }));
    }
    for (let index = 0; index < statements.length; index += 75) await d1.batch(statements.slice(index, index + 75));
    await d1.prepare("INSERT OR IGNORE INTO qc_seed_versions (seed_key) VALUES (?)").bind(sourceAlignedSeedKey).run();
  }
  return d1;
}

async function loadData(d1: D1Database) {
  const [templates, items, releases, inspections, results, personnel, visits] = await Promise.all([
    d1.prepare(`SELECT id, name, stage, product_pattern as productPattern, module_pattern as modulePattern, source_type as sourceType,
      governance_status as governanceStatus, erp_ready as ready, product_id as productId, product_family as productFamily,
      is_active as isActive, created_by_name as createdByName, created_at as createdAt
      FROM qc_templates ORDER BY stage, name`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, template_id as templateId, sort_order as sortOrder, category, criterion,
      specification, result_type as resultType, options_json as optionsJson, min_value as minValue,
      max_value as maxValue, unit, method_tool as methodTool, check_frequency as checkFrequency, is_required as isRequired FROM qc_template_items
      ORDER BY template_id, sort_order`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT q.id, q.release_no as releaseNo, q.source_type as sourceType, q.item_name as itemName,
      COALESCE(m.module_name, w.module_name, '') as moduleName, COALESCE(p.id, '') as productId, COALESCE(p.family, '') as productFamily,
      q.unit, q.quantity, q.lot_number as lotNumber, q.status, q.created_by_name as createdByName,
      q.created_at as createdAt FROM quality_releases q
      LEFT JOIN workflow_records w ON w.id = q.source_record_id
      LEFT JOIN module_records m ON m.id = q.source_record_id
      LEFT JOIN products p ON p.name = COALESCE(m.product_name, w.product_name) AND p.is_active = 1
      WHERE q.status = 'pending_qc' ORDER BY q.created_at`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, inspection_no as inspectionNo, template_id as templateId, template_name as templateName,
      stage, source_release_id as sourceReleaseId, product_name as productName, lot_number as lotNumber,
      supplier_name as supplierName, module_name as moduleName, part_name as partName, trace_reference as traceReference, source_machine as sourceMachine,
      source_material as sourceMaterial, source_operator_personnel_id as sourceOperatorPersonnelId,
      source_operator as sourceOperator, stop_form_no as stopFormNo, production_date as productionDate,
      batch_counter as batchCounter, inspection_time as inspectionTime, received_qty as receivedQty, sample_size as sampleSize,
      accepted_qty as acceptedQty, rejected_qty as rejectedQty, result, finalized_release as finalizedRelease, notes,
      inspected_by_name as inspectedByName, inspected_at as inspectedAt
      FROM qc_inspections ORDER BY inspected_at DESC LIMIT 300`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, inspection_id as inspectionId, template_item_id as templateItemId, criterion,
      specification, result_value as resultValue, status, notes FROM qc_inspection_results`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, personnel_no as personnelNo, full_name as fullName, department, job_title as jobTitle
      FROM personnel WHERE is_active = 1 ORDER BY full_name, personnel_no`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT inspection_id as inspectionId, inspection_date as inspectionDate, inspection_time as inspectionTime, sample_size as sampleSize FROM qc_inspection_visits ORDER BY inspection_id, row_no`).all<Record<string, unknown>>(),
  ]);
  const groupedItems = new Map<string, Record<string, unknown>[]>();
  for (const item of items.results) groupedItems.set(String(item.templateId), [...(groupedItems.get(String(item.templateId)) || []), item]);
  const groupedResults = new Map<string, Record<string, unknown>[]>();
  for (const result of results.results) groupedResults.set(String(result.inspectionId), [...(groupedResults.get(String(result.inspectionId)) || []), result]);
  let referenceItems: string[] = [];
  try {
    const references = await d1.prepare(`SELECT name FROM products WHERE is_active = 1
      UNION SELECT item_name as name FROM inventory_items
      UNION SELECT item_name as name FROM bom_lines ORDER BY name`).all<{ name: string }>();
    referenceItems = references.results.map((row: { name: string }) => row.name).filter(Boolean);
  } catch { referenceItems = []; }
  return {
    moduleSources: (await d1.prepare(`SELECT m.id, m.product_name as productName, p.id as productId,
      m.module_name as moduleName, m.work_date as workDate, m.operator_name as operatorName,
      m.total_count as totalCount, m.healthy_count as healthyCount, m.repaired_count as repairedCount, m.repair_pending_count as repairPendingCount FROM module_records m JOIN products p ON p.name = m.product_name
      WHERE p.is_active = 1 ORDER BY m.created_at DESC LIMIT 300`).all()).results,
    templates: templates.results.map((row: Record<string, unknown>) => ({ ...row, items: groupedItems.get(String(row.id)) || [] })),
    releases: releases.results,
    inspections: inspections.results.map((row: Record<string, unknown>) => ({ ...row, visits: visits.results.filter(visit => visit.inspectionId === row.id), results: groupedResults.get(String(row.id)) || [] })),
    personnel: personnel.results,
    referenceItems,
    incomingItems: templates.results.filter((row: Record<string, unknown>) => row.stage === "incoming" && row.productPattern !== "*")
      .map((row: Record<string, unknown>) => String(row.productPattern)).sort((a: string, b: string) => a.localeCompare(b, "fa")),
  };
}

function releaseStage(sourceType: string) {
  return sourceType.startsWith("injection") ? "injection" : (sourceType.startsWith("packaging") || sourceType === "module_stapler_packaging") ? "final" : "in_process";
}

function templateMatches(template: Record<string, unknown>, stage: string, sourceType: string, productName: string, moduleName = "") {
  const pattern = String(template.productPattern || "*");
  const modulePattern = String(template.modulePattern || "*");
  return String(template.stage) === stage && (!template.sourceType || sourceType.startsWith(String(template.sourceType)))
    && (pattern === "*" || productName.includes(pattern)) && (modulePattern === "*" || moduleName.includes(modulePattern));
}

function isOperationalQcTemplate(template: Record<string, unknown>) {
  return template.governanceStatus === OFFICIAL_CONTROLLED_CURRENT && Number(template.ready) === 1;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "qc-inspections", "view");
    // Read access follows the same role permission used by navigation. Write gates remain separate.
    return Response.json({ ...(await loadData(await ensureSchema())), permissions: {
      canInspect: canInspect(user) && await hasRolePermission(user, "qc-inspections", "record"),
      canManage: canManage(user) && await hasRolePermission(user, "qc-inspections", "edit"),
    } });
  } catch (error) {
    console.error("QC_INSPECTIONS_GET_FAILED", error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : error instanceof Error && error.message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت فرم‌های کنترل کیفیت انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    const templateActions = ["create-template", "save-template-mapping", "update-template", "set-template-active", "delete-template", "add-template-item", "update-template-item", "delete-template-item"];
    await requireRolePermission(user, "qc-inspections", templateActions.includes(action) ? "edit" : "record");
    const d1 = await ensureSchema();
    if (templateActions.includes(action)) {
      if (!canManage(user)) return Response.json({ error: "تعریف قالب QC فقط برای سرپرست QC و مدیر تولید فعال است." }, { status: 403 });
      if (action === "save-template-mapping") {
        const id = text(payload, "templateId");
        const before = await d1.prepare("SELECT * FROM qc_templates WHERE id = ?").bind(id).first<Record<string, unknown>>();
        if (!before) return Response.json({ error: "قالب QC پیدا نشد." }, { status: 404 });
        if (before.governance_status === OFFICIAL_CONTROLLED_CURRENT) return Response.json({ error: "نگاشت قالب رسمی را تغییر ندهید؛ برای محصول دیگر پیش‌نویس مستقل بسازید." }, { status: 409 });
        const product = await d1.prepare("SELECT id, name, family FROM products WHERE id = ? AND is_active = 1")
          .bind(text(payload, "productId")).first<{ id: string; name: string; family: string }>();
        if (!product) return Response.json({ error: "محصول فعال را از فهرست انتخاب کنید." }, { status: 400 });
        const modulePattern = text(payload, "modulePattern");
        if (!modulePattern) return Response.json({ error: "محدوده ماژول را مشخص کنید؛ برای همه مراحل محصول از * استفاده کنید." }, { status: 400 });
        await d1.prepare("UPDATE qc_templates SET product_id = ?, product_family = ?, product_pattern = ?, module_pattern = ?, erp_ready = 0 WHERE id = ?")
          .bind(product.id, product.family, product.name, modulePattern, id).run();
        await writeAudit(user, { area: "qc", action: "save_template_mapping", entityType: "qc_template", entityId: id,
          summary: `نگاشت پیش‌نویس قالب «${before.name}» به «${product.name}» ذخیره شد`, before,
          after: { productId: product.id, productFamily: product.family, modulePattern, ready: false } });
      } else if (action === "create-template") {
        const name = text(payload, "name"); const stage = text(payload, "stage");
        if (!name || !["incoming", "injection", "in_process", "final"].includes(stage)) return Response.json({ error: "نام و مرحله معتبر قالب الزامی است." }, { status: 400 });
        const id = `QCT-${crypto.randomUUID().slice(0, 10)}`;
        const productId = text(payload, "productId");
        const product = productId ? await d1.prepare("SELECT id, name, family FROM products WHERE id = ? AND is_active = 1")
          .bind(productId).first<{ id: string; name: string; family: string }>() : null;
        if (productId && !product) return Response.json({ error: "محصول فعال انتخاب‌شده معتبر نیست." }, { status: 400 });
        await d1.prepare(`INSERT INTO qc_templates (id, name, stage, product_pattern, module_pattern, source_type, product_id, product_family, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, name, stage,
            product?.name || text(payload, "productPattern") || "*", text(payload, "modulePattern") || "*", text(payload, "sourceType"), product?.id || "", product?.family || "", user.id, user.displayName).run();
        await writeAudit(user, { area: "qc", action: "create_template", entityType: "qc_template", entityId: id, summary: `قالب QC «${name}» ساخته شد`, after: payload });
      } else if (action === "add-template-item") {
        const templateId = text(payload, "templateId"); const criterion = text(payload, "criterion");
        if (!templateId || !criterion) return Response.json({ error: "قالب و مشخصه کنترلی الزامی است." }, { status: 400 });
        const maxOrder = await d1.prepare("SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM qc_template_items WHERE template_id = ?").bind(templateId).first<{ maxOrder: number }>();
        const id = `QCI-${crypto.randomUUID().slice(0, 10)}`;
        await d1.prepare(`INSERT INTO qc_template_items (id, template_id, sort_order, category, criterion,
          specification, result_type, min_value, max_value, unit, method_tool, check_frequency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, templateId, Number(maxOrder?.maxOrder || 0) + 1,
            text(payload, "category"), criterion, text(payload, "specification"), text(payload, "resultType") || "pass_fail",
            payload.minValue === "" || payload.minValue == null ? null : Number(payload.minValue),
            payload.maxValue === "" || payload.maxValue == null ? null : Number(payload.maxValue), text(payload, "unit"),
            text(payload, "methodTool"), text(payload, "checkFrequency")).run();
        await writeAudit(user, { area: "qc", action: "add_criterion", entityType: "qc_template_item", entityId: id, summary: `مشخصه «${criterion}» به قالب QC اضافه شد`, after: payload });
      } else if (action === "update-template") {
        const id = text(payload, "templateId"); const name = text(payload, "name"); const stage = text(payload, "stage");
        if (!id || !name || !["incoming", "injection", "in_process", "final"].includes(stage)) return Response.json({ error: "قالب، نام و مرحله معتبر الزامی است." }, { status: 400 });
        const before = await d1.prepare("SELECT * FROM qc_templates WHERE id = ?").bind(id).first();
        if (!before) return Response.json({ error: "قالب QC پیدا نشد." }, { status: 404 });
        await d1.prepare(`UPDATE qc_templates SET name = ?, stage = ?, product_pattern = ?, module_pattern = ?, source_type = ? WHERE id = ?`)
          .bind(name, stage, text(payload, "productPattern") || "*", text(payload, "modulePattern") || "*", text(payload, "sourceType"), id).run();
        await writeAudit(user, { area: "qc", action: "update_template", entityType: "qc_template", entityId: id, summary: `قالب QC «${name}» ویرایش شد`, before, after: payload });
      } else if (action === "set-template-active") {
        const id = text(payload, "templateId"); const active = payload.isActive === true;
        const before = await d1.prepare("SELECT id, name, is_active as isActive FROM qc_templates WHERE id = ?").bind(id).first<{ id: string; name: string; isActive: number }>();
        if (!before) return Response.json({ error: "قالب QC پیدا نشد." }, { status: 404 });
        await d1.prepare("UPDATE qc_templates SET is_active = ? WHERE id = ?").bind(active ? 1 : 0, id).run();
        await writeAudit(user, { area: "qc", action: active ? "activate_template" : "deactivate_template", entityType: "qc_template", entityId: id, summary: `${active ? "فعال‌سازی" : "غیرفعال‌سازی"} قالب QC «${before.name}»`, before, after: { isActive: active } });
      } else if (action === "delete-template") {
        const id = text(payload, "templateId");
        const before = await d1.prepare("SELECT id, name FROM qc_templates WHERE id = ?").bind(id).first<{ id: string; name: string }>();
        if (!before) return Response.json({ error: "قالب QC پیدا نشد." }, { status: 404 });
        const used = await d1.prepare("SELECT COUNT(*) as total FROM qc_inspections WHERE template_id = ?").bind(id).first<{ total: number }>();
        if (Number(used?.total)) return Response.json({ error: "این قالب سابقه بازرسی دارد و قابل حذف نیست؛ آن را غیرفعال کنید." }, { status: 409 });
        await d1.batch([d1.prepare("DELETE FROM qc_template_items WHERE template_id = ?").bind(id), d1.prepare("DELETE FROM qc_templates WHERE id = ?").bind(id)]);
        await writeAudit(user, { area: "qc", action: "delete_template", entityType: "qc_template", entityId: id, summary: `قالب QC «${before.name}» حذف شد`, before });
      } else if (action === "update-template-item") {
        const id = text(payload, "itemId"); const criterion = text(payload, "criterion");
        if (!id || !criterion) return Response.json({ error: "مشخصه و عنوان آن الزامی است." }, { status: 400 });
        const before = await d1.prepare("SELECT * FROM qc_template_items WHERE id = ?").bind(id).first();
        if (!before) return Response.json({ error: "مشخصه QC پیدا نشد." }, { status: 404 });
        await d1.prepare(`UPDATE qc_template_items SET category = ?, criterion = ?, specification = ?, result_type = ?,
          min_value = ?, max_value = ?, unit = ?, method_tool = ?, check_frequency = ?, is_required = ? WHERE id = ?`)
          .bind(text(payload, "category"), criterion, text(payload, "specification"), text(payload, "resultType") || "pass_fail",
            payload.minValue === "" || payload.minValue == null ? null : Number(payload.minValue), payload.maxValue === "" || payload.maxValue == null ? null : Number(payload.maxValue),
            text(payload, "unit"), text(payload, "methodTool"), text(payload, "checkFrequency"), payload.isRequired === false ? 0 : 1, id).run();
        await writeAudit(user, { area: "qc", action: "update_criterion", entityType: "qc_template_item", entityId: id, summary: `مشخصه QC «${criterion}» ویرایش شد`, before, after: payload });
      } else if (action === "delete-template-item") {
        const id = text(payload, "itemId");
        const before = await d1.prepare("SELECT id, criterion FROM qc_template_items WHERE id = ?").bind(id).first<{ id: string; criterion: string }>();
        if (!before) return Response.json({ error: "مشخصه QC پیدا نشد." }, { status: 404 });
        const used = await d1.prepare("SELECT COUNT(*) as total FROM qc_inspection_results WHERE template_item_id = ?").bind(id).first<{ total: number }>();
        if (Number(used?.total)) return Response.json({ error: "این مشخصه سابقه بازرسی دارد و قابل حذف نیست." }, { status: 409 });
        await d1.prepare("DELETE FROM qc_template_items WHERE id = ?").bind(id).run();
        await writeAudit(user, { area: "qc", action: "delete_criterion", entityType: "qc_template_item", entityId: id, summary: `مشخصه QC «${before.criterion}» حذف شد`, before });
      }
      return Response.json(await loadData(d1), { status: 201 });
    }
    if (action !== "inspect-release" && action !== "inspect-incoming" && action !== "inspect-independent") return Response.json({ error: "عملیات QC شناخته نشد." }, { status: 400 });
    if (!canInspect(user)) return Response.json({ error: "ثبت نتیجه فقط برای کاربران QC فعال است." }, { status: 403 });
    const templateId = text(payload, "templateId");
    const template = await d1.prepare(`SELECT id, name, stage, product_pattern as productPattern, module_pattern as modulePattern, source_type as sourceType,
      governance_status as governanceStatus, erp_ready as ready, product_id as productId, product_family as productFamily
      FROM qc_templates WHERE id = ? AND is_active = 1`).bind(templateId).first<Record<string, unknown>>();
    if (!template) return Response.json({ error: "قالب فعال QC پیدا نشد." }, { status: 400 });
    if (!isOperationalQcTemplate(template)) {
      return Response.json({ error: "قالب Candidate/Legacy یا NOT_READY در ثبت عملیاتی QC قابل استفاده نیست؛ فقط Official Controlled Current + ERP READY مجاز است." }, { status: 400 });
    }
    let sourceReleaseId = ""; let productName = text(payload, "productName"); let lotNumber = text(payload, "lotNumber");
    let receivedQty = Number(payload.receivedQty || 0); let sourceType = "incoming"; let unit = text(payload, "unit") || "عدد"; let moduleName = text(payload, "moduleName"); let partName = text(payload, "partName");
    let authoritativeProduct: { id: string; name: string; family: string } | null = null;
    const sourceModuleRecordId = text(payload, "sourceModuleRecordId");
    let traceReference = text(payload, "traceReference");
    let productionDate = text(payload, "productionDate");
    if (sourceModuleRecordId) {
      if (action !== "inspect-independent" || text(payload, "stage") !== "in_process") return Response.json({ error: "ارتباط ماژول فقط برای کنترل مستقل حین تولید معتبر است." }, { status: 400 });
      const source = await d1.prepare("SELECT product_name as productName, module_name as moduleName, work_date as workDate, total_count as totalCount FROM module_records WHERE id = ?")
        .bind(sourceModuleRecordId).first<{ productName: string; moduleName: string; workDate: string; totalCount: number }>();
      if (!source || source.productName !== productName || source.moduleName !== moduleName) return Response.json({ error: "رکورد تولید انتخاب‌شده با محصول و ماژول QC تطابق ندارد." }, { status: 400 });
      traceReference = `module-record:${sourceModuleRecordId}`;
      productionDate = source.workDate;
      receivedQty = source.totalCount;
    }
    if (action === "inspect-release") {
      sourceReleaseId = text(payload, "sourceReleaseId");
      const release = await d1.prepare(`SELECT q.id, q.source_type as sourceType, q.item_name as itemName, q.unit, q.quantity,
        q.lot_number as lotNumber, q.status, COALESCE(m.module_name, w.module_name, '') as moduleName,
        COALESCE(p.id, '') as productId, COALESCE(p.name, '') as productMasterName, COALESCE(p.family, '') as productFamily
        FROM quality_releases q
        LEFT JOIN workflow_records w ON w.id = q.source_record_id
        LEFT JOIN module_records m ON m.id = q.source_record_id
      LEFT JOIN products p ON p.name = COALESCE(m.product_name, w.product_name) AND p.is_active = 1
        WHERE q.id = ?`).bind(sourceReleaseId)
        .first<{ id: string; sourceType: string; itemName: string; unit: string; quantity: number; lotNumber: string; status: string; moduleName: string; productId: string; productMasterName: string; productFamily: string }>();
      if (!release || release.status !== "pending_qc") return Response.json({ error: "بچ در انتظار QC پیدا نشد یا قبلاً تعیین تکلیف شده است." }, { status: 400 });
      productName = release.itemName; lotNumber = release.lotNumber; receivedQty = Number(release.quantity); sourceType = release.sourceType === "module_stapler_packaging" ? "packaging" : release.sourceType; unit = release.unit; moduleName = release.moduleName; partName = release.itemName;
      if (release.productId) authoritativeProduct = { id: release.productId, name: release.productMasterName, family: release.productFamily };
      if (!templateMatches(template, releaseStage(sourceType), sourceType, productName, moduleName)) return Response.json({ error: "قالب انتخابی با نوع بچ، محصول یا ماژول تطابق ندارد." }, { status: 400 });
    } else if (action === "inspect-incoming") {
      if (String(template.stage) !== "incoming" || !productName) return Response.json({ error: "برای کنترل ورودی، شرح کالا و قالب ورودی الزامی است." }, { status: 400 });
      partName ||= productName;
      if (!templateMatches(template, "incoming", "incoming", productName)) return Response.json({ error: "قالب انتخابی با کالای ورودی تطابق ندارد." }, { status: 400 });
    } else {
      const stage = text(payload, "stage");
      sourceType = stage === "injection" ? "injection" : stage === "final" ? "packaging" : "production";
      if (!productName || !["injection", "in_process", "final"].includes(stage)) return Response.json({ error: "برای کنترل مستقل، مرحله و محصول الزامی است." }, { status: 400 });
      const productId = text(payload, "productId");
      authoritativeProduct = productId
        ? await d1.prepare("SELECT id, name, family FROM products WHERE id = ? AND name = ? AND is_active = 1")
            .bind(productId, productName).first<{ id: string; name: string; family: string }>()
        : null;
      if (!templateMatches(template, stage, sourceType, productName, moduleName)) return Response.json({ error: "قالب انتخابی با محصول، ماژول یا قطعه انتخاب‌شده تطابق ندارد." }, { status: 400 });
    }
    if (String(template.stage) === "in_process") {
      if (!authoritativeProduct) {
        return Response.json({ error: "هویت دقیق محصول فعال در Product Master برای معیار حین فرآیند پیدا نشد." }, { status: 400 });
      }
      if (String(template.productId) !== authoritativeProduct.id || String(template.productFamily) !== authoritativeProduct.family) {
        return Response.json({ error: "قالب رسمی با Product ID و خانواده دقیق محصول تطابق ندارد." }, { status: 400 });
      }
    }
    const sourceOperatorPersonnelId = text(payload, "sourceOperatorPersonnelId");
    const sourceOperatorRequired = action === "inspect-independent" && String(template.stage) === "in_process";
    if (sourceOperatorRequired && !sourceOperatorPersonnelId) {
      return Response.json({ error: "برای بازرسی حین تولید / مونتاژ، انتخاب اپراتور فعال از Personnel Master الزامی است." }, { status: 400 });
    }
    const sourceOperator = sourceOperatorPersonnelId
      ? await d1.prepare("SELECT id, full_name as fullName FROM personnel WHERE id = ? AND is_active = 1")
          .bind(sourceOperatorPersonnelId).first<{ id: string; fullName: string }>()
      : null;
    if (sourceOperatorPersonnelId && !sourceOperator) {
      return Response.json({ error: "اپراتور انتخاب‌شده در Personnel Master فعال نیست." }, { status: 400 });
    }
    const itemRows = await d1.prepare(`SELECT id, criterion, specification, result_type as resultType,
      min_value as minValue, max_value as maxValue, is_required as isRequired FROM qc_template_items
      WHERE template_id = ? ORDER BY sort_order`).bind(templateId).all<{ id: string; criterion: string; specification: string; resultType: string; minValue: number | null; maxValue: number | null; isRequired: number }>();
    if (!itemRows.results.length) return Response.json({ error: "قالب بدون مشخصه کنترل قابل ثبت نیست." }, { status: 400 });
    const submitted = Array.isArray(payload.results) ? payload.results as Array<Record<string, unknown>> : [];
    const byId = new Map(submitted.map((row) => [String(row.templateItemId || ""), row]));
    const normalized: Array<{ item: typeof itemRows.results[number]; value: string; status: string; notes: string }> = [];
    for (const item of itemRows.results) {
      const row = byId.get(item.id); const value = String(row?.resultValue ?? "").trim(); let status = String(row?.status || "");
      if (item.resultType === "number" && value) {
        const numeric = Number(value);
        if (!Number.isFinite(numeric)) return Response.json({ error: `مقدار «${item.criterion}» باید عددی باشد.` }, { status: 400 });
        status = (item.minValue == null || numeric >= item.minValue) && (item.maxValue == null || numeric <= item.maxValue) ? "pass" : "fail";
      }
      if (item.isRequired && (!row || !["pass", "fail"].includes(status))) return Response.json({ error: `نتیجه مشخصه «${item.criterion}» الزامی است.` }, { status: 400 });
      normalized.push({ item, value, status: status || "pass", notes: String(row?.notes || "").trim() });
    }
    const rejectedQty = Number(payload.rejectedQty || 0);
    let visitData;
    try {
      visitData = validateQcVisits(payload.visits ?? [{ inspectionDate: text(payload, "inspectionDate") || productionDate, inspectionTime: text(payload, "inspectionTime"), sampleSize: Number(payload.sampleSize) }], receivedQty, rejectedQty);
    } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "ردیف بازرسی معتبر نیست." }, { status: 400 }); }

    const acceptedQty = Math.max(0, Number(payload.acceptedQty ?? Math.max(0, receivedQty - rejectedQty)));
    const overall = normalized.some((row) => row.status === "fail") || rejectedQty > 0 ? "fail" : "pass";
    const finalizeRelease = payload.finalizeRelease === true || text(payload, "finalizeRelease") === "true";
    if (overall === "fail" && rejectedQty <= 0) return Response.json({ error: "برای نتیجه مردود، تعداد ردشده باید بیشتر از صفر باشد." }, { status: 400 });
    const inspectionId = `QIN-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    const inspectionNo = `QI-${String(Date.now()).slice(-9)}`;
    const notes = text(payload, "notes");
    const statements: D1PreparedStatement[] = [d1.prepare(`INSERT INTO qc_inspections (id, inspection_no,
      template_id, template_name, stage, source_release_id, product_name, lot_number, supplier_name, module_name, part_name, trace_reference,
      source_machine, source_material, source_operator_personnel_id, source_operator, stop_form_no, production_date, batch_counter, inspection_time,
      received_qty, sample_size, accepted_qty, rejected_qty, result, finalized_release, notes, inspected_by_user_id, inspected_by_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(inspectionId, inspectionNo, templateId, String(template.name), String(template.stage), sourceReleaseId,
        productName, lotNumber, text(payload, "supplierName"), moduleName, partName, traceReference, text(payload, "sourceMachine"), text(payload, "sourceMaterial"),
        sourceOperator?.id || "", sourceOperator?.fullName || "", text(payload, "stopFormNo"), productionDate, text(payload, "batchCounter"), visitData.visits[0].inspectionTime,
        receivedQty, visitData.sampleSize,
        acceptedQty, rejectedQty, overall, finalizeRelease ? 1 : 0, notes, user.id, user.displayName)];
    visitData.visits.forEach((visit, index) => statements.push(d1.prepare(`INSERT INTO qc_inspection_visits (inspection_id, row_no, inspection_date, inspection_time, sample_size) VALUES (?, ?, ?, ?, ?)`).bind(inspectionId, index, visit.inspectionDate, visit.inspectionTime, visit.sampleSize)));
    for (const row of normalized) statements.push(d1.prepare(`INSERT INTO qc_inspection_results (id, inspection_id,
      template_item_id, criterion, specification, result_value, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(`QIR-${crypto.randomUUID().slice(0, 10)}`, inspectionId, row.item.id, row.item.criterion, row.item.specification, row.value, row.status, row.notes));
    if (sourceReleaseId && (overall === "fail" || finalizeRelease)) statements.push(d1.prepare(`UPDATE quality_releases SET status = ?, qc_by_user_id = ?,
      qc_by_name = ?, qc_comment = ?, qc_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending_qc'`)
      .bind(overall === "pass" ? "qc_approved" : "qc_rejected", user.id, user.displayName,
        `${inspectionNo} · ${String(template.name)}${notes ? ` · ${notes}` : ""}`, sourceReleaseId));
    const existingNcr = sourceReleaseId ? await d1.prepare(`SELECT id, ncr_no as ncrNo FROM quality_nonconformities
      WHERE followup_release_id = ? LIMIT 1`).bind(sourceReleaseId).first<{ id: string; ncrNo: string }>() : null;
    if (existingNcr && (overall === "fail" || finalizeRelease)) {
      statements.push(
        d1.prepare(`UPDATE quality_nonconformities SET status = ?, inspection_id = ?, rejected_qty = ?, updated_at = CURRENT_TIMESTAMP,
          closed_by_name = ?, closed_at = CASE WHEN ? = 'pass' THEN CURRENT_TIMESTAMP ELSE '' END WHERE id = ?`)
          .bind(overall === "pass" ? "closed_released" : "reopened", inspectionId, rejectedQty, overall === "pass" ? user.displayName : "", overall, existingNcr.id),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'reinspection', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, existingNcr.id,
            `${inspectionNo} · کنترل مجدد ${overall === "pass" ? "قبول و پرونده بسته شد" : "مردود و برای تعیین تکلیف برگشت"}`, user.id, user.displayName),
      );
    } else if (overall === "fail") {
      const ncrId = `NCR-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; const ncrNo = `NC-${String(Date.now()).slice(-9)}`;
      statements.push(
        d1.prepare(`INSERT INTO quality_nonconformities (id, ncr_no, inspection_id, source_release_id, product_name,
          lot_number, source_type, unit, rejected_qty, status, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_disposition', ?, ?)`).bind(ncrId, ncrNo, inspectionId,
            sourceReleaseId, productName, lotNumber, sourceType, unit, rejectedQty, user.id, user.displayName),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'created', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, ncrId,
            `${inspectionNo} · ${rejectedQty} ${unit} مردود · ${notes || "بدون توضیح تکمیلی"}`, user.id, user.displayName),
        d1.prepare(`INSERT OR IGNORE INTO user_notifications (id, dedupe_key, user_id, title, detail, target_view)
          SELECT 'NOT-' || lower(hex(randomblob(8))), 'ncr-created:' || ? || ':' || id, id, ?, ?, 'nonconformities'
          FROM factory_users WHERE is_active = 1 AND role_title LIKE '%سرپرست QC%'`).bind(ncrId,
            `عدم انطباق جدید ${ncrNo}`, `${productName} · Lot ${lotNumber || "—"} · ${rejectedQty} ${unit}`),
      );
    }
    await d1.batch(statements);
    return Response.json(await loadData(d1), { status: 201 });
  } catch (error) {
    console.error("QC_INSPECTIONS_POST_FAILED", error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : error instanceof Error && error.message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "ثبت کنترل کیفیت انجام نشد." }, { status });
  }
}
