/** Choose a rendered target, opening a mobile program's details before focusing. */
export function findVisibleWorkbenchTarget(container,id){
 const matches=container?.querySelectorAll(`[data-workbench-record="${CSS.escape(id)}"]`)||[];
 for(const row of matches){const card=row.closest('.injection-plan-cards');if(card?.getClientRects().length){const details=row.closest('details');if(details)details.open=true;}if(row.getClientRects().length)return row;}
 return null;
}
