/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
"use client";
import {DraftForm} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
import {NumericInput} from '../NumericInput';
import {formatBusinessDate,formatLocalNumber,inputNumber} from '../../lib/locale-format.mjs';
import {exactQuantityDifference} from '../../lib/purchase-receipts.mjs';
import {injectionRequestColor,injectionRequestedColorGrams,migrateInjectionColorDraft} from '../../lib/injection-request-color.mjs';
import {InjectionMaterialDeliveryDialog} from "../../components/InjectionMaterialDeliveryDialog";
import {InjectionMaterialRequestNotes} from "../../components/InjectionMaterialRequestNotes";
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {readableError} from "../../lib/ui-feedback.mjs";
import { operationFetch } from "../../lib/operation-request.mjs";
import { payloadHash } from "../../lib/operation-payload.mjs";
import { isInjectionMassUnit } from "../../lib/injection-material-delivery.mjs";
import { OperationRecovery } from "../../components/OperationRecovery";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";










import type {AssignedInjectionMaterial,FactoryUser,InjectionMaterial,InjectionMaterialRequest} from './WorkspaceTypes';
import {useActionDialog,formatNumber,toJalaliString,normalizeJalaliDate,JalaliDatePicker} from "./WorkspaceShared";
import {useMasterDefinitions,moldOptions,colorOptions} from './WorkspacePrivate';


type InjectionMaterialRequestsProps = {
  currentUser: FactoryUser;
  compact?: boolean;
  onUpdated?: (requests: InjectionMaterialRequest[]) => void;
};

export function InjectionMaterialRequestsPanel(props: InjectionMaterialRequestsProps) {
  return <InjectionMaterialRequestsForUser key={props.currentUser.id} {...props} />;
}

type InjectionReturnDeclaration={id:string;workDate:string;materialName:string;reportedBy:string;catalogItemId:string|null;kg:number;requiresUnknownLot?:boolean};

function materialRequestPayload(form:FormData,editingRow?:InjectionMaterialRequest){
  const material=String(form.get('materialItemId')||'');
  const catalogOnly=material.startsWith('catalog:');
  return {
    ...(editingRow?{action:'edit-request',id:editingRow.id,requestRevision:editingRow.requestRevision}:{action:'create'}),
    programRowId:form.get('programRowId'),
    requestDate:form.get('requestDate'),
    machineCode:form.get('machineCode'),
    moldCode:form.get('moldCode'),
    ...(catalogOnly?{materialCatalogId:material.slice('catalog:'.length)}:{materialItemId:material}),
    requestedKg:form.get('requestedKg'),
    colorType:form.get('colorType'),
    colorName:form.get('colorName'),
    colorCode:form.get('colorCode'),
    colorWeightGrams:form.get('colorWeightGrams'),
    softenerWeightGrams:form.get('softenerWeightGrams'),
    dryingTemperature:form.get('dryingTemperature'),
    dryingDurationHours:form.get('dryingDurationHours'),
    notes:form.get('notes'),
  };
}

