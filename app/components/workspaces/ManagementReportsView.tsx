"use client";
import {moduleRateBand} from "./module-rate-format";
import {ModuleRatePanel} from "./ModuleRatePanel";
import {authorizedPrint} from '../../lib/access-output-client.mjs';
import {TehranMonthlyCardex} from '../../sections/TehranMonthlyCardex';

import {chartNumber,signedChartNumber} from '../../lib/report-chart.mjs';
import {ReportSourceLink} from '../../components/ReportSourceLink';
import {isClosedNcr} from '../../lib/ncr-register.mjs';
import {canReadFlowReport} from '../../lib/flow-report-policy.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {loadReportData,reportSources} from '../../lib/management-report-data.mjs';
import {createDisplayClock,observeDisplayFetch,displayClockLabel} from '../../lib/display-clock.mjs';
import type {DisplayClock,ClockReading} from '../../lib/display-clock.mjs';
import {reportRangeError,inReportRange,reportDate} from '../../lib/management-report-filters.mjs';
import {reportLabel,reportTimestamp} from '../../lib/report-labels.mjs';
import {formatReportInstant} from '../../lib/report-time.mjs';
import {ReportTable} from '../../components/ReportTable';
import {deadlineFetch} from '../../lib/injection-plan-client.mjs';
import {LazyDetails} from "../../components/LazyDetails";
import {readableError} from "../../lib/ui-feedback.mjs";
import {pushAppLocation} from "../../lib/app-history.mjs";
import {ProductionProgressReport} from '../../sections/ProductionProgressReport';
import {modulePerformance} from "../../lib/module-performance.mjs";
import {ModulePerformanceSummary, performanceNumber, performanceEffect, performanceGroupSheet} from "./ModulePerformanceSummary";
import { laborSummary, laborProduct, laborProductMatches, laborPeople, formatLaborTime, productLaborRecords } from "../../lib/module-labor.mjs";
import { displayDigits, reportFilterSummary } from "../../lib/display-format.mjs";
import {cleanroomProductionQuantity,cleanroomProductionReport,cleanroomReportSheets,cleanroomProductionLot} from '../../lib/cleanroom-production-report.mjs';
import {OPEN_PURCHASE_STATES} from '../../lib/factory-integrity.mjs';
import {canReadScopedKpis} from '../../lib/report-plan-scope-client.mjs';
import {
  useEffect, useMemo,
  useState,
} from "react";










import type {ModuleRecord,FactoryUser,AuditEvent,Warehouse,InventoryItem,InventoryMovement,PurchaseRequest,QcInspection,Nonconformity,InjectionMaterialRequest,ProductionPlanRecord,WorkflowRecord,ManagementReportTab} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,formatNumber,toJalaliString,JalaliDatePicker} from "./WorkspaceShared";
import {AuditReport,FlowReconciliationReport,ProductionKpiScopePanel} from './WorkspacePrivate';


