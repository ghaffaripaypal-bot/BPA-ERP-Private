import {personnelAccountLinksSql} from './personnel-account-links.mjs';

const pageSize = 25;

export function parseArchiveCursor(raw) {
  if (raw === null) return [];
  try {
    const value = JSON.parse(raw);
    if (Array.isArray(value) && value.length === 3 &&
        value.every(part => typeof part === 'string' && part.length > 0 && part.length <= 160) &&
        ['leave', 'overtime'].includes(value[1])) return value;
  } catch { /* malformed cursor */ }
  return null;
}

export async function readPersonalRequestArchive(db, userId, cursor = []) {
  const {results} = await db.prepare(`WITH subject AS (
    SELECT id FROM (${personnelAccountLinksSql}) WHERE accountId=?
  ), requests AS (
    SELECT l.created_at AS createdAt,'leave' AS kind,l.id,l.leave_type AS leaveType,
      l.leave_date AS fromDate,COALESCE(NULLIF(l.leave_end_date,''),l.leave_date) AS toDate,
      l.start_time AS startTime,l.end_time AS endTime,l.status,a.supervisor_approved_at AS supervisorApprovedAt,
      a.final_reviewed_at AS reviewedAt,a.rejection_reason AS rejectionReason
    FROM personnel_leaves l JOIN subject ON subject.id=l.personnel_id
    LEFT JOIN personnel_leave_approvals a ON a.leave_id=l.id
    WHERE l.leave_category<>'absence'
    UNION ALL
    SELECT w.created_at,'overtime',w.id,'',w.work_date,w.work_date,w.start_time,w.end_time,
      COALESCE(a.status,'registered'),a.supervisor_approved_at,a.final_reviewed_at,a.rejection_reason
    FROM personnel_work_records w JOIN subject ON subject.id=w.personnel_id
    LEFT JOIN personnel_work_approvals a ON a.work_id=w.id
    WHERE w.work_type='overtime'
  ), page AS (
    SELECT * FROM requests ${cursor.length ? 'WHERE (createdAt,kind,id)<(?,?,?)' : ''}
    ORDER BY createdAt DESC,kind DESC,id DESC LIMIT ?
  )
  SELECT EXISTS(SELECT 1 FROM subject) AS linked,page.* FROM (SELECT 1) LEFT JOIN page ON 1
  ORDER BY createdAt DESC,kind DESC,id DESC`).bind(userId, ...cursor, pageSize + 1).all();

  const rows = results.filter(row => row.id).slice(0, pageSize).map(({linked, ...row}) => row);
  const last = rows.at(-1);
  return {
    linked: Boolean(results[0]?.linked), rows,
    nextCursor: last && results.length > pageSize ? JSON.stringify([last.createdAt, last.kind, last.id]) : null,
  };
}
