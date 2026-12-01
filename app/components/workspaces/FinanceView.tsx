"use client";
import {DraftForm} from '../FormDraft';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {officialInvoicesExportScope,pettyCashLedgerExportScope,tehranPaymentsExportScope} from '../../lib/access-operations.mjs';
import "../../injection-workspace.css";
import {WorkspaceSubnav} from "../../components/Workspace";
import "../../design-system.css";
import "../../reports-uiux.css";
import {CollectionFilterStatus} from '../../components/CollectionFilterStatus';
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {FinanceAmounts,FinanceAmountForm,FinanceAmountSubmit,FinanceTransactionReview} from "../../components/FinanceAmounts";
import {readableError} from "../../lib/ui-feedback.mjs";
import {moneyEdit,normalizeFinanceSearch} from "../../lib/money-input.mjs";
import {financeLedgerWindow,financeLedgerSelection,financeRowsInDateRange} from "../../lib/finance-ledger-window.mjs";
import {requestWorkspaceChange} from "../../lib/form-context.mjs";
import {replaceAppLocation} from "../../lib/app-history.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  FormEvent,
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";










import type {FinanceAccount,FinanceTransaction} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,useActionDialog,formatNumber,toJalaliString,JalaliDatePicker,auditFinanceTabs} from "./WorkspaceShared";
import {BankReconciliationPanel,FinanceCounterpartyPicker,FinanceCounterpartiesPanel} from './WorkspacePrivate';


type FinanceLedgerSelector=(ledger:FinanceTransaction[],filters:{accountId:string;search:string;category:string;from:string;to:string})=>FinanceTransaction[];

