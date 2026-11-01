// Read-only per-refresh projection. No TTL, cross-user cache, or partial snapshots.
export async function loadAlertSources(fetcher,signal){
 const get=async(path,keys)=>{const response=await fetcher(path,{cache:'no-store',signal});const data=await response.json();if(!response.ok)throw Error(typeof data?.error==='string'?data.error:'دریافت کامل منابع هشدار انجام نشد.');for(const key of keys)if(!Array.isArray(data[key]))throw Error('پاسخ منبع هشدار کامل نیست.');return data;};
 const quality=async()=>{const releases=[],seen=new Set();let cursor=null;do{const params=new URLSearchParams({alerts:'1',pageSize:'100'});if(cursor)params.set('cursor',cursor);const data=await get('/api/quality-releases?'+params,['releases']);releases.push(...data.releases);cursor=data.nextCursor||null;if(cursor&&seen.has(cursor))throw Error('صفحه‌بندی بچ‌های خروجی تکرار شد.');if(cursor)seen.add(cursor);}while(cursor);return releases;};
 const [w,c,p,o,releases]=await Promise.all([get('/api/warehouses?alerts=1',['items']),get('/api/catalog?alerts=1',['products','revisions','lines']),get('/api/purchase-requests?alerts=1',['requests']),get('/api/production-orders?alerts=1',['orders']),quality()]);
 return {items:w.items,products:c.products,revisions:c.revisions,lines:c.lines,purchases:p.requests,orders:o.orders,releases};
}
