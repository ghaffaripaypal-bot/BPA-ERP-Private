import {isAuthenticityBomLine,retiredAuthenticityBomMessage} from '../../lib/bom-authenticity-policy.mjs';
import {publishBomAmendment, targetsOpenBomAmendment} from '../../lib/bom-amendments.mjs';
import {readCatalogAlerts} from '../../lib/system-alerts-read.mjs';
import {injectionEligibility} from '../../lib/injection-mold-catalog.mjs';
import {findInjectionWorkbookReference} from '../../lib/injection-mold-workbook-reference.mjs';
import {BOM_OWNER_ID,revisionIsUsed,assertEditableBomRevision} from '../../lib/bom-revision-policy.mjs';
import {bomReadiness} from '../../lib/definition-readiness.mjs';
import {safeBomAmount} from '../../lib/bom-amount.mjs';
import {verifiedEl009Source} from '../../lib/el009-provenance.mjs';
import {retiredInventoryCatalogMessage} from '../../lib/inventory-catalog-consolidation.mjs';
import { getRuntimeD1 } from "../../../db/runtime-schema";
import { writeAudit } from "../../../db/audit";
import { requireRolePermission, requireSessionUser } from "../../../db/auth";

type SeedLine = [string, string, string, string];
type SeedProduct = { code: string; name: string; variant: string; source?: string; lines?: SeedLine[] };

const seedProducts: SeedProduct[] = [
  { code: "BPD-5", name: "تروکار 5 دوقلو", variant: "دوقلو", source: "کاردکس تیر اصلاح‌شده · تروکار 5 دوقلو", lines: [["ماندرین 5", "شفت سایز 5", "AL-LY12", "1 عدد"],["ماندرین 5", "تیغ سایز 5", "420J2", "1 عدد"],["ماندرین 5", "پین", "SS303", "2 عدد"],["ماندرین 5", "فنر پین", "/", "2 عدد"],["ماندرین 5", "فنر وسط", "/", "1 عدد"],["ماندرین 5", "فنر کلید", "/", "1 عدد"],["کانولا 5", "سیلیکون کوچک 5", "Valve 5", "2 عدد"],["کانولا 5", "سیلیکون بزرگ 5", "Valve 6", "2 عدد"],["مواد اولیه", "ABS", "757K", "26.16 گرم"],["مواد اولیه", "PC121", "121R", "50.58 گرم"],["مواد اولیه", "TPE", "/", "6.4 گرم"],["موارد مصرفی", "روغن سیلیکون", "/", "0.2 گرم"],["موارد مصرفی", "حلال پلی‌کربنات", "/", "0.1 گرم"],["بسته‌بندی", "پاکت چاپدار سایز 5", "15cm", "1 عدد"],["بسته‌بندی", "جعبه سایز 5", "/", "1/6"],["بسته‌بندی", "کارتن مادر سایز 5", "/", "1/72"],["بسته‌بندی", "لیبل 4 تکه", "/", "1 عدد"],["بسته‌بندی", "لیبل اصالت کالا", "/", "1 عدد"]] },
  { code: "BPS-5", name: "تروکار 5 سینگل", variant: "سینگل", source: "کاردکس اردیبهشت اصلاح‌شده · تروکار 5 سینگل", lines: [["ماندرین 5", "شفت سایز 5", "AL-LY12", "1 عدد"],["ماندرین 5", "تیغ سایز 5", "420J2", "1 عدد"],["ماندرین 5", "پین", "SS303", "2 عدد"],["ماندرین 5", "فنر پین", "/", "2 عدد"],["ماندرین 5", "فنر وسط", "/", "1 عدد"],["ماندرین 5", "فنر کلید", "/", "1 عدد"],["کانولا 5", "سیلیکون کوچک 5", "Valve 5", "1 عدد"],["کانولا 5", "سیلیکون بزرگ 5", "Valve 6", "1 عدد"],["مواد اولیه", "ABS", "757K", "17.2 گرم"],["مواد اولیه", "PC121", "121R", "33.61 گرم"],["مواد اولیه", "TPE", "/", "8.29 گرم"],["موارد مصرفی", "روغن سیلیکون", "/", "0.2 گرم"],["موارد مصرفی", "حلال پلی‌کربنات", "/", "0.1 گرم"],["بسته‌بندی", "تایوک سایز 5", "15cm", "1/200 رول"],["بسته‌بندی", "لیبل محصول سایز 5", "/", "1/400 رول"],["بسته‌بندی", "جعبه سایز 5", "/", "1/6"],["بسته‌بندی", "کارتن مادر سایز 5", "/", "1/72"],["بسته‌بندی", "لیبل 4 تکه", "/", "1 عدد"],["بسته‌بندی", "لیبل اصالت کالا", "/", "1 عدد"]] },
  { code: "BPD-10", name: "تروکار 10 دوقلو", variant: "دوقلو", source: "کاردکس تیر اصلاح‌شده · تروکار 10 دوقلو", lines: [["ماندرین 10", "شفت سایز 10", "AL-LY12", "1 عدد"],["ماندرین 10", "تیغ سایز 10", "420J2", "1 عدد"],["ماندرین 10", "پین", "SS303", "2 عدد"],["ماندرین 10", "فنر پین", "/", "2 عدد"],["ماندرین 10", "فنر وسط", "/", "1 عدد"],["ماندرین 10", "فنر کلید", "/", "1 عدد"],["کانولا 10", "فنر قفل کانولا", "/", "8 عدد"],["کانولا 10", "سیلیکون 10", "LSR Valve 1", "2 عدد"],["التراسونیک 10", "سیلیکون 4 تکه", "Valve 3", "8 عدد"],["التراسونیک 10", "سیلیکون کف", "Valve 2", "2 عدد"],["التراسونیک 10", "سیلیکون کامل کوچک", "Valve 4", "2 عدد"],["مواد اولیه", "ABS", "757K", "46 گرم"],["مواد اولیه", "PC121", "121R", "68.06 گرم"],["مواد اولیه", "PE", "LDPE-MG70", "3.81 گرم"],["مواد اولیه", "TPE", "/", "16.3 گرم"],["مواد اولیه", "مستربچ", "/", "29.11 گرم"],["موارد مصرفی", "روغن سیلیکون", "/", "0.4 گرم"],["موارد مصرفی", "حلال پلی‌کربنات", "/", "0.19 cc"],["بسته‌بندی", "پاکت چاپدار سایز 10", "عرض 20", "1 عدد"],["بسته‌بندی", "جعبه سایز 10", "/", "1/6"],["بسته‌بندی", "کارتن مادر سایز 10", "/", "1/72"],["بسته‌بندی", "لیبل اصالت کالا", "/", "1 عدد"],["بسته‌بندی", "لیبل سایز کارتن مادر", "/", "1 عدد"],["بسته‌بندی", "لیبل 4 تکه", "/", "1 عدد"]] },
  { code: "BPS-10", name: "تروکار 10 سینگل", variant: "سینگل", source: "کاردکس اردیبهشت اصلاح‌شده · تروکار 10 سینگل", lines: [["ماندرین 10", "شفت سایز 10", "AL-LY12", "1 عدد"],["ماندرین 10", "تیغ سایز 10", "420J2", "1 عدد"],["ماندرین 10", "پین", "SS303", "2 عدد"],["ماندرین 10", "فنر پین", "/", "2 عدد"],["ماندرین 10", "فنر وسط", "/", "1 عدد"],["ماندرین 10", "فنر کلید", "/", "1 عدد"],["کانولا 10", "فنر قفل کانولا", "/", "4 عدد"],["کانولا 10", "سیلیکون 10", "LSR Valve 1", "1 عدد"],["التراسونیک 10", "سیلیکون 4 تکه", "Valve 3", "4 عدد"],["التراسونیک 10", "سیلیکون کف", "Valve 2", "1 عدد"],["التراسونیک 10", "سیلیکون کامل کوچک", "Valve 4", "1 عدد"],["مواد اولیه", "ABS", "757K", "32.53 گرم"],["مواد اولیه", "PC121", "121R", "41.2 گرم"],["مواد اولیه", "PE", "LDPE-MG70", "1.7 گرم"],["مواد اولیه", "TPE", "/", "15.99 گرم"],["موارد مصرفی", "روغن سیلیکون", "/", "0.4 گرم"],["موارد مصرفی", "حلال پلی‌کربنات", "/", "0.19 cc"],["بسته‌بندی", "تایوک سایز 10", "15cm", "1 عدد"],["بسته‌بندی", "جعبه سایز 10", "/", "1/6"],["بسته‌بندی", "کارتن مادر سایز 10", "/", "1/72"],["بسته‌بندی", "لیبل 4 تکه", "/", "1 عدد"],["بسته‌بندی", "لیبل اصالت کالا", "/", "1 عدد"]] },
  { code: "BPD-12", name: "تروکار 12 دوقلو", variant: "دوقلو", source: "کاردکس تیر اصلاح‌شده · تروکار 12 دوقلو", lines: [["ماندرین 12", "شفت سایز 12", "AL-LY12", "1 عدد"],["ماندرین 12", "تیغ سایز 12", "420J2", "1 عدد"],["ماندرین 12", "پین", "SS303", "2 عدد"],["ماندرین 12", "فنر پین", "/", "2 عدد"],["ماندرین 12", "فنر وسط", "/", "1 عدد"],["ماندرین 12", "فنر کلید", "/", "1 عدد"],["کانولا 12", "فنر قفل کانولا", "/", "8 عدد"],["کانولا 12", "سیلیکون 12", "LSR Valve 1", "2 عدد"],["التراسونیک 12", "سیلیکون 4 تکه", "Valve 3", "8 عدد"],["التراسونیک 12", "سیلیکون کف", "Valve 2", "2 عدد"],["التراسونیک 12", "سیلیکون کامل کوچک", "Valve 4", "2 عدد"],["مواد اولیه", "ABS", "757K", "48.31 گرم"],["مواد اولیه", "PC121", "121R", "68.72 گرم"],["مواد اولیه", "PE", "LDPE-MG70", "3.41 گرم"],["مواد اولیه", "TPE", "/", "15.99 گرم"],["موارد مصرفی", "روغن سیلیکون", "/", "0.2 گرم"],["موارد مصرفی", "حلال پلی‌کربنات", "/", "0.2 گرم"],["بسته‌بندی", "پاکت چاپدار سایز 12", "20cm", "0.28/200m رول"],["بسته‌بندی", "جعبه سایز 12", "/", "1/6"],["بسته‌بندی", "کارتن مادر سایز 12", "/", "1/72"],["بسته‌بندی", "لیبل 4 تکه", "/", "1 عدد"],["بسته‌بندی", "لیبل اصالت کالا", "/", "1 عدد"]] },
  { code: "BPS-12", name: "تروکار 12 سینگل", variant: "سینگل", source: "کاردکس اردیبهشت اصلاح‌شده · تروکار 12 سینگل", lines: [["ماندرین 12", "شفت سایز 12", "AL-LY12", "1 عدد"],["ماندرین 12", "تیغ سایز 12", "420J2", "1 عدد"],["ماندرین 12", "پین", "SS303", "2 عدد"],["ماندرین 12", "فنر پین", "/", "2 عدد"],["ماندرین 12", "فنر وسط", "/", "1 عدد"],["ماندرین 12", "فنر کلید", "/", "1 عدد"],["کانولا 12", "فنر قفل کانولا", "/", "4 عدد"],["کانولا 12", "سیلیکون 12", "LSR Valve 1", "1 عدد"],["التراسونیک 12", "سیلیکون 4 تکه", "Valve 3", "4 عدد"],["التراسونیک 12", "سیلیکون کف", "Valve 2", "1 عدد"],["التراسونیک 12", "سیلیکون کامل کوچک", "Valve 4", "1 عدد"],["مواد اولیه", "ABS", "757K", "33.9 گرم"],["مواد اولیه", "PC121", "121R", "41.55 گرم"],["مواد اولیه", "TPE", "/", "15.99 گرم"],["مواد اولیه", "PE", "LDPE-MG70", "1.7 گرم"],["موارد مصرفی", "روغن سیلیکون", "/", "0.2 گرم"],["موارد مصرفی", "حلال پلی‌کربنات", "/", "2.81 cc"],["بسته‌بندی", "تایوک سایز 12", "15cm", "1 عدد"],["بسته‌بندی", "جعبه سایز 12", "/", "1/6"],["بسته‌بندی", "کارتن مادر سایز 12", "/", "1/72"],["بسته‌بندی", "لیبل 4 تکه", "/", "1 عدد"],["بسته‌بندی", "لیبل اصالت کالا", "/", "1 عدد"]] },
];

