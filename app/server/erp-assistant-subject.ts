// Keep only lookup arguments, never prior answer text, snapshots or arbitrary
// questions. The persistence layer first reauthorizes the saved source.
const lookupKeys:Record<string,string[]>={
  monthly_production_shortages:['planCode','month'],
  injection_weekly_holds:['weekDate','month'],
  warehouse_stock_overview:['warehouseCode','itemCode'],
  finished_goods_stock_snapshot:['product','family'],
  my_open_tasks:[],open_purchase_requests:[],my_pending_purchase_approvals:[],
};
export type ReaderSubject={tool:string;args:Record<string,string>};
export type SubjectIndex=Map<string,ReaderSubject[]>;
export function readerSubject(tool:string,args:unknown):ReaderSubject|null {
  if(!Object.hasOwn(lookupKeys,tool)||!args||typeof args!=='object'||Array.isArray(args))return null;
  const fields:Record<string,string>={};
  for(const [key,value] of Object.entries(args)) {
    if(!lookupKeys[tool].includes(key)||typeof value!=='string'||value.trim()===''
      ||value.length>100||!/^[\p{L}\p{M}\p{N}\s_.\u200c/-]+$/u.test(value)||/[\r\n]/.test(value))return null;
    fields[key]=value.trim();
  }
  if(lookupKeys[tool].length&&!Object.keys(fields).length)return null;
  return {tool,args:fields};
}
export function rememberSubject(index:SubjectIndex|undefined,href:string,tool:string,args:unknown) {
  const subject=readerSubject(tool,args);
  if(!index||!subject)return;
  const row=index.get(href)||[];
  if(!row.some(item=>JSON.stringify(item)===JSON.stringify(subject)))row.push(subject);
  index.set(href,row);
}