function InjectionReturnForm({row,requests,saving,onSubmit}:{
  row:InjectionReturnDeclaration;
  requests:InjectionMaterialRequest[];
  saving:boolean;
  onSubmit:(event:FormEvent<HTMLFormElement>,row:InjectionReturnDeclaration)=>void;
}){
  const headingId=useId();
  const weightId=useId();
  const [actualKg,setActualKg]=useState(row.kg);
  const [chooseUnknownLot,setChooseUnknownLot]=useState(false);
  const unknownLot=Boolean(row.requiresUnknownLot||chooseUnknownLot);
  const [verified,setVerified]=useState(false);
  const validWeight=Number.isFinite(actualKg)&&actualKg>0&&actualKg<=1e9;
  const correction=validWeight&&actualKg!==row.kg;
  const candidates=validWeight&&!unknownLot?requests.flatMap(source=>{
    if(source.returnOriginId||!row.catalogItemId||source.materialCatalogItemId!==row.catalogItemId||source.materialWarehouseValid!==1||
      source.deliveryOriginalKg==null||!['delivered','in_use'].includes(source.status)||
      !Number.isFinite(source.deliveredKg)||!Number.isFinite(source.consumedKg))return [];
    const remainingKg=Number(exactQuantityDifference(source.deliveredKg,source.consumedKg));
    return remainingKg>=actualKg?[{source,remainingKg}]:[];
  }):[];
  const canVerify=validWeight&&(unknownLot?Boolean(row.catalogItemId):candidates.length>0);
  return <DraftForm draftId={`injection:material-return:${row.id}`} className="injection-return-card" aria-labelledby={headingId} onSubmit={event=>onSubmit(event,row)}>
    <header className="injection-return-identity">
      <h5 id={headingId}><bdi>{row.materialName}</bdi></h5>
      <p>گزارش <bdi>{normalizeJalaliDate(row.workDate)}</bdi> · <bdi>{row.reportedBy}</bdi></p>
    </header>
    <fieldset className="injection-return-fields" disabled={saving}>
      <div className="injection-return-weights">
        <p>وزن اعلام‌شده: <strong>{formatLocalNumber(row.kg)} کیلوگرم</strong></p>
        <label className="injection-return-field" htmlFor={weightId}>وزن واقعی برگشت (کیلوگرم)
          <NumericInput id={weightId} name="returnedKg" defaultValue={row.kg} required step="any" min={0} max={1e9}
            onChange={event=>{setActualKg(inputNumber(event.currentTarget.value));setVerified(false);}}/>
        </label>
      </div>
      {row.requiresUnknownLot?<p className="form-hint">تحویل این گزارش از برگشتی بدون Lot بوده است.</p>:
        <label className="injection-return-check">
          <input type="checkbox" name="unknownLot" checked={unknownLot} onChange={event=>{setChooseUnknownLot(event.currentTarget.checked);setVerified(false);}}/>
          <span>برگشت تجمیعی با Lot نامشخص</span>
        </label>}
      {unknownLot&&<p className="form-hint">مواد با Lot نامشخص به موجودی مواد اولیه اضافه می‌شوند. کسر از تحویل‌های پیشین صرفاً تسویهٔ دفتری است.</p>}
      {correction&&<label className="injection-return-field">علت اختلاف وزن<textarea name="correctionReason" required maxLength={1000}/></label>}
      {candidates.length>0&&
        <label className="injection-return-field">اصل سند تحویل و Lot<select name="materialRequestId" required defaultValue="" onChange={()=>setVerified(false)}>
          <option value="">سند و Lot واقعی را انتخاب کنید</option>
          {candidates.map(({source,remainingKg})=><option key={source.id} value={source.id}>{source.requestNo} · {source.materialLot||'Lot ثبت نشده'} · مانده {formatLocalNumber(remainingKg)} کیلوگرم</option>)}
        </select></label>}
      {canVerify&&<div className="injection-return-confirmation">
        <label className="injection-return-check">
          <input type="checkbox" name="verified" data-no-draft required checked={verified} onChange={event=>setVerified(event.currentTarget.checked)}/>
          <span>{unknownLot?'وزن و مادهٔ برگشتی را بررسی کردم؛ Lot نامشخص است.':'وزن برگشتی و سند تحویل را بررسی کردم.'}</span>
        </label>
        <button className="primary" type="submit">تأیید برگشت به مواد اولیه</button>
      </div>}
      {!canVerify&&<p className="form-hint injection-return-warning" role="status">{!validWeight?'وزن واقعی مثبت وارد کنید.':unknownLot?'شناسنامهٔ فعال ماده برای برگشت پیدا نشد.':'سند تحویل دارای مانده و هویت معتبر برای این وزن پیدا نشد.'}</p>}
    </fieldset>
  </DraftForm>;
}

