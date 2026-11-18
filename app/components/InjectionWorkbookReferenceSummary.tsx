'use client';
import type {InjectionWorkbookReference} from '../lib/injection-mold-workbook-reference.mjs';

const number=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:6});

export function InjectionWorkbookReferenceSummary({reference}:{reference:InjectionWorkbookReference}) {
 const quantities = [
  ['هر قطعه',reference.gramsPerPiece],
  ['راهگاه هر کویته',reference.runnerPerCavityGrams],
  ['راهگاه هر ضرب',reference.runnerGramsPerShot],
  ['وزن کل هر ضرب',reference.gramsPerShot],
 ] as const;
 return <span className="table-subline">
  مرجع فایل وزن قالب‌ها، ردیف {number.format(reference.sourceRow)} · قالب <bdi dir="ltr">{reference.moldCode}</bdi>
  {reference.cavities!==null&&<> · {number.format(reference.cavities)} کویته در مرجع</>}
  {quantities.map(([label,mass])=>mass===null?null:<span key={label}> · {label} {number.format(mass)} گرم</span>)}
  {reference.runnerConflict&&<> · راهگاه نیازمند تطبیق</>}
 </span>;
}