export function ManagementReportsView({
  initialTab = "cleanroom",
  currentUser,
  displayClock: suppliedDisplayClock,
}: {
  records: ModuleRecord[];
  plans: ProductionPlanRecord[];
  workflowRecords: WorkflowRecord[];
  items: InventoryItem[];
  movements: InventoryMovement[];
  purchaseRequests: PurchaseRequest[];
  warehouses: Warehouse[];
  initialTab?: ManagementReportTab;
  currentUser?: FactoryUser;
  displayClock?: DisplayClock;
}) {
  const [localDisplayClock]=useState(()=>createDisplayClock());
  const displayClock=suppliedDisplayClock||localDisplayClock;
  const boot=typeof window==='undefined'?new URLSearchParams():new URLSearchParams(window.location.search);
  const [tab, setTab] = useState<ManagementReportTab>(()=>{const requested=boot.get("report")||initialTab;if(requested==="production"&&!canReadScopedKpis(currentUser))return "cleanroom";return requested==="flow"?canReadFlowReport(currentUser)?"flow":"cleanroom":["cleanroom","tehran","production","injection","quality","inventory","performance","labor","audit"].includes(requested)?requested as ManagementReportTab:"cleanroom";});
  const [fromDate, setFromDate] = useState(reportRangeError(boot.get('from'),boot.get('to'))?'':boot.get('from')||'');
  const [toDate, setToDate] = useState(reportRangeError(boot.get("from"),boot.get("to"))?"":boot.get("to")||"");
  const [draftFrom,setDraftFrom]=useState(fromDate),[draftTo,setDraftTo]=useState(toDate);
  const [product, setProduct] = useState(boot.get("product")||"");
  const [materialPart,setMaterialPart]=useState(boot.get("part")||"");
  const [reportMachine,setReportMachine]=useState(boot.get("machine")||"");
  const [reportMachineAlias,setReportMachineAlias]=useState(boot.get("machineAlias")||"");
  const [person, setPerson] = useState(boot.get("person")||"");
  const [injectionRequests, setInjectionRequests] = useState<
    InjectionMaterialRequest[]
  >([]);
  const [inspections, setInspections] = useState<QcInspection[]>([]);
  const [ncrs, setNcrs] = useState<Nonconformity[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [records,setRecords]=useState<ModuleRecord[]>([]);
  const [plans,setPlans]=useState<ProductionPlanRecord[]>([]);
  const [workflowRecords,setWorkflowRecords]=useState<WorkflowRecord[]>([]);
  const [items,setItems]=useState<InventoryItem[]>([]);
  const [movements,setMovements]=useState<InventoryMovement[]>([]);
  const [purchaseRequests,setPurchaseRequests]=useState<PurchaseRequest[]>([]);
  const [warehouses,setWarehouses]=useState<Warehouse[]>([]);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState('');
  const [loadedKey,setLoadedKey]=useState('');
  const requestKey=tab==='audit'?`${tab}:${fromDate}:${toDate}`:tab;
  const pending=loading||(!loadError&&loadedKey!==requestKey);
  const [,setLoadedAt]=useState(''),[reload,setReload]=useState(0);
  const [loadedInstant,setLoadedInstant]=useState<Date|null>(null);
  const [loadedClock,setLoadedClock]=useState<ClockReading|null>(null);

  const tabs: Array<{ id: ManagementReportTab; label: string; hint: string }> =
    [
      ...(canReadFlowReport(currentUser)?[{id:"flow" as ManagementReportTab,label:"تطبیق کل جریان",hint:"منبع، مراحل و مغایرت"}]:[]),
      {id:"cleanroom",label:"تولید کلین‌روم",hint:"تعداد واقعی هر محصول در بازه"},
      {id:"tehran",label:"کاردکس تهران",hint:"بسته‌بندی، وزن فرمولی و ضایعات"},
      ...(canReadScopedKpis(currentUser)?[{id:"production" as ManagementReportTab,label:"برنامه و تولید",hint:"هدف، تولید، مانده و تحقق"}]:[]),
      { id: "injection", label: "تزریق", hint: "دستگاه، قالب و مواد" },
      { id: "quality", label: "کیفیت و NCR", hint: "قبول، رد و عدم انطباق" },
      {
        id: "inventory",
        label: "انبار و خرید",
        hint: "گردش، کسری و درخواست باز",
      },
      {
        id: "performance",
        label: "عملکرد پرسنل",
        hint: "ساعت مفید و بازه استاندارد",
      },
      {
        id: "labor",
        label: "نفر-ساعت محصول",
        hint: "محصول و فعالیت، بدون نام افراد",
      },
      { id: "audit", label: "تاریخچه ممیزی", hint: "کاربر، زمان و تغییر" },
    ];
  useEffect(() => {
    if(tab==="flow"||tab==="tehran")return;
    if(tab==="production"||tab==="audit"){setLoading(false);setLoadError('');setLoadedKey(requestKey);return;}
    const controller=new AbortController();setLoading(true);setLoadError('');
    const reportPaths=new Set(reportSources(tab).map((source:{path:string})=>source.path));
    const reportFetch=observeDisplayFetch(fetch,displayClock,{origin:window.location.origin,allowPath:path=>reportPaths.has(path)});
    void loadReportData(deadlineFetch(reportFetch,20000,'دریافت گزارش بیش از حد طول کشید؛ دوباره تلاش کنید.'),tab,{signal:controller.signal}).then(raw=>{
      if(controller.signal.aborted)return;
      const data=raw as {records?:ModuleRecord[];plans?:ProductionPlanRecord[];workflowRecords?:WorkflowRecord[];items?:InventoryItem[];movements?:InventoryMovement[];purchaseRequests?:PurchaseRequest[];warehouses?:Warehouse[];injectionRequests?:InjectionMaterialRequest[];inspections?:QcInspection[];ncrs?:Nonconformity[];auditEvents?:AuditEvent[]};
      if(data.records)setRecords(data.records);if(data.plans)setPlans(data.plans);
      if(data.workflowRecords)setWorkflowRecords(data.workflowRecords);
      if(data.items)setItems(data.items);if(data.movements)setMovements(data.movements);
      if(data.purchaseRequests)setPurchaseRequests(data.purchaseRequests);if(data.warehouses)setWarehouses(data.warehouses);
      if(data.injectionRequests)setInjectionRequests(data.injectionRequests);
      if(data.inspections)setInspections(data.inspections);if(data.ncrs)setNcrs(data.ncrs);if(data.auditEvents)setAuditEvents(data.auditEvents);
      setLoadedKey(requestKey);
      const receivedAtDevice = new Date();
      setLoadedAt(receivedAtDevice.toLocaleString('fa-IR',{timeZone:'Asia/Tehran'}));
      const receivedClock=displayClock.read();
      setLoadedInstant(new Date(receivedClock.epochMs));
      setLoadedClock(receivedClock);
    }).catch(error=>{if(!controller.signal.aborted)setLoadError(readableError(error));})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[tab,reload,tab==='audit'?fromDate:'',tab==='audit'?toDate:'',displayClock]);
  const inRange = (value: string) => inReportRange(value,fromDate,toDate);
  const rangeError=reportRangeError(draftFrom,draftTo);
  const updateLocation=(nextTab:ManagementReportTab,from=fromDate,to=toDate,nextProduct=product,nextPerson=person,nextPart=materialPart,nextMachine=reportMachine,nextMachineAlias=reportMachineAlias)=>{
    const url=new URL(window.location.href);url.searchParams.set('view','reports');url.searchParams.set('report',nextTab);
    for(const [key,value] of Object.entries({from,to,part:nextTab==='injection'?nextPart:'',machine:nextTab==='injection'?nextMachine:'',machineAlias:nextTab==='injection'&&nextMachine?nextMachineAlias:'',product:nextTab==='inventory'?'':nextProduct,person:nextTab==='performance'?nextPerson:''})){if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);}
    pushAppLocation(window.history.state,'',url.pathname+url.search);
  };
  const chooseTab=(value:ManagementReportTab)=>{setTab(value);updateLocation(value);};
  useEffect(()=>{const restore=()=>{const q=new URLSearchParams(location.search);const next=q.get('report') as ManagementReportTab;setTab(tabs.some(t=>t.id===next)?next:'cleanroom');if(!reportRangeError(q.get('from'),q.get('to'))){setFromDate(q.get('from')||'');setToDate(q.get('to')||'');setDraftFrom(q.get('from')||'');setDraftTo(q.get('to')||'');}setProduct(q.get('product')||'');setPerson(q.get('person')||'');setMaterialPart(q.get('part')||'');setReportMachine(q.get('machine')||'');setReportMachineAlias(q.get('machineAlias')||'');};window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);},[]);
  const products = Array.from(
    new Set(
      [
        ...plans.map((row) => row.productName),
        ...workflowRecords.map((row) => row.productName),
        ...records.map((row) => laborProduct(row)),
        ...inspections.map((row) => row.productName),
      ].filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b, "fa"));
  const people: Array<{value:string;name:string}> = laborPeople(records);
  const personLabel=people.find(p=>p.value===person)?.name || (person?'فیلتر نامعتبر؛ هیچ شخصی انتخاب نشده':'همه');
  const cleanroomReport=cleanroomProductionReport(workflowRecords,{from:fromDate,to:toDate,product});
  const filteredWorkflow = workflowRecords.filter(
    (row) =>
      row.result !== "cancelled" && inRange(row.workDate || row.createdAt) &&
      (!product || row.productName === product),
  );
  const injectionRows = filteredWorkflow.filter(
    (row) => row.formType === "injection" && (!reportMachine || row.machineCode === reportMachine || Boolean(reportMachineAlias&&row.machineCode===reportMachineAlias)),
  );
  const materialRows = injectionRequests.filter((row) =>
    inRange(row.requestDate || row.createdAt) && (!materialPart || row.partName === materialPart),
  );
  const qualityRows = inspections.filter(
    (row) =>
      inRange(row.productionDate || row.inspectedAt) &&
      (!product || row.productName === product),
  );
  const qualityNcrs = ncrs.filter(
    (row) =>
      inRange(row.createdAt) && (!product || row.productName === product),
  );
  const lowStock = items.filter(
    (row) =>
      Number(row.minQty) > 0 && Number(row.currentQty) <= Number(row.minQty),
  );
  const openPurchases = purchaseRequests.filter(
    (row) => OPEN_PURCHASE_STATES.includes(row.status),
  );
  const effectiveLaborRecords: ModuleRecord[] = useMemo(() => tab === 'labor' ? productLaborRecords(records) : [], [records,tab]);
  const laborRows = laborSummary(effectiveLaborRecords.filter(row => inRange(row.workDate || row.createdAt) && laborProductMatches(row,product)));
  const reportNumber=(value:unknown,signed=false)=>{const n=signed?signedChartNumber(value):chartNumber(value);return n===null?'نامشخص':formatNumber(n);};
  const reportValue=(value:unknown,signed=false)=>(signed?signedChartNumber(value):chartNumber(value))??'نامشخص';
  const reportTotal=(values:unknown[])=>{const known=values.map(chartNumber);return known.some(n=>n===null)?null:known.reduce<number>((sum,n)=>sum+(n??0),0);};
  const materialRemaining=(row:InjectionMaterialRequest)=>{const delivered=chartNumber(row.deliveredKg),consumed=chartNumber(row.consumedKg);return delivered===null||consumed===null?null:Math.max(0,delivered-consumed);};
  const {rows:performanceRows,days,months} = useMemo(() => modulePerformance(tab === "performance" ? records : [], {
    person, include: row => ((!fromDate && !toDate) || inReportRange(row.workDate,fromDate,toDate)) && laborProductMatches(row,product),
  }), [records,tab,person,fromDate,toDate,product]);
  const exportRows = async () => {
    const XLSX = await loadXlsx();
    if(tab==='cleanroom'){
      const book=XLSX.utils.book_new();
      for(const sheet of cleanroomReportSheets(cleanroomReport,{from:fromDate,to:toDate,product})){
        const worksheet=XLSX.utils.aoa_to_sheet(sheet.rows);
        for(const key of Object.keys(worksheet))if(!key.startsWith('!')&&worksheet[key].t==='n')worksheet[key].z='#,##0';
        XLSX.utils.book_append_sheet(book,worksheet,sheet.name);
      }
      await writeRtlWorkbook(book,`BPA-cleanroom-${toJalaliString(new Date()).replaceAll('/','-')}.xlsx`);
      return;
    }
    const rows: (string | number)[][] =
      tab === "injection"
          ? [
              [
                "تاریخ",
                "دستگاه",
                "قالب",
                "قطعه",
                "ماده",
                "Lot",
                "سالم",
                "ضایعات",
              ],
              ...injectionRows.map((row) => [
                reportDate(row.workDate),
                row.machineCode,
                row.moldCode,
                row.moduleName || row.productName,
                row.materialName,
                row.materialLot,
                reportValue(row.acceptedCount),
                reportValue(row.scrapCount),
              ]),
            ]
          : tab === "quality"
            ? [
                [
                  "شماره",
                  "تاریخ",
                  "محصول",
                  "مرحله",
                  "Lot",
                  "نمونه",
                  "قبول",
                  "رد",
                  "نتیجه",
                ],
                ...qualityRows.map((row) => [
                  row.inspectionNo,
                  row.productionDate,
                  row.productName,
                  reportLabel(row.stage),
                  row.lotNumber,
                  reportValue(row.sampleSize),
                  reportValue(row.acceptedQty),
                  reportValue(row.rejectedQty),
                  row.result,
                ]),
              ]
            : tab === "inventory"
              ? [
                  [
                    "انبار",
                    "کالا",
                    "Lot",
                    "موجودی",
                    "حداقل",
                    "سفارش پیشنهادی",
                    "واحد",
                  ],
                  ...lowStock.map((row) => [
                    warehouses.find(
                      (warehouse) => warehouse.id === row.warehouseId,
                    )?.name || row.warehouseId,
                    row.itemName,
                    row.lotNumber,
                    reportValue(row.currentQty,true),
                    reportValue(row.minQty),
                    reportValue(row.reorderQty),
                    row.unit,
                  ]),
                ]
              : tab === "labor"
                ? [
                    ["محصول / فعالیت", "محصول مرتبط", "دسته", "نفر یکتا", "نفر-ساعت", "تعداد ثبت"],
                    ...laborRows.map((row) => [row.name, row.product, row.kind, row.uniquePeople??"نامشخص", row.hours??"نامشخص", row.records]),
                  ]
                : tab === "performance"
                ? [
                    [
                      "تاریخ",
                      "پرسنل",
                      "نقش در ثبت",
                      "محصول",
                      "ماژول",
                      "ساعت مفید",
                      "خروجی",
                      "حداقل",
                      "حداکثر",
                      "نتیجه",
                      "تأیید", "شناسه ثبت", "کف ساعتی", "سقف ساعتی", "ثبت پس از توقف", "استراحت تکمیلی", "مفید", "هم‌پوشانی",
                      "قابل ارزیابی", "مثبت", "منفی", "خالص", "راندمان (درصد)", "علت خروج از محاسبه",
                    ],
                    ...performanceRows.map(
                      ({ row, name, role, hours, output, minimum, maximum, result, team, support, state, recordedMinutes,
                        breakMinutes, minutes, overlapMinutes, eligibleMinutes, positiveMinutes, negativeMinutes, netMinutes, efficiency, reason }) => [
                        row.workDate,
                        name,
                        role,
                        laborProduct(row)||"محصول نامشخص",
                        support ? row.activityName || row.moduleName : row.moduleName,
                        hours??"نامشخص",
                        output??(team||support?"—":"نامشخص"),
                        minimum??"نامشخص",
                        maximum??"نامشخص",
                        result,
                        state, row.id, minimum===null?"—":row.performanceMinPerHour, maximum===null?"—":row.performanceMaxPerHour,
                        recordedMinutes??"نامشخص", breakMinutes??"نامشخص", minutes??"نامشخص", overlapMinutes, eligibleMinutes,
                        eligibleMinutes?positiveMinutes:"—", eligibleMinutes?negativeMinutes:"—", eligibleMinutes?netMinutes:"—", efficiency??"—", reason,
                      ],
                    ),
                  ]
                : [
                    ["تاریخ و ساعت", "بخش", "عملیات", "شرح", "کاربر", "شناسه"],
                    ...auditEvents
                      .filter((event) => inRange(event.createdAt))
                      .map((event) => [
                        reportTimestamp(event.createdAt),
                        reportLabel(event.area),
                        reportLabel(event.action),
                        event.summary,
                        event.createdByName,
                        event.entityId,
                      ]),
                  ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(rows),
      "گزارش",
    );
    if(tab==="performance"){
      XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(performanceGroupSheet(months)),"ماهانه");
      XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(performanceGroupSheet(days)),"روزانه");
    }
    if(tab==='injection')XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
      ['شماره درخواست','تاریخ','دستگاه','قالب','قطعه','مواد','Lot','درخواست (کیلوگرم)','تحویل (کیلوگرم)','مصرف (کیلوگرم)','مانده (کیلوگرم)'],
      ...materialRows.map(r=>[r.requestNo,r.requestDate,r.machineCode,r.moldCode,r.partName,r.materialName,r.materialLot,reportValue(r.requestedKg),reportValue(r.deliveredKg),reportValue(r.consumedKg),materialRemaining(r)??"نامشخص"])
    ]),'درخواست مواد');
    if(tab==='inventory'){
      XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['شماره','شرح','وضعیت','تاریخ درخواست'],...openPurchases.map(r=>[r.requestNo,r.subject,reportLabel(r.status),reportTimestamp(r.createdAt)])]),'خرید باز لحظه‌ای');
      XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['تاریخ','انبار','کالا','Lot','نوع','مقدار','واحد'],...movements.filter(r=>inRange(r.movementDate||r.createdAt)).map(r=>[r.movementDate,r.warehouseId,r.itemName,r.lotNumber,r.movementType,r.quantity,r.unit])]),'گردش بازه');
    }
    XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['دامنه','مقدار'],['گزارش',tabs.find(t=>t.id===tab)?.label||tab],['از تاریخ',fromDate||'همه'],['تا تاریخ',toDate||'همه'],['محصول',tab==='inventory'?'شاخص‌های لحظه‌ای انبار':product||'همه'],['پرسنل',tab==='performance'?personLabel:'—'],['دستگاه آمار تزریق',tab==='injection'?[reportMachine,reportMachineAlias].filter(Boolean).join(' / ')||'همه':'—'],['قطعهٔ مواد (مستقل از محصول)',tab==='injection'?materialPart||'همه':'—'],['زمان دریافت',formatReportInstant(loadedInstant)],...(tab==='performance' ? [['واحد زمان','دقیقه در جمع‌ها و ستون‌های زمانی، به‌جز ستون ساعت مفید'],['دامنه محاسبه','مرجع و هم‌پوشانی بر اساس کل روز ثبت‌شده، راندمان فقط بر اساس زمان قابل ارزیابی تأییدشده در فیلتر انتخابی']] : [])]),'دامنه گزارش');
    await writeRtlWorkbook(
      workbook,
      `BPA-${tab}-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`,
    );
  };
  const card = (label: string, value: number | string | null, hint: string) => (
    <article className="panel">
      <span>{label}</span>
      <strong>{typeof value === "number" ? reportNumber(value) : value??"نامشخص"}</strong>
      <small>{hint}</small>
    </article>
  );
  return (
    <section className="management-reports" data-report={tab}>
      {boot.get("report")==="production"&&!canReadScopedKpis(currentUser)&&<p className="notice">برنامه ماهانه برای این حساب فعال نیست؛ گزارش مستقل کلین‌روم نمایش داده می‌شود.</p>}
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">گزارش‌های مدیریتی · داده زنده سامانه</p>
          <h1>گزارش‌های مدیریتی BPA</h1>
          <p className="muted">
            هر گزارش صفحه و خروجی مستقل دارد؛ اعداد فقط از ثبت‌های واقعی تولید،
            تزریق، QC، انبار و پرسنل محاسبه می‌شوند.
          </p>
        </div>
        {tab!=="flow"&&tab!=="tehran"&&tab!=="production"&&tab!=="audit"&&<div className="row-actions no-print">
          <button className="secondary" type="button" disabled={pending||!!loadError||!!rangeError} onClick={exportRows}>
            اکسل کل بازه
          </button>
          <button
            className="secondary"
            type="button"
            onClick={() => void authorizedPrint()}
          >
            چاپ / ذخیره PDF
          </button>
        </div>}
      </div>
      <label className="report-mobile-choice no-print" htmlFor="report-mobile-choice">نوع گزارش<select id="report-mobile-choice" value={tab} onChange={e=>chooseTab(e.target.value as ManagementReportTab)}>{tabs.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
      <div className="report-workspace-tabs no-print" role="tablist">
        {tabs.map((item, index) => (
          <button
            type="button"
            role="tab"
            id={`report-tab-${item.id}`}
            aria-controls={`report-panel-${item.id}`}
            tabIndex={tab===item.id?0:-1}
            aria-selected={tab === item.id}
            className={tab === item.id ? "active" : ""}
            onClick={() => chooseTab(item.id)}
            onKeyDown={event=>{const delta=event.key==='ArrowLeft'?1:event.key==='ArrowRight'?-1:0;if(delta||event.key==='Home'||event.key==='End'){event.preventDefault();const index=event.key==='Home'?0:event.key==='End'?tabs.length-1:(tabs.findIndex(t=>t.id===tab)+delta+tabs.length)%tabs.length;chooseTab(tabs[index].id);requestAnimationFrame(()=>document.getElementById(`report-tab-${tabs[index].id}`)?.focus());}}}
            key={item.id}
          >
            <b>{reportNumber(index + 1)}</b>
            <span>{item.label}</span>
            <small>{item.hint}</small>
          </button>
        ))}
      </div>
      {tab==="tehran"?<TehranMonthlyCardex user={currentUser}/>:tab==="flow"?<FlowReconciliationReport user={currentUser} DatePicker={JalaliDatePicker}/>:<>
      {tab!=="production"&&<>{tab!=="audit"&&<p className="report-updated" role="status">{pending?"در حال دریافت اطلاعات گزارش…":loadError?"دریافت ناموفق؛ اعداد نمایش داده نمی‌شوند.":<span style={{minWidth:0}}>آخرین دریافت موفق: <bdi dir="ltr" style={{whiteSpace:'nowrap'}}>{formatReportInstant(loadedInstant)}</bdi> {loadedClock&&<small style={{display:'block'}} data-clock-status={loadedClock.status} data-clock-source={loadedClock.source} data-clock-sampled-at={loadedClock.sampledAtUtc||undefined} data-clock-age-ms={loadedClock.sampleAgeMs??undefined} data-clock-uncertainty-ms={loadedClock.uncertaintyMs??undefined}>{loadedClock.status==='fresh'?'پایان دریافت گزارش':`${displayClockLabel(loadedClock)}؛ پایان دریافت گزارش`}</small>}</span>} <button type="button" className="secondary no-print" disabled={pending} onClick={()=>setReload(n=>n+1)}>تازه‌سازی گزارش</button></p>}
      <div className={`report-filter-panel ${filtersOpen?"is-open":""}`}
        aria-label="فیلتر گزارش"
      >
        <button type="button" className="report-filter-toggle secondary no-print" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(open=>!open)}>فیلترهای گزارش</button>
        <div className="panel report-global-filters no-print">
          <JalaliDatePicker
            label={tab==='cleanroom'?'شروع بازه':'از تاریخ'}
            name="reportFrom"
            value={draftFrom}
            onChange={setDraftFrom}
          />
          <JalaliDatePicker
            label={tab==='cleanroom'?'پایان بازه':'تا تاریخ'}
            name="reportTo"
            value={draftTo}
            onChange={setDraftTo}
          />
          {tab !== "audit" && tab !== "inventory" && (
            <label>
              محصول
              <select
                name="reportProduct" id="report-product" value={product}
                onChange={(event) => {setProduct(event.target.value);updateLocation(tab,fromDate,toDate,event.target.value);}}
              >
                <option value="">همه محصولات</option>
                {(tab==='cleanroom'?Array.from(new Set(workflowRecords.filter(row=>row.formType==='production'&&row.result!=='cancelled').map(row=>row.productName).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'fa')):products).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
          {tab === "performance" && (
            <label>
              پرسنل
              <select
                name="reportPerson" id="report-person" value={person}
                onChange={(event) => {setPerson(event.target.value);updateLocation(tab,fromDate,toDate,product,event.target.value);}}
              >
                <option value="">همه پرسنل</option>
                {person&&!people.some(p=>p.value===person)&&<option value={person}>فیلتر نامعتبر؛ شخص را دوباره انتخاب کنید</option>}
                {people.map((entry) => (
                  <option key={entry.value} value={entry.value}>{entry.name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      {tab==='injection'&&<label>دستگاه آمار تزریق<select name="reportMachine" value={reportMachine} onChange={event=>{setReportMachine(event.target.value);setReportMachineAlias('');updateLocation(tab,fromDate,toDate,product,person,materialPart,event.target.value,'');}}><option value="">همهٔ دستگاه‌ها</option>{[...new Set([reportMachine,...workflowRecords.filter(row=>row.formType==='injection').map(row=>row.machineCode)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fa',{numeric:true})).map(machine=><option key={machine} value={machine}>{displayDigits(machine)}</option>)}</select></label>}
      {tab==='injection'&&<label>قطعهٔ درخواست مواد (مستقل از محصول آمار)<select name="reportMaterialPart" value={materialPart} onChange={e=>{setMaterialPart(e.target.value);updateLocation(tab,fromDate,toDate,product,person,e.target.value);}}><option value="">همه قطعات</option>{Array.from(new Set(injectionRequests.map(r=>r.partName).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'fa')).map(name=><option key={name}>{name}</option>)}</select></label>}
      <p className="report-scope">{reportFilterSummary(fromDate,toDate,tab==='inventory'?'':product,tab)}{tab==='injection'?' · محصول فقط آمار تولید را محدود می‌کند؛ مواد با فیلتر مستقل قطعه و همین بازه نمایش داده می‌شوند.':''}{tab==='inventory'?' · تاریخ فقط برای گردش است؛ موجودی و خرید باز، وضعیت لحظه‌ای‌اند.':''}</p>
      <div className="row-actions no-print"><button type="button" disabled={!!rangeError} onClick={()=>{setFromDate(draftFrom);setToDate(draftTo);updateLocation(tab,draftFrom,draftTo);}}>اعمال بازه</button><button type="button" className="secondary" onClick={()=>{setFromDate('');setToDate('');setDraftFrom('');setDraftTo('');setProduct('');setPerson('');setMaterialPart('');setReportMachine('');setReportMachineAlias('');updateLocation(tab,'','','','','','','');}}>پاک‌کردن فیلترها</button><button type="button" className="secondary" onClick={()=>{const today=toJalaliString(new Date());setFromDate(today);setToDate(today);setDraftFrom(today);setDraftTo(today);updateLocation(tab,today,today);}}>امروز</button><button type="button" className="secondary" onClick={()=>{const today=toJalaliString(new Date());setFromDate(today.slice(0,7)+'/01');setToDate(today);setDraftFrom(today.slice(0,7)+'/01');setDraftTo(today);updateLocation(tab,today.slice(0,7)+'/01',today);}}>این ماه</button></div>
      {rangeError&&<p className="form-error" role="alert">{rangeError}</p>}
      </div></>}
      {loadError&&<p className="form-error" role="alert">{loadError}</p>}
      {pending&&<div className="panel report-loading" role="status">در حال دریافت تمام داده‌های گزارش؛ لطفاً صبر کنید…</div>}
      {!pending&&!loadError&&<div role="tabpanel" id={`report-panel-${tab}`} aria-labelledby={`report-tab-${tab}`} tabIndex={0}>
      {tab==='cleanroom'&&<>
        <div className="report-kpis">
          {card('تولید کلین‌روم',cleanroomReport.quantity,'تعداد محصول در بازه انتخاب‌شده')}
          {card('محصول تولیدشده',cleanroomReport.groups.length,'تعداد انواع محصول')}
          {card('تعداد روزهای بسته‌بندی',cleanroomReport.packagingDays,'روزهای متفاوت در بازه؛ چند ثبت در یک روز، یک روز')}
        </div>
        <p className="report-scope">مبنای گزارش، تاریخ تولید و تعداد اعلام‌شده در ثبت روزانه محصول است؛ تأیید QC و ورود انبار وضعیت جداگانه دارند. آمار مراحل ماژول در این جمع تکرار نمی‌شود. برنامه و تولید، گروه برنامه‌های یک ماه و خروج تجمعی متصل به همان برنامه‌ها را نشان می‌دهد؛ یکسان نبودن این دو دامنه الزاماً مغایرت نیست. {canReadScopedKpis(currentUser)&&<a href="?view=reports&report=production">مقایسه با گزارش برنامه و تولید</a>}</p>
        <article className="panel table-panel"><div className="panel-head"><h2>جمع تولید هر محصول</h2></div>
          <div className="responsive-table"><ReportTable label="جمع تولید هر محصول" chart={{title:"تولید محصولات در بازه",series:["تولید"],rows:Object.fromEntries(cleanroomReport.groups.map(row=>[row.productName,{label:row.productName,unit:"عدد",values:[row.quantity]}]))}}><thead><tr><th>محصول</th><th>تعداد تولید</th><th>تعداد روزهای بسته‌بندی</th></tr></thead><tbody>
            {cleanroomReport.groups.map(row=><tr key={row.productName} data-chart-key={row.productName}><td><b>{row.productName}</b></td><td><strong>{row.quantity===null?"نامشخص":reportNumber(row.quantity)}</strong></td><td>{reportNumber(row.packagingDays)}</td></tr>)}
          </tbody></ReportTable></div>
        </article>
        <article className="panel table-panel"><div className="panel-head"><h2>ریز ثبت‌های تولید کلین‌روم</h2><p>مرتب‌شده از جدیدترین تاریخ تولید؛ همه ردیف‌های بازه در اکسل می‌آیند.</p></div>
          <div className="responsive-table"><ReportTable label="ریز ثبت‌های تولید کلین‌روم"><thead><tr><th>تاریخ تولید</th><th>محصول</th><th>تعداد تولید</th><th>شماره لات</th><th>دستور تولید</th></tr></thead><tbody>
            {cleanroomReport.records.map((row:WorkflowRecord)=><tr key={row.id}><td>{displayDigits(reportDate(row.workDate))}</td><td>{row.productName||'نامشخص'}{Number(row.revision)>0&&<small className="table-subline">ویرایش‌شده ({reportNumber(Number(row.revision))})</small>}</td><td>{cleanroomProductionQuantity(row)===null?"نامشخص":reportNumber(cleanroomProductionQuantity(row)!)}</td><td><ReportSourceLink kind="lot" id={cleanroomProductionLot(row)}>{cleanroomProductionLot(row)||'—'}</ReportSourceLink></td><td><ReportSourceLink kind="order" id={row.productionOrderId}>{row.workOrderCode||'—'}</ReportSourceLink></td></tr>)}
          </tbody></ReportTable></div>
        </article>
      </>}
      {tab === "production" && <ProductionKpiScopePanel currentUser={currentUser} revision={reload}/>}
      {tab === "labor" && (
        <>
          <div className="report-kpis">
            {card("محصول / فعالیت", laborRows.length, "در بازه انتخابی")}
            <article className="panel"><span>نفر-ساعت</span><strong><bdi dir="ltr">{formatLaborTime(laborRows.some(row=>row.minutes===null)?null:laborRows.reduce((sum,row)=>sum+(row.minutes??0),0))}</bdi></strong><small>ساعت:دقیقه؛ جمع زمان اپراتور اصلی و نفرات کمکی</small></article>
            {card("تولید مستقیم", laborRows.filter((row) => row.kind === "تولید مستقیم").length, "محصول دارای ثبت")}
            {card("فعالیت جانبی", laborRows.filter((row) => row.kind === "کار جانبی").length, "نظافت، پلیسه‌گیری و تزریق")}
          </div>
          <article className="panel table-panel">
            <div className="panel-head"><div><h2>نفر-ساعت به تفکیک محصول و فعالیت</h2><p>نفر یکتا تعداد افراد متفاوت در بازه است؛ نام هیچ فردی در این گزارش نمایش داده نمی‌شود. زمان اپراتور اصلی و نفرات کمکی با هم جمع می‌شود؛ تعداد تولید تکرار نمی‌شود. محصول فعالیت جانبی فقط در صورت ثبت صریح لحاظ می‌شود؛ محصول ثبت‌نشده نامشخص است. تزریق فقط نفر-ساعت دارد و خروجی و ضایعات آن از فرم تخصصی تزریق خوانده می‌شود.</p></div></div>
            <div className="responsive-table"><ReportTable label="نتایج گزارش" chart={{title:"نفر-ساعت محصول و فعالیت",series:["نفر-ساعت"],rows:Object.fromEntries(laborRows.map(row=>[row.key,{label:`${row.name} · ${row.product}`,unit:"نفر-ساعت",values:[row.hours]}]))}}><thead><tr><th>محصول / فعالیت</th><th>محصول مرتبط</th><th>دسته</th><th>نفر یکتا</th><th>نفر-ساعت (ساعت:دقیقه)</th><th>تعداد ثبت</th></tr></thead><tbody>
              {laborRows.length ? laborRows.map((row) => <tr key={row.key} data-chart-key={row.key}><td><b>{row.name}</b></td><td>{row.product}</td><td>{row.kind}</td><td>{reportNumber(row.uniquePeople)}</td><td><bdi dir="ltr">{formatLaborTime(row.minutes)}</bdi></td><td>{reportNumber(row.records)}</td></tr>) : <tr><td colSpan={6} className="empty-cell">در بازه انتخابی هنوز ثبت ماژول یا فعالیتی وجود ندارد.</td></tr>}
            </tbody></ReportTable></div>
          </article>
        </>
      )}
      {tab === "injection" && (
        <>
          <div className="report-kpis">
            {card("رکورد تزریق", injectionRows.length, "در بازه انتخابی")}
            {card(
              "قطعه سالم",
              reportTotal(injectionRows.map(row=>row.acceptedCount)),
              "پس از ثبت تولید",
            )}
            {card(
              "ضایعات تزریق",
              reportTotal(injectionRows.map(row=>row.scrapCount)),
              "قطعه ثبت‌شده",
            )}
            {card("درخواست مواد", materialRows.length, "تحویل، مصرف و برگشت")}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h2>دستگاه، قالب و خروجی تزریق</h2>
                <p>ردیف‌های روزانه تزریق به تفکیک دستگاه، قالب، ماده و Lot.</p>
              </div>
            </div>
            <div className="responsive-table">
              <ReportTable label="نتایج گزارش" chart={{title:"تولید سالم و ضایعات تزریق",series:["سالم", "ضایعات"],rows:Object.fromEntries(injectionRows.map(row=>[row.id,{label:`${reportDate(row.workDate)} · ${row.moduleName||row.productName}`,unit:"عدد",values:[row.acceptedCount,row.scrapCount]}]))}}>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>دستگاه / قالب</th>
                    <th>قطعه</th>
                    <th>ماده / Lot</th>
                    <th>سالم</th>
                    <th>ضایعات</th>
                  </tr>
                </thead>
                <tbody>
                  {injectionRows.map((row) => (
                    <tr key={row.id} data-chart-key={row.id}>
                      <td>{displayDigits(reportDate(row.workDate))}</td>
                      <td>
                        <b>{row.machineCode || "—"}</b>
                        <small className="table-subline">
                          {row.moldCode || "—"}
                        </small>
                      </td>
                      <td>{row.moduleName || row.productName}</td>
                      <td>
                        {row.materialName || "—"}
                        <small className="table-subline">
                          Lot: <ReportSourceLink kind="lot" id={row.materialLot}>{row.materialLot || "—"}</ReportSourceLink>
                        </small>
                      </td>
                      <td>{reportNumber(row.acceptedCount)}</td>
                      <td className="red-text">
                        {reportNumber(row.scrapCount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
            </div>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h2>تحویل، مصرف و برگشت مواد</h2>
                <p>مانده پیشنهادی = تحویل‌شده منهای مصرف‌شده.</p>
              </div>
            </div>
            <div className="responsive-table">
              <ReportTable label="نتایج گزارش">
                <thead>
                  <tr>
                    <th>درخواست / تاریخ</th>
                    <th>دستگاه / قالب</th>
                    <th>ماده / Lot</th>
                    <th>درخواست</th>
                    <th>تحویل</th>
                    <th>مصرف</th>
                    <th>مانده</th>
                  </tr>
                </thead>
                <tbody>
                  {materialRows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <b>{<bdi dir="ltr">{row.requestNo}</bdi>}</b>
                        <small className="table-subline">
                          {displayDigits(row.requestDate)}
                        </small>
                      </td>
                      <td>
                        {row.machineCode} / {row.moldCode}<small className="table-subline">{row.partName}</small>
                      </td>
                      <td>
                        {row.materialName}
                        <small className="table-subline">
                          <ReportSourceLink kind="lot" id={row.materialLot}>{row.materialLot || "—"}</ReportSourceLink>
                        </small>
                      </td>
                      <td>{reportNumber(row.requestedKg)}</td>
                      <td>{reportNumber(row.deliveredKg)}</td>
                      <td>{reportNumber(row.consumedKg)}</td>
                      <td>
                        {reportNumber(
                          materialRemaining(row),
                        )}{" "}
                        kg
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
            </div>
          </article>
        </>
      )}
      {tab === "quality" && (
        <>
          <div className="report-kpis">
            {card("بازرسی‌ها", qualityRows.length, "در بازه انتخابی")}
            {card(
              "قبول QC",
              qualityRows.filter((row) => row.result === "pass").length,
              "تعداد بازرسی",
            )}
            {card(
              "رد QC",
              qualityRows.filter((row) => row.result === "fail").length,
              "نیازمند تعیین تکلیف",
            )}
            {card(
              "NCR باز",
              qualityNcrs.filter(
                (row) => !isClosedNcr(row.status),
              ).length,
              "عدم انطباق فعال",
            )}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h2>نتایج کنترل کیفیت</h2>
                <p>محصول، مرحله، Lot، تعداد نمونه و نتیجه نهایی.</p>
              </div>
            </div>
            <div className="responsive-table">
              <ReportTable label="نتایج گزارش" chart={{title:"قبول و رد نمونه‌های کنترل کیفیت",series:["قبول", "رد"],rows:Object.fromEntries(qualityRows.map(row=>[row.id,{label:`${row.productName} · ${row.inspectionNo}`,unit:"عدد",values:[row.acceptedQty,row.rejectedQty]}]))}}>
                <thead>
                  <tr>
                    <th>شماره / تاریخ</th>
                    <th>محصول / ماژول</th>
                    <th>مرحله / Lot</th>
                    <th>نمونه</th>
                    <th>قبول</th><th>رد</th>
                    <th>نتیجه</th>
                  </tr>
                </thead>
                <tbody>
                  {qualityRows.map((row) => (
                    <tr key={row.id} data-chart-key={row.id}>
                      <td>
                        <b>{row.inspectionNo}</b>
                        <small className="table-subline">
                          {displayDigits(row.productionDate)}
                        </small>
                      </td>
                      <td>
                        {row.productName}
                        <small className="table-subline">
                          {row.moduleName || "—"}
                        </small>
                      </td>
                      <td>
                        {reportLabel(row.stage)}
                        <small className="table-subline">
                          <ReportSourceLink kind="lot" id={row.lotNumber}>{row.lotNumber || "—"}</ReportSourceLink>
                        </small>
                      </td>
                      <td>{reportNumber(row.sampleSize)}</td>
                      <td>{reportNumber(row.acceptedQty)}</td><td className="red-text">{reportNumber(row.rejectedQty)}</td>
                      <td>
                        <span
                          className={`status ${row.result === "pass" ? "done" : "pending"}`}
                        >
                          {row.result === "pass" ? "قبول" : "رد"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
            </div>
          </article>
        </>
      )}
      {tab === "inventory" && (
        <>
          <div className="report-kpis">
            {card(
              "اقلام موجود",
              items.filter((row) => Number(row.currentQty) > 0).length,
              "وضعیت لحظه‌ای؛ به تفکیک انبار و Lot",
            )}
            {card("زیر نقطه سفارش", lowStock.length, "نیازمند اقدام انبار")}
            {card(
              "گردش در بازه انتخابی",
              movements.filter((row) =>
                inRange(row.movementDate || row.createdAt),
              ).length,
              "ورود، خروج و برگشت",
            )}
            {card("خرید باز", openPurchases.length, "وضعیت لحظه‌ای تا تحویل انبار")}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h2>کسری موجودی و پیشنهاد سفارش</h2>
                <p>فقط اقلامی که موجودی آن‌ها به حداقل تعریف‌شده رسیده است.</p>
              </div>
            </div>
            <div className="responsive-table">
              <ReportTable label="نتایج گزارش" chart={{title:"موجودی و نقطه سفارش؛ وضعیت لحظه‌ای",series:["موجودی", "حداقل"],rows:Object.fromEntries(lowStock.map(row=>[row.id,{label:`${row.itemName} · ${row.lotNumber||""}`,unit:row.unit,values:[row.currentQty,row.minQty],signed:[true,false]}]))}}>
                <thead>
                  <tr>
                    <th>انبار</th>
                    <th>کالا / Lot</th>
                    <th>موجودی</th>
                    <th>حداقل</th>
                    <th>سفارش پیشنهادی</th>
                    <th>واحد</th>
                  </tr>
                </thead>
                <tbody>
                  {lowStock.map((row) => (
                    <tr key={row.id} data-chart-key={row.id}>
                      <td>
                        {warehouses.find(
                          (warehouse) => warehouse.id === row.warehouseId,
                        )?.name || "—"}
                      </td>
                      <td>
                        <b>{row.itemName}</b>
                        <small className="table-subline">
                          <ReportSourceLink kind="lot" id={row.lotNumber}>{row.lotNumber || "—"}</ReportSourceLink>
                        </small>
                      </td>
                      <td className="red-text">
                        {reportNumber(row.currentQty,true)}
                      </td>
                      <td>{reportNumber(row.minQty)}</td>
                      <td>{reportNumber(row.reorderQty)}</td>
                      <td>{row.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
            </div>
          </article>
        </>
      )}
      {tab === "performance" && (
        <>
          <div className="report-kpis">
            {card("ثبت‌های عملکرد", new Set(performanceRows.map(row=>row.row.id)).size, "در بازه انتخابی")}
            {card(
              "داخل بازه",
              performanceRows.filter((row) => row.result === "داخل بازه")
                .length,
              "حداقل تا حداکثر",
            )}
            {card(
              "کمتر از حداقل",
              performanceRows.filter((row) => row.result === "کمتر از حداقل")
                .length,
              "پیش از تأیید و بررسی زمان",
            )}
            {card(
              "بالاتر از حداکثر",
              performanceRows.filter((row) => row.result === "بالاتر از حداکثر")
                .length,
              "پیش از تأیید و بررسی زمان",
            )}
          </div>
          <ModuleRatePanel user={currentUser}/>
          <ModulePerformanceSummary months={months} days={days}/>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h2>عملکرد ساعتی اپراتورها</h2>
                <p>
                  نفر اصلی و کمکی با ساعت مستقل نمایش داده می‌شوند. در کار گروهی خروجی یک‌بار درج می‌شود و به افراد نتیجهٔ عملکرد جداگانه نسبت داده نمی‌شود. فعالیت جانبی با محصول ثبت‌شده نمایش داده می‌شود و خروجی تولید ندارد.
                </p>
              </div>
            </div>
            <div className="responsive-table">
              <ReportTable label="نتایج گزارش" chart={{title:"خروجی و بازه استاندارد عملکرد",series:["خروجی", "حداقل", "حداکثر"],rows:Object.fromEntries(performanceRows.map(row=>[row.key,{label:`${row.name} · ${laborProduct(row.row)||'محصول نامشخص'} · ${row.row.workDate}`,unit:"عدد",values:[row.output,row.minimum,row.maximum]}]))}}>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>پرسنل / محصول</th>
                    <th>ماژول</th>
                    <th>ساعت مفید (ساعت:دقیقه)</th>
                    <th>خروجی</th>
                    <th>بازهٔ استاندارد</th>
                    <th>نتیجه</th>
                    <th>تأیید</th>
                    <th>اثر در راندمان</th>
                  </tr>
                </thead>
                <tbody>
                  {performanceRows.map(entry => {
                    const { row, name, role, key, minutes, output, minimum, maximum, result, team, support, state } = entry;
                    return (
                      <tr key={key} data-chart-key={key}>
                        <td>{displayDigits(row.workDate)}</td>
                        <td>
                          <b>{name} · {role}</b>
                          <small className="table-subline">
                            {laborProduct(row)||"محصول نامشخص"}
                          </small>
                        </td>
                        <td>{support?row.activityName||row.moduleName:row.moduleName}</td>
                        <td>
                          {minutes!==null&&!Number.isInteger(minutes)?performanceNumber(minutes)+" دقیقه":<bdi dir="ltr">{formatLaborTime(minutes)}</bdi>}
                          {Boolean(entry.breakMinutes) && <small className="table-subline">استراحت تکمیلی {performanceNumber(entry.breakMinutes)} دقیقه</small>}
                          {Boolean(entry.overlapMinutes) && <small className="table-subline">هم‌پوشانی {performanceNumber(entry.overlapMinutes)} دقیقه</small>}
                        </td>
                        <td>{output===null&&(team||support)?"—":reportNumber(output)}{team&&output!==null&&<small className="table-subline">خروجی گروه</small>}</td>
                        <td>
                          {minimum===null||maximum===null?"—":<>
                            {performanceNumber(minimum)} تا {performanceNumber(maximum)}
                            <small className="table-subline">ساعتی {moduleRateBand(row.performanceMinPerHour, row.performanceMaxPerHour)}</small>
                          </>}
                        </td>
                        <td
                          className={
                            result === "داخل بازه" ||
                            result === "بالاتر از حداکثر"
                              ? "green-text"
                              : result === "کمتر از حداقل" ? "red-text" : "muted"
                          }
                        >
                          {result}
                        </td>
                        <td>
                          {state === "not_applicable" || support ? "—" : state === "approved"
                            ? "تأییدشده"
                            : state === "returned"
                              ? "برگشتی"
                              : "در انتظار"}
                        </td>
                        <td>{performanceEffect(entry)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </ReportTable>
            </div>
          </article>
        </>
      )}
      {tab === 'audit' && <AuditReport from={fromDate} to={toDate} displayClock={displayClock}/>}
      {tab==='production'&&<LazyDetails className="report-progress-details" summary={<summary>جزئیات تأمین و پیشرفت دستورهای اجرایی</summary>}><ProductionProgressReport product={product} from={fromDate} to={toDate}/></LazyDetails>}
      </div>}
      </>}
    </section>
  );
}
