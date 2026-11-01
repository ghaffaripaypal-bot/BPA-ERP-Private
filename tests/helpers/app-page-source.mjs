import {readFileSync} from 'node:fs';
import ts from 'typescript';

// Explicit production modules only. Source-execution adapters must fail when an
// actual declaration disappears; they must never fall back to a saved snapshot.
const modules=[
 '../../app/components/workspaces/WorkspaceTypes.ts',
 '../../app/components/workspaces/WorkspaceShared.tsx',
 '../../app/components/workspaces/WorkspacePrivate.tsx',
 '../../app/components/workspaces/MasterDefinitionsView.tsx',
 '../../app/components/workspaces/ModuleForm.tsx',
 '../../app/components/workspaces/ProductionPlan.tsx',
 '../../app/components/workspaces/ProductionOrdersView.tsx',
 '../../app/components/workspaces/CleanroomRequestsView.tsx',
 '../../app/components/workspaces/PackagingView.tsx',
 '../../app/components/workspaces/SterileDispatchView.tsx',
 '../../app/components/workspaces/BomView.tsx',
 '../../app/components/workspaces/InjectionMaterialRequestsPanel.tsx',
 '../../app/components/workspaces/FormsView.tsx',
 '../../app/components/workspaces/FormsViewContent.tsx',
 '../../app/components/workspaces/MaterialNeedsView.tsx',
 '../../app/components/workspaces/WarehouseView.tsx',
 '../../app/components/workspaces/QcInspectionsView.tsx',
 '../../app/components/workspaces/NonconformitiesView.tsx',
 '../../app/components/workspaces/TransfersView.tsx',
 '../../app/components/workspaces/PurchaseView.tsx',
 '../../app/components/workspaces/UserAdminView.tsx',
 '../../app/components/workspaces/ProfileView.tsx',
 '../../app/components/workspaces/InjectionWeeklyView.tsx',
 '../../app/components/workspaces/PpcView.tsx',
 '../../app/components/workspaces/ProgressView.tsx',
 '../../app/components/workspaces/ProductionDossierView.tsx',
 '../../app/components/workspaces/PerformanceReviewView.tsx',
 '../../app/components/workspaces/ProductionPerformanceReviewView.tsx',
 '../../app/components/workspaces/LotTraceabilityView.tsx',
 '../../app/components/workspaces/InventoryCountsView.tsx',
 '../../app/components/workspaces/ConsumptionVarianceView.tsx',
 '../../app/components/workspaces/MonthlyClosingView.tsx',
 '../../app/components/workspaces/ReportsView.tsx',
 '../../app/components/workspaces/ManagementReportsView.tsx',
 '../../app/components/workspaces/FinanceView.tsx',
 '../../app/components/workspaces/PayrollView.tsx',
 '../../app/components/workspaces/BackupRestoreView.tsx',
 '../../app/page.tsx',
];
export function readAppPageSource(){
 const imports=[];
 const declarations=modules.map(file=>{
  let text=readFileSync(new URL(file,import.meta.url),'utf8');
  const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  for(const statement of [...source.statements].reverse())if(ts.isImportDeclaration(statement)){
   imports.push(statement.getText(source));
   text=text.slice(0,statement.getStart(source))+text.slice(statement.end);
  }
  return text;
 });
 // Keep real import text available to structural assertions, but outside slices
 // between actual declarations. No production body or assertion is replaced.
 return imports.join('\n')+'\n'+declarations.join('\n');
}
