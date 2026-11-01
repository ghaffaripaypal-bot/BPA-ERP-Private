import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {normalizeSelectSearch} from '../app/lib/select-search.mjs';

// Usage: node scripts/audit-purchase-legacy.mjs <verified-copy.sqlite> <report.json>
// Opening is strictly read-only; proposals never become updates or imports.
const source=resolve(process.argv[2]),target=resolve(process.argv[3]);
if(source===target)throw Error('Output must differ from source');
const hash=()=>createHash('sha256').update(readFileSync(source)).digest('hex'),before=hash();
const db=new DatabaseSync(source,{readOnly:true});
try{
 const catalog=db.prepare('SELECT id,code,name,base_unit AS unit,is_active FROM inventory_catalog').all();
 const rows=db.prepare('SELECT id,request_no,status,items FROM purchase_requests ORDER BY created_at,id').all();
 let lines=0,malformed=0,requests=0;const samples=[];
 for(const row of rows){
  let items;try{items=JSON.parse(row.items);if(!Array.isArray(items))throw Error();}catch{malformed++;continue;}
  const old=items.map((item,index)=>({item,index})).filter(({item})=>item&&!String(item.catalogItemId||'').trim());
  if(old.length)requests++;lines+=old.length;
  for(const {item,index} of old){
   if(samples.length>=8)break;
   const candidates=catalog.filter(c=>c.is_active&&normalizeSelectSearch(c.name)===normalizeSelectSearch(item.itemName||'')&&c.unit===item.unit);
   samples.push({requestNo:row.request_no,status:row.status,line:index+1,itemName:item.itemName,unit:item.unit,quantity:item.quantity,
    proposedMatches:candidates.map(c=>({id:c.id,code:c.code,name:c.name,unit:c.unit})),proposal:candidates.length===1?'بازبینی انسانی تطبیق دقیق نام و واحد؛ اجرا نشده':candidates.length?'چند مرجع؛ نیازمند تصمیم مالک':'مرجع دقیق یافت نشد؛ بررسی مستر لازم است'});
  }
 }
 if(hash()!==before)throw Error('Source digest changed');
 const report={source,sourceSha256:before,readOnly:true,sourceUnchanged:true,asOf:'local verified archive; not current live state',totalRequests:rows.length,requestsWithUnlinkedText:requests,unlinkedTextLines:lines,malformedRequests:malformed,samples};
 writeFileSync(target,JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({requests:rows.length,requestsWithUnlinkedText:requests,unlinkedTextLines:lines,malformed,sourceUnchanged:true}));
}finally{db.close();}
