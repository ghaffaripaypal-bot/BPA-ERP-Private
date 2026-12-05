"use client";
import {DraftForm,useDraftState} from '../FormDraft';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {formatBusinessTime,latinDigits} from '../../lib/locale-format.mjs';
import {parseAttendanceWorkbook} from '../../lib/attendance-workbook.mjs';
import {NumericInput} from '../NumericInput';
import {authorizedPrint} from '../../lib/access-output-client.mjs';

import {mergeOperationalRows} from "../../lib/operational-pagination.mjs";
import LeaveEntitlement from '../../components/LeaveEntitlement';
import type {EntitlementBalance} from '../../lib/leave-entitlement.mjs';
import {createPayrollResponseGate,payrollFormSnapshot} from "../../lib/payroll-response-state.mjs";
import {PAYROLL_INPUT_COLUMNS} from "../../lib/payroll-input-template.mjs";
import {PAYROLL_MONEY_POLICY,PAYROLL_MONEY_COLUMNS,assertPayrollInputTemplate,assertPayrollRialHeaders} from "../../lib/payroll-money-unit.mjs";
import {PersonnelIban} from "../../components/PersonnelIban";
import {PersonnelSupervisionEditor} from "./PersonnelSupervisionEditor";
import {groupDailyReportPenalties, type DailyReportPenalty} from '../../lib/daily-report-penalty-summary.mjs';
import {dailyReportPolicy} from '../../lib/daily-report-policy.mjs';
import "../../injection-workspace.css";
import {WorkspaceSubnav} from "../../components/Workspace";
import "../../design-system.css";
import "../../reports-uiux.css";
import {CollectionFilterStatus} from '../../components/CollectionFilterStatus';
import '../../components/collection-filter-status.css';
import {PayrollTableDisclosure} from '../../components/PayrollTableDisclosure';
import {SortableTable} from '../../components/SortableTable';
import {PersonnelWorkRecords} from '../../sections/ProductionEdits';
import {LeaveAmendmentReadback,amendmentReasonLimit,amendmentReasonRequired,amendmentRejectionReasonIssue,isPendingAmendment,type HrRequestAmendment,type LeaveAmendmentFields} from '../HrRequestAmendment';
import {CollectionTable} from "../../components/CollectionTable";
import {readableError} from "../../lib/ui-feedback.mjs";
import {advanceMatchesSearch,summarizePayrollAdvances} from "../../lib/payroll-advance.mjs";
import {moneyEdit} from "../../lib/money-input.mjs";
import {leaveCategoryLabels} from "../../lib/personnel-summary.mjs";
import {sortPersonnel,leaveBalanceLabel,LEAVE_DAY_MINUTES} from "../../lib/payroll-leave.mjs";
import {HrReviewTimeActions} from '../HrReviewTimeActions';
import {Time24Picker} from '../../components/Time24Picker';
import {markFormSaved,requestFormContextChange,requestWorkspaceChange} from "../../lib/form-context.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";


import {
  normalizeSelectSearch,
} from "../../lib/select-search.mjs";
import {
  isDailyLeaveStatus,
} from "../../lib/personnel-identity.mjs";




import type {MasterDefinition,PersonnelRecord,WorkShift,PayrollEntry,AttendanceRecord,PersonnelLeave,PayrollAdvance,PayrollImportBatch,PayrollTab} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,useActionDialog,formatNumber,jalaliMonths,toJalaliString,JalaliDatePicker,auditPayrollTabs} from "./WorkspaceShared";
import {ManualAttendance,PersonnelSummary,formatJalaliDateTime,jalaliDateRange,PayrollPeriodPicker} from './WorkspacePrivate';


type WorkflowLeave=PersonnelLeave&{hasSupervisor?:number;canReview?:boolean;canAdjustTime?:boolean;reviewClosed?:boolean;canCorrectAbsence?:boolean;rejectionReason?:string;
  canEditRequest?:boolean;amendment?:HrRequestAmendment<LeaveAmendmentFields>};
type LeaveSupervisors={assigned:{personnelId:string;supervisorUserId:string}[];accounts:{id:string;name:string;role:string}[]};
type TeamMember = Pick<PersonnelRecord, "id" | "personnelNo" | "fullName" | "department" | "jobTitle">;
type LeaveWriteScope = { all:boolean; personnelIds:string[] };
const noLeaveScope:LeaveWriteScope={all:false,personnelIds:[]};
const leaveStatusLabel=(leave:WorkflowLeave)=>{
  switch(leave.status){
    case "pending_supervisor": return leave.hasSupervisor?"در انتظار تأیید سرپرست":"در انتظار تعیین سرپرست";
    case "pending_manager": return "در انتظار تأیید نهایی مدیر";
    case "registered": return "ثبت‌شده";
    case "rejected": return "رد شده";
    default: return "لغو شده";
  }
};

type ShiftDefinition=Omit<WorkShift,"createdAt"|"updatedAt">;
const noShiftPermissions={canRecord:false,canEdit:false,canDelete:false};

