import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import {buildTehranMonthlyCardex} from './tehran-monthly-cardex.mjs';

// This server reader selects only report evidence. No operational API or lazy
// schema initializer is called. One SQL statement gives a coherent snapshot.
const sources={
 products:['products',['id','code','name']],
 revisions:['bom_revisions',['id','product_id','revision_no','status','bom_name','source_name','notes']],
 lines:['bom_lines',['id','bom_revision_id','section','item_name','item_code','catalog_item_id','quantity','unit','notes']],
 batches:['packaging_batches',['id','batch_no','source_release_id','source_workflow_record_id','product_name','bom_revision_id','bom_revision_no','packed_qty','packaging_date','status']],
 workflows:['workflow_records',['id','form_type','work_order_code','product_name','work_date','bom_revision_id','bom_revision_no','result','record_mode']],
 injections:['workflow_records',['id','form_type','work_date','total_count','accepted_count','scrap_count','result','injection_material_request_id'],"t.form_type='injection'"],
 modules:['module_records',['id','record_mode','work_order','product_name','module_name','healthy_count','scrap_count','scrap_details','work_date'],activeModuleRecordSql('t.id')],
 releases:['quality_releases',['id','source_type','source_record_id','item_name','quantity','status']],
 details:['record_operation_details',['record_id','details_json'],`t.record_type<>'module' OR ${activeModuleRecordSql('t.record_id')}`],
 orders:['production_orders',['id','order_code','product_name','bom_revision_id','bom_revision_no']],
 moduleOutputs:['workflow_module_outputs',['workflow_record_id','module_record_id','quantity']],
 readyAllocations:['assembly_ready_allocations',['workflow_id','module_id','quantity']],
 readyEvidence:['ready_packaging_evidence',['packaging_batch_id','product_code']],
 legacyPackingIds:['stapler_output_sources',['id'],activeModuleRecordSql('t.id')],
 routes:['assembly_record_routes',['record_id','version_id','entity_key']],
 entities:['assembly_flow_entities',['version_id','entity_key','kind']],
 materialRequests:['injection_material_requests',['id','material_item_id']],
 items:['inventory_items',['id','catalog_item_id','unit']],
 catalog:['inventory_catalog',['id','code','name','base_unit']],
 inspections:['qc_inspections',['id','stage','production_date','trace_reference','scrap_details']],
 inspectionLinks:['qc_product_report_inspections',['report_id','operation_name','revision','inspection_id']],
 recordRevisions:['production_record_revisions',['source_type','source_id','before_data']],
 waste:['production_waste_rows',['id','workflow_record_id','item_name','quantity','reason']],
};
export async function readTehranMonthlyCardex(db,scope,references=[]){
 const fields=Object.entries(sources).map(([key,[table,columns,where='1']])=>
  `'${key}',json((SELECT json_group_array(json_object(${columns.map(column=>`'${column}',t.${column}`).join(',')})) FROM ${table} t WHERE ${where}))`);
 const snapshot=await db.prepare(`SELECT json_object(${fields.join(',')}) AS payload`).first();
 if(typeof snapshot?.payload!=='string')throw Error('TEHRAN_REPORT_INCOMPLETE');
 const data=JSON.parse(snapshot.payload);
 for(const key of Object.keys(sources))if(!Array.isArray(data[key]))throw Error('TEHRAN_REPORT_INCOMPLETE');
 return buildTehranMonthlyCardex(data,scope,references);
}
