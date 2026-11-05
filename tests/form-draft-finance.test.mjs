import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const files = [
 'workspaces/FinanceView','workspaces/PayrollView','workspaces/ProfileView','workspaces/UserAdminView',
 'workspaces/MasterDefinitionsView','workspaces/BomView','workspaces/MonthlyClosingView',
 'ManualAttendance','LeaveEntitlement','FinanceAmounts','FinanceCounterparties','BankReconciliation','DetailedAccessEditor','ApiKeyPanel',
];
test('all writable finance, payroll, profile and definition forms have automatic draft boundaries',()=>{
 const uncovered=[];
 for(const file of files){
  const source=ts.createSourceFile(file,readFileSync(new URL(`../app/components/${file}.tsx`,import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const visit=node=>{
   if((ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node))&&node.tagName.getText(source)==='form'){
    const submit=node.attributes.properties.find(a=>ts.isJsxAttribute(a)&&a.name.getText(source)==='onSubmit');
    const readOnly=submit?.initializer?.getText(source).match(/loadExpenseReport|loadAttendanceHistory/);
    if(!readOnly)uncovered.push(`${file}:${source.getLineAndCharacterOfPosition(node.pos).line+1}`);
   }
   ts.forEachChild(node,visit);
  }; visit(source);
 }
 assert.deepEqual(uncovered,[],`Writable forms without draft recovery: ${uncovered.join(', ')}`);
});
test('finance amount wrapper requires a caller scope and keeps controlled amounts in that scope',()=>{
 const source=readFileSync(new URL('../app/components/FinanceAmounts.tsx',import.meta.url),'utf8');
 assert.match(source,/draftId\s*:\s*string/);
 assert.match(source,/<DraftForm\b/);
 assert.match(source,/useDraftState\([^\n]*['"]amount['"]/);
 assert.match(source,/useDraftState\([^\n]*['"]direction['"]/);
});
test('credential inputs stay outside persisted React state',()=>{
 for(const file of ['workspaces/ProfileView','workspaces/UserAdminView']){
  const source=readFileSync(new URL(`../app/components/${file}.tsx`,import.meta.url),'utf8');
  assert.doesNotMatch(source,/\[(?:currentPin|newPin|confirmPin|adminNewPassword),[^\n]+useDraftState/);
 }
});
