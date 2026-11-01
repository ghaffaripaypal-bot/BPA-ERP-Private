export function validateQcVisits(rows, receivedQty, rejectedQty) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) throw new Error("یک تا ۱۰۰ ردیف بازرسی وارد کنید.");
  const visits = rows.map(row => ({ inspectionDate: String(row?.inspectionDate || ""), inspectionTime: String(row?.inspectionTime || ""), sampleSize: Number(row?.sampleSize) }));
  if (visits.some(row => !/^1[34]\d{2}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/.test(row.inspectionDate)
    || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.inspectionTime) || !Number.isSafeInteger(row.sampleSize) || row.sampleSize <= 0)) {
    throw new Error("تاریخ، ساعت ۲۴ ساعته و تعداد صحیح مثبت نمونه در تمام ردیف‌ها الزامی است.");
  }
  const sampleSize = visits.reduce((sum, row) => sum + row.sampleSize, 0);
  if (!Number.isFinite(receivedQty) || receivedQty <= 0 || sampleSize > receivedQty) throw new Error("جمع نمونه‌ها نباید از تعداد دریافتی بیشتر باشد.");
  if (!Number.isFinite(rejectedQty) || rejectedQty < 0 || rejectedQty > sampleSize) throw new Error("تعداد ردشده باید بین صفر و جمع نمونه‌ها باشد.");
  return { visits, sampleSize };
}
