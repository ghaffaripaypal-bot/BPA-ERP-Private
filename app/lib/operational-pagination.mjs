export function operationalPage(params){
 if(!params.has('pageSize'))return null;
 const rawSize=params.get('pageSize'),rawPage=params.get('page')||'1';
 if(!/^[1-9]\d*$/.test(rawSize)||!/^[1-9]\d*$/.test(rawPage))throw Error('صفحه و اندازهٔ صفحه معتبر نیست.');
 const size=Number(rawSize),page=Number(rawPage);
 if(size>200||!Number.isSafeInteger(page)||page>1000000)throw Error('صفحه و اندازهٔ صفحه معتبر نیست.');
 return {page,pageSize:size,offset:(page-1)*size};
}
export function pageRows(rows,page){return page?{rows:rows.slice(0,page.pageSize),hasMore:rows.length>page.pageSize}:{rows,hasMore:false};}
// SQL fragments are supplied only by route code; request values are validated integers.
export function operationalLimit(page){return page?` LIMIT ${page.pageSize+1} OFFSET ${page.offset}`:'';}
export function mergeOperationalRows(previous,rows){return [...new Map([...previous,...rows].map(row=>[row.id,row])).values()];}
// Invoked only by an explicit calculation/export preparation action.
export async function fetchCompleteOperationalSnapshot(fetcher,path,keys){
 const url=new URL(path,'http://local.invalid');url.searchParams.set('pageSize','100');
 let result;
 for(let page=1;;page++){
  url.searchParams.set('page',String(page));
  const response=await fetcher(url.pathname+url.search,{cache:'no-store'}),data=await response.json();
  if(!response.ok)throw Error(data.error||'دریافت کامل اطلاعات انجام نشد.');
  if(!result)result=data;
  else for(const key of keys)result[key]=mergeOperationalRows(result[key]||[],data[key]||[]);
  if(!data.pagination?.hasMore){result.pagination={...data.pagination,hasMore:false};return Response.json(result);}
 }
}
