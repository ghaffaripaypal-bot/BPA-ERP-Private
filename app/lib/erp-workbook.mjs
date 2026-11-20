import {authorizeOutput} from './access-output-client.mjs';
import {tableDateKey} from './ui-feedback.mjs';
import {reportDate} from './management-report-filters.mjs';
const latin=value=>String(value??'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const identifier=/کد|شناسه|شبا|حساب|کارت|موبایل|تلفن|شماره|لات|بارکد|Lot/i;
const numeric=/مبلغ|هزینه|قیمت|حقوق|دریافت|پرداخت|تعداد|هدف|تجمعی|مانده|سالم|مردود|مقدار|کسری|موجودی|ردیف|ضایعات|درصد|وزن|ساعت|حداقل|حداکثر|خروجی|تولید|تعمیری|مرجوعی/;
/** Snapshot exports: formatting never creates accounting formulas or guesses units. */
export function erpWorkbookBytes(XLSX,book){
 book.Workbook=book.Workbook||{};book.Workbook.Views=[{...(book.Workbook.Views?.[0]||{}),RTL:true}];
 const headers=[];
 for(const name of book.SheetNames){
  const sheet=book.Sheets[name];if(!sheet?.['!ref']){headers.push(null);continue;}
  const range=XLSX.utils.decode_range(sheet['!ref']);
  const header=Number.isInteger(sheet['!bpaHeaderRow'])?Math.max(range.s.r,Math.min(range.e.r,sheet['!bpaHeaderRow'])):range.s.r;headers.push(header);
  const widths=[];
  for(let r=range.s.r;r<=range.e.r;r++)for(let c=range.s.c;c<=range.e.c;c++){
   const cell=sheet[XLSX.utils.encode_cell({r,c})];if(!cell)continue;
   const label=String(sheet[XLSX.utils.encode_cell({r:header,c})]?.v||'');
   if(r>header&&!cell.f){
    if(identifier.test(label)){cell.v=String(cell.v??'');cell.t='s';cell.z='@';}
    else if(/تاریخ/.test(label)&&typeof cell.v==='string'){const raw=latin(cell.v);if(/^\d{4}[/-]\d{2}[/-]\d{2}(?:[T ]|$)/.test(raw)){const date=/[T ]\d{2}:\d{2}/.test(raw)?tableDateKey(raw):reportDate(raw);if(date){cell.v=date;cell.t='s';cell.z='@';}}}
    else if(numeric.test(label)&&typeof cell.v==='string'){const value=latin(cell.v).replace(/[٬,]/g,'').replace(/٫/g,'.').replace(/−/g,'-').trim();if(/^-?\d+(?:\.\d+)?$/.test(value)&&value.replace(/[-.]/g,'').length<=15&&Number.isFinite(Number(value))){cell.v=Number(value);cell.t='n';}}
   }
   if(cell.t==='n'){cell.z=cell.z&&cell.z!=='General'?cell.z:'#,##0.########';}
   cell.s={...(cell.s||{}),font:{...(cell.s?.font||{}),name:'Vazir',sz:r===header?11:10,bold:r===header},alignment:{...(cell.s?.alignment||{}),horizontal:'right',vertical:'center',readingOrder:2,wrapText:true},...(r===header?{fill:{patternType:'solid',fgColor:{rgb:'DCEAF5'}}}:{}),...(cell.z?{numFmt:cell.z}:{})};
   widths[c]=Math.max(widths[c]||0,String(cell.v??'').length);
  }
  sheet['!cols']=widths.map(w=>({wch:Math.min(38,Math.max(12,(w||0)+3))}));
  sheet['!rows']=sheet['!rows']||[];sheet['!rows'][header]={...(sheet['!rows'][header]||{}),hpt:28};
  sheet['!autofilter']={ref:XLSX.utils.encode_range({s:{r:header,c:range.s.c},e:range.e})};
 }
 const archive=XLSX.CFB.read(new Uint8Array(XLSX.write(book,{bookType:'xlsx',type:'array',compression:true})),{type:'array'});
 headers.forEach((header,i)=>{if(header===null)return;const path=`/xl/worksheets/sheet${i+1}.xml`,entry=XLSX.CFB.find(archive,path);if(!entry)throw Error('ساخت نمای اکسل انجام نشد.');
  const xml=new TextDecoder().decode(entry.content),row=header+2;
  const views=`<sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="${header+1}" topLeftCell="A${row}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${row}" sqref="A${row}"/></sheetView></sheetViews>`;
  const patched=/<sheetViews[ >]/.test(xml)?xml.replace(/<sheetViews\b[^>]*>[\s\S]*?<\/sheetViews>/,views):xml.replace(/(<dimension\b[^>]*\/>)/,'$1'+views);
  XLSX.CFB.utils.cfb_add(archive,path,new TextEncoder().encode(patched));
 });
 return new Uint8Array(XLSX.CFB.write(archive,{type:'array',fileType:'zip',compression:true}));
}
/** @param {any} XLSX @param {any} book @param {string} name @param {string} [scope] @param {string} [accountId] */
export async function downloadErpWorkbook(XLSX,book,name,scope=undefined,accountId=undefined){
 await authorizeOutput('export',scope,undefined,accountId);
 const bytes=erpWorkbookBytes(XLSX,book),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const anchor=document.createElement('a');anchor.href=url;anchor.download=name;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
