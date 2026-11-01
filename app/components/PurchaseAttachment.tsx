export function PurchaseAttachment({data='',url='',name='پیوست خرید'}:{data?:string;url?:string;name?:string}) {
  const reference=data.trim();
  const external=/^https?:\/\//i.test(url.trim()) ? url.trim() : '';
  const href=reference.startsWith('r2:attachments/purchase/')
    ? `/api/files?${new URLSearchParams({key:reference.slice(3)})}`
    : reference.startsWith('data:') ? reference : !reference ? external : '';
  if(!href)return name && (reference || url || name!=='پیوست خرید')
    ? <span className="purchase-attachment-missing">{name}<small>فایل قابل دریافت موجود نیست؛ پیوست باید دوباره بارگذاری شود.</small></span>
    : <>—</>;
  // Native navigation preserves the download gesture on mobile; the file API
  // checks the same purchase scope and supplies the original filename.
  return <span className="purchase-attachment"><a className="purchase-attachment-link" href={href} download={external && !reference ? undefined : name || 'attachment'} target="_blank" rel="noopener noreferrer"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4"/></svg><span><b>{name || 'پیوست خرید'}</b><small>{external && !reference ? 'باز کردن پیوست' : 'دریافت فایل'}</small></span></a></span>;
}