const pendingMasterProducts = [
  { code: "HMC-M", name: "هموکلیپس Medium", family: "هموکلیپس", variant: "Medium" },
  { code: "HMC-L", name: "هموکلیپس Large", family: "هموکلیپس", variant: "Large" },
  { code: "HMC-XL", name: "هموکلیپس XLarge", family: "هموکلیپس", variant: "XLarge" },
  { code: "STP-60P", name: "استپلر 60P", family: "استپلر", variant: "60P" },
] as const;

const additionalProductBoms: Array<{ code: string; name: string; family: string; variant: string; source: string; lines: SeedLine[] }> = [
  { code: "STP-60P", name: "استپلر 60P", family: "استپلر", variant: "60P", source: "استپلر اصلاحی.xlsx · BOM", lines: [
    ["ربات پوشر", "پوشر سه دندانه چپ", "", "15 عدد"], ["ربات پوشر", "کارتریج استپلر", "", "1 عدد"], ["ربات پوشر", "پوشر سه دندانه راست", "", "15 عدد"],
    ["ربات سوزن", "ربات پوشر", "", "1 عدد"], ["ربات سوزن", "استپل سایز 4", "", "30 عدد"], ["ربات سوزن", "استپل سایز 3.5", "", "30 عدد"], ["ربات سوزن", "استپل سایز 3", "", "30 عدد"],
    ["مونتاژ هولدر فلزی محصول نهایی", "ربات سوزن", "", "1 عدد"], ["مونتاژ هولدر فلزی محصول نهایی", "فنر کارتریج", "", "2 عدد"], ["مونتاژ هولدر فلزی محصول نهایی", "هولدر کارتریج", "", "0 عدد"], ["مونتاژ هولدر فلزی محصول نهایی", "اسلایدر", "", "1 عدد"],
    ["مونتاژ هولدر فلزی فایر", "ربات سوزن", "", "1 عدد"], ["مونتاژ هولدر فلزی فایر", "هولدر کارتریج", "", "0 عدد"], ["مونتاژ هولدر فلزی فایر", "اسلایدر", "", "1 عدد"],
    ["پیش تولید انویل", "انویل", "", "1 عدد"], ["پیش تولید انویل", "رابط فک کوچک", "", "1 عدد"], ["پیش تولید انویل", "اتصال رابط فک", "", "1 عدد"],
    ["پیش تولید رابط بزرگ", "رابط فک بزرگ", "", "1 عدد"], ["پیش تولید رابط بزرگ", "اتصال رابط فک", "", "1 عدد"],
    ["پیش تولید اچ", "اچ کوچک", "", "1 عدد"], ["پیش تولید اچ", "اچ بزرگ", "", "1 عدد"], ["پیش تولید تیغ", "تیغ استپلر", "", "1 عدد"], ["پیش تولید تیغ", "قفل", "", "1 عدد"],
    ["مونتاژ فک فلزی", "پیش تولید انویل", "", "1 عدد"], ["مونتاژ فک فلزی", "پیش تولید رابط بزرگ", "", "1 عدد"], ["مونتاژ فک فلزی", "پیش تولید اچ", "", "2 عدد"], ["مونتاژ فک فلزی", "پیش تولید تیغ", "", "1 عدد"], ["مونتاژ فک فلزی", "شفت استپلر", "", "1 عدد"], ["مونتاژ فک فلزی", "محافظ شفت کوچک", "", "1 عدد"], ["مونتاژ فک فلزی", "محافظ شفت بزرگ", "", "1 عدد"], ["مونتاژ فک فلزی", "لوله فلزی", "", "1 عدد"], ["مونتاژ فک فلزی", "کلاهک ایمنی", "", "1 عدد"],
    ["پرچ بغل", "مونتاژ فک فلزی", "", "1 عدد"], ["پرچ بغل", "پین پرچ بغل", "", "2 عدد"], ["پرچ نهایی هولدر و فک فلزی", "پرچ بغل", "", "1 عدد"], ["پرچ نهایی هولدر و فک فلزی", "مونتاژ هولدر فلزی محصول نهایی", "", "1 عدد"], ["پرچ نهایی هولدر و فک فلزی", "پین پرچ کارتریج", "", "2 عدد"],
    ["بسته‌بندی", "پرچ نهایی هولدر و فک فلزی", "", "1 عدد"], ["بسته‌بندی", "ماژول فایر", "", "1 عدد"], ["بسته‌بندی", "بلیستر", "", "1 عدد"], ["بسته‌بندی", "تایوک", "", "1 عدد"], ["بسته‌بندی", "لیبل محصول", "", "1.175 عدد"], ["بسته‌بندی", "لیبل 4 تکه", "", "1 عدد"], ["بسته‌بندی", "اندیکاتور", "", "1 عدد"], ["بسته‌بندی", "محافظ قفل", "", "1 عدد"], ["بسته‌بندی", "برچسب اصالت انتخابی 10001 / 03001", "", "1 عدد"],
  ] },
  ...(["Medium", "Large", "XLarge"] as const).map((size): { code: string; name: string; family: string; variant: string; source: string; lines: SeedLine[] } => ({ code: `HMC-${size === "Medium" ? "M" : size === "Large" ? "L" : "XL"}`, name: `هموکلیپس ${size}`, family: "هموکلیپس", variant: size, source: "کلیپس اصلاحی.xlsx · مواداولیه", lines: [
    [`ماژول مونتاژ ${size}`, `کارتریج ${size}`, "", "1 عدد"], [`ماژول مونتاژ ${size}`, `کلیپس ${size}`, "", "6 عدد"], [`ماژول مونتاژ ${size}`, `کاور ${size}`, "", "1 عدد"],
    [`ماژول چسب ${size}`, `ماژول مونتاژ ${size}`, "", "1 عدد"], [`ماژول چسب ${size}`, "چسب", "", "1 عدد"],
    [`بسته‌بندی ${size}`, `ماژول چسب ${size}`, "", "1 عدد"], [`بسته‌بندی ${size}`, `بلیستر ${size}`, "", "1 عدد"], [`بسته‌بندی ${size}`, `تایوک چاپدار ${size}`, "", "1 عدد"], [`بسته‌بندی ${size}`, "برچسب اصالت", "", "1 عدد"], [`بسته‌بندی ${size}`, `جعبه ${size}`, "", "1/14 عدد"], [`بسته‌بندی ${size}`, "کارتن مادر", "", "1/700 عدد"], [`بسته‌بندی ${size}`, "لیبل محصول", "", "1.1 عدد"],
    [`بسته‌بندی کاغذ گرید ${size}`, `ماژول چسب ${size}`, "", "1 عدد"], [`بسته‌بندی کاغذ گرید ${size}`, `بلیستر ${size}`, "", "1 عدد"], [`بسته‌بندی کاغذ گرید ${size}`, `تایوک کاغذ گرید ${size}`, "", "1 عدد"], [`بسته‌بندی کاغذ گرید ${size}`, "اندیکاتور چسبی", "", "1 عدد"],
  ] })),
];

