/** Correlates whole-payroll snapshots; person/period filters remain local. */
export function createPayrollResponseGate(){
 let revision=0;
 return {begin(){return ++revision;},isCurrent(ticket){return ticket===revision;},invalidate(){revision++;}};
}
/** Ephemeral form comparison only: never persisted, logged, or used as a business revision. */
export function payrollFormSnapshot(values){
 return JSON.stringify([...values].map(([key,value])=>[key,typeof value==='string'?value:{name:value.name,size:value.size,type:value.type,lastModified:value.lastModified}]));
}
