import test from 'node:test';import assert from 'node:assert/strict';import X from 'xlsx-js-style';import * as exports from '../app/lib/erp-workbook.mjs';
const xml=(b,path)=>new TextDecoder().decode(X.CFB.find(X.CFB.read(new Uint8Array(b),{type:'array'}),path).content);
test('all ERP exports preserve identifiers/formulas and provide numeric formatting, Jalali dates, RTL, real header filter and freeze',()=>{
 assert.equal(typeof exports.erpWorkbookBytes,'function');
 const book=X.utils.book_new(),sheet=X.utils.aoa_to_sheet([['گزارش','ریال'],['مانده',2000],['کد کالا','مبلغ (ریال)','تعداد','تاریخ','شرح','محاسبه'],['00123','۱٬۲۳۴٬۵۶۷','2.5','2026-10-02','=بدنه متن',null]]);sheet.F4={t:'n',f:'C4*2',v:5};sheet['!bpaHeaderRow']=2;X.utils.book_append_sheet(book,sheet,'مالی');
 const bytes=exports.erpWorkbookBytes(X,book),read=X.read(bytes,{type:'array',cellStyles:true}),s=read.Sheets['مالی'];
 assert.equal(s.A4.v,'00123');assert.equal(s.A4.t,'s');assert.equal(s.B4.v,1234567);assert.equal(s.B4.t,'n');assert.equal(s.C4.v,2.5);assert.equal(s.D4.v,'1405/07/10');assert.equal(s.E4.t,'s');assert.equal(s.E4.f,undefined);assert.equal(s.F4.f,'C4*2');assert.equal(s['!autofilter'].ref,'A3:F4');
 assert.match(xml(bytes,'/xl/worksheets/sheet1.xml'),/ySplit="3"[^>]*topLeftCell="A4"/);assert.match(xml(bytes,'/xl/worksheets/sheet1.xml'),/rightToLeft="1"/);assert.match(xml(bytes,'/xl/styles.xml'),/name val="Vazir"/);assert.match(xml(bytes,'/xl/styles.xml'),/#,##0/);
});
test('default header covers every row beyond table pagination, codes stay text, zero and negative numbers survive',()=>{
 assert.equal(typeof exports.erpWorkbookBytes,'function');const book=X.utils.book_new();X.utils.book_append_sheet(book,X.utils.aoa_to_sheet([['شناسه','مانده'],...Array.from({length:130},(_,i)=>['000'+i,i===0?0:-i])]),'موجودی');const data=X.read(exports.erpWorkbookBytes(X,book),{type:'array'}).Sheets['موجودی'];assert.equal(data['!ref'],'A1:B131');assert.equal(data['!autofilter'].ref,'A1:B131');assert.equal(data.B2.v,0);assert.equal(data.B131.v,-129);assert.equal(data.A2.v,'0000');
});
test('date-time columns retain Tehran time rather than silently dropping it',()=>{const b=X.utils.book_new();X.utils.book_append_sheet(b,X.utils.aoa_to_sheet([['تاریخ ثبت'],['2026-10-02 09:00:00']]),'زمان');const r=X.read(exports.erpWorkbookBytes(X,b),{type:'array'});assert.equal(r.Sheets['زمان'].A2.v,'1405/07/10 12:30:00');});