async function bootstrapCatalogIfEmpty(d1: D1Database) {
  const existing = await d1.prepare("SELECT count(*) as total FROM products").first<{ total: number }>();
  if (Number(existing?.total)) return false;
  for (const source of seedProducts) {
    const productId = `PRD-${source.code}`;
    await d1.prepare("INSERT INTO products (id, code, name, family, variant, bom_status, created_by_user_id) VALUES (?, ?, ?, 'تروکار', ?, ?, 'system')")
      .bind(productId, source.code, source.name, source.variant, source.lines ? "ready" : "needs_source").run();
    if (source.lines) {
      const revisionId = `BOM-${source.code}-1`;
      await d1.prepare("INSERT INTO bom_revisions (id, product_id, revision_no, status, source_name, notes) VALUES (?, ?, 1, 'active', ?, 'ورود اولیه از کاردکس‌های ارسالی')")
        .bind(revisionId, productId, source.source || "").run();
      await d1.batch(source.lines.flatMap(([section, itemName, itemCode, quantity], index) =>
        isAuthenticityBomLine({itemName,itemCode}) ? [] : [
        d1.prepare("INSERT INTO bom_lines (id, bom_revision_id, section, item_name, item_code, quantity, unit) VALUES (?, ?, ?, ?, ?, ?, '')")
          .bind(`LINE-${source.code}-${index + 1}`, revisionId, section, itemName, itemCode, quantity)]));
    }
  }
  for (const product of pendingMasterProducts) {
    await d1.prepare(`INSERT OR IGNORE INTO products
      (id, code, name, family, variant, bom_status, created_by_user_id)
      VALUES (?, ?, ?, ?, ?, 'needs_source', 'system')`)
      .bind(`PRD-${product.code}`, product.code, product.name, product.family, product.variant).run();
  }
  await d1.prepare(`INSERT INTO products
    (id, code, name, family, variant, bom_status, is_active, created_by_user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'system')`)
    .bind("PRD-BPO12", "BPO12", "تروکار 12 اپتیک", "تروکار", "اپتیک", "needs_source", 1).run();
  return true;
}

async function bootstrapAdditionalProductBoms(d1: D1Database) {
  for (const source of additionalProductBoms) {
    const productId = `PRD-${source.code}`;
    await d1.prepare(`INSERT OR IGNORE INTO products (id, code, name, family, variant, bom_status, created_by_user_id)
      VALUES (?, ?, ?, ?, ?, 'ready', 'system')`).bind(productId, source.code, source.name, source.family, source.variant).run();
    const revisionId = `BOM-${source.code}-1`;
    await d1.prepare(`INSERT OR IGNORE INTO bom_revisions (id, product_id, revision_no, status, bom_name, source_name, notes)
      VALUES (?, ?, 1, 'active', 'BOM 1', ?, 'ورود کامل از کاردکس مرجع')`).bind(revisionId, productId, source.source).run();
    await d1.batch(source.lines.flatMap(([section, itemName, itemCode, quantity], index) =>
        isAuthenticityBomLine({itemName,itemCode}) ? [] : [
      d1.prepare("INSERT OR IGNORE INTO bom_lines (id, bom_revision_id, section, item_name, item_code, quantity, unit) VALUES (?, ?, ?, ?, ?, ?, '')")
        .bind(`LINE-${source.code}-${index + 1}`, revisionId, section, itemName, itemCode, quantity)]));
  }
}

const asText = (payload: Record<string, unknown>, key: string) => String(payload[key] ?? "").trim();


// Source-asserted validation pattern (rendered-html.test); kept as the documented BOM quantity grammar.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- referenced by source-level contract test
const positiveBomQuantityPattern = /^(?:[0-9]+(?:\.[0-9]+)?)(?:\/[0-9]+(?:\.[0-9]+)?)?$/;

type CanonicalCatalogItem = { id: string; code: string; name: string; baseUnit: string };

/**
 * A BOM line must point at one central warehouse item whenever one is selected.
 * Names are convenient for people but are not safe identifiers (for example a
 * number of distinct trocar parts used to be called simply «پین»).  Keeping the
 * catalog code on the line gives MRP one stable key to aggregate by.
 */
