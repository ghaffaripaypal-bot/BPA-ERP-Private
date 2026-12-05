import type {ReactNode} from 'react';
import {displayDigits} from '../lib/display-format.mjs';
import './hr-request-amendment.css';

type AmendmentFields = { startTime:string; endTime:string; notes:string };
export type LeaveAmendmentFields = AmendmentFields & { leaveType:'hourly'|'daily'; leaveDate:string; leaveEndDate:string };
export type OvertimeAmendmentFields = AmendmentFields & { workDate:string };
export type HrRequestAmendment<Fields extends AmendmentFields> = {
  id:string;
  revision:number;
  status:'pending_supervisor'|'pending_manager'|'approved'|'rejected';
  reason:string;
  fields:Fields;
  canReview:boolean;
};

const amendmentLabels:Record<HrRequestAmendment<AmendmentFields>['status'],string> = {
  pending_supervisor:'اصلاحیه در انتظار تأیید سرپرست',
  pending_manager:'اصلاحیه در انتظار تأیید نهایی',
  approved:'اصلاحیه تأیید شد',
  rejected:'اصلاحیه رد شد',
};

export function isPendingAmendment(status?:string) {
  return status==='pending_supervisor'||status==='pending_manager';
}

function AmendmentReadback({amendment,current,children}:{amendment:HrRequestAmendment<AmendmentFields>;current:ReactNode;children:ReactNode}) {
  return <div className="hr-request-amendment" role="group" aria-label="جزئیات اصلاحیه">
    <p>{amendmentLabels[amendment.status]}</p>
    {isPendingAmendment(amendment.status)&&<p>ثبت فعلی · {current}</p>}
    <p>پیشنهاد · {children}</p>
    {amendment.fields.notes&&<p>توضیح پیشنهادی · {amendment.fields.notes}</p>}
    {amendment.reason&&<p>دلیل اصلاح · {amendment.reason}</p>}
    {isPendingAmendment(amendment.status)&&<p className="muted">تا تأیید نهایی، ثبت قبلی مبنای محاسبه است.</p>}
  </div>;
}

type LeaveSchedule=Omit<LeaveAmendmentFields,'leaveType'|'notes'>&{leaveType:string};
function leaveSchedule({leaveType,leaveDate,leaveEndDate,startTime,endTime}:LeaveSchedule) {
  return <><bdi>{displayDigits(leaveDate)}</bdi>
    {leaveType==='daily'&&leaveEndDate!==leaveDate&&<> تا <bdi>{displayDigits(leaveEndDate)}</bdi></>}
    {leaveType==='hourly'?<> · <bdi>{displayDigits(startTime)}</bdi> تا <bdi>{displayDigits(endTime)}</bdi></>:' · تمام روز'}
  </>;
}

export function LeaveAmendmentReadback({amendment,current}:{amendment:HrRequestAmendment<LeaveAmendmentFields>;current:LeaveSchedule}) {
  return <AmendmentReadback amendment={amendment} current={leaveSchedule(current)}>{leaveSchedule(amendment.fields)}</AmendmentReadback>;
}

type OvertimeSchedule=Omit<OvertimeAmendmentFields,'notes'>;
function overtimeSchedule({workDate,startTime,endTime}:OvertimeSchedule) {
  return <><bdi>{displayDigits(workDate)}</bdi> · <bdi>{displayDigits(startTime)}</bdi> تا <bdi>{displayDigits(endTime)}</bdi></>;
}

export function OvertimeAmendmentReadback({amendment,current}:{amendment:HrRequestAmendment<OvertimeAmendmentFields>;current:OvertimeSchedule}) {
  return <AmendmentReadback amendment={amendment} current={overtimeSchedule(current)}>{overtimeSchedule(amendment.fields)}</AmendmentReadback>;
}

export const amendmentReasonRequired='دلیل اصلاح را وارد کنید.';
export const amendmentReasonLimit=500;
export function amendmentRejectionReasonIssue(value:string) {
  const reason=value.trim();
  return !reason||reason.length>amendmentReasonLimit?'دلیل رد را تا ۵۰۰ نویسه وارد کنید.':'';
}
