import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {InventoryCountGroups} from '../../app/components/InventoryCountGroups';
const lines=Array.from({length:14},(_,n)=>({id:'LINE-'+n,countId:'COUNT',warehouseId:'ASSEMBLY',inventoryItemId:'RECEIPT-'+n,catalogItemId:n<13?'CAT-ES015':'CAT-ET001',catalogCode:n<13?'ES015':'ET001',catalogName:n<13?'Cتیغ استپلر':'تیغ تروکار',itemName:n<13?'Cتیغ استپلر':'تیغ تروکار',barcode:'',lotNumber:n<6?'LOT-A':'LOT-B',unit:'عدد',systemQty:10,actualQty:null,varianceQty:0,notes:'شرح '+n,countedByName:'',countedAt:''}));
function App(){const [draft,setDraft]=useState<Record<string,{actualQty:string;notes:string}>>({'LINE-0':{actualQty:'8',notes:'حفظ شود'},'LINE-13':{actualQty:'4',notes:'دیگر'}});return <main><InventoryCountGroups lines={lines} warehouseId="ASSEMBLY" draft={draft} editable showComparison saving={false} onDraftChange={setDraft} formatNumber={String}/><pre data-testid="draft">{JSON.stringify(draft)}</pre></main>;}
createRoot(document.getElementById('root')!).render(<App/>);