export function FinanceView({ initialTab = "ledger", onTabChange, tehranOnly = false }: { initialTab?: string; onTabChange?: (tab: string) => void; tehranOnly?: boolean } = {}) {
  const formatFinanceNumber=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)?formatNumber(value):'نامشخص';
  const financeUrlValue=(key:string)=>typeof window==='undefined'?'':new URLSearchParams(window.location.search).get(key)||'';
  const [ledgerSearch,setLedgerSearch]=useState(()=>financeUrlValue('financeQ'));
  const [ledgerCategory,setLedgerCategory]=useState(()=>financeUrlValue('financeCategory'));
  useEffect(()=>{const url=new URL(window.location.href);if(url.searchParams.get('view')!=='finance')return;for(const [key,value]of Object.entries({financeQ:ledgerSearch,financeCategory:ledgerCategory}))if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);replaceAppLocation(window.history.state,'',url.pathname+url.search+url.hash);},[ledgerSearch,ledgerCategory]);
  const [expandedLedger,setExpandedLedger]=useState<Set<string>>(new Set());
  const [ledgerLimit,setLedgerLimit]=useState(10);
  const [ledgerPage,setLedgerPage]=useState(0);
  const [ledgerFrom,setLedgerFrom]=useState("");
  const [ledgerTo,setLedgerTo]=useState("");
  const {openDialog,dialogNode}=useActionDialog();
  const [deleting,setDeleting]=useState(false);
  const today=toJalaliString(new Date());
  const [reportFrom,setReportFrom]=useState(today.slice(0,7)+"/01");
  const [reportTo,setReportTo]=useState(today);
  const [reportScope,setReportScope]=useState("all");
  const [reportCategory,setReportCategory]=useState("");
  const [reportIds,setReportIds]=useState<string[]>([]);
  const [reportLoading,setReportLoading]=useState(false);
  const [expenseReport,setExpenseReport]=useState<{from:string;to:string;categoryFilter:string;accounts:{id:string;name:string}[];totalExpense:number;totalReceipt:number;transactionCount:number;categories:{category:string;expense:number;receipt:number;transactionCount:number}[]} | null>(null);
  const [categoryRows,setCategoryRows]=useState<{id:string;name:string;isActive:number;usageCount:number;totalExpense:number;totalReceipt:number;revision:string}[]>([]);
  const [editingCategory,setEditingCategory]=useState<(typeof categoryRows)[number] | null>(null);
  const workspaceRef=useRef<HTMLElement>(null);
  const tehranEditorRef=useRef<HTMLElement>(null);
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [pettyCounterpartySuggestions,setPettyCounterpartySuggestions]=useState<string[]>([]);
  const pettyCounterpartyListId=useId();
  const [cancelledHistory,setCancelledHistory]=useState<FinanceTransaction[]>([]);
  const [historyCursor,setHistoryCursor]=useState<string|null>(null);
  const [historyLoading,setHistoryLoading]=useState(false);
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [tehranPayments,setTehranPayments]=useState<FinanceTransaction[]>([]);
  const [officialInvoices,setOfficialInvoices]=useState<FinanceTransaction[]>([]);
  const [tehranQuery,setTehranQuery]=useState("");
  const [tehranFrom,setTehranFrom]=useState("");
  const [tehranTo,setTehranTo]=useState("");
  const [invoiceQuery,setInvoiceQuery]=useState("");
  const [invoiceFrom,setInvoiceFrom]=useState("");
  const [invoiceTo,setInvoiceTo]=useState("");
  const [documentLimit,setDocumentLimit]=useState(50);
  const [selectedId, setSelectedId] = useState("");
  const [loadedId, setLoadedId] = useState("");
  const [selectedTab, setTab] = useState(initialTab);
  const tab=tehranOnly?'tehran':selectedTab;
  useEffect(() => { setTab(initialTab); }, [initialTab]);
  useEffect(()=>setDocumentLimit(50),[tab,tehranQuery,tehranFrom,tehranTo,invoiceQuery,invoiceFrom,invoiceTo]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [formKey, setFormKey] = useState(0);
  const [editingAccount, setEditingAccount] = useState<FinanceAccount | null>(null);
  const [editingTransaction, setEditingTransaction] = useState<FinanceTransaction | null>(null);
  useEffect(()=>{
    if(tab!=='tehran'||editingTransaction?.entrySource!=='tehran')return;
    const field=tehranEditorRef.current?.querySelector<HTMLInputElement>('input[name="counterparty"]');
    field?.focus({preventScroll:true});
    field?.scrollIntoView({block:'center',behavior:'instant'});
  },[tab,editingTransaction]);
  const [transactionAccountId,setTransactionAccountId]=useState("");
  useEffect(()=>setTransactionAccountId(""),[editingTransaction?.id,selectedId,tab,formKey]);
  const [, setReconciliation] = useState<{
    from: string; to: string; bankCount: number; systemCount: number; bankTotal: number; systemTotal: number;
    unmatchedBank: Array<{date:string;amount:number;description:string}>;
    unmatchedSystem: FinanceTransaction[];
  } | null>(null);
  const [permissions, setPermissions] = useState({canManage:false,canRecord:false,canExportTehran:false,canExportOfficialInvoices:false});
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void (async () => {
      try {
        const endpoint=tehranOnly?'/api/tehran-payments':`/api/finance${selectedId ? `?accountId=${encodeURIComponent(selectedId)}` : ""}`;
        const response = await fetch(endpoint, {cache:"no-store",signal:controller.signal});
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "دریافت اطلاعات مالی انجام نشد.");
        if (controller.signal.aborted) return;
        if(tehranOnly){
          setTehranPayments(data.tehranPayments||[]);
          setPermissions({canManage:false,canRecord:false,canExportTehran:data.permissions?.canExportTehran===true,canExportOfficialInvoices:false});
          setError('');
          return;
        }
        setPettyCounterpartySuggestions(Array.isArray(data.pettyCounterpartySuggestions)?data.pettyCounterpartySuggestions.filter((name:unknown)=>typeof name==='string'):[]);setCategoryRows(data.categories || []);setAccounts(data.accounts || []);setReportIds(ids=>ids.filter(id=>(data.accounts || []).some((a:FinanceAccount)=>a.id===id)));
        setPermissions({canManage:false,canRecord:false,canExportTehran:false,canExportOfficialInvoices:false,...data.permissions});
        if (!selectedId && data.accounts?.length) {
          setSelectedId((data.accounts.find((a:FinanceAccount)=>a.isActive) || data.accounts[0]).id);
          return;
        }
        setTransactions(data.transactions || []);setTehranPayments(data.tehranPayments||[]);setOfficialInvoices(data.officialInvoices||[]);
        setLoadedId(selectedId);
        setError("");
      } catch (cause) {
        if (!controller.signal.aborted) { if(tehranOnly){setTehranPayments([]);setPermissions({canManage:false,canRecord:false,canExportTehran:false,canExportOfficialInvoices:false});}setPettyCounterpartySuggestions([]);setLoadedId(""); setError(cause instanceof Error ? cause.message : "دریافت اطلاعات انجام نشد."); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [selectedId, refresh, tehranOnly]);
  const selected = accounts.find(a=>a.id===selectedId);
  const ready = !loading && loadedId===selectedId;
  // Keep only this account's edit snapshot mounted even if refreshing the list fails.
  const ledger = ready ? transactions.filter(t=>t.accountId===selectedId&&t.status!=='cancelled'&&!t.cancelledAt) : editingTransaction?.accountId===selectedId ? [editingTransaction] : [];
  const ledgerSelection=(()=>{try{return {rows:(financeLedgerSelection as FinanceLedgerSelector)(ledger,{accountId:selectedId,search:ledgerSearch,category:ledgerCategory,from:ledgerFrom,to:ledgerTo}),error:''};}catch(cause){return {rows:[] as FinanceTransaction[],error:cause instanceof Error?cause.message:'بازهٔ تاریخ دفتر معتبر نیست.'};}})();
  const visibleLedger=ledgerSelection.rows;
  const hasLedgerFilters=!!(ledgerSearch.trim()||ledgerCategory||ledgerFrom||ledgerTo);
  const ledgerPageCount=Math.max(1,Math.ceil(visibleLedger.length/ledgerLimit));
  const effectiveLedgerPage=Math.min(ledgerPage,ledgerPageCount-1);
  const displayedLedger=visibleLedger.slice(effectiveLedgerPage*ledgerLimit,(effectiveLedgerPage+1)*ledgerLimit);
  useEffect(()=>setLedgerPage(0),[selectedId,ledgerSearch,ledgerCategory,ledgerFrom,ledgerTo,ledgerLimit]);
  const chooseAccount = (id:string) => {setSelectedId(id);setLedgerLimit(10);setLedgerSearch("");setLedgerCategory("");setExpandedLedger(new Set());setEditingTransaction(null);setMessage("");};
  const mutate = async (payload:Record<string,unknown>) => {
    if (saving) return false;
    setSaving(true);setError("");setMessage("");
    try {
      const response = await fetch("/api/finance", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,ledgerAccountId:selectedId})});
      const data = await response.json();
      if (!response.ok) {if(response.status===409&&payload.action==='delete-transaction')setRefresh(n=>n+1);throw new Error(data.error || "ذخیره اطلاعات مالی انجام نشد.");}
      setPettyCounterpartySuggestions(Array.isArray(data.pettyCounterpartySuggestions)?data.pettyCounterpartySuggestions.filter((name:unknown)=>typeof name==='string'):[]);setCategoryRows(data.categories || []);setAccounts(data.accounts || []);setReportIds(ids=>ids.filter(id=>(data.accounts || []).some((a:FinanceAccount)=>a.id===id)));setTransactions(data.transactions || []);setTehranPayments(data.tehranPayments||[]);setOfficialInvoices(data.officialInvoices||[]);setLoadedId(selectedId);
      if (!selectedId && data.documentId && payload.action==="save-account") setSelectedId(data.documentId);
      setReconciliation(null);setExpenseReport(null);setCancelledHistory([]);setHistoryCursor(null);
      if(payload.action==='delete-account') {
        setEditingAccount(null);setEditingTransaction(null);
        if(payload.id===selectedId){setLoadedId("");setSelectedId(data.accounts?.[0]?.id || "");}
      }
      if(payload.action==='delete-transaction')setEditingTransaction(null);
      setMessage(payload.action==='set-invoice-received'?(payload.invoiceReceived?"دریافت فاکتور ثبت شد؛ مبلغ و مانده تغییری نکرد.":"فاکتور بدون تیک شد؛ برای پیگیری تحویل باقی می‌ماند."):payload.action==='save-tehran-payment'||payload.action==='update-tehran-payment'?"پرداخت تهران ذخیره و سابقهٔ تغییر ثبت شد.":"تغییرات ذخیره شد؛ مانده حساب به‌روز و سابقه تغییر ثبت شد.");
      return true;
    } catch(cause) {setError(cause instanceof Error?cause.message:"ذخیره انجام نشد؛ پیش از تکرار، فهرست را تازه کنید.");return false;}
    finally {setSaving(false);}
  };
  const deleteRecord = async (record:FinanceAccount | FinanceTransaction,accountAction:boolean) => {
    if(saving || deleting)return;
    setDeleting(true);setError("");
    try {
      let expectedRevision=record.revision,expectedLedgerRevision="",description:string,name="";
      if(accountAction){
        const response=await fetch(`/api/finance?deleteAccountId=${encodeURIComponent(record.id)}`,{cache:"no-store"});
        const data=await response.json();if(!response.ok)throw new Error(data.error || "پیش‌نمایش حذف دریافت نشد.");
        if(!data.preview.can_delete)throw new Error(data.preview.lock_reason);
        expectedRevision=data.preview.revision;name=data.preview.name;
        description=`حساب خالی «${name}» حذف می‌شود؛ سابقهٔ ممیزی حفظ می‌شود.`;
      }else{
        const response=await fetch(`/api/finance?cancelTransactionId=${encodeURIComponent(record.id)}`,{cache:"no-store"});
        const data=await response.json();if(!response.ok)throw new Error(data.error||"پیش‌نمایش ابطال دریافت نشد.");
        const preview=data.preview;expectedRevision=preview.revision;expectedLedgerRevision=preview.ledgerRevision;
        if(!Number.isSafeInteger(preview.currentBalance)||!Number.isSafeInteger(preview.projectedBalance))throw new Error("مانده دقیق نامشخص است؛ ابطال انجام نشد.");
        description=`گردش «${record.id}» باطل می‌شود. ${preview.entrySource==='tehran'?'جمع پرداخت تهران':'مانده حساب'} پیش از ابطال: ${formatFinanceNumber(preview.currentBalance)} ریال؛ اثر: ${formatFinanceNumber(preview.effect)} ریال؛ پس از ابطال: ${formatFinanceNumber(preview.projectedBalance)} ریال. اصل گردش و سابقه محفوظ می‌ماند.`;
      }
      const result=await openDialog({draftId:`finance-${accountAction?'delete-account':'cancel-transaction'}:${record.id}`,title:accountAction?"حذف حساب خالی":"ابطال تراکنش",description,tone:"danger",confirmLabel:accountAction?"حذف حساب خالی":"ابطال تراکنش",fields:[...(accountAction?[{name:"confirmName",label:"نام حساب را برای تأیید وارد کنید",hint:name,required:true}]:[]),{name:"reason",label:"دلیل ابطال / حذف",required:true,type:"textarea"}]});
      if(!result)return;
      if(await mutate({action:accountAction?"delete-account":"delete-transaction",id:record.id,expectedRevision,expectedLedgerRevision,confirmed:true,...result})){markFormCommitted(result);setMessage(accountAction?"حساب خالی حذف و سابقه ثبت شد.":(record as FinanceTransaction).entrySource==="tehran"?"پرداخت تهران باطل شد؛ اصل گردش و سابقه حفظ شد.":"تراکنش باطل شد؛ مانده به‌روز و اصل گردش حفظ شد.");}
    }catch(cause){setError(cause instanceof Error?cause.message:"حذف انجام نشد.");}
    finally{setDeleting(false);}
  };
  const loadExpenseReport=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();setError("");setExpenseReport(null);
    if(reportScope==='selected'&&!reportIds.length){setError('حداقل یک حساب یا تنخواه انتخاب کنید.');return;}
    setReportLoading(true);
    try{
      const query=new URLSearchParams({report:'expenses',from:reportFrom,to:reportTo,scope:reportScope});
      if(reportCategory)query.set('category',reportCategory);
      reportIds.forEach(id=>query.append('accountId',id));
      const response=await fetch(`/api/finance?${query}`,{cache:'no-store'});const data=await response.json();
      if(!response.ok)throw new Error(data.error || 'دریافت گزارش انجام نشد.');setExpenseReport(data.report);
    }catch(cause){setError(cause instanceof Error?cause.message:'گزارش دریافت نشد.');}
    finally{setReportLoading(false);}
  };
  const exportExpenseReport=async()=>{
    if(!expenseReport)return;
    try{
      const xlsx=await loadXlsx(),r=expenseReport;
      const sheet=xlsx.utils.aoa_to_sheet([['گزارش هزینه و دریافت','ریال'],['از تاریخ',r.from,'تا تاریخ',r.to],['حساب‌ها',r.accounts.map(a=>a.name).join('، '),'دسته',r.categoryFilter||'همه'],['جمع هزینه',r.totalExpense,'جمع دریافت',r.totalReceipt],['ردیف','دسته‌بندی','پرداخت (ریال)','دریافت (ریال)','تعداد تراکنش'],...r.categories.map((c,index)=>[index+1,c.category,c.expense,c.receipt,c.transactionCount])]);
      for(const address of ['B4','D4',...r.categories.flatMap((_,index)=>[`C${index+6}`,`D${index+6}`])]){const cell=sheet[address];if(cell?.t==='n'){cell.z='#,##0';cell.s={...cell.s,numFmt:'#,##0'};}}
      sheet['!bpaHeaderRow']=4;const book=xlsx.utils.book_new();xlsx.utils.book_append_sheet(book,sheet,'گزارش هزینه');await writeRtlWorkbook(book,'گزارش-هزینه-و-دریافت.xlsx');
    }catch{setError('خروجی اکسل آماده نشد.');}
  };
  const saveFinanceCategory=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const formElement=event.currentTarget,values=new FormData(formElement);
    if(await mutate({action:'save-category',id:editingCategory?.id,expectedRevision:editingCategory?.revision,name:values.get('name'),isActive:editingCategory?Boolean(editingCategory.isActive):true})){markFormCommitted(formElement);setEditingCategory(null);setFormKey(k=>k+1);setMessage('دسته‌بندی ذخیره شد.');}
  };
  const toggleFinanceCategory=async(category:(typeof categoryRows)[number])=>{
    if(category.isActive){const answer=await openDialog({title:'حذف دسته از انتخاب‌های جدید',description:`دسته «${category.name}» از فهرست انتخاب کنار گذاشته می‌شود؛ ${formatFinanceNumber(category.usageCount)} تراکنش قبلی و گزارش آن‌ها حفظ می‌شوند.`,confirmLabel:'حذف دسته',tone:'danger'});if(!answer)return;}
    if(await mutate({action:'save-category',id:category.id,expectedRevision:category.revision,name:category.name,isActive:!category.isActive})){setEditingCategory(null);setMessage(category.isActive?'دسته از انتخاب‌های جدید حذف شد؛ سوابق حفظ شدند.':'دسته دوباره فعال شد.');}
  };
  const saveAccount = async (event:FormEvent<HTMLFormElement>) => {
    event.preventDefault();const formElement=event.currentTarget,form=new FormData(formElement);
    if(await mutate({...Object.fromEntries(form),action:"save-account",id:editingAccount?.id,expectedRevision:editingAccount?.revision,isActive:form.get("isActive")!=="0"})) {
      markFormCommitted(formElement);setEditingAccount(null);setFormKey(k=>k+1);
    }
  };
  const saveTransaction = async (event:FormEvent<HTMLFormElement>,record?:FinanceTransaction,tehran=false) => {
    event.preventDefault();const formElement=event.currentTarget,form=new FormData(formElement);
    let reason="",reasonValues:Record<string,string>|null=null;
    const pettyCashEdit=record&&!tehran&&accounts.find(a=>a.id===record.accountId)?.accountType==='petty_cash'&&accounts.find(a=>a.id===form.get('accountId'))?.accountType==='petty_cash';
    if(record&&!pettyCashEdit){const answer=await openDialog({draftId:`finance-correction:${record.id}`,title:"دلیل اصلاح گردش",description:"تغییر مبلغ یا تاریخ همراه با مقادیر قبل و بعد ثبت می‌شود.",fields:[{name:"reason",label:"دلیل اصلاح",required:true,type:"textarea"}]});if(!answer)return;reasonValues=answer;reason=String(answer.reason||"");}
    if(await mutate({...Object.fromEntries(form),reason,isOfficialInvoice:form.get("isOfficialInvoice")==="on",action:tehran?(record?"update-tehran-payment":"save-tehran-payment"):(record?"update-transaction":"save-transaction"),id:record?.id,expectedRevision:record?.revision})) {
      markFormCommitted(formElement);if(reasonValues)markFormCommitted(reasonValues);setEditingTransaction(null);setFormKey(k=>k+1);
    }
  };
  const loadCancelledHistory=async(append=false)=>{
    setHistoryLoading(true);setError("");
    try{const q=new URLSearchParams({history:'cancelled'});if(append&&historyCursor)q.set('cursor',historyCursor);
      const response=await fetch(`/api/finance?${q}`,{cache:'no-store'}),data=await response.json();if(!response.ok)throw new Error(data.error||'دریافت سابقه انجام نشد.');
      setCancelledHistory(rows=>append?[...rows,...data.history]:data.history);setHistoryCursor(data.nextCursor);
    }catch(cause){setError(cause instanceof Error?cause.message:'دریافت سابقه انجام نشد.');}finally{setHistoryLoading(false);}
  };
  const exportLedger = async () => {
    if (!selected || !ready) return;
    setError("");
    try {
      const isPettyCash=selected.accountType==='petty_cash';
      const period=financeLedgerWindow(selected,ledger,ledgerFrom,ledgerTo);
      period.rows=(financeLedgerSelection as FinanceLedgerSelector)(ledger,{accountId:selectedId,search:ledgerSearch,category:ledgerCategory,from:ledgerFrom,to:ledgerTo});
      if(isPettyCash)period.rows.reverse();
      const orderLabel=isPettyCash?'قدیمی‌ترین گردش، زمان ثبت، شناسه':'جدیدترین گردش، زمان ثبت، شناسه';
      const xlsx=await loadXlsx();
      const sheet=xlsx.utils.aoa_to_sheet([
        ["دفتر گردش حساب",selected.name,"واحد مبالغ","ریال","از تاریخ",ledgerFrom||"همه","تا تاریخ",ledgerTo||"همه","دامنه و فیلتر",`همه نتایج فیلتر؛ جست‌وجو: ${ledgerSearch||"همه"}؛ دسته: ${ledgerCategory||"همه"}؛ ترتیب: ${orderLabel}`],
        ["مانده کل حساب در ابتدای بازه (پیش از فیلتر شرح/دسته)",period.openingBalance,"مانده کل حساب در پایان بازه (پیش از فیلتر شرح/دسته)",period.closingBalance],
        ["ردیف","تاریخ","طرف حساب","شرح","دسته‌بندی","دریافت","پرداخت","مانده پس از گردش","شماره سند","توضیحات","ثبت‌کننده","وضعیت تحویل فاکتور"],
        ...period.rows.map((r,index)=>[index+1,r.transactionDate,r.counterparty,r.description,r.category,r.debit,r.credit,r.runningBalance===null?'نامشخص':r.runningBalance,r.referenceNo,r.notes,r.createdByName,r.invoiceReceived?"فاکتور دریافت شد":"(بدون فاکتور)"])
      ]);
      for(const address of ['B2','D2',...period.rows.flatMap((_,index)=>[`F${index+4}`,`G${index+4}`,`H${index+4}`])]){const cell=sheet[address];if(cell?.t==='n'){cell.z='#,##0';cell.s={...cell.s,numFmt:'#,##0'};}}
      sheet["!bpaHeaderRow"]=2;const book=xlsx.utils.book_new();xlsx.utils.book_append_sheet(book,sheet,"دفتر گردش حساب");
      const rangeLabel=ledgerFrom?`-${ledgerFrom.replaceAll('/','-')}-تا-${ledgerTo.replaceAll('/','-')}`:'';
      const fileName=`گردش-${selected.name.replace(/[\\/:*?"<>|]/g,"-")}${rangeLabel}${hasLedgerFilters?"-فیلتر":""}.xlsx`;
      await writeRtlWorkbook(book,fileName,isPettyCash?pettyCashLedgerExportScope:'finance',isPettyCash?selected.id:undefined);
    } catch(cause) {setError(cause instanceof Error?cause.message:"ساخت خروجی اکسل انجام نشد؛ دوباره تلاش کنید.");}
  };
  
  const searchDocuments=(rows:FinanceTransaction[],query:string)=>rows.filter(row=>row.status!=='cancelled'&&!row.cancelledAt).filter(row=>normalizeFinanceSearch([row.transactionDate,row.accountName,row.counterparty,row.description,row.referenceNo,row.notes,row.debit,row.credit,row.createdByName].join(" ")).includes(normalizeFinanceSearch(query)));
  const tehranSelection=(()=>{
    try {
      const active=searchDocuments(tehranPayments.filter(row=>row.entrySource==='tehran'),tehranQuery);
      const rows=financeRowsInDateRange(active,tehranFrom,tehranTo) as FinanceTransaction[];
      return {rows,error:''};
    } catch(cause) {
      return {rows:[] as FinanceTransaction[],error:readableError(cause,'بازهٔ تاریخ دفتر معتبر نیست.')};
    }
  })();
  const visibleTehran=tehranSelection.rows;
  const clearTehranFilters=()=>{setTehranQuery('');setTehranFrom('');setTehranTo('');};
  const exportTehranPayments=async()=>{
    if(!ready||!permissions.canExportTehran||!visibleTehran.length)return;
    setError('');
    try{
      const xlsx=await loadXlsx();
      const rows=[...visibleTehran].reverse();
      const sheet=xlsx.utils.aoa_to_sheet([
        ['دفتر پرداخت تهران','واحد مبالغ: ریال','جست‌وجو',tehranQuery.trim()||'همه','از تاریخ',tehranFrom||'همه','تا تاریخ',tehranTo||'همه'],
        ['جمع پرداخت',rows.reduce((sum,row)=>sum+row.credit,0)],
        ['ردیف','طرف حساب','تاریخ','شرح ردیف','پرداخت (ریال)','فاکتور رسمی','ثبت‌کننده'],
        ...rows.map((row,index)=>[index+1,row.counterparty,row.transactionDate,row.description,row.credit,row.isOfficialInvoice?'بله':'خیر',row.createdByName]),
      ]);
      for(const [index] of rows.entries()){
        const cell=sheet['E'+(index+4)];
        if(cell?.t==='n')cell.z='#,##0';
      }
      if(sheet.B2?.t==='n')sheet.B2.z='#,##0';
      sheet['!bpaHeaderRow']=2;
      const book=xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(book,sheet,'پرداخت تهران');
      await writeRtlWorkbook(book,'پرداخت-تهران.xlsx',tehranPaymentsExportScope);
    }catch(cause){setError(readableError(cause,'خروجی اکسل پرداخت تهران آماده نشد.'));}
  };
  const invoiceSelection=(()=>{try{return {rows:searchDocuments(financeRowsInDateRange(officialInvoices,invoiceFrom,invoiceTo),invoiceQuery),error:""};}catch(cause){return {rows:[] as FinanceTransaction[],error:cause instanceof Error?cause.message:"بازه تاریخ معتبر نیست."};}})();
  const exportOfficialInvoices=async()=>{
    if(!ready||!permissions.canExportOfficialInvoices||invoiceSelection.error||!invoiceSelection.rows.length)return;
    setError('');
    try{
      const xlsx=await loadXlsx(),rows=invoiceSelection.rows;
      const sheet=xlsx.utils.aoa_to_sheet([["فاکتور رسمی","واحد مبالغ: ریال","از تاریخ",invoiceFrom||"همه","تا تاریخ",invoiceTo||"همه"],["جمع پرداخت",rows.reduce((sum,row)=>sum+row.credit,0),"جمع دریافت",rows.reduce((sum,row)=>sum+row.debit,0)],["ردیف","تاریخ","محل ثبت / حساب","طرف حساب","شرح ردیف","دریافت (ریال)","پرداخت (ریال)","شماره سند","توضیحات","ثبت‌کننده"],...rows.map((row,index)=>[index+1,row.transactionDate,row.accountName,row.counterparty,row.description,row.debit,row.credit,row.referenceNo,row.notes,row.createdByName])]);
      for(const address of ['B2','D2',...rows.flatMap((_,index)=>[`F${index+4}`,`G${index+4}`])]){const cell=sheet[address];if(cell?.t==='n'){cell.z='#,##0';cell.s={...cell.s,numFmt:'#,##0'};}}
      sheet["!bpaHeaderRow"]=2;const book=xlsx.utils.book_new();xlsx.utils.book_append_sheet(book,sheet,"فاکتور رسمی");await writeRtlWorkbook(book,"فاکتور-رسمی.xlsx",officialInvoicesExportScope);
    }catch(cause){setError(readableError(cause,"خروجی اکسل فاکتورهای رسمی آماده نشد."));}
  };
  const categories=categoryRows.filter(c=>c.isActive).map(c=>c.name);
  const accountTypeName=(type:string)=>type==="bank"?"بانک":type==="cash"?"صندوق نقدی":"تنخواه";
  const transactionForm=(record?:FinanceTransaction,tehran=false)=>(
    <FinanceAmountForm draftId={`finance-${tehran?'tehran':'transaction'}:${record?.id||'new'}`} key={`${record?.id || "new"}-${formKey}`} className="finance-edit-form" accounts={accounts} previous={record} independentLedger={tehran} onSubmit={event=>void saveTransaction(event,record,tehran)} aria-label={tehran?"ثبت پرداخت تهران":record?"ویرایش رکورد گردش":"ثبت گردش مالی"}>
      <fieldset disabled={saving || loading}>
        <legend>{tehran?(record?"ویرایش پرداخت تهران":"پرداخت از تهران"):record?"اصلاح رکورد گردش":"ثبت دریافت / پرداخت"}</legend>
        <p className="muted">{tehran?"پرداخت‌های تهران در دفتر مستقل ثبت می‌شوند و از ماندهٔ تنخواه‌ها کم نمی‌شوند. مبالغ به ریال است.":"مبالغ به ریال است. فقط یکی از دریافت یا پرداخت را وارد کنید."}</p>
        <div className="fields four">
          {!tehran&&<label>حساب <span className="field-required" aria-hidden="true">*</span><select name="accountId" required defaultValue={record?.accountId || selectedId} onChange={event=>setTransactionAccountId(event.target.value)}>
            <option value="">انتخاب حساب</option>{accounts.filter(a=>a.isActive || a.id===record?.accountId).map(a=><option key={a.id} value={a.id}>{a.name}{a.isActive?"":" (غیرفعال)"}</option>)}
          </select></label>}
          <JalaliDatePicker label="تاریخ" name="transactionDate" required defaultValue={record?.transactionDate||(tehran?today:undefined)}/>
          {tehran?<label>طرف حساب <span className="field-required" aria-hidden="true">*</span><input name="counterparty" required defaultValue={record?.counterparty||""} autoComplete="off" placeholder="نام طرف حساب"/></label>:accounts.find(a=>a.id===(transactionAccountId||record?.accountId||selectedId))?.accountType==='petty_cash'?<label>طرف حساب<input name="counterparty" defaultValue={record?.counterparty||""} autoComplete="off" list={pettyCounterpartyListId} placeholder="نام قبلی یا نام تازه"/><datalist id={pettyCounterpartyListId}>{pettyCounterpartySuggestions.map(name=><option key={name} value={name}/>)}</datalist></label>:<FinanceCounterpartyPicker key={transactionAccountId||record?.accountId||selectedId} initialId={!transactionAccountId||transactionAccountId===record?.accountId?record?.counterpartyId:undefined} originalText={!transactionAccountId||transactionAccountId===record?.accountId?record?.counterparty||"":""} readOnly={!!record&&(!transactionAccountId||transactionAccountId===record.accountId)}/>}
          {!tehran&&<label>دسته‌بندی<select name="category" defaultValue={record?.category || ""}><option value="">انتخاب</option>{[...new Set([...categories,...(record?.category?[record.category]:[])])].map(c=><option key={c}>{c}</option>)}</select></label>}
        </div>
        <p className="form-hint">فیلدهای دارای * الزامی‌اند؛ در هر ردیف فقط دریافت یا پرداخت را وارد کنید. واحد مبالغ ریال است.</p>
        <div className="fields four">
          <label>شرح ردیف <span className="field-required" aria-hidden="true">*</span><input name="description" required defaultValue={record?.description}/></label>
          <FinanceAmounts debit={record?.debit} credit={record?.credit} paymentOnly={tehran}/>
          <label>شماره سند<input name="referenceNo" defaultValue={record?.referenceNo}/></label>
        </div>
        <label className="finance-invoice-option"><input type="checkbox" name="isOfficialInvoice" defaultChecked={Boolean(record?.isOfficialInvoice)}/>فاکتور رسمی</label>
        <label className="full-field">توضیحات<textarea name="notes" defaultValue={record?.notes}/></label>
        <FinanceTransactionReview independentLedger={tehran}/>
        <div className="form-actions"><FinanceAmountSubmit className="primary" disabled={saving}>{saving?"در حال ذخیره…":record?"ذخیره اصلاحات":tehran?"ثبت پرداخت تهران":"ثبت گردش"}</FinanceAmountSubmit>{record&&<button type="button" className="secondary" onClick={()=>setEditingTransaction(null)}>انصراف</button>}</div>
      </fieldset>
    </FinanceAmountForm>
  );
  return (<section ref={workspaceRef} className="finance-workspace">
    {dialogNode}
    <div inert={deleting || undefined}>
    <div className="welcome-row compact"><div><p className="eyebrow">امور مالی</p><h1>{tehranOnly?'پرداخت از تهران':'بانک و تنخواه'}</h1>{!tehranOnly&&<p className="muted">حساب‌ها، دریافت‌ها و پرداخت‌ها با مانده مستقل و سابقه تغییرات.</p>}</div></div>
    {!tehranOnly&&<WorkspaceSubnav label="بخش مالی" items={auditFinanceTabs.filter(([id]) => id !== "transaction" || loading || permissions.canRecord).map(([id, label]) => ({ id, label }))} active={tab} onChange={value=>{if(!saving&&value!==tab)void requestWorkspaceChange(workspaceRef.current,()=>{setTab(value);setEditingTransaction(null);onTabChange?.(value);});}}/>}
    {error&&<div className="form-error" role="alert">{readableError(error)} <button type="button" disabled={saving} onClick={()=>{setRefresh(n=>n+1);}}>دریافت دوباره فهرست</button></div>}
    {message&&<div className="profile-success" role="status">{message}</div>}
    {tab!=='tehran'&&!(['ledger','transaction'].includes(tab)&&selected?.accountType==='petty_cash')&&<FinanceCounterpartiesPanel/>}
    {!tehranOnly&&<details className="panel"><summary>سابقهٔ گردش‌های باطل‌شده — فقط مشاهده</summary><button type="button" className="secondary" disabled={historyLoading} onClick={()=>void loadCancelledHistory()}>دریافت سابقهٔ ابطال</button>
      {cancelledHistory.length>0&&<div className="responsive-table"><SortableTable className="mobile-card-table"><thead><tr><th>شناسه اصل</th><th>حساب</th><th>وضعیت</th><th>تاریخ</th><th>شرح</th><th>دریافت</th><th>پرداخت</th><th>دلیل</th><th>ابطال‌کننده</th><th>زمان ابطال</th></tr></thead><tbody>{cancelledHistory.map(row=><tr key={row.id}><td dir="ltr">{row.id}</td><td>{row.accountName||row.accountId||"نامشخص"}</td><td>باطل‌شده؛ فقط مشاهده</td><td>{displayDigits(row.transactionDate)}</td><td>{row.description}</td><td>{formatFinanceNumber(row.debit)}</td><td>{formatFinanceNumber(row.credit)}</td><td>{row.cancellationReason}</td><td>{row.cancelledByName}</td><td>{displayDigits(row.cancelledAt||'')}</td></tr>)}</tbody></SortableTable></div>}{historyCursor&&<button type="button" disabled={historyLoading} onClick={()=>void loadCancelledHistory(true)}>سابقهٔ بیشتر</button>}
    </details>}
    {loading&&<div className="loading-skeleton" role="status" aria-label="در حال دریافت اطلاعات حساب"><b>در حال دریافت اطلاعات حساب…</b><span/><span/><span/></div>}
    {tab==="tehran"&&<>
      <article ref={tehranEditorRef} className="panel"><div className="panel-head"><div><h3>پرداخت از تهران</h3><p>دفتر مستقل پرداخت‌های تهران، بدون دریافت و بدون تغییر ماندهٔ تنخواه‌ها.</p></div></div>{(editingTransaction?permissions.canManage:permissions.canRecord)?transactionForm(editingTransaction||undefined,true):<p>ثبت یا ویرایش برای این حساب فعال نیست؛ فهرست قابل مشاهده است.</p>}</article>
      <div className="report-kpis"><article className="panel"><span>جمع کل پرداخت‌های تهران</span><strong>{formatFinanceNumber(tehranPayments.reduce((sum,row)=>sum+row.credit,0))}</strong><small>ریال</small></article><article className="panel"><span>جمع پرداخت در نتایج فیلتر</span><strong>{formatFinanceNumber(visibleTehran.reduce((sum,row)=>sum+row.credit,0))}</strong><small>{formatFinanceNumber(visibleTehran.length)} ردیف</small></article></div>
      <article className="panel table-panel"><div className="panel-head"><h3>دفتر پرداخت‌های تهران</h3>{permissions.canExportTehran&&
        <button type="button" className="secondary" disabled={!ready||saving||!visibleTehran.length} onClick={()=>void exportTehranPayments()}>دریافت اکسل پرداخت تهران</button>}</div>
        <div className="fields three">
          <JalaliDatePicker label="از تاریخ پرداخت تهران" allowTextInput value={tehranFrom} onChange={setTehranFrom}/>
          <JalaliDatePicker label="تا تاریخ پرداخت تهران" allowTextInput value={tehranTo} onChange={setTehranTo}/>
          <label className="table-search">جست‌وجوی پرداخت تهران<input type="search" value={tehranQuery} onChange={event=>setTehranQuery(event.target.value)} placeholder="طرف حساب، تاریخ، شرح یا مبلغ"/></label>
        </div>
        <p className="form-hint">{tehranFrom||tehranTo?'جست‌وجو در بازهٔ انتخابی است.':'جست‌وجو همهٔ تاریخ‌های ثبت‌شده را پوشش می‌دهد.'}</p>
        {tehranSelection.error&&<p className="form-error" role="alert">{tehranSelection.error}</p>}
        <CollectionFilterStatus resultCount={visibleTehran.length} loadedCount={tehranPayments.length} recordLabel="پرداخت تهران" active={!!(tehranQuery.trim()||tehranFrom||tehranTo)} onClear={clearTehranFilters}/><div className="responsive-table"><SortableTable className="mobile-card-table finance-document-table" rowLimit={documentLimit}><thead><tr><th>ردیف</th><th>طرف حساب</th><th>تاریخ</th><th>شرح ردیف</th><th>پرداخت (ریال)</th><th>فاکتور رسمی</th><th>عملیات</th></tr></thead><tbody>{visibleTehran.map((row,index)=><tr key={row.id}><td data-label="ردیف">{formatFinanceNumber(index+1)}</td><td data-label="طرف حساب">{row.counterparty}</td><td data-label="تاریخ">{displayDigits(row.transactionDate)}</td><td data-label="شرح ردیف">{row.description}<small className="table-subline">{row.createdByName}</small></td><td data-label="پرداخت (ریال)">{formatFinanceNumber(row.credit)}</td><td data-label="فاکتور رسمی">{row.isOfficialInvoice?"بله":"خیر"}</td><td data-label="عملیات">{permissions.canManage?<div className="finance-row-actions"><button type="button" className="secondary" disabled={saving} aria-label={`ویرایش پرداخت تهران ${row.description}`} onClick={()=>void requestWorkspaceChange(workspaceRef.current,()=>setEditingTransaction(row))}>ویرایش</button><button type="button" className="secondary red-text" disabled={saving||deleting} onClick={()=>void deleteRecord(row,false)}>ابطال</button></div>:"فقط مشاهده"}</td></tr>)}{!visibleTehran.length&&<tr><td colSpan={7} className="empty-cell">پرداختی مطابق این جست‌وجو ثبت نشده است.</td></tr>}</tbody></SortableTable></div>{visibleTehran.length>documentLimit&&<button type="button" className="secondary" onClick={()=>setDocumentLimit(n=>n+50)}>نمایش ۵۰ ردیف بیشتر</button>}</article>
    </>}
    {tab==="official-invoices"&&<>
      <article className="panel"><h3>فاکتور رسمی</h3><p>تراکنش‌های علامت‌خورده در ثبت دریافت / پرداخت و پرداخت از تهران. این فهرست ثبت مالی جدید ایجاد نمی‌کند.</p><div className="fields three"><JalaliDatePicker label="از تاریخ فاکتور" allowTextInput value={invoiceFrom} onChange={setInvoiceFrom}/><JalaliDatePicker label="تا تاریخ فاکتور" allowTextInput value={invoiceTo} onChange={setInvoiceTo}/><label>جست‌وجوی فاکتور رسمی<input type="search" value={invoiceQuery} onChange={event=>setInvoiceQuery(event.target.value)} placeholder="طرف حساب، حساب، شرح یا شماره سند"/></label></div><div className="form-actions">{permissions.canExportOfficialInvoices&&<button type="button" className="secondary" disabled={!ready||!!invoiceSelection.error||!invoiceSelection.rows.length} onClick={()=>void exportOfficialInvoices()}>دریافت اکسل فاکتور رسمی</button>}<button type="button" className="secondary" onClick={()=>{setInvoiceFrom("");setInvoiceTo("");setInvoiceQuery("");}}>نمایش همهٔ فاکتورها</button></div>{invoiceSelection.error&&<p className="form-error" role="alert">{invoiceSelection.error}</p>}</article>
      <div className="report-kpis"><article className="panel"><span>جمع پرداخت فاکتورهای رسمی</span><strong>{formatFinanceNumber(invoiceSelection.rows.reduce((sum,row)=>sum+row.credit,0))}</strong><small>ریال</small></article><article className="panel"><span>جمع دریافت فاکتورهای رسمی</span><strong>{formatFinanceNumber(invoiceSelection.rows.reduce((sum,row)=>sum+row.debit,0))}</strong><small>{formatFinanceNumber(invoiceSelection.rows.length)} ردیف</small></article></div>
      <article className="panel table-panel"><div className="responsive-table"><SortableTable className="mobile-card-table finance-document-table" rowLimit={documentLimit}><thead><tr><th>ردیف</th><th>تاریخ</th><th>محل ثبت / حساب</th><th>طرف حساب</th><th>شرح ردیف</th><th>دریافت (ریال)</th><th>پرداخت (ریال)</th><th>شماره سند</th></tr></thead><tbody>{invoiceSelection.rows.map((row,index)=><tr key={row.id}><td data-label="ردیف">{formatFinanceNumber(index+1)}</td><td data-label="تاریخ">{displayDigits(row.transactionDate)}</td><td data-label="محل ثبت / حساب">{row.accountName}</td><td data-label="طرف حساب">{row.counterparty||"—"}</td><td data-label="شرح ردیف">{row.description}<small className="table-subline">{row.createdByName}</small></td><td data-label="دریافت (ریال)">{formatFinanceNumber(row.debit)}</td><td data-label="پرداخت (ریال)">{formatFinanceNumber(row.credit)}</td><td data-label="شماره سند">{row.referenceNo||"—"}</td></tr>)}{!invoiceSelection.rows.length&&<tr><td colSpan={8} className="empty-cell">فاکتور رسمی مطابق این فیلتر ثبت نشده است.</td></tr>}</tbody></SortableTable></div>{invoiceSelection.rows.length>documentLimit&&<button type="button" className="secondary" onClick={()=>setDocumentLimit(n=>n+50)}>نمایش ۵۰ فاکتور بیشتر</button>}</article>
    </>}
    {tab==="expenses"&&<>
      <form data-no-unsaved-guard="true" className="panel" onSubmit={loadExpenseReport}><fieldset disabled={reportLoading || loading}>
        <legend>گزارش هزینه و دریافت</legend>
        <p className="muted">بر اساس تاریخ تراکنش، از ابتدای روز شروع تا پایان روز پایان. مانده آغازین در دریافت‌ها محاسبه نمی‌شود؛ همه مبالغ به ریال هستند.</p>
        <div className="fields three">
          <JalaliDatePicker label="از تاریخ" name="reportFrom" required value={reportFrom} onChange={v=>{setReportFrom(v);setExpenseReport(null);}}/>
          <JalaliDatePicker label="تا تاریخ" name="reportTo" required value={reportTo} onChange={v=>{setReportTo(v);setExpenseReport(null);}}/>
          <label>محدوده حساب‌ها<select value={reportScope} onChange={e=>{setReportScope(e.target.value);setExpenseReport(null);}}><option value="all">همه حساب‌ها و تنخواه‌ها</option><option value="selected">انتخاب چند حساب یا تنخواه</option></select></label>
          <label>دسته‌بندی<select value={reportCategory} onChange={e=>{setReportCategory(e.target.value);setExpenseReport(null);}}><option value="">همهٔ دسته‌بندی‌ها</option>{categoryRows.map(c=><option key={c.id} value={c.name}>{c.name}{c.isActive?'':' (غیرفعال)'}</option>)}<option value="بدون دسته‌بندی">بدون دسته‌بندی</option></select></label>
        </div>
        {reportScope==='selected'&&<fieldset><legend>حساب‌ها و تنخواه‌های موردنظر</legend><div className="finance-account-options">{accounts.map(account=><label key={account.id}><input type="checkbox" checked={reportIds.includes(account.id)} onChange={e=>{setReportIds(ids=>e.target.checked?[...ids,account.id]:ids.filter(id=>id!==account.id));setExpenseReport(null);}}/>{account.name}{account.isActive?'':' (غیرفعال)'}</label>)}</div></fieldset>}
        <div className="form-actions"><button className="primary" disabled={reportLoading}>{reportLoading?'در حال محاسبه…':'نمایش گزارش'}</button></div>
      </fieldset></form>
      {expenseReport&&<>
        <article className="panel"><h3>گزارش از {expenseReport.from} تا {expenseReport.to}</h3><p>حساب‌ها: {expenseReport.accounts.map(a=>a.name).join('، ') || 'حسابی تعریف نشده است'} · دسته‌بندی: {expenseReport.categoryFilter||'همه'}</p><p>{formatFinanceNumber(expenseReport.transactionCount)} تراکنش در این بازه</p><button type="button" className="secondary" onClick={()=>void exportExpenseReport()}>دریافت اکسل گزارش</button></article>
        <div className="report-kpis"><article className="panel"><span>جمع کل هزینه‌ها / پرداخت‌ها</span><strong>{formatFinanceNumber(expenseReport.totalExpense)}</strong><small>ریال</small></article><article className="panel"><span>جمع کل دریافت‌ها</span><strong>{formatFinanceNumber(expenseReport.totalReceipt)}</strong><small>ریال</small></article></div>
        <article className="panel table-panel"><div className="panel-head"><h3>دریافت و پرداخت به تفکیک دسته‌بندی</h3></div><div className="responsive-table"><SortableTable><thead><tr><th>ردیف</th><th>دسته‌بندی</th><th>پرداخت (ریال)</th><th>دریافت (ریال)</th><th>تعداد تراکنش</th></tr></thead><tbody>{expenseReport.categories.map((c,index)=><tr key={c.category}><td>{formatFinanceNumber(index+1)}</td><td>{c.category}</td><td>{formatFinanceNumber(c.expense)}</td><td>{formatFinanceNumber(c.receipt)}</td><td>{formatFinanceNumber(c.transactionCount)}</td></tr>)}{!expenseReport.categories.length&&<tr><td colSpan={5} className="empty-cell">در این بازه، حساب‌ها و دستهٔ انتخابی تراکنشی ثبت نشده است.</td></tr>}</tbody><tfoot><tr><th colSpan={2}>جمع</th><td>{formatFinanceNumber(expenseReport.totalExpense)}</td><td>{formatFinanceNumber(expenseReport.totalReceipt)}</td><td>{formatFinanceNumber(expenseReport.transactionCount)}</td></tr></tfoot></SortableTable></div></article>
      </>}
    </>}
    {tab==="categories"&&<>
      {permissions.canManage&&<DraftForm draftId={`finance-category:${editingCategory?.id||'new'}`} className="panel" key={`category-${editingCategory?.id||'new'}-${formKey}`} onSubmit={saveFinanceCategory}><fieldset disabled={saving || loading}><legend>{editingCategory?'ویرایش دسته‌بندی':'افزودن دسته‌بندی مالی'}</legend><label>نام دسته<input name="name" required maxLength={80} defaultValue={editingCategory?.name}/></label><p className="muted">تغییر نام، عنوان این دسته را در گردش‌های قبلی هم به‌روز می‌کند؛ مبلغ و تاریخ تراکنش تغییر نمی‌کند.</p><div className="form-actions"><button className="primary">ذخیره دسته</button>{editingCategory&&<button type="button" className="secondary" onClick={()=>setEditingCategory(null)}>انصراف از ویرایش دسته</button>}</div></fieldset></DraftForm>}
      <article className="panel table-panel"><div className="panel-head"><h3>دسته‌بندی‌های مالی و تنخواه</h3><p>جمع‌ها از گردش‌های فعال در تمام حساب‌ها و دوره‌ها محاسبه می‌شوند؛ گردش باطل‌شده فقط در سابقه است.</p></div><div className="responsive-table"><SortableTable><thead><tr><th>ردیف</th><th>نام دسته</th><th>تراکنش‌های مرتبط</th><th>جمع پرداخت (ریال)</th><th>جمع دریافت (ریال)</th><th>جمع مبالغ (ریال)</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>{categoryRows.map((c,index)=><tr key={c.id}><td>{formatFinanceNumber(index+1)}</td><td>{c.name}</td><td>{formatFinanceNumber(c.usageCount)}</td><td>{formatFinanceNumber(c.totalExpense)}</td><td>{formatFinanceNumber(c.totalReceipt)}</td><td>{formatFinanceNumber(Number(c.totalExpense)+Number(c.totalReceipt))}</td><td>{c.isActive?'فعال':'حذف‌شده از انتخاب‌ها'}</td><td>{permissions.canManage?<div className="finance-row-actions"><button type="button" className="secondary" disabled={saving} aria-label={`ویرایش دسته ${c.name}`} onClick={()=>setEditingCategory(c)}>ویرایش</button><button type="button" className="secondary" disabled={saving} aria-label={`${c.isActive?'حذف':'فعال‌سازی'} دسته ${c.name}`} onClick={()=>void toggleFinanceCategory(c)}>{c.isActive?'حذف':'فعال‌سازی مجدد'}</button></div>:'فقط مشاهده'}</td></tr>)}</tbody></SortableTable></div></article>
    </>}
    {tab==="accounts"&&<>
      {permissions.canManage&&<DraftForm draftId={`finance-account:${editingAccount?.id||'new'}`} key={`account-${editingAccount?.id || "new"}-${formKey}`} className="panel finance-account-form" onSubmit={saveAccount}>
        <fieldset disabled={saving || loading}><legend>{editingAccount?`ویرایش حساب ${editingAccount.name}`:"تعریف حساب جدید"}</legend>
          <div className="fields four">
            <label>نوع حساب<select name="accountType" defaultValue={editingAccount?.accountType || "petty_cash"}><option value="petty_cash">تنخواه</option><option value="bank">بانک</option><option value="cash">صندوق نقدی</option></select></label>
            <label>نام حساب<input name="name" required defaultValue={editingAccount?.name}/></label>
            <label>نام بانک<input name="bankName" defaultValue={editingAccount?.bankName}/></label>
            <label htmlFor="finance-opening-balance">مانده آغازین (ریال)<input type="text" inputMode="numeric" onChange={e=>{const input=e.currentTarget,formatted=moneyEdit(input.value,input.selectionStart??input.value.length);input.setCustomValidity(formatted.valid?"":"عدد صحیح غیرمنفی وارد کنید.");if(formatted.valid){input.value=formatted.text;input.setSelectionRange(formatted.caret,formatted.caret);}}} id="finance-opening-balance" name="openingBalance" defaultValue={editingAccount?.openingBalance ?? ""}/></label>
          </div>
          <div className="fields four">
            <label>شماره حساب<input name="accountNo" dir="ltr" defaultValue={editingAccount?.accountNo}/></label>
            <label>شماره کارت<input name="cardNo" dir="ltr" defaultValue={editingAccount?.cardNo}/></label>
            <label>شبا<input name="iban" dir="ltr" defaultValue={editingAccount?.iban}/></label>
            <label>وضعیت<select name="isActive" defaultValue={editingAccount?.isActive===0 || editingAccount?.isActive===false?"0":"1"}><option value="1">فعال</option><option value="0">غیرفعال</option></select></label>
          </div>
          {editingAccount&&<p className="muted">اصلاح مانده آغازین روی مانده فعلی و مانده تمام ردیف‌های این حساب اثر دارد؛ گردش‌های قبلی حفظ می‌شوند.</p>}
          <div className="form-actions"><button className="primary">{saving?"در حال ذخیره…":editingAccount?"ذخیره تغییرات حساب":"ذخیره حساب"}</button>{editingAccount&&<button type="button" className="secondary" onClick={()=>setEditingAccount(null)}>انصراف از ویرایش</button>}</div>
        </fieldset>
      </DraftForm>}
      <article className="panel table-panel"><div className="panel-head"><h3>حساب‌ها و تنخواه‌های تعریف‌شده</h3></div><div className="responsive-table"><SortableTable>
        <thead><tr><th>ردیف</th><th>نام / نوع</th><th>بانک</th><th>شماره حساب</th><th>شماره کارت / شبا</th><th>مانده آغازین (ریال)</th><th>مانده فعلی (ریال)</th><th>وضعیت</th><th>عملیات</th></tr></thead>
        <tbody>{accounts.map((a,index)=><tr key={a.id}><td>{formatFinanceNumber(index+1)}</td><td><b>{a.name}</b><small className="table-subline">{accountTypeName(a.accountType)}</small></td><td>{a.bankName || "—"}</td><td dir="ltr">{a.accountNo || "—"}</td><td dir="ltr">{a.cardNo || "—"}<small className="table-subline">{a.iban || "—"}</small></td><td>{formatFinanceNumber(a.openingBalance)}</td><td className={Number(a.balance)<0?"red-text":undefined}>{formatFinanceNumber(a.balance)}</td><td>{a.isActive?"فعال":"غیرفعال"}</td><td><div className="finance-row-actions">{permissions.canManage&&<button type="button" className="secondary" disabled={saving || loading} aria-label={`ویرایش حساب ${a.name}`} onClick={()=>{setEditingAccount(a);document.querySelector('.finance-account-form')?.scrollIntoView({behavior:'smooth',block:'start'});}}>ویرایش</button>}{permissions.canManage&&<button type="button" className="secondary red-text" disabled={saving || deleting || loading} aria-label={`حذف حساب ${a.name}`} onClick={()=>void deleteRecord(a,true)}>حذف کامل</button>}<button type="button" className="secondary" disabled={saving} onClick={()=>{chooseAccount(a.id);setTab("ledger");}}>گردش این حساب</button></div></td></tr>)}{!accounts.length&&!loading&&<tr><td colSpan={9} className="empty-cell">هنوز حسابی تعریف نشده است.</td></tr>}</tbody>
      </SortableTable></div></article>
    </>}
    {tab==="transaction"&&permissions.canRecord&&<article className="panel">{transactionForm()}</article>}
    {tab==="ledger"&&<>
      <article className="panel finance-ledger-heading">
        <label>انتخاب حساب یا تنخواه<select value={selectedId} disabled={saving || !!editingTransaction} onChange={e=>chooseAccount(e.target.value)}><option value="">انتخاب حساب</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}{a.isActive?"":" (غیرفعال)"}</option>)}</select></label>
        <details className="finance-export-period">
          <summary>خروجی اکسل حساب و انتخاب دوره</summary>
          <div className="finance-export-fields" inert={!!editingTransaction||undefined}>
            <JalaliDatePicker label="از تاریخ دفتر" allowTextInput value={ledgerFrom} onChange={value=>{if(!editingTransaction)setLedgerFrom(value);}}/>
            <JalaliDatePicker label="تا تاریخ دفتر" allowTextInput value={ledgerTo} onChange={value=>{if(!editingTransaction)setLedgerTo(value);}}/>
            <button className="secondary" type="button" disabled={!!editingTransaction||(!ledgerFrom&&!ledgerTo)} onClick={()=>{setLedgerFrom('');setLedgerTo('');}}>کل دوره</button>
            <button className="secondary" type="button" disabled={!selected || !ready || saving || !!ledgerSelection.error} onClick={()=>void exportLedger()}>دریافت اکسل دفتر گردش</button>
            <button className="secondary" type="button" disabled={!selected || !ready || saving || !!ledgerSelection.error} onClick={()=>void exportLedger()}>دریافت اکسل نتایج فیلتر</button>
            <p className="muted">برای بازهٔ دلخواه، هر دو تاریخ شمسی را با قالب ۱۴۰۵/۰۶/۰۱ وارد کنید یا از تقویم انتخاب کنید. «کل دوره» محدودیت تاریخ را پاک می‌کند.</p>
            <p className="muted">اکسل همهٔ نتایج فیلتر را {selected?.accountType==='petty_cash'?'از قدیمی به جدید':'با ترتیب دفتر'} صادر می‌کند. مانده‌های ابتدا و انتهای بازه مربوط به کل حساب پیش از فیلتر شرح و دسته‌اند.</p>
          </div>
        </details>
      </article>
      {selected&&<><h2>گردش و مانده {selected.name}</h2><p className="muted">مانده و جمع‌های زیر مربوط به کل حساب‌اند.</p><div className="report-kpis">
        {[["موجودی فعلی",selected.balance],["مانده آغازین",selected.openingBalance],["جمع دریافت",ledger.reduce((n,r)=>n+Number(r.debit),0)],["جمع پرداخت",ledger.reduce((n,r)=>n+Number(r.credit),0)]].map(([label,amount])=><article className="panel" key={String(label)}><span>{label}</span><strong className={ready&&Number(amount)<0?"red-text":undefined}>{ready?formatFinanceNumber(amount):"…"}</strong><small>ریال{ready&&Number(amount)<0?" · مانده منفی":""}</small></article>)}
      </div></>}
      <div className="panel finance-ledger-filters" role="search" aria-label="فیلتر گردش حساب"><label>جست‌وجو در گردش حساب<input type="search" value={ledgerSearch} disabled={!!editingTransaction} onChange={e=>{setLedgerSearch(e.target.value);setLedgerLimit(10);}} placeholder="شرح، طرف حساب، دسته، تاریخ یا شماره سند"/></label><label>دسته‌بندی<select value={ledgerCategory} disabled={!!editingTransaction} onChange={event=>{setLedgerCategory(event.target.value);setLedgerLimit(10);}}><option value="">همه دسته‌ها</option>{Array.from(new Set(ledger.map(row=>row.category))).filter(Boolean).sort((a,b)=>a.localeCompare(b,'fa')).map(category=><option key={category}>{category}</option>)}</select></label><button type="button" className="secondary" disabled={!!editingTransaction||(!hasLedgerFilters)} onClick={()=>{setLedgerSearch("");setLedgerCategory("");setLedgerFrom("");setLedgerTo("");setLedgerLimit(10);}}>پاک‌کردن فیلترها</button><p className="muted">{ready ? <>نمایش {formatFinanceNumber(displayedLedger.length)} ردیف از {formatFinanceNumber(visibleLedger.length)} نتیجهٔ جست‌وجو و {formatFinanceNumber(ledger.length)} گردش این حساب؛ مانده هر ردیف مربوط به کل حساب است؛ هر دو خروجی تمام نتایج همین فیلترها را با ترتیب دفتر، مستقل از صفحه، شامل می‌شوند.</> : "در حال دریافت گردش این حساب…"}</p>{ledgerSelection.error&&<p className="form-error" role="alert">{ledgerSelection.error}</p>}{hasLedgerFilters&&!ledgerSelection.error&&<div className="finance-filter-totals" role="status" aria-busy={!ready}>{ready?<><b>جمع نتایج فیلتر</b><span>{formatFinanceNumber(visibleLedger.length)} گردش</span><span>دریافت: {formatFinanceNumber(visibleLedger.reduce((sum,row)=>sum+Number(row.debit),0))} ریال</span><span>پرداخت: {formatFinanceNumber(visibleLedger.reduce((sum,row)=>sum+Number(row.credit),0))} ریال</span></>:<span>جمع نتایج تا دریافت موفق فهرست در دسترس نیست.</span>}</div>}{editingTransaction&&<p className="muted">ابتدا اصلاح گردش را ذخیره کنید یا انصراف دهید؛ فیلترها هنگام ویرایش ثابت می‌مانند. هنگام دریافت دوباره، ارقام قبلی تا پایان دریافت نمایش داده می‌شوند.</p>}</div>
      <article className="panel table-panel"><div className="panel-head"><div><h3>دفتر گردش حساب{selected?` ${selected.name}`:""}</h3><p>جدیدترین گردش در بالا است؛ مانده هر ردیف پس از همان گردش محاسبه شده است. همه مبالغ به ریال.</p></div></div><div className="responsive-table"><SortableTable className="mobile-card-table finance-ledger-table">
        <thead><tr><th>ردیف</th><th>تاریخ</th><th>طرف حساب</th><th>شرح / دسته</th><th>دریافت</th><th>پرداخت</th><th>مانده</th><th>سند / ثبت‌کننده</th><th>تحویل فاکتور</th><th>عملیات</th></tr></thead>
        <tbody>{displayedLedger.map((row,index)=><Fragment key={row.id}><tr className={expandedLedger.has(row.id)?"finance-row-expanded":""}><td data-label="ردیف">{formatFinanceNumber(effectiveLedgerPage*ledgerLimit+index+1)}</td><td data-label="تاریخ">{displayDigits(row.transactionDate)}</td><td data-label="طرف حساب">{row.counterparty || "—"}</td><td data-label="شرح / دسته"><b>{row.description}</b>{row.isOfficialInvoice&&<small className="badge blue">فاکتور رسمی</small>}<small className="table-subline">{row.category}</small>{row.notes&&<small className="table-subline">{row.notes}</small>}</td><td data-label="دریافت" className="green-text">{formatFinanceNumber(row.debit)}</td><td data-label="پرداخت" className="red-text">{formatFinanceNumber(row.credit)}</td><td data-label="مانده" className={Number(row.runningBalance)<0?"red-text":undefined}>{formatFinanceNumber(row.runningBalance)}</td><td data-label="سند / ثبت‌کننده">{row.referenceNo || "—"}<small className="table-subline">{row.createdByName}</small></td><td data-label="تحویل فاکتور"><label className="finance-invoice-received"><input type="checkbox" checked={Boolean(row.invoiceReceived)} disabled={!permissions.canManage || row.can_edit===false || saving || deleting || !!editingTransaction} aria-label={`فاکتور دریافت شد؛ ${row.description}؛ ${row.referenceNo || row.id}`} onChange={e=>void mutate({action:"set-invoice-received",id:row.id,expectedRevision:row.revision,invoiceReceived:e.target.checked})}/><span>فاکتور دریافت شد</span></label>{!row.invoiceReceived&&<small className="table-subline">بدون فاکتور</small>}</td><td data-label="عملیات">{permissions.canManage?<div className="finance-row-actions"><button className="secondary" type="button" aria-label={`ویرایش گردش ${row.description}`} disabled={saving} onClick={()=>setEditingTransaction(row)}>ویرایش</button><button type="button" className="secondary red-text" disabled={saving || deleting} aria-label={`ابطال گردش ${row.description}`} onClick={()=>void deleteRecord(row,false)}>ابطال</button></div>:"فقط مشاهده"}<button type="button" className="secondary finance-row-toggle" aria-expanded={expandedLedger.has(row.id)} aria-label={`جزئیات گردش ${row.description}`} onClick={()=>setExpandedLedger(previous=>{const next=new Set(previous);if(next.has(row.id))next.delete(row.id);else next.add(row.id);return next;})}>{expandedLedger.has(row.id)?"بستن جزئیات":"جزئیات بیشتر"}</button></td></tr>{editingTransaction?.id===row.id&&<tr className="finance-edit-row"><td colSpan={10}>{transactionForm(editingTransaction)}</td></tr>}</Fragment>)}
        {!visibleLedger.length&&<tr><td colSpan={10} className="empty-cell">{ledgerSelection.error?"بازهٔ تاریخ دفتر را اصلاح کنید.":loading?"در حال دریافت گردش…":!ready?"اطلاعات حساب دریافت نشد.":selected?(ledger.length?"گردشی مطابق جست‌وجو پیدا نشد.":"برای این حساب هنوز گردشی ثبت نشده است."):"حساب یا تنخواه را انتخاب کنید."}</td></tr>}</tbody>
      </SortableTable></div><nav className="finance-ledger-pagination" aria-label="صفحه‌بندی دفتر گردش"><label>تعداد ردیف دفتر در صفحه<select aria-label="تعداد ردیف دفتر در صفحه" value={ledgerLimit} disabled={!!editingTransaction} onChange={event=>setLedgerLimit(Number(event.target.value))}>{Array.from(new Set([10,25,50,100,ledgerLimit])).sort((a,b)=>a-b).map(size=><option key={size} value={size}>{formatFinanceNumber(size)}</option>)}</select></label><button className="secondary" type="button" aria-label="اولین صفحه دفتر" disabled={!!editingTransaction||effectiveLedgerPage===0} onClick={()=>setLedgerPage(0)}>اول</button><button className="secondary" type="button" aria-label="صفحه قبلی دفتر" disabled={!!editingTransaction||effectiveLedgerPage===0} onClick={()=>setLedgerPage(effectiveLedgerPage-1)}>قبلی</button><span role="status">صفحه {formatFinanceNumber(effectiveLedgerPage+1)} از {formatFinanceNumber(ledgerPageCount)}</span><button className="secondary" type="button" aria-label="صفحه بعدی دفتر" disabled={!!editingTransaction||effectiveLedgerPage>=ledgerPageCount-1} onClick={()=>setLedgerPage(effectiveLedgerPage+1)}>بعدی</button><button className="secondary" type="button" aria-label="آخرین صفحه دفتر" disabled={!!editingTransaction||effectiveLedgerPage>=ledgerPageCount-1} onClick={()=>setLedgerPage(ledgerPageCount-1)}>آخر</button></nav>{effectiveLedgerPage===0&&displayedLedger.length<visibleLedger.length&&<div className="finance-ledger-more"><button className="secondary" type="button" onClick={()=>setLedgerLimit(limit=>limit+10)}>نمایش ۱۰ گردش دیگر</button></div>}</article>
    </>}
      {tab==="reconciliation"&&<BankReconciliationPanel accounts={accounts}/>}
    </div></section>
  );
}
