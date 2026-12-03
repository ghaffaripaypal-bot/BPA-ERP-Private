'use client';
import {useEffect, useState} from 'react';
import {displayDigits} from '../lib/display-format.mjs';
import {formatBusinessDate, formatBusinessTime, formatEventTime} from '../lib/locale-format.mjs';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';

type ArchiveRow = {
  id: string; kind: 'leave' | 'overtime'; leaveType: string; fromDate: string; toDate: string;
  startTime: string; endTime: string; status: string; supervisorApprovedAt: string | null; reviewedAt: string | null; rejectionReason: string | null;
};
type Page = {linked: boolean; rows: ArchiveRow[]; nextCursor: string | null};
const endpoint = '/api/profile/requests';
const requestError = 'دریافت آرشیو درخواست‌ها انجام نشد.';
const states: Record<string, string> = {
  pending_supervisor: 'در انتظار تأیید سرپرست', pending_manager: 'در انتظار تأیید مدیر',
  rejected: 'رد شده', cancelled: 'لغو شده',
};

function ArchivePage({cursor, previous, next, pageNumber}: {
  cursor: string; previous: () => void; next: (cursor: string) => void; pageNumber: number;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await deadlineFetch(fetch, 20000, requestError)(
          endpoint + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
          {cache: 'no-store', signal: controller.signal}
        );
        if (response.status === 401) throw Error('برای دیدن آرشیو دوباره وارد حساب شوید.');
        if (!response.ok) throw Error(requestError);
        const result: Page = await response.json();
        if (!controller.signal.aborted) setPage(result);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : requestError);
      }
    }
    void load();
    return () => controller.abort();
  }, [cursor, attempt]);

  if (error) return <div role="alert">{error} <button type="button" className="secondary"
    onClick={() => {setError(''); setAttempt(value => value + 1);}}>تلاش دوباره</button></div>;
  if (!page) return <p role="status">در حال دریافت درخواست‌ها…</p>;
  if (!page.linked) return <p>برای مشاهدهٔ آرشیو، حساب شما باید به پروندهٔ پرسنلی خودتان متصل باشد.</p>;
  return <>
    {page.rows.length > 0 ? <div className="table-wrap"><table className="mobile-card-table" aria-label="آرشیو درخواست‌های من">
      <thead><tr>{['درخواست', 'تاریخ درخواست‌شده', 'ساعت', 'وضعیت درخواست'].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
      <tbody>{page.rows.map(row => <tr key={row.kind + ':' + row.id}>
        <td data-label="درخواست">{row.kind === 'overtime' ? 'اضافه‌کاری' : row.leaveType === 'hourly' ? 'مرخصی ساعتی' : 'مرخصی روزانه'}</td>
        <td data-label="تاریخ درخواست‌شده"><span><bdi>{formatBusinessDate(row.fromDate)}</bdi>
          {row.toDate !== row.fromDate && <> تا <bdi>{formatBusinessDate(row.toDate)}</bdi></>}</span></td>
        <td data-label="ساعت">{row.startTime && row.endTime ? <span><bdi>{formatBusinessTime(row.startTime)}</bdi> تا <bdi>{formatBusinessTime(row.endTime)}</bdi></span> : row.kind === 'leave' && row.leaveType === 'daily' ? 'تمام‌روز' : 'ساعت نامشخص'}</td>
        <td data-label="وضعیت درخواست"><div>{row.status === 'registered'
          ? row.reviewedAt ? 'تأیید نهایی' : 'ثبت قطعی' : states[row.status] || 'وضعیت نامشخص'}
          {row.reviewedAt && <div className="muted">{formatEventTime(row.reviewedAt)}</div>}
          {row.supervisorApprovedAt && <div className="muted">تأیید سرپرست · {formatEventTime(row.supervisorApprovedAt)}</div>}
          {row.status === 'rejected' && row.rejectionReason && <div>دلیل رد: {row.rejectionReason}</div>}
        </div></td>
      </tr>)}</tbody>
    </table></div> : <p>درخواست مرخصی یا اضافه‌کاری برای نمایش وجود ندارد.</p>}
    {(pageNumber > 1 || page.nextCursor) && <nav aria-label="صفحه‌های آرشیو" className="form-actions">
      <button type="button" className="secondary" disabled={pageNumber === 1} onClick={previous}>صفحهٔ قبل</button>
      <span>{'صفحهٔ ' + displayDigits(pageNumber)}</span>
      <button type="button" className="secondary" disabled={!page.nextCursor}
        onClick={() => {if (page.nextCursor) next(page.nextCursor);}}>صفحهٔ بعد</button>
    </nav>}
  </>;
}

function ArchiveHistory() {
  const [cursors, setCursors] = useState(['']);
  const cursor = cursors[cursors.length - 1];
  return <article className="panel"><ArchivePage key={cursor} cursor={cursor} pageNumber={cursors.length}
    previous={() => setCursors(pages => pages.slice(0, -1))} next={token => setCursors(pages => [...pages, token])}/></article>;
}

export function PersonalRequestArchive() {
  const [open, setOpen] = useState(false);
  return <details id="profile-requests" className="profile-section" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>آرشیو مرخصی و اضافه‌کاری من</summary>
    {open && <ArchiveHistory/>}
  </details>;
}
