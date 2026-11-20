// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic localhost data, no business writes.
import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {PhysicalPackagingPanel} from '../../app/components/PhysicalPackagingPanel';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const DatePicker=({name,label})=><label>{label}<input name={name} defaultValue="1405/08/01"/></label>;
function App(){
 const [refreshSignal,setRefreshSignal]=useState([]);
 return <main className="content" style={{padding:16}}>
  {location.search.includes('refresh')&&<button onClick={()=>setRefreshSignal([])}>تازه‌سازی عادی صفحه</button>}
  <PhysicalPackagingPanel currentUser={{id:'usr-ghavamzadeh'}} refreshSignal={refreshSignal} DatePicker={DatePicker} onChanged={async()=>{}}/>
 </main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
