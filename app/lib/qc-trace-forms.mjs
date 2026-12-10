import templates from '../data/qc-trace-form-fields.json' with {type:'json'};
import {currentHemoclipProduct} from './hemoclip-identities.mjs';

export const qcTraceTemplates=templates;

export function qcTraceTemplateForProduct(product){
 const code=String(product?.code||'').toUpperCase();
 
 let sheet='';
 if(/^BP[SD]-0?5$/.test(code))sheet='تروکار سایز 5';
 else if(/^BP[SD]-10$/.test(code))sheet='تروکار سایز 10';
 else if(/^BP[SD]-12$/.test(code))sheet='تروکار سایز 12';
 else if(/^HMC-(M|L|XL)$/.test(code)||currentHemoclipProduct(product))sheet='هموکلیپس';
 else if(code==='STP-60P')sheet='کارتریج استپلر';
 // Per the product owner's decision, this source sheet records whole-stapler
 // traceability. Forceps stays inactive until its exact product code is known.
 return templates.find(row=>row.sheet===sheet)||null;
}

export function validateQcTraceForm(template,values){
 if(!template||!values||typeof values!=='object'||Array.isArray(values))throw Error('فرم ردیابی معتبر نیست.');
 const allowed=new Set(template.fields.map(field=>field.column));
 if(Object.keys(values).some(column=>!allowed.has(column)))throw Error('ستون نامعتبر در فرم ردیابی ارسال شده است.');
 const clean={};
 for(const field of template.fields){
  const row=values[field.column]||{};
  if(typeof row!=='object'||Array.isArray(row))throw Error(`مقدار «${field.label}» معتبر نیست.`);
  const value=String(row.value??'').trim();
  const detail=String(row.detail??'').trim();
  const date=String(row.date??'').trim();
  if([value,detail,date].some(text=>text.length>500))throw Error(`مقدار «${field.label}» طولانی است.`);
  if(!field.detailLabel&&detail)throw Error(`جزئیات اضافی برای «${field.label}» معتبر نیست.`);
  if(!field.dateLabel&&date)throw Error(`تاریخ اضافی برای «${field.label}» معتبر نیست.`);
  clean[field.column]={value,detail,date};
 }
 for(const column of ['A','B','C','D'])if(!clean[column]?.value)throw Error(`«${template.fields.find(f=>f.column===column)?.label}» الزامی است.`);
 return clean;
}
