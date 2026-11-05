import React,{useState} from 'react';import{createRoot}from'react-dom/client';
import{FormDraftProvider,DraftForm,useDraftState}from'../../app/components/FormDraft';
import {IntegerInput,JalaliDatePicker} from '../../app/components/workspaces/WorkspaceShared';
import {Time24Picker} from '../../app/components/Time24Picker';
import{markFormCommitted}from'../../app/lib/form-draft-events.mjs';
function Fields(){const[notes,setNotes]=useDraftState('one','notes',''),[rows,setRows]=useDraftState('one','rows',[{id:1,quantity:''}]),[error,setError]=useState(''),[late,setLate]=useState(false);return <>
 <DraftForm draftId="one" aria-label="فرم اول" onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;const r=await fetch('/__draft/save',{method:'POST',body:new FormData(form)});if(r.ok){markFormCommitted(form);form.reset();}else setError('خطای سرور؛ اطلاعات محفوظ است');}}>
 <input aria-label="یادداشت" name="notes" value={notes} onChange={e=>setNotes(e.target.value)}/><input aria-label="عنوان" name="title" required/><input aria-label="پیوست" name="attachment" type="file" onChange={()=>{document.body.dataset.fileChanges=String(Number(document.body.dataset.fileChanges||0)+1);}}/>
 <input aria-label="رمز" name="password" type="password"/><input aria-label="OTP" name="otp" autoComplete="one-time-code"/>
 {rows.map((row,index)=><input key={row.id} aria-label={`مقدار ${index+1}`} name={`row-${row.id}`} value={row.quantity} onChange={e=>{const quantity=e.target.value;setRows(old=>old.map(r=>r.id===row.id?{...r,quantity}:r));}}/>)}
 <button type="button" onClick={()=>setRows(old=>[...old,{id:old.length+1,quantity:''}])}>قلم جدید</button><IntegerInput name="integerCount" aria-label="شمارش"/><Time24Picker name="startAt" label="شروع"/><JalaliDatePicker name="workDay" label="تاریخ آزمون" defaultValue="1405/08/14" required allowTextInput/><select name="late" aria-label="گزینه دیررس" defaultValue=""><option value="">انتخاب</option>{late&&<option value="x">گزینه</option>}</select><button type="button" onClick={()=>setLate(true)}>دریافت گزینه</button><button type="submit">ثبت اول</button>{error&&<p role="alert">{error}</p>}
 </DraftForm><DraftForm draftId="two" aria-label="فرم دوم"><input name="description" aria-label="شرح دوم"/></DraftForm>
 </>;}
createRoot(document.getElementById('root')!).render(<FormDraftProvider userId={new URLSearchParams(location.search).get('user')||'a'}><Fields/></FormDraftProvider>);
