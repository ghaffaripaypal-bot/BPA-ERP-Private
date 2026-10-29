import test from 'node:test';
import assert from 'node:assert/strict';
import {readableError,tableSearchText,tableWindow,traceText,installPersianValidation,spreadsheetCell} from '../app/lib/ui-feedback.mjs';

test('network and unreadable responses are actionable Persian messages, service errors stay intact',()=>{
  assert.match(readableError(new TypeError('Failed to fetch')),/ارتباط با سرور/);
  assert.match(readableError(new SyntaxError('Unexpected token in JSON')),/پاسخ سرور/);
  assert.equal(readableError('مجوز مشاهده ندارید.'),'مجوز مشاهده ندارید.');
  assert.equal(readableError('فایل JSON پشتیبان معتبر نیست.'),'فایل JSON پشتیبان معتبر نیست.');
});
test('collection search covers every row before paging with Persian letters, digits and multiple terms',()=>{
  const rows=Array.from({length:89},(_,i)=>({text:`قطعه ${i+1} كريمی 1,000`,cells:[String(i+1)]}));
  assert.equal(tableWindow(rows,'کریمی ۸۹',null,1).visible[0].cells[0],'89');
  assert.equal(tableWindow(rows,'نام不存在',null,1).matched.length,0);
  assert.equal(tableSearchText('فاطمه‌ رستمي ١٬٠٠٠'),'فاطمه رستمی 1000');
  assert.equal(tableWindow(rows,'1000',null,1).matched.length,89);
});
test('numeric sorting and shrinking pages preserve all matching rows without inventing records',()=>{
  const rows=['100','9','2'].map(text=>({text,cells:[text]}));
  assert.deepEqual(tableWindow(rows,'',{column:0,direction:1},1).visible.map(r=>r.text),['2','9','100']);
  const many=Array.from({length:83},(_,i)=>({text:String(i),cells:[String(i)]}));
  const page=tableWindow(many,'',null,4);
  assert.equal(page.visible.length,8);assert.equal(page.matched.length,83);
  assert.equal(tableWindow(many,'82',null,4).page,1);
  const decimals=['۱٫۲۰','۱٫۳','۰٫۹'].map(text=>({text,cells:[text]}));
  assert.deepEqual(tableWindow(decimals,'',{column:0,direction:1},1).visible.map(r=>r.text),['۰٫۹','۱٫۲۰','۱٫۳']);
});
test('trace labels translate explicit status fields without changing master codes or technical notes',()=>{
  assert.equal(traceText('وضعیت pending_qc · C60P-12'), 'وضعیت در انتظار کنترل کیفیت · C60P-12');
  assert.equal(traceText('تیغ · out'),'تیغ · خروج');
  assert.equal(traceText('PART-in-001 · pin in holder'),'PART-in-001 · pin in holder');
});
test('Persian native validation resets only its own messages, preserving specialist validation',()=>{
  const listeners=new Map();const root={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  const stop=installPersianValidation(root);let message='';const field={validity:{valueMissing:true,customError:false},setCustomValidity:v=>{message=v;}};
  listeners.get('invalid')({target:field});assert.equal(message,'این فیلد الزامی است.');
  listeners.get('input')({target:field});assert.equal(message,'');
  field.validity.customError=true;message='تعداد سالم باید از نمونه کمتر باشد.';
  listeners.get('invalid')({target:field});listeners.get('input')({target:field});assert.equal(message,'تعداد سالم باید از نمونه کمتر باشد.');
  stop();assert.equal(listeners.size,0);
});

test('Excel count columns are numeric while codes, dates and descriptive quantities retain their identity',()=>{
  assert.equal(spreadsheetCell('تعداد','۱٬۲۳۴'),1234);
  assert.equal(spreadsheetCell('مقدار','۰٫۲۵'),0.25);
  assert.equal(spreadsheetCell('کد کالا','00123'),'00123');
  assert.equal(spreadsheetCell('تاریخ','۱۴۰۵/۰۷/۲۱'),'۱۴۰۵/۰۷/۲۱');
  assert.equal(spreadsheetCell('مقدار','۳ عدد'),'۳ عدد');
});
