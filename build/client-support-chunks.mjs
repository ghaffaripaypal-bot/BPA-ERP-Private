import fs from 'node:fs';
import path from 'node:path';

// These modules are already in the page's static runtime closure on every
// workspace. Do not replace this list with a directory/prefix matcher: that
// would pull deferred workspace code into authentication's critical path.
export const initialSupportModules=Object.freeze([
 'app/components/Appearance.tsx',
 'app/components/DetailDrawer.tsx',
 'app/components/FormDraft.tsx',
 'app/components/LoginMethods.tsx',
 'app/components/NativePushPreferences.tsx',
 'app/components/NewPasswordConditions.tsx',
 'app/components/NotificationCenter.tsx',
 'app/components/NotificationsInbox.tsx',
 'app/components/PlanningWorkspace.tsx',
 'app/components/PushPreferences.tsx',
 'app/components/ReportSourceLink.tsx',
 'app/components/SecondFactor.tsx',
 'app/components/SortableTable.tsx',
 'app/components/TaskNavBadges.tsx',
 'app/components/Time24Picker.tsx',
 'app/components/useWorkbookRows.ts',
 'app/components/Workspace.tsx',
 'app/components/workspaces/WorkspaceShared.tsx',
 'app/data/factory-source-data.ts',
 'app/lib/access-operations.mjs',
 'app/lib/access-output-client.mjs',
 'app/lib/access-policy.mjs',
 'app/lib/alert-sources.mjs',
 'app/lib/app-history.mjs',
 'app/lib/background-refresh.mjs',
 'app/lib/bounded-json-request.mjs',
 'app/lib/daily-report-policy.mjs',
 'app/lib/daily-work-report.mjs',
 'app/lib/dialog-focus.mjs',
 'app/lib/display-clock.mjs',
 'app/lib/display-format.mjs',
 'app/lib/erp-workbook.mjs',
 'app/lib/factory-hr-approval.mjs',
 'app/lib/factory-integrity.mjs',
 'app/lib/form-draft-events.mjs',
 'app/lib/form-draft-files.mjs',
 'app/lib/form-draft-store.mjs',
 'app/lib/idle-session.mjs',
 'app/lib/injection-plan-client.mjs',
 'app/lib/injection-workflow-policy.mjs',
 'app/lib/integer-input.mjs',
 'app/lib/jk4-access-names.mjs',
 'app/lib/locale-format.mjs',
 'app/lib/management-report-filters.mjs',
 'app/lib/manager-overview-data.mjs',
 'app/lib/manager-overview-navigation.mjs',
 'app/lib/monthly-plan-policy.mjs',
 'app/lib/native-notice-kinds.ts',
 'app/lib/notification-motifs.mjs',
 'app/lib/notification-time.mjs',
 'app/lib/operation-payload.mjs',
 'app/lib/operation-request.mjs',
 'app/lib/operation-scopes.mjs',
 'app/lib/operational-pagination.mjs',
 'app/lib/password-policy.mjs',
 'app/lib/personal-sound.mjs',
 'app/lib/planning-workspace.mjs',
 'app/lib/production-period.mjs',
 'app/lib/production-supply-summary.mjs',
 'app/lib/public-code-component.ts',
 'app/lib/purchase-list-filters.mjs',
 'app/lib/purchase-shortage-presentation.mjs',
 'app/lib/push-client.ts',
 'app/lib/qa-role.mjs',
 'app/lib/qc-workspace.mjs',
 'app/lib/report-day-bounds.mjs',
 'app/lib/report-plan-scope-client.mjs',
 'app/lib/report-plan-scope.mjs',
 'app/lib/report-time.mjs',
 'app/lib/role-policy.mjs',
 'app/lib/select-search.mjs',
 'app/lib/session-startup.mjs',
 'app/lib/stock-quantity.mjs',
 'app/lib/system-access.mjs',
 'app/lib/task-dates.mjs',
 'app/lib/ui-feedback.mjs',
 'app/lib/workbench-focus.mjs',
 'app/lib/workbench-navigation.mjs',
 'app/lib/workbench-return-cache.mjs',
 'app/lib/workspace-code-intent.mjs',
 'app/sections/DailyReportReminder.tsx',
 'app/sections/ManagerOverview.tsx',
 'app/sections/RoleWorkbench.tsx',
 // Keep eager CSS initializers with their support importers. A stub in the
 // page chunk makes support import the page while the page is starting.
 'app/components/notifications-inbox.css',
 'app/manager-overview.css',
 'app/workbench.css',
]);
const normalize=id=>id.replaceAll('\\','/');

/** @param {{root:string,proofPath?:string}} options @returns {import('vite').Plugin} */
export function clientSupportChunks({root,proofPath}){
 if(!root||!path.isAbsolute(root))throw Error('CLIENT_SUPPORT_ROOT_REQUIRED');
 const members=new Set(initialSupportModules.map(file=>normalize(path.resolve(root,file))));
 const group={name:'initial-local-support',test:id=>members.has(normalize(id)),priority:1,minSize:0,entriesAware:false};
 return {
  name:'bpa-client-support-chunks',apply:'build',enforce:'post',
  configEnvironment(name,config){
   if(name!=='client')return;
   const build=config.build??={};
   const options=build.rolldownOptions??={};
   // Rolldown 1.0.1 recommends these settings when recursive capture is off.
   // Original entry exports remain available; generated exports may be added.
   options.preserveEntrySignatures='allow-extension';
   const update=output=>{
    const current=output||{},splitting=typeof current.codeSplitting==='object'?current.codeSplitting:{};
    return {...current,strictExecutionOrder:true,codeSplitting:{...splitting,includeDependenciesRecursively:false,groups:[group,...splitting.groups||[]]}};
   };
   options.output=Array.isArray(options.output)?options.output.map(update):update(options.output);
  },
  generateBundle(_options,bundle){
   if(this.environment.name!=='client')return;
   const chunks=Object.values(bundle).filter(value=>value.type==='chunk').map(value=>({file:value.fileName,isEntry:value.isEntry,isDynamicEntry:value.isDynamicEntry,facadeModuleId:value.facadeModuleId,exports:value.exports,imports:value.imports,dynamicImports:value.dynamicImports,modules:Object.keys(value.modules)}));
   // Build-only sidecar, outside the public/client artifact. The shell script
   // joins actual module ownership to manifest.css rather than guessing names.
   const owners=chunks.map(chunk=>({file:chunk.file,sources:chunk.modules.filter(id=>id.endsWith('.css')).map(id=>normalize(path.relative(root,id)))})).filter(owner=>owner.sources.length);
   const ownershipFile=path.resolve(root,this.environment.config.build.outDir,'..','shell-css-ownership.json');
   fs.mkdirSync(path.dirname(ownershipFile),{recursive:true});
   fs.writeFileSync(ownershipFile,JSON.stringify({owners},null,2)+'\n');
   if(!proofPath)return;
   const configured=this.environment.config.build.rolldownOptions;
   const outputs=Array.isArray(configured.output)?configured.output:[configured.output];
   const resolvedClientOutputs=outputs.map(output=>({includeDependenciesRecursively:output.codeSplitting.includeDependenciesRecursively,strictExecutionOrder:output.strictExecutionOrder,groupNames:output.codeSplitting.groups.map(group=>typeof group.name==='string'?group.name:'framework/shim name callback')}));
   fs.writeFileSync(path.resolve(root,proofPath),JSON.stringify({environment:this.environment.name,resolvedClientOutputs,preserveEntrySignatures:configured.preserveEntrySignatures,chunks},null,2)+'\n',{flag:'wx'});
  },
 };
}
