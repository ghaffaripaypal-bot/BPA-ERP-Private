// Transitional bootstrap for an EMPTY staging database, sourced from current
// schema.ts and explicit legacy route DDL. D11 tracks the production migration.
export const stagingColumns = [
 ['factory_users','mobile','TEXT',"''"],['bom_lines','catalog_item_id','TEXT',"''"],
 ['bom_revisions','bom_name','TEXT',"''"],['injection_weekly_plans','replacement_target_count','INTEGER','0'],
 ['injection_weekly_plans','replacement_material_name','TEXT',"''"],['purchase_requests','approval_comment','TEXT',"''"],
 ['qc_inspections','part_name','TEXT',"''"],['qc_inspections','trace_reference','TEXT',"''"],
 ['conversation_messages','attachment_name','TEXT',"''"],['conversation_messages','attachment_type','TEXT',"''"],
 ['conversation_messages','attachment_data','TEXT',"''"],
 ['module_records','activity_type','TEXT',"'production'"],['module_records','activity_name','TEXT',"''"],
 ['production_orders','completed_date','TEXT',"''"],['production_orders','completed_by_name','TEXT',"''"],
 ['production_orders','closed_at','TEXT',"''"],
 ['purchase_requests','attachment_name','TEXT',"''"],['purchase_requests','attachment_type','TEXT',"''"],
 ['purchase_requests','attachment_data','TEXT',"''"],
];
export const columnSql=([table,column,type,value])=>`ALTER TABLE ${table} ADD COLUMN ${column} ${type} NOT NULL DEFAULT ${value}`;
export function completeStagingSchema(db) {
 const changed=[];
 for(const column of stagingColumns)if(!db.prepare(`PRAGMA table_info(${column[0]})`).all().some(c=>c.name===column[1])) {
  db.exec(columnSql(column));changed.push(`${column[0]}.${column[1]}`);
 }
 return changed;
}
