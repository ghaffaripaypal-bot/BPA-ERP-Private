// Build a reviewable, repeatable data migration from the controlled Excel
// extraction. This script does not connect to Cloudflare or mutate D1.
import {writeFile} from 'node:fs/promises';
import sources from '../app/data/qc-source-templates.json' with {type:'json'};
import {qcSourceOperationName,qcSourceProductCodes} from '../app/lib/qc-entry.mjs';

const q=value=>value==null?'NULL':typeof value==='number'?String(value):`'${String(value).replaceAll("'","''")}'`;
const statements=[
 '-- Controlled FR-QC-02 sources; source label is a separate QC operation.',
 '-- Existing official templates are not changed. New templates remain Candidate',
 '-- until an authenticated QC approver signs each reference in the application.',
 '-- Apply after schema 0057, in one D1 import.',
];
let references=0,targets=0,criteria=0;
for(const source of sources){
 const operation=qcSourceOperationName(source);
 if(!operation)continue;
 if(source.importIssues?.length||!source.parameters?.length)throw Error(`Source ${source.key} is incomplete`);
 const productCodes=qcSourceProductCodes(source);
 if(!productCodes.length)throw Error(`No product for ${source.key}`);
 references++;
 for(const code of productCodes){
  const id=`QCT-SRC-${source.key}-${code}`;
  const provenance=`${source.source.archive} / ${source.source.file} / ${source.source.sheet} / SHA256 ${source.source.sha256}`;
  const layout=JSON.stringify({source:source.source,sampleMode:source.sampleMode,scrapFields:source.scrapFields||[]});
  const record=`SELECT p.id,p.name,p.family FROM products p WHERE p.code=${q(code)} AND p.is_active=1`;
  statements.push(`INSERT OR IGNORE INTO qc_templates (id,name,stage,product_pattern,module_pattern,source_type,product_id,product_family,layout_json,governance_status,erp_ready,created_by_user_id,created_by_name)
SELECT ${q(id)},${q(`${source.source.form} · ${source.moduleLabel}`)},'in_process',p.name,${q(operation)},'production',p.id,p.family,${q(layout)},'Candidate',0,'release:0.21.16','ورود سند مرجع در انتشار' FROM (${record}) p;`);
  for(const [index,item] of source.parameters.entries()){
   const itemId=`${id}:${index}`;
   statements.push(`INSERT OR IGNORE INTO qc_template_items (id,template_id,sort_order,category,criterion,specification,result_type,min_value,max_value,unit,method_tool,is_required)
SELECT ${[itemId,id,index,item.category,item.criterion,item.specification,item.resultType,item.minValue,item.maxValue,item.unit,item.methodTool,1].map(q).join(',')} WHERE EXISTS(SELECT 1 FROM qc_templates WHERE id=${q(id)} AND governance_status='Candidate');`);
   criteria++;
  }
  statements.push(`INSERT OR IGNORE INTO qc_template_versions (template_id,source_reference)
SELECT ${q(id)},${q(provenance)} WHERE EXISTS(SELECT 1 FROM qc_templates WHERE id=${q(id)});`);
  targets++;
 }
}
if(references!==40)throw Error(`Expected 40 references, got ${references}`);
const file=new URL('../drizzle/0058_qc_in_process_operations.sql',import.meta.url);
await writeFile(file,statements.join('\n')+'\n');
console.log(JSON.stringify({file:file.pathname,references,possibleProductTargets:targets,possibleCriteria:criteria}));
