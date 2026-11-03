// @ts-nocheck -- local synthetic display fixtures only.
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {ProductionOrdersView} from '../../app/components/workspaces/ProductionOrdersView';
import '../../app/globals.css';import '../../app/release-theme.css';
if(location.hostname!=='127.0.0.1')throw Error('Local fixture only');
const planner={id:'usr-abdoli',displayName:'برنامه‌ریز آزمایشی',roleTitle:'مسئول برنامه‌ریزی',accessResolved:true,permissions:[{viewId:'work-orders',canView:1,canRecord:1}]};
const executor={id:'SYN-executor',displayName:'مجری آزمایشی',roleTitle:'سرپرست تولید',isActive:1};
const products=[{id:'SYN-P',name:'محصول آزمایشی',code:'SYN-P',isActive:1},{id:'SYN-Q',name:'محصول دوم آزمایشی',code:'SYN-Q',isActive:1}];
const revisions=[{id:'SYN-R1',productId:'SYN-P',revisionNo:1,status:'active',bomName:'مصرف کارتن کوچک آزمایشی',sourceName:'مرجع تأییدشده آزمایشی'},{id:'SYN-R2',productId:'SYN-P',revisionNo:2,status:'available',bomName:'مصرف جایگزین آزمایشی',sourceName:'مرجع دوم آزمایشی'},{id:'SYN-DRAFT',productId:'SYN-P',revisionNo:3,status:'draft',bomName:'پیش‌نویس آزمایشی'},{id:'SYN-OLD',productId:'SYN-P',revisionNo:4,status:'archived',bomName:'نسخه تاریخی آزمایشی'}];
const lines=revisions.map((r,i)=>({id:'SYN-L'+i,bomRevisionId:r.id,section:'بسته‌بندی',itemName:'جزء اختصاصی '+r.id,itemCode:'SYN-C'+i,quantity:String(i+1),unit:'عدد'}));
const plans=products.map((p,i)=>({id:'SYN-PLAN'+i,planCode:'SYN-AP'+i,planMonth:'آبان 1405',productName:p.name,targetCount:10,status:'active'}));
const orders=[{id:'SYN-O',orderCode:'SYN-DT',planId:'SYN-PLAN0',planCode:'SYN-AP0',productName:products[0].name,bomRevisionId:'SYN-OLD',bomRevisionNo:4,targetCount:1,status:'released',workDate:'1405/08/01',responsibleName:executor.displayName}];
function Harness(){const [current,setCurrent]=useState(revisions);return <main className="content"><button onClick={()=>setCurrent(revisions.filter(r=>r.id!=='SYN-R1'))}>حذف انتخاب از snapshot آزمایشی</button><ProductionOrdersView currentUser={location.search.includes('executor')?executor:planner} users={[executor]} plans={plans} products={products} revisions={current} lines={lines} orders={orders} loading={false} loadError="" onChanged={async()=>{}}/></main>;}
createRoot(document.getElementById('root')).render(<Harness/>);
