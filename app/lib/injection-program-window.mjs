// A program is one atomic set of parts. Never cut its rows at a page boundary.
export function injectionProgramWindow(rows,limit=20,focusId='',compare){
 const groups=new Map();for(const row of rows){const key=row.batchId?`batch:${row.batchId}`:`single:${row.id}`;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
 const ordered=[...groups.values()].map(group=>[...group].sort((a,b)=>(a.batchRowNo||0)-(b.batchRowNo||0))).sort((a,b)=>Number(b.some(x=>x.id===focusId))-Number(a.some(x=>x.id===focusId))||(compare?.(a,b)||0));
 return {groups:ordered.slice(0,Number.isFinite(limit)?Math.max(0,Math.floor(limit)):0),total:ordered.length};
}
