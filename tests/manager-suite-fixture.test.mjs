import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import ts from 'typescript';
import * as React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {canReadScopedKpis} from '../app/lib/report-plan-scope-client.mjs';
import {canReadMonthlyPlan} from '../app/lib/monthly-plan-policy.mjs';
import {roleAllowsView} from '../app/lib/role-policy.mjs';
import {tehranPaymentsExportScope} from '../app/lib/access-operations.mjs';
import {permissionAllows,resolveAccess,monthlyPlanScope} from '../app/lib/access-policy.mjs';
import {isProductionPlanner,isFactoryManager} from '../app/lib/system-access.mjs';
import {parsePlanScope} from '../app/lib/report-plan-scope.mjs';
import {loadManagerProductionDetails,matchesManagerProductionSnapshot} from '../app/lib/manager-overview-data.mjs';

const root=process.cwd();
function compile(file,source=fs.readFileSync(file,'utf8'),overrides={}){
 const localRequire=createRequire(file),mod={exports:{}};
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 new Function('require','module','exports',js)(name=>Object.hasOwn(overrides,name)?overrides[name]:name.endsWith('.css')?{}:localRequire(name),mod,mod.exports);
 return mod.exports;
}
function declaration(relative,name){
 const file=path.join(root,relative),source=fs.readFileSync(file,'utf8'),tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const node=tree.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name);
 assert.ok(node,relative+':'+name);
 return node.getText(tree).replace(/^export /,'');
}
function realFunction(relative,name,dependencies){
 const source=ts.transpileModule(declaration(relative,name),{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
 return new Function(...Object.keys(dependencies),source+'\nreturn '+name)(...Object.values(dependencies));
}
const {managerSuiteRoles,managerSuiteUser}=compile(path.join(root,'tests/fixtures/manager-suite-actors.ts'));
const userVisibleViews=realFunction('app/components/workspaces/WorkspaceShared.tsx','userVisibleViews',{roleAllowsView,canReadMonthlyPlan,permissionAllows,tehranPaymentsExportScope,roleVisibleViews:()=>new Set(['dashboard','profile'])});
const canViewProductionData=realFunction('db/auth.ts','canViewProductionData',{isProductionPlanner,isFactoryManager});
const Empty=()=>null;
const {ManagerOverview}=compile(path.join(root,'app/sections/ManagerOverview.tsx'),undefined,{
 '../components/DetailDrawer':{DetailDrawer:Empty},
 '../components/ReportSourceLink':{ReportSourceLink:Empty},
 '../components/SortableTable':{SortableTable:Empty},
});
const Dashboard=realFunction('app/page.tsx','Dashboard',{React,ManagerOverview,Suspense:React.Suspense,useState:React.useState,MiladDashboard:()=>React.createElement('main',{className:'milad-dashboard'}),MILAD_DASHBOARD_USER_ID:'usr-milad-zamani',canReadScopedKpis,DailyReportReminder:Empty,RoleWorkbench:Empty,AuditRouteDirectory:Empty,isQaOwner:()=>false});
function renderDashboard(user){return renderToStaticMarkup(React.createElement(Dashboard,{user,allowedViews:userVisibleViews(user),notices:[],onOpenManagerReports:()=>{}}));}

test('the actual Dashboard renders the new overview for the fixture manager with explicit monthly permission and production API eligibility',()=>{
 const user=managerSuiteUser(managerSuiteRoles.manager);
 assert.equal(canReadMonthlyPlan(user),true);
 assert.equal(canViewProductionData(user),true);
 assert.equal(canReadScopedKpis(user),true);
 assert.equal(userVisibleViews(user).has('reports'),true);
 assert.match(renderDashboard(user),/class="manager-overview is-home"/);
 assert.match(renderDashboard(user),/نبض کارخانه/);
 // Removing the protected scope reproduces the original missing-home failure.
 const denied={...user,permissions:user.permissions.filter(row=>row.viewId!==monthlyPlanScope)};
 assert.equal(canReadScopedKpis(denied),false);
 assert.doesNotMatch(renderDashboard(denied),/manager-overview/);
});
test('the personal dashboard is mounted only for the exact owner identity',()=>{
 const owner=managerSuiteUser(managerSuiteRoles.owner);
 assert.match(renderDashboard(owner),/class="milad-dashboard"/);
 assert.doesNotMatch(renderDashboard({...owner,id:'OTHER-MANAGER'}),/class="milad-dashboard"/);
});
test('both actual report modes render for the same permitted fixture account',()=>{
 const user=managerSuiteUser(managerSuiteRoles.manager);
 try{
  for(const [mode,title] of [['production','برنامه و عملکرد تولید'],['obstacles','موانع و پیگیری‌ها']]){
   globalThis.window={location:{search:'?view=reports&overview='+mode+'&overview_period=1405%2F07'}};
   const html=renderToStaticMarkup(React.createElement(ManagerOverview,{user,allowedViews:userVisibleViews(user)}));
   assert.match(html,/class="manager-overview is-report"/);
   assert.ok(html.includes(title));
   assert.match(html,/<option value="1405\/07" selected="">/);
   assert.ok(html.includes('در حال دریافت داده‌های مجاز'));
  }
 }finally{delete globalThis.window;}
});
test('every limited fixture role keeps monthly access and the managerial home closed, even with an injected planning grant for an execution role',()=>{
 for(const [key,actor] of Object.entries(managerSuiteRoles)){
  if(key==='manager'||key==='owner')continue;
  const user=managerSuiteUser(actor);
  assert.equal(canReadMonthlyPlan(user),false,key);
  assert.equal(canReadScopedKpis(user),false,key);
  assert.doesNotMatch(renderDashboard(user),/manager-overview/,key);
 }
 const production=managerSuiteUser(managerSuiteRoles.production);
 const elevated={...production,permissions:resolveAccess(production.roleTitle,[...production.permissions,{viewId:'plan',canView:1},{viewId:monthlyPlanScope,canView:1},{viewId:'reports',canView:1},{viewId:'material-needs',canView:1}])};
 assert.equal(canReadMonthlyPlan(elevated),false);
 assert.equal(userVisibleViews(elevated).has('plan'),false);
 assert.doesNotMatch(renderDashboard(elevated),/manager-overview/);
});

test('fixture declaration sources reconcile monthly and lifetime output after month or product filtering, including a year boundary',async()=>{
 let fixture;
 try{
  globalThis.window={location:{search:''}};
  fixture=compile(path.join(root,'tests/fixtures/manager-suite-data.ts'));
 }finally{delete globalThis.window;}
 const fetcher=async url=>fixture.managerSuiteResponse(new URL(url,'https://fixture.invalid'),'SAMPLE-MANAGER');
 for(const period of ['1405/08','1405/07','1405/01']){
  for(const productId of ['', 'SAMPLE-PRODUCT-A','SAMPLE-PRODUCT-B']){
   const scope=parsePlanScope(new URLSearchParams({period,product_id:productId}));
   const report=await (await fetcher('/api/production-kpis?'+new URLSearchParams({period,product_id:productId}))).json();
   const total={produced:0,produced_in_period:0};
   for(const plan of report.plans){
    const details=await loadManagerProductionDetails(fetcher,{period,productId,planId:plan.id});
    assert.deepEqual(new Set(details.records.map(record=>record.id)),new Set(plan.declaration_ids));
    const lifetime=details.records.reduce((sum,record)=>sum+record.produced,0);
    const monthly=details.records.filter(record=>record.workDate>=scope.start&&record.workDate<scope.end_exclusive).reduce((sum,record)=>sum+record.produced,0);
    assert.equal(lifetime,plan.produced,plan.id+' lifetime');
    assert.equal(monthly,plan.produced_in_period,plan.id+' selected month');
    assert.ok(details.records.every(record=>record.accepted+record.repaired===record.produced));
    assert.equal(matchesManagerProductionSnapshot({id:plan.id,productId:plan.product_id,period,target:plan.target,produced:lifetime,producedInPeriod:monthly,declarationIds:plan.declaration_ids},details),true);
    if(plan.id==='SAMPLE-PLAN-A'){
     assert.equal(monthly,640);
     assert.equal(lifetime,760);
     assert.equal(details.records.length,2);
     assert.equal(details.records.find(record=>record.workDate<scope.start).produced,120);
    }
    total.produced+=lifetime;total.produced_in_period+=monthly;
   }
   assert.equal(total.produced,report.produced);
   assert.equal(total.produced_in_period,report.produced_in_period);
  }
 }
 fixture.setManagerSuiteScenario('empty');
 const empty=await (await fetcher('/api/production-kpis?period=1405%2F08')).json();
 assert.deepEqual(empty.plans,[]);
 assert.equal(empty.produced,0);
 assert.equal(empty.produced_in_period,0);
});
