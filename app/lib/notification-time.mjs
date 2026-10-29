// SQLite CURRENT_TIMESTAMP is UTC without a suffix. Never interpret it in the
// browser's timezone; explicit ISO offsets already describe an absolute instant.
export function notificationTimestamp(value) {
  if(typeof value!=='string')return null;
  const text=value.trim();
  if(!/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(text))return null;
  const [year,month,day]=text.slice(0,10).split('-').map(Number);
  const calendar=new Date(Date.UTC(year,month-1,day));
  if(calendar.getUTCFullYear()!==year||calendar.getUTCMonth()!==month-1||calendar.getUTCDate()!==day)return null;
  const normalized=text.replace(' ','T');
  const instant=Date.parse(!normalized.includes('T')?normalized+'T00:00:00Z':/Z|[+-]\d{2}:?\d{2}$/.test(normalized)?normalized:normalized+'Z');
  return Number.isFinite(instant)?instant:null;
}
const dateTime=new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function formatNotificationDateTime(value) {
  const timestamp=notificationTimestamp(value);
  return timestamp===null?'زمان نامشخص':dateTime.format(new Date(timestamp));
}
export function sortNotificationsNewestFirst(notices) {
  return [...notices].sort((a,b)=>{
    const left=notificationTimestamp(a.createdAt),right=notificationTimestamp(b.createdAt);
    if(left!==right){if(left===null)return 1;if(right===null)return -1;return right-left;}
    const aId=String(a.id??''),bId=String(b.id??'');
    return aId===bId?0:aId<bId?1:-1;
  });
}
