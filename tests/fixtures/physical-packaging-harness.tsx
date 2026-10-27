// @ts-nocheck -- synthetic localhost data, no business writes.
import {createRoot} from 'react-dom/client';
import {PhysicalPackagingPanel} from '../../app/components/PhysicalPackagingPanel';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const DatePicker=({name,label})=><label>{label}<input name={name} defaultValue="1405/08/01"/></label>;
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><PhysicalPackagingPanel currentUser={{id:'usr-ghavamzadeh'}} DatePicker={DatePicker} onChanged={async()=>{}}/></main>);
