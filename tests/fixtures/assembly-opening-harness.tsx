import {createRoot} from 'react-dom/client';
import {AssemblyOpeningStock} from '../../app/components/AssemblyOpeningStock';
import '../../app/globals.css';
import '../../app/design-system.css';
const rows=[{item_key:'stapler:ربات سوزن',family:'stapler',name:'ربات سوزن',raw_quantity:-3,opening_quantity:0,current_quantity:0,version:0,cutoff:'1405/07/29',source_file:'منبع آزمایشی.xlsx',source_cell:'H2'},{item_key:'trocar:کانولا',family:'trocar',name:'کانولا',raw_quantity:22,opening_quantity:22,current_quantity:22,version:0,cutoff:'1405/07/29',source_file:'منبع آزمایشی.xlsx',source_cell:'I2'}];
window.fetch=async(_input,init)=>{
 if(init?.method==='POST'){const body=JSON.parse(String(init.body));const row=rows.find(r=>r.item_key===body.itemKey);if(!row||body.expectedVersion!==row.version)return Response.json({error:'نسخه تغییر کرده است'},{status:409});row.current_quantity=body.quantity;row.version++;return Response.json({replayed:false});}
 return Response.json({rows,history:[],canCount:true,operationallyLinked:false});
};
createRoot(document.getElementById('root')!).render(<main dir="rtl" className="content"><AssemblyOpeningStock/></main>);
