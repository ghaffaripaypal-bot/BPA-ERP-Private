import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';

// This contract catches an integration being silently reverted to transient React
// state. The browser test exercises the actual production batch through reloads.
const integrations={
 'app/components/workspaces/ModuleForm.tsx':['productName','module','helpers','returnRows','wasteRows','supportWork','leakCounts','leakTotals'],
 'app/components/workspaces/FormsViewContent.tsx':['formType','selectedOrderId','wasteRows','inspectionRows','qcChecks','qcDefects','injectionCycleDraft'],
 'app/components/workspaces/InjectionWeeklyView.tsx':['machineCode','moldCode'],
 'app/components/workspaces/ProductionPlan.tsx':['planLines'],
 'app/components/workspaces/ProductionOrdersView.tsx':['selectedPlanId','selectedBomRevisionId'],
 'app/components/workspaces/QcInspectionsView.tsx':['visits','results','sourceModuleRecordId'],
 'app/components/workspaces/NonconformitiesView.tsx':['disposition'],
 'app/components/InjectionBatchForm.tsx':['lines','machine','hours'],
 'app/components/InjectionSupplyDraft.tsx':['lines'],
 'app/components/ProductionSupplyPanel.tsx':['reason'],
 'app/components/ComponentProcessing.tsx':['context','stage','good','scrap','reason'],
 'app/components/ClipModuleWashing.tsx':['id','good','scrap','reason'],
 'app/sections/DailyReportApproval.tsx':['reply'],
 'app/sections/DailyReportDiscussion.tsx':['body'],
 'app/sections/IndependentProductionStatistics.tsx':['productId','sourceId'],
 'app/sections/DailyWorkReports.tsx':['title','body','files','selectedUsers'],
 'app/sections/QcWorkspace.tsx':['visits','stops','results','scrap'],
 'app/sections/QcTraceForm.tsx':['productId','values'],
 'app/sections/CatalogIdentityPanel.tsx':['id','category','source','reason'],
 'app/sections/chat-view.tsx':['draft','spaceTitle','spaceDescription','selectedMembers'],
 'app/sections/PersonnelWorkRecords.tsx':['newWorkType','editWorkType'],
 'app/sections/PersonnelSummary.tsx':['date','days','hours'],
 'app/sections/QcSourceImport.tsx':['key','productId','moduleName','linkItem'],
 'app/sections/QcIncomingPolicies.tsx':['status','reason'],
};
for(const [file,fields] of Object.entries(integrations))test(`${file} persists user entry state and owns every form`,async()=>{
 const source=await readFile(new URL('../'+file,import.meta.url),'utf8');
 const tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),found=new Map(),forms=[];
 function visit(node){
  if(ts.isVariableDeclaration(node)&&ts.isArrayBindingPattern(node.name)&&node.initializer&&ts.isCallExpression(node.initializer))found.set(node.name.elements[0]?.getText(tree),node.initializer.expression.getText(tree));
  if(ts.isJsxOpeningElement(node)&&['form','DraftForm'].includes(node.tagName.getText(tree)))forms.push(node);
  ts.forEachChild(node,visit);
 }
 visit(tree);
 for(const field of fields)assert.equal(found.get(field),'useDraftState',`${field} must survive page refresh`);
 assert.ok(forms.length>0,'registration form is present');
 for(const form of forms){assert.equal(form.tagName.getText(tree),'DraftForm');assert.ok(form.attributes.properties.some(attr=>ts.isJsxAttribute(attr)&&attr.name.getText(tree)==='draftId'),'form must have a stable draft identity');}
 for(const field of ['permissions','canRecord','loading','saving','revision','data','templates'])assert.notEqual(found.get(field),'useDraftState',`${field} is authoritative server/runtime state`);
});

test('production edit forms isolate draft storage by record and field state inherits the form',async()=>{
 for(const file of ['ProductionEdits','InjectionStatsEditor','PersonnelWorkRecords']){
  const source=await readFile(new URL(`../app/sections/${file}.tsx`,import.meta.url),'utf8');
  assert.match(source,/draftId=\{[^}]*[.](?:id|root_id)/,`${file}: entity identity is required`);
 }
});
