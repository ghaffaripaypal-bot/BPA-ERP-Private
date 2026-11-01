import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require=createRequire(import.meta.url);
const esbuild=require(require.resolve('esbuild',{paths:[require.resolve('wrangler/package.json')]}));
const root=fileURLToPath(new URL('../',import.meta.url));

// An eager import here makes an alerts navigation transfer unrelated editing
// workspaces before it can even authenticate. Inspect the actual bundled graph,
// including shared static chunks; source-text checks cannot catch indirect imports.
test('alerts bootstrap does not transfer unrelated editing panels before they are rendered',async()=>{
 const build=await esbuild.build({absWorkingDir:root,entryPoints:['app/page.tsx'],bundle:true,write:false,metafile:true,minify:true,splitting:true,format:'esm',outdir:'output/bootstrap-graph-only',platform:'browser',target:'es2022',charset:'utf8',define:{'process.env.NODE_ENV':'"production"'},loader:{'.css':'empty'},logLevel:'silent'});
 const entries=Object.entries(build.metafile.outputs);
 const [entry]=entries.find(([,value])=>value.entryPoint==='app/page.tsx');
 const outputs=new Map(entries),seen=new Set(),inputs=new Set();
 const visit=key=>{if(seen.has(key))return;seen.add(key);const output=outputs.get(key);assert.ok(output,`Missing static output ${key}`);for(const input of Object.keys(output.inputs))inputs.add(input);for(const dependency of output.imports)if(dependency.kind==='import-statement'&&!dependency.external)visit(dependency.path);};
 visit(entry);
 assert.ok(!inputs.has('app/sections/DailyWorkReports.tsx'),'The whole daily report editor/archive must not block alerts or audit authentication');
 assert.ok(!inputs.has('app/sections/ReportPerformance.tsx'),'The performance chart/editor must load only with its actual workspace');
 for(const name of ['ManagementReportsView','PerformanceReviewView']){
  const workspace=entries.find(([,value])=>value.entryPoint===`app/components/workspaces/${name}.tsx`);
  assert.ok(workspace,`${name} must have its own dynamic entry rather than loading every workspace`);
  assert.ok(!seen.has(workspace[0]),'Operational workspaces must not be part of the alerts static transfer graph');
  const closure=new Set(),visited=new Set();
  const inspect=key=>{if(visited.has(key))return;visited.add(key);const output=outputs.get(key);for(const input of Object.keys(output.inputs))closure.add(input);for(const dependency of output.imports)if(dependency.kind==='import-statement'&&!dependency.external)inspect(dependency.path);};
  inspect(workspace[0]);
  const unrelated=['WorkspaceViews','PayrollView','WarehouseView','QcInspectionsView','PurchaseView'].map(file=>`app/components/workspaces/${file}.tsx`).filter(file=>closure.has(file));
  assert.deepEqual(unrelated,[],`${name} must not transfer unrelated operational workspaces`);
  assert.equal(closure.has('app/sections/DailyWorkReports.tsx'),name==='PerformanceReviewView','Only the performance workspace statically needs its actual daily report archive');
 }
 const privateFile='app/components/workspaces/WorkspacePrivate.tsx';
 assert.ok(entries.some(([,value])=>Object.hasOwn(value.inputs,privateFile)),'Workspace-only helpers must be bundled separately from startup helpers');
 assert.ok(!inputs.has(privateFile),'Workspace-only helpers must not transfer during alerts startup');
 const panels=['AuditReport','BankReconciliation','FinanceCounterparties','PhysicalPackagingPanel','ProductionSupplyPanel','SterileCasePanel','AssemblyOpeningStock','ComponentProcessing','FlowReconciliationReport','ReadyProductPackaging','InjectionBatchForm','ManualAttendance','ProductionKpiScopePanel'];
 const eager=panels.map(name=>`app/components/${name}.tsx`).concat(['app/sections/CatalogIdentityPanel.tsx','app/sections/PersonnelSummary.tsx']).filter(file=>inputs.has(file));
 assert.deepEqual(eager,[],'Unrelated panels remain on the cold alerts transfer path');
});
