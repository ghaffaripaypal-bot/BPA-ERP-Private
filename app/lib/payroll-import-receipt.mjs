export function payrollImportReceiptDetail({status, unmatched=[], error}) {
  return JSON.stringify({status, unmatched:[...unmatched].slice(0,100), ...(error?{error}:{})});
}

export function parsePayrollImportReceipt(detailJson) {
  try {
    const parsed=JSON.parse(detailJson || '[]');
    if (Array.isArray(parsed)) return {status:'complete', unmatched:parsed};
    return {status:parsed?.status || 'complete', unmatched:parsed?.unmatched || [], error:parsed?.error};
  } catch {
    return {status:'unknown', unmatched:[]};
  }
}
