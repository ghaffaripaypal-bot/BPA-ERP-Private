import {readAppPageSource} from './helpers/app-page-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

test('root forms source focus reaches real authorized API beyond 300 orders and renders exact historical UI',async()=>{
 const db=new DatabaseSync(':memory:');
 for(const file of fs.readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort())db.exec(fs.readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 // These existing runtime columns are installed by the application's schema adapter.
 for(const name of ['completed_date','completed_by_name','closed_at'])db.exec('ALTER TABLE production_orders ADD COLUMN '+name+" TEXT NOT NULL DEFAULT ''");
 const columns=db.prepare('PRAGMA table_info(production_orders)').all();
 const insert=(id,date,status)=>{const row={id,order_code:'CODE-'+id,plan_id:'P',plan_code:'PLAN',product_name:'synthetic',work_date:date,status,target_count:10};for(const c of columns)if(c.notnull&&c.dflt_value===null&&!(c.name in row))row[c.name]=/INT|REAL/.test(c.type)?0:'';const keys=Object.keys(row);db.prepare('INSERT INTO production_orders('+keys.join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').run(...Object.values(row));};
 insert('HISTORICAL','1400/01/01','closed');for(let i=0;i<301;i++)insert('NEW-'+i,'1405/08/01','released');
 const adapter={prepare(sql){const bound=args=>({all:async()=>({results:db.prepare(sql).all(...args)})});return{...bound([]),bind:(...args)=>bound(args)}}};
 let planner=true;const routeRequire=createRequire(new URL('../app/api/production-orders/route.ts',import.meta.url));
 const compile=(source,req,values={})=>{const mod={exports:{}};new Function('require','module','exports',...Object.keys(values),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(req,mod,mod.exports,...Object.values(values));return mod.exports;};
 const api=compile(fs.readFileSync(new URL('../app/api/production-orders/route.ts',import.meta.url),'utf8'),name=>name==='../../../db/runtime-schema'||name==='../../../db'?{getRuntimeD1:()=>adapter,getD1:()=>adapter}:name==='../../../db/auth'?{requireSessionUser:async()=>({id:'synthetic-user',roleTitle:planner?'مدیر':'فاقد مجوز'}),isProductionPlanner:()=>planner,hasRolePermission:async()=>false}:routeRequire(name));
 const page=readAppPageSource();
 const start=page.indexOf('  const refreshProductionOrders = useCallback('),end=page.indexOf('  const refreshCleanroomRequests =',start);
 const rootSource=page.slice(start,end)+'\nexports.refresh=refreshProductionOrders;';
 const location={search:'?view=forms&form=production&order=HISTORICAL'};
 let rows=[],requested='';const root=compile(rootSource,routeRequire,{useCallback:fn=>fn,setOrdersLoading:()=>{},setOrdersLoadError:()=>{},setProductionExecutors:()=>{},setProductionOrders:value=>{rows=value;},readableError:e=>{throw e;},window:{location},fetch:async url=>{requested=url;return api.GET(new Request('http://localhost'+url));},deadlineFetch:fetch=>fetch});
 const ordinary=await api.GET(new Request('http://localhost/api/production-orders'));assert.equal((await ordinary.json()).orders.some(o=>o.id==='HISTORICAL'),false,'fixture must exceed existing cap');
 await root.refresh();assert.equal(new URL('http://localhost'+requested).searchParams.get('focus'),'HISTORICAL','root omitted exact source focus');assert.equal(rows.length,300);assert.equal(rows[0].id,'HISTORICAL');
 const wrapper=page.slice(page.indexOf('export function FormsView('),page.indexOf('function FormsViewContent('));
 const ui=compile(wrapper,routeRequire,{allowedWorkflowTypes:()=>['production'],roleAllowsView:()=>true,displayDigits:v=>v,formatNumber:v=>String(v),FormsViewContent:()=>React.createElement('form',{'data-normal-form':'released'})});
 const props={initialOrderId:'HISTORICAL',productionOrders:rows,currentUser:{roleTitle:'مدیر',permissions:[{viewId:'forms',canView:1}]}};
 const render=props=>renderToStaticMarkup(React.createElement(ui.FormsView,props));
 assert.match(render(props),/CODE-HISTORICAL/);assert.doesNotMatch(render(props),/data-normal-form/);
 assert.doesNotMatch(render({...props,currentUser:{roleTitle:'مدیر',permissions:[{viewId:'forms',canView:0}]}}),/CODE-HISTORICAL|data-normal-form/);
 assert.doesNotMatch(render({...props,initialOrderId:'MISSING'}),/CODE-HISTORICAL|data-normal-form/);
 for(const [search,expected] of [['?view=work-orders&task=HISTORICAL','HISTORICAL'],['?view=forms&order=HISTORICAL','HISTORICAL'],['?view=forms&form=injection&order=HISTORICAL',null],['?view=forms',null],['?view=reports&order=HISTORICAL',null]]){location.search=search;await root.refresh();assert.equal(new URL('http://localhost'+requested).searchParams.get('focus'),expected,search);}
 planner=false;assert.equal((await api.GET(new Request('http://localhost/api/production-orders?focus=HISTORICAL'))).status,403);
 db.close();
});
