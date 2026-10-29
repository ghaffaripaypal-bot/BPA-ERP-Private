// Report reads retain the permissions and record scope of each operational API.
const sources={
 cleanroom:[{path:'/api/workflow-records',fields:{records:'workflowRecords'},paged:true}],
 production:[{path:'/api/production-plans',fields:{plans:'plans'}},{path:'/api/workflow-records',fields:{records:'workflowRecords'},paged:true}],
 injection:[{path:'/api/workflow-records',fields:{records:'workflowRecords'},paged:true},{path:'/api/injection-material-requests',fields:{requests:'injectionRequests'},paged:true}],
 quality:[{path:'/api/qc-inspections',fields:{inspections:'inspections'},paged:true},{path:'/api/nonconformities',fields:{ncrs:'ncrs'},paged:true}],
 inventory:[{path:'/api/warehouses',fields:{items:'items',warehouses:'warehouses'}},{path:'/api/warehouses',query:{action:'movement-history'},fields:{movements:'movements'},offset:true},{path:'/api/purchase-requests',fields:{requests:'purchaseRequests'},paged:true}],
 performance:[{path:'/api/module-records',fields:{records:'records'},paged:true}],
 labor:[{path:'/api/module-records',fields:{records:'records'},paged:true}],
 audit:[{path:'/api/audit-log',fields:{events:'auditEvents'},paged:true}],
};
export const reportSources=tab=>sources[tab]||sources.production;
/**
 * @param {typeof fetch} fetcher
 * @param {string} tab
 * @param {{signal?: AbortSignal, params?: Record<string,string>}} options
 */
export async function loadReportData(fetcher,tab,options={}){
 const {signal,params={}}=options;
 const result={};
 await Promise.all(reportSources(tab).map(async source=>{
  const seen=new Set();let cursor=null,page=0,hasMore=false;
  do{
   signal?.throwIfAborted();
   const query=new URLSearchParams({...params,...source.query});query.set('report','1');if(source.paged||source.offset)query.set('pageSize','100');if(source.offset)query.set('page',String(page));if(cursor)query.set('cursor',cursor);
   const response=await fetcher(source.path+(query.size?'?'+query:''),{cache:'no-store',signal});
   const data=await response.json();
   signal?.throwIfAborted();
   if(!response.ok)throw Error(data.error||'دریافت اطلاعات گزارش انجام نشد.');
   for(const [field,key] of Object.entries(source.fields)){
    if(!Array.isArray(data[field]))throw Error('پاسخ گزارش کامل نیست؛ دوباره تلاش کنید.');
    (result[key]??=[]).push(...data[field]);
   }
   cursor=source.paged?data.nextCursor:null;
   if(source.offset){const total=Number(data.total),rows=data[Object.keys(source.fields)[0]];if(data.total==null||!Number.isSafeInteger(total)||total<0||rows.length!==Math.min(100,Math.max(0,total-page*100)))throw Error('پاسخ گزارش کامل نیست؛ دوباره تلاش کنید.');}
   hasMore=!!source.offset&&(page+1)*100<Number(data.total);page++;
   if(cursor){if(typeof cursor!=='string'||seen.has(cursor))throw Error('بارگذاری گزارش کامل نشد؛ دوباره تلاش کنید.');seen.add(cursor);}
  }while(cursor||hasMore);
 }));
 return result;
}

/** One bounded interactive page. Full filtered exports retain loadReportData's complete traversal. */
export async function loadAuditPage(fetcher,options={}){
 const {signal,params={}}=options;
 const query=new URLSearchParams({...params,report:'1',pageSize:'50'});
 const response=await fetcher('/api/audit-log?'+query,{cache:'no-store',signal});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'دریافت تاریخچه ممیزی انجام نشد.');
 if(!Array.isArray(data.events)||!(data.nextCursor===null||typeof data.nextCursor==='string'))throw Error('پاسخ گزارش کامل نیست؛ دوباره تلاش کنید.');
 return data;
}
