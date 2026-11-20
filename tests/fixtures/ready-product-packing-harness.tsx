// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- isolated localhost fixture; copy-only API fulfilled by browser test.
import{createRoot}from'react-dom/client';import{ReadyProductPackaging}from'../../app/components/ReadyProductPackaging';import'../../app/globals.css';import'../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const DatePicker=({name,defaultValue,...props})=><input name={name} defaultValue={defaultValue} {...props}/>;
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><ReadyProductPackaging currentUser={{id:location.search.includes('reader')?'usr-milad-zamani':'usr-danesh'}} DatePicker={DatePicker} onChanged={async()=>{}}/></main>);
