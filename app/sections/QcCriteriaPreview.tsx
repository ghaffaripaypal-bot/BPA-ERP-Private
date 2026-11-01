"use client";
import {SortableTable} from '../components/SortableTable';


type Criterion={id?:string;criterion:string;specification:string;unit?:string;methodTool?:string;checkFrequency?:string};
type Reference={key:string;label:string;source:{form:string;sheet:string};parameters:Criterion[]};
type Template={id:string;name:string;items:Criterion[]};

/** Preview contains no result inputs or mutation actions. Official status stays authoritative. */
export function QcCriteriaPreview({template,references,message}:{template:Template|null;references:Reference[];message:string}) {
 const table=(criteria:Criterion[])=><div className="responsive-table"><SortableTable><thead><tr><th>ردیف</th><th>مشخصه</th><th>محدوده / معیار پذیرش</th><th>واحد</th><th>روش / ابزار</th><th>تناوب کنترل</th></tr></thead><tbody>{criteria.map((item,index)=><tr key={item.id||index}><td data-label="ردیف">{(index+1).toLocaleString('fa-IR')}</td><td data-label="مشخصه">{item.criterion}</td><td data-label="محدوده / معیار پذیرش">{item.specification||'—'}</td><td data-label="واحد">{item.unit||'—'}</td><td data-label="روش / ابزار">{item.methodTool||'—'}</td><td data-label="تناوب کنترل">{item.checkFrequency||'—'}</td></tr>)}</tbody></SortableTable></div>;
 return <section className="qc-criteria-preview" aria-label="مشاهدهٔ پارامترهای QC">
  {template?<><h3>پارامترهای قالب رسمی · {template.name}</h3><p className="form-hint">نمایش معیارهای تأییدشده؛ این بخش نتیجهٔ بازرسی جدیدی ثبت نمی‌کند.</p>{table(template.items)}</>:<>
   <p role="status" className="form-hint">{message}</p>
   {references.map(reference=><section key={reference.key}><h3>پارامترهای مرجع · {reference.label}</h3><p className="form-hint">{reference.source.form} · {reference.source.sheet} · این مرجع برای این انتخاب هنوز قالب رسمیِ قابل ثبت نیست.</p>{table(reference.parameters)}</section>)}
   {!references.length&&<p className="muted">برای این انتخاب مرجع پارامتر مشخصی یافت نشد؛ معیار جدیدی ساخته نمی‌شود.</p>}
  </>}
 </section>;
}
