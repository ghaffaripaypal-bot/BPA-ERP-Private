export const displayDigits = (value) =>
  String(value).replace(/[0-9]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);

export function reportFilterSummary(fromDate, toDate, product, tab) {
  const dates = fromDate && toDate
    ? `${displayDigits(fromDate)} تا ${displayDigits(toDate)}`
    : fromDate ? `از ${displayDigits(fromDate)} به بعد`
      : toDate ? `تا ${displayDigits(toDate)}` : "همه تاریخ‌ها";
  return dates + (tab === "audit" || tab === "labor" ? "" : ` · ${product || "همه محصولات"}`);
}
