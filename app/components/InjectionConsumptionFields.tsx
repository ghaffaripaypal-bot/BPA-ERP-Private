"use client";
import {useState} from 'react';
import {useDraftState} from './FormDraft';
import {InjectionWorkbookReferenceSummary} from './InjectionWorkbookReferenceSummary';
import type {InjectionWorkbookReference} from '../lib/injection-mold-workbook-reference.mjs';
import {NumericInput} from './NumericInput';
import {injectionConsumption} from '../lib/injection-consumption.mjs';
type Basis={version:1;pieceWeightGrams:number|string;cavities:number|string;shots:number|string;runnerScrapKg?:number;clumpKg?:number};
export function InjectionConsumptionFields({totalCount,acceptedCount,scrapCount,maxKg,initial,syncUntouchedInitial=false,onTotal,draftScope="",workbookReference}:{totalCount:number;acceptedCount:number;scrapCount:number;maxKg?:number;initial?:Basis;syncUntouchedInitial?:boolean;draftScope?:string;onTotal?:(n:number)=>void;workbookReference?:InjectionWorkbookReference|null}){
 const [piece,setPiece]=useDraftState('', `injectionConsumption:${draftScope}:piece`, String(initial?.pieceWeightGrams??'')),[cavities,setCavities]=useDraftState('', `injectionConsumption:${draftScope}:cavities`, workbookReference?'':String(initial?.cavities??'')),[shots,setShots]=useDraftState('', `injectionConsumption:${draftScope}:shots`, String(initial?.shots??'')),[runners,setRunners]=useDraftState('', `injectionConsumption:${draftScope}:runners`, String((initial?.runnerScrapKg??0)*1000)),[purge,setPurge]=useDraftState('', `injectionConsumption:${draftScope}:purge`, String((initial?.clumpKg??0)*1000));
 const [edited,setEdited]=useDraftState('', `injectionConsumption:${draftScope}:edited`, {piece:false,runners:false,cavities:false});
 const [confirmedCavities,setConfirmedCavities]=useState('');
 const suggesting=Boolean(syncUntouchedInitial&&workbookReference&&initial?.cavities&&!cavities&&!edited.cavities);
 const cavityValue=suggesting?String(initial?.cavities):cavities;
 const suggestionKey=JSON.stringify([workbookReference?.partCode,workbookReference?.moldCode,cavityValue]);
 const needsConfirmation=suggesting&&confirmedCavities!==suggestionKey;
 const activeCavities=needsConfirmation?'':cavityValue;
 const pieceValue=syncUntouchedInitial&&!edited.piece?String(initial?.pieceWeightGrams??''):piece;
 const runnerValue=syncUntouchedInitial&&!edited.runners?String((initial?.runnerScrapKg??0)*1000):runners;
 const basis={version:1,pieceWeightGrams:pieceValue,cavities:activeCavities,shots,runnerScrapKg:Number(runnerValue)/1000,clumpKg:Number(purge)/1000};
 let result:ReturnType<typeof injectionConsumption>=null,error='';
 if(pieceValue&&activeCavities&&shots)try{result=injectionConsumption(basis,{totalCount,acceptedCount,scrapCount});if(maxKg!==undefined&&result&&result.materialKg>maxKg+1e-9)error='مصرف محاسبه‌شده از ماندهٔ مواد تحویل‌شده بیشتر است.';}catch(e){error=e instanceof Error?e.message:'مبنای مصرف معتبر نیست.';}
 const updateShots=(c:string,s:string)=>{const n=Number(c)*Number(s);if(c&&s&&Number.isSafeInteger(n)&&n>0&&n<=1e9)onTotal?.(n);};
 const grams=(n:number|undefined)=>n===undefined?'—':(n*1000).toLocaleString('fa-IR',{maximumFractionDigits:6});
 return <section aria-label="محاسبهٔ مصرف مواد تزریق"><h3>مصرف مواد بر اساس تولید واقعی</h3><p className="form-hint">کویتهٔ فعالِ همین قطعه × تعداد ضرب = تعداد کل. تعداد سالم و معیوب را جدا وارد کنید.</p><div className="fields three">
 <label>وزن یک قطعه (گرم)<NumericInput aria-label="وزن یک قطعه (گرم)" type="number" inputMode="decimal" min="0.000001" step="any" required value={pieceValue} onChange={e=>{setPiece(e.target.value);setEdited(previous=>({...previous,piece:true}));}}/></label>
 <label>کویتهٔ فعال<NumericInput aria-label="کویتهٔ فعال" type="number" inputMode="numeric" min="1" step="1" required value={cavityValue} onChange={e=>{setCavities(e.target.value);setEdited(previous=>({...previous,cavities:true}));updateShots(e.target.value,shots);}}/></label>
 <label>تعداد ضرب<NumericInput aria-label="تعداد ضرب" type="number" inputMode="numeric" min="1" step="1" required value={shots} onChange={e=>{setShots(e.target.value);updateShots(activeCavities,e.target.value);}}/></label>
 <label>راهگاه (گرم)<NumericInput aria-label="راهگاه (گرم)" type="number" inputMode="decimal" min="0" step="0.001" required value={runnerValue} onChange={e=>{setRunners(e.target.value);setEdited(previous=>({...previous,runners:true}));}}/></label>
 <label>کلوخه و دورریز اضافه (گرم)<NumericInput aria-label="کلوخه و دورریز اضافه (گرم)" type="number" inputMode="decimal" min="0" step="0.001" required value={purge} onChange={e=>setPurge(e.target.value)}/></label>
 <label>مصرف کل ماده (گرم)<input aria-label="مصرف کل ماده (گرم)" readOnly value={grams(result?.materialKg)}/></label>
 </div>
 {suggesting&&<label className="form-hint"><input type="checkbox" required checked={!needsConfirmation} onChange={e=>{setConfirmedCavities(e.target.checked?suggestionKey:'');if(e.target.checked)updateShots(cavityValue,shots);}}/> تعداد کویتهٔ فعال این نوبت را بررسی و تأیید کردم</label>}
 {workbookReference&&<p className="form-hint"><InjectionWorkbookReferenceSummary reference={workbookReference}/></p>}
 <p className="form-hint">وزن قطعات: {grams(result?.partsKg)} گرم؛ سهم قطعات معیوب: {grams(result?.rejectMassKg)} گرم، داخل همین وزن است. مواد برگشتی و پلی‌استایرن جدا ثبت می‌شوند.</p>
 {error&&<p role="alert" className="form-error">{error}</p>}<input type="hidden" name="injectionConsumption" value={JSON.stringify(basis)}/><input type="hidden" name="materialKg" value={result?.materialKg??''}/>
 </section>;
}
