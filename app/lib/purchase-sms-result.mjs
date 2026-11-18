export function purchaseSmsCode(requestNo) {
  const match=String(requestNo).match(/(?:^|-)(\d{6})(?:-|$)/);
  if(!match) throw new Error('PURCHASE_SMS_REFERENCE_INVALID');
  return match[1];
}

// Notification delivery must never turn a committed purchase into a failed form.
export async function purchaseSmsNotice(data, deliver) {
  if(data.relayRequest){
    try { await deliver(data.relayRequest); return ''; }
    catch { return 'ارسال پیامک تأیید نشد. درخواست ثبت شده است؛ آن را دوباره ثبت نکنید.'; }
  }
  if(data.smsStatus==='failed')return 'پیامک ارسال نشد. درخواست ثبت شده است؛ آن را دوباره ثبت نکنید.';
  if(data.smsStatus==='partial')return 'ارسال پیامک به بعضی گیرندگان تأیید نشد. درخواست ثبت شده است؛ آن را دوباره ثبت نکنید.';
  if(data.smsStatus==='unknown')return 'این درخواست قبلاً ثبت شده است؛ وضعیت پیامک مشخص نیست. دوباره ثبت نکنید.';
  return '';
}
