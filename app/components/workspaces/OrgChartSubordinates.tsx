type PositionId=number|string;
type ReportPosition={id:PositionId;parentId:PositionId;title:string;names:string[]};

export function OrgChartSubordinates({positions,selectedId}:{positions:ReportPosition[];selectedId:PositionId}){
 const selected=positions.find(position=>position.id===selectedId);
 if(!selected)return null;

 const byParent=new Map<PositionId,ReportPosition[]>();
 for(const position of positions){
   const children=byParent.get(position.parentId);
   if(children)children.push(position);
   else byParent.set(position.parentId,[position]);
 }
 const direct=byParent.get(selectedId)||[];
 const indirect:ReportPosition[]=[];
 const visited=new Set([selectedId,...direct.map(position=>position.id)]);
 const parentTitles=new Map<PositionId,string>();
 const queue=[...direct];
 for(let index=0;index<queue.length;index++){
   const supervisor=queue[index];
   for(const child of byParent.get(supervisor.id)||[]){
     if(visited.has(child.id))continue;
     visited.add(child.id);
     parentTitles.set(child.id,supervisor.title);
     indirect.push(child);
     queue.push(child);
   }
 }
 const list=(label:string,rows:ReportPosition[])=>rows.length>0&&<div>
   <h4>{label}</h4>
   <ul aria-label={label}>{rows.map(row=><li key={row.id}>
     <span className="subordinate-role">{row.title}{parentTitles.has(row.id)&&<small>زیر نظر {parentTitles.get(row.id)}</small>}</span>
     <span>{row.names.length?row.names.join('، '):'بدون متصدی'}</span>
   </li>)}</ul>
 </div>;
 return <section className="chart-subordinates" aria-label={'زیرمجموعهٔ '+selected.title}>
   {direct.length?<>
     {list('زیرمجموعهٔ مستقیم',direct)}
     {list('زیرمجموعهٔ غیرمستقیم',indirect)}
   </>:<p>این سمت زیرمجموعه‌ای ندارد.</p>}
 </section>;
}