export function PayrollView({
  initialTab = "reconciliation",
  onTabChange,
  leaveOnly=false,canViewOrgChart=false,focus,
}: {
  initialTab?: PayrollTab | "shifts";
  onTabChange?: (tab: PayrollTab) => void;
  leaveOnly?:boolean;
  canViewOrgChart?:boolean;
  focus?:{id:string;section:"leaves"|"work";token:number};
}) {
  const shiftsOnly=initialTab==="shifts";
  const [shiftPermissions,setShiftPermissions]=useState(noShiftPermissions);
  const { openDialog, dialogNode } = useActionDialog();
  useEffect(() => {
    if(!leaveOnly&&!shiftsOnly)void loadXlsx();
  }, [leaveOnly,shiftsOnly]);
  const [personnelDefinitions,setPersonnelDefinitions]=useState<MasterDefinition[]>([]);
  const [personnelDefinitionsLoading,setPersonnelDefinitionsLoading]=useState(true);
  const [personnelDefinitionsError,setPersonnelDefinitionsError]=useState(false);
  const [personnelDefinitionsAttempt,setPersonnelDefinitionsAttempt]=useState(0);
  useEffect(()=>{
    if(shiftsOnly)return;
    const controller=new AbortController();
    setPersonnelDefinitionsLoading(true);setPersonnelDefinitionsError(false);
    void (async()=>{
      try{
        const response=await fetch('/api/master-definitions',{cache:'no-store',signal:controller.signal});
        if(!response.ok)throw new Error('PERSONNEL_DEFINITIONS_FAILED');
        const data=await response.json() as {definitions?:MasterDefinition[]};
        if(!Array.isArray(data.definitions))throw new Error('PERSONNEL_DEFINITIONS_FAILED');
        if(!controller.signal.aborted)setPersonnelDefinitions(data.definitions);
      }catch{if(!controller.signal.aborted)setPersonnelDefinitionsError(true);}
      finally{if(!controller.signal.aborted)setPersonnelDefinitionsLoading(false);}
    })();
    return()=>controller.abort();
  },[personnelDefinitionsAttempt,shiftsOnly]);
  const activeDefinitions=useCallback((category:string)=>personnelDefinitions
    .filter(row=>row.category===category&&Boolean(row.isActive))
    .sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name,'fa')),[personnelDefinitions]);
  const personnelDepartments = useMemo(
    () => activeDefinitions("department").map((row) => row.name),
    [activeDefinitions],
  );
  const personnelJobTitles = useMemo(
    () => activeDefinitions("job_title").map((row) => row.name),
    [activeDefinitions],
  );
  const workspaceRef=useRef<HTMLElement>(null);
  const [canRecordWork,setCanRecordWork]=useState(false);
  const [tab, setTab] = useState<PayrollTab|"shifts"|"work"|"team">(leaveOnly?"leaves":initialTab);
  useEffect(() => { setTab(leaveOnly?focus?.section||"leaves":initialTab); }, [initialTab,leaveOnly,focus?.section,focus?.token]);
  const [personnel, setPersonnel] = useState<PersonnelRecord[]>([]);
  const [leavePersonnel,setLeavePersonnel]=useState<PersonnelRecord[]>([]);
  const [teamPersonnel,setTeamPersonnel]=useState<TeamMember[]>([]);
  const [leaveWriteScope,setLeaveWriteScope]=useState<LeaveWriteScope>(noLeaveScope);
  const [leaveEditScope,setLeaveEditScope]=useState<LeaveWriteScope|null>(null);
  const [shifts, setShifts] = useState<ShiftDefinition[]>([]);
  const [entries, setEntries] = useState<PayrollEntry[]>([]);
  const [dailyReportPenalties,setDailyReportPenalties]=useState<DailyReportPenalty[]>([]);
  const penaltyGroups=useMemo(()=>groupDailyReportPenalties(dailyReportPenalties),[dailyReportPenalties]);
  const [payrollPersonId,setPayrollPersonId]=useState("");
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [attendanceHistory,setAttendanceHistory]=useState<AttendanceRecord[] | null>(null);
  const [attendancePersonId,setAttendancePersonId]=useState('');
  const [attendanceFrom,setAttendanceFrom]=useState('');
  const [attendanceTo,setAttendanceTo]=useState('');
  const [attendanceHistoryLoading,setAttendanceHistoryLoading]=useState(false);
  const [attendanceHistoryPage,setAttendanceHistoryPage]=useState(1);
  const [attendanceHistoryMore,setAttendanceHistoryMore]=useState(false);
  const attendanceHistoryRequest=useRef<AbortController|null>(null);
  const payrollReadRequest=useRef<AbortController|null>(null);
  const [payrollPage,setPayrollPage]=useState(1);
  const [payrollComplete,setPayrollComplete]=useState(false);
  const [payrollHasMore,setPayrollHasMore]=useState(false);
  useEffect(()=>{attendanceHistoryRequest.current?.abort();setAttendanceHistory(null);setAttendanceHistoryMore(false);setAttendanceHistoryLoading(false);},[attendancePersonId,attendanceFrom,attendanceTo]);
  const [attendanceQuery, setAttendanceQuery] = useState("");
  const [attendancePageSize, setAttendancePageSize] = useState(20);
  const [attendanceVisibleCount, setAttendanceVisibleCount] = useState(20);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => setAttendancePageSize(media.matches ? 20 : 100);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => { setAttendanceVisibleCount(attendancePageSize); }, [attendanceQuery, attendancePageSize]);
  const [leaves, setLeaves] = useState<WorkflowLeave[]>([]);
  const [leaveBalances,setLeaveBalances]=useState<EntitlementBalance[]>([]);
  const [canManageLeaveEntitlements,setCanManageLeaveEntitlements]=useState(false);
  const [selectedLeave,setSelectedLeave]=useState<WorkflowLeave|null>(null);
  const requestEdit=tab==='leaves'&&selectedLeave?.canEditRequest===true;
  const editingApprovedRequest=requestEdit&&selectedLeave.status==='registered';
  const leaveDraftId=requestEdit?`payroll-leave-request:${selectedLeave.id}:${selectedLeave.revision}`:`payroll-leave:${tab}:${selectedLeave?.id||'new'}`;
  const [leavePersonId,setLeavePersonId]=useDraftState(leaveDraftId,'personnelId',selectedLeave?.personnelId||'');
  const [leavePersonQuery,setLeavePersonQuery]=useState('');
  useEffect(()=>{setLeavePersonQuery('');},[selectedLeave,tab]);
  const [leaveQuery,setLeaveQuery]=useState("");
  const [showCancelledLeaves,setShowCancelledLeaves]=useState(false);
  useEffect(()=>{
    if(leaveOnly&&focus?.section==="leaves")setLeaveQuery("");
  },[leaveOnly,focus?.section,focus?.token]);
  useEffect(()=>{setSelectedLeave(null);},[tab]);
  const [advances, setAdvances] = useState<PayrollAdvance[]>([]);
  const [selectedAdvance,setSelectedAdvance]=useState<PayrollAdvance|null>(null);
  const [advanceQuery,setAdvanceQuery]=useState("");
  const [missingAdvanceOnly,setMissingAdvanceOnly]=useState(false);
  const [advanceSearchScope,setAdvanceSearchScope]=useState<"record"|"personnel"|"recorder">("record");
  const [advanceVisibleCount,setAdvanceVisibleCount]=useState(50);
  useEffect(()=>setAdvanceVisibleCount(50),[advanceQuery,advanceSearchScope]);
  useEffect(()=>setSelectedAdvance(null),[tab]);
  const [importBatches, setImportBatches] = useState<PayrollImportBatch[]>([]);
  const attendanceNeedle = normalizeSelectSearch(attendanceQuery);
  const attendanceSource=attendanceHistory??attendance;
  const filteredAttendance = attendanceSource.filter(row => !attendanceNeedle || normalizeSelectSearch(
    `${row.workDate} ${row.personnelName} ${row.deviceCode} ${row.status} ${row.weekday} ${row.firstIn} ${row.lastOut}`,
  ).includes(attendanceNeedle));
  const displayedAttendance = filteredAttendance.slice(0, attendanceVisibleCount);
  const [permissions, setPermissions] = useState({
    canExport:false,canPrint:false,canDelete:false,
    canManage: false, canRecord:false,
    canEditPersonnel: false,
    canEditLeaves: false,
    canCreateLeaves: false,
  });
  const canWriteLeavePerson=(id:string)=>Boolean((permissions.canCreateLeaves||permissions.canEditLeaves)&&(leaveWriteScope.all||leaveWriteScope.personnelIds.includes(id)));
  const editScope=leaveEditScope??leaveWriteScope;
  const canEditLeavePerson=(id:string)=>Boolean(permissions.canEditLeaves&&(editScope.all||editScope.personnelIds.includes(id)));
  const canEditLeaveRequest=(row:WorkflowLeave)=>tab==='leaves'&&row.canEditRequest===true&&!isPendingAmendment(row.amendment?.status);
  const currentRequestWritable=requestEdit&&leaves.some(row=>row.id===selectedLeave.id&&row.revision===selectedLeave.revision&&canEditLeaveRequest(row));
  const canSelectLeavePerson=selectedLeave?requestEdit?(id:string)=>id===selectedLeave.personnelId:canEditLeavePerson:canWriteLeavePerson;
  const canSubmitLeave=selectedLeave?requestEdit?currentRequestWritable:permissions.canEditLeaves:permissions.canCreateLeaves;
  const leaveWritePeople=leavePersonnel.filter(person=>canSelectLeavePerson(person.id)&&(Boolean(person.isActive)||person.id===selectedLeave?.personnelId));
  if(selectedLeave&&canEditLeavePerson(selectedLeave.personnelId)&&!leaveWritePeople.some(person=>person.id===selectedLeave.personnelId))leaveWritePeople.push({id:selectedLeave.personnelId,fullName:selectedLeave.personnelName,personnelNo:'',isActive:false} as PersonnelRecord);
  const leavePersonNeedle=normalizeSelectSearch(leavePersonQuery);
  const leavePersonChoices=leaveWritePeople.filter(person=>person.id===leavePersonId||!leavePersonNeedle||normalizeSelectSearch(`${person.personnelNo} ${person.fullName}`).includes(leavePersonNeedle));
  const [selectedPerson, setSelectedPerson] = useState<PersonnelRecord | null>(
    null,
  );
  const personnelDefinitionsReady=!personnelDefinitionsLoading&&!personnelDefinitionsError
    &&Boolean(personnelDepartments.length||selectedPerson?.department)
    &&Boolean(personnelJobTitles.length||selectedPerson?.jobTitle);
  const personnelEditor=useRef<HTMLDetailsElement>(null);
  const personnelForm=useRef<HTMLFormElement>(null);
  const openPersonnelEditor=(person:PersonnelRecord|null)=>void requestFormContextChange(personnelForm.current,()=>{setSelectedPerson(person);if(personnelEditor.current)personnelEditor.current.open=true;requestAnimationFrame(()=>{personnelEditor.current?.scrollIntoView({block:"start",behavior:"smooth"});personnelForm.current?.querySelector<HTMLInputElement>("input")?.focus({preventScroll:true});});});
  const [selectedShift, setSelectedShift] = useState<ShiftDefinition | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<PayrollEntry | null>(null);
  const [payrollDraftPersonId,setPayrollDraftPersonId]=useState("");
  const canViewPayrollLeave=leavePersonnel.some(person=>person.id===payrollPersonId);
  useEffect(()=>setPayrollPersonId(selectedEntry?.personnelId||payrollDraftPersonId),[selectedEntry,payrollDraftPersonId]);
  const [periodLabel, setPeriodLabel] = useDraftState('payroll-period','periodLabel',
    toJalaliString(new Date()).slice(0, 7),
  );
  const todayJalali = toJalaliString(new Date());
  const [leaveType, setLeaveType] = useDraftState<"daily" | "hourly">(leaveDraftId,'leaveType',selectedLeave?.leaveType as "daily"|"hourly"||"daily");
  const [leaveStartDate, setLeaveStartDate] = useDraftState(leaveDraftId,'leaveDate',selectedLeave?.leaveDate||todayJalali);
  const [leaveEndDate, setLeaveEndDate] = useDraftState(leaveDraftId,'leaveEndDate',selectedLeave?.leaveEndDate||todayJalali);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshingPayroll,setRefreshingPayroll]=useState(false);
  const payrollResponses=useRef(createPayrollResponseGate());
  const advanceContextRef=useRef({advances,entries,periodLabel,personnel,permissions});
  // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
  advanceContextRef.current={advances,entries,periodLabel,personnel,permissions};
  const loadAttendanceHistory=async(page:number)=>{
    attendanceHistoryRequest.current?.abort();const controller=new AbortController();attendanceHistoryRequest.current=controller;
    setError('');setAttendanceHistoryLoading(true);
    try{
      const query=new URLSearchParams({personnelId:attendancePersonId,from:attendanceFrom,to:attendanceTo,pageSize:'100',page:String(page)});
      const response=await fetch(`/api/payroll-attendance?${query}`,{cache:'no-store',signal:controller.signal});const data=await response.json();
      if(!response.ok)throw new Error(data.error||'دریافت حضور و غیاب انجام نشد.');
      if(controller.signal.aborted)return;
      setAttendanceHistory(previous=>page>1?mergeOperationalRows(previous||[],data.attendance||[]):data.attendance||[]);
      setAttendanceHistoryPage(page);setAttendanceHistoryMore(Boolean(data.pagination?.hasMore));setAttendanceVisibleCount(page*100);
    }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'دریافت حضور و غیاب انجام نشد.');}
    finally{if(attendanceHistoryRequest.current===controller)setAttendanceHistoryLoading(false);}
  };
  const load = useCallback(async (page = 1, complete = false) => {
    const ticket=payrollResponses.current.begin();
    payrollReadRequest.current?.abort();const controller=new AbortController();payrollReadRequest.current=controller;
    if(page===1)setMissingAdvanceOnly(false);
    setError("");setRefreshingPayroll(true);
    try {
      const response = complete&&!leaveOnly&&!shiftsOnly
        ? await fetch("/api/payroll?complete=1",{cache:"no-store",signal:controller.signal})
        : await fetch(shiftsOnly?"/api/payroll?scope=shifts":leaveOnly?"/api/payroll?scope=leaves":`/api/payroll?pageSize=100&page=${page}`, { cache: "no-store",signal:controller.signal });
      const data = (await response.json()) as {
        pagination?:{page:number;pageSize:number;hasMore:boolean};
        snapshotComplete?:boolean;
        canRecordWork?:boolean;canReviewWork?:boolean;
        personnel?: PersonnelRecord[];
        leavePersonnel?: PersonnelRecord[];
        teamPersonnel?: TeamMember[];
        leaveWriteScope?:LeaveWriteScope;
        leaveEditScope?:LeaveWriteScope;
        shifts?: ShiftDefinition[];
        shiftPermissions?:typeof shiftPermissions;
        payrollEntries?: PayrollEntry[];
        dailyReportPenalties?:DailyReportPenalty[];
        attendance?: AttendanceRecord[];
        leaves?: WorkflowLeave[];
        supervisors?:LeaveSupervisors;
        supervisorPersonnel?:PersonnelRecord[];
        leaveBalances?:EntitlementBalance[];
        canManageLeaveEntitlements?:boolean;
        advances?: PayrollAdvance[];
        importBatches?: PayrollImportBatch[];
        permissions?: { canExport?:boolean;canPrint?:boolean;canDelete?:boolean;canManage: boolean; canRecord:boolean; canEditPersonnel: boolean; canEditLeaves: boolean;canCreateLeaves:boolean };
        error?: string;
      };
      if(!payrollResponses.current.isCurrent(ticket))return;
      if (!response.ok){
        if(leaveOnly && (response.status===401||response.status===403))setTeamPersonnel([]);
        if(shiftsOnly && (response.status===401||response.status===403)){
          setShifts([]);setSelectedShift(null);
          setShiftPermissions(noShiftPermissions);
        }
        throw new Error(data.error || (shiftsOnly?"دریافت فهرست شیفت‌ها انجام نشد.":"دریافت اطلاعات حقوق انجام نشد."));
      }
      setCanRecordWork(Boolean(data.canRecordWork||data.canReviewWork));
      setPersonnel(sortPersonnel(data.personnel || []));
      setLeavePersonnel(sortPersonnel(data.leavePersonnel || []));
      setTeamPersonnel(sortPersonnel(data.teamPersonnel || []));
      setLeaveWriteScope(data.leaveWriteScope??noLeaveScope);
      setLeaveEditScope(data.leaveEditScope??(data.teamPersonnel?noLeaveScope:null));
      setShifts(data.shifts || []);
      if(shiftsOnly)setShiftPermissions(data.shiftPermissions||noShiftPermissions);
      setEntries(previous=>page>1&&!complete?mergeOperationalRows(previous,data.payrollEntries||[]):data.payrollEntries||[]);
      setDailyReportPenalties(data.dailyReportPenalties||[]);
      setAttendance(previous=>page>1&&!complete?mergeOperationalRows(previous,data.attendance||[]):data.attendance||[]);
      setPayrollPage(page);setPayrollHasMore(Boolean(data.pagination?.hasMore));setPayrollComplete(complete?Boolean(data.snapshotComplete):page===1&&!data.pagination?.hasMore);
      setLeaves(data.leaves || []);
      setLeaveBalances(data.leaveBalances||[]);setCanManageLeaveEntitlements(Boolean(data.canManageLeaveEntitlements));
      setAdvances(data.advances || []);
      setImportBatches(data.importBatches || []);
      setPermissions(
        {canManage:false,canRecord:false,canEditPersonnel:false,canEditLeaves:false,canCreateLeaves:false,...data.permissions,canExport:!!data.permissions?.canExport,canPrint:!!data.permissions?.canPrint,canDelete:!!data.permissions?.canDelete},
      );
    } catch (loadError) {
      if(!payrollResponses.current.isCurrent(ticket))return;
      setError(
        loadError instanceof Error
          ? loadError.message
          : "دریافت اطلاعات حقوق انجام نشد.",
      );
    } finally {
      if(payrollResponses.current.isCurrent(ticket))setRefreshingPayroll(false);
    }
  }, [leaveOnly,shiftsOnly]);
  useEffect(() => {
    setSaving(false);
    void load();
    return()=>{payrollResponses.current.invalidate();payrollReadRequest.current?.abort();attendanceHistoryRequest.current?.abort();};
  }, [load]);
  const mutate = async (payload: Record<string, unknown>) => {
    const ticket=payrollResponses.current.begin();
    setRefreshingPayroll(false);
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(shiftsOnly?"/api/payroll?scope=shifts":leaveOnly?"/api/payroll?scope=leaves":"/api/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as {
        personnel?: PersonnelRecord[];
        leavePersonnel?: PersonnelRecord[];
        teamPersonnel?: TeamMember[];
        leaveWriteScope?:LeaveWriteScope;
        leaveEditScope?:LeaveWriteScope;
        shifts?: ShiftDefinition[];
        shiftPermissions?:typeof shiftPermissions;
        payrollEntries?: PayrollEntry[];
        dailyReportPenalties?:DailyReportPenalty[];
        attendance?: AttendanceRecord[];
        leaves?: WorkflowLeave[];
        supervisors?:LeaveSupervisors;
        supervisorPersonnel?:PersonnelRecord[];
        leaveBalances?:EntitlementBalance[];
        canManageLeaveEntitlements?:boolean;
        advances?: PayrollAdvance[];
        importBatches?: PayrollImportBatch[];
        permissions?: { canExport?:boolean;canPrint?:boolean;canDelete?:boolean;canManage:boolean; canRecord:boolean; canEditPersonnel:boolean; canEditLeaves:boolean;canCreateLeaves:boolean };
        operationSummary?: {
          status?:string;
          type?: string;
          totalRows?: number;
          matchedRows?: number;
          unmatchedRows?: number;
          unmatched?: string[];
          durationDays?: number;
          warning?:string;
          advanceNo?: string;
          installmentAmount?: number;
          omittedRows?: number;
        };
        error?: string;
      };
      if(!payrollResponses.current.isCurrent(ticket))return data.operationSummary;
      if (!response.ok) {
        if(leaveOnly && (response.status===401||response.status===403))setTeamPersonnel([]);
        throw new Error(data.error || "ذخیره انجام نشد.");
      }
      setPersonnel(sortPersonnel(data.personnel || []));
      setLeavePersonnel(sortPersonnel(data.leavePersonnel || []));
      if(data.teamPersonnel)setTeamPersonnel(sortPersonnel(data.teamPersonnel));
      setLeaveWriteScope(data.leaveWriteScope??noLeaveScope);
      setLeaveEditScope(data.leaveEditScope??(data.teamPersonnel?noLeaveScope:null));
      setShifts(data.shifts || []);
      if(shiftsOnly)setShiftPermissions(data.shiftPermissions||noShiftPermissions);
      setEntries(data.payrollEntries || []);
      setPayrollPage(1);setPayrollHasMore(false);setPayrollComplete((data.attendance?.length||0)<5000);
      setDailyReportPenalties(data.dailyReportPenalties||[]);
      setAttendance(data.attendance || []);
      setLeaves(data.leaves || []);
      setLeaveBalances(data.leaveBalances||[]);setCanManageLeaveEntitlements(Boolean(data.canManageLeaveEntitlements));
      setAdvances(data.advances || []);
      setImportBatches(data.importBatches || []);
      if(data.permissions)setPermissions({...data.permissions,canExport:!!data.permissions.canExport,canPrint:!!data.permissions.canPrint,canDelete:!!data.permissions.canDelete});
      setMessage("اطلاعات با سابقه ممیزی ذخیره شد.");
      return data.operationSummary;
    } catch (cause) {
      if(!payrollResponses.current.isCurrent(ticket))return;
      throw cause;
    } finally {
      if(payrollResponses.current.isCurrent(ticket))setSaving(false);
    }
  };
  const savePersonnel = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if(!personnelDefinitionsReady){setError('واحد و سمت معتبر را پس از دریافت تعاریف انتخاب کنید.');return;}
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({
        action: "save-personnel",
        id: selectedPerson?.id || "",
        personnelNo: form.get("personnelNo"),
        fullName: form.get("fullName"),
        department: form.get("department"),
        jobTitle: form.get("jobTitle"),
        mobile: form.get("mobile"),
        agreedSalary: form.get("agreedSalary"),
        employmentStartDate: form.get("employmentStartDate"),
        maritalStatus: form.get("maritalStatus"),
        childrenCount: form.get("childrenCount"),
        childrenStatus: form.get("childrenStatus"),
        insuranceHistory: form.get("insuranceHistory"),
        bankName: form.get("bankName"),
        cardNo: form.get("cardNo"),
        ...(form.has("iban")?{iban:form.get("iban")} : {}),
        accountHolderName: form.get("accountHolderName"),
        defaultShiftId: form.get("defaultShiftId"),
        serviceRoute: form.get("serviceRoute"),
        isActive: form.get("isActive") === "on",
      });
      markFormCommitted(formElement);
      setSelectedPerson(null);
      formElement.reset();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "پرونده پرسنلی ذخیره نشد.",
      );
    }
  };
  const changePersonnelArchive = async (person: PersonnelRecord) => {
    const archive = Boolean(person.isActive);
    if (archive) {
      const confirmed = await openDialog({
        title: "بایگانی پرسنل",
        description: `«${person.fullName}» از فهرست فعال خارج می‌شود؛ سوابق حقوق، حضور و غیاب و ممیزی حذف نمی‌شوند.`,
        confirmLabel: "بایگانی پرسنل",
        tone: "danger",
      });
      if (!confirmed) return;
    }
    try {
      await mutate({
        action: archive ? "archive-personnel" : "restore-personnel",
        id: person.id,
      });
      if (selectedPerson?.id === person.id) setSelectedPerson(null);
      setMessage(
        archive
          ? "پرسنل بایگانی شد؛ همه سوابق او محفوظ است."
          : "پرسنل به فهرست فعال بازگشت.",
      );
    } catch (archiveError) {
      setError(
        archiveError instanceof Error
          ? archiveError.message
          : "تغییر وضعیت پرسنل انجام نشد.",
      );
    }
  };
  const saveShift = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({
        action: "save-shift",
        id: selectedShift?.id || "",
        code: form.get("code"),
        name: form.get("name"),
        startTime: form.get("startTime"),
        endTime: form.get("endTime"),
        breakMinutes: form.get("breakMinutes"),
        isActive: (!shiftPermissions.canDelete && (!selectedShift||Boolean(selectedShift.isActive))) || form.get("isActive")==="on",
      });
      markFormCommitted(formElement);
      setSelectedShift(null);
      formElement.reset();
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "شیفت ذخیره نشد.",
      );
    }
  };
  const saveLeave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if(saving||!canSubmitLeave||(!requestEdit&&(!canSelectLeavePerson(leavePersonId)||(selectedLeave&&!canEditLeavePerson(selectedLeave.personnelId))))){setError('دسترسی ثبت یا ویرایش مرخصی این پرسنل فعال نیست.');return;}
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const reason=String(form.get('reason')??'').trim();
    if(editingApprovedRequest&&!reason){setError(amendmentReasonRequired);return;}
    try {
      const summary=await mutate({
        action: requestEdit?"edit-leave-request":selectedLeave?"update-leave":"save-leave",
        id: selectedLeave?.id,
        expectedRevision: selectedLeave?.revision,
        reason: requestEdit?reason:form.get("reason"),
        ...(!requestEdit?{personnelId:form.get("personnelId"),leaveCategory:tab==="absences"?"absence":form.get("leaveCategory")}:{}),
        leaveType,
        leaveDate: leaveStartDate,
        leaveEndDate: leaveType === "daily" ? leaveEndDate : leaveStartDate,
        startTime: form.get("startTime"),
        endTime: form.get("endTime"),
        notes: form.get("notes"),
      });
      markFormSaved(formElement);
      markFormCommitted(formElement);
      formElement.reset();
      setSelectedLeave(null);
      setLeavePersonId('');setLeavePersonQuery('');
      setLeaveType("daily");
      setLeaveStartDate(todayJalali);
      setLeaveEndDate(todayJalali);
      if(summary?.warning)setMessage(summary.warning);
      else if(editingApprovedRequest)setMessage('اصلاحیه برای تأیید ارسال شد. ثبت قبلی فعلاً مبنای سهمیه و حقوق است.');
      else if(summary?.status==="pending_supervisor")setMessage("درخواست برای تأیید سرپرست ثبت شد.");
      else if(summary?.status==="pending_manager")setMessage("درخواست برای تأیید نهایی مدیریت ارسال شد.");
      else if(requestEdit)setMessage('ویرایش درخواست ثبت شد.');
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "مرخصی ذخیره نشد.",
      );
    }
  };
  const editLeave=(leave:WorkflowLeave)=>{
    if(!canEditLeaveRequest(leave)&&!canEditLeavePerson(leave.personnelId))return;
    void requestWorkspaceChange(workspaceRef.current,()=>{
      setSelectedLeave(leave);
      document.getElementById("payroll-leave-form")?.scrollIntoView({behavior:"smooth",block:"start"});
    });
  };
  const cancelLeave=async(leave:PersonnelLeave)=>{
    if(!canEditLeavePerson(leave.personnelId))return;
    const answer=await openDialog({draftId:`payroll-cancel-leave:${leave.id}`,title:"حذف مرخصی",description:`مرخصی «${leave.personnelName}» در ${leave.leaveDate} از محاسبات کنار گذاشته می‌شود؛ رکورد و سابقهٔ ممیزی حفظ می‌شوند.`,tone:"danger",confirmLabel:"حذف از محاسبات",fields:[{name:"reason",label:"دلیل حذف",type:"textarea",required:true}]});
    if(!answer)return;
    try{await mutate({action:"cancel-leave",id:leave.id,expectedRevision:leave.revision,reason:answer.reason});markFormCommitted(answer);setMessage("مرخصی از محاسبات حذف شد؛ سابقه محفوظ است.");if(selectedLeave?.id===leave.id)setSelectedLeave(null);}
    catch(e){setError(e instanceof Error?e.message:"حذف مرخصی انجام نشد.");}
  };
  const correctAbsence=async(leave:WorkflowLeave)=>{
    if(!leave.canCorrectAbsence)return;
    const categories=['annual','sick','incentive'] as const;
    const answer=await openDialog({draftId:`payroll-correct-absence:${leave.id}`,title:"اصلاح غیبت به مرخصی",
      description:`${leave.personnelName} · ${displayDigits(leave.leaveDate)}. همین ثبت با همان تاریخ وارد گردش تأیید مرخصی می‌شود و دلیل اصلاح در سابقه می‌ماند.`,
      confirmLabel:"ارسال برای تأیید مرخصی",fields:[
        {name:'leaveCategory',label:'نوع مرخصی',type:'select',required:true,value:leaveCategoryLabels.annual,options:categories.map(category=>leaveCategoryLabels[category])},
        {name:'reason',label:'دلیل اصلاح',type:'textarea',required:true},
      ]});
    if(!answer)return;
    try{
      const leaveCategory=categories.find(category=>leaveCategoryLabels[category]===answer.leaveCategory);
      const result=await mutate({action:'correct-absence-to-leave',id:leave.id,expectedRevision:leave.revision,leaveCategory,reason:answer.reason});
      markFormCommitted(answer);
      if(selectedLeave?.id===leave.id)setSelectedLeave(null);
      setMessage(result?.status==='pending_supervisor'?"درخواست اصلاح‌شده برای تأیید سرپرست ثبت شد.":"درخواست اصلاح‌شده برای تأیید نهایی مدیریت ارسال شد.");
    }catch(error){setError(error instanceof Error?error.message:"اصلاح غیبت انجام نشد.");}
  };
  const decideLeave=async(leave:WorkflowLeave,reject:boolean)=>{
    if(!leave.canReview)return;
    const answer=await openDialog({draftId:`payroll-review-leave:${leave.id}`,
      title:reject?"رد درخواست مرخصی":"تأیید درخواست مرخصی",
      description:`${leave.personnelName} · ${displayDigits(leave.leaveDate)}`,
      tone:reject?"danger":undefined,confirmLabel:reject?"رد درخواست":"تأیید درخواست",
      fields:reject?[{name:"reason",label:"دلیل رد",type:"textarea",required:true}]:[]});
    if(!answer)return;
    try{
      const result=await mutate({action:reject?"reject-leave":"approve-leave",id:leave.id,expectedRevision:leave.revision,reason:answer.reason});
      markFormCommitted(answer);
      setMessage(result?.warning||(reject?"درخواست رد شد.":result?.status==="registered"?"مرخصی تأیید نهایی شد.":"درخواست برای تأیید نهایی ارسال شد."));
    }catch(e){setError(e instanceof Error?e.message:"ثبت نتیجهٔ بررسی انجام نشد.");}
  };
  const decideLeaveAmendment=async(leave:WorkflowLeave,reject:boolean)=>{
    const amendment=leave.amendment;
    if(saving||!amendment?.canReview||!isPendingAmendment(amendment.status))return;
    const title=reject?'رد اصلاحیه':'تأیید اصلاحیه';
    const answer=await openDialog({draftId:`payroll-review-leave-amendment:${amendment.id}:${amendment.revision}`,title,confirmLabel:title,
      description:`${leave.personnelName} · ${displayDigits(leave.leaveDate)}`,details:<LeaveAmendmentReadback amendment={amendment} current={leave}/>,
      tone:reject?'danger':undefined,fields:reject?[{name:'reason',label:'دلیل رد',type:'textarea',required:true,validate:amendmentRejectionReasonIssue}]:[]});
    if(!answer)return;
    try{
      const result=await mutate({action:reject?'reject-leave-amendment':'approve-leave-amendment',id:leave.id,amendmentId:amendment.id,expectedRevision:amendment.revision,reason:answer.reason});
      markFormCommitted(answer);
      setMessage(result?.warning||(reject?'اصلاحیه رد شد و مرخصی قبلی معتبر است.':amendment.status==='pending_manager'?'اصلاحیهٔ مرخصی تأیید نهایی شد.':'اصلاحیه برای تأیید نهایی ارسال شد.'));
    }catch(error){setError(error instanceof Error?error.message:'ثبت تصمیم اصلاحیه انجام نشد.');}
  };
  const savePayroll = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const submittedDraft=payrollFormSnapshot(form);
    try {
      await mutate({
        action: "save-payroll",
        id: selectedEntry?.id || "",
        periodLabel: form.get("periodLabel"),
        personnelId: form.get("personnelId"),
        workDays: form.get("workDays"),
        ...(canViewPayrollLeave?{reportedLeaveDays:form.get("reportedLeaveDays"),reportedLeaveMinutes:form.get("reportedLeaveMinutes"),totalLeaveUsedText:form.get("totalLeaveUsedText")}:{}),
        baseSalary: form.get("baseSalary"),
        ...(form.has("overtimeMonthlyBase")?{overtimeMonthlyBase:form.get("overtimeMonthlyBase")} : {}),
        overtimeMinutes: form.get("overtimeMinutes"),
        overtimeAmount: form.get("overtimeAmount"),
        undertimeMinutes: form.get("undertimeMinutes"),
        undertimeAmount: form.get("undertimeAmount"),
        lunchCost: form.get("lunchCost"),
        disciplinaryFine: form.get("disciplinaryFine"),
        performanceFine: form.get("performanceFine"),
        performanceReward: form.get("performanceReward"),
        advanceDeduction: form.get("advanceDeduction"),
        advanceSequence: form.get("advanceSequence"),
        insuranceDeduction: form.get("insuranceDeduction"),
        taxDeduction: form.get("taxDeduction"),
        otherEarnings: form.get("otherEarnings"),
        otherDeductions: form.get("otherDeductions"),
        serviceDriverCost: form.get("serviceDriverCost"),
        notes: form.get("notes"),
      });
      if(!formElement.isConnected||payrollFormSnapshot(new FormData(formElement))!==submittedDraft)return;
      markFormCommitted(formElement);
      setSelectedEntry(null);
      setPayrollDraftPersonId("");
      formElement.reset();
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "حقوق ذخیره نشد.",
      );
    }
  };
  const saveAdvance = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const summary = await mutate({
        action: selectedAdvance?"update-advance":"save-advance",
        id: selectedAdvance?.id,
        expectedRevision: selectedAdvance?.revision,
        personnelId: form.get("personnelId"),
        requestDate: form.get("requestDate"),
        amount: form.get("amount"),
        installmentCount: form.get("installmentCount"),
        firstDeductionPeriod: latinDigits(form.get("firstDeductionPeriod")),
        notes: form.get("notes"),
      });
      markFormSaved(formElement);
      markFormCommitted(formElement);
      formElement.reset();
      setSelectedAdvance(null);
      setMessage(
        summary?.advanceNo
          ? `مساعده ${summary.advanceNo} ${selectedAdvance?"ویرایش":"ثبت"} شد؛ مبلغ هر قسط ${formatNumber(summary.installmentAmount || 0)} ریال است.`
          : "مساعده ثبت شد.",
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "مساعده ذخیره نشد.");
    }
  };
  const editAdvance=(advance:PayrollAdvance)=>void requestWorkspaceChange(workspaceRef.current,()=>{
    const current=advanceContextRef.current;
    const fresh=current.advances.find(row=>row.id===advance.id);
    if(!fresh||!current.permissions.canEditPersonnel)return;
    setSelectedAdvance(fresh);document.getElementById("payroll-advance-form")?.scrollIntoView({behavior:"smooth",block:"start"});
  });
  const setAdvanceStatus = async (advance: PayrollAdvance, status: PayrollAdvance["status"]) => {
    if (status !== "active") {
      const confirmed = await openDialog({
        title: status === "settled" ? "تسویه مساعده" : "لغو مساعده",
        description: `وضعیت مساعده «${advance.advanceNo}» برای ${advance.personnelName} تغییر می‌کند و سابقه آن حذف نمی‌شود.`,
        confirmLabel: status === "settled" ? "ثبت تسویه" : "لغو مساعده",
        tone: status === "cancelled" ? "danger" : "default",
      });
      if (!confirmed) return;
    }
    try {
      await mutate({ action: "set-advance-status", id: advance.id, status });
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "وضعیت مساعده تغییر نکرد.");
    }
  };
  const visibleEntries = entries.filter(
    (entry) => !periodLabel || entry.periodLabel === periodLabel,
  );
  const recordedWorkDays = (entry: PayrollEntry) => Number(entry.workDays);
  const exportPayroll = async () => {
    if(!payrollComplete)return;
    const XLSX = await loadXlsx();
    const rows = visibleEntries.map((entry) => {
      const person = personnel.find((row) => row.id === entry.personnelId);
      return {
        دوره: entry.periodLabel,
        پرسنل: entry.personnelName,
        تاریخ_شروع_به_کار: person?.employmentStartDate || "",
        سمت: person?.jobTitle || "",
        وضعیت_تاهل: person?.maritalStatus || "",
        تعداد_فرزند: person?.childrenCount || 0,
        وضعیت_فرزندان: person?.childrenStatus || "",
        سوابق_بیمه: person?.insuranceHistory || "",
        بانک: person?.bankName || "",
        شماره_کارت: person?.cardNo || "",
        شماره_شبا: person?.iban || "",
        نام_صاحب_حساب: person?.accountHolderName || "",
        روز_کارکرد_ثبت_شده: entry.workDays,
        استحقاقی_روزانه: typeof entry.leaveDays!=="undefined"?entry.leaveDays:"دسترسی ندارید",
        استحقاقی_ساعتی_دقیقه: typeof entry.leaveMinutes!=="undefined"?entry.leaveMinutes:"دسترسی ندارید",
        استعلاجی_دقیقه: entry.approvedLeave?.sickMinutes ?? "دسترسی ندارید",
        تشویقی_دقیقه: entry.approvedLeave?.incentiveMinutes ?? "دسترسی ندارید",
        غیبت_ثبت_شده_دقیقه: entry.approvedLeave?.absenceMinutes ?? "دسترسی ندارید",
        مازاد_بدون_حقوق_دقیقه: entry.approvedLeave ? (entry.approvedLeave.unpaidMinutes ?? "نامشخص") : "دسترسی ندارید",
        مرخصی_گزارش_فایل_روز: typeof entry.reportedLeaveDays!=="undefined"?entry.reportedLeaveDays:"دسترسی ندارید",
        مرخصی_گزارش_فایل_دقیقه: typeof entry.reportedLeaveMinutes!=="undefined"?entry.reportedLeaveMinutes:"دسترسی ندارید",
        کل_مرخصی_استفاده_شده: typeof entry.totalLeaveUsedText!=="undefined"?entry.totalLeaveUsedText:"دسترسی ندارید",
        کارکرد_ثبت_شده: Number(recordedWorkDays(entry).toFixed(3)),
        اضافه_کار_دقیقه: entry.overtimeMinutes,
        "اضافه‌کار قابل پرداخت (ریال)": entry.unratedOvertimeMinutes ? "نیازمند محاسبه" : entry.overtimeAmount,
        "دقیقه تأییدشده در انتظار نرخ": entry.unratedOvertimeMinutes || 0,
        "وضعیت مبلغ حقوق": entry.unratedOvertimeMinutes ? "مبنای ماهانه نامشخص؛ ناخالص و خالص قبلی است" : "ثبت‌شده",
        "مبنای ماهانه اضافه‌کار (ریال)": entry.overtimeMonthlyBase ?? "",
        "دقیقه اضافه‌کار منبع": entry.sourceOvertimeMinutes ?? "",
        "مبلغ اضافه‌کار منبع (ریال)": entry.sourceOvertimeAmount ?? "",
        کسر_کار_دقیقه: entry.undertimeMinutes,
        "هزینه_ناهار (ریال)": entry.lunchCost,
        "جریمه_انضباطی (ریال)": entry.disciplinaryFine,
        "جریمه_عدم_گزارش_روزانه (ریال)":entry.dailyReportFine||0,
        "جریمه_عملکرد (ریال)": entry.performanceFine,
        "پاداش_عملکرد (ریال)": entry.performanceReward,
        "کسر_مساعده (ریال)": entry.advanceDeduction,
        نوبت_مساعده_سال: entry.advanceSequence,
        "سایر_کسورات (ریال)": entry.otherDeductions,
        "هزینه_سرویس_راننده (ریال)": entry.serviceDriverCost,
        "ناخالص (ریال)": entry.grossPay,
        "کسورات (ریال)": entry.totalDeductions,
        "خالص (ریال)": entry.netPay,
        توضیحات: entry.notes,
      };
    });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(rows),
      "حقوق و دستمزد",
    );
    const reconciliationExport = reconciliationRows.map((row) => ({
      پرسنل: row.personnelName,
      شناسه_دستگاه: row.deviceCode,
      کارکرد_حقوق_روز: row.payrollWorkDays,
      کارکرد_حضور_روز: row.attendanceDays,
      اضافه_کار_حقوق_دقیقه: row.payrollOvertime,
      اضافه_کار_دستگاه_دقیقه: row.attendanceOvertime??"نامشخص",
      کسرکار_حقوق_دقیقه: row.payrollUndertime,
      کسرکار_دستگاه_دقیقه: row.attendanceUndertime??"نامشخص",
      مرخصی_حقوق_دقیقه: row.canViewLeave?row.reportedLeaveMinutes:"دسترسی ندارید",
      مرخصی_دستگاه_دقیقه: row.canViewLeave?(row.attendanceLeaveMinutes??"نامشخص"):"دسترسی ندارید",
      مرخصی_ثبت_سامانه_دقیقه: row.canViewLeave?row.registeredLeaveMinutes:"دسترسی ندارید",
      نتیجه: row.status==="calculation-pending"?"نیازمند محاسبه تردد دستی":row.status === "matched" ? "تطبیق" : row.status === "attendance-only" ? "فقط در فایل دستگاه" : row.status === "attendance-missing" ? "فایل دستگاه وارد نشده" : `مغایرت: ${row.differences.join("، ")}`,
    }));
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(reconciliationExport),
      "مغایرت گیری",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-Payroll-${periodLabel.replaceAll("/", "-")}.xlsx`,
    );
  };
  const downloadPayrollInputTemplate = async () => {
    const spreadsheet=await loadXlsx();
    const workbook=spreadsheet.utils.book_new();
    const columns=PAYROLL_INPUT_COLUMNS;
    const sheet=spreadsheet.utils.aoa_to_sheet([columns.map(column=>column.label)]);
    sheet["!cols"]=columns.map(()=>({wch:24}));
    spreadsheet.utils.book_append_sheet(workbook,sheet,"قالب حقوق");
    spreadsheet.utils.book_append_sheet(workbook,spreadsheet.utils.aoa_to_sheet([
      ["راهنمای قالب ورودی حقوق",periodLabel],
      ["دوره", "فایل در دوره انتخاب‌شده وارد می‌شود؛ پیش از انتخاب فایل دوره را بررسی کنید."],
      ["واحد مالی","تمام مبالغ ریال؛ صفر صریح معتبر است. حقوق توافقی پرونده با کارکرد ماه مبنای محاسبه است."],
      ["ستون حذف‌شده","در همان شخص و ماه مقدار قبلی حفظ می‌شود؛ در ماه جدید همه ستون‌های مالی الزامی‌اند."],
      ["زمان","اضافه کار، کسر کار و مرخصی ساعتی: دقیقه عددی؛ روزهای کارکرد و مرخصی: روز عددی."],
      ["تاریخ شروع به کار","متن شمسی به صورت 1405/07/01؛ شماره پرسنلی، کارت و شبا را متن وارد کنید."],
      ["تهیه ورودی","سطر اول عنوان ستون است؛ هر پرسنل یک سطر. هیچ فرد یا مبلغ نمونه‌ای درج نشده است."],
      ["محاسبات","ناخالص، خالص و جریمه خودکار گزارش ورودی نیستند؛ گزارش خروجی سامانه قالب ورودی نیست."],
      ["مشخصات ثابت","مشخصات ثابت پرونده فقط با مقدار غیرخالی تغییر می‌کند؛ ستون تاهل/فرزند به صورت متاهل/2 است."],
    ]),"راهنما");
    await writeRtlWorkbook(workbook,`BPA-Payroll-Input-${periodLabel.replaceAll("/","-")}.xlsx`);
  };
  const tabs =
    leaveOnly ? [{id:"leaves",label:"ثبت مرخصی"},...(canRecordWork?[{id:"work",label:"اضافه‌کاری و مأموریت"}]:[]),{id:"absences",label:"ثبت غیبت"},{id:"manual-attendance",label:"تردد دستی و اصلاح"},...(teamPersonnel.length||tab==="team"?[{id:"team",label:"پرسنل زیرمجموعهٔ من"}]:[])] : initialTab === "shifts"
      ? [{ id: "shifts", label: "تعریف شیفت" }]
      : auditPayrollTabs.map(([id, label]) => ({ id, label }));
  const normalizeWorkbookText = (value: unknown) =>
    String(value ?? "")
      .trim()
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/[يى]/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/[\s‌_()（）:：\-/]+/g, "")
      .toLocaleLowerCase("fa-IR");
  const localizedNumber = (value: unknown) => {
    const normalized = String(value ?? "")
      .trim()
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/[٬,،]/g, "")
      .replace(/(\d)\/(\d)/g, "$1.$2")
      .replace(/[^\d.eE+-]/g, "");
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const leaveBreakdown = (value: unknown) => {
    const normalized = String(value ?? "")
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/(\d)\/(\d)/g, "$1.$2");
    const days = localizedNumber(normalized.match(/([\d.]+)\s*روز/)?.[1]);
    const hours = localizedNumber(normalized.match(/([\d.]+)\s*ساعت/)?.[1]);
    return { days, minutes: Math.round(hours * 60) };
  };
  const importPayroll = async (file?: File) => {
    if (!file) return;
    setSaving(true);
    setError("");
    try {
      const spreadsheet = await loadXlsx();
      const workbook = spreadsheet.read(await file.arrayBuffer(), { type: "array" });
      const normalizedFileName = file.name.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
      const sheetMonth = jalaliMonths.findIndex((month) => workbook.SheetNames[0]?.includes(month)) + 1;
      const yearToken = normalizedFileName.match(/(?:^|\D)(1[34]\d{2}|\d{2})(?:\D|$)/)?.[1] || "";
      const detectedYear = yearToken.length === 2 ? 1400 + Number(yearToken) : Number(yearToken);
      const importPeriod = detectedYear >= 1300 && detectedYear <= 1499 && sheetMonth
        ? `${detectedYear}/${String(sheetMonth).padStart(2, "0")}`
        : periodLabel;
      const matrix = spreadsheet.utils.sheet_to_json<unknown[]>(
        workbook.Sheets[workbook.SheetNames[0]],
        { header: 1, raw: false, defval: "" },
      );
      const headerIndex = matrix.findIndex((row) =>
        row.some((cell) => ["نامونامخانوادگی","نامپرسنل"].some(alias=>normalizeWorkbookText(cell).startsWith(alias))||normalizeWorkbookText(cell)==="پرسنل"),
      );
      if (headerIndex < 0) throw new Error("ستون «نام و نام خانوادگی» در فایل حقوق پیدا نشد.");
      assertPayrollInputTemplate(matrix[headerIndex]);
      assertPayrollRialHeaders(matrix[headerIndex]);
      const headers = matrix[headerIndex].map(normalizeWorkbookText);
      const columnIndex = (...aliases: string[]) => {
        const normalizedAliases = aliases.map(normalizeWorkbookText);
        const exact = headers.findIndex((header) => normalizedAliases.includes(header));
        return exact >= 0
          ? exact
          : headers.findIndex((header) => normalizedAliases.some((alias) => header.startsWith(alias)));
      };
      const indexes = {
        personnelNo: columnIndex("شماره پرسنلی", "کد پرسنلی"),
        personnelName: columnIndex("نام و نام خانوادگی", "نام پرسنل"),
        employmentStartDate: columnIndex("تاریخ شروع به کار", "تاریخ استخدام"),
        jobTitle: columnIndex("سمت"),
        maritalChildren: columnIndex("تاهل/فرزند", "تأهل/فرزند"),
        insuranceHistory: columnIndex("سوابق بیمه"),
        netPay: columnIndex("حقوق دریافتی", "خالص پرداختی"),
        cardNo: columnIndex("شماره کارت"),
        iban: columnIndex("شماره شبا"),
        bankName: columnIndex("بانک"),
        workDays: columnIndex("روزهای کارکرد"),
        overtime: columnIndex("ساعات اضافه کاری", "اضافه کاری"),
        overtimeMinutes: columnIndex("اضافه کار دقیقه"),
        undertimeMinutes: columnIndex("کسر کار دقیقه"),
        monthlyLeave: columnIndex("مرخصی مرداد", "مرخصی ماه"),
        totalLeave: columnIndex("کل مرخصی استفاده شده"),
        baseSalary: columnIndex(...PAYROLL_MONEY_COLUMNS.baseSalary),
        overtimeMonthlyBase: columnIndex(...PAYROLL_MONEY_COLUMNS.overtimeMonthlyBase),
        overtimeAmount: columnIndex(...PAYROLL_MONEY_COLUMNS.overtimeAmount),
        undertimeAmount: columnIndex(...PAYROLL_MONEY_COLUMNS.undertimeAmount),
        taxDeduction: columnIndex(...PAYROLL_MONEY_COLUMNS.taxDeduction),
        lunchCost: columnIndex(...PAYROLL_MONEY_COLUMNS.lunchCost),
        disciplinaryFine: columnIndex(...PAYROLL_MONEY_COLUMNS.disciplinaryFine),
        performanceFine: columnIndex(...PAYROLL_MONEY_COLUMNS.performanceFine),
        performanceReward: columnIndex(...PAYROLL_MONEY_COLUMNS.performanceReward),
        incentiveReward: columnIndex(...PAYROLL_MONEY_COLUMNS.otherEarnings),
        supplementaryInsurance: columnIndex(...PAYROLL_MONEY_COLUMNS.insuranceDeduction),
        otherDeductions: columnIndex(...PAYROLL_MONEY_COLUMNS.otherDeductions),
        serviceDriverCost: columnIndex(...PAYROLL_MONEY_COLUMNS.serviceDriverCost),
        advanceDeduction: columnIndex(...PAYROLL_MONEY_COLUMNS.advanceDeduction),
        advanceSequence: columnIndex("نوبت مساعده سال"),
        reportedLeaveDays: columnIndex("مرخصی گزارش روز"),
        reportedLeaveMinutes: columnIndex("مرخصی گزارش دقیقه"),
        accountHolderName: columnIndex("نام صاحب حساب"),
        notes: columnIndex("توضیحات"),
      };
      if(indexes.overtime>=0&&indexes.overtimeMinutes>=0)throw new Error("ستون اضافه‌کاری مبهم است؛ فقط یکی از ساعت یا دقیقه را در فایل حقوق نگه دارید.");
      const cell = (row: unknown[], index: number) => (index >= 0 ? row[index] : "");
      const rows = matrix.slice(headerIndex + 1).flatMap((row) => {
        const personnelName = String(cell(row, indexes.personnelName) || "").trim();
        if (!personnelName) return [];
        const maritalChildren = String(cell(row, indexes.maritalChildren) || "").trim().split(/[|/]/);
        const monthlyLeave = leaveBreakdown(cell(row, indexes.monthlyLeave));
        return [{
          personnelNo: String(cell(row, indexes.personnelNo) || "").trim(),
          personnelName,
          employmentStartDate: String(cell(row, indexes.employmentStartDate) || "").trim(),
          jobTitle: String(cell(row, indexes.jobTitle) || "").trim(),
          maritalStatus: maritalChildren[0]?.trim() || "",
          childrenCount: maritalChildren[1] === undefined ? "" : localizedNumber(maritalChildren[1]),
          insuranceHistory: String(cell(row, indexes.insuranceHistory) || "").trim(),
          cardNo: String(cell(row, indexes.cardNo) || "").trim(),
          iban: String(cell(row, indexes.iban) || "").trim(),
          bankName: String(cell(row, indexes.bankName) || "").trim(),
          ...(indexes.workDays>=0?{workDays:localizedNumber(cell(row,indexes.workDays))}:{}),
          ...(indexes.overtimeMonthlyBase>=0 && String(cell(row,indexes.overtimeMonthlyBase)??"").trim()?{overtimeMonthlyBase:localizedNumber(cell(row,indexes.overtimeMonthlyBase))}:{}),
          ...(indexes.overtimeMinutes>=0||indexes.overtime>=0?{overtimeMinutes:indexes.overtimeMinutes>=0?localizedNumber(cell(row,indexes.overtimeMinutes)):Math.round(localizedNumber(cell(row,indexes.overtime))*60)}:{}),
          ...(indexes.undertimeMinutes>=0?{undertimeMinutes:localizedNumber(cell(row,indexes.undertimeMinutes))}:{}),
          ...(indexes.reportedLeaveDays>=0?{reportedLeaveDays:localizedNumber(cell(row,indexes.reportedLeaveDays))}:indexes.monthlyLeave>=0?{reportedLeaveDays:monthlyLeave.days}:{}),
          ...(indexes.reportedLeaveMinutes>=0?{reportedLeaveMinutes:localizedNumber(cell(row,indexes.reportedLeaveMinutes))}:indexes.monthlyLeave>=0?{reportedLeaveMinutes:monthlyLeave.minutes}:{}),
          ...(indexes.totalLeave>=0?{totalLeaveUsedText:String(cell(row,indexes.totalLeave)||"").trim()}:{}),
          ...(indexes.advanceSequence>=0?{advanceSequence:localizedNumber(cell(row,indexes.advanceSequence))}:{}),
          ...(indexes.accountHolderName>=0?{accountHolderName:String(cell(row,indexes.accountHolderName)||"").trim()}:{}),
          ...(indexes.baseSalary>=0?{baseSalary:localizedNumber(cell(row,indexes.baseSalary))}:{}),
          ...(indexes.overtimeAmount>=0?{overtimeAmount:localizedNumber(cell(row,indexes.overtimeAmount))}:{}),
          ...(indexes.undertimeAmount>=0?{undertimeAmount:localizedNumber(cell(row,indexes.undertimeAmount))}:{}),
          ...(indexes.taxDeduction>=0?{taxDeduction:localizedNumber(cell(row,indexes.taxDeduction))}:{}),
          ...(indexes.lunchCost>=0?{lunchCost:localizedNumber(cell(row,indexes.lunchCost))}:{}),
          ...(indexes.disciplinaryFine>=0?{disciplinaryFine:localizedNumber(cell(row,indexes.disciplinaryFine))}:{}),
          ...(indexes.performanceFine>=0?{performanceFine:localizedNumber(cell(row,indexes.performanceFine))}:{}),
          ...(indexes.performanceReward>=0?{performanceReward:localizedNumber(cell(row,indexes.performanceReward))}:{}),
          ...(indexes.incentiveReward>=0?{otherEarnings:localizedNumber(cell(row,indexes.incentiveReward))}:{}),
          ...(indexes.supplementaryInsurance>=0?{insuranceDeduction:localizedNumber(cell(row,indexes.supplementaryInsurance))}:{}),
          ...(indexes.advanceDeduction>=0?{advanceDeduction:localizedNumber(cell(row,indexes.advanceDeduction))}:{}),
          ...(indexes.otherDeductions>=0?{otherDeductions:localizedNumber(cell(row,indexes.otherDeductions))}:{}),
          ...(indexes.serviceDriverCost>=0?{serviceDriverCost:localizedNumber(cell(row,indexes.serviceDriverCost))}:{}),
          ...(indexes.netPay>=0?{netPay:localizedNumber(cell(row,indexes.netPay))}:{}),
          ...(indexes.notes>=0?{notes:String(cell(row,indexes.notes)||"").trim()}:{}),
        }];
      });
      if (!rows.length) throw new Error("ردیف پرسنلی معتبری در فایل حقوق پیدا نشد.");
      if(importPeriod!==periodLabel){
        const confirmed=await openDialog({title:"تفاوت دورهٔ فایل حقوق",description:`دورهٔ انتخابی ${periodLabel} است؛ دورهٔ فایل ${importPeriod} تشخیص داده شد. با تأیید، اطلاعات در دورهٔ فایل ثبت می‌شود.`,confirmLabel:"تأیید ورود در دورهٔ فایل"});
        if(!confirmed)return;
      }
      const summary = await mutate({ action: "import-payroll", periodLabel: importPeriod, selectedPeriod:periodLabel,filePeriod:importPeriod,periodConfirmed:importPeriod!==periodLabel,sourceFile: file.name, rows });
      if (importPeriod !== periodLabel) setPeriodLabel(importPeriod);
      const unmatchedDetail = summary?.unmatched?.length ? ` موارد بی‌تطبیق: ${summary.unmatched.join("، ")}` : "";
      const omittedPayroll = Number(summary?.omittedRows || 0);
      setMessage(
        `${formatNumber(summary?.matchedRows || 0)} نفر از ${formatNumber(summary?.totalRows || rows.length)} ردیف فایل حقوق ثبت شدند؛ ${formatNumber(summary?.unmatchedRows || 0)} ردیف بی‌تطبیق بود.${unmatchedDetail}${omittedPayroll ? ` ${formatNumber(omittedPayroll)} ردیف انتهای فایل به‌خاطر سقف ورود پردازش نشد؛ فایل را چندبخشی کنید.` : ""}`,
      );
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "ورود فایل حقوق انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const importAttendance = async (file?: File) => {
    if (!file) return;
    setSaving(true);
    setError("");
    try {
      const XLSX = await loadXlsx();
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const raw = XLSX.utils.sheet_to_json<unknown[]>(
        workbook.Sheets[workbook.SheetNames[0]],
        { header: 1, raw: false, defval: "" },
      );
      const rows=parseAttendanceWorkbook(raw);
      const detectedAttendancePeriod = String(rows[0]?.workDate || "").slice(0, 7);
      const attendancePeriod = /^1[34]\d{2}\/\d{2}$/.test(detectedAttendancePeriod)
        ? detectedAttendancePeriod
        : periodLabel;
      if (attendancePeriod !== periodLabel) setPeriodLabel(attendancePeriod);
      const summary = await mutate({
        action: "import-attendance",
        periodLabel: attendancePeriod,
        sourceFile: file.name,
        rows,
      });
      const omittedAttendance = Number(summary?.omittedRows || 0);
      setMessage(
        `${formatNumber(summary?.matchedRows || 0)} ردیف از ${formatNumber(summary?.totalRows || rows.length)} رکورد اثر انگشت به پرونده پرسنلی متصل شد؛ ${formatNumber(summary?.unmatchedRows || 0)} ردیف بی‌تطبیق است.${omittedAttendance ? ` ${formatNumber(omittedAttendance)} ردیف انتهای فایل به‌خاطر سقف ورود پردازش نشد؛ فایل را چندبخشی کنید.` : ""}`,
      );
    } catch (importError) {
      setError(
        importError instanceof Error
          ? importError.message
          : "ورود فایل حضور‌وغیاب انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const reconciliationRows = useMemo(() => {
    type AttendanceAggregate = {
      personnelId: string;
      personnelName: string;
      deviceCode: string;
      workDates: Set<string>;
      overtimeMinutes: number;
      undertimeMinutes: number;
      hourlyLeaveMinutes: number;
      attendanceLeaveMinutes: number;
      calculationPending:boolean;
    };
    const attendanceByPerson = new Map<string, AttendanceAggregate>();
    for (const row of attendance.filter((item) => item.workDate.startsWith(`${periodLabel}/`))) {
      const key = row.personnelId || `device:${row.deviceCode || row.personnelName}`;
      const current = attendanceByPerson.get(key) || {
        personnelId: row.personnelId,
        personnelName: row.personnelName,
        deviceCode: row.deviceCode,
        workDates: new Set<string>(),
        overtimeMinutes: 0,
        undertimeMinutes: 0,
        hourlyLeaveMinutes: 0,
        attendanceLeaveMinutes: 0,
        calculationPending:false,
      };
      if (row.workedMinutes > 0 || row.firstIn || row.lastOut) current.workDates.add(row.workDate);
      current.calculationPending ||= Boolean(row.calculationPending);
      current.overtimeMinutes += Number(row.overtimeMinutes || 0);
      current.undertimeMinutes += Number(row.undertimeMinutes || 0);
      current.hourlyLeaveMinutes += Number(row.hourlyLeaveMinutes || 0);
      current.attendanceLeaveMinutes += Number(row.hourlyLeaveMinutes || 0);
      if (isDailyLeaveStatus(row.status)) current.attendanceLeaveMinutes += LEAVE_DAY_MINUTES;
      attendanceByPerson.set(key, current);
    }
    const registeredLeaveMinutes = new Map<string, number>();
    for (const leave of leaves.filter((item) => item.status === "registered" && item.leaveCategory!=="absence")) {
      let minutes = Number(leave.minutes || 0);
      if (leave.leaveType === "daily") {
        let covered: string[] = [];
        try {
          covered = JSON.parse(leave.coveredDates || "[]") as string[];
        } catch {
          covered = [leave.leaveDate];
        }
        if (!covered.length) covered = [leave.leaveDate];
        minutes = covered.filter((date) => date.startsWith(`${periodLabel}/`)).length * LEAVE_DAY_MINUTES;
      } else if (!leave.leaveDate.startsWith(`${periodLabel}/`)) {
        minutes = 0;
      }
      registeredLeaveMinutes.set(leave.personnelId, (registeredLeaveMinutes.get(leave.personnelId) || 0) + minutes);
    }
    const payrollByPerson = new Map(
      entries.filter((entry) => entry.periodLabel === periodLabel).map((entry) => [entry.personnelId, entry]),
    );
    const keys = new Set([...payrollByPerson.keys(), ...attendanceByPerson.keys()]);
    return [...keys].map((key) => {
      const canViewLeave=leavePersonnel.some(person=>person.id===key);
      const payroll = payrollByPerson.get(key);
      const device = attendanceByPerson.get(key);
      const reportedLeaveMinutes = Number(payroll?.reportedLeaveDays || 0) * LEAVE_DAY_MINUTES + Number(payroll?.reportedLeaveMinutes || 0);
      const registeredMinutes = registeredLeaveMinutes.get(key) || 0;
      const differences: string[] = [];
      if (payroll && device) {
        if (Math.abs(Number(payroll.overtimeMinutes || 0) - device.overtimeMinutes) > 1) differences.push("اضافه‌کار");
        if (Math.abs(Number(payroll.undertimeMinutes || 0) - device.undertimeMinutes) > 1) differences.push("کسرکار");
        if (canViewLeave && Math.abs(reportedLeaveMinutes - device.attendanceLeaveMinutes) > 1) differences.push("مرخصی");
      }
      const status = !payroll
        ? "attendance-only"
        : !device
          ? "attendance-missing"
          : device.calculationPending
            ? "calculation-pending"
            : differences.length
            ? "mismatch"
            : "matched";
      return {
        key,
        personnelName: payroll?.personnelName || device?.personnelName || "بدون نام",
        deviceCode: device?.deviceCode || "—",
        payrollWorkDays: Number(payroll?.workDays || 0),
        attendanceDays: device?.workDates.size || 0,
        payrollOvertime: Number(payroll?.overtimeMinutes || 0),
        attendanceOvertime: device?.calculationPending?null:(device?.overtimeMinutes || 0),
        payrollUndertime: Number(payroll?.undertimeMinutes || 0),
        attendanceUndertime: device?.calculationPending?null:(device?.undertimeMinutes || 0),
        canViewLeave,
        reportedLeaveMinutes,
        registeredLeaveMinutes: registeredMinutes,
        attendanceLeaveMinutes: device?.calculationPending?null:(device?.attendanceLeaveMinutes || 0),
        differences,
        status,
      };
    }).sort((left, right) => {
      const weight = (status: string) => status === "mismatch" ? 0 : status.includes("missing") ? 1 : 2;
      return weight(left.status) - weight(right.status) || left.personnelName.localeCompare(right.personnelName, "fa");
    });
  }, [attendance, entries, leaves, leavePersonnel, periodLabel]);
  const reconciliationMismatchCount = reconciliationRows.filter((row) =>
    row.status === "mismatch" || row.status === "attendance-missing" || row.status==="calculation-pending",
  ).length;
  const attendanceOnlyCount = reconciliationRows.filter(
    (row) => row.status === "attendance-only",
  ).length;
  const advanceSummary=summarizePayrollAdvances(advances,entries,periodLabel);
  const missingAdvanceIds=new Set(advanceSummary.missingPayrollIds);
  const showFinancialSummary=!leaveOnly&&tab!=="shifts"&&tab!=="work";
  const changeSummaryPeriod=(value:string)=>void requestWorkspaceChange(workspaceRef.current,()=>{setSelectedEntry(null);setPayrollDraftPersonId("");setPeriodLabel(value);});
  const showMissingAdvances=()=>void requestWorkspaceChange(workspaceRef.current,()=>{
    setAdvanceQuery("");setAdvanceSearchScope("record");setAdvanceVisibleCount(50);setMissingAdvanceOnly(true);
    setTab("advances");onTabChange?.("advances");
    requestAnimationFrame(()=>document.getElementById("payroll-advance-history")?.scrollIntoView({block:"start",behavior:"smooth"}));
  });
  const openAdvancePayroll=(advanceId:string)=>void requestWorkspaceChange(workspaceRef.current,()=>{
    const current=advanceContextRef.current,advance=current.advances.find(row=>row.id===advanceId);
    if(!advance||!current.permissions.canRecord)return;
    // Recheck current state after the guard; never create a second row or guess deductions.
    const existing=current.entries.find(row=>row.personnelId===advance.personnelId&&row.periodLabel===current.periodLabel);
    if(!existing&&(!summarizePayrollAdvances(current.advances,current.entries,current.periodLabel).missingPayrollIds.includes(advanceId)||!current.personnel.some(person=>person.id===advance.personnelId&&Boolean(person.isActive))))return;
    setSelectedEntry(existing||null);setPayrollDraftPersonId(existing?"":advance.personnelId);
    setTab("payroll");onTabChange?.("payroll");
    requestAnimationFrame(()=>document.getElementById("payroll-entry-form")?.scrollIntoView({block:"start",behavior:"smooth"}));
  });
  const openPayrollEntry=(entryId:string)=>void requestWorkspaceChange(workspaceRef.current,()=>{
    const current=advanceContextRef.current,entry=current.entries.find(row=>row.id===entryId);
    if(!current.permissions.canRecord||!entry)return;
    setSelectedEntry(entry);setPeriodLabel(entry.periodLabel);
  });
  const advancePeople = new Map(personnel.map(person => [person.id,person]));
  const filteredAdvances=advances.filter(advance=>missingAdvanceOnly?missingAdvanceIds.has(advance.id):advanceMatchesSearch(advance,advancePeople.get(advance.personnelId),advanceQuery,advanceSearchScope));
  const selectedLeaveId=leaveOnly&&focus?.section==="leaves"?focus.id:"";
  const filteredLeaves=leaves.filter(leave=>
    (tab==="absences"?leave.leaveCategory==="absence":leave.leaveCategory!=="absence")&&
    (showCancelledLeaves||leave.status!=="cancelled")&&
    normalizeSelectSearch(`${leave.personnelName} ${personnel.find(p=>p.id===leave.personnelId)?.personnelNo||""} ${leave.leaveDate} ${leave.leaveEndDate} ${leaveCategoryLabels[leave.leaveCategory||"annual"]} ${leave.notes}`).includes(normalizeSelectSearch(leaveQuery)))
    .sort((a,b)=>Number(b.id===selectedLeaveId)-Number(a.id===selectedLeaveId));
  return (
    <section ref={workspaceRef} className="payroll-page" data-personnel-requests={leaveOnly || undefined}>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">{shiftsOnly?"تعاریف پایه":leaveOnly?"حقوق و دستمزد":"پرونده پرسنلی، کارکرد و کسورات"}</p>
          <h1>{leaveOnly?"درخواست‌های پرسنلی":tab === "shifts" ? "تعریف شیفت‌ها" : "حقوق و دستمزد"}</h1>
          {!leaveOnly&&initialTab!=="shifts"&&<p className="muted" data-payroll-money-policy>واحد ذخیره و ورود مبالغ حقوق و مساعده: {PAYROLL_MONEY_POLICY.label}؛ فایل دارای تومان یا واحد دیگر پذیرفته نمی‌شود.</p>}
          <p className="muted">
            {shiftsOnly?"ساعت شروع، پایان و استراحت شیفت‌های کاری را اینجا ببینید.":leaveOnly?(canRecordWork?"برای ثبت درخواست، مرخصی یا اضافه‌کاری و مأموریت را انتخاب کنید.":"برای ثبت یا پیگیری، نوع درخواست را انتخاب کنید."):"پرونده ثابت پرسنل یک‌بار تکمیل می‌شود؛ فایل حقوق و حضور‌وغیاب هر ماه وارد و ردیف‌های متفاوت برای بررسی جدا می‌شوند."}
          </p>
        </div>
        <button type="button" className="secondary" data-payroll-refresh disabled={saving||refreshingPayroll} onClick={()=>{setError("");void load();}}>{refreshingPayroll?"در حال تازه‌سازی…":"تازه‌سازی اطلاعات"}</button>
        {!leaveOnly&&!shiftsOnly&&<div className="row-actions">
          {permissions.canExport&&<button type="button" className="secondary" disabled={!payrollComplete||refreshingPayroll} onClick={exportPayroll}>
            خروجی Excel
          </button>}
          {permissions.canPrint&&<button
            type="button"
            className="secondary"
            onClick={() => void authorizedPrint('payroll')}
          >
            چاپ / PDF
          </button>}
        </div>}
      </div>
      {<WorkspaceSubnav
        label={shiftsOnly?"تعاریف پایه":leaveOnly?"نوع درخواست پرسنلی":"بخش‌های حقوق"}
        items={tabs}
        active={tab}
        onChange={(id)=>{if(!saving&&id!==tab&&tabs.some(item=>item.id===id))void requestWorkspaceChange(workspaceRef.current,()=>{setTab(id as typeof tab);if(id!=="shifts"&&id!=="team")onTabChange?.(id as PayrollTab);});}}
      />}
      {(error || message) && (
        <div className={error ? "form-error" : "profile-success"}>
          {error ? readableError(error) : message}
        </div>
      )}
      {!leaveOnly&&!shiftsOnly&&<div className="notice" role="status" aria-live="polite">
        {refreshingPayroll?"در حال دریافت اطلاعات؛ لطفاً منتظر بمانید…":payrollComplete?"اطلاعات حقوق و حضور و غیاب کامل دریافت شد.":`صفحهٔ ${formatNumber(payrollPage)} دریافت شد؛ ${formatNumber(entries.length)} ردیف حقوق و ${formatNumber(attendance.length)} تردد دریافت‌شده. جست‌وجو در ردیف‌های دریافت‌شده است؛ جمع و تطبیق پس از دریافت کامل نمایش داده می‌شوند.`}
        {payrollHasMore&&<button type="button" className="secondary" disabled={refreshingPayroll||saving} onClick={()=>void load(payrollPage+1)}>دریافت صفحهٔ بعد</button>}
        {!payrollComplete&&<button type="button" className="secondary" disabled={refreshingPayroll||saving} onClick={()=>void load(1,true)}>دریافت کامل برای محاسبه و خروجی</button>}
      </div>}
      {tab==='work'&&canRecordWork&&<PersonnelWorkRecords DatePicker={JalaliDatePicker} focus={focus?.section==="work"?focus:undefined}/>}
      {leaveOnly&&tab==="team"&&<article className="panel table-panel">
        <h3>پرسنل زیرمجموعهٔ من</h3>
        {teamPersonnel.length ? <div className="responsive-table">
          <CollectionTable label="پرسنل زیرمجموعهٔ من" pageSize={20}>
            <thead><tr><th>شماره پرسنلی</th><th>نام</th><th>واحد</th><th>سمت</th></tr></thead>
            <tbody>{teamPersonnel.map(person=><tr key={person.id}>
              <td><bdi>{person.personnelNo}</bdi></td><td>{person.fullName}</td>
              <td>{person.department||"—"}</td><td>{person.jobTitle||"—"}</td>
            </tr>)}</tbody>
          </CollectionTable>
        </div> : <p>پرسنل قابل مشاهده‌ای در زیرمجموعهٔ این حساب وجود ندارد.</p>}
      </article>}
      {payrollComplete&&showFinancialSummary&&<div className="payroll-advance-summary">
        <div data-advance-period><PayrollPeriodPicker value={periodLabel} onChange={changeSummaryPeriod}/></div>
        <div className="payroll-kpis">
          <article className="panel" data-active-advance-count={advanceSummary.activeCount}>
            <span>مساعده‌های فعال — کل سابقه</span><strong>{formatNumber(advanceSummary.activeCount)} رکورد</strong>
            <small>جمع اصل مبلغ ثبت‌شده: {formatNumber(advanceSummary.originalAmountAllTime)} ریال؛ مانده بدهی نیست.</small>
          </article>
          <article className="panel" data-missing-advance-count={advanceSummary.missingPayrollCount} data-missing-personnel-count={advanceSummary.missingPayrollPersonnelCount}>
            <span>فاقد ردیف حقوق دورهٔ {displayDigits(periodLabel)}</span><strong>{formatNumber(advanceSummary.missingPayrollCount)} رکورد مساعده</strong>
            <small>{formatNumber(advanceSummary.missingPayrollPersonnelCount)} پرسنل؛ شروع دورهٔ کسر رسیده است.</small>
          </article>
        </div>
        {!advanceSummary.isValidPeriod&&<p className="form-error" role="status">برای بررسی مساعده، دورهٔ معتبر انتخاب کنید.</p>}
        {advanceSummary.missingPayrollCount>0&&<div className="notice" role="status">
          <p>{formatNumber(advanceSummary.missingPayrollCount)} رکورد مساعده برای {formatNumber(advanceSummary.missingPayrollPersonnelCount)} پرسنل در دورهٔ {displayDigits(periodLabel)}: شروع دورهٔ کسر رسیده؛ فاقد ردیف حقوق این دوره. وجود ردیف حقوق، حتی با کسر صفر، این هشدار را رفع می‌کند و اثبات کسر یا تسویه نیست.</p>
          <button type="button" className="secondary" data-show-missing-advances disabled={saving} onClick={showMissingAdvances}>نمایش همین {formatNumber(advanceSummary.missingPayrollCount)} مورد</button>
        </div>}
      </div>}
      {!leaveOnly&&payrollComplete&&["payroll","reconciliation"].includes(tab) && (
        <div className="payroll-kpis">
          <article className="panel">
            <span>ردیف حقوق دوره</span>
            <strong>{formatNumber(visibleEntries.length)}</strong>
            <small>{displayDigits(periodLabel)}</small>
          </article>
          <article className="panel">
            <span>خالص پرداختی ثبت‌شده</span>
            <strong>{formatNumber(visibleEntries.reduce((sum, entry) => sum + Number(entry.netPay || 0), 0))}</strong>
            {visibleEntries.some(entry=>entry.unratedOvertimeMinutes) && <small>جمع شامل ردیف با مبلغ قبلی و نیازمند محاسبه اضافه‌کار است.</small>}
            <small>ریال</small>
          </article>
          <article className={`panel ${reconciliationMismatchCount ? "warning-card" : "ok-card"}`}>
            <span>نیازمند بررسی</span>
            <strong>{formatNumber(reconciliationMismatchCount)}</strong>
            <small>فقط مغایرت واقعی یا حقوقِ بدون فایل دستگاه</small>
          </article>
        </div>
      )}
      {tab === "reconciliation" && (
        <>
          <div className="payroll-import-grid">
            <article className="panel payroll-import-card">
              <div>
                <span className="payroll-step">۱</span>
                <h3>فایل حقوق ماه</h3>
                <p>
                  مبالغ ریال و زمان‌ها دقیقه‌اند. ستون حذف‌شده در همان ماه حفظ می‌شود؛ ردیف جدید به همه ستون‌های مالی نیاز دارد. اطلاعات ثابت پرونده فقط با مقدار جدید تغییر می‌کند.
                </p>
              </div>
              <button type="button" className="secondary" onClick={()=>void downloadPayrollInputTemplate()}>دریافت قالب کامل ورودی حقوق</button>
              <label className="backup-file">
                انتخاب فایل حقوق
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  disabled={saving}
                  onChange={(event) => void importPayroll(event.target.files?.[0])}
                />
              </label>
            </article>
            <article className="panel payroll-import-card">
              <div>
                <span className="payroll-step">۲</span>
                <h3>فایل دستگاه اثر انگشت</h3>
                <p>
                  پس از ورود فایل، شناسه دستگاه و نام با پرونده پرسنلی تطبیق و
                  اضافه‌کار، کسرکار و مرخصی با فایل حقوق مقایسه می‌شود.
                </p>
              </div>
              <label className="backup-file">
                انتخاب فایل اثر انگشت
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  disabled={saving}
                  onChange={(event) => void importAttendance(event.target.files?.[0])}
                />
              </label>
            </article>
          </div>
          <article className="panel table-panel payroll-reconciliation">
            <div className="panel-head">
              <div>
                <h3>نتیجه مغایرت‌گیری {periodLabel}</h3>
                <p>روز حضور فقط برای مشاهده است؛ مغایرت بر اساس اضافه‌کار، کسرکار و مرخصی تعیین می‌شود. افرادِ فقط در فایل دستگاه، اطلاعاتی هستند و خطا محسوب نمی‌شوند.</p>
              </div>
              <span className={`badge ${reconciliationMismatchCount ? "red" : "green"}`} hidden={!payrollComplete}>
                {formatNumber(reconciliationMismatchCount)} مورد نیازمند بررسی
              </span>
            </div>
            <PayrollTableDisclosure label="مغایرت‌ها">
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>پرسنل</th>
                    <th>کارکرد حقوق / حضور</th>
                    <th>اضافه‌کار حقوق / دستگاه</th>
                    <th>کسرکار حقوق / دستگاه</th>
                    <th>مرخصی حقوق / دستگاه</th>
                    <th>نتیجه</th>
                  </tr>
                </thead>
                <tbody>
                  {payrollComplete&&reconciliationRows.length ? reconciliationRows.map((row) => (
                    <tr key={row.key} className={row.status === "mismatch" ? "reconciliation-mismatch" : ""}>
                      <td>
                        <b>{row.personnelName}</b>
                        <small className="table-subline">شناسه دستگاه: {row.deviceCode}</small>
                      </td>
                      <td>{formatNumber(row.payrollWorkDays)} / {formatNumber(row.attendanceDays)} روز</td>
                      <td>{formatNumber(row.payrollOvertime)} / {(row.attendanceOvertime===null?"نامشخص":formatNumber(row.attendanceOvertime))} دقیقه</td>
                      <td>{formatNumber(row.payrollUndertime)} / {(row.attendanceUndertime===null?"نامشخص":formatNumber(row.attendanceUndertime))} دقیقه</td>
                      <td>
                        {row.canViewLeave?<>{formatNumber(row.reportedLeaveMinutes)} / {(row.attendanceLeaveMinutes===null?"نامشخص":formatNumber(row.attendanceLeaveMinutes))} دقیقه
                        {row.registeredLeaveMinutes > 0 && <small className="table-subline">ثبت سامانه: {formatNumber(row.registeredLeaveMinutes)} دقیقه</small>}</>:"دسترسی ندارید"}
                      </td>
                      <td>
                        <span className={`reconciliation-status ${row.status}`}>
                          {row.status==="calculation-pending"?"نیازمند محاسبه تردد دستی":row.status === "matched" ? "تطبیق" : row.status === "mismatch" ? `مغایرت: ${row.differences.join("، ")}` : row.status === "attendance-only" ? "فقط در فایل دستگاه" : "فایل اثر انگشت وارد نشده"}
                        </span>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan={6} className="empty-cell">{payrollComplete?"ابتدا فایل حقوق و سپس فایل اثر انگشت این دوره را وارد کنید.":"برای تطبیق دقیق، دریافت کامل اطلاعات را انتخاب کنید."}</td></tr>
                  )}
                </tbody>
              </SortableTable>
            </div>
            </PayrollTableDisclosure>
          </article>
          {payrollComplete&&attendanceOnlyCount > 0 && (
            <p className="payroll-attendance-note">
              {formatNumber(attendanceOnlyCount)} نفر فقط در فایل دستگاه دیده شدند؛ برای این دوره ردیف حقوق ندارند و در شمار مغایرت قرار نگرفته‌اند.
            </p>
          )}
          {importBatches.length > 0 && (
            <article className="panel table-panel payroll-import-history">
              <div className="panel-head"><div><h3>سابقه ورود فایل‌ها</h3><p>هر بار ورود با تعداد ردیف‌های بی‌تطبیق نگهداری می‌شود.</p></div></div>
              <PayrollTableDisclosure label="سابقه ورود فایل‌ها">
              <div className="responsive-table">
                <SortableTable>
                  <thead><tr><th>نوع</th><th>فایل / دوره</th><th>کل</th><th>تطبیق</th><th>بی‌تطبیق</th><th>ثبت‌کننده / زمان</th></tr></thead>
                  <tbody>{importBatches.map((batch) => (
                    <tr key={batch.id}>
                      <td>{batch.importType === "payroll" ? "حقوق" : "اثر انگشت"}</td>
                      <td><b>{batch.sourceFile}</b><small className="table-subline">{displayDigits(batch.periodLabel || "—")}</small></td>
                      <td>{formatNumber(batch.totalRows)}</td>
                      <td>{formatNumber(batch.matchedRows)}</td>
                      <td>{formatNumber(batch.unmatchedRows)}</td>
                      <td>{batch.createdByName}<small className="table-subline">{displayDigits(formatJalaliDateTime(batch.createdAt))}</small></td>
                    </tr>
                  ))}</tbody>
                </SortableTable>
              </div>
              </PayrollTableDisclosure>
            </article>
          )}
        </>
      )}
      {tab === "manual-attendance"&&<ManualAttendance DatePicker={JalaliDatePicker} onChanged={load}/>}
      {tab === "summary" && <PersonnelSummary personnel={personnel} DatePicker={JalaliDatePicker} onChanged={load}/>}
      {(tab === "leaves" || tab === "absences") && (
        <div className="personnel-workspace">
          {tab==="leaves"&&canViewOrgChart&&<p className="form-hint">جابه‌جایی جایگاه‌ها و مجوزهای ثبت در تعاریف پایه، بخش
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- plain Vite fixtures resolve this screen without the Next link shim */}
            <a href="/?view=org-chart">چارت سازمانی و سرپرستان</a>
            ویرایش می‌شود. درخواست‌های جدید برای تصمیم نهایی مدیریت ارسال می‌شوند.</p>}
          {tab==="leaves"&&<LeaveEntitlement key={leavePersonnel.map(person=>person.id).join('|')} personnel={leavePersonnel} canManage={canManageLeaveEntitlements} embedded initialBalances={leaveBalances} onSaved={()=>void load()}/>}
          <DraftForm draftId={leaveDraftId} id="payroll-leave-form" key={leaveDraftId} className="panel warehouse-form" onSubmit={saveLeave}>
            <fieldset disabled={saving || !canSubmitLeave}><legend>{editingApprovedRequest?'اصلاحیهٔ مرخصی':requestEdit?'ویرایش درخواست مرخصی':selectedLeave?"ویرایش سابقه":tab==="absences"?"غیبت":"مرخصی"}</legend>
            <div className="panel-head"><div><h3>{editingApprovedRequest?'اصلاح مرخصی تأییدشده':requestEdit?'ویرایش درخواست مرخصی':selectedLeave?"ویرایش مرخصی / غیبت":tab==="absences"?"ثبت غیبت پرسنل":"درخواست مرخصی پرسنل"}</h3>
            <p>{editingApprovedRequest?'ثبت فعلی تا تأیید نهایی اصلاحیه در سهمیه و حقوق معتبر می‌ماند.':requestEdit?'ویرایش درخواست برای بررسی دوباره ارسال می‌شود.':tab === "absences" ? "غیبت روزانه یا ساعتی در کارکرد ثبت می‌شود؛ از سهمیهٔ مرخصی استحقاقی کم نمی‌شود. مبلغ حقوق ثبت‌شده خودکار بازنویسی نمی‌شود." : "مرخصی روزانه یک روز یا یک بازه است؛ مرخصی ساعتی با شروع و پایان ثبت می‌شود. پس از تأیید مدیر کارخانه قطعی می‌شود. درخواست خود مدیر کارخانه را میلاد زمانی بررسی می‌کند."}</p></div></div>
            <div className="fields four">
              {requestEdit?<p>پرسنل · {selectedLeave.personnelName}</p>:<>
                <label>جست‌وجوی پرسنل مرخصی<input type="search" aria-label="جست‌وجوی پرسنل مرخصی" placeholder="نام یا کد پرسنلی" value={leavePersonQuery} onChange={event=>setLeavePersonQuery(event.target.value)}/></label>
                <label>پرسنل<select name="personnelId" required value={leavePersonId} onChange={event=>setLeavePersonId(event.target.value)}><option value="">انتخاب پرسنل</option>{leavePersonChoices.map(person=><option key={person.id} value={person.id}>{person.personnelNo?`${person.personnelNo} · `:''}{person.fullName}</option>)}</select></label>
              </>}
              <label>واحد ثبت مرخصی / غیبت<select name="leaveType" value={leaveType} onChange={event=>setLeaveType(event.target.value as "daily"|"hourly")}><option value="daily">روزانه</option><option value="hourly">ساعتی</option></select></label>
              {tab!=="absences"&&(requestEdit?<p>نوع مرخصی · {leaveCategoryLabels[selectedLeave.leaveCategory||'annual']}</p>:<label>نوع مرخصی<select name="leaveCategory" defaultValue={selectedLeave?.leaveCategory||"annual"}><option value="annual">استحقاقی — کسر از سهمیه</option><option value="sick">استعلاجی — بدون کسر</option><option value="incentive">تشویقی — بدون کسر</option></select></label>)}
              <JalaliDatePicker label={leaveType==="daily"?"از تاریخ":"تاریخ مرخصی"} name="leaveDate" required={tab === "leaves"} allowTextInput={false} showTomorrow={tab === "leaves"} value={leaveStartDate} onChange={value=>{setLeaveStartDate(value);if(leaveType==="hourly"||leaveEndDate<value)setLeaveEndDate(value);}}/>
              {leaveType==="daily"?<JalaliDatePicker label="تا تاریخ" name="leaveEndDate" required={tab === "leaves"} allowTextInput={false} showTomorrow={tab === "leaves"} value={leaveEndDate} onChange={setLeaveEndDate}/>:<><div className="time-field">شروع<Time24Picker name="startTime" label="شروع مرخصی" required defaultValue={selectedLeave?.startTime||""}/></div><div className="time-field">پایان<Time24Picker name="endTime" label="پایان مرخصی" required defaultValue={selectedLeave?.endTime||""}/></div></>}
              <label>توضیحات<input name="notes" defaultValue={selectedLeave?.notes||""}/></label>
            </div>
            {leaveType==="daily"&&<div className={`leave-duration-summary ${jalaliDateRange(leaveStartDate,leaveEndDate).length?"valid":"invalid"}`}>{jalaliDateRange(leaveStartDate,leaveEndDate).length?`${formatNumber(jalaliDateRange(leaveStartDate,leaveEndDate).length)} روز پیوسته از ${displayDigits(leaveStartDate)} تا ${displayDigits(leaveEndDate)}`:"تاریخ پایان باید مساوی یا بعد از شروع باشد؛ بازه حداکثر ۳۶۶ روز است."}</div>}
            {requestEdit&&<label className="hr-amendment-reason">دلیل اصلاح<textarea name="reason" required={editingApprovedRequest} maxLength={amendmentReasonLimit}/></label>}
            </fieldset>{requestEdit&&!currentRequestWritable&&<p role="status">درخواست تغییر کرده است. ویرایش را ببندید و ردیف تازه را بررسی کنید.</p>}
            {(canSubmitLeave||selectedLeave)&&<div className="form-actions">{canSubmitLeave&&<button className="primary" disabled={saving||(!requestEdit&&!canSelectLeavePerson(leavePersonId))}>{editingApprovedRequest?'ارسال اصلاحیه برای تأیید':requestEdit?'ذخیرهٔ ویرایش درخواست':selectedLeave?"ذخیره ویرایش":tab==="absences"?"ثبت غیبت":"ارسال درخواست مرخصی"}</button>}
              {selectedLeave&&<button type="button" className="secondary" disabled={saving} onClick={()=>void requestWorkspaceChange(workspaceRef.current,()=>{setSelectedLeave(null);})}>انصراف از ویرایش</button>}
            </div>}</DraftForm>
          <article className="panel table-panel payroll-leave-history">
            <div className="panel-head"><div><h3>{tab==="absences"?"سوابق غیبت":"درخواست‌ها و سوابق مرخصی"}</h3><p>{leaveOnly?"فقط سوابق مجاز این حساب نمایش داده می‌شوند؛ ویرایش و حذف با حفظ سابقه و ثبت علت انجام می‌شود.":"ویرایش و حذف، گزارش مصرف را به‌روز می‌کنند؛ مبالغ حقوق ثبت‌شده خودکار بازنویسی نمی‌شوند."}</p></div><span className="badge blue">{formatNumber(filteredLeaves.length)} سابقه</span></div>
            <div className="fields"><label>{tab==='absences'?'جست‌وجوی سوابق غیبت':'جست‌وجوی سوابق مرخصی'}<input type="search" value={leaveQuery} onChange={e=>setLeaveQuery(e.target.value)} placeholder={tab==='absences'?'نام، شماره پرسنلی، تاریخ یا نوع غیبت':'نام، شماره پرسنلی، تاریخ یا نوع مرخصی'}/></label><label><input type="checkbox" checked={showCancelledLeaves} onChange={e=>setShowCancelledLeaves(e.target.checked)}/>نمایش سوابق حذف‌شده</label></div>
            <CollectionFilterStatus resultCount={filteredLeaves.length} loadedCount={leaves.filter(leave=>tab==='absences'?leave.leaveCategory==='absence':leave.leaveCategory!=='absence').length} recordLabel={tab==='absences'?'سابقهٔ غیبت':'سابقهٔ مرخصی'} active={!!leaveQuery.trim()||showCancelledLeaves} onClear={()=>{setLeaveQuery('');setShowCancelledLeaves(false);}}/>
            <PayrollTableDisclosure key={selectedLeaveId?focus?.token:undefined} label="مرخصی و غیبت">
            <div className="responsive-table"><CollectionTable label={tab==="absences"?"سوابق غیبت":"سوابق مرخصی"} pageSize={20} compactMobile searchable={false}><thead><tr><th>ردیف</th><th>بازه</th><th>پرسنل</th><th>نوع</th><th>ساعت</th><th>مدت</th><th>مانده فعلی</th><th>توضیحات</th><th>ثبت‌کننده / وضعیت</th><th>عملیات</th></tr></thead><tbody>
              {filteredLeaves.map((leave,index)=><tr key={leave.id} data-workbench-record={leave.id}>
                <td data-label="ردیف">{formatNumber(index+1)}</td><td data-label="بازه">{displayDigits(leave.leaveDate)}{leave.leaveType==="daily"&&leave.leaveEndDate!==leave.leaveDate&&<small className="table-subline">تا {displayDigits(leave.leaveEndDate)}</small>}</td>
                <td data-label="پرسنل"><b>{leave.personnelName}</b><small className="table-subline">{personnel.find(p=>p.id===leave.personnelId)?.personnelNo||"—"}</small></td>
                <td data-label="نوع">{leaveCategoryLabels[leave.leaveCategory||"annual"]} · {leave.leaveType==="hourly"?"ساعتی":"روزانه"}</td>
                <td data-label="ساعت">{leave.leaveType==="hourly"?`${leave.startTime} تا ${leave.endTime}`:"تمام روز"}</td>
                <td data-label="مدت">{leaveBalanceLabel(leave.leaveType==="daily"?leave.durationDays||1:0,leave.leaveType==="hourly"?leave.minutes:0)}{Number(leave.unpaidMinutes)>0&&<small className="table-subline">بدون حقوق: {formatNumber(leave.unpaidMinutes||0)} دقیقه</small>}</td>
                <td data-label="مانده فعلی">{(()=>{const balance=leaveBalances.find(row=>row.personnelId===leave.personnelId);return balance?.known?`${formatNumber(balance.availableMinutes??0)} دقیقه`:'نامشخص';})()}</td><td data-label="توضیحات">{leave.notes||"—"}{leave.rejectionReason&&<small className="table-subline">دلیل رد · {leave.rejectionReason}</small>}</td><td data-label="ثبت‌کننده / وضعیت">{leave.createdByName}<small className="table-subline">{leaveStatusLabel(leave)}</small>{leave.amendment&&<LeaveAmendmentReadback amendment={leave.amendment} current={leave}/>}</td>
                <td data-label="عملیات">{leave.canReview?<HrReviewTimeActions key={leave.revision} startTime={leave.startTime} endTime={leave.endTime} disabled={saving}
                  onSave={leave.canAdjustTime?async(startTime,endTime)=>{
                    await mutate({action:"adjust-leave-time",id:leave.id,expectedRevision:leave.revision,startTime,endTime});
                    setMessage("ساعت مرخصی ذخیره شد. درخواست در انتظار تأیید است.");
                  }:undefined}>
                  <button type="button" className="primary" disabled={saving} onClick={()=>void decideLeave(leave,false)}>{leave.status==="pending_manager"?"تأیید نهایی":"تأیید سرپرست"}</button>
                  <button type="button" className="secondary red-text" disabled={saving} onClick={()=>void decideLeave(leave,true)}>رد درخواست</button>
                </HrReviewTimeActions>:<>
                  {leave.canCorrectAbsence&&<button type="button" className="secondary" disabled={saving} onClick={()=>void correctAbsence(leave)}>اصلاح به مرخصی</button>}
                  {!leave.reviewClosed&&canEditLeavePerson(leave.personnelId)&&["registered","pending_supervisor","pending_manager"].includes(leave.status)?<div className="finance-row-actions">{!canEditLeaveRequest(leave)&&<button type="button" className="secondary" disabled={saving} aria-label={`ویرایش مرخصی ${leave.personnelName} ${leave.leaveDate}`} onClick={()=>editLeave(leave)}>ویرایش</button>}<button type="button" className="secondary red-text" disabled={saving} aria-label={`حذف مرخصی ${leave.personnelName} ${leave.leaveDate}`} onClick={()=>void cancelLeave(leave)}>حذف</button></div>:!leave.canCorrectAbsence&&!canEditLeaveRequest(leave)&&!leave.amendment?.canReview&&"فقط مشاهده"}
                </>}{canEditLeaveRequest(leave)&&<div className="hr-amendment-actions"><button type="button" className="secondary" disabled={saving} onClick={()=>editLeave(leave)}>{leave.status==='registered'?'درخواست اصلاح مرخصی':'ویرایش درخواست مرخصی'}</button></div>}
                {leave.amendment?.canReview&&isPendingAmendment(leave.amendment.status)&&<div className="hr-amendment-actions">
                  <button type="button" className="primary" disabled={saving} onClick={()=>void decideLeaveAmendment(leave,false)}>{leave.amendment.status==='pending_manager'?'تأیید نهایی اصلاحیه':'تأیید اصلاحیه'}</button>
                  <button type="button" className="secondary red-text" disabled={saving} onClick={()=>void decideLeaveAmendment(leave,true)}>رد اصلاحیه</button>
                </div>}</td>
              </tr>)}
              {!filteredLeaves.length&&<tr><td colSpan={10} className="empty-cell">سابقه‌ای با این فیلتر وجود ندارد.</td></tr>}
            </tbody></CollectionTable></div>
            </PayrollTableDisclosure>
          </article>
        </div>
      )}
      {tab === "advances" && (
        <>
          <DraftForm draftId={`payroll-advance:${selectedAdvance?.id||'new'}`} id="payroll-advance-form" key={selectedAdvance?.id||`new-advance-${periodLabel}`} className="panel warehouse-form" onSubmit={saveAdvance}>
            <fieldset disabled={saving||(selectedAdvance?!permissions.canEditPersonnel:!permissions.canRecord)}><legend>مساعده پرسنل</legend>
            <div className="panel-head"><div><h3>{selectedAdvance?"ویرایش مساعده":"ثبت مساعده پرسنل"}</h3><p>مبلغ هر قسط از مبلغ کل و تعداد اقساط محاسبه می‌شود. ویرایش، حقوق‌های قبلاً ثبت‌شده را خودکار تغییر نمی‌دهد.</p>{selectedAdvance&&<small><bdi dir="ltr">{selectedAdvance.advanceNo}</bdi> — شماره و وضعیت مساعده حفظ می‌شود.</small>}</div></div>
            <div className="fields four">
              <label>پرسنل<select name="personnelId" data-searchable-select="true" required defaultValue={selectedAdvance?.personnelId||""}><option value="">انتخاب پرسنل</option>{personnel.filter(person=>Boolean(person.isActive)||person.id===selectedAdvance?.personnelId).map(person=><option value={person.id} key={person.id}>{person.fullName} · {person.personnelNo}</option>)}</select></label>
              <JalaliDatePicker label="تاریخ مساعده" name="requestDate" defaultValue={selectedAdvance?.requestDate||todayJalali}/>
              <label>مبلغ مساعده (ریال)<input name="amount" type="text" inputMode="numeric" dir="ltr" required defaultValue={selectedAdvance?moneyEdit(String(selectedAdvance.amount)).text:""} onChange={event=>{const input=event.currentTarget,formatted=moneyEdit(input.value,input.selectionStart??input.value.length);input.setCustomValidity(formatted.valid?"":"مبلغ صحیح غیرمنفی وارد کنید.");if(formatted.valid){input.value=formatted.text;input.setSelectionRange(formatted.caret,formatted.caret);}}}/></label>
              <label>تعداد اقساط<NumericInput name="installmentCount" type="number" min="1" max="36" defaultValue={selectedAdvance?.installmentCount||1} required/></label>
              <label>اولین دوره کسر<input name="firstDeductionPeriod" defaultValue={selectedAdvance?.firstDeductionPeriod||periodLabel} pattern="[1۱١][34۳۴٣٤][0-9۰-۹٠-٩]{2}/([0۰٠][1-9۱-۹١-٩]|[1۱١][0-2۰-۲٠-٢])" placeholder="۱۴۰۵/۰۵" required/></label>
              <label className="span-two">توضیحات<input name="notes" defaultValue={selectedAdvance?.notes||""} placeholder="علت، توافق یا توضیح تکمیلی"/></label>
            </div>
            <div className="form-actions"><button className="primary" disabled={saving}>{selectedAdvance?"ذخیره ویرایش مساعده":"ثبت مساعده"}</button>{selectedAdvance&&<button type="button" className="secondary" onClick={()=>void requestWorkspaceChange(workspaceRef.current,()=>setSelectedAdvance(null))}>انصراف از ویرایش</button>}</div>
          </fieldset></DraftForm>
          <article id="payroll-advance-history" className="panel table-panel payroll-advance-history">
            <div className="panel-head"><div><h3>دفتر مساعده‌ها</h3><p>{formatNumber(advances.filter(row=>row.status==="active").length)} مساعده فعال در کل سابقه از {formatNumber(advances.length)} سابقه · {formatNumber(filteredAdvances.length)} نتیجه</p></div></div>
            {missingAdvanceOnly&&<p className="notice">فقط همان رکوردهای فاقد ردیف حقوق دورهٔ {displayDigits(periodLabel)}؛ جست‌وجوی قبلی پاک شده و در این حالت اعمال نمی‌شود. <button type="button" className="secondary" onClick={()=>setMissingAdvanceOnly(false)}>نمایش کل دفتر مساعده‌ها</button></p>}
            <div className="fields two">
              <label>جست‌وجو در دفتر مساعده‌ها<input type="search" disabled={missingAdvanceOnly} value={advanceQuery} onChange={event=>setAdvanceQuery(event.target.value)} placeholder={advanceSearchScope==="recorder"?"نام ثبت‌کننده":advanceSearchScope==="personnel"?"نام یا شماره پرسنلی دریافت‌کننده":"نام دریافت‌کننده، شماره مساعده، تاریخ، مبلغ یا توضیحات"}/></label>
              <label>جست‌وجو بر اساس<select disabled={missingAdvanceOnly} value={advanceSearchScope} onChange={event=>setAdvanceSearchScope(event.target.value as "record"|"personnel"|"recorder")}><option value="record">پرسنل و مشخصات مساعده</option><option value="personnel">فقط دریافت‌کنندهٔ مساعده</option><option value="recorder">فقط ثبت‌کننده</option></select></label>
            </div>
            <CollectionFilterStatus resultCount={filteredAdvances.length} loadedCount={advances.length} recordLabel="مساعده" active={missingAdvanceOnly||!!advanceQuery.trim()||advanceSearchScope!=='record'} onClear={()=>{setMissingAdvanceOnly(false);setAdvanceQuery('');setAdvanceSearchScope('record');}}/>
            <p className="muted">نام دریافت‌کننده با نام ثبت‌کننده متفاوت است؛ برای یافتن ثبت‌های یک کاربر، «فقط ثبت‌کننده» را انتخاب کنید.</p>
            <PayrollTableDisclosure label="مساعده‌ها">
            <div className="responsive-table"><SortableTable className="mobile-card-table" rowLimit={advanceVisibleCount}>
              <thead><tr><th>ردیف</th><th>شماره / تاریخ</th><th>پرسنل</th><th>مبلغ (ریال)</th><th>اقساط (ریال)</th><th>شروع کسر</th><th>وضعیت</th><th>توضیحات</th><th>عملیات</th></tr></thead>
              <tbody>{filteredAdvances.length?filteredAdvances.map((advance,index)=>(
                <tr key={advance.id} data-advance-id={advance.id}>
                  <td data-label="ردیف">{formatNumber(index+1)}</td><td data-label="شماره / تاریخ"><b><bdi dir="ltr">{advance.advanceNo}</bdi></b><small className="table-subline">شناسه: <bdi dir="ltr">{advance.id}</bdi></small><small className="table-subline">{displayDigits(advance.requestDate)}</small></td>
                  <td data-label="پرسنل">{advance.personnelName}<small className="table-subline">{personnel.find(p=>p.id===advance.personnelId)?.personnelNo||"—"}</small></td>
                  <td data-label="مبلغ (ریال)">{formatNumber(advance.amount)} ریال</td><td data-label="اقساط (ریال)">{formatNumber(advance.installmentCount)} × {formatNumber(advance.installmentAmount)}</td><td data-label="شروع کسر">{displayDigits(advance.firstDeductionPeriod)}</td>
                  <td data-label="وضعیت"><span className={`status ${advance.status === "active" ? "pending" : advance.status === "settled" ? "done" : "rejected"}`}>{advance.status === "active" ? "فعال" : advance.status === "settled" ? "تسویه‌شده" : "لغوشده"}</span></td>
                  <td data-label="توضیحات">{advance.notes||"—"}<small className="table-subline">ثبت‌کننده: {advance.createdByName||"—"}</small></td>
                  <td data-label="عملیات"><div className="row-actions">{permissions.canEditPersonnel&&<button type="button" className="row-edit" disabled={saving} aria-label={`ویرایش مساعده ${advance.advanceNo}`} onClick={()=>editAdvance(advance)}>ویرایش</button>}
                    {missingAdvanceOnly&&missingAdvanceIds.has(advance.id)&&<>
                      {permissions.canRecord&&Boolean(advancePeople.get(advance.personnelId)?.isActive)?<button type="button" className="secondary" data-create-payroll style={{whiteSpace:"normal",overflowWrap:"normal",minWidth:0,minHeight:44,flex:"1 1 160px"}} disabled={saving} onClick={()=>openAdvancePayroll(advance.id)}>ایجاد پیش‌نویس ردیف حقوق</button>:<small>{!advancePeople.get(advance.personnelId)?.isActive?"ایجاد ردیف حقوق برای پرسنل غیرفعال یا ناموجود مجاز نیست.":"فقط مشاهده؛ برای ایجاد ردیف حقوق مجوز ثبت لازم است."}</small>}
                      {permissions.canEditPersonnel?<button type="button" className="secondary" data-defer-advance style={{whiteSpace:"normal",overflowWrap:"normal",minWidth:0,minHeight:44,flex:"1 1 160px"}} disabled={saving} onClick={()=>editAdvance(advance)}>اصلاح / تعویق اولین دورهٔ کسر</button>:<small>برای اصلاح دورهٔ کسر مجوز ویرایش لازم است.</small>}
                    </>}
                    {permissions.canRecord&&(advance.status==="active"?<><button type="button" className="row-edit" disabled={saving} onClick={()=>void setAdvanceStatus(advance,"settled")}>تسویه</button><button type="button" className="row-delete" disabled={saving} onClick={()=>void setAdvanceStatus(advance,"cancelled")}>لغو</button></>:<button type="button" className="secondary" disabled={saving} onClick={()=>void setAdvanceStatus(advance,"active")}>بازفعال‌سازی</button>)}
                    {!permissions.canRecord&&!permissions.canEditPersonnel&&"فقط مشاهده"}
                  </div></td>
                </tr>
              )):<tr><td colSpan={9} className="empty-cell">{missingAdvanceOnly?"برای دورهٔ انتخاب‌شده موردی باقی نمانده است.":advances.length?"مساعده‌ای با این جست‌وجو پیدا نشد.":"هنوز مساعده‌ای ثبت نشده است."}</td></tr>}</tbody>
            </SortableTable></div>
            {filteredAdvances.length>advanceVisibleCount&&<button type="button" className="secondary" onClick={()=>setAdvanceVisibleCount(count=>count+50)}>نمایش ۵۰ مساعدهٔ بیشتر</button>}
            </PayrollTableDisclosure>
          </article>
        </>
      )}
      {tab === "attendance" && (
        <>
          <form className="panel" onSubmit={event=>{event.preventDefault();void loadAttendanceHistory(1);}}><fieldset disabled={attendanceHistoryLoading}><legend>جست‌وجوی حضور و غیاب یک نفر در بازهٔ تاریخ</legend>
            <div className="fields four"><label>پرسنل<select required data-searchable-select="true" value={attendancePersonId} onChange={event=>{setAttendancePersonId(event.target.value);setAttendanceHistory(null);}}><option value="">انتخاب پرسنل</option>{personnel.map(person=><option key={person.id} value={person.id}>{person.fullName} · {person.personnelNo}</option>)}</select></label>
              <JalaliDatePicker label="از تاریخ حضور" required value={attendanceFrom} onChange={value=>{setAttendanceFrom(value);setAttendanceHistory(null);}}/>
              <JalaliDatePicker label="تا تاریخ حضور" required value={attendanceTo} onChange={value=>{setAttendanceTo(value);setAttendanceHistory(null);}}/></div>
            <div className="form-actions"><button className="primary">{attendanceHistoryLoading?'در حال دریافت…':'نمایش روزهای بازه'}</button><button type="button" className="secondary" disabled={attendanceHistory===null} onClick={()=>{attendanceHistoryRequest.current?.abort();setAttendanceHistoryMore(false);setAttendanceHistory(null);setAttendanceVisibleCount(attendancePageSize);}}>نمایش فهرست اخیر</button></div>
            <p className="muted">این جست‌وجو رکوردهای همان نفر و بازه را صفحه‌به‌صفحه از پایگاه داده می‌خواند؛ برای ادامه، «دریافت صفحهٔ بعد بازه» را بزنید.</p>
          </fieldset></form>
          <article className="panel">
            <div className="panel-head">
              <div>
                <h3>ورود فایل دستگاه حضور‌وغیاب</h3>
                <p>
                  ورود، خروج، کارکرد، تأخیر، تعجیل، اضافه‌کار، کسرکار و وضعیت
                  روزانه خوانده می‌شود. برای اتصال خودکار، شماره پرسنلی را برابر
                  شناسه دستگاه ثبت کنید.
                </p>
              </div>
              <label className="backup-file">
                انتخاب Excel
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={(event) =>
                    void importAttendance(event.target.files?.[0])
                  }
                />
              </label>
            </div>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>ریز حضور و غیاب</h3>
                <p>{attendanceHistory===null?`${formatNumber(attendance.length)} رکورد اخیر دریافت‌شده`:`${formatNumber(attendanceHistory.length)} رکورد در بازهٔ انتخابی`}</p>
              </div>
            </div>
            <label className="table-search">جست‌وجو در ریز حضور و غیاب
              <input type="search" value={attendanceQuery} onChange={event => setAttendanceQuery(event.target.value)} placeholder="نام، شناسه، تاریخ یا وضعیت" />
            </label>
            <PayrollTableDisclosure label="ریز حضور و غیاب">
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>پرسنل / شناسه</th>
                    <th>وضعیت</th>
                    <th>ورود / خروج</th>
                    <th>کارکرد</th>
                    <th>اضافه‌کار</th>
                    <th>کسرکار</th>
                    <th>تأخیر</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedAttendance.length ? (
                    displayedAttendance.map((row) => (
                      <tr key={row.id}>
                        <td>
                          {displayDigits(row.workDate)}
                          <small className="table-subline">{row.weekday}</small>
                        </td>
                        <td>
                          <b>{row.personnelName}</b>
                          <small className="table-subline">
                            {row.deviceCode}
                          </small>
                        </td>
                        <td>{typeof row.status==="undefined"?"دسترسی ندارید":row.status}{row.attendanceSource&&<small className="table-subline">{row.attendanceSource==="manual"?"تردد دستی":"اصلاح دستگاه با سابقه"}</small>}</td>
                        <td>
                          {row.firstIn || "—"} / {row.lastOut || "—"}
                        </td>
                        <td>{formatNumber(row.workedMinutes)} دقیقه</td>
                        <td>{(row.overtimeMinutes===null?"نامشخص":formatNumber(row.overtimeMinutes))}</td>
                        <td>{(row.undertimeMinutes===null?"نامشخص":formatNumber(row.undertimeMinutes))}</td>
                        <td>{(row.delayMinutes===null?"نامشخص":formatNumber(row.delayMinutes))}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="empty-cell">
                        {attendanceSource.length ? "رکوردی مطابق جست‌وجو پیدا نشد." : attendanceHistory===null ? "هنوز فایل حضور‌وغیاب وارد نشده است." : "برای این نفر در بازهٔ انتخابی رکوردی ثبت نشده است."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </SortableTable>
            </div>
            {attendanceHistory!==null&&attendanceHistoryMore&&<button type="button" className="secondary" disabled={attendanceHistoryLoading} onClick={()=>void loadAttendanceHistory(attendanceHistoryPage+1)}>{attendanceHistoryLoading?"در حال دریافت…":"دریافت صفحهٔ بعد بازه"}</button>}
            {filteredAttendance.length > 0 && <div className="warehouse-stock-pagination">
              <span role="status">نمایش {formatNumber(displayedAttendance.length)} از {formatNumber(filteredAttendance.length)} رکورد دریافت‌شده؛ جست‌وجو روی همهٔ این رکوردها انجام می‌شود.</span>
              {displayedAttendance.length < filteredAttendance.length && <button type="button" className="secondary" onClick={() => setAttendanceVisibleCount(count => count + attendancePageSize)}>نمایش {formatNumber(attendancePageSize)} رکورد دیگر</button>}
            </div>}
            </PayrollTableDisclosure>
          </article>
        </>
      )}
      {tab === "personnel" && (
        <div className="personnel-workspace">
          {permissions.canEditPersonnel ? (
            <details className="personnel-editor panel" ref={personnelEditor}><summary>افزودن یا ویرایش پرونده پرسنلی</summary>
            <DraftForm draftId={`payroll-personnel:${selectedPerson?.id||'new'}`}
              ref={personnelForm}
              key={selectedPerson?.id || "new-person"}
              className="panel warehouse-form"
              onSubmit={savePersonnel}
            >
              <div className="panel-head">
                <div>
                  <h3>
                    {selectedPerson ? "ویرایش پرونده پرسنلی" : "افزودن پرسنل"}
                  </h3>
                  <p>
                    اطلاعات شغلی، بانکی و بیمه‌ای این پرونده مستقیماً در خروجی
                    حقوق مالی استفاده می‌شود.
                  </p>
                </div>
                {selectedPerson && (
                  <button
                    type="button"
                    className="row-delete"
                    onClick={() => openPersonnelEditor(null)}
                  >
                    انصراف
                  </button>
                )}
              </div>
              {personnelDefinitionsLoading&&<p role="status">در حال دریافت واحدها و سمت‌ها…</p>}
              {personnelDefinitionsError&&<div className="notice" role="alert">دریافت واحدها و سمت‌ها انجام نشد. <button type="button" className="secondary" onClick={()=>setPersonnelDefinitionsAttempt(attempt=>attempt+1)}>تلاش دوباره</button></div>}
              <div className="fields four">
                <label>
                  شماره پرسنلی
                  <input
                    name="personnelNo"
                    defaultValue={selectedPerson?.personnelNo}
                    required
                  />
                </label>
                <label>
                  نام کامل
                  <input
                    name="fullName"
                    defaultValue={selectedPerson?.fullName}
                    required
                  />
                </label>
                <label>
                  واحد
                  <select
                    name="department"
                    defaultValue={selectedPerson?.department || ""}
                    disabled={personnelDefinitionsLoading||personnelDefinitionsError}
                    required
                  >
                    <option value="">انتخاب واحد</option>
                    {selectedPerson?.department&&!personnelDepartments.includes(selectedPerson.department)&&<option value={selectedPerson.department} key={selectedPerson.department}>{selectedPerson.department} (مقدار قبلی پرونده)</option>}
                    {personnelDepartments.map(name=><option value={name} key={name}>{name}</option>)}
                  </select>
                  {!personnelDefinitionsLoading&&!personnelDefinitionsError&&!personnelDepartments.length&&<small>واحد فعالی تعریف نشده است.</small>}
                </label>
                <label>
                  سمت
                  <select
                    name="jobTitle"
                    defaultValue={selectedPerson?.jobTitle || ""}
                    disabled={personnelDefinitionsLoading||personnelDefinitionsError}
                    required
                  >
                    <option value="">انتخاب سمت</option>
                    {selectedPerson?.jobTitle&&!personnelJobTitles.includes(selectedPerson.jobTitle)&&<option value={selectedPerson.jobTitle} key={selectedPerson.jobTitle}>{selectedPerson.jobTitle} (مقدار قبلی پرونده)</option>}
                    {personnelJobTitles.map(name=><option value={name} key={name}>{name}</option>)}
                  </select>
                  {!personnelDefinitionsLoading&&!personnelDefinitionsError&&!personnelJobTitles.length&&<small>سمت فعالی تعریف نشده است.</small>}
                </label>
                <label>
                  موبایل
                  <input name="mobile" defaultValue={selectedPerson?.mobile} />
                </label>
                <label>
                  حقوق توافق‌شده ماهانه (ریال)
                  <NumericInput name="agreedSalary" type="number" min="0" defaultValue={selectedPerson?.agreedSalary || 0} />
                </label>
                <JalaliDatePicker
                  label="تاریخ شروع به کار"
                  name="employmentStartDate"
                  defaultValue={selectedPerson?.employmentStartDate || ""}
                />
                <label>
                  وضعیت تأهل
                  <select
                    name="maritalStatus"
                    defaultValue={selectedPerson?.maritalStatus || ""}
                  >
                    <option value="">انتخاب</option>
                    <option value="مجرد">مجرد</option>
                    <option value="متأهل">متأهل</option>
                  </select>
                </label>
                <label>
                  تعداد فرزند
                  <NumericInput
                    name="childrenCount"
                    type="number"
                    min="0"
                    defaultValue={selectedPerson?.childrenCount || 0}
                  />
                </label>
                <label>
                  وضعیت فرزندان
                  <input
                    name="childrenStatus"
                    defaultValue={selectedPerson?.childrenStatus}
                    placeholder="سن، محصل یا دانشجو"
                  />
                </label>
                <label>
                  سوابق بیمه
                  <input
                    name="insuranceHistory"
                    defaultValue={selectedPerson?.insuranceHistory}
                    placeholder="مثلاً ۲ سال و ۹ ماه"
                  />
                </label>
                <label>
                  نام بانک
                  <input
                    name="bankName"
                    defaultValue={selectedPerson?.bankName}
                  />
                </label>
                <label>
                  شماره کارت
                  <input
                    name="cardNo"
                    dir="ltr"
                    defaultValue={selectedPerson?.cardNo}
                  />
                </label>
                <label>
                  شماره شبا
                  <PersonnelIban key={selectedPerson?.id||"new"} id={selectedPerson?.id} masked={selectedPerson?.iban} editable/>
                </label>
                <label>
                  نام صاحب حساب
                  <input
                    name="accountHolderName"
                    defaultValue={selectedPerson?.accountHolderName}
                  />
                </label>
                <label>
                  شیفت پیش‌فرض
                  <select
                    name="defaultShiftId"
                    defaultValue={selectedPerson?.defaultShiftId || "SHIFT-1"}
                  >
                    {shifts
                      .filter((shift) => Boolean(shift.isActive))
                      .map((shift) => (
                        <option value={shift.id} key={shift.id}>
                          {shift.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  مسیر سرویس
                  <input
                    name="serviceRoute"
                    defaultValue={selectedPerson?.serviceRoute}
                  />
                </label>
                <label className="inline-check">
                  <input
                    name="isActive"
                    type="checkbox"
                    defaultChecked={
                      selectedPerson ? Boolean(selectedPerson.isActive) : true
                    }
                  />{" "}
                  فعال
                </label>
              </div>
              <div className="form-actions">
                <button className="primary" disabled={saving||!personnelDefinitionsReady}>
                  ذخیره پرونده
                </button>
              </div>
            </DraftForm>
            {selectedPerson?.isActive&&canViewOrgChart&&<PersonnelSupervisionEditor key={`supervision:${selectedPerson.id}`} personnelId={selectedPerson.id}/>}
            </details>
          ) : (
            <div className="notice">
              <span>🔒</span>
              <b>این نقش فقط اجازه مشاهده فهرست پرسنل را دارد.</b>
            </div>
          )}
          <article className="panel table-panel personnel-directory">
            <div className="panel-head">
              <div>
                <h3>فهرست پرسنل</h3>
                <p>
                  {formatNumber(
                    personnel.filter((person) => Boolean(person.isActive))
                      .length,
                  )}{" "}
                  فعال ·{" "}
                  {formatNumber(
                    personnel.filter((person) => !person.isActive).length,
                  )}{" "}
                  بایگانی‌شده
                </p>
              </div>
            </div>
            <PayrollTableDisclosure label="فهرست پرسنل">
            <div className="responsive-table">
              <CollectionTable label="فهرست پرسنل" pageSize={20} compactMobile>
                <thead>
                  <tr>
                    <th>شماره</th>
                    <th>نام</th>
                    <th>واحد / سمت</th>
                    <th>شروع / بیمه</th>
                    <th>مرخصی مصرف‌شده تا ۱۴۰۵/۰۶/۰۱</th>
                    <th>بانک / شبا</th>
                    <th>شیفت</th>
                    <th>وضعیت</th>
                    {permissions.canEditPersonnel && <th>عملیات</th>}
                  </tr>
                </thead>
                <tbody>
                  {personnel.map((person) => (
                    <tr key={person.id}>
                      <td>{person.personnelNo}</td>
                      <td>
                        <b>{person.fullName}</b>
                        <small className="table-subline">
                          {person.maritalStatus || "—"} ·{" "}
                          {formatNumber(person.childrenCount || 0)} فرزند
                        </small>
                      </td>
                      <td>
                        {person.department}
                        <small className="table-subline">
                          {person.jobTitle}
                        </small>
                      </td>
                      <td>
                        {person.employmentStartDate || "—"}
                        <small className="table-subline">
                          {person.insuranceHistory || "سابقه بیمه ثبت نشده"}
                        </small>
                      </td>
                      <td>
                        {typeof person.leaveUsedDaysTo14050601==="number"?leaveBalanceLabel(person.leaveUsedDaysTo14050601,person.leaveUsedMinutesTo14050601):"دسترسی ندارید"}
                      </td>
                      <td>
                        {person.bankName || "—"}
                        <small className="table-subline" dir="ltr">
                          <span>{person.iban || "—"}</span><PersonnelIban id={person.id} masked={person.iban} showMask={false}/>
                        </small>
                      </td>
                      <td>
                        {shifts.find(
                          (shift) => shift.id === person.defaultShiftId,
                        )?.name || "—"}
                      </td>
                      <td>
                        <span
                          className={`status ${person.isActive ? "done" : "pending"}`}
                        >
                          {person.isActive ? "فعال" : "بایگانی‌شده"}
                        </span>
                      </td>
                      {permissions.canEditPersonnel && (
                        <td>
                          <div className="row-actions">
                            <button
                              className="row-edit"
                              type="button"
                              onClick={() => openPersonnelEditor(person)}
                            >
                              ویرایش
                            </button>
                            <button
                              className={
                                person.isActive ? "row-delete" : "secondary"
                              }
                              type="button"
                              disabled={saving}
                              onClick={() =>
                                void changePersonnelArchive(person)
                              }
                            >
                              {person.isActive ? "بایگانی" : "بازگردانی"}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </CollectionTable>
            </div>
            </PayrollTableDisclosure>
          </article>
        </div>
      )}
      {tab === "shifts" && (
        <>
          {(selectedShift?shiftPermissions.canEdit:shiftPermissions.canRecord)&&<DraftForm draftId={`payroll-shift:${selectedShift?.id||'new'}`}
            key={selectedShift?.id || "new-shift"}
            className="panel warehouse-form"
            onSubmit={saveShift}
          >
            <div className="panel-head">
              <div>
                <h3>{selectedShift ? "ویرایش شیفت" : "تعریف شیفت"}</h3>
                <p>
                  ساعت شروع، پایان و استراحت برای فرم‌های روزانه استفاده می‌شود.
                </p>
              </div>
            </div>
            <div className="fields four">
              <label>
                کد
                <input
                  name="code"
                  defaultValue={selectedShift?.code}
                  required
                />
              </label>
              <label>
                نام
                <input
                  name="name"
                  defaultValue={selectedShift?.name}
                  required
                />
              </label>
              <div className="time-field">
                شروع
                <Time24Picker name="startTime" label="شروع شیفت" defaultValue={selectedShift?.startTime || "07:00"} required/>
              </div>
              <div className="time-field">
                پایان
                <Time24Picker name="endTime" label="پایان شیفت" defaultValue={selectedShift?.endTime || "17:00"} required/>
              </div>
              <label>
                استراحت (دقیقه)
                <NumericInput
                  name="breakMinutes"
                  type="number"
                  min="0"
                  defaultValue={selectedShift?.breakMinutes ?? 90}
                />
              </label>
              <label className="inline-check">
                <input
                  name="isActive"
                  type="checkbox"
                  defaultChecked={
                    selectedShift ? Boolean(selectedShift.isActive) : true
                  }
                  disabled={!shiftPermissions.canDelete && (!selectedShift||Boolean(selectedShift.isActive))}
                />{" "}
                فعال
              </label>
            </div>
            <div className="form-actions">
              <button className="primary" disabled={saving}>
                ذخیره شیفت
              </button>
            </div>
          </DraftForm>}
          <article className="panel table-panel">
            <PayrollTableDisclosure label="شیفت‌ها">
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>کد</th>
                    <th>نام</th>
                    <th>شروع</th>
                    <th>پایان</th>
                    <th>استراحت</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {shifts.map((shift) => (
                    <tr key={shift.id}>
                      <td>{<bdi dir="ltr">{shift.code}</bdi>}</td>
                      <td>{shift.name}</td>
                      <td>{formatBusinessTime(shift.startTime)}</td>
                      <td>{formatBusinessTime(shift.endTime)}</td>
                      <td>{formatNumber(shift.breakMinutes)} دقیقه</td>
                      <td>
                        {shiftPermissions.canEdit&&<button
                          type="button"
                          className="row-edit"
                          onClick={() => setSelectedShift(shift)}
                        >
                          ویرایش
                        </button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </SortableTable>
            </div>
            </PayrollTableDisclosure>
          </article>
        </>
      )}
      {tab === "payroll" && (
        <>
          <article className="panel table-panel payroll-penalty-ledger">
            <h3>دفتر جرایم گزارش روزانه</h3>
            <p>از ۲۷ مهر ۱۴۰۵؛ مهلت ساعت {dailyReportPolicy.displayCutoff} روز کاری. {dailyReportPolicy.penalty.label} مبنای ذخیره و محاسبه ریال است.</p>
            <PayrollTableDisclosure label="جرایم گزارش روزانه">
            {penaltyGroups.map(group=><details key={group.key} className="payroll-penalty-person">
              <summary>{group.name}{!group.linked&&" (نیازمند اتصال به پرسنل)"} · جمع جریمه {formatNumber(group.totalRial)} ریال</summary>
              <div className="table-wrap"><SortableTable className="mobile-card-table">
                <thead><tr><th>روز گزارش</th><th>کاربر</th><th>دوره</th><th>نوبت</th><th>جریمه (ریال)</th><th>وضعیت</th></tr></thead>
                <tbody>{group.rows.map(row=><tr key={row.id}>
                  <td data-label="روز گزارش">{displayDigits(toJalaliString(new Date(row.reportDate+'T12:00:00Z')))}</td>
                  <td data-label="کاربر">{row.userName}</td><td data-label="دوره">{displayDigits(row.periodLabel)}</td>
                  <td data-label="نوبت">{formatNumber(row.ordinal)}</td><td data-label="جریمه (ریال)">{formatNumber(row.status==='excused_leave'?0:row.amountRial)}</td>
                  <td data-label="وضعیت">{row.status==='excused_leave'?'رفع‌شده به علت مرخصی':row.status==='posted'?'ثبت در کسورات دوره':'منتظر اتصال پرسنلی'}</td>
                </tr>)}</tbody>
              </SortableTable></div>
            </details>)}
            {!penaltyGroups.length&&<p>هنوز جریمه‌ای ثبت نشده است.</p>}
            </PayrollTableDisclosure>
          </article>
          <DraftForm draftId={`payroll-entry:${selectedEntry?.id||'new'}:${periodLabel}`}
            id="payroll-entry-form"
            key={selectedEntry?.id || `new-payroll-${payrollDraftPersonId}`}
            className="panel warehouse-form"
            onSubmit={savePayroll}
          >
            <fieldset disabled={!permissions.canRecord} style={{border:0,padding:0,margin:0,minWidth:0}}>
            <div className="panel-head">
              <div>
                <h3>
                  {selectedEntry
                    ? "ویرایش ردیف حقوق"
                    : "ثبت کارکرد و حقوق ماهانه"}
                </h3>
                <p>
                  مبالغ پایه پس از دریافت لیست حقوقی نهایی تکمیل می‌شوند؛ همه
                  تغییرات در ممیزی می‌مانند.
                </p>
              </div>
            </div>
            <div className="fields four">
              <label>
                دوره
                <input
                  name="periodLabel"
                  value={selectedEntry?.periodLabel || periodLabel}
                  onChange={(event) => setPeriodLabel(event.target.value)}
                  placeholder="۱۴۰۵/۰۵"
                  required
                />
              </label>
              <label>
                پرسنل
                <select
                  name="personnelId"
                  defaultValue={selectedEntry?.personnelId || payrollDraftPersonId}
                  onChange={e=>setPayrollPersonId(e.target.value)}
                  required
                >
                  <option value="">انتخاب پرسنل</option>
                  {personnel
                    .filter((person) => Boolean(person.isActive))
                    .map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.fullName} · {person.personnelNo}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                روزهای کارکرد
                <NumericInput
                  name="workDays"
                  type="number"
                  min="0"
                  step="0.5"
                  defaultValue={selectedEntry?.workDays || 0}
                />
              </label>
              {canViewPayrollLeave?<><label>
                مرخصی فایل (روز)
                <NumericInput
                  name="reportedLeaveDays"
                  type="number"
                  min="0"
                  step="0.5"
                  defaultValue={selectedEntry?.reportedLeaveDays || 0}
                />
              </label>
              <label>
                مرخصی فایل (دقیقه)
                <NumericInput
                  name="reportedLeaveMinutes"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.reportedLeaveMinutes || 0}
                />
              </label>
              <label>
                کل مرخصی استفاده‌شده
                <input
                  name="totalLeaveUsedText"
                  defaultValue={selectedEntry?.totalLeaveUsedText || ""}
                  placeholder="مثلاً ۱۴ روز + ۳ ساعت"
                />
              </label></>:<p className="muted">به اطلاعات مرخصی این پرسنل دسترسی ندارید.</p>}
              <label>
                حقوق پایه (ریال)
                <NumericInput
                  name="baseSalary"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.baseSalary || 0}
                />
              </label>
              {selectedEntry?.overtimeMonthlyBase==null && <label>
                مبنای ماهانهٔ مستند اضافه‌کاری (ریال)
                <NumericInput name="overtimeMonthlyBase" type="number" min="1" />
              </label>}
              <label>
                اضافه‌کار منبع (دقیقه)
                <NumericInput
                  name="overtimeMinutes"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.sourceOvertimeMinutes ?? selectedEntry?.overtimeMinutes ?? 0}
                />
              </label>
              <label>
                مبلغ اضافه‌کار منبع (ریال)
                <NumericInput
                  name="overtimeAmount"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.sourceOvertimeAmount ?? selectedEntry?.overtimeAmount ?? 0}
                />
              </label>
              <label>
                کسرکار (دقیقه)
                <NumericInput
                  name="undertimeMinutes"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.undertimeMinutes || 0}
                />
              </label>
              <label>
                مبلغ کسرکار (ریال)
                <NumericInput
                  name="undertimeAmount"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.undertimeAmount || 0}
                />
              </label>
              <label>
                هزینه ناهار (ریال)
                <NumericInput
                  name="lunchCost"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.lunchCost || 0}
                />
              </label>
              <label>جریمهٔ خودکار گزارش روزانه (ریال)<input readOnly value={formatNumber(dailyReportPenalties.filter(f=>f.personnelId===(selectedEntry?.personnelId||payrollPersonId)&&f.periodLabel===(selectedEntry?.periodLabel||periodLabel)&&f.status!=="excused_leave").reduce((n,f)=>n+f.amountRial,0))}/><small>از دفتر جرایم همین ماه؛ علاوه بر جریمهٔ دستی در حقوق نهایی کسر می‌شود.</small></label>
              <label>
                جریمه انضباطی دستی (ریال)
                <NumericInput
                  name="disciplinaryFine"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.disciplinaryFine || 0}
                />
              </label>
              <label>
                جریمه عملکرد (ریال)
                <NumericInput
                  name="performanceFine"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.performanceFine || 0}
                />
              </label>
              <label>
                پاداش عملکرد (ریال)
                <NumericInput
                  name="performanceReward"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.performanceReward || 0}
                />
              </label>
              <label>
                کسر مساعده (ریال)
                <NumericInput
                  name="advanceDeduction"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.advanceDeduction || 0}
                />
              </label>
              <label>
                چندمین مساعده سال
                <NumericInput
                  name="advanceSequence"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.advanceSequence || 0}
                />
              </label>
              <label>
                بیمه (ریال)
                <NumericInput
                  name="insuranceDeduction"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.insuranceDeduction || 0}
                />
              </label>
              <label>
                مالیات (ریال)
                <NumericInput
                  name="taxDeduction"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.taxDeduction || 0}
                />
              </label>
              <label>
                سایر مزایا (ریال)
                <NumericInput
                  name="otherEarnings"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.otherEarnings || 0}
                />
              </label>
              <label>
                سایر کسورات (ریال)
                <NumericInput
                  name="otherDeductions"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.otherDeductions || 0}
                />
              </label>
              <label>
                هزینه سرویس راننده (ریال)
                <NumericInput
                  name="serviceDriverCost"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.serviceDriverCost || 0}
                />
              </label>
            </div>
            <label className="full-field">
              توضیحات
              <textarea name="notes" defaultValue={selectedEntry?.notes} />
            </label>
            <div className="form-actions">
              <button className="primary" disabled={saving}>
                ذخیره ردیف حقوق
              </button>
            </div>
            </fieldset>
          </DraftForm>
          <article className="panel table-panel">
            <div className="panel-head">
              <label>
                نمایش دوره
                <input
                  value={periodLabel}
                  onChange={(event) => setPeriodLabel(event.target.value)}
                />
              </label>
              <span className="badge blue">
                {formatNumber(visibleEntries.length)} نفر
              </span>
            </div>
            <PayrollTableDisclosure label="ریز حقوق دوره">
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>پرسنل</th>
                    <th>کارکرد ثبت‌شده</th>
                    <th>مصرف استحقاقی ماه</th>
                    <th>اضافه‌کار</th>
                    <th>کسرکار</th>
                    <th>پاداش (ریال)</th>
                    <th>مساعده (ریال)</th>
                    <th>ناخالص (ریال)</th>
                    <th>کسورات (ریال)</th>
                    <th>خالص (ریال)</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEntries.length ? (
                    visibleEntries.map((entry) => (
                      <tr key={entry.id}>
                        <td>
                          <b>{entry.personnelName}</b>
                          <small className="table-subline">
                            {displayDigits(entry.periodLabel)}
                          </small>
                        </td>
                        <td>
                          {recordedWorkDays(entry).toLocaleString("fa-IR", {
                            maximumFractionDigits: 2,
                          })}
                          <small className="table-subline">
                            از {entry.workDays.toLocaleString("fa-IR")} روز
                            ثبت‌شده
                          </small>
                        </td>
                        <td>
                          {typeof entry.leaveDays==="number"?<>{formatNumber(entry.leaveDays)} روز
                          <small className="table-subline">
                            {leaveBalanceLabel(0,entry.leaveMinutes)}
                          </small>
                          {entry.approvedLeave && <small className="table-subline">
                            استعلاجی {formatNumber(entry.approvedLeave.sickMinutes)}، تشویقی {formatNumber(entry.approvedLeave.incentiveMinutes)}،
                            غیبت {formatNumber(entry.approvedLeave.absenceMinutes)} و مازاد بدون حقوق {entry.approvedLeave.unpaidMinutes===null?"نامشخص":formatNumber(entry.approvedLeave.unpaidMinutes)} دقیقه
                          </small>}</>:"دسترسی ندارید"}
                        </td>
                        <td>{entry.unratedOvertimeMinutes ? <>{formatNumber(entry.unratedOvertimeMinutes)} دقیقه تأییدشده؛ مبنای ماهانه نامشخص</> : <>{formatNumber(entry.overtimeMinutes)} دقیقه · {formatNumber(entry.overtimeAmount)} ریال</>}</td>
                        <td>{formatNumber(entry.undertimeMinutes)} دقیقه</td>
                        <td data-label="پاداش (ریال)">{formatNumber(entry.performanceReward)}</td>
                        <td data-label="مساعده (ریال)">
                          {formatNumber(entry.advanceDeduction)}
                          <small className="table-subline">
                            نوبت {formatNumber(entry.advanceSequence)}
                          </small>
                        </td>
                        <td data-label="ناخالص (ریال)">{formatNumber(entry.grossPay)}</td>
                        <td data-label="کسورات (ریال)">{formatNumber(entry.totalDeductions)}<small className="table-subline">جریمه گزارش روزانه: {formatNumber(entry.dailyReportFine||0)} ریال</small></td>
                        <td className="green-text" data-label="خالص (ریال)">
                          {formatNumber(entry.netPay)}
                          {Boolean(entry.unratedOvertimeMinutes) && <small className="table-subline">مبلغ قبلی؛ نیازمند محاسبه اضافه‌کار</small>}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="row-edit"
                            hidden={!permissions.canRecord}
                            disabled={saving||!permissions.canRecord}
                            onClick={() => openPayrollEntry(entry.id)}
                          >
                            ویرایش
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={11} className="empty-cell">
                        برای این دوره ردیفی ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </SortableTable>
            </div>
            </PayrollTableDisclosure>
          </article>
        </>
      )}
      {dialogNode}
    </section>
  );
}
