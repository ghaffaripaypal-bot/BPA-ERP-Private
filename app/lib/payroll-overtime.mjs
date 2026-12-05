import {reportDate} from './management-report-filters.mjs';
import {jalaliMonthDays,paddedDateSql} from './production-period.mjs';

// Reprice only the month enrolled by a payroll write or an actual final approval.
// Work decisions call this in the same D1 batch, after changing status and auditing it.
// Both payroll and the final-decision overlap guard use the same approved evidence.
export const approvedOvertimeEvidenceSql = `w.work_type='overtime' AND a.status='registered'
    AND a.final_user_id<>'' AND a.final_reviewed_at<>''
    AND EXISTS(SELECT 1 FROM audit_events e
      WHERE e.entity_type='personnel_work' AND e.entity_id=w.id AND e.action IN ('approve_work','approve_overtime_amendment')
        AND e.created_by_user_id=a.final_user_id
        AND json_extract(CASE WHEN json_valid(e.after_data) THEN e.after_data ELSE '{}' END,'$.approvalPolicy')='factory-manager-v1')`;

const normalizedWorkDay=paddedDateSql('w.work_date');
export const approvedOvertimeMinutesSql = `SELECT COALESCE(SUM(w.minutes),0)
  FROM personnel_work_records w
  JOIN personnel_work_approvals a ON a.work_id=w.id
  WHERE w.personnel_id=p.personnel_id AND CASE
      WHEN w.work_date GLOB '1[2-6][0-9][0-9]/[0-9][0-9]/[0-9][0-9]' THEN substr(w.work_date,1,7)=p.period_label
      WHEN substr(${normalizedWorkDay},1,7)=p.period_label THEN 1
      ELSE EXISTS(SELECT 1 FROM production_calendar_months m WHERE m.period_key=p.period_label
        AND ${normalizedWorkDay}>=m.gregorian_start AND ${normalizedWorkDay}<m.gregorian_end)
    END
    AND ${approvedOvertimeEvidenceSql}`;

export function monthlyOvertimeBase({saved,agreed,explicit,earned,workDays,monthDays}) {
  if(saved!=null)return Number(saved);
  if(agreed>0)return agreed;
  if(explicit>0)return explicit;
  return workDays>=monthDays && earned>0 ? earned : null;
}

function recalculate(db, person, period, payrollWrite=false) {
  // 7 / 57600 = 1.4 / (192 hours × 60 minutes). Round only the monthly total.
  // Preserve the existing payroll floor for ordinary deductions and the separately posted fine.
  return db.prepare(`WITH approved AS MATERIALIZED (
    SELECT p.id,s.monthly_base_rial,(${approvedOvertimeMinutesSql}) AS minutes
    FROM payroll_entries p JOIN payroll_overtime_sources s ON s.entry_id=p.id
    WHERE p.personnel_id=? AND p.period_label=? AND (s.monthly_base_rial IS NOT NULL OR ?=1)
  ), payable AS (
    SELECT id,CASE WHEN monthly_base_rial IS NULL THEN 0 ELSE minutes END AS minutes,
      ROUND(COALESCE(monthly_base_rial,0) * 7.0 * minutes / 57600) AS amount FROM approved
  )
  UPDATE payroll_entries AS p SET overtime_minutes=v.minutes,overtime_amount=v.amount,
    gross_pay=p.gross_pay-p.overtime_amount+v.amount,
    net_pay=MAX(0,p.gross_pay-p.overtime_amount+v.amount-(p.total_deductions-p.daily_report_fine))-p.daily_report_fine,
    updated_at=CURRENT_TIMESTAMP
  FROM payable v WHERE p.id=v.id`).bind(person,period,Number(payrollWrite));
}

export function payrollSourceStatements(db,person,period,monthlyBase,agreedBasis) {
  // The immediately preceding upsert in this batch contains the untouched inputs.
  return [
    db.prepare(`INSERT INTO payroll_overtime_sources(entry_id,monthly_base_rial,agreed_basis,source_minutes,source_amount_rial)
      SELECT id,?,?,overtime_minutes,overtime_amount FROM payroll_entries WHERE personnel_id=? AND period_label=?
      ON CONFLICT(entry_id) DO UPDATE SET legacy_hold=0,monthly_base_rial=excluded.monthly_base_rial,agreed_basis=excluded.agreed_basis,
        source_minutes=excluded.source_minutes,source_amount_rial=excluded.source_amount_rial`)
      .bind(monthlyBase,agreedBasis?1:0,person,period),
    recalculate(db,person,period,true),
  ];
}

export function refreshWorkPayroll(db,person,workDate,{enroll=false}={}) {
  const period=reportDate(workDate).slice(0,7);
  const statements=[];
  if(enroll) {
    // A partial legacy payslip holds earned pay, not the full monthly rate.
    statements.push(db.prepare(`INSERT INTO payroll_overtime_sources(entry_id,monthly_base_rial,legacy_hold,agreed_basis,source_minutes,source_amount_rial)
      SELECT id,CASE WHEN work_days>=? AND base_salary>0 THEN base_salary END,1,0,overtime_minutes,overtime_amount FROM payroll_entries WHERE personnel_id=? AND period_label=?
      ON CONFLICT(entry_id) DO NOTHING`).bind(jalaliMonthDays(period),person,period));
  }
  statements.push(recalculate(db,person,period));
  return statements;
}
