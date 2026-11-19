import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import ts from 'typescript';
import * as React from 'react';
import {canReadScopedKpis} from '../app/lib/report-plan-scope-client.mjs';

// This executes the actual component's render expression with retained hook
// state before any effect runs. It is not a DOM or browser acceptance check.
const root=process.cwd(),sourcePath=path.join(root,'app/sections/ManagerOverview.tsx');
const localRequire=createRequire(sourcePath),Drawer=()=>null;
const location={mode:'production',period:'1405/08',productId:'',filter:'all',query:''};
const actor={id:'usr-milad-zamani',displayName:'نام نمونه آزمون',roleTitle:'ممیز جامع سامانه',permissions:[{viewId:'reports',canView:1},{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}]};
const allowed=new Set(['reports','material-needs','plan']);
const ownerFor=(user,views)=>JSON.stringify([user,[...views].sort(),{production:views.has('reports')&&canReadScopedKpis(user),materials:views.has('material-needs'),tasks:true}]);
const dataKey=JSON.stringify([ownerFor(actor,allowed),location.period,'']);
const row={id:'SAMPLE-PLAN',code:'SAMPLE',productName:'محصول نمونه آزمون',productId:'SAMPLE-PRODUCT',period:location.period,target:10,produced:4,producedInPeriod:4,remaining:6,achievement:40,declarationIds:[],issues:[]};
const data={generatedAt:'2026-11-19T07:00:00Z',production:{status:'ready',message:'',products:[],rows:[],stats:{planCount:1,target:10,produced:4},issues:[]},materials:{status:'ready',message:'',rows:[],stats:{shortageRows:0,unknownRows:0}},tasks:{status:'ready',message:'',rows:[],stats:{open:0,overdue:0,noDeadline:0}}};
function render(user=actor,views=allowed,{reportData=data,viewLocation=location,detail={kind:'production',row}}={}){
 let nextState=0;
 const state=[viewLocation,reportData,dataKey,false,'',0,detail,null,false,'',0];
 const react={...React,useState:initial=>[nextState<state.length?state[nextState++]:typeof initial==='function'?initial():initial,()=>{}],useEffect:()=>{},useRef:value=>({current:value})};
 const mod={exports:{}};
 const js=ts.transpileModule(fs.readFileSync(sourcePath,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 new Function('require','module','exports',js)(name=>name==='react'?react:name==='../components/DetailDrawer'?{DetailDrawer:Drawer}:name==='../components/ReportSourceLink'?{ReportSourceLink:()=>null}:name==='../components/SortableTable'?{SortableTable:()=>null}:name.endsWith('.css')?{}:localRequire(name),mod,mod.exports);
 return mod.exports.ManagerOverview({user,allowedViews:views});
}
function hasDrawer(node){
 if(Array.isArray(node))return node.some(hasDrawer);
 return Boolean(node&&typeof node==='object'&&(node.type===Drawer||hasDrawer(node.props?.children)));
}
function text(node){
 if(node==null||typeof node==='boolean')return '';
 if(typeof node==='string'||typeof node==='number')return String(node);
 if(Array.isArray(node))return node.map(text).join(' ');
 return text(node.props?.children);
}
function find(node,predicate){
 if(Array.isArray(node)){for(const child of node){const match=find(child,predicate);if(match)return match;}return null;}
 if(!node||typeof node!=='object')return null;
 return predicate(node)?node:find(node.props?.children,predicate);
}
function listHeader(tree,title){
 const panel=find(tree,node=>node.type==='article'&&node.props.className==='manager-panel'&&Boolean(find(node,child=>child.type==='h2'&&text(child)===title)));
 assert.ok(panel,'expected panel '+title);
 const heading=find(panel,node=>node.props?.className==='manager-panel-heading');
 return text(find(heading,node=>node.type==='p'));
}
test('retained detail is rendered for its owner and disappears immediately on same-user permission or allowed-view change before effects',()=>{
 assert.equal(hasDrawer(render()),true);
 assert.equal(hasDrawer(render({...actor,permissions:[{viewId:'reports',canView:0}]})),false);
 assert.equal(hasDrawer(render(actor,new Set(['plan']))),false);
});
test('real component table headers keep error/denied counts unknown, ready empty zero and partial rows explicitly partial',()=>{
 const sections=[['production','production','برنامه‌های تولید'],['materials','obstacles','کسری مواد و مبنای نامشخص'],['tasks','obstacles','کارهای باز در محدودهٔ مسئولیت من']];
 for(const [section,mode,title] of sections){
  for(const status of ['error','denied','ready','partial']){
   const model=structuredClone(data);model[section].status=status;model[section].rows=[];
   if(section==='production')model.production.stats.planCount=status==='ready'?0:null;
   const tree=render(actor,allowed,{reportData:model,viewLocation:{...location,mode},detail:null}),label=listHeader(tree,title);
   if(status==='error'||status==='denied'){assert.match(label,/نامشخص/);assert.doesNotMatch(label,/[۰0]/,section+':'+status);}
   if(status==='ready')assert.match(label,/۰/,section);
   if(status==='partial'){assert.match(label,/دریافت‌شده/);assert.match(label,/جزئی/);}
  }
 }
});
test('unknown material identity never presents a private internal React row key as a real item identifier',()=>{
 const material={id:'["unresolved","SAMPLE-ORDER",0]',catalogItemId:'',code:'',name:'قلم نمونه با هویت نامشخص',unit:'عدد',required:null,allocated:null,shortage:null,unknown:true,orderIds:[],orderCodes:[],products:[],reason:null,responsible:null,dueDate:null};
 const model=structuredClone(data);model.materials={status:'partial',message:'نمونه آزمون',rows:[material],stats:{shortageRows:null,unknownRows:1}};
 const tree=render(actor,allowed,{reportData:model,viewLocation:{...location,mode:'obstacles'},detail:{kind:'material',row:material}});
 assert.doesNotMatch(text(tree),/unresolved/);
 assert.match(text(tree),/شناسه نامشخص/);
});
