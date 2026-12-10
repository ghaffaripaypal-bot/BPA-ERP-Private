import {parseIntegerInput} from './integer-input.mjs';
import {normalizeModuleText} from './module-context.mjs';
import {STAPLER_STAGES,STAPLER_RECORD_ONLY_OPERATIONS} from './stapler-pilot.mjs';
import {incomingQcScope,incomingSourceIsExempt} from './qc-incoming-policy.mjs';
import {qcPartCode,qcChangedPartStage,qcPartStageVersions} from './qc-workspace.mjs';
import {currentHemoclipProduct} from './hemoclip-identities.mjs';
export const qcCount=value=>{const p=parseIntegerInput(value,0);return p.valid&&!p.empty?p.value:null;};
export function resizeQcTotal(visits,value){
 const total=qcCount(value);if(total==null)return visits;
 const before=visits.slice(0,-1).reduce((sum,v)=>sum+Number(v.sampleSize||0),0);
 // Preserve previous visits; never silently redistribute their recorded samples.
 return total>=before?visits.map((v,i)=>i===visits.length-1?{...v,sampleSize:total-before}:v):visits;
}
export function qcWorkKind(name){
 const key=normalizeModuleText(name);const stage=STAPLER_STAGES.find(s=>normalizeModuleText(s.name)===key);
 return stage?(stage.output?'module':'operation'):key.startsWith(normalizeModuleText('QC ·'))||[...STAPLER_RECORD_ONLY_OPERATIONS,'QC کلیپس','پرس کلیپس','نصب لیبل محصول'].some(n=>normalizeModuleText(n)===key)?'operation':'module';
}
// The eleven already controlled stapler references keep their existing station
// names. Other FR-QC-02 rows are separate QC operations, never BOM modules.
const existingStaplerSourceKeys=new Set([
 'acc6040276c65e470ede','578f1c8466db91cfc506','5735dcf234b45bb029ce',
 '934b3a6a85c79eea0077','0a351b93b6e616e2ee32','647318310d9b0d608080',
 'f4e5c72c300c13e097d6','4ad5155ce1aeaff9675e','2427067964ab2a2c5f96',
 '21a06512e041d14c7395','2518709bc11944ad39b3',
]);
export function qcSourceOperationName(source){
 if(source.stage!=='in_process'||existingStaplerSourceKeys.has(source.key))return '';
 const label=String(source.moduleLabel||'').trim();
 const suffix=label.replace(/^ماژول\s*\d+\s*/,'').trim();
 const title=!suffix||/^سایز\s*\d/.test(suffix)?label:suffix;
 return `QC · ${title||source.moduleLabel}`;
}
export function qcSourceProductCodes(source){
 const code=String(source.entityCode||'');
 if(code==='60P')return ['STP-60P'];
 if(/^HPA-(M|L|XL)$/.test(code))return [code.replace('HPA-','HMC-')];
 const size=code.match(/^BP\(S\/D\)-(05|10|12)$/)?.[1];
 return size?[`BPS-${size}`,`BPD-${size}`,...(size==='05'?['BPS-5','BPD-5']:[])]:[];
}
export function qcSourceMatchesProduct(source,product){
 const clip=currentHemoclipProduct(product);
 return qcSourceProductCodes(source).includes(product.code)||Boolean(clip&&clip.finalCode===source.entityCode);
}
export function qcProductionChoices(products,modules,sources=[]){
 const rows=modules.filter(m=>!['مواد اولیه','موارد مصرفی','مصرفی','پلیمر','تزریق'].includes(normalizeModuleText(m.moduleName)));
 for(const p of products){
  const extras=p.code==='STP-60P'?STAPLER_STAGES.map(s=>s.name):p.family==='هموکلیپس'?['QC کلیپس','پرس کلیپس','نصب لیبل محصول']:p.family==='تروکار'?['نصب لیبل محصول']:[];
  for(const name of extras)if(!rows.some(r=>r.productId===p.id&&normalizeModuleText(r.moduleName)===normalizeModuleText(name)))rows.push({productId:p.id,productName:p.name,productFamily:p.family,moduleName:name});
  for(const source of sources){
   const name=qcSourceOperationName(source);
   if(name&&qcSourceMatchesProduct(source,p)&&!rows.some(r=>r.productId===p.id&&normalizeModuleText(r.moduleName)===normalizeModuleText(name)))rows.push({productId:p.id,productName:p.name,productFamily:p.family,moduleName:name});
  }
 }
 return rows.map(r=>({...r,workKind:qcWorkKind(r.moduleName)}));
}
const referenceCode=c=>String(c).toUpperCase().replace(/^STP-/,'').replace(/^HMC-/,'HPA-').replace(/^(BP[SD]-)0+(\d)/,'$1$2');
export function qcReferences(sources,stage,part,product,moduleName=''){
 const options=sources.filter(s=>s.stage===stage&&!s.importIssues?.length&&(part?qcPartCode(s.entityCode)===qcPartCode(part.code):product&&(
  /^HPA-(M|L|XL)$/.test(product.code)?qcSourceMatchesProduct(s,product):
  referenceCode(s.entityCode)===referenceCode(product.code)||stage==='in_process'&&qcSourceMatchesProduct(s,product))));
 if(stage!=='in_process')return options;
 const title=v=>normalizeModuleText(v).replace(/^ماژول\s*\d+\s*/,'').trim();
 // Explicit title equivalences verified against source station descriptions.
 const aliases={'کنترل کیفی ربات پوشر':'QC پوشر','ربات سوزن و کنترل کیفی':'ربات سوزن','تست فایر':'QC فایر','پرچ نهایی و هولدر فک فلزی':'پرچ نهایی هولدر و فک فلزی'};
 const canonical=v=>title(aliases[title(v)] || v);
 return options.filter(s=>qcSourceOperationName(s)===moduleName||(canonical(s.moduleLabel)===canonical(moduleName)&&title(moduleName)));
}
export function qcPartChoices(catalog,templates,sources,stage,policies=[],links=[]){
 const target=stage==='imported'?'incoming':stage;
 // Keep source-coded parts visible even while their QC reference needs review.
 // Registration still requires one approved template for the selected item.
 const codes=new Set(sources.filter(s=>s.stage===stage&&s.entityCode).map(s=>qcPartCode(s.entityCode)));
 const ids=new Set(templates.filter(t=>t.stage===target&&!qcChangedPartStage(t)&&(stage==='imported'?t.sourceType==='imported':t.sourceType!=='imported')).map(t=>t.catalogItemId));
 const placements=qcPartStageVersions(templates);
 const rows=catalog.filter(p=>{
  if(stage==='incoming')return incomingQcScope(p,templates,sources,policies).status==='required';
  const placement=placements.get(p.id);
  if(placement && ['imported','injection'].includes(stage))return placement.length===1 && qcChangedPartStage(placement[0])===stage;
  return codes.has(qcPartCode(p.code))||ids.has(p.id);
 });
 if(['incoming','injection','imported'].includes(stage))for(const source of sources.filter(s=>s.stage===stage&&s.key&&(stage!=='incoming'||!incomingSourceIsExempt(s,catalog,policies,links))&&(s.importIssues?.length||!catalog.some(row=>qcPartCode(row.code)===qcPartCode(s.entityCode)))))
  rows.push({id:`source:${source.key}`,code:source.entityCode||'بی‌کد',name:`${source.label} · مرجع ${source.key.slice(0,8)}`,sourceKey:source.key,sourceIssues:source.importIssues});
 return rows;
}
export function qcUnmatchedPartSources(catalog,sources,stage){
 const codes=new Set(catalog.map(p=>qcPartCode(p.code)));
 return sources.filter(s=>s.stage===stage&&(!s.entityCode||!codes.has(qcPartCode(s.entityCode))));
}
export function qcAssemblyCriteria(items){
 return items.filter(item=>/مونتاژ|جاگذاری|عملکرد|حرکت|قفل|فیت|گیر/i.test(`${item.category||''} ${item.criterion||''} ${item.specification||''}`));
}
