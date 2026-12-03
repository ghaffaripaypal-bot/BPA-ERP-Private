export function compareTaskReportCreation(a,b){
  if(a.createdAt!==b.createdAt)return a.createdAt<b.createdAt?-1:1;
  return a.id<b.id?-1:a.id>b.id?1:0;
}

export function mergeTaskReportPages(current,older){
  const roots=new Map(current.map(row=>[row.id,row]));
  for(const row of older){
    const existing=roots.get(row.id);
    if(!existing){roots.set(row.id,row);continue;}
    const replies=new Map((existing.replies||[]).map(reply=>[reply.id,reply]));
    for(const reply of row.replies||[])replies.set(reply.id,reply);
    roots.set(row.id,{...row,replies:[...replies.values()].sort(compareTaskReportCreation)});
  }
  return [...roots.values()].sort((a,b)=>compareTaskReportCreation(b,a));
}
