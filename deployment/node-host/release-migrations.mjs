import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

// Deliberately bounded: older database upgrades remain owned by server.mjs.
export const releaseMigrations=Object.freeze([
 {id:'0086-bom-revision-locks',file:'0086_bom_revision_locks.sql',mode:'additive'},
 {id:'0087-cleanroom-vahedi-custody',file:'0087_cleanroom_vahedi_custody.sql',mode:'publisher'},
 {id:'0088-assembly-opening',file:'0088_assembly_opening.sql',mode:'additive'},
 {id:'0089-component-processing',file:'0089_component_processing.sql',mode:'additive'},
 {id:'0090-assembly-flow',file:'0090_assembly_flow.sql',mode:'additive'},
 {id:'0091-production-supply',file:'0091_production_supply.sql',mode:'additive'},
 {id:'0092-injection-supply',file:'0092_injection_supply.sql',mode:'additive'},
 {id:'0093-injection-draft-access',file:'0093_injection_draft_access.sql',mode:'publisher'},
 {id:'0094-sterile-case-documents',file:'0094_sterile_case_documents.sql',mode:'additive'},
 {id:'0095-ready-product-packaging',file:'0095_ready_product_packaging.sql',mode:'additive'},
 {id:'0096-ready-product-bom-products',file:'0096_ready_product_bom_products.sql',mode:'additive'},
 {id:'0097-production-record-modes',file:'0097_production_record_modes.sql',mode:'additive'},
 {id:'0098-optional-production-consumption',file:'0098_optional_production_consumption.sql',mode:'additive'},
 {id:'0099-full-backup-runs',file:'0099_full_backup_runs.sql',mode:'publisher'},
 {id:'0100-finance-transaction-cancellations',file:'0100_finance_transaction_cancellations.sql',mode:'publisher'},
 {id:'0101-purchase-shortage-sources',file:'0101_purchase_shortage_sources.sql',mode:'publisher'},
 {id:'0102-purchase-receipts',file:'0102_purchase_receipts.sql',mode:'publisher'},
 {id:'0103-qc-informational-processing',file:'0103_qc_informational_processing.sql',mode:'publisher'},
 {id:'0104-bom-display-labels',file:'0104_bom_display_labels.sql',mode:'publisher'},
 {id:'0105-physical-packaging-stages',file:'0105_physical_packaging_stages.sql',mode:'additive'},
 {id:'0106-purchase-cleanroom-custody',file:'0106_purchase_cleanroom_custody.sql',mode:'publisher'},
 {id:'0107-password-policy-rollout',file:'0107_password_policy_rollout.sql',mode:'publisher'},
 {id:'0108-purchase-stage-reminders',file:'0108_purchase_stage_reminders.sql',mode:'publisher'},
 {id:'0109-session-management',file:'0109_session_management.sql',mode:'publisher'},
 {id:'0110-finance-counterparties',file:'0110_finance_counterparties.sql',mode:'publisher'},
 {id:'0111-bank-reconciliation',file:'0111_bank_reconciliation.sql',mode:'publisher'},
 {id:'0112-purchase-shortage-coverage',file:'0112_purchase_shortage_coverage.sql',mode:'publisher'},
 {id:'0113-handle-box-master',file:'0113_handle_box_master.sql',mode:'publisher'},
 {id:'0114-leave-entitlement',file:'0114_leave_entitlement.sql',mode:'publisher'},
 {id:'0115-manual-attendance',file:'0115_manual_attendance.sql',mode:'publisher'},
 {id:'0116-audit-report-keyset',file:'0116_audit_report_keyset.sql',mode:'additive'},
 {id:'0117-monthly-plan-product',file:'0117_monthly_plan_product.sql',mode:'additive'},
 {id:'0118-bom-revision-source-columns',file:'0118_bom_revision_source_columns.sql',mode:'additive'},
 {id:'0119-bom-pdf-replacement',file:'0119_bom_pdf_replacement.sql',mode:'publisher'},
 {id:'0120-injection-output-stock',file:'0120_injection_output_stock.sql',mode:'publisher'},
 {id:'0121-api-v1-scopes',file:'0121_api_v1_scopes.sql',source:'0046_api_v1_scopes.sql',mode:'publisher'},
 {id:'0122-access-operations',file:'0122_access_operations.sql',mode:'publisher'},
 {id:'0123-assembly-module-definitions',file:'0123_assembly_module_definitions.sql',mode:'publisher'},
 {id:'0124-injection-request-softener',file:'0124_injection_request_softener.sql',mode:'publisher'},
 {id:'0125-injection-material-allocations',file:'0125_injection_material_allocations.sql',mode:'publisher'},
 {id:'0126-injection-plan-successions',file:'0126_injection_plan_successions.sql',mode:'publisher'},
 {id:'0127-injection-workflow-program-links',file:'0127_injection_workflow_program_links.sql',mode:'publisher'},
 {id:'0128-jk4-role-permissions',file:'0128_jk4_role_permissions.sql',mode:'publisher',atomicGroup:'jk4'},
 {id:'0129-jk4-owner-factory-and-stages',file:'0129_jk4_owner_factory_and_stages.sql',mode:'publisher',atomicGroup:'jk4'},
 {id:'0130-production-shared-pool',file:'0130_production_shared_pool.sql',mode:'publisher'},
 {id:'0131-purchase-receipt-overage',file:'0131_purchase_receipt_overage.sql',mode:'publisher'},
 {id:'0132-injection-return-stock-origins',file:'0132_injection_return_stock_origins.sql',mode:'publisher'},
 {id:'0133-el009-policy',file:'0133_el009_policy.sql',mode:'publisher'},
 {id:'0134-injection-weight-standards',file:'0134_injection_weight_standards.sql',mode:'publisher'},
 {id:'0136-warehouse-stock-locations',file:'0136_warehouse_stock_locations.sql',mode:'additive',atomicGroup:'0420-operational-metadata'},
 {id:'0137-two-stage-leave',file:'0137_two_stage_leave.sql',mode:'additive',atomicGroup:'0420-operational-metadata'},
 {id:'0138-owner-admin-root',file:'0138_owner_admin_root.sql',mode:'additive'},
 {id:'0139-hr-org-tree',file:'0139_hr_org_tree.sql',mode:'additive'},
 {id:'0140-hr-positions',file:'0140_hr_positions.sql',mode:'additive'},
 {id:'0141-factory-user-mobile-index',file:'0141_factory_user_mobile_index.sql',mode:'additive'},
 {id:'0142-daily-report-backup-structure',file:'0142_daily_report_backup_structure.sql',mode:'additive'},
 {id:'0143-tasks-projects',file:'0143_tasks_projects.sql',mode:'additive'},
 {id:'0144-task-report-threads',file:'0144_task_report_threads.sql',mode:'additive'},
 {id:'0145-daily-report-reminder-structure',file:'0145_daily_report_reminder_structure.sql',mode:'additive'},
 {id:'0146-chat-read-cursor',file:'0146_chat_read_cursor.sql',mode:'additive'},
 {id:'0147-attendance-personnel-aliases',file:'0147_attendance_personnel_aliases.sql',mode:'additive'},
 {id:'0148-payroll-overtime-sources',file:'0148_payroll_overtime_sources.sql',mode:'additive'},
 {id:'0149-warehouse-catalog-assignments',file:'0149_warehouse_catalog_assignments.sql',mode:'additive'},
 {id:'0150-injection-receipt-variances',file:'0150_injection_receipt_variances.sql',mode:'additive'},
 {id:'0151-injection-softener-deliveries',file:'0151_injection_softener_deliveries.sql',mode:'additive'},
 {id:'0152-injection-request-catalog-source',file:'0152_injection_request_catalog_source.sql',mode:'additive'},
 {id:'0153-org-chart-publications',file:'0153_org_chart_publications.sql',mode:'additive'},
 {id:'0154-android-push',file:'0154_android_push.sql',mode:'additive'},
 {id:'0155-android-push-category-preferences',file:'0155_android_push_category_preferences.sql',mode:'additive'},
 {id:'0156-bom-revision-amendments',file:'0156_bom_revision_amendments.sql',mode:'additive',atomicGroup:'bom-plan-amendments'},
 {id:'0157-bom-plan-cutovers',file:'0157_bom_plan_cutovers.sql',mode:'additive',atomicGroup:'bom-plan-amendments'},
 {id:'0158-injection-changeover-times',file:'0158_injection_changeover_times.sql',mode:'additive'},
 {id:'0159-erp-assistant-private-history',file:'0159_erp_assistant_private_history.sql',mode:'additive'},
 {id:'0160-erp-assistant-documents',file:'0160_erp_assistant_documents.sql',mode:'additive'},
 {id:'0161-erp-assistant-aliases',file:'0161_erp_assistant_aliases.sql',mode:'additive'},
 {id:'0162-personnel-supervision-overrides',file:'0162_personnel_supervision_overrides.sql',mode:'additive'},
 {id:'0163-goods-requests',file:'0163_goods_requests.sql',mode:'additive'},
 {id:'0164-goods-request-approvals',file:'0164_goods_request_approvals.sql',mode:'additive'},
 {id:'0165-erp-assistant-preferences',file:'0165_erp_assistant_preferences.sql',mode:'additive'},
 {id:'0167-assembly-flow-recipe-revisions',file:'0167_assembly_flow_recipe_revisions.sql',mode:'additive'},
 // The host registry follows publication order. 0167 was published before 0166.
 {id:'0166-raw-parts-transfer-catalog',file:'0166_raw_parts_transfer_catalog.sql',mode:'additive'},
 {id:'0168-hr-request-amendments',file:'0168_hr_request_amendments.sql',mode:'additive'},
 {id:'0169-inventory-catalog-consolidations',file:'0169_inventory_catalog_consolidations.sql',mode:'additive'},
 {id:'0170-purchase-receipt-invoice-no',file:'0170_purchase_receipt_invoice_no.sql',mode:'additive'},
 {id:'0171-inventory-movement-invoice-no',file:'0171_inventory_movement_invoice_no.sql',mode:'additive'},
 {id:'0172-leave-request-sms',file:'0172_leave_request_sms.sql',mode:'additive'},
 {id:'0173-exit-permits',file:'0173_exit_permits.sql',mode:'additive'},
 {id:'0174-qc-invoice-no',file:'0174_qc_invoice_no.sql',mode:'additive'},
 {id:'0175-module-rate-history',file:'0175_module_rate_history.sql',mode:'additive'},
]);
const defaultDirectory=new URL('./release-migrations/',import.meta.url);
const qcInvoiceTables=['qc_inspections','qc_manual_trace_forms'];
function hasQcInvoiceColumn(database,table,required=false){
 const column=database.prepare('SELECT * FROM pragma_table_xinfo(?) WHERE name=?').get(table,'invoice_no');
 if(!column&&!required)return false;
 if(column?.type!=='TEXT'||column.notnull!==1||column.dflt_value!=="''"||column.pk!==0||column.hidden!==0)
  throw Error('QC_INVOICE_SCHEMA_MISMATCH');
 return true;
}
const schema0420={
 '0136-warehouse-stock-locations':{warehouse_stock_locations:'table'},
 '0137-two-stage-leave':{personnel_leave_supervisors:'table',idx_leave_supervisors_account:'index',personnel_leave_approvals:'table'},
};
const leaveRequestSmsSchema={leave_request_sms:'table',idx_leave_request_sms_due:'index'};
const exitPermitsSchema={
 exit_permit_types:'table',
 exit_permit_removed_seeds:'table',
 exit_permits:'table',
 idx_exit_permits_status:'index',
 idx_exit_permits_requester:'index',
 idx_exit_permits_return_tracking:'index',
 exit_permit_items:'table',
 idx_exit_permit_items_permit:'index',
 exit_permit_history:'table',
 idx_exit_permit_history_permit:'index',
};
function additiveDefinitions(source,expected,errorCode){
 const definitions=new Map();
 for(const statement of source.split(';').map(value=>value.trim()).filter(Boolean)){
  const match=/^CREATE\s+((?:UNIQUE\s+)?INDEX|TABLE)\s+IF\s+NOT\s+EXISTS\s+(\w+)\b/i.exec(statement);
  const name=match?.[2],type=match?.[1].toLowerCase().split(/\s+/).at(-1);
  if(!name||!Object.hasOwn(expected,name)||expected[name]!==type||definitions.has(name))throw Error(errorCode);
  definitions.set(name,{type,ddl:statement.replace(/^CREATE\s+((?:UNIQUE\s+)?INDEX|TABLE)\s+IF\s+NOT\s+EXISTS\s+/i,'CREATE $1 ').replace(/\r\n/g,'\n')});
 }
 if(definitions.size!==Object.keys(expected).length)throw Error(errorCode);
 return definitions;
}
function verifyAdditiveSchema(database,definitions,errorCode){
 const read=database.prepare('SELECT sql FROM sqlite_schema WHERE type=? AND name=?');
 const dependent=database.prepare("SELECT name FROM sqlite_schema WHERE tbl_name=? AND type IN ('index','trigger') AND sql IS NOT NULL");
 for(const [name,{type,ddl}] of definitions){
  if(read.get(type,name)?.sql?.replace(/\r\n/g,'\n')!==ddl)throw Error(errorCode);
  if(type==='table'&&(dependent.all(name).some(row=>!definitions.has(row.name))||database.prepare(`PRAGMA foreign_key_check("${name}")`).all().length))
   throw Error(errorCode);
 }
}
// The reviewed SQL creates schema objects only. Pin the source before execution:
// a trigger body contains UPDATE and a view contains SELECT, so checking only
// the first token cannot establish that a changed script is still additive.
const reviewedSchemaMigrations = new Map([
 ['0156-bom-revision-amendments',{digest:'d4e9acbeedbabfd566fbb029b1e6ac54ccf87dcb1bfea47ee250655cf6f8613e',error:'BOM_AMENDMENT_SCHEMA_MISMATCH'}],
 ['0157-bom-plan-cutovers',{digest:'f9f8e6fb3917001dfe4432b1cc8155e827a19e1796d99ddd9c2f8d1d34d07d86',error:'BOM_CUTOVER_SCHEMA_MISMATCH'}],
 ['0169-inventory-catalog-consolidations',{digest:'06e41f84ef2473baa41a4562a8541caa564234721893351150f20603c8c27d78',error:'INVENTORY_CATALOG_CONSOLIDATION_SCHEMA_MISMATCH'}],
 ['0175-module-rate-history',{digest:'856b26d3a67e93fc577168d5efb0c4104d05a5621f956ca82e799947e818ae61',error:'MODULE_RATE_HISTORY_SCHEMA_MISMATCH'}],
]);
function reviewedSchemaDefinitions(source,rule){
 const canonical=source.replaceAll('\r\n','\n');
 if(createHash('sha256').update(canonical).digest('hex')!==rule.digest)throw Error(rule.error);
 const definitions=new Map();
 for(const part of canonical.split('--> statement-breakpoint')){
  const ddl=part.replace(/^--[^\n]*$/gm,'').trim().replace(/;$/,'');
  const match=/^CREATE (?:UNIQUE )?(TABLE|INDEX|TRIGGER|VIEW) IF NOT EXISTS (\w+)/.exec(ddl);
  if(!match||definitions.has(match[2]))throw Error(rule.error);
  definitions.set(match[2],{type:match[1].toLowerCase(),ddl:ddl.replace(' IF NOT EXISTS','')});
 }
 return definitions;
}
function verifyInjectionWeightSchema(database,source){
 const ddl=source.match(/CREATE\s+TRIGGER\s+IF\s+NOT\s+EXISTS\s+\w+[\s\S]*?\bEND\s*;|CREATE\s+(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS\s+\w+[\s\S]*?;/gi)||[];
 const expected=['injection_weight_batches','injection_weight_standards','idx_injection_weight_part_revision','injection_weight_standards_no_update','injection_weight_standards_no_delete','injection_weight_batches_no_update','injection_weight_batches_no_delete'];
 const canonical=s=>s.replace(/\r\n/g,'\n').replace(/^CREATE\s+(TABLE|INDEX|TRIGGER)\s+IF\s+NOT\s+EXISTS\s+/i,'CREATE $1 ').replace(/;\s*$/,'').trim();
 if(ddl.length!==expected.length)throw Error('INJECTION_WEIGHT_SCHEMA_MISMATCH');
 for(const statement of ddl){
  const match=/^CREATE\s+(TABLE|INDEX|TRIGGER)\s+IF\s+NOT\s+EXISTS\s+(\w+)/i.exec(statement);
  if(!match||!expected.includes(match[2]))throw Error('INJECTION_WEIGHT_SCHEMA_MISMATCH');
  const existing=database.prepare('SELECT sql FROM sqlite_schema WHERE type=? AND name=?').get(match[1].toLowerCase(),match[2]);
  if(!existing?.sql||canonical(existing.sql)!==canonical(statement))throw Error('INJECTION_WEIGHT_SCHEMA_MISMATCH');
 }
 const triggers=database.prepare("SELECT name FROM sqlite_schema WHERE type='trigger' AND tbl_name IN ('injection_weight_batches','injection_weight_standards')").all();
 if(triggers.length!==4||triggers.some(row=>!expected.includes(row.name)))throw Error('INJECTION_WEIGHT_SCHEMA_MISMATCH');
 for(const table of ['injection_weight_batches','injection_weight_standards'])if(database.prepare(`PRAGMA foreign_key_check(${table})`).all().length)throw Error('INJECTION_WEIGHT_SCHEMA_MISMATCH');
}
function verifyCatalogIdentityColumn(database,table,name,errorCode){
 const column=database.prepare(`PRAGMA table_info(${table})`).all().find(row=>row.name===name);
 const foreign=database.prepare(`PRAGMA foreign_key_list(${table})`).all().find(row=>row.from===name);
 if(column?.type!=='TEXT'||column.notnull!==0||column.dflt_value!==null||column.pk!==0||foreign?.table!=='inventory_catalog'||foreign.to!=='id'||foreign.on_delete!=='RESTRICT')
  throw Error(errorCode);
}

async function apply(database,migrations,sqlDirectory=defaultDirectory){
 database.exec('CREATE TABLE IF NOT EXISTS host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
 const applied=[];
 const groups=[];
 for(const migration of migrations){
  const previous=groups.at(-1);
  if(migration.atomicGroup&&previous?.[0]?.atomicGroup===migration.atomicGroup)previous.push(migration);
  else groups.push([migration]);
 }
 for(const group of groups){
  const contents=await Promise.all(group.map(migration=>readFile(sqlDirectory instanceof URL?new URL(migration.file,sqlDirectory):resolve(sqlDirectory,migration.file),'utf8')));
  const completed=[];
  database.exec('BEGIN IMMEDIATE');
  try{
   const hasMarker=database.prepare('SELECT 1 FROM host_schema_updates WHERE id=?');
   const installed=group.map(migration=>Boolean(hasMarker.get(migration.id)));
   if(group.length>1&&installed.some(Boolean)&&!installed.every(Boolean))throw Error('PARTIAL_RELEASE_MIGRATION_GROUP');
   for(const [index,migration] of group.entries()){
    const additive0420=Object.hasOwn(schema0420,migration.id)?additiveDefinitions(contents[index],schema0420[migration.id],'RELEASE_0420_SCHEMA_MISMATCH'):null;
    const leaveSmsError='LEAVE_REQUEST_SMS_SCHEMA_MISMATCH';
    const leaveSmsDefinitions=migration.id==='0172-leave-request-sms'
     ?additiveDefinitions(contents[index],leaveRequestSmsSchema,leaveSmsError):null;
    const exitPermitsError='EXIT_PERMITS_SCHEMA_MISMATCH';
    const exitPermitsDefinitions=migration.id==='0173-exit-permits'
     ?additiveDefinitions(contents[index],exitPermitsSchema,exitPermitsError):null;
    const reviewedRule=reviewedSchemaMigrations.get(migration.id);
    const reviewedDefinitions=reviewedRule?reviewedSchemaDefinitions(contents[index],reviewedRule):null;
    const changeoverError='INJECTION_CHANGEOVER_SCHEMA_MISMATCH';
    const changeoverDefinitions=migration.id==='0158-injection-changeover-times'
     ?additiveDefinitions(contents[index],{injection_changeover_times:'table'},changeoverError):null;
    const assistantError='ERP_ASSISTANT_PRIVATE_HISTORY_SCHEMA_MISMATCH';
    const assistantDefinitions=migration.id==='0159-erp-assistant-private-history'?additiveDefinitions(contents[index],{
     erp_assistant_images:'table',erp_assistant_images_daily:'index',erp_assistant_turns:'table',
     erp_assistant_turns_conversation:'index',erp_assistant_turns_pending:'index',erp_assistant_turns_daily:'index',
    },assistantError):null;
    const documentError='ERP_ASSISTANT_DOCUMENTS_SCHEMA_MISMATCH';
    const documentDefinitions=migration.id==='0160-erp-assistant-documents'?additiveDefinitions(contents[index],{
     erp_assistant_documents:'table',erp_assistant_documents_daily:'index',erp_assistant_document_turns:'table',
    },documentError):null;
    const goodsError='GOODS_REQUESTS_SCHEMA_MISMATCH';
    const goodsDefinitions=migration.id==='0163-goods-requests'?additiveDefinitions(contents[index],{
     goods_requests:'table',idx_goods_request_owner:'index',goods_request_deliveries:'table',goods_request_purchases:'table',
    },goodsError):migration.id==='0164-goods-request-approvals'?additiveDefinitions(contents[index],{
     goods_request_approvals:'table',idx_goods_approvals_queue:'index',goods_approval_sms:'table',idx_goods_approval_sms_queue:'index',
    },goodsError):null;
    const aliasError='ERP_ASSISTANT_ALIASES_SCHEMA_MISMATCH';
    let aliasDefinitions=null;
    if(migration.id==='0161-erp-assistant-aliases'){
     const source=contents[index].replaceAll('\r\n','\n');
     if(createHash('sha256').update(source).digest('hex')!=='65f41ae6d96ba7dd0ddc99c21e669aa6c3a4662195ec00e03ea8f90251c0f19c')throw Error(aliasError);
     aliasDefinitions=additiveDefinitions(source,{erp_assistant_aliases:'table'},aliasError);
    }
    const preferenceError='ERP_ASSISTANT_PREFERENCES_SCHEMA_MISMATCH';
    const preferenceDefinitions=migration.id==='0165-erp-assistant-preferences'
     ?additiveDefinitions(contents[index],{erp_assistant_preferences:'table'},preferenceError):null;
    const hrAmendmentError='HR_REQUEST_AMENDMENTS_SCHEMA_MISMATCH';
    const hrAmendmentDefinitions=migration.id==='0168-hr-request-amendments'?additiveDefinitions(contents[index],{
     hr_request_amendments:'table',idx_hr_request_amendments_entity:'index',idx_hr_request_amendments_pending:'index',
    },hrAmendmentError):null;
    const supervisionError='PERSONNEL_SUPERVISION_SCHEMA_MISMATCH';
    const supervisionDefinitions=migration.id==='0162-personnel-supervision-overrides'
     ?additiveDefinitions(contents[index],{personnel_supervision_overrides:'table'},supervisionError):null;
    const rawTransferCatalog=migration.id==='0166-raw-parts-transfer-catalog'
     ?['warehouse_transfers','raw_parts_catalog_id','RAW_PARTS_TRANSFER_CATALOG_SCHEMA_MISMATCH']:null;
    if(installed[index]){
     if(migration.id==='0174-qc-invoice-no')for(const table of qcInvoiceTables)hasQcInvoiceColumn(database,table,true);
     if(leaveSmsDefinitions)verifyAdditiveSchema(database,leaveSmsDefinitions,leaveSmsError);
     if(exitPermitsDefinitions)verifyAdditiveSchema(database,exitPermitsDefinitions,exitPermitsError);
     if(reviewedDefinitions)verifyAdditiveSchema(database,reviewedDefinitions,reviewedRule.error);
     if(assistantDefinitions)verifyAdditiveSchema(database,assistantDefinitions,assistantError);
     if(documentDefinitions)verifyAdditiveSchema(database,documentDefinitions,documentError);
     if(goodsDefinitions)verifyAdditiveSchema(database,goodsDefinitions,goodsError);
     if(aliasDefinitions)verifyAdditiveSchema(database,aliasDefinitions,aliasError);
     if(supervisionDefinitions)verifyAdditiveSchema(database,supervisionDefinitions,supervisionError);
     if(preferenceDefinitions)verifyAdditiveSchema(database,preferenceDefinitions,preferenceError);
     if(rawTransferCatalog)verifyCatalogIdentityColumn(database,...rawTransferCatalog);
     if(hrAmendmentDefinitions)verifyAdditiveSchema(database,hrAmendmentDefinitions,hrAmendmentError);
     if(migration.id==='0134-injection-weight-standards')verifyInjectionWeightSchema(database,contents[index]);
     if(additive0420)verifyAdditiveSchema(database,additive0420,'RELEASE_0420_SCHEMA_MISMATCH');
     continue;
    }
    // Execute the entire migration without intervening SQL. In particular,
    // 0087's audit consumes changes() from the immediately preceding UPDATE.
    let executable=contents[index];
    // A database initialized with the complete Drizzle schema may already have
    // these additive columns but no host migration marker. Still install all
    // source/immutability guards atomically, without issuing a second ALTER.
    if(migration.id==='0097-production-record-modes')for(const table of ['module_records','workflow_records']){
     if(database.prepare(`PRAGMA table_info(${table})`).all().some(column=>column.name==='record_mode'))
      executable=executable.replace(new RegExp(`ALTER TABLE ${table} ADD COLUMN record_mode[^;]+;`),'');
    }
    if(migration.id==='0124-injection-request-softener'){
     const column=database.prepare('PRAGMA table_info(injection_material_requests)').all().find(c=>c.name==='softener_weight_grams');
     if(column){
      const definition=database.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='injection_material_requests'").get()?.sql||'';
      const normalized=definition.replace(/["\s]/g,'').replace(/injection_material_requests\./gi,'').toLowerCase();
      if(column.type!=='REAL'||column.notnull!==0||column.dflt_value!==null||column.pk!==0||!normalized.includes('softener_weight_gramsisnullorsoftener_weight_grams>=0'))throw Error('INJECTION_SOFTENER_SCHEMA_MISMATCH');
      executable=executable.replace(/ALTER TABLE injection_material_requests ADD COLUMN softener_weight_grams[^;]+;/,'');
     }
    }
    if(migration.id==='0107-password-policy-rollout')for(const table of ['factory_users','app_sessions']){
     const column=database.prepare(`PRAGMA table_info(${table})`).all().find(c=>c.name==='password_policy_version');
     if(column){
      if(column.type!=='INTEGER'||column.notnull!==1||column.dflt_value!=='0'||column.pk!==0)throw Error('PASSWORD_POLICY_SCHEMA_MISMATCH');
      executable=executable.replace(new RegExp(`ALTER TABLE ${table} ADD COLUMN password_policy_version[^;]+;`),'');
     }
    }
    if(migration.id==='0109-session-management')for(const [name,type,required,defaultValue] of [['device_label','TEXT',1,"''"],['browser_label','TEXT',1,"''"],['last_active_at','TEXT',0,null],['revoked_at','TEXT',1,"''"]]){
     const column=database.prepare('PRAGMA table_info(app_sessions)').all().find(c=>c.name===name);
     if(column){
      if(column.type!==type||column.notnull!==required||column.dflt_value!==defaultValue||column.pk!==0)throw Error('SESSION_MANAGEMENT_SCHEMA_MISMATCH');
      executable=executable.replace(new RegExp(`ALTER TABLE app_sessions ADD COLUMN ${name}[^;]+;`),'');
     }
    }
    if(migration.id==='0110-finance-counterparties'){
     const column=database.prepare('PRAGMA table_info(finance_transactions)').all().find(c=>c.name==='counterparty_id');
     if(column){
      const foreign=database.prepare('PRAGMA foreign_key_list(finance_transactions)').all().find(f=>f.from==='counterparty_id');
      if(column.type!=='TEXT'||column.notnull!==0||column.dflt_value!==null||column.pk!==0||foreign?.table!=='finance_counterparties'||foreign?.to!=='id'||foreign?.on_delete!=='RESTRICT')throw Error('FINANCE_COUNTERPARTY_SCHEMA_MISMATCH');
      executable=executable.replace(/ALTER TABLE finance_transactions ADD COLUMN counterparty_id[^;]+;/,'');
     }
    }
    if(migration.id==='0102-purchase-receipts'){
     const column=database.prepare('PRAGMA table_info(purchase_requests)').all().find(column=>column.name==='receipt_tracking_version');
     const definition=database.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='purchase_requests'").get()?.sql||'';
     // Full Drizzle initialization can precede host publication. Only the
     // reviewed default0/version CHECK shape can skip its additive ALTER;
     // SQL postconditions still validate every column, FK and unique guard.
     if(column?.type==='INTEGER'&&column.notnull===1&&column.dflt_value==='0'&&column.pk===0&&/check\(receipt_tracking_versionin\(0,1\)\)/i.test(definition.replace(/["\s]/g,'').replace(/purchase_requests\./gi,'')))
      executable=executable.replace(/ALTER TABLE purchase_requests ADD COLUMN receipt_tracking_version[^;]+;/,'');
    }
    if(migration.id==='0117-monthly-plan-product'){
     const column=database.prepare('PRAGMA table_info(production_plans)').all().find(c=>c.name==='product_id');
     if(column){
      const foreign=database.prepare('PRAGMA foreign_key_list(production_plans)').all().find(f=>f.from==='product_id');
      if(column.type!=='TEXT'||column.notnull!==0||column.dflt_value!==null||column.pk!==0||foreign?.table!=='products'||foreign?.to!=='id'||foreign?.on_delete!=='RESTRICT')throw Error('MONTHLY_PLAN_PRODUCT_SCHEMA_MISMATCH');
      executable=executable.replace(/ALTER TABLE production_plans ADD COLUMN product_id[^;]+;/,'');
     }
    }
    if(migration.id==='0131-purchase-receipt-overage'){
     const column=database.prepare('PRAGMA table_xinfo(purchase_receipt_lines)').all().find(c=>c.name==='overage_quantity_text');
     if(column){
      if(column.type!=='TEXT'||column.notnull!==1||column.dflt_value!=="'0'"||column.pk!==0||column.hidden!==0)throw Error('PURCHASE_RECEIPT_OVERAGE_SCHEMA_MISMATCH');
      executable=executable.replace(/ALTER TABLE purchase_receipt_lines ADD COLUMN overage_quantity_text[^;]+;/,'');
     }
    }
    if(['0170-purchase-receipt-invoice-no','0171-inventory-movement-invoice-no'].includes(migration.id)){
     const table=migration.id==='0170-purchase-receipt-invoice-no'?'purchase_receipts':'inventory_movements';
     const columns=database.prepare(`PRAGMA table_xinfo(${table})`).all();
     // An older host may still await the separately gated creation of purchase receipts.
     if(table==='purchase_receipts'&&!columns.length&&!hasMarker.get('0102-purchase-receipts'))continue;
     const column=columns.find(c=>c.name==='invoice_no');
     if(column){
      if(column.type!=='TEXT'||column.notnull!==1||column.dflt_value!=="''"||column.pk!==0||column.hidden!==0)
       throw Error(table==='purchase_receipts'?'PURCHASE_RECEIPT_INVOICE_SCHEMA_MISMATCH':'INVENTORY_MOVEMENT_INVOICE_SCHEMA_MISMATCH');
      executable='';
     }
    }
    if(migration.id==='0118-bom-revision-source-columns')for(const [table,name] of [['bom_revisions','bom_name'],['bom_lines','catalog_item_id']]){
     const column=database.prepare(`PRAGMA table_info(${table})`).all().find(c=>c.name===name);
     if(column){
      if(column.type!=='TEXT'||column.notnull!==1||column.dflt_value!=="''"||column.pk!==0)throw Error('BOM_SOURCE_COLUMNS_SCHEMA_MISMATCH');
      executable=executable.replace(new RegExp(`ALTER TABLE ${table} ADD COLUMN ${name}[^;]+;`),'');
     }
    }
    if(migration.id==='0121-api-v1-scopes')for(const [name,defaultValue] of [['scopes',"'[]'"],['expires_at',"''"]]){
     const column=database.prepare('PRAGMA table_xinfo(api_access_tokens)').all().find(c=>c.name===name);
     if(column){
      if(column.type!=='TEXT'||column.notnull!==1||column.dflt_value!==defaultValue||column.pk!==0||column.hidden!==0)throw Error('API_V1_SCOPE_SCHEMA_MISMATCH');
      executable=executable.replace(new RegExp(`ALTER TABLE api_access_tokens ADD COLUMN ${name}[^;]+;`),'');
     }
    }
    if(migration.id==='0145-daily-report-reminder-structure'){
     const payrollColumns=database.prepare('PRAGMA table_info(payroll_entries)').all();
     const fine=payrollColumns.find(column=>column.name==='daily_report_fine');
     if(fine&&(fine.type.toUpperCase()!=='REAL'||fine.notnull!==1||fine.dflt_value!=='0'||fine.pk!==0))throw Error('DAILY_REPORT_FINE_SCHEMA_MISMATCH');
     if(payrollColumns.length&&!fine)
      database.exec('ALTER TABLE payroll_entries ADD COLUMN daily_report_fine REAL NOT NULL DEFAULT 0');
    }
    if(migration.id==='0146-chat-read-cursor'){
     const column=database.prepare('PRAGMA table_info(conversation_members)').all().find(row=>row.name==='last_read_message_id');
     if(column){if(column.type!=='TEXT'||column.notnull!==1||column.dflt_value!=="''")throw Error('CHAT_CURSOR_SCHEMA_MISMATCH');executable='';}
    }
    if(migration.id==='0152-injection-request-catalog-source'&&database.prepare('PRAGMA table_info(injection_material_requests)').all().some(row=>row.name==='requested_material_catalog_id')){
     verifyCatalogIdentityColumn(database,'injection_material_requests','requested_material_catalog_id','INJECTION_REQUEST_CATALOG_SCHEMA_MISMATCH');
     executable='';
    }
    if(rawTransferCatalog&&database.prepare('PRAGMA table_info(warehouse_transfers)').all().some(row=>row.name==='raw_parts_catalog_id')){
     verifyCatalogIdentityColumn(database,...rawTransferCatalog);
     executable='';
    }
    if(migration.id==='0174-qc-invoice-no'){
     for(const table of qcInvoiceTables){
      if(hasQcInvoiceColumn(database,table))executable=executable.replace(`ALTER TABLE ${table} ADD COLUMN invoice_no TEXT NOT NULL DEFAULT '';`,'');
     }
    }
    database.exec(executable);
    if(migration.id==='0174-qc-invoice-no')for(const table of qcInvoiceTables)hasQcInvoiceColumn(database,table,true);
    if(leaveSmsDefinitions)verifyAdditiveSchema(database,leaveSmsDefinitions,leaveSmsError);
    if(exitPermitsDefinitions)verifyAdditiveSchema(database,exitPermitsDefinitions,exitPermitsError);
    if(migration.id==='0152-injection-request-catalog-source')verifyCatalogIdentityColumn(database,'injection_material_requests','requested_material_catalog_id','INJECTION_REQUEST_CATALOG_SCHEMA_MISMATCH');
    if(rawTransferCatalog)verifyCatalogIdentityColumn(database,...rawTransferCatalog);
    if(reviewedDefinitions)verifyAdditiveSchema(database,reviewedDefinitions,reviewedRule.error);
    if(changeoverDefinitions)verifyAdditiveSchema(database,changeoverDefinitions,changeoverError);
    if(assistantDefinitions)verifyAdditiveSchema(database,assistantDefinitions,assistantError);
    if(documentDefinitions)verifyAdditiveSchema(database,documentDefinitions,documentError);
    if(goodsDefinitions)verifyAdditiveSchema(database,goodsDefinitions,goodsError);
     if(aliasDefinitions)verifyAdditiveSchema(database,aliasDefinitions,aliasError);
    if(migration.id==='0155-android-push-category-preferences'){
      const code='ANDROID_PUSH_CATEGORY_SCHEMA_MISMATCH';
      verifyAdditiveSchema(database,additiveDefinitions(contents[index],{android_push_category_preferences:'table'},code),code);
    }
    if(migration.id==='0154-android-push'){
      const code='ANDROID_PUSH_SCHEMA_MISMATCH';
      const definitions={android_push_devices:'table',android_push_events:'table',
        android_push_devices_user:'index',android_push_due:'index'};
      verifyAdditiveSchema(database,additiveDefinitions(contents[index],definitions,code),code);
    }
    if(supervisionDefinitions)verifyAdditiveSchema(database,supervisionDefinitions,supervisionError);
    if(preferenceDefinitions)verifyAdditiveSchema(database,preferenceDefinitions,preferenceError);
    if(hrAmendmentDefinitions)verifyAdditiveSchema(database,hrAmendmentDefinitions,hrAmendmentError);
    if(migration.id==='0153-org-chart-publications'){
      const code='ORG_CHART_PUBLICATIONS_SCHEMA_MISMATCH';
      verifyAdditiveSchema(database,additiveDefinitions(contents[index],{org_chart_publications:'table'},code),code);
    }
    if(migration.id==='0151-injection-softener-deliveries'){
      const code='INJECTION_SOFTENER_DELIVERIES_SCHEMA_MISMATCH';
      verifyAdditiveSchema(database,additiveDefinitions(contents[index],{injection_softener_deliveries:'table'},code),code);
    }
    if(migration.id==='0149-warehouse-catalog-assignments'){
      const code='WAREHOUSE_CATALOG_ASSIGNMENTS_SCHEMA_MISMATCH';
      verifyAdditiveSchema(database,additiveDefinitions(contents[index],{warehouse_catalog_assignments:'table'},code),code);
    }
    if(migration.id==='0150-injection-receipt-variances'){
      const code='INJECTION_RECEIPT_VARIANCE_SCHEMA_MISMATCH';
      verifyAdditiveSchema(database,additiveDefinitions(contents[index],{injection_receipt_variances:'table'},code),code);
    }
    if(migration.id==='0148-payroll-overtime-sources'){
      const code='PAYROLL_OVERTIME_SCHEMA_MISMATCH';
      verifyAdditiveSchema(database,additiveDefinitions(contents[index],{payroll_overtime_sources:'table'},code),code);
    }
    if(migration.id==='0147-attendance-personnel-aliases'){
      const code='ATTENDANCE_ALIAS_SCHEMA_MISMATCH';
      const objects={attendance_personnel_aliases:'table',idx_attendance_personnel_alias_target:'index'};
      verifyAdditiveSchema(database,additiveDefinitions(contents[index],objects,code),code);
    }
    if(migration.id==='0145-daily-report-reminder-structure')verifyReportReminderStructure(database);
    if(additive0420)verifyAdditiveSchema(database,additive0420,'RELEASE_0420_SCHEMA_MISMATCH');
    if(migration.id==='0134-injection-weight-standards')verifyInjectionWeightSchema(database,contents[index]);
    if(migration.id==='0121-api-v1-scopes')for(const [name,defaultValue] of [['scopes',"'[]'"],['expires_at',"''"]]){
     const column=database.prepare('PRAGMA table_xinfo(api_access_tokens)').all().find(c=>c.name===name);
     if(!column||column.type!=='TEXT'||column.notnull!==1||column.dflt_value!==defaultValue||column.pk!==0||column.hidden!==0)throw Error('API_V1_SCOPE_SCHEMA_MISMATCH');
    }
    if(migration.id==='0119-bom-pdf-replacement'&&!database.prepare("SELECT 1 FROM bom_pdf_replacement_runs WHERE id='owner-pdf-20261031' AND status='complete'").get())throw Error('BOM_PDF_PRODUCT_BASIS_REQUIRED');
    if(migration.id==='0109-session-management'&&database.prepare("PRAGMA index_info('idx_app_sessions_user_active')").all().map(c=>c.name).join(',')!=='user_id,revoked_at,expires_at')throw Error('SESSION_MANAGEMENT_SCHEMA_MISMATCH');
    if(migration.id==='0087-cleanroom-vahedi-custody'&&!database.prepare(`SELECT 1 FROM warehouses w JOIN factory_users u ON u.id=w.keeper_user_id
      WHERE w.code='WH-CLEAN' AND w.is_active=1 AND u.id='usr-vahedi' AND u.is_active=1
      AND EXISTS(SELECT 1 FROM user_permission_overrides o WHERE o.user_id=u.id AND o.view_id='transfer' AND o.can_view=1 AND o.can_approve=1)`).get())throw Error('RELEASE_CUSTODY_POSTCONDITION_FAILED');
    if(migration.id==='0120-injection-output-stock'&&!database.prepare(`SELECT 1 FROM warehouses i JOIN warehouses c ON c.code='WH-CLEAN' JOIN factory_users u ON u.id=c.keeper_user_id
      WHERE i.code='WH-INJECTION' AND i.is_active=1 AND c.is_active=1 AND i.keeper_user_id=c.keeper_user_id AND u.id='usr-vahedi' AND u.is_active=1
      AND NOT EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=i.id AND a.user_id='usr-arefnia' AND (a.can_view<>1 OR a.can_record<>0 OR a.can_edit<>0 OR a.can_approve<>0))
      AND (NOT EXISTS(SELECT 1 FROM factory_users WHERE id='usr-arefnia' AND is_active=1) OR (
        EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=i.id AND a.user_id='usr-arefnia' AND a.can_view=1)
        AND EXISTS(SELECT 1 FROM user_permission_overrides o WHERE o.user_id='usr-arefnia' AND o.view_id='warehouse' AND o.can_view=1 AND o.can_record=0 AND o.can_edit=0 AND o.can_approve=0)))`).get())throw Error('INJECTION_OUTPUT_CUSTODY_POSTCONDITION_FAILED');
    database.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(migration.id);
    completed.push(migration.id);
   }
   database.exec('COMMIT');
   applied.push(...completed);
  }catch(error){database.exec('ROLLBACK');throw error;}
 }
 return {applied};
}
function verifyReportReminderStructure(database){
 const columns=database.prepare('PRAGMA table_xinfo(daily_report_reminders)').all();
 const expected=['id','user_id','report_date','kind','status','attempted_at','finished_at','provider','reason'];
 if(columns.length!==expected.length||columns.some((column,index)=>
  column.name!==expected[index]||column.type.toUpperCase()!=='TEXT'||column.hidden!==0||
  column.pk!==(index===0?1:0)||column.notnull!==(index===0?0:1)||column.dflt_value!==(index>=6?"''":null)))
  throw Error('DAILY_REPORT_REMINDER_SCHEMA_MISMATCH');
 const indexes=database.prepare(`SELECT name FROM pragma_index_list('daily_report_reminders') WHERE "unique"=1 AND partial=0`);
 const keys=database.prepare('SELECT name FROM pragma_index_info(?) ORDER BY seqno');
 if(!indexes.all().some(({name})=>keys.all(name).map(column=>column.name).join(',')==='user_id,report_date,kind'))
  throw Error('DAILY_REPORT_REMINDER_SCHEMA_MISMATCH');
}

export async function applyAdditiveReleaseMigrations(database,{sqlDirectory}={}){
 return apply(database,releaseMigrations.filter(m=>m.mode==='additive'),sqlDirectory);
}
export async function applyPublisherReleaseMigrations(database,{sqlDirectory,environment,productionEnabled,backupVerified,migrations=releaseMigrations}={}){
 if(environment!=='liara-production')throw Error('RELEASE_MIGRATIONS_PRODUCTION_REQUIRED');
 if(productionEnabled!=='0')throw Error('RELEASE_MIGRATIONS_MAINTENANCE_REQUIRED');
 if(backupVerified!==true)throw Error('RELEASE_MIGRATIONS_VERIFIED_BACKUP_REQUIRED');
 return apply(database,migrations,sqlDirectory);
}
