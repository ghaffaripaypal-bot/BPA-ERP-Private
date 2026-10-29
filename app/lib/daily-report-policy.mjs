// Owner-approved source policy. Stored workday/breach deadlines are historical snapshots.
export function createDailyReportPolicy(cutoff='20:00') {
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(cutoff))throw Error('مهلت گزارش معتبر نیست.');
 const displayCutoff=cutoff.replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
 const penalty=Object.freeze({currency:'IRR',firstRial:2000000,stepRial:1000000,
  label:'بار اول ۲٬۰۰۰٬۰۰۰ ریال (۲۰۰٬۰۰۰ تومان) و هر بار ۱٬۰۰۰٬۰۰۰ ریال (۱۰۰٬۰۰۰ تومان) بیشتر؛ شمارش ابتدای هر ماه شمسی از نو آغاز می‌شود.'});
 return Object.freeze({cutoff,displayCutoff,penalty,
  deadline:date=>new Date(`${date}T${cutoff}:00+03:30`).toISOString(),
  dueLabel:`مهلت تا ساعت ${displayCutoff}`,
  managerNoticeTitle:`گزارش‌های ارسال‌نشده تا ساعت ${displayCutoff}`,
 });
}
export const dailyReportPolicy=createDailyReportPolicy();
