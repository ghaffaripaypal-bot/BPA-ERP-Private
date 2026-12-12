// Read cases and history separately so even one case with many events has bounded responses.
export async function readNcrRegister(fetcher, focusId = '', signal) {
  async function pages(kind, field) {
    const rows = [];
    const seen = new Set();
    let cursor = '', options;
    do {
      const query = new URLSearchParams({register:kind});
      if (cursor) query.set('after', cursor);
      const response = await fetcher('/api/nonconformities?' + query, {cache:'no-store',signal});
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'دریافت عدم انطباق‌ها انجام نشد.');
      if (!Array.isArray(data[field])) throw Error('پاسخ فهرست عدم انطباق‌ها ناقص است.');
      if (!options) options = {people:data.people,permissions:data.permissions};
      for (const row of data[field]) rows.push(row);
      cursor = data.nextCursor;
      if (cursor && (typeof cursor !== 'string' || seen.has(cursor))) throw Error('ادامهٔ فهرست عدم انطباق‌ها معتبر نیست.');
      seen.add(cursor);
    } while (cursor);
    return {rows,options};
  }
  const [cases,history] = await Promise.all([pages('cases','ncrs'),pages('history','history')]);
  const compare = (a,b) => a===b?0:a>b?-1:1;
  const newestFirst = (a,b) => compare(a.createdAt,b.createdAt) || compare(a.id,b.id);
  const byId = new Map(cases.rows.map(row => [row.id,{...row,history:[]}]));
  for (const row of history.rows.sort(newestFirst)) byId.get(row.ncrId)?.history.push(row);
  const ncrs = [...byId.values()].sort((a,b) => Number(b.id===focusId)-Number(a.id===focusId) || newestFirst(a,b));
  return {...cases.options,ncrs};
}

// Historical registers used two terminal names before the closed_* states.
export function isClosedNcr(status) {
  return status==='closed'||status==='scrapped'||(typeof status==='string'&&status.startsWith('closed_'));
}

export function filterNcrCases(ncrs, filter) {
  return filter==='all'?ncrs:ncrs.filter(row=>(filter==='closed')===isClosedNcr(row.status));
}

export function ncrWorkbookRows(ncrs,formatDate,statusLabels,dispositionLabels) {
  return ncrs.map((ncr) => ({
      شماره: ncr.ncrNo,
      تاریخ: formatDate(ncr.createdAt),
      محصول: ncr.productName,
      Lot: ncr.lotNumber,
      تعداد_مردود: ncr.rejectedQty,
      واحد: ncr.unit,
      وضعیت: statusLabels[ncr.status] || ncr.status || "نامشخص",
      تعیین_تکلیف: dispositionLabels[ncr.disposition] || ncr.disposition,
      علت: ncr.reason,
      مسئول: ncr.assignedToName,
      مهلت: ncr.dueDate,
      توضیحات: ncr.dispositionNotes,
      بسته_توسط: ncr.closedByName,
    }));
}
