// Same explicit URL view/report fields as Home. No stored/default inference.
export function requestedWorkspaceCode(search){
 const query=new URLSearchParams(search),view=query.get('view');
 if(view==='performance')return ['performance'];
 if(view==='reports')return query.get('report')==='audit'?['reports','audit']:['reports'];
 return [];
}
