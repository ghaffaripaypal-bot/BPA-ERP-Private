export function purchaseSmsCode(requestNo) {
  const match=String(requestNo).match(/(?:^|-)(\d{6})(?:-|$)/);
  if(!match) throw new Error('PURCHASE_SMS_REFERENCE_INVALID');
  return match[1];
}

export const purchaseSmsBrowserPendingComment='ارسال به مرورگر واگذار شد؛ نتیجه ارسال هنوز تأیید نشده است';

// Relay acceptance is not handset delivery. The signed relay receipt is `{ok, pattern}` and this codebase does not read a delivered/handset flag.
export const purchaseSmsHandoffComments=Object.freeze({
  accepted:'رله درخواست را پذیرفت؛ تحویل به گوشی تأیید نشده است',
  failed:'ارسال پیامک ناموفق بود',
  unknown:'نتیجهٔ ارسال پیامک نامشخص است؛ رسید قطعی دریافت نشد',
});

export function purchaseSmsHandoffOutcome(result) {
  if(result&&typeof result==='object'&&result.ok===true) return 'accepted';
  return result?.ok===false ? 'failed' : 'unknown';
}

export function workflowSmsOutcome(result) {
  if(result?.sent===true)return 'accepted';
  const reason=String(result?.reason||'');
  if(!result || /relay_unconfirmed|transport_outcome_unknown|_http_(?:5[0-9]{2}|408)(?:$|[:;])/.test(reason))return 'unknown';
  return 'failed';
}

function purchaseHandoffId(data) {
  const documentId=String(data?.documentId||'').trim();
  const purchaseId=String(data?.purchaseRequest?.id||'').trim();
  if(documentId&&purchaseId&&documentId!==purchaseId) return '';
  return documentId||purchaseId;
}

async function recordPurchaseSmsHandoff(purchaseId, outcome) {
  const response=await fetch('/api/purchase-requests', {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'record-sms-handoff', id:purchaseId, outcome}),
  });
  if(!response.ok) throw new Error('PURCHASE_SMS_HANDOFF_UNSTORED');
}

// Notification delivery must never turn a committed purchase into a failed form.
export async function purchaseSmsNotice(data, deliver, record=recordPurchaseSmsHandoff) {
  if(data.relayRequest){
    let outcome='unknown';
    let notice='ارسال پیامک تأیید نشد. درخواست ثبت شده است؛ آن را دوباره ثبت نکنید.';
    try {
      outcome=purchaseSmsHandoffOutcome(await deliver(data.relayRequest));
      if(outcome==='accepted') notice='';
    } catch (error) { outcome=error?.smsOutcome==='failed'?'failed':'unknown'; }
    const purchaseId=purchaseHandoffId(data);
    const unstored='نتیجه ارسال در سابقه ثبت نشد. درخواست ثبت شده است؛ آن را دوباره ثبت نکنید.';
    if(!purchaseId) return unstored;
    try { await record(purchaseId, outcome); }
    catch { return unstored; }
    return notice;
  }
  if(data.smsStatus==='failed')return 'پیامک ارسال نشد. درخواست ثبت شده است؛ آن را دوباره ثبت نکنید.';
  if(data.smsStatus==='partial')return 'ارسال پیامک به بعضی گیرندگان تأیید نشد. درخواست ثبت شده است؛ آن را دوباره ثبت نکنید.';
  if(data.smsStatus==='unknown')return 'درخواست قبلاً ثبت شده است؛ وضعیت پیامک نامشخص است. دوباره ثبت نکنید.';
  return '';
}