async function canonicalBomLine(d1: D1Database, payload: Record<string, unknown>) {
  if(typeof payload.quantity !== "string" && typeof payload.quantity !== "number")throw Object.assign(new Error("مقدار ردیف BOM باید عدد یا کسر معتبر، متناهی و بزرگ‌تر از صفر باشد."),{code:"INVALID_QTY"});
  const catalogItemId = asText(payload, "catalogItemId");
  const enteredName = asText(payload, "itemName");
  const enteredCode = asText(payload, "itemCode");
  const enteredUnit = asText(payload, "unit");
  if (!catalogItemId) {
    const line={catalogItemId:"",itemName:enteredName,itemCode:enteredCode,unit:enteredUnit};
    const amount=safeBomAmount({...line,quantity:asText(payload,"quantity")});
    if(!amount.valid || !Number.isFinite(amount.amount) || amount.amount <= 0)throw Object.assign(new Error(`مقدار ردیف BOM باید عدد یا کسر معتبر، متناهی و بزرگ‌تر از صفر باشد. ${amount.reason} مقدار و واحد را از مرجع معتبر اصلاح کنید.`),{code:"INVALID_QTY"});
    return line;
  }
  const item = await d1.prepare("SELECT id, code, name, base_unit as baseUnit FROM inventory_catalog WHERE id = ? AND is_active = 1 LIMIT 1")
    .bind(catalogItemId).first<CanonicalCatalogItem>();
  if (!item) throw new Error("کالای مرکزی انتخاب‌شده معتبر یا فعال نیست.");
  const selectedUnit = enteredUnit || item.baseUnit || "عدد";
  const amount=safeBomAmount({catalogItemId:item.id,quantity:asText(payload,"quantity"),unit:selectedUnit,bomAuthoring:true},[item]);
  if(!amount.valid || !Number.isFinite(amount.amount) || amount.amount <= 0)throw Object.assign(new Error(`مقدار ردیف BOM باید عدد یا کسر معتبر، متناهی و بزرگ‌تر از صفر باشد. ${amount.reason} واحد پایهٔ این کالا «${item.baseUnit||"عدد"}» است؛ مقدار و واحد را از مرجع معتبر اصلاح کنید.`),{code:"INVALID_QTY"});
  return { catalogItemId: item.id, itemName: item.name, itemCode: item.code, unit: selectedUnit };
}

async function assertNoDuplicateBomLine(d1: D1Database, params: { bomRevisionId: string; section: string; catalogItemId: string; itemName: string; exceptId?: string }) {
  const identity = params.catalogItemId || params.itemName;
  const duplicate = await d1.prepare(`SELECT id FROM bom_lines
    WHERE bom_revision_id = ? AND section = ? AND (CASE WHEN ? <> '' THEN catalog_item_id ELSE item_name END) = ?
      AND id <> ? LIMIT 1`)
    .bind(params.bomRevisionId, params.section, params.catalogItemId, identity, params.exceptId || "").first<{ id: string }>();
  if (duplicate) throw new Error("این قلم با همین گروه قبلاً در BOM ثبت شده است؛ ردیف موجود را ویرایش کنید.");
}


async function countProductReferences(d1:D1Database,productId:string,productName:string) {
  const candidates = ["production_plans", "production_orders", "workflow_records", "qc_inspections", "module_records"];
  const schemaTables=[...candidates,'catalog_identity_events','module_rate_history'];
  const schema = await d1.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN (${schemaTables.map(() => "?").join(",")})`).bind(...schemaTables).all<{ name: string }>();
  const existingTables = new Set(schema.results.map((row) => row.name));
  const checks = candidates.filter(table=>existingTables.has(table)).map(table=>`NOT EXISTS(SELECT 1 FROM ${table} WHERE product_name=?)`);
  const args=checks.map(()=>productName);
  if(existingTables.has('catalog_identity_events')){
    checks.push('NOT EXISTS(SELECT 1 FROM catalog_identity_events WHERE product_id=?)');
    args.push(productId);
  }
  if(existingTables.has('module_rate_history')){
    checks.push('NOT EXISTS(SELECT 1 FROM module_rate_history WHERE product_key=?)');
    args.push(JSON.stringify(['product',productId]));
  }
  // Evaluate the references in the very batch that removes the BOM and product.
  return d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM products WHERE id=? AND name=?)
    ${checks.map(check=>'AND '+check).join(' ')} THEN 1 ELSE json('PRODUCT_REFERENCED') END`)
    .bind(productId,productName,...args);
}

async function readCatalog(d1: D1Database, user?: {id:string}) {
  const [products, revisions, lines] = await Promise.all([
    d1.prepare("SELECT id, code, name, family, variant, bom_status as bomStatus, is_active as isActive, created_at as createdAt FROM products ORDER BY is_active DESC, code").all(),
    d1.prepare("SELECT id, product_id as productId, revision_no as revisionNo, status, bom_name as bomName, source_name as sourceName, notes, created_by_name as createdByName, created_at as createdAt FROM bom_revisions ORDER BY product_id, revision_no DESC").all(),
    d1.prepare("SELECT b.id, b.bom_revision_id as bomRevisionId, b.section, b.item_name as itemName, b.item_code as itemCode, b.catalog_item_id as catalogItemId, c.code as catalogCode, c.name as catalogName, b.quantity, b.unit, b.notes, p.policy as el009LinePolicy FROM bom_lines b LEFT JOIN inventory_catalog c ON c.id=b.catalog_item_id LEFT JOIN el009_line_policy p ON p.line_id=b.id ORDER BY b.section, b.item_name").all(),
  ]);
  const usedRows=await d1.prepare('SELECT bom_revision_id FROM bom_revision_usage').all<{bom_revision_id:string}>();
  const usedIds=new Set(usedRows.results.map(row=>row.bom_revision_id));
  const labels=await d1.prepare('SELECT * FROM bom_revision_display_labels').all<{bom_revision_id:string;display_name:string;display_notes:string;revision:number}>();
  const amendments=await d1.prepare('SELECT revision_id,source_revision_id,content_version FROM bom_revision_amendments WHERE published_at IS NULL').all<{revision_id:string;source_revision_id:string;content_version:number}>();
  const amendmentByRevision=new Map(amendments.results.map(row=>[row.revision_id,row]));
  const decoratedRevisions=revisions.results.map(raw=>{
    const revision=raw as Record<string,unknown>;
    const product=products.results.find(row=>(row as Record<string,unknown>).id===revision.productId) as Record<string,unknown>|undefined;
    const amendment=amendmentByRevision.get(String(revision.id));
    const label=labels.results.find(row=>row.bom_revision_id===revision.id);
    const selectable=['active','available','draft'].includes(String(revision.status))&&(Boolean(product?.isActive)||Boolean(amendment&&user?.id===BOM_OWNER_ID))&&(!amendment||user?.id===BOM_OWNER_ID);
    const used=usedIds.has(String(revision.id));
    const activeCount=revisions.results.filter(row=>{const r=row as Record<string,unknown>;return r.productId===revision.productId&&r.status==='active';}).length;
    return {...revision,...(amendment?{amendmentSourceId:amendment.source_revision_id,amendmentVersion:amendment.content_version}:{}),
      ...(label?{bomName:label.display_name,notes:label.display_notes}:{}),metadataRevision:label?.revision||0,
      canEditMetadata:selectable,isUsed:used,canEdit:!used&&selectable&&(revision.status==='draft'||activeCount===1)};
  });
  const catalog=await d1.prepare("SELECT id,code,base_unit AS baseUnit FROM inventory_catalog WHERE is_active=1").all<{id:string;code:string;baseUnit:string}>();
  const computed=products.results.map(raw=>{
    const p=raw as Record<string,unknown>;
    const activeRevisions=revisions.results.filter(raw=>(raw as Record<string,unknown>).productId===p.id&&(raw as Record<string,unknown>).status==='active');
    const requiresManagementChange=revisions.results.some(raw=>(raw as Record<string,unknown>).productId===p.id&&usedIds.has(String((raw as Record<string,unknown>).id)));
    const revision=revisions.results.find(raw=>(raw as Record<string,unknown>).productId===p.id&&(raw as Record<string,unknown>).status==='active') as Record<string,unknown>|undefined;
    const rows=lines.results.filter(raw=>(raw as Record<string,unknown>).bomRevisionId===revision?.id);
    const issues=bomReadiness(rows.map(raw=>{const r=raw as Record<string,unknown>;return {id:String(r.id),bomRevisionId:String(r.bomRevisionId||''),section:String(r.section||''),itemName:String(r.itemName||''),itemCode:String(r.itemCode||''),catalogItemId:String(r.catalogItemId||''),quantity:String(r.quantity??''),unit:String(r.unit||''),notes:String(r.notes||''),el009LinePolicy:String(r.el009LinePolicy||'')};}),catalog.results,{productCode:String(p.code||'')});
    return {...p,requiresManagementChange,canCreateRevision:(Boolean(p.isActive)||user?.id===BOM_OWNER_ID)&&activeRevisions.length<=1&&(!requiresManagementChange||user?.id===BOM_OWNER_ID),storedBomStatus:p.bomStatus,bomStatus:!rows.length?'needs_source':issues.length||activeRevisions.length!==1?'needs_review':'ready',bomIssueCount:issues.length+(activeRevisions.length>1?1:0)};
  });
  return { products: computed, revisions: decoratedRevisions, lines: lines.results };
}

