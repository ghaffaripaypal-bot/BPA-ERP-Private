// The exact codes in the workbook delivered to the owner. This list is only a
// file-integrity check; catalog, mold and material identities are verified again
// by the owner-only preview against the live master data before any write.
export const weightWorkbookParts=Object.freeze([
 ['ES010','کارتریج استپلر 60P','SM01'],['ES013','اسلایدر استپلر 60P','SM02'],['ES016','محافظ شفت کوچک','SM05'],['ES017','محافظ شفت بزرگ','SM06'],
 ['ET008','محافظ تیغ سایز 5','TM08'],['ET009','محافظ تیغ سایز 10','TM08'],['ET013','اچ سایز 5-10-12','TM03'],['ET014','آپرکپ سایز 5','TM01'],
 ['ET017','U سایز 10-12','TM02'],['ET021','کلید قرمز سایز 5-10-12','TM04'],['ET025','کانولا سایز 12','TM17'],['ET029','درب کانولا سایز 10-12','TM13'],
 ['ET035','سیلیکون ناخنی سایز 10-12','TM11'],['ET042','التراسونیک پایین سایز 10','TM12'],['ET043','التراسونیک بالا سایز 10','TM09'],
 ['ET044','التراسونیک پایین سایز 12','TM12'],['ET050','آپرکپ سایز 10','TM01'],
].map(row=>Object.freeze(row)));
export const weightWorkbookPartCodes=Object.freeze(weightWorkbookParts.map(row=>row[0]));
const fail=()=>{throw Error('INJECTION_WEIGHT_WORKBOOK_INVALID');};
const headers=['کد قطعه','نام قطعه','کد قالب','وزن یک قطعه (گرم)','نام و گرید ماده اصلی','توضیحات (اختیاری)'];
const latin=value=>String(value).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replaceAll('٫','.');
const cell=(sheet,address)=>{const c=sheet[address];if(c?.f)fail();return c?.v;};
export function weightManifestFromWorkbook(workbook,metadata){
 const name='تکمیل وزن قطعات',sheet=workbook?.Sheets?.[name];if(!sheet||!Array.isArray(workbook.SheetNames)||!workbook.SheetNames.includes(name))fail();
 if(headers.some((header,i)=>cell(sheet,String.fromCharCode(65+i)+'6')!==header))fail();
 for(const [address,value] of Object.entries(sheet)){
  const match=/^[A-F](\d+)$/.exec(address);
  if(match&&Number(match[1])>23&&(value?.f||value?.v!=null&&String(value.v).trim()))fail();
 }
 const seen=new Set(),rows=[];
 for(let row=7;row<=23;row++){
  const partCode=String(cell(sheet,'A'+row)||'').trim().toUpperCase(),partName=String(cell(sheet,'B'+row)||'').trim(),moldCode=String(cell(sheet,'C'+row)||'').trim().toUpperCase();
  const raw=cell(sheet,'D'+row),materialName=String(cell(sheet,'E'+row)||'').trim(),text=raw==null?'':latin(raw).trim(),rawNote=cell(sheet,'F'+row);
  if(rawNote!=null&&typeof rawNote!=='string')fail();
  const note=String(rawNote||'').trim();if(note.length>500||/^[=+@-]/.test(note)||[...note].some(c=>c.charCodeAt(0)<32&&c!=='\n'))fail();
  const expected=weightWorkbookParts.find(part=>part[0]===partCode);
  if(!expected||seen.has(partCode)||partName!==expected[1]||moldCode!==expected[2]||!materialName||!/^\d+(?:\.\d+)?$/.test(text))fail();
  const gramsPerPiece=Number(text);if(!Number.isFinite(gramsPerPiece)||gramsPerPiece<=0||gramsPerPiece>1e6)fail();
  seen.add(partCode);rows.push({partCode,moldCode,materialName,gramsPerPiece,note,sourceSheet:name,sourceRow:row});
 }
 if(seen.size!==weightWorkbookPartCodes.length)fail();
 return {...metadata,action:'preview',rows};
}