function InjectionMaterialRequestsForUser({currentUser,compact=false,onUpdated}: InjectionMaterialRequestsProps) {
  const { openDialog, dialogNode } = useActionDialog();
  const { active: activeDefinitions } = useMasterDefinitions();
  const machineDefinitions = activeDefinitions("machine");
  const moldDefinitions = activeDefinitions("mold");
  const colorDefinitions = activeDefinitions("color");
  const [requests, setRequests] = useState<InjectionMaterialRequest[]>([]);
  const [returnDeclarations,setReturnDeclarations]=useState<InjectionReturnDeclaration[]>([]);
  const [returnNotice,setReturnNotice]=useState('');
  const [materials, setMaterials] = useState<InjectionMaterial[]>([]);
  const [assignedMaterials,setAssignedMaterials]=useState<AssignedInjectionMaterial[]>([]);
  const selectableStock=materials.filter(item=>Number(item.currentQty)>0&&isInjectionMassUnit(item.unit));
  const physicalCatalogIds=new Set(selectableStock.filter(item=>item.lotNumber&&item.code&&item.unit===item.catalogUnit).map(item=>item.catalogItemId));
  const onlyCatalog=assignedMaterials.filter(item=>!physicalCatalogIds.has(item.id));
  const [programOptions,setProgramOptions]=useState<any[]>([]);
  const [authority,setAuthority]=useState<{userId:string;canCreate:boolean;canApprove:boolean;canReturn:boolean;canVoid?:boolean}|null>(null);
  const [deliveryRow,setDeliveryRow]=useState<InjectionMaterialRequest|null>(null);
  const [editingRow,setEditingRow]=useState<InjectionMaterialRequest|null>(null);
  const editHeading=useRef<HTMLHeadingElement>(null);
  const newRequestForm=useRef<HTMLFormElement>(null);
  const [correctionNotice,setCorrectionNotice]=useState('');
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [colorWeights, setColorWeights] = useState({requestedKg:'', colorWeightGrams:''});
  const [editColorWeights,setEditColorWeights]=useState({requestedKg:'',colorWeightGrams:''});
  const canCreate=authority?.userId===currentUser.id&&authority.canCreate;
  const canWarehouse=authority?.userId===currentUser.id&&authority.canApprove;
  const canReturn=authority?.userId===currentUser.id&&authority.canReturn;
  const machineChoices=machineDefinitions.length?machineDefinitions.map(row=>row.name):["60 تن","120-1","120-2"];
  const moldChoices=moldDefinitions.length?moldDefinitions.map(row=>[row.code,row.name] as const):moldOptions;
  const colorChoices=colorDefinitions.length?colorDefinitions.map(row=>row.name):colorOptions;
  const load = useCallback(async () => {
    const response = await fetch("/api/injection-material-requests", {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      requests?: InjectionMaterialRequest[];
      capabilities?: {canCreate:boolean;canApprove:boolean;canReturn:boolean;canVoid?:boolean};
      programOptions?:any[];
      materials?: InjectionMaterial[];
      assignedMaterials?: AssignedInjectionMaterial[];
      returnDeclarations?:InjectionReturnDeclaration[];
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "دریافت درخواست مواد انجام نشد.");
      return;
    }
    setRequests(data.requests || []);
    setReturnDeclarations(data.returnDeclarations||[]);
    setAuthority(data.capabilities?{...data.capabilities,userId:currentUser.id}:null);
    setMaterials(data.materials || []);
    setAssignedMaterials(data.assignedMaterials || []);
    setProgramOptions(data.programOptions||[]);
    onUpdated?.(data.requests || []);
  }, [currentUser.id,onUpdated]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(()=>{
    if(editingRow)editHeading.current?.focus();
  },[editingRow]);
  const beginEditing=(row:InjectionMaterialRequest)=>{
    const grams=injectionRequestedColorGrams(row.colorWeightKg,row.colorPercent);
    setError('');
    setCorrectionNotice('');
    setEditColorWeights({requestedKg:String(row.requestedKg),colorWeightGrams:grams===null?'':String(grams)});
    setEditingRow(row);
  };
  const closeEditing=()=>{
    setEditingRow(null);
    setError('');
  };
  const submit = async (event: FormEvent<HTMLFormElement>, editingRow?:InjectionMaterialRequest) => {
    event.preventDefault();
    if(saving||!canCreate)return;
    const formElement = event.currentTarget;
    setSaving(true);
    setError("");
    try {
      const init = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(materialRequestPayload(new FormData(formElement),editingRow)),
      };
      const response=editingRow?await fetch('/api/injection-material-requests',init)
        :await operationFetch('/api/injection-material-requests',init,currentUser.id);
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ثبت درخواست مواد انجام نشد.");
      markFormCommitted(formElement);formElement.reset();
      if(editingRow){
        setCorrectionNotice(`درخواست ${editingRow.requestNo} اصلاح شد.`);
        closeEditing();
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ثبت درخواست مواد انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const cancelRequest=async(row:InjectionMaterialRequest)=>{
    const values=await openDialog({draftId:'injection:cancel-request:'+row.id,title:'لغو درخواست مواد',
      description:`درخواست ${row.requestNo} از صف تأیید خارج می‌شود و در سابقه می‌ماند.`,
      confirmLabel:'لغو درخواست',fields:[{name:'reason',label:'علت لغو',type:'textarea',required:true}]});
    if(!values)return;
    setSaving(true);
    setError('');
    setCorrectionNotice('');
    try{
      const response=await fetch('/api/injection-material-requests',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'cancel-request',id:row.id,requestRevision:row.requestRevision,reason:values.reason})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'لغو درخواست انجام نشد.');
      markFormCommitted(values);
      if(editingRow?.id===row.id)closeEditing();
      setCorrectionNotice(`درخواست ${row.requestNo} لغو شد.`);
      await load();
    }catch(error){setError(error instanceof Error?error.message:'لغو درخواست انجام نشد.');}
    finally{setSaving(false);}
  };
  const voidDelivery=async(row:InjectionMaterialRequest)=>{
    const values=await openDialog({draftId:"injection:void-delivery:"+row.id,title:"ابطال تحویل اشتباه",
      description:"اگر هیچ قلمی تحویل نشده، ابطال همهٔ خروج‌های این حواله را به همان ردیف‌های انبار برمی‌گرداند. "+row.requestNo,
      confirmLabel:"تأیید ابطال تحویل",fields:[{name:"reason",label:"علت ابطال",type:"textarea",required:true}]});
    if(!values)return;
    setError("");setSaving(true);
    try{
      const response=await fetch("/api/injection-material-requests",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"void-delivery",id:row.id,reason:values.reason})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||"ابطال تحویل انجام نشد.");
      markFormCommitted(values);await load();
    }catch(error){setError(error instanceof Error?error.message:"ابطال تحویل انجام نشد.");}finally{setSaving(false);}
  };
  const settleUndelivered=async(row:InjectionMaterialRequest)=>{
    const values=await openDialog({draftId:'injection:settle-undelivered:'+row.id,title:'صرف‌نظر از مقدار تحویل‌نشده',
      description:`درخواست ${row.requestNo}، ${formatLocalNumber(row.undeliveredKg||0)} کیلوگرم تحویل‌نشده. ثبت این تصمیم موجودی را تغییر نمی‌دهد.`,
      confirmLabel:'ثبت صرف‌نظر',fields:[{name:'reason',label:'علت صرف‌نظر',type:'textarea',required:true}]});
    if(!values)return;
    setSaving(true);setError('');setCorrectionNotice('');
    try{
      const response=await fetch('/api/injection-material-requests',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'settle-undelivered',id:row.id,undeliveredKg:row.undeliveredKg,reason:values.reason})});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'تعیین تکلیف مواد انجام نشد.');
      markFormCommitted(values);
      setCorrectionNotice(`صرف‌نظر از مقدار تحویل‌نشدهٔ درخواست ${row.requestNo} ثبت شد.`);
      await load();
    }catch(error){setError(error instanceof Error?error.message:'تعیین تکلیف مواد انجام نشد.');}
    finally{setSaving(false);}
  };
  const act = async (row: InjectionMaterialRequest, action: "approve" | "deliver" | "return-remainder") => {
    if(action==="deliver"){setDeliveryRow(row);return;}
    let dialogValues:Record<string,string>|null=null;
    const remainder=Number(exactQuantityDifference(row.deliveredKg,row.consumedKg));
    if(action==='approve'){
      const requestedGrams=injectionRequestedColorGrams(row.colorWeightKg,row.colorPercent);
      dialogValues=await openDialog({
        draftId:`injection:material-request:${action}:${row.id}`,
        title:"تأیید وزن درخواست مواد",
        description:`${row.materialName} · Lot ${row.materialLot || "—"} · وزن رنگ درخواستی: ${requestedGrams===null?'ثبت نشده':`${formatLocalNumber(requestedGrams)} گرم`}`,
        details:<InjectionMaterialRequestNotes notes={row.notes}/>,
        confirmLabel:"تأیید وزن",
        fields:[{name:"weight",label:"وزن (کیلوگرم)",type:"number",min:0.001,step:0.001,value:row.requestedKg,required:true}],
      });
      if(!dialogValues)return;
      if(!Number.isFinite(Number(dialogValues.weight))||Number(dialogValues.weight)<=0){
        setError("وزن باید عددی بزرگ‌تر از صفر باشد.");return;
      }
    }
    setSaving(true);setError("");
    try{
      const options={
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(action==='approve'?{action,id:row.id,requestRevision:row.requestRevision,approvedKg:Number(dialogValues?.weight)}
          :{action,id:row.id,returnedKg:remainder}),
      };
      const response=action==='return-remainder'?await operationFetch('/api/injection-material-requests',options,currentUser.id)
        :await fetch('/api/injection-material-requests',options);
      const data=await response.json();
      if(!response.ok)throw Error(data.error||"عملیات درخواست مواد انجام نشد.");
      markFormCommitted(dialogValues);
      await load();
    }catch(error){setError(error instanceof Error?error.message:"عملیات درخواست مواد انجام نشد.");}
    finally{setSaving(false);}
  };
  const confirmReturn=async(event:FormEvent<HTMLFormElement>,row:InjectionReturnDeclaration)=>{
    event.preventDefault();
    if(saving||!canWarehouse)return;
    const formElement=event.currentTarget;
    const form=new FormData(formElement);
    const unknownLot=row.requiresUnknownLot||form.has('unknownLot');
    const materialRequestId=String(form.get('materialRequestId')||'');
    const returnedKg=inputNumber(form.get('returnedKg'));
    const correctionReason=String(form.get('correctionReason')||'').trim();
    if((!unknownLot&&!materialRequestId)||!form.has('verified')||!Number.isFinite(returnedKg)||returnedKg<=0)return;
    if(returnedKg!==row.kg&&!correctionReason){setError('علت اختلاف وزن را وارد کنید.');return;}
    setSaving(true);setError('');setReturnNotice('');
    try{
      const response=await operationFetch('/api/injection-material-requests',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'confirm-report-return',reportId:row.id,...(unknownLot?{returnMode:'unknown-lot'}:{materialRequestId}),returnedKg,...(correctionReason?{correctionReason}:{})}),
      },currentUser.id);
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'ثبت برگشت انجام نشد.');
      markFormCommitted(formElement);
      setReturnNotice('برگشت تأیید شد و به انبار مواد اولیه ثبت شد.');
      setReturnDeclarations(list=>list.filter(item=>item.id!==row.id));
      try{await load();}catch{setError('برگشت ثبت شد؛ فهرست را تازه کنید.');}
    }catch(error){setError(error instanceof Error?error.message:'ثبت برگشت انجام نشد.');}
    finally{setSaving(false);}
  };
  const renderRequestForm=(editingRow?:InjectionMaterialRequest)=>{
    const editingMaterial=editingRow?.materialItemId||(editingRow?.requestedMaterialCatalogId?'catalog:'+editingRow.requestedMaterialCatalogId:'');
    const originalMaterialAvailable=selectableStock.some(item=>item.id===editingMaterial)
      ||onlyCatalog.some(item=>'catalog:'+item.id===editingMaterial);
    const editingColorGrams=editingRow?injectionRequestedColorGrams(editingRow.colorWeightKg,editingRow.colorPercent):null;
    const weights=editingRow?editColorWeights:colorWeights;
    const updateWeights=editingRow?setEditColorWeights:setColorWeights;
    const colorPercent=injectionRequestColor(weights.requestedKg,weights.colorWeightGrams)?.colorPercent;
    return (
    <DraftForm ref={editingRow?undefined:newRequestForm} key={editingRow?.id??'new'} draftId={editingRow?`injection:material-request:edit:${editingRow.id}:${editingRow.requestRevision}`:'injection:material-request:new'} migrateNativeDraft={migrateInjectionColorDraft} className="warehouse-form" onSubmit={event=>submit(event,editingRow)}
      onReset={()=>updateWeights({requestedKg:'', colorWeightGrams:''})}
      onInput={event=>{
        const field = event.target;
        if (!(field instanceof HTMLInputElement)) return;
        if (field.name !== 'requestedKg' && field.name !== 'colorWeightGrams') return;
        const {name, value} = field;
        updateWeights(previous=>({...previous, [name]:value}));
      }}>
      {editingRow&&<h4 tabIndex={-1} ref={editHeading}>ویرایش درخواست <bdi dir="ltr">{editingRow.requestNo}</bdi></h4>}
      {editingRow?<><input type="hidden" name="programRowId" value={editingRow.programRowId||''}/>
        {editingRow.programRowId&&<p className="form-hint">برای تغییر برنامهٔ متصل، درخواست را لغو کنید و درخواست تازه بفرستید.</p>}</>:
        <label>ردیف برنامهٔ تأییدشدهٔ تزریق<select name="programRowId" onChange={e=>{const p=programOptions.find(p=>p.id===e.target.value),f=e.currentTarget.form;if(p&&f){const machine=f.elements.namedItem("machineCode") as HTMLSelectElement|null,mold=f.elements.namedItem("moldCode") as HTMLSelectElement|null;if(machine)machine.value=p.machineCode;if(mold)mold.value=p.moldCode;}}}><option value="">انتخاب برنامه؛ درخواست قدیمیِ مستقل فقط بدون برنامهٔ متصل مجاز است</option>{programOptions.map(p=><option key={p.id} value={p.id}>{p.machineCode} · {p.partName} · {formatBusinessDate(p.startDate)} تا {formatBusinessDate(p.endDate)}</option>)}</select></label>}
      <div className="fields four">
        <JalaliDatePicker
          label="تاریخ درخواست"
          name="requestDate"
          defaultValue={editingRow?.requestDate??toJalaliString(new Date())}
        />
        <label>
          دستگاه
          {editingRow?.programRowId?<input name="machineCode" value={editingRow.machineCode} readOnly/>:
          <select name="machineCode" defaultValue={editingRow?.machineCode}>
            {editingRow?.machineCode&&!machineChoices.includes(editingRow.machineCode)&&<option>{editingRow.machineCode}</option>}
            {machineChoices.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>}
        </label>
        <label>
          قالب
          {editingRow?.programRowId?<><input name="moldCode" type="hidden" value={editingRow.moldCode}/><span>{editingRow.moldCode} · {editingRow.partName}</span></>:
          <select name="moldCode" defaultValue={editingRow?.moldCode} required>
            <option value="">انتخاب قالب</option>
            {moldChoices.map(([code, name]) => (
              <option key={code} value={code}>
                {code} — {name}
              </option>
            ))}
          </select>}
        </label>
        <label>زمان خشک‌کن (ساعت)<NumericInput name="dryingDurationHours" defaultValue={editingRow?editingRow.dryingDurationMinutes/60:undefined} type="number" min="0" step={editingRow?"any":"0.1"} placeholder="مثلاً ۳٫۵" /></label>
      </div>
      <div className="fields four">
        <label>
          ماده و Lot
          <select name="materialItemId" aria-label="ماده و Lot" defaultValue={editingMaterial||undefined} required>
            <option value="">انتخاب مادهٔ اولیه</option>
            {editingRow&&editingMaterial&&!originalMaterialAvailable&&<option value={editingMaterial}>{editingRow.materialName} · {editingRow.materialLot||'مادهٔ ثبت‌شده'}</option>}
            {selectableStock.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code&&item.code+' — '}{item.itemName} · {item.returnOriginId?`برگشتی بدون Lot · مرجع ${item.returnOriginId.replace(/^INJECTION-REPORT-RETURN-/,'')}`:`Lot ${item.lotNumber || "—"}`} ·{" "}
                  {formatNumber(item.currentQty)} {item.unit}
                </option>
              ))}
            {onlyCatalog.length>0&&<optgroup label="شناسنامهٔ تخصیص‌یافته · انتخاب Lot در تحویل">
              {onlyCatalog.map(item=><option key={item.id} value={'catalog:'+item.id}>{item.code} — {item.itemName} · در انتظار ورود موجودی</option>)}
            </optgroup>}
          </select>
          {onlyCatalog.length>0&&<small className="form-hint">درخواست مادهٔ تخصیص‌یافته بدون Lot ثبت می‌شود. انباردار پس از رسید واقعی Lot را برای تحویل انتخاب می‌کند.</small>}
        </label>
        <label>
          وزن درخواستی kg
          <NumericInput
            name="requestedKg"
            defaultValue={editingRow?.requestedKg}
            type="number"
            min="0.001"
            step="0.001"
            required
          />
        </label>
        <label>
          نوع رنگ
          <select name="colorType" defaultValue={editingRow?.colorType}>
            <option value="">بدون رنگ</option>
            {editingRow?.colorType&&!['پیگمنت','مستربچ','نرم‌کننده'].includes(editingRow.colorType)&&<option>{editingRow.colorType}</option>}
            <option>پیگمنت</option>
            <option>مستربچ</option>
            <option>نرم‌کننده</option>
          </select>
        </label>
        <label>
          رنگ
          <select name="colorName" defaultValue={editingRow?.colorName}>
            <option value="">—</option>
            {editingRow?.colorName&&!colorChoices.includes(editingRow.colorName)&&<option>{editingRow.colorName}</option>}
            {colorChoices.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="fields four">
        <label>
          کد رنگ
          <input name="colorCode" defaultValue={editingRow?.colorCode}/>
        </label>
        <label>
          وزن رنگ (گرم)
          <NumericInput name="colorWeightGrams" type="number" min="0" step="any"
            defaultValue={editingRow?editingColorGrams??'':undefined}
            required={!!editingRow&&editingColorGrams===null}/>
          {editingRow&&editingColorGrams===null&&
            <small className="form-hint">در درخواست قبلی فقط درصد ثبت شده. وزن واقعی درخواستی را وارد کنید.</small>}
        </label>
        <label>
          وزن نرم‌کننده (گرم)
          <NumericInput name="softenerWeightGrams" defaultValue={editingRow?.softenerWeightGrams??undefined} type="number" min="0" step="any" />
        </label>
        <label>
          درصد نسبت به وزن مادهٔ درخواستی
          <output aria-label="درصد نسبت به وزن مادهٔ درخواستی">{colorPercent===undefined?'—':`${formatLocalNumber(colorPercent)}٪`}</output>
        </label>
        <label>
          دمای خشک‌کن °C
          <NumericInput name="dryingTemperature" defaultValue={editingRow?.dryingTemperature} type="number" min="0" step="1" />
        </label>
      </div>
      <label className="full-field">
        توضیحات
        <textarea name="notes" defaultValue={editingRow?.notes}/>
      </label>
      <div className="form-actions">
        <button className="primary" disabled={saving}>
          {saving?"در حال ثبت…":editingRow?"ذخیره اصلاحات":"ارسال درخواست به انبار"}
        </button>
        {editingRow&&<button type="button" className="secondary" onClick={closeEditing} disabled={saving}>انصراف از ویرایش</button>}
      </div>
    </DraftForm>
    );
  };
  const statusLabel: Record<string, string> = {
    requested: "در انتظار تأیید انبار",
    approved: "تأییدشده",
    delivered: "تحویل تزریق",
    in_use: "در حال مصرف",
    consumed: "مصرف کامل",
    closed: "بسته / مانده برگشت",
    cancelled: "تحویل ابطال‌شده",
  };
  return (
    <article
      className={`panel table-panel injection-material-panel ${compact ? "compact" : ""}`}
    >
      <div className="panel-head">
        <div>
          <h3>درخواست روزانه مواد تزریق</h3>
          <p>
            درخواست سرپرست تزریق، تأیید و تحویل انبار مواد اولیه، مصرف واقعی و
            برگشت مانده در یک زنجیره ثبت می‌شود.
          </p>
        </div>
        <span className="badge blue">
          {formatNumber(requests.length)} درخواست
        </span>
      </div>
      {deliveryRow&&<InjectionMaterialDeliveryDialog key={deliveryRow.id} row={deliveryRow} materials={materials} userId={currentUser.id} onClose={()=>setDeliveryRow(null)} onCommitted={load}/>}
      {canCreate&&<OperationRecovery endpoint="/api/injection-material-requests" userId={currentUser.id}
        title="نتیجهٔ ثبت قبلی درخواست مواد" onResolved={async result=>{
          const form=newRequestForm.current;
          if(result.status==='committed'&&form&&await payloadHash(materialRequestPayload(new FormData(form)))===result.payloadHash){
            markFormCommitted(form);
            form.reset();
          }
          await load();
        }}/>}
      {canWarehouse&&<OperationRecovery endpoint="/api/injection-material-requests" action="confirm-report-return" userId={currentUser.id}
        title="نتیجهٔ تأیید قبلی برگشت مواد" onResolved={async result=>{if(result.status==='committed')setReturnNotice('برگشت قبلی ثبت شده است.');await load();}}/>}
      {canReturn&&<OperationRecovery endpoint="/api/injection-material-requests" action="return-remainder" userId={currentUser.id}
        title="نتیجهٔ ثبت قبلی برگشت مانده" onResolved={async result=>{if(result.status==='committed')setReturnNotice('برگشت مانده ثبت شده است.');await load();}}/>}
      {returnNotice&&<p role="status" className="notice">{returnNotice}</p>}
      {correctionNotice&&<p role="status" className="notice">{correctionNotice}</p>}
      {canWarehouse&&returnDeclarations.length>0&&<section className="panel injection-return-queue" aria-label="اعلام‌های برگشت مواد">
        <h4>اعلام‌های برگشت مواد منتظر تأیید انباردار</h4>
        {returnDeclarations.map(row=><InjectionReturnForm key={row.id} row={row} requests={requests} saving={saving} onSubmit={confirmReturn}/>)}
      </section>}
      {canCreate&&<div hidden={!!editingRow}>{renderRequestForm()}</div>}
      {canCreate&&editingRow&&renderRequestForm(editingRow)}
      {error && <div role="alert" className="form-error">{readableError(error)}</div>}
      <div className="responsive-table">
        <SortableTable>
          <thead>
            <tr>
              <th>ردیف</th><th>شماره / تاریخ</th>
              <th>دستگاه / قالب</th>
              <th>خشک‌کن</th>
              <th>ماده / Lot</th>
              <th>درخواست / تحویل / مصرف</th>
              <th>رنگ</th>
              <th>وضعیت</th>
              <th>عملیات</th>
            </tr>
          </thead>
          <tbody>
            {requests.length ? (
              requests.map((row,index) => {
                const requestedGrams=injectionRequestedColorGrams(row.colorWeightKg,row.colorPercent);
                return (
                <tr key={row.id} data-workbench-record={row.id} tabIndex={-1}>
                  <td>{formatNumber(index+1)}</td>
                  <td>
                    <b>{<bdi dir="ltr">{row.requestNo}</bdi>}</b>
                    <small className="table-subline">
                      {displayDigits(normalizeJalaliDate(row.requestDate))}
                    </small>
                  </td>
                  <td>
                    {row.machineCode}
                    <small className="table-subline">{row.moldCode} · {moldDefinitions.find(m=>m.code===row.moldCode)?.name||row.partName}{row.programRowId?" · متصل به برنامهٔ تزریق":""}</small>
                  </td>
                  <td>{row.dryingDurationMinutes?`${formatNumber(row.dryingDurationMinutes/60)} ساعت`:"ثبت نشده"}<small className="table-subline">{formatNumber(row.dryingTemperature)} °C</small></td>
                  <td>
                    <b>{row.materialName}</b>
                    <small className="table-subline">
                      {row.requestedMaterialCatalogId&&!row.materialItemId?"در انتظار Lot تحویل":`Lot ${row.materialLot || "—"}`}
                    </small>
                    <InjectionMaterialRequestNotes notes={row.notes}/>
                  </td>
                  <td>
                    {formatNumber(row.requestedKg)} /{" "}
                    {formatNumber(row.deliveredKg)} /{" "}
                    {formatNumber(row.consumedKg)} kg
                    {row.programRowId&&Number(row.undeliveredKg)>0&&<small className="table-subline">تحویل‌نشده: {formatLocalNumber(row.undeliveredKg||0)} کیلوگرم</small>}
                    {Boolean(row.undeliveredSettled)&&<small className="table-subline">صرف‌نظر از مقدار تحویل‌نشده ثبت شد</small>}
                  </td>
                  <td>
                    {row.colorType || "—"} {row.colorName || ""}
                    <small className="table-subline">وزن رنگ درخواستی: {requestedGrams===null?'ثبت نشده':`${formatLocalNumber(requestedGrams)} گرم`}</small>
                    {row.softenerWeightGrams!=null&&<small className="table-subline">نرم‌کننده درخواستی: {formatNumber(row.softenerWeightGrams)} گرم</small>}
                    {row.deliveredAt&&<small className="table-subline">نرم‌کننده تحویلی: {row.deliveredSoftenerGrams==null?'نامشخص':`${formatNumber(row.deliveredSoftenerGrams)} گرم`}{row.deliveredSoftenerItemId&&` · ${row.deliveredSoftenerName} · Lot ${row.deliveredSoftenerLot||'—'}`}</small>}
                    <small className="table-subline">رنگ تحویلی: {row.deliveredColorGrams==null?"نامشخص":`${formatNumber(row.deliveredColorGrams)} گرم`}</small>
                    {row.deliveredColorItemId&&<small className="table-subline">{row.deliveredColorName} · Lot {row.deliveredColorLot||"—"}</small>}
                    <small className="table-subline">
                      {row.colorPercent ? `${formatLocalNumber(row.colorPercent)}٪` : ""}
                    </small>
                  </td>
                  <td>
                    <span
                      className={`status ${["consumed", "closed", "cancelled"].includes(row.status) ? "done" : "active"}`}
                    >
                      {row.status==='cancelled'&&!row.deliveredAt?'درخواست لغوشده':statusLabel[row.status]||row.status}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions">
                      {canCreate&&row.canCorrect&&row.status==='requested'&&<>
                        <button type="button" className="row-edit" onClick={()=>beginEditing(row)} disabled={saving||editingRow?.id===row.id}>ویرایش</button>
                        <button type="button" className="secondary small-action" onClick={()=>void cancelRequest(row)} disabled={saving}>لغو درخواست</button>
                      </>}
                      {canWarehouse && row.status === "requested" && (
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => void act(row, "approve")}
                        >
                          تأیید وزن
                        </button>
                      )}
                      {canWarehouse && row.status === "approved" && !row.undeliveredSettled && (
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => void act(row, "deliver")}
                        >
                          ثبت تحویل
                        </button>
                      )}
                      {canWarehouse && authority?.canVoid && row.status==="delivered" && row.consumedKg===0 && !row.programRowId &&
                        <button type="button" className="secondary small-action" disabled={saving} onClick={()=>void voidDelivery(row)}>ابطال تحویل اشتباه</button>}
                      {canWarehouse&&row.programRowId&&Number(row.undeliveredKg)>0
                        &&['approved','delivered','in_use','consumed','closed'].includes(row.status)&&
                        <button type="button" className="secondary small-action" disabled={saving} onClick={()=>void settleUndelivered(row)}>صرف‌نظر از مقدار تحویل‌نشده</button>}
                      {canReturn &&
                        ['delivered','in_use'].includes(row.status) &&
                        row.deliveredKg > row.consumedKg && (
                          <button
                            type="button"
                            className="secondary small-action"
                            disabled={saving}
                            onClick={() => void act(row, "return-remainder")}
                          >
                            برگشت مانده
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              );})
            ) : (
              <tr>
                <td colSpan={9} className="empty-cell">
                  هنوز درخواست مواد تزریق ثبت نشده است.
                </td>
              </tr>
            )}
          </tbody>
        </SortableTable>
      </div>
      {dialogNode}
    </article>
  );
}