export async function GET(request: Request) {
  // Product/BOM names feed several permitted production forms. Navigation to
  // the BOM editor is role-controlled in the UI; every mutation is enforced
  // below, while this shared lookup remains available to authenticated users.
  try {
    const user=await requireSessionUser(request),query=new URL(request.url).searchParams;
    if(query.has('injectionReferenceCatalogId')){
      await requireRolePermission(user,'bom','view');
      const ids=query.getAll('injectionReferenceCatalogId'),catalogId=ids[0];
      if(ids.length!==1||!catalogId||catalogId.length>120)return Response.json({error:'شناسهٔ کالای مرجع معتبر نیست.'},{status:400});
      const db=getRuntimeD1();
      const item=await db.prepare(`SELECT c.id,c.code,c.base_unit AS baseUnit,c.is_active AS isActive
        FROM inventory_catalog c WHERE c.id=? AND c.is_active=1 AND c.base_unit='عدد'
        AND NOT EXISTS(SELECT 1 FROM inventory_catalog duplicate
          WHERE duplicate.id<>c.id AND duplicate.is_active=1 AND UPPER(TRIM(duplicate.code))=UPPER(TRIM(c.code)))`)
        .bind(catalogId).first<{id:string;code:string;baseUnit:string;isActive:number}>();
      if(!item)return Response.json({references:[]},{headers:{'Cache-Control':'private, no-store'}});
      const molds=(await db.prepare("SELECT id,category,code,name,is_active AS isActive FROM master_definitions WHERE category='mold' AND is_active=1").all()).results;
      const references=injectionEligibility(item,molds).molds.flatMap(mold=>
        typeof mold.code==='string'?findInjectionWorkbookReference(item.code,mold.code,item.id)||[]:[]);
      return Response.json({references},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(query.get('alerts')==='1')return Response.json(await readCatalogAlerts(getRuntimeD1()),{headers:{'Cache-Control':'private, no-store'}});
    return Response.json(await readCatalog(getRuntimeD1(),user));
  }
  catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403}); return Response.json({ error: error instanceof Error ? error.message : "دریافت فهرست محصولات انجام نشد." }, { status: error instanceof Error&&error.message==='ROLE_PERMISSION_DENIED'?403:error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500 }); }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const d1 = getRuntimeD1();
    const action = asText(payload, "action");
    let auditWritten=false;
    let createdRevisionId='';
    await requireRolePermission(user, "bom", action === "create-product" || action === "create-revision" || action === "add-line" ? "record" : "edit");
    if(user.id!==BOM_OWNER_ID&&await targetsOpenBomAmendment(d1,action,payload)){
      return Response.json({error:'ویرایش پیش‌نویس اصلاح BOM با میلاد زمانی است.'},{status:403});
    }
    if (action === "initialize-catalog-v1") {
      await requireRolePermission(user, "admin", "edit");
      const initialized = await bootstrapCatalogIfEmpty(d1);
      if (initialized) await bootstrapAdditionalProductBoms(d1);
      await writeAudit(user, {
        area: "catalog",
        action,
        entityType: "catalog",
        entityId: "bootstrap-v1",
        summary: initialized ? "کاتالوگ خالی با فرآیند صریح نسخه‌دار مقداردهی شد" : "مقداردهی کاتالوگ به‌دلیل غیرخالی بودن اجرا نشد",
      });
      return Response.json({ ...(await readCatalog(d1)), initialized }, { status: initialized ? 201 : 200 });
    } else if (action === "create-product") {
      const code = asText(payload, "code").toUpperCase().replace(/[^A-Z0-9-]/g, ""); const name = asText(payload, "name");
      if (!code || !name) return Response.json({ error: "کد و نام محصول الزامی است." }, { status: 400 });
      const duplicate = await d1.prepare("SELECT id FROM products WHERE code = ? OR name = ? LIMIT 1").bind(code, name).first<{ id: string }>();
      if (duplicate) return Response.json({ error: "محصولی با این کد یا نام قبلاً ثبت شده است." }, { status: 409 });
      await d1.prepare("INSERT INTO products (id, code, name, family, variant, bom_status, created_by_user_id) VALUES (?, ?, ?, ?, ?, 'needs_source', ?)").bind(`PRD-${crypto.randomUUID().slice(0, 8)}`, code, name, asText(payload, "family") || "تروکار", asText(payload, "variant"), user.id).run();
    } else if (action === "create-revision") {
      const productId = asText(payload, "productId"); if (!productId) return Response.json({ error: "محصول را انتخاب کنید." }, { status: 400 });
      const product=await d1.prepare('SELECT * FROM products WHERE id=?').bind(productId).first<{id:string;is_active:number;code:string;name:string}>();
      if(!product)return Response.json({error:'محصول پیدا نشد.'},{status:404});
      if(!product.is_active&&!(payload.plannedAmendment===true&&user.id===BOM_OWNER_ID))return Response.json({error:'محصول غیرفعال است.'},{status:409});
      const before=await d1.prepare('SELECT * FROM bom_revisions WHERE product_id=? ORDER BY revision_no DESC').bind(productId).all<Record<string,unknown>>();
      if(before.results.filter(row=>row.status==='active').length>1)return Response.json({error:'نسخه فعال BOM مبهم است؛ ابتدا تعاریف را بررسی کنید.'},{status:409});
      const used=await d1.prepare('SELECT 1 FROM bom_revisions r JOIN bom_revision_usage u ON u.bom_revision_id=r.id WHERE r.product_id=? LIMIT 1').bind(productId).first();
      const changeReason=asText(payload,'changeReason');
      if(used&&user.id!==BOM_OWNER_ID)return Response.json({error:'استثنای تغییر BOM استفاده‌شده فقط با تأیید شخص مدیر مجاز است.'},{status:403});
      if(used&&!changeReason)return Response.json({error:'علت استثنای تغییر BOM الزامی است.'},{status:400});
      const current = await d1.prepare("SELECT max(revision_no) as revisionNo FROM bom_revisions WHERE product_id = ?").bind(productId).first<{ revisionNo: number | null }>();
      const revisionNo = Number(current?.revisionNo || 0) + 1;
      const bomName = asText(payload, "bomName") || `BOM ${revisionNo}`;
      const revisionId = `BOM-${crypto.randomUUID().slice(0, 8)}`;
      const sourceRevisionId = asText(payload, "sourceRevisionId");
      const amendment=payload.plannedAmendment===true;
      if(amendment){
        if(user.id!==BOM_OWNER_ID)return Response.json({error:'تنها میلاد زمانی می‌تواند BOM برنامه را اصلاح کند.'},{status:403});
        await requireRolePermission(user,'bom','edit');
        if(!sourceRevisionId||!changeReason)
          return Response.json({error:'نسخهٔ مبنا و علت اصلاح را مشخص کنید.'},{status:400});
        const pending=await d1.prepare('SELECT a.revision_id FROM bom_revision_amendments a JOIN bom_revisions s ON s.id=a.source_revision_id WHERE a.source_revision_id=? AND s.product_id=? AND a.published_at IS NULL').bind(sourceRevisionId,productId).first<{revision_id:string}>();
        if(pending)return Response.json({...await readCatalog(d1,user),createdRevisionId:pending.revision_id});
      }

      let sourceStatus='',sourceSnapshot='',sourceSnapshotSql='';
      const reviewLines:Array<{id:string;reason:string}>=[];
      const cloneCorrections:Array<{lineId:string;itemCode:string;fromQuantity:string;fromUnit:string;toQuantity:string;toUnit:string;reason:string}>=[];
      const excludedAuthenticityLines:string[]=[];
      if (sourceRevisionId) {
        const source = await d1.prepare("SELECT product_id as productId,status FROM bom_revisions WHERE id = ?").bind(sourceRevisionId).first<{ productId: string;status:string }>();
        if (!source || source.productId !== productId) return Response.json({ error: "نسخه مبنای BOM با محصول انتخاب‌شده مطابقت ندارد." }, { status: 400 });
        const archiveCopy=amendment&&source.status==='archived';
        if(!archiveCopy&&!['active','available'].includes(source.status))return Response.json({error:"این BOM پیش‌نویس یا بایگانی است؛ مبنای نسخهٔ عملیاتی جدید نیست."},{status:409});
        if(amendment&&product.is_active&&!archiveCopy&&!await revisionIsUsed(d1,sourceRevisionId))
          return Response.json({error:'این نسخهٔ بلااستفاده مستقیماً قابل ویرایش است.'},{status:400});
        sourceStatus=source.status;
        // Compare the entire ordered source and its catalog/policy bindings in
        // the same transaction that creates the clone. No partial revision can
        // commit if an editable source changed after this preflight.
        sourceSnapshotSql=`SELECT COALESCE(json_group_array(json_object('id',id,'bomRevisionId',bomRevisionId,'section',section,'itemName',itemName,'itemCode',itemCode,'catalogItemId',catalogItemId,'quantity',quantity,'unit',unit,'notes',notes,'el009LinePolicy',el009LinePolicy,'catalogCode',catalogCode,'catalogName',catalogName,'baseUnit',baseUnit,'catalogActive',catalogActive)),'[]') FROM (SELECT b.id,b.bom_revision_id AS bomRevisionId,b.section,b.item_name AS itemName,b.item_code AS itemCode,b.catalog_item_id AS catalogItemId,b.quantity,b.unit,b.notes,p.policy AS el009LinePolicy,c.code AS catalogCode,c.name AS catalogName,c.base_unit AS baseUnit,c.is_active AS catalogActive FROM bom_lines b LEFT JOIN el009_line_policy p ON p.line_id=b.id LEFT JOIN inventory_catalog c ON c.id=b.catalog_item_id WHERE b.bom_revision_id=? ORDER BY b.id)`;
        const snapshot=await d1.prepare(`SELECT (${sourceSnapshotSql}) AS value`).bind(sourceRevisionId).first<{value:string}>();
        if(!snapshot?.value)return Response.json({error:'منبع BOM برای ساخت نسخه قابل بررسی نیست.'},{status:409});
        sourceSnapshot=snapshot.value;
        const sourceLines=JSON.parse(sourceSnapshot) as Array<{id:string;bomRevisionId:string;itemCode:string;catalogItemId:string;quantity:string;unit:string;notes:string;el009LinePolicy:string;catalogCode:string;catalogName:string;itemName:string;baseUnit:string;catalogActive:number}>;
        for(const line of sourceLines){
          if(isAuthenticityBomLine(line)){
            excludedAuthenticityLines.push(line.id);
            continue;
          }
          if(String(line.itemCode||'').toUpperCase()!=='EL009'&&String(line.catalogCode||'').toUpperCase()!=='EL009')continue;
          let sourceIssue='';
          let origin:Record<string,unknown>|null=null;
          if(line.catalogCode?.toUpperCase()!=='EL009'||!line.catalogItemId||!line.catalogActive||!line.baseUnit){
            sourceIssue='هویت و واحد لیبل ۸×۱۰ در نسخهٔ مبدأ معتبر نیست.';
          }else{
            const checked=safeBomAmount({...line,productCode:product.code,productName:product.name},[{id:line.catalogItemId,code:line.catalogCode,baseUnit:line.baseUnit}]);
            if(!checked.valid)sourceIssue='منشأ یا واحد لیبل ۸×۱۰ در نسخهٔ مبدأ نیازمند بررسی است.';
            try{origin=JSON.parse(line.notes||'{}');}catch{
              if(['{','['].includes((line.notes||'').trimStart()[0]))sourceIssue='منشأ لیبل ۸×۱۰ در نسخهٔ مبدأ قابل خواندن نیست.';
            }
          }
          if(sourceIssue){
            if(!amendment)return Response.json({error:sourceIssue},{status:409});
            reviewLines.push({id:line.id,reason:sourceIssue});
            continue;
          }
          const verified=verifiedEl009Source({...line,productCode:product.code,productName:product.name},origin);
          const exactPiece=verified==='pieceCount'&&line.quantity.trim()==='1'&&origin?.sourceQuantity==='1'&&origin?.sourceUnit==='عدد';
          const exactStapler=verified==='consumption'&&line.quantity.trim()==='1/1000'&&origin?.sourceQuantity==='1/1000'&&origin?.sourceUnit==='رول';
          if(line.unit==='رول'&&(exactPiece||exactStapler)){cloneCorrections.push({lineId:line.id,itemCode:'EL009',fromQuantity:line.quantity,fromUnit:line.unit,toQuantity:'1',toUnit:'عدد',reason:'تصمیم مالک: یک لیبل ۸×۱۰ برای محصول؛ منشأ مبدأ تأیید شد.'});}
        }
        if(excludedAuthenticityLines.length&&excludedAuthenticityLines.length===sourceLines.length)
          return Response.json({error:'نسخهٔ مبنا هیچ قلم مصرفی پس از کنارگذاری برچسب اصالت ندارد.'},{status:422});
      }
      const asAlternative=payload.asAlternative===true&&before.results.some(r=>r.status==='active');
      const statements = [
        ...(!asAlternative&&!amendment?[d1.prepare("UPDATE bom_revisions SET status = 'archived' WHERE product_id = ? AND status = 'active'").bind(productId)]:[]),
        d1.prepare("INSERT INTO bom_revisions (id, product_id, revision_no, status, bom_name, source_name, notes, created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(revisionId, productId, revisionNo, amendment?'draft':asAlternative?'available':'active', bomName, asText(payload, "sourceName"), asText(payload, "notes"), user.id, user.displayName),
        ...(amendment?[]:[d1.prepare("UPDATE products SET bom_status = 'ready' WHERE id = ?").bind(productId)]),
      ];
      if (sourceRevisionId) {
        const correctionIds=cloneCorrections.map(row=>row.lineId),marks=correctionIds.map(()=>'?').join(',');
        const reviewIds=reviewLines.map(row=>row.id);
        const reviewMarks=reviewIds.map(()=>'?').join(',');
        const checkedQuantity=correctionIds.length?`CASE WHEN id IN (${marks}) THEN '1' ELSE quantity END`:'quantity';
        const quantity=reviewIds.length?`CASE WHEN id IN (${reviewMarks}) THEN '' ELSE ${checkedQuantity} END`:checkedQuantity;
        const notes=reviewIds.length?`CASE WHEN id IN (${reviewMarks}) THEN 'نیازمند تأیید مقدار و واحد؛ ردیف مبدأ ' || id ELSE notes END`:'notes';
        const unit=correctionIds.length?`CASE WHEN id IN (${marks}) THEN 'عدد' ELSE unit END`:'unit';
        const excluded=excludedAuthenticityLines.length?` AND id NOT IN (${excludedAuthenticityLines.map(()=>'?').join(',')})`:'';
        statements.push(d1.prepare(`INSERT INTO bom_lines
        (id, bom_revision_id, section, item_name, item_code, catalog_item_id, quantity, unit, notes)
        SELECT 'LINE-' || lower(hex(randomblob(4))), ?, section, item_name, item_code, catalog_item_id, ${quantity}, ${unit}, ${notes}
        FROM bom_lines WHERE bom_revision_id = ?${excluded}`).bind(revisionId,...reviewIds,...correctionIds,...correctionIds,...reviewIds,sourceRevisionId,...excludedAuthenticityLines));
        statements.unshift(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM bom_revisions WHERE id=? AND product_id=? AND status=?) AND (${sourceSnapshotSql})=? THEN 1 ELSE json('BOM_REVISION_CONFLICT') END`).bind(sourceRevisionId,productId,sourceStatus,sourceRevisionId,sourceSnapshot));
      }
      statements.unshift(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM products WHERE id=? AND is_active=? AND code=? AND name=?)
        AND (SELECT COALESCE(MAX(revision_no),0) FROM bom_revisions WHERE product_id=?)=?
        AND (?=1 OR NOT EXISTS(SELECT 1 FROM bom_revisions r JOIN bom_revision_usage u ON u.bom_revision_id=r.id WHERE r.product_id=?))
        THEN 1 ELSE json('BOM_REVISION_CONFLICT') END`).bind(productId,product.is_active,product.code,product.name,productId,revisionNo-1,user.id===BOM_OWNER_ID&&Boolean(changeReason)?1:0,productId));
      if(amendment)statements.push(d1.prepare('INSERT INTO bom_revision_amendments(revision_id,source_revision_id,change_reason) VALUES(?,?,?)').bind(revisionId,sourceRevisionId,changeReason));
      statements.push(d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
        VALUES (?,'catalog','create-revision','bom_revision',?,'نسخه جدید BOM با حفظ سابقه ساخته شد',?,?,?,?)`).bind(`AUD-${crypto.randomUUID()}`,revisionId,JSON.stringify(before.results),JSON.stringify({revisionId,productId,revisionNo,sourceRevisionId,changeReason,plannedAmendment:amendment,cloneCorrections,reviewLines,excludedAuthenticityLines}),user.id,user.displayName));
      await d1.batch(statements);
      createdRevisionId=revisionId;
      auditWritten=true;
    } else if (action === 'publish-planned-bom-edit') {
      if(user.id!==BOM_OWNER_ID)return Response.json({error:'تنها میلاد زمانی می‌تواند اصلاح BOM را اعمال کند.'},{status:403});
      await publishBomAmendment(d1,user,{revisionId:payload.revisionId,expectedVersion:payload.expectedVersion,archiveStatus:payload.archiveStatus});
      auditWritten=true;
    } else if (action === 'update-revision-label') {
      const id=asText(payload,'revisionId'),name=asText(payload,'bomName'),notes=asText(payload,'notes'),expected=payload.expectedMetadataRevision;
      if(!id||!name||name.length>200||notes.length>5000||typeof expected!=='number'||!Number.isSafeInteger(expected)||expected<0)return Response.json({error:'نام، توضیحات و نسخه نمایشی BOM معتبر نیست.'},{status:400});
      const revision=await d1.prepare("SELECT r.id FROM bom_revisions r JOIN products p ON p.id=r.product_id WHERE r.id=? AND r.status IN ('active','available','draft') AND (p.is_active=1 OR EXISTS(SELECT 1 FROM bom_revision_amendments a WHERE a.revision_id=r.id AND a.published_at IS NULL AND r.status='draft'))").bind(id).first();
      if(!revision)return Response.json({error:'نسخه قابل انتخاب پیدا نشد.'},{status:409});
      const previous=await d1.prepare('SELECT * FROM bom_revision_display_labels WHERE bom_revision_id=?').bind(id).first();
      await d1.batch([
        d1.prepare("SELECT CASE WHEN COALESCE((SELECT revision FROM bom_revision_display_labels WHERE bom_revision_id=?),0)=? AND EXISTS(SELECT 1 FROM bom_revisions r JOIN products p ON p.id=r.product_id WHERE r.id=? AND r.status IN ('active','available','draft') AND (p.is_active=1 OR EXISTS(SELECT 1 FROM bom_revision_amendments a WHERE a.revision_id=r.id AND a.published_at IS NULL AND r.status='draft'))) THEN 1 ELSE json('BOM_METADATA_CONFLICT') END").bind(id,expected,id),
        d1.prepare("INSERT INTO bom_revision_display_labels(bom_revision_id,display_name,display_notes,revision,updated_by_user_id,updated_by_name) VALUES(?,?,?,?,?,?) ON CONFLICT(bom_revision_id) DO UPDATE SET display_name=excluded.display_name,display_notes=excluded.display_notes,revision=excluded.revision,updated_by_user_id=excluded.updated_by_user_id,updated_by_name=excluded.updated_by_name,updated_at=CURRENT_TIMESTAMP").bind(id,name,notes,expected+1,user.id,user.displayName),
        d1.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'catalog','update-revision-label','bom_revision',?,'نام نمایشی BOM با حفظ مرجع تاریخی ویرایش شد',?,?,?,?)").bind('AUD-'+crypto.randomUUID(),id,JSON.stringify(previous||{}),JSON.stringify({name,notes,metadataRevision:expected+1}),user.id,user.displayName),
      ]);auditWritten=true;
    } else if (action === "update-revision") {
      const revisionId = asText(payload, "revisionId");
      const bomName = asText(payload, "bomName");
      if (!revisionId || !bomName) return Response.json({ error: "نام BOM و نسخه موردنظر الزامی است." }, { status: 400 });
      await assertEditableBomRevision(d1,revisionId);
      await d1.prepare("UPDATE bom_revisions SET bom_name = ?, notes = ? WHERE id = ?").bind(bomName, asText(payload, "notes"), revisionId).run();
    } else if (action === "delete-revision") {
      const revisionId = asText(payload, "revisionId");
      const revision = await d1.prepare("SELECT product_id as productId,status FROM bom_revisions WHERE id = ?").bind(revisionId).first<{ productId: string;status:string }>();
      if (!revision) return Response.json({ error: "نسخه BOM پیدا نشد." }, { status: 404 });
      if(await revisionIsUsed(d1,revisionId))throw Error("BOM_REVISION_USED");
      const references = await d1.batch([
        d1.prepare("SELECT COUNT(*) as total FROM production_plans WHERE bom_revision_id = ?").bind(revisionId),
        d1.prepare("SELECT COUNT(*) as total FROM production_orders WHERE bom_revision_id = ?").bind(revisionId),
        d1.prepare("SELECT COUNT(*) as total FROM cleanroom_material_requests WHERE bom_revision_id = ?").bind(revisionId),
        d1.prepare("SELECT COUNT(*) as total FROM packaging_batches WHERE bom_revision_id = ?").bind(revisionId),
      ]);
      const used = references.reduce((sum, result) => sum + Number((result.results?.[0] as { total?: number } | undefined)?.total || 0), 0);
      if (used) return Response.json({ error: "این BOM در گردش تولید استفاده شده و قابل حذف نیست؛ نسخه جدید بسازید یا آن را بایگانی کنید." }, { status: 409 });
      const fallback=revision.status==='active'?await d1.prepare("SELECT id FROM bom_revisions WHERE product_id=? AND id<>? AND status='available' ORDER BY revision_no DESC LIMIT 1").bind(revision.productId,revisionId).first<{id:string}>():null;
      await d1.batch([
        d1.prepare("DELETE FROM bom_lines WHERE bom_revision_id = ?").bind(revisionId),
        d1.prepare("DELETE FROM bom_revisions WHERE id = ?").bind(revisionId),
        ...(revision.status==='active'?(fallback?[
          d1.prepare("UPDATE bom_revisions SET status='active' WHERE id=?").bind(fallback.id),
          d1.prepare("UPDATE products SET bom_status='ready' WHERE id=?").bind(revision.productId),
        ]:[d1.prepare("UPDATE products SET bom_status='needs_source' WHERE id=?").bind(revision.productId)]):[]),
      ]);
    } else if (action === "delete-product") {
      const productId = asText(payload, "productId");
      if (!productId) return Response.json({ error: "محصول مشخص نیست." }, { status: 400 });
      const product = await d1.prepare("SELECT name FROM products WHERE id = ?").bind(productId).first<{ name: string }>();
      if (!product) return Response.json({ error: "محصول پیدا نشد." }, { status: 404 });
      try {
        await d1.batch([
          await countProductReferences(d1,productId,product.name),
          d1.prepare("DELETE FROM bom_lines WHERE bom_revision_id IN (SELECT id FROM bom_revisions WHERE product_id = ?)").bind(productId),
          d1.prepare("DELETE FROM bom_revisions WHERE product_id = ?").bind(productId),
          d1.prepare("DELETE FROM products WHERE id = ?").bind(productId),
        ]);
      } catch(error) {
        if(error instanceof Error&&/PRODUCT_REFERENCED|malformed JSON/.test(error.message))
          return Response.json({ error: "این محصول نرخ ثبت‌شده یا سابقه عملیاتی دارد و قابل حذف دائمی نیست؛ آن را غیرفعال کنید." }, { status: 409 });
        throw error;
      }
    } else if (action === "deactivate-product" || action === "restore-product") {
      const productId = asText(payload, "productId");
      if (!productId) return Response.json({ error: "محصول مشخص نیست." }, { status: 400 });
      await d1.prepare("UPDATE products SET is_active = ? WHERE id = ?").bind(action === "restore-product" ? 1 : 0, productId).run();
    } else if (action === "add-line") {
      const bomRevisionId = asText(payload, "bomRevisionId"); const itemName = asText(payload, "itemName");
      if (!bomRevisionId || (!itemName && !asText(payload, "catalogItemId"))) return Response.json({ error: "نسخه BOM و شرح قلم یا کالای مرکزی الزامی است." }, { status: 400 });
      await assertEditableBomRevision(d1,bomRevisionId);
      const line = await canonicalBomLine(d1, payload);
      if(isAuthenticityBomLine(line))return Response.json({error:retiredAuthenticityBomMessage},{status:422});
      if (!line.unit) return Response.json({ error: "واحد مصرف الزامی است." }, { status: 400 });
      await assertNoDuplicateBomLine(d1, { bomRevisionId, section: asText(payload, "section"), catalogItemId: line.catalogItemId, itemName: line.itemName });
      await d1.prepare("INSERT INTO bom_lines (id, bom_revision_id, section, item_name, item_code, catalog_item_id, quantity, unit, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(`LINE-${crypto.randomUUID().slice(0, 8)}`, bomRevisionId, asText(payload, "section"), line.itemName, line.itemCode, line.catalogItemId, asText(payload, "quantity"), line.unit, asText(payload, "notes")).run();
    } else if (action === "update-line") {
      const lineId = asText(payload, "lineId"); const itemName = asText(payload, "itemName");
      if (!lineId || !itemName) return Response.json({ error: "شرح قلم الزامی است." }, { status: 400 });
      const current = await d1.prepare("SELECT bom_revision_id as bomRevisionId, quantity, unit, notes FROM bom_lines WHERE id = ?").bind(lineId).first<{ bomRevisionId: string; quantity: string; unit: string; notes: string }>();
      if (!current) return Response.json({ error: "ردیف BOM پیدا نشد." }, { status: 404 });
      await assertEditableBomRevision(d1,current.bomRevisionId);
      const line = await canonicalBomLine(d1, payload);
      if(isAuthenticityBomLine(line))return Response.json({error:retiredAuthenticityBomMessage},{status:422});
      const notes = Object.prototype.hasOwnProperty.call(payload, "notes") ? asText(payload, "notes") : String(current.notes ?? "");
      let quantity = asText(payload, "quantity");
      let unit = line.unit;
      if (payload.explicitConsumptionUnit!==true && line.catalogItemId && unit && String(current.unit || "").trim() && unit !== String(current.unit).trim() && quantity === String(current.quantity ?? "").trim()) {
        const catalog = await d1.prepare("SELECT id, code, name, base_unit as baseUnit FROM inventory_catalog WHERE id = ? AND is_active = 1 LIMIT 1").bind(line.catalogItemId).first<CanonicalCatalogItem>();
        if (catalog && unit === String(catalog.baseUnit || "").trim()) {
          const converted = safeBomAmount({ catalogItemId: catalog.id, itemCode: catalog.code, quantity: String(current.quantity ?? ""), unit: String(current.unit ?? ""), bomAuthoring: true }, [catalog]);
          if (converted.valid && Number.isFinite(converted.amount) && converted.amount > 0 && (converted.conversion || converted.unitBasis === "SI")) quantity = String(converted.amount);
          else { unit = String(current.unit); quantity = String(current.quantity ?? ""); }
        }
      }
      await assertNoDuplicateBomLine(d1, { bomRevisionId: current.bomRevisionId, section: asText(payload, "section"), catalogItemId: line.catalogItemId, itemName: line.itemName, exceptId: lineId });
      await d1.prepare("UPDATE bom_lines SET section = ?, item_name = ?, item_code = ?, catalog_item_id = ?, quantity = ?, unit = ?, notes = ? WHERE id = ?").bind(asText(payload, "section"), line.itemName, line.itemCode, line.catalogItemId, quantity, unit, notes, lineId).run();
    } else if (action === "delete-line") {
      const lineId = asText(payload, "lineId"); if (!lineId) return Response.json({ error: "ردیف BOM مشخص نیست." }, { status: 400 });
      const current=await d1.prepare('SELECT bom_revision_id AS bomRevisionId FROM bom_lines WHERE id=?').bind(lineId).first<{bomRevisionId:string}>();
      if(!current)return Response.json({error:'ردیف BOM پیدا نشد.'},{status:404});
      await assertEditableBomRevision(d1,current.bomRevisionId);
      await d1.prepare("DELETE FROM bom_lines WHERE id = ?").bind(lineId).run();
    } else return Response.json({ error: "عملیات کاتالوگ شناخته نشد." }, { status: 400 });
    const entityType = action.includes("product") ? "product" : action.includes("revision") ? "bom_revision" : "bom_line";
    const entityId = asText(payload, entityType === "product" ? "productId" : entityType === "bom_revision" ? "revisionId" : "lineId");
    const summaries: Record<string, string> = {
      "create-product": "محصول جدید تعریف شد", "delete-product": "محصول بدون سابقه حذف شد", "deactivate-product": "محصول غیرفعال شد", "restore-product": "محصول فعال شد",
      "create-revision": "نسخه جدید BOM ساخته شد", "update-revision": "مشخصات BOM ویرایش شد", "delete-revision": "BOM بدون سابقه حذف شد",
      "add-line": "ردیف BOM اضافه شد", "update-line": "ردیف BOM ویرایش شد", "delete-line": "ردیف BOM حذف شد",
    };
    if(!auditWritten)await writeAudit(user, { area: "catalog", action, entityType, entityId, summary: summaries[action] || "تعاریف کالا تغییر کرد", after: payload });
    return Response.json({...(await readCatalog(d1,user)),...(createdRevisionId?{createdRevisionId}:{})}, { status: 201 });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const message = error instanceof Error ? error.message : "ذخیره کاتالوگ انجام نشد.";
    if(message.includes('INVENTORY_CATALOG_RETIRED'))return Response.json({error:retiredInventoryCatalogMessage},{status:409});
    if(error instanceof Error && "code" in error && error.code === "INVALID_QTY")return Response.json({error:message,code:"INVALID_QTY",field:"quantity"},{status:422});
    if(message.startsWith('BOM_ARCHIVE_NOT_READY:'))return Response.json({error:message.slice('BOM_ARCHIVE_NOT_READY:'.length)},{status:422});
    if(message.startsWith('BOM_AMENDMENT_')||message.includes('UNIQUE constraint failed: bom_revision_amendments.source_revision_id'))return Response.json({error:'پیش‌نویس، برنامه یا نسخهٔ مبنا تغییر کرده است. فهرست را تازه کنید و دوباره بررسی کنید.'},{status:409});
    if(/BOM_REVISION_USED/.test(message))return Response.json({error:'این نسخه BOM در گردش تولید استفاده شده و تغییر یا حذف آن مجاز نیست؛ نسخه جدید بسازید.'},{status:409});
    if(/BOM_REVISION_(?:INACTIVE|AMBIGUOUS|CONFLICT)|malformed JSON/.test(message))return Response.json({error:'نسخه BOM فعال و یکتا نیست یا هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.'},{status:409});
    if(message==='BOM_REVISION_MISSING')return Response.json({error:'نسخه BOM پیدا نشد.'},{status:404});
    const status = message === "AUTH_REQUIRED" ? 401 : message.includes("دسترسی") || message.includes("PERMISSION") ? 403 : message.startsWith("ردیف BOM ثبت نشد:") ? 400 : 500;
    return Response.json({ error: message }, { status });
  }
}
