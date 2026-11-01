// Read-only extraction. Cached balances are the owner's provisional snapshot;
// recalculating historical production is deliberately NOT an inventory import.
const key=value=>String(value??'').trim().normalize('NFC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,' ');
export function extractAssemblySource(book,{family,fileName,sha256}){
 if(!['stapler','clips','trocar'].includes(family)||!fileName||!/^[a-f0-9]{64}$/.test(sha256))throw Error('SOURCE_IDENTITY_INVALID');
 const report=book.Sheets[family==='stapler'?'Report':'گزارش'];
 const bom=book.Sheets[family==='stapler'?'BOM':'مواداولیه'];
 if(!report||!bom)throw Error('SOURCE_SHEETS_MISSING');
 const column=family==='trocar'?'I':'H';
 if(key(report[column+'1']?.v)!=='موجودی خط')throw Error('SOURCE_BALANCE_HEADER_MISMATCH');
 const rowNumbers=sheet=>[...new Set(Object.keys(sheet).filter(a=>/^[A-Z]+\d+$/.test(a)).map(a=>Number(a.match(/\d+$/)[0])))].filter(r=>r>1).sort((a,b)=>a-b);
 const rows=[],seen=new Set();
 for(const row of rowNumbers(report)){
  const name=key(report['A'+row]?.v);if(!name)continue;
  const cell=report[column+row];
  if(!cell||typeof cell.v!=='number'||!Number.isFinite(cell.v))throw Error('BALANCE_UNKNOWN:'+column+row);
  const itemKey=family+':'+name;if(seen.has(itemKey))throw Error('SOURCE_DUPLICATE_IDENTITY:'+name);seen.add(itemKey);
  rows.push({itemKey,family,name,rawQuantity:cell.v,quantity:Math.max(0,cell.v),sourceFile:fileName,sourceSha256:sha256,sourceSheet:family==='stapler'?'Report':'گزارش',sourceCell:column+row,sourceFormula:cell.f||'',unit:'',unitStatus:'source-unspecified'});
 }
 const recipes=[];
 for(const row of rowNumbers(bom)){
  const parent=key(bom['A'+row]?.v),component=key(bom['B'+row]?.v),quantity=bom['C'+row]?.v;
  if(!parent&&!component&&quantity===undefined)continue;
  if(!parent||!component)continue; // Footer/comments are not formula rows.
  if(typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<0)throw Error('RECIPE_QUANTITY_INVALID:'+row);
  recipes.push({family,parent,component,quantity,sourceFile:fileName,sourceSha256:sha256,sourceSheet:family==='stapler'?'BOM':'مواداولیه',sourceRow:row});
 }
 if(!rows.length)throw Error('SOURCE_EMPTY');
 return {family,fileName,sha256,rows,recipes};
}
