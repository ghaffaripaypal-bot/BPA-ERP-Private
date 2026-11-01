import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {JalaliDatePicker} from '../../app/page';
import {ProductionRecordEditor} from '../../app/sections/ProductionEdits';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(location.hostname!=='127.0.0.1')throw Error('Local fixture only');
function CalendarFixture(){
 const [date,setDate]=useState('1405/07/25'),[clicks,setClicks]=useState(0);
 return <main style={{maxWidth:700,margin:'auto',padding:20}}><h1>آزمون تقویم مشترک</h1><form onSubmit={e=>e.preventDefault()}>
  <button type="button" onClick={()=>setClicks(n=>n+1)}>دکمه بیرون تقویم</button><output aria-label="تعداد کلیک">{clicks}</output>
  <label>یادداشت<input name="note" defaultValue="اطلاعات قبلی"/></label>
  <div style={{marginBottom:360}}><JalaliDatePicker label="از تاریخ" name="fromDate" value={date} onChange={setDate}/></div>
  <div style={{marginBottom:360}}><JalaliDatePicker label="تا تاریخ" name="toDate" defaultValue="1405/07/30" required/></div>
 </form><ProductionRecordEditor record={{id:'LOCAL-CALENDAR',workDate:'1405/07/25',productName:'محصول محلی',workOrderCode:'LOCAL',totalCount:10,operationDetails:'{}'}} type="workflow" userId="LOCAL" onSaved={async()=>{}} DatePicker={JalaliDatePicker}/></main>;
}
createRoot(document.getElementById('root')!).render(<CalendarFixture/>);
