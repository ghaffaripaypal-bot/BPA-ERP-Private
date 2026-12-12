"use client";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WorkspaceSubnav } from '../Workspace';
import { JalaliDatePicker, formatNumber, toJalaliString } from './WorkspaceShared';
import type { FactoryUser } from './WorkspaceTypes';
import type { ExitPermitCapabilities } from '../../lib/exit-permits-access.mjs';
import type { ExitPermitTypeRow } from '../../lib/exit-permit-types.mjs';
import type {
  ExitPermitHistoryRow,
  ExitPermitRow,
  ExitPermitStockOption,
} from '../../lib/exit-permits.mjs';
import './exit-permits.css';

type TabId = 'list' | 'new' | 'overdue';
type WarehouseOption = { id: string; code: string; name: string; warehouseType: string };
type DraftLine = { key: string; warehouseId: string; inventoryItemId: string; quantity: string; notes: string };

const sterileExitNotice = 'اگر همین محموله را با حوالهٔ استریل از موجودی کم کرده‌اید، نگهبان باید هنگام ثبت عبور همان حواله را انتخاب کند. اگر حواله در فهرست نیست، ثبت را متوقف و با انباردار بررسی کنید.';

function canSelectStock(stock: ExitPermitStockOption) {
  return !stock.blocked && stock.maxOutboundQty > 0;
}

const STATUS_FILTERS: readonly [string, string][] = [
  ['', 'همه'],
  ['pending_warehouse', 'منتظر انباردار'],
  ['pending_security', 'منتظر نگهبانی'],
  ['pending_management', 'منتظر مدیریت'],
  ['approved_for_exit', 'آمادهٔ خروج در درب'],
  ['exited', 'خارج‌شده'],
  ['returned', 'برگشت‌خورده'],
  ['rejected', 'ردشده'],
];

const STAGE_NAMES: Record<string, string> = {
  requester: 'درخواست‌کننده',
  warehouse: 'انباردار',
  security: 'نگهبانی',
  management: 'مدیریت',
  gate: 'نگهبانی در درب',
  return: 'برگشت انبار',
};

const ACTION_NAMES: Record<string, string> = {
  create: 'ثبت درخواست مجوز خروج',
  approve: 'تأیید مرحله',
  reject: 'رد مجوز',
  return_to_previous: 'رد و برگشت به مرحلهٔ نگهبانی',
  gate_exit: 'ثبت خروج واقعی در درب و کسر موجودی',
  record_return: 'ثبت سند برگشت و بازگشت موجودی',
};

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || 'عملیات انجام نشد.');
  return data;
}

function useIdempotencyKey() {
  const held = useRef({ signature: '', key: '' });
  return (body: unknown) => {
    const signature = JSON.stringify(body);
    if (held.current.signature !== signature) {
      held.current = { signature, key: crypto.randomUUID() };
    }
    return held.current.key;
  };
}

function statusTone(permit: ExitPermitRow): 'info' | 'warning' | 'danger' | 'success' {
  if (permit.status === 'rejected' || permit.isOverdue) return 'danger';
  if (permit.status === 'returned' || (permit.status === 'exited' && !permit.requiresReturn)) return 'success';
  if (permit.status === 'approved_for_exit' || permit.status === 'exited') return 'warning';
  return 'info';
}

function currentTime24(): string {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Tehran',
      })
        .formatToParts(new Date())
        .map((part) => [part.type, part.value])
    );
    const h = parts.hour === '24' ? '00' : String(parts.hour || '08').padStart(2, '0');
    return `${h}:${String(parts.minute || '00').padStart(2, '0')}`;
  } catch {
    return '08:00';
  }
}

function PermitStepper({ permit }: { permit: ExitPermitRow }) {
  const steps: {
    num: string;
    title: string;
    state: 'done' | 'current' | 'pending' | 'rejected' | 'skipped';
    actor: string;
    time: string;
  }[] = [
    {
      num: '۱',
      title: 'درخواست‌کننده',
      state: 'done',
      actor: permit.requesterName,
      time: permit.plannedExitDate,
    },
    {
      num: '۲',
      title: 'تأیید انباردار',
      state: permit.warehouseReviewedAt
        ? 'done'
        : permit.status === 'rejected' && permit.rejectionStage === 'warehouse'
        ? 'rejected'
        : permit.status === 'pending_warehouse'
        ? 'current'
        : 'pending',
      actor:
        permit.warehouseReviewerName ||
        (permit.rejectionStage === 'warehouse' ? permit.rejectedByName : 'منتظر کنترل موجودی و Lot'),
      time: permit.warehouseReviewedAt ? permit.warehouseReviewedAt.slice(0, 16) : '',
    },
    {
      num: '۳',
      title: 'تأیید نگهبانی',
      state: permit.securityReviewedAt
        ? 'done'
        : permit.status === 'rejected' && permit.rejectionStage === 'security'
        ? 'rejected'
        : permit.status === 'pending_security'
        ? 'current'
        : 'pending',
      actor:
        permit.securityReviewerName ||
        (permit.rejectionStage === 'security'
          ? permit.rejectedByName
          : permit.rejectionStage === 'management' && permit.status === 'pending_security'
          ? 'برگشت‌خورده از مدیریت'
          : 'کنترل بار و گیرنده'),
      time: permit.securityReviewedAt ? permit.securityReviewedAt.slice(0, 16) : '',
    },
    {
      num: '۴',
      title: 'امضای مدیریت',
      state: permit.managementReviewedAt
        ? 'done'
        : permit.status === 'pending_management'
        ? 'current'
        : 'pending',
      actor: permit.managementReviewerName || 'صدور مجوز خروج',
      time: permit.managementReviewedAt ? permit.managementReviewedAt.slice(0, 16) : '',
    },
    {
      num: '۵',
      title: 'خروج در درب',
      state: permit.actualExitAt
        ? 'done'
        : permit.status === 'approved_for_exit'
        ? 'current'
        : 'pending',
      actor: permit.gateActorName || 'ثبت زمان واقعی عبور',
      time: permit.actualExitAt || '',
    },
    {
      num: '۶',
      title: 'برگشت به انبار',
      state: !permit.requiresReturn
        ? 'skipped'
        : permit.status === 'returned'
        ? 'done'
        : permit.status === 'exited'
        ? 'current'
        : 'pending',
      actor: !permit.requiresReturn
        ? 'نیاز به برگشت ندارد'
        : permit.returnActorName || 'بازگشت موجودی و بستن مجوز',
      time: permit.actualReturnDate || '',
    },
  ];

  return (
    <ol className="ep-stepper" aria-label="زنجیرهٔ تأیید مجوز خروج">
      {steps.map((step) => (
        <li key={step.num} className="ep-step" data-state={step.state}>
          <div className="ep-step-head">
            <span className="ep-step-num" aria-hidden="true">
              {step.num}
            </span>
            <span>{step.title}</span>
          </div>
          <span className="ep-step-actor">{step.actor}</span>
          {step.time && (
            <span className="ep-step-actor" dir="ltr">
              <bdi dir="ltr">{step.time}</bdi>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function DispatchReferences({ permit }: { permit: ExitPermitRow }) {
  if (!permit.items.some((item) => item.sterileLink)) return null;
  return (
    <section className="ep-alert ep-gate-references" data-tone="info" aria-label="عبور با حوالهٔ استریل">
      {permit.items.map(({ id, lineNo, sterileLink: link }) => link && (
        <div key={id}>
          ردیف {formatNumber(lineNo)} · حوالهٔ استریل <bdi dir="ltr">{link.dispatchNo}</bdi> ·
          زمان حواله <bdi dir="ltr">{link.dispatchDate} {link.dispatchTime}</bdi>
          {!link.dispatchTime && ' (ساعت ثبت نشده)'}
        </div>
      ))}
      <div>
        عبور بدون کسر دوباره · زمان واقعی <bdi dir="ltr">{permit.actualExitAt}</bdi> · {permit.gateActorName}
      </div>
    </section>
  );
}

function PrintablePermitSheet({
  permit,
  onClose,
}: {
  permit: ExitPermitRow;
  onClose: () => void;
}) {
  return (
    <article className="ep-print-sheet" aria-label="نسخهٔ قابل چاپ مجوز خروج">
      <div className="ep-action-row ep-no-print" style={{ justifyContent: 'space-between' }}>
        <span>پیش‌نمایش رسمی چاپ مجوز خروج (دارای چهار کادر تأیید)</span>
        <div className="ep-action-row">
          <button
            type="button"
            className="primary"
            onClick={() => window.print()}
          >
            چاپ مجوز
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            بستن پیش‌نمایش
          </button>
        </div>
      </div>

      <header className="ep-print-header">
        <div>
          <h2>برگهٔ مجوز خروج کالا از کارخانه</h2>
          <p className="muted" style={{ margin: '.25rem 0 0' }}>
            سامانه BPA ERP — کنترل خروج کالا و اقلام
          </p>
        </div>
        <div className="ep-print-meta">
          <span>
            شماره مجوز: <bdi dir="ltr">{permit.permitNo}</bdi>
          </span>
          <span>نوع خروج: {permit.exitTypeName}</span>
          <span>
            تاریخ خروج مقرر: <bdi dir="ltr">{permit.plannedExitDate}</bdi>
          </span>
          {permit.expectedReturnDate && (
            <span>
              تاریخ برگشت مقرر: <bdi dir="ltr">{permit.expectedReturnDate}</bdi>
            </span>
          )}
        </div>
      </header>

      <dl className="ep-facts">
        <div>
          <dt>درخواست‌کننده</dt>
          <dd>{permit.requesterName}</dd>
        </div>
        <div>
          <dt>گیرنده / تحویل‌گیرنده</dt>
          <dd>{permit.recipientName}</dd>
        </div>
        <div>
          <dt>مقصد</dt>
          <dd>{permit.destination || '—'}</dd>
        </div>
        <div>
          <dt>علت خروج</dt>
          <dd>{permit.reason}</dd>
        </div>
        {permit.notes && (
          <div>
            <dt>توضیحات</dt>
            <dd>{permit.notes}</dd>
          </div>
        )}
      </dl>

      <DispatchReferences permit={permit} />
      <div className="ep-table-wrap">
        <table className="ep-table">
          <thead>
            <tr>
              <th>ردیف</th>
              <th>انبار</th>
              <th>شرح کالا</th>
              <th>Lot</th>
              <th>مقدار درخواستی</th>
              <th>مقدار تأیید انبار</th>
              <th>واحد</th>
              <th>شماره سند خروج</th>
            </tr>
          </thead>
          <tbody>
            {permit.items.map((item) => (
              <tr key={item.id}>
                <td>{formatNumber(item.lineNo)}</td>
                <td>{item.warehouseName}</td>
                <td>{item.itemName}</td>
                <td dir="ltr">
                  <bdi dir="ltr">{item.lotNumber || '—'}</bdi>
                </td>
                <td>{formatNumber(item.requestedQty)}</td>
                <td>{formatNumber(item.approvedQty)}</td>
                <td>{item.unit}</td>
                <td dir="ltr">
                  <bdi dir="ltr">{item.outMovementId || 'در انتظار خروج'}</bdi>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section aria-label="چهار تأیید رسمی مجوز خروج">
        <h3 style={{ marginBlockEnd: '.6rem', fontSize: '.95rem' }}>
          تأییدیه‌ها و امضاهای زنجیرهٔ مجوز خروج (۴ مرحله)
        </h3>
        <div className="ep-print-sigs">
          <div className="ep-sig-box">
            <div className="ep-sig-title">
              <span>۱. تأیید انباردار (موجودی و Lot)</span>
              <span>{permit.warehouseReviewedAt ? 'تأییدشده' : 'ثبت‌نشده'}</span>
            </div>
            <span className="ep-sig-actor">مسئول: {permit.warehouseReviewerName || '—'}</span>
            <span className="ep-sig-time" dir="ltr">
              <bdi dir="ltr">{permit.warehouseReviewedAt || '—'}</bdi>
            </span>
            {permit.warehouseNote && <span className="ep-sig-note">یادداشت: {permit.warehouseNote}</span>}
          </div>

          <div className="ep-sig-box">
            <div className="ep-sig-title">
              <span>۲. تأیید نگهبانی (کنترل بار و گیرنده)</span>
              <span>{permit.securityReviewedAt ? 'تأییدشده' : 'ثبت‌نشده'}</span>
            </div>
            <span className="ep-sig-actor">مسئول: {permit.securityReviewerName || '—'}</span>
            <span className="ep-sig-time" dir="ltr">
              <bdi dir="ltr">{permit.securityReviewedAt || '—'}</bdi>
            </span>
            {permit.securityNote && <span className="ep-sig-note">یادداشت: {permit.securityNote}</span>}
          </div>

          <div className="ep-sig-box">
            <div className="ep-sig-title">
              <span>۳. امضای نهایی مدیریت (صدور مجوز)</span>
              <span>{permit.managementReviewedAt ? 'صادرشده' : 'ثبت‌نشده'}</span>
            </div>
            <span className="ep-sig-actor">مسئول: {permit.managementReviewerName || '—'}</span>
            <span className="ep-sig-time" dir="ltr">
              <bdi dir="ltr">{permit.managementReviewedAt || '—'}</bdi>
            </span>
            {permit.managementNote && <span className="ep-sig-note">یادداشت: {permit.managementNote}</span>}
          </div>

          <div className="ep-sig-box">
            <div className="ep-sig-title">
              <span>۴. خروج واقعی در درب (نگهبانی)</span>
              <span>{permit.actualExitAt ? 'عبور ثبت شد' : 'در انتظار ثبت در درب'}</span>
            </div>
            <span className="ep-sig-actor">نگهبان درب: {permit.gateActorName || '—'}</span>
            <span className="ep-sig-time" dir="ltr">
              <bdi dir="ltr">{permit.actualExitAt || 'تاریخ و ساعت خروج: ____/__/__ — __:__'}</bdi>
            </span>
            {permit.gateNote && <span className="ep-sig-note">یادداشت: {permit.gateNote}</span>}
          </div>
        </div>
      </section>

      {permit.status === 'returned' && (
        <div className="ep-alert" data-tone="info">
          <span>
            سند برگشت توسط {permit.returnActorName} در تاریخ{' '}
            <bdi dir="ltr">{permit.actualReturnDate}</bdi> ثبت و موجودی به انبار بازگردانده شد.
          </span>
          {permit.returnNote && <span>توضیح برگشت: {permit.returnNote}</span>}
        </div>
      )}
    </article>
  );
}

function PermitDetailPanel({
  permitId,
  initialPermit,
  stockItems,
  capabilities,
  initialPrint,
  onChanged,
}: {
  permitId: string;
  initialPermit: ExitPermitRow;
  stockItems: ExitPermitStockOption[];
  capabilities: ExitPermitCapabilities;
  initialPrint?: boolean;
  onChanged: () => void;
}) {
  const [permit, setPermit] = useState<ExitPermitRow>(initialPermit);
  const [history, setHistory] = useState<ExitPermitHistoryRow[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [showPrint, setShowPrint] = useState(Boolean(initialPrint && initialPermit.canPrintSheet));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Warehouse step 2 adjustments
  const [lineEdits, setLineEdits] = useState<Record<string, { approvedQty: string; inventoryItemId: string }>>({});
  const [stageNote, setStageNote] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [gateChoices, setGateChoices] = useState<Record<string, string>>({});
  const [detailReady, setDetailReady] = useState(false);
  const [actualExitDate, setActualExitDate] = useState(() => toJalaliString(new Date()));
  const [actualExitTime, setActualExitTime] = useState(() => currentTime24());
  const [actualReturnDate, setActualReturnDate] = useState(() => toJalaliString(new Date()));

  const getKey = useIdempotencyKey();
  const lock = useRef(false);

  const loadDetail = useCallback(async () => {
    setLoadingDetail(true);
    setDetailReady(false);
    setGateChoices({});
    setError('');
    try {
      const data = await fetchJson<{ permit: ExitPermitRow; history: ExitPermitHistoryRow[] }>(
        `/api/exit-permits?id=${encodeURIComponent(permitId)}`
      );
      setPermit(data.permit);
      setHistory(data.history || []);
      setLineEdits(
        Object.fromEntries(
          data.permit.items.map((item) => [
            item.id,
            { approvedQty: String(item.approvedQty), inventoryItemId: item.inventoryItemId },
          ])
        )
      );
      setDetailReady(true);
      if (initialPrint && data.permit.canPrintSheet) setShowPrint(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'دریافت جزئیات مجوز انجام نشد.');
    } finally {
      setLoadingDetail(false);
    }
  }, [permitId, initialPrint]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const runAction = async (action: string, extra: Record<string, unknown> = {}) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const body = { action, id: permit.id, revision: permit.revision, ...extra };
      const data = await fetchJson<{ permit: ExitPermitRow; history: ExitPermitHistoryRow[] }>(
        '/api/exit-permits',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': getKey(body),
          },
          body: JSON.stringify(body),
        }
      );
      setPermit(data.permit);
      setHistory(data.history || []);
      setStageNote('');
      setRejectReason('');
      setRejectOpen(false);
      setFeedback('عملیات با موفقیت ثبت شد.');
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ثبت عملیات انجام نشد.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  if (showPrint && permit.canPrintSheet) {
    return <PrintablePermitSheet permit={permit} onClose={() => setShowPrint(false)} />;
  }

  const editable = permit.status === 'pending_warehouse' && capabilities.canWarehouse;
  const reviewRows = permit.items.map((item) => {
    const editState = lineEdits[item.id];
    const lots = editable ? stockItems.filter((stock) =>
      stock.warehouseId === item.warehouseId && stock.unit === item.unit &&
      (stock.catalogItemId || '') === (item.catalogItemId || '') && stock.itemName === item.itemName &&
      (stock.id !== item.inventoryItemId || (stock.lotNumber || '') === (item.lotNumber || ''))
    ) : [];
    const selected = lots.find((stock) => stock.id === editState?.inventoryItemId && canSelectStock(stock));
    return { item, editState, lots, selected, hasAvailableLot: lots.some(canSelectStock) };
  });
  const needsLot = reviewRows.some((row) => !row.selected);
  // In mixed permits the guard confirms each row. An omitted choice is never a request to debit stock.
  const hasChoices = permit.items.some((item) => item.requiresGateChoice || item.sterileOptions?.length);
  const gateRows = permit.items.map((item) => {
    const options = item.sterileOptions || [];
    const choice = gateChoices[item.id] || '';
    const dispatch = options.find((option) => choice === 'dispatch:' + option.id);
    return { item, choice, options, dispatch };
  });
  const incomplete = hasChoices && gateRows.some((row) => row.choice !== 'ordinary' && !row.dispatch);
  const linkedCount = gateRows.filter((row) => row.dispatch).length;
  const gateLines = gateRows.map(({ item, choice, dispatch }) => choice === 'ordinary'
    ? { lineId: item.id, ordinary: true }
    : { lineId: item.id, sterileDispatchId: dispatch?.id, dispatchVersion: dispatch?.version });

  return (
    <section className="ep-detail" aria-label={`جزئیات مجوز خروج ${permit.permitNo}`}>
      <div className="ep-detail-bar">
        <div className="ep-action-row">
          <span className="ep-pill" data-tone={statusTone(permit)}>
            {permit.statusLabel}
          </span>
          <span className="ep-pill">نوع خروج: {permit.exitTypeName}</span>
          {permit.requiresReturn && <span className="ep-pill" data-tone="warning">نیاز به برگشت</span>}
          {permit.isOverdue && (
            <span className="ep-pill" data-tone="danger">
              {formatNumber(permit.overdueDays)} روز دیرکرد برگشت
            </span>
          )}
        </div>
        <div className="ep-action-row">
          <button
            type="button"
            className="secondary"
            disabled={!permit.canPrintSheet}
            title={
              permit.canPrintSheet
                ? 'نمایش و چاپ برگهٔ رسمی مجوز با چهار کادر تأیید'
                : 'چاپ مجوز پس از تکمیل تأیید انباردار، نگهبانی و امضای مدیریت فعال می‌شود'
            }
            onClick={() => setShowPrint(true)}
          >
            نمای قابل چاپ مجوز
          </button>
        </div>
      </div>

      <PermitStepper permit={permit} />

      {permit.rejectionReason && (
        <div className="ep-alert" role="alert">
          <span>
            {permit.rejectionStage === 'management' && permit.status === 'pending_security'
              ? `برگشت‌خورده از مدیریت (${permit.rejectedByName}) به مرحلهٔ نگهبانی`
              : `ردشده در مرحلهٔ ${STAGE_NAMES[permit.rejectionStage] || permit.rejectionStage} توسط ${permit.rejectedByName}`}
          </span>
          <span>علت: {permit.rejectionReason}</span>
        </div>
      )}

      {permit.isOverdue && (
        <div className="ep-alert" role="alert">
          <span>
            این مجوز ({permit.exitTypeName}) {formatNumber(permit.overdueDays)} روز از تاریخ برگشت مقرر (
            <bdi dir="ltr">{permit.expectedReturnDate}</bdi>) دیرکرد دارد.
          </span>
        </div>
      )}

      <dl className="ep-facts">
        <div>
          <dt>شماره مجوز</dt>
          <dd dir="ltr">
            <bdi dir="ltr">{permit.permitNo}</bdi>
          </dd>
        </div>
        <div>
          <dt>درخواست‌کننده</dt>
          <dd>{permit.requesterName}</dd>
        </div>
        <div>
          <dt>گیرنده / تحویل‌گیرنده</dt>
          <dd>{permit.recipientName}</dd>
        </div>
        <div>
          <dt>مقصد</dt>
          <dd>{permit.destination || '—'}</dd>
        </div>
        <div>
          <dt>علت خروج</dt>
          <dd>{permit.reason}</dd>
        </div>
        <div>
          <dt>تاریخ خروج مقرر</dt>
          <dd dir="ltr">
            <bdi dir="ltr">{permit.plannedExitDate}</bdi>
          </dd>
        </div>
        <div>
          <dt>تاریخ برگشت مقرر</dt>
          <dd dir="ltr">
            <bdi dir="ltr">{permit.expectedReturnDate || (permit.requiresReturn ? 'ثبت‌نشده' : 'اختیاری')}</bdi>
          </dd>
        </div>
        {permit.actualExitAt && (
          <div>
            <dt>زمان خروج واقعی در درب</dt>
            <dd dir="ltr">
              <bdi dir="ltr">{permit.actualExitAt}</bdi>
            </dd>
          </div>
        )}
        {permit.actualReturnDate && (
          <div>
            <dt>تاریخ برگشت واقعی</dt>
            <dd dir="ltr">
              <bdi dir="ltr">{permit.actualReturnDate}</bdi>
            </dd>
          </div>
        )}
      </dl>

      {permit.notes && (
        <div className="ep-alert" data-tone="info">
          <span>توضیحات درخواست‌کننده: {permit.notes}</span>
        </div>
      )}

      <DispatchReferences permit={permit} />
      <div className="ep-table-wrap">
        <table className="ep-table">
          <thead>
            <tr>
              <th>ردیف</th>
              <th>انبار</th>
              <th>کالا</th>
              <th>Lot</th>
              <th>درخواستی</th>
              <th>تأیید انبار</th>
              <th>واحد</th>
              <th>گردش انبار</th>
            </tr>
          </thead>
          <tbody>
            {reviewRows.map(({ item, editState, lots, selected, hasAvailableLot }) => {
              return (
                <tr key={item.id}>
                  <td>{formatNumber(item.lineNo)}</td>
                  <td>{item.warehouseName}</td>
                  <td>{item.itemName}</td>
                  <td dir="ltr">
                    {editable ? (
                      <select
                        aria-label={`انتخاب Lot برای ${item.itemName}`}
                        value={selected?.id ?? ''}
                        disabled={loadingDetail || busy || !hasAvailableLot}
                        onChange={(event) =>
                          setLineEdits((prev) => ({
                            ...prev,
                            [item.id]: {
                              approvedQty: prev[item.id]?.approvedQty ?? String(item.approvedQty),
                              inventoryItemId: event.target.value,
                            },
                          }))
                        }
                      >
                        <option value="" disabled>
                          {hasAvailableLot ? 'انتخاب سری ساخت' : 'سری قابل خروج موجود نیست'}
                        </option>
                        {lots.map((option) => (
                          <option key={option.id} value={option.id} disabled={!canSelectStock(option)}>
                            {option.itemName} · {option.lotNumber || 'بدون Lot'} ({formatNumber(option.maxOutboundQty)}{' '}
                            {option.unit})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <bdi dir="ltr">{item.lotNumber || '—'}</bdi>
                    )}
                    {editable && (selected ?? item).lotNumber && (
                      <small dir="rtl" style={{ display: 'block', overflowWrap: 'anywhere' }}>
                        {selected ? 'سری انتخابی' : 'سری درخواستی'} <bdi dir="ltr">{(selected ?? item).lotNumber}</bdi>
                      </small>
                    )}
                  </td>
                  <td>{formatNumber(item.requestedQty)}</td>
                  <td>
                    {editable ? (
                      <input
                        aria-label={`مقدار تأییدی ${item.itemName}`}
                        inputMode="decimal"
                        value={editState?.approvedQty ?? String(item.approvedQty)}
                        onChange={(event) =>
                          setLineEdits((prev) => ({
                            ...prev,
                            [item.id]: {
                              approvedQty: event.target.value,
                              inventoryItemId: prev[item.id]?.inventoryItemId || item.inventoryItemId,
                            },
                          }))
                        }
                        style={{ maxInlineSize: '6.5rem' }}
                      />
                    ) : (
                      formatNumber(item.approvedQty)
                    )}
                  </td>
                  <td>{item.unit}</td>
                  <td dir="ltr">
                    {item.outMovementId ? (
                      <div style={{ display: 'grid', gap: '.2rem' }}>
                        <bdi dir="ltr">خروج: {item.outMovementId}</bdi>
                        {item.returnMovementId && <bdi dir="ltr">ورود برگشت: {item.returnMovementId}</bdi>}
                      </div>
                    ) : (
                      <span>در انتظار ثبت عبور</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Step 2: Warehouse Action */}
      {editable && (
        <fieldset className="ep-action-box" disabled={busy}>
          <legend>گام ۲ — اقدام انباردار (کنترل موجودی و Lot)</legend>
          <p className="muted" style={{ margin: 0 }}>
            مقدار یا Lot قابل تحویل را در جدول بالا در صورت نیاز اصلاح کنید؛ کسر موجودی در این مرحله انجام نمی‌شود.
          </p>
          {!loadingDetail && needsLot && (
            <div className="ep-alert" data-tone="warning">
              برای تأیید، در هر ردیف یک سری قابل خروج از همان کالا انتخاب کنید.
            </div>
          )}
          <label>
            یادداشت انباردار (اختیاری)
            <input
              value={stageNote}
              onChange={(event) => setStageNote(event.target.value)}
              placeholder="مثلاً موجودی و شماره Lot کنترل شد"
              maxLength={1000}
            />
          </label>
          <div className="ep-action-row">
            <button
              type="button"
              className="primary"
              disabled={loadingDetail || needsLot}
              onClick={() =>
                void runAction('warehouse-approve', {
                  note: stageNote.trim(),
                  items: reviewRows.map(({ item, editState, selected }) => ({
                    id: item.id,
                    inventoryItemId: selected?.id,
                    approvedQty: editState?.approvedQty ?? String(item.approvedQty),
                  })),
                })
              }
            >
              تأیید انبار و ارسال به نگهبانی
            </button>
            <button
              type="button"
              className="secondary"
              aria-expanded={rejectOpen}
              onClick={() => setRejectOpen((open) => !open)}
            >
              {rejectOpen ? 'انصراف از رد' : 'رد با ذکر علت'}
            </button>
          </div>
          {rejectOpen && (
            <div style={{ display: 'grid', gap: '.5rem' }}>
              <label>
                علت رد در مرحلهٔ انباردار
                <textarea
                  value={rejectReason}
                  onChange={(event) => setRejectReason(event.target.value)}
                  maxLength={1000}
                />
              </label>
              <button
                type="button"
                className="secondary"
                disabled={!rejectReason.trim()}
                onClick={() => void runAction('warehouse-reject', { reason: rejectReason.trim() })}
              >
                ثبت رد مجوز
              </button>
            </div>
          )}
        </fieldset>
      )}

      {/* Step 3: Security Verification */}
      {permit.status === 'pending_security' && capabilities.canSecurity && (
        <fieldset className="ep-action-box" disabled={busy}>
          <legend>گام ۳ — اقدام نگهبانی (کنترل بار و مشخصات گیرنده)</legend>
          <label>
            یادداشت کنترل بار و گیرنده (اختیاری)
            <input
              value={stageNote}
              onChange={(event) => setStageNote(event.target.value)}
              placeholder="مثلاً اقلام و مشخصات تحویل‌گیرنده مطابقت دارد"
              maxLength={1000}
            />
          </label>
          <div className="ep-action-row">
            <button
              type="button"
              className="primary"
              onClick={() => void runAction('security-approve', { note: stageNote.trim() })}
            >
              تأیید نگهبانی و ارسال به مدیریت
            </button>
            <button
              type="button"
              className="secondary"
              aria-expanded={rejectOpen}
              onClick={() => setRejectOpen((open) => !open)}
            >
              {rejectOpen ? 'انصراف از رد' : 'رد با ذکر علت'}
            </button>
          </div>
          {rejectOpen && (
            <div style={{ display: 'grid', gap: '.5rem' }}>
              <label>
                علت رد در مرحلهٔ نگهبانی
                <textarea
                  value={rejectReason}
                  onChange={(event) => setRejectReason(event.target.value)}
                  maxLength={1000}
                />
              </label>
              <button
                type="button"
                className="secondary"
                disabled={!rejectReason.trim()}
                onClick={() => void runAction('security-reject', { reason: rejectReason.trim() })}
              >
                ثبت رد مجوز
              </button>
            </div>
          )}
        </fieldset>
      )}

      {/* Step 4: Management Final Signature */}
      {permit.status === 'pending_management' && capabilities.canManagement && (
        <fieldset className="ep-action-box" disabled={busy}>
          <legend>گام ۴ — امضای نهایی مدیریت و صدور مجوز</legend>
          <p className="muted" style={{ margin: 0 }}>
            امضای مدیریت اجازهٔ خروج در درب را صادر می‌کند و موجودی را تغییر نمی‌دهد.
            در نگهبانی، فقط خروج مستقل از موجودی کم می‌شود.
          </p>
          <label>
            یادداشت مدیریت (اختیاری)
            <input
              value={stageNote}
              onChange={(event) => setStageNote(event.target.value)}
              placeholder="مثلاً خروج مورد تأیید است"
              maxLength={1000}
            />
          </label>
          <div className="ep-action-row">
            <button
              type="button"
              className="primary"
              onClick={() => void runAction('management-approve', { note: stageNote.trim() })}
            >
              امضای نهایی و صدور مجوز خروج
            </button>
            <button
              type="button"
              className="secondary"
              aria-expanded={rejectOpen}
              onClick={() => setRejectOpen((open) => !open)}
            >
              {rejectOpen ? 'انصراف' : 'رد و برگشت به مرحلهٔ نگهبانی'}
            </button>
          </div>
          {rejectOpen && (
            <div style={{ display: 'grid', gap: '.5rem' }}>
              <label>
                علت رد و برگشت به مرحلهٔ قبل
                <textarea
                  value={rejectReason}
                  onChange={(event) => setRejectReason(event.target.value)}
                  maxLength={1000}
                />
              </label>
              <button
                type="button"
                className="secondary"
                disabled={!rejectReason.trim()}
                onClick={() => void runAction('management-reject', { reason: rejectReason.trim() })}
              >
                رد و برگشت به نگهبانی
              </button>
            </div>
          )}
        </fieldset>
      )}

      {/* Step 5: Security at Gate — Actual Exit & Stock Deduction */}
      {permit.status === 'approved_for_exit' && capabilities.canSecurity && (
        <fieldset className="ep-action-box" disabled={busy || loadingDetail}>
          <legend>گام ۵ · ثبت عبور در نگهبانی</legend>
          {!permit.requiresReturn && !linkedCount && (
            <div className="ep-alert" data-tone={hasChoices ? 'info' : 'warning'}>
              <span>{sterileExitNotice}</span>
            </div>
          )}
          {hasChoices && gateRows.map(({ item, choice, options, dispatch }) => (
            <div key={item.id} className="ep-gate-choice">
              <label>
                <span>
                  ردیف {formatNumber(item.lineNo)} · {item.warehouseName} · {item.itemName} · سری{' '}
                  <bdi dir="ltr">{item.lotNumber || 'ثبت نشده'}</bdi> · {formatNumber(item.approvedQty)} {item.unit}
                </span>
                <select
                  aria-label={`حوالهٔ استریل یا خروج مستقل ردیف ${item.lineNo}`}
                  required
                  value={choice}
                  onChange={(event) => {
                    const value = event.target.value;
                    setGateChoices((previous) => ({ ...previous, [item.id]: value }));
                  }}
                >
                  <option value="">انتخاب حواله یا خروج مستقل</option>
                  {options.map((option) => (
                    <option
                      key={option.id}
                      value={'dispatch:' + option.id}
                      disabled={gateRows.some((row) => row.item.id !== item.id && row.dispatch?.id === option.id)}
                    >
                      {option.dispatchNo} · {option.dispatchDate} {option.dispatchTime} · {option.destinationName}
                    </option>
                  ))}
                  <option value="ordinary">محمولهٔ مستقل با کسر موجودی</option>
                </select>
              </label>
              {!options.length && <span>حوالهٔ قابل پیوند برای این ردیف یافت نشد.</span>}
              {dispatch && (
                <div className="ep-alert" data-tone="info" role="status">
                  <span>
                    حوالهٔ استریل <bdi dir="ltr">{dispatch.dispatchNo}</bdi> ·
                    زمان حواله <bdi dir="ltr">{dispatch.dispatchDate} {dispatch.dispatchTime}</bdi>
                    {!dispatch.dispatchTime && ' (ساعت ثبت نشده)'}
                  </span>
                  <span>مقصد {dispatch.destinationName} · {formatNumber(dispatch.quantity)} {dispatch.unit} قبلاً کسر شده است.</span>
                </div>
              )}
            </div>
          ))}
          {!incomplete && linkedCount < gateRows.length && (
            <div className="ep-alert" data-tone="warning">
              {linkedCount ? 'فقط ردیف‌های مستقل از موجودی کسر می‌شوند.' : 'با ثبت خروج، تمام اقلام این مجوز از موجودی کسر می‌شوند.'}
            </div>
          )}
          <div className="ep-form-grid">
            <JalaliDatePicker
              label="تاریخ خروج واقعی"
              name="actualExitDate"
              value={actualExitDate}
              onChange={setActualExitDate}
              required
            />
            <label>
              ساعت خروج واقعی (۲۴ ساعته)
              <input
                value={actualExitTime}
                onChange={(event) => setActualExitTime(event.target.value)}
                dir="ltr"
                placeholder="14:30"
                required
              />
            </label>
            <label>
              توضیح درب (پلاک خودرو / تحویل‌گیرنده)
              <input
                value={stageNote}
                onChange={(event) => setStageNote(event.target.value)}
                placeholder="مثلاً خودرو نیسان ۱۲ب۳۴۵"
                maxLength={1000}
              />
            </label>
          </div>
          <div className="ep-action-row">
            <button
              type="button"
              className="primary"
              disabled={!detailReady || incomplete || !actualExitDate || !actualExitTime.trim()}
              onClick={() =>
                void runAction('gate-exit', {
                  ...(hasChoices ? { gateLines } : {}),
                  actualExitDate,
                  actualExitTime,
                  note: stageNote.trim(),
                })
              }
            >
              {incomplete ? 'ابتدا نوع خروج را انتخاب کنید'
                : !linkedCount ? 'ثبت خروج واقعی و کسر موجودی انبار'
                : linkedCount === gateRows.length ? 'ثبت عبور بدون کسر دوباره'
                : 'ثبت عبور و کسر ردیف‌های مستقل'}
            </button>
            <button type="button" className="secondary" onClick={() => void loadDetail()}>
              بازخوانی مجوز و حواله‌ها
            </button>
          </div>
        </fieldset>
      )}

      {/* Step 6: Warehouse Return Receipt (Loan / Repair / Returnable Types) */}
      {permit.status === 'exited' && permit.requiresReturn && capabilities.canWarehouse && (
        <fieldset className="ep-action-box" disabled={busy}>
          <legend>گام ۶ — ثبت سند برگشت در انبار ({permit.exitTypeName})</legend>
          <div className="ep-alert" data-tone="info">
            <span>
              با ثبت سند برگشت، موجودی اقلام این مجوز با گردش «ورود» به انبار و همان Lot برمی‌گردد و مجوز بسته می‌شود.
            </span>
          </div>
          <div className="ep-form-grid">
            <JalaliDatePicker
              label="تاریخ برگشت واقعی"
              name="actualReturnDate"
              value={actualReturnDate}
              onChange={setActualReturnDate}
              required
            />
            <label className="ep-form-span-2">
              توضیح برگشت و سلامت کالا (اختیاری)
              <input
                value={stageNote}
                onChange={(event) => setStageNote(event.target.value)}
                placeholder="مثلاً اقلام سالم تحویل انبار شد"
                maxLength={1000}
              />
            </label>
          </div>
          <div className="ep-action-row">
            <button
              type="button"
              className="primary"
              onClick={() =>
                void runAction('record-return', {
                  actualReturnDate,
                  note: stageNote.trim(),
                })
              }
            >
              ثبت برگشت و بازگشت موجودی
            </button>
          </div>
        </fieldset>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {feedback && (
        <p className="profile-success" role="status">
          {feedback}
        </p>
      )}

      <div>
        <h4 style={{ marginBlockEnd: '.5rem', fontSize: '.9rem' }}>سابقهٔ گردش و ممیزی مجوز</h4>
        {loadingDetail ? (
          <p className="muted">در حال دریافت سابقه…</p>
        ) : (
          <ul className="ep-history">
            {history.map((entry) => (
              <li key={entry.id}>
                <span>
                  {STAGE_NAMES[entry.stage] || entry.stage} · {entry.action === 'gate_exit' && Array.isArray(entry.details?.sterileLinks) && entry.details.sterileLinks.length
                    ? <>ثبت عبور با حوالهٔ استریل <bdi dir="ltr">{entry.details.sterileLinks.map((link) => link?.dispatchNo).join('، ')}</bdi></>
                    : ACTION_NAMES[entry.action] || entry.action} —{' '}
                  {entry.actorName}
                  {entry.note ? ` · ${entry.note}` : ''}
                </span>
                <span className="muted" dir="ltr">
                  <bdi dir="ltr">{entry.createdAt}</bdi>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function ExitPermitsView({
  currentUser,
  onStockChanged,
}: {
  currentUser: FactoryUser;
  onStockChanged?: () => void;
}) {
  const initialQuery = useMemo(() => {
    if (typeof window === 'undefined') return { tab: 'list' as TabId, permitId: '', print: false };
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const tab: TabId =
      tabParam === 'new' || tabParam === 'overdue' || tabParam === 'list' ? tabParam : 'list';
    return {
      tab,
      permitId: params.get('permitId') || '',
      print: params.get('print') === '1',
    };
  }, []);

  const [tab, setTab] = useState<TabId>(initialQuery.tab);
  const [permits, setPermits] = useState<ExitPermitRow[]>([]);
  const [openReturnPermits, setOpenReturnPermits] = useState<ExitPermitRow[]>([]);
  const [overdueSummary, setOverdueSummary] = useState({
    totalOpen: 0,
    overdueCount: 0,
    dueTodayCount: 0,
    onTimeCount: 0,
  });
  const [types, setTypes] = useState<ExitPermitTypeRow[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
  const [stockItems, setStockItems] = useState<ExitPermitStockOption[]>([]);
  const [capabilities, setCapabilities] = useState<ExitPermitCapabilities>({
    canView: true,
    canCreate: false,
    canWarehouse: false,
    canSecurity: false,
    canManagement: false,
    canPrint: false,
    canSeeAll: false,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [selectedId, setSelectedId] = useState(initialQuery.permitId);
  const [openPrintForInitial, setOpenPrintForInitial] = useState(initialQuery.print);

  // Create form state
  const [exitTypeId, setExitTypeId] = useState('');
  const [reason, setReason] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [destination, setDestination] = useState('');
  const [plannedExitDate, setPlannedExitDate] = useState(() => toJalaliString(new Date()));
  const [expectedReturnDate, setExpectedReturnDate] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([
    { key: 'line-1', warehouseId: '', inventoryItemId: '', quantity: '', notes: '' },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [formMessage, setFormMessage] = useState('');
  const [submitSerial, setSubmitSerial] = useState(0);
  const getKey = useIdempotencyKey();
  const submitLock = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchJson<{
        permits: ExitPermitRow[];
        openReturnPermits: ExitPermitRow[];
        overdueSummary: { totalOpen: number; overdueCount: number; dueTodayCount: number; onTimeCount: number };
        types: ExitPermitTypeRow[];
        capabilities: ExitPermitCapabilities;
        warehouses?: WarehouseOption[];
        stockItems?: ExitPermitStockOption[];
      }>('/api/exit-permits?includeStock=1');
      setPermits(data.permits || []);
      setOpenReturnPermits(data.openReturnPermits || []);
      setOverdueSummary(
        data.overdueSummary || { totalOpen: 0, overdueCount: 0, dueTodayCount: 0, onTimeCount: 0 }
      );
      const nextTypes = data.types || [];
      setTypes(nextTypes);
      setCapabilities(data.capabilities);
      setWarehouses(data.warehouses || []);
      setStockItems(data.stockItems || []);
      setExitTypeId((current) =>
        current && nextTypes.some((item) => item.id === current) ? current : nextTypes[0]?.id || ''
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'دریافت مجوزهای خروج انجام نشد.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, currentUser.id]);

  const selectedType = useMemo(
    () => types.find((item) => item.id === exitTypeId) || null,
    [types, exitTypeId]
  );

  const filteredPermits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return permits.filter((permit) => {
      if (statusFilter && permit.status !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        permit.permitNo,
        permit.exitTypeName,
        permit.recipientName,
        permit.destination,
        permit.reason,
        permit.requesterName,
        ...permit.items.map((item) => `${item.itemName} ${item.lotNumber} ${item.warehouseName}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [permits, statusFilter, search]);

  const displayedOverdue = useMemo(
    () => (overdueOnly ? openReturnPermits.filter((row) => row.isOverdue) : openReturnPermits),
    [openReturnPermits, overdueOnly]
  );

  const waitingMyAction = useMemo(
    () =>
      permits.filter(
        (permit) =>
          (permit.status === 'pending_warehouse' && capabilities.canWarehouse) ||
          (permit.status === 'pending_security' && capabilities.canSecurity) ||
          (permit.status === 'pending_management' && capabilities.canManagement) ||
          (permit.status === 'approved_for_exit' && capabilities.canSecurity) ||
          (permit.status === 'exited' && permit.requiresReturn && capabilities.canWarehouse)
      ).length,
    [permits, capabilities]
  );

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (submitLock.current) return;
    if (!selectedType) {
      setFormError('نوع خروج را انتخاب کنید.');
      return;
    }
    if (selectedType.requiresReturn && !expectedReturnDate.trim()) {
      setFormError(`برای نوع خروج «${selectedType.name}»، ثبت تاریخ برگشت اجباری است.`);
      return;
    }
    submitLock.current = true;
    setSubmitting(true);
    setFormError('');
    setFormMessage('');
    try {
      const body = {
        action: 'create',
        exitTypeId,
        reason: reason.trim(),
        recipientName: recipientName.trim(),
        destination: destination.trim(),
        plannedExitDate,
        expectedReturnDate: expectedReturnDate.trim(),
        notes: notes.trim(),
        items: lines.map((line) => ({
          warehouseId: line.warehouseId,
          inventoryItemId: line.inventoryItemId,
          quantity: line.quantity,
          notes: line.notes.trim(),
        })),
      };
      const created = await fetchJson<{ id: string; permit: ExitPermitRow }>('/api/exit-permits', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': getKey({ serial: submitSerial, body }),
        },
        body: JSON.stringify(body),
      });
      setReason('');
      setRecipientName('');
      setDestination('');
      setExpectedReturnDate('');
      setNotes('');
      setLines([{ key: `line-${Date.now()}`, warehouseId: '', inventoryItemId: '', quantity: '', notes: '' }]);
      setSubmitSerial((n) => n + 1);
      setFormMessage(`مجوز خروج ${created.permit.permitNo} ثبت و به کارتابل انباردار ارسال شد.`);
      setSelectedId(created.id);
      setOpenPrintForInitial(false);
      setTab('list');
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'ثبت مجوز خروج انجام نشد.');
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  const navTabs: { id: TabId; label: string }[] = [
    { id: 'list', label: `فهرست مجوزها (${formatNumber(permits.length)})` },
    ...(capabilities.canCreate ? [{ id: 'new' as const, label: 'ثبت مجوز خروج جدید' }] : []),
    {
      id: 'overdue',
      label: `گزارش مجوزهای باز و دیرکرد (${formatNumber(overdueSummary.totalOpen)})`,
    },
  ];

  return (
    <section className="ep-workspace" aria-label="مدیریت مجوز خروج کالا">
      <div className="ep-head ep-no-print">
        <div>
          <p className="eyebrow">انبار و کنترل خروج کارخانه</p>
          <h1>مجوز خروج کالا</h1>
          <p>
            تأیید انباردار، نگهبانی و مدیریت پیش از عبور الزامی است. حوالهٔ استریل در نگهبانی دوباره از موجودی کم نمی‌شود.
          </p>
        </div>
        <div className="ep-action-row">
          {capabilities.canCreate && tab !== 'new' && (
            <button type="button" className="primary" onClick={() => setTab('new')}>
              ثبت مجوز خروج جدید
            </button>
          )}
          <button type="button" className="secondary" onClick={() => void load()} disabled={loading}>
            تازه‌سازی
          </button>
        </div>
      </div>

      <div className="ep-no-print">
        <WorkspaceSubnav
          label="بخش‌های مجوز خروج"
          items={navTabs}
          active={tab}
          onChange={(next) => {
            setTab(next as TabId);
            setOpenPrintForInitial(false);
          }}
        />
      </div>

      <div className="ep-summary-strip ep-no-print" aria-label="خلاصه وضعیت مجوزهای خروج">
        <div className="ep-kpi">
          <span className="ep-kpi-label">کل مجوزهای قابل مشاهده</span>
          <span className="ep-kpi-value">{formatNumber(permits.length)}</span>
        </div>
        <div className="ep-kpi" data-tone={waitingMyAction > 0 ? 'warning' : undefined}>
          <span className="ep-kpi-label">منتظر اقدام شما</span>
          <span className="ep-kpi-value">{formatNumber(waitingMyAction)}</span>
        </div>
        <div className="ep-kpi" data-tone={overdueSummary.totalOpen > 0 ? 'warning' : 'success'}>
          <span className="ep-kpi-label">امانی و تعمیر خارج‌شده (باز)</span>
          <span className="ep-kpi-value">{formatNumber(overdueSummary.totalOpen)}</span>
        </div>
        <div className="ep-kpi" data-tone={overdueSummary.overdueCount > 0 ? 'danger' : 'success'}>
          <span className="ep-kpi-label">دارای دیرکرد برگشت</span>
          <span className="ep-kpi-value">{formatNumber(overdueSummary.overdueCount)}</span>
        </div>
      </div>

      {error && (
        <div className="ep-alert" role="alert">
          <span>{error}</span>
        </div>
      )}

      {tab === 'new' && capabilities.canCreate && (
        <form className="panel" onSubmit={handleCreate} aria-label="فرم ثبت مجوز خروج جدید">
          <div className="panel-head">
            <div>
              <h2>ثبت مجوز خروج جدید (گام ۱ — درخواست‌کننده)</h2>
              <p>
                انواع خروج از «تعاریف پایه ← انواع مجوز خروج» خوانده می‌شوند. پس از ثبت، سند به کارتابل انباردار می‌رود.
              </p>
              <p>{sterileExitNotice}</p>
            </div>
          </div>

          <fieldset disabled={submitting} style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: '.9rem' }}>
            <div className="ep-form-grid">
              <label>
                نوع خروج *
                <select
                  aria-label="نوع خروج"
                  required
                  value={exitTypeId}
                  onChange={(event) => {
                    setExitTypeId(event.target.value);
                    setFormError('');
                  }}
                >
                  <option value="">انتخاب نوع خروج</option>
                  {types.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.requiresReturn ? 'تاریخ برگشت اجباری' : 'تاریخ برگشت اختیاری'})
                    </option>
                  ))}
                </select>
              </label>

              <label>
                گیرنده / تحویل‌گیرنده *
                <input
                  required
                  maxLength={200}
                  value={recipientName}
                  onChange={(event) => setRecipientName(event.target.value)}
                  placeholder="نام شخص یا شرکت تحویل‌گیرنده"
                />
              </label>

              <label>
                مقصد
                <input
                  maxLength={250}
                  value={destination}
                  onChange={(event) => setDestination(event.target.value)}
                  placeholder="آدرس یا مرکز مقصد"
                />
              </label>

              <JalaliDatePicker
                label="تاریخ خروج"
                name="plannedExitDate"
                value={plannedExitDate}
                onChange={setPlannedExitDate}
                required
              />

              <JalaliDatePicker
                label={selectedType?.requiresReturn ? 'تاریخ برگشت (اجباری)' : 'تاریخ برگشت (اختیاری)'}
                name="expectedReturnDate"
                value={expectedReturnDate}
                onChange={setExpectedReturnDate}
                required={Boolean(selectedType?.requiresReturn)}
              />

              <label>
                علت خروج *
                <input
                  required
                  maxLength={500}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="شرح کوتاه علت خروج از کارخانه"
                />
              </label>
            </div>

            {selectedType && (
              <div
                className="ep-return-banner"
                data-optional={!selectedType.requiresReturn}
                role="status"
              >
                {selectedType.requiresReturn
                  ? `نوع خروج «${selectedType.name}» نیازمند برگشت است: ثبت تاریخ برگشت اجباری بوده و پس از خروج واقعی در درب، تا زمان ثبت برگشت در انبار در گزارش «مجوزهای باز و دیرکرد» پیگیری می‌شود.`
                  : `نوع خروج «${selectedType.name}» نیازمند برگشت نیست: تاریخ برگشت اختیاری است و پس از ثبت خروج واقعی در درب، سند تکمیل می‌شود.`}
              </div>
            )}

            <div style={{ display: 'grid', gap: '.6rem' }}>
              <div className="ep-detail-bar">
                <h3>اقلام مجوز خروج</h3>
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    setLines((current) => [
                      ...current,
                      { key: `line-${Date.now()}-${current.length}`, warehouseId: '', inventoryItemId: '', quantity: '', notes: '' },
                    ])
                  }
                >
                  افزودن قلم دیگر
                </button>
              </div>

              {lines.map((line, index) => {
                const whStock = stockItems.filter((item) => item.warehouseId === line.warehouseId);
                const chosenItem = whStock.find((item) => item.id === line.inventoryItemId);
                return (
                  <div key={line.key} className="ep-item-row">
                    <label>
                      انبار (ردیف {formatNumber(index + 1)}) *
                      <select
                        required
                        aria-label={`انبار ردیف ${index + 1}`}
                        value={line.warehouseId}
                        onChange={(event) => {
                          const nextWh = event.target.value;
                          setLines((current) =>
                            current.map((row) =>
                              row.key === line.key ? { ...row, warehouseId: nextWh, inventoryItemId: '' } : row
                            )
                          );
                        }}
                      >
                        <option value="">انتخاب انبار</option>
                        {warehouses.map((wh) => (
                          <option key={wh.id} value={wh.id}>
                            {wh.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      کالا و Lot موجود *
                      <select
                        required
                        aria-label={`کالا و Lot ردیف ${index + 1}`}
                        value={line.inventoryItemId}
                        disabled={!line.warehouseId}
                        onChange={(event) => {
                          const nextItem = event.target.value;
                          setLines((current) =>
                            current.map((row) =>
                              row.key === line.key ? { ...row, inventoryItemId: nextItem } : row
                            )
                          );
                        }}
                      >
                        <option value="">
                          {line.warehouseId ? 'انتخاب کالا و Lot' : 'ابتدا انبار را انتخاب کنید'}
                        </option>
                        {whStock.map((item) => (
                          <option key={item.id} value={item.id} disabled={!canSelectStock(item)}>
                            {item.itemName} · Lot: {item.lotNumber || 'ندارد'} · قابل خروج{' '}
                            {formatNumber(item.maxOutboundQty)} {item.unit}
                            {item.blocked ? ` · مسدود: ${item.blockReason}` : ''}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      مقدار {chosenItem ? `(${chosenItem.unit})` : ''} *
                      <input
                        required
                        inputMode="decimal"
                        aria-label={`مقدار ردیف ${index + 1}`}
                        value={line.quantity}
                        onChange={(event) => {
                          const value = event.target.value;
                          setLines((current) =>
                            current.map((row) => (row.key === line.key ? { ...row, quantity: value } : row))
                          );
                        }}
                        placeholder="مثلاً ۵"
                      />
                    </label>

                    <label>
                      توضیح ردیف
                      <input
                        maxLength={500}
                        value={line.notes}
                        onChange={(event) => {
                          const value = event.target.value;
                          setLines((current) =>
                            current.map((row) => (row.key === line.key ? { ...row, notes: value } : row))
                          );
                        }}
                        placeholder="اختیاری"
                      />
                    </label>

                    {lines.length > 1 && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setLines((current) => current.filter((row) => row.key !== line.key))}
                      >
                        حذف
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <label>
              توضیحات تکمیلی (اختیاری)
              <textarea
                maxLength={1500}
                rows={2}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="نکات بسته‌بندی، هماهنگی تحویل یا شماره پیگیری"
              />
            </label>

            {formError && (
              <p className="form-error" role="alert">
                {formError}
              </p>
            )}
            {formMessage && (
              <p className="profile-success" role="status">
                {formMessage}
              </p>
            )}

            <div className="ep-action-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="secondary" onClick={() => setTab('list')}>
                بازگشت به فهرست
              </button>
              <button type="submit" className="primary" disabled={submitting}>
                {submitting ? 'در حال ثبت…' : 'ثبت مجوز خروج و ارسال به انباردار'}
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {tab === 'overdue' && (
        <article className="panel" aria-label="گزارش مجوزهای باز و دیرکرد">
          <div className="panel-head">
            <div>
              <h2>گزارش مجوزهای باز و دیرکرد (امانی و تعمیر)</h2>
              <p>
                مجوزهای نیازمند برگشت که از درب کارخانه خارج شده و هنوز سند برگشت آن‌ها در انبار ثبت نشده است.
              </p>
            </div>
            <div className="ep-action-row">
              <button
                type="button"
                className="ep-filter-chip"
                aria-pressed={!overdueOnly}
                onClick={() => setOverdueOnly(false)}
              >
                همهٔ بازها ({formatNumber(overdueSummary.totalOpen)})
              </button>
              <button
                type="button"
                className="ep-filter-chip"
                aria-pressed={overdueOnly}
                onClick={() => setOverdueOnly(true)}
              >
                فقط دیرکرددار ({formatNumber(overdueSummary.overdueCount)})
              </button>
            </div>
          </div>

          {!displayedOverdue.length ? (
            <p className="muted">
              {overdueOnly
                ? 'هیچ مجوز امانی یا تعمیری با دیرکرد برگشت وجود ندارد.'
                : 'همهٔ مجوزهای امانی و تعمیری خارج‌شده برگشت خورده‌اند.'}
            </p>
          ) : (
            <div className="ep-table-wrap">
              <table className="ep-table">
                <thead>
                  <tr>
                    <th>شماره مجوز</th>
                    <th>نوع خروج</th>
                    <th>گیرنده و مقصد</th>
                    <th>اقلام</th>
                    <th>خروج واقعی</th>
                    <th>برگشت مقرر</th>
                    <th>وضعیت دیرکرد</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedOverdue.map((permit) => (
                    <tr key={permit.id}>
                      <td dir="ltr" className="ep-code-cell">
                        <bdi dir="ltr">{permit.permitNo}</bdi>
                      </td>
                      <td>{permit.exitTypeName}</td>
                      <td>
                        <div>{permit.recipientName}</div>
                        {permit.destination && <small className="muted">{permit.destination}</small>}
                      </td>
                      <td>
                        {permit.items.map((item) => (
                          <div key={item.id}>
                            {item.itemName} ({formatNumber(item.approvedQty)} {item.unit}
                            {item.lotNumber ? (
                              <>
                                {' '}
                                · Lot <bdi dir="ltr">{item.lotNumber}</bdi>
                              </>
                            ) : null}
                            )
                          </div>
                        ))}
                      </td>
                      <td dir="ltr">
                        <bdi dir="ltr">{permit.actualExitAt || permit.actualExitDate}</bdi>
                      </td>
                      <td dir="ltr">
                        <bdi dir="ltr">{permit.expectedReturnDate}</bdi>
                      </td>
                      <td>
                        {permit.isOverdue ? (
                          <span className="ep-pill" data-tone="danger">
                            {formatNumber(permit.overdueDays)} روز دیرکرد
                          </span>
                        ) : permit.remainingDays === 0 ? (
                          <span className="ep-pill" data-tone="warning">
                            سررسید امروز
                          </span>
                        ) : (
                          <span className="ep-pill" data-tone="success">
                            {formatNumber(permit.remainingDays ?? 0)} روز مانده
                          </span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            setSelectedId(permit.id);
                            setOpenPrintForInitial(false);
                            setTab('list');
                          }}
                        >
                          {capabilities.canWarehouse ? 'مشاهده و ثبت برگشت' : 'مشاهده جزئیات'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      )}

      {tab === 'list' && (
        <article className="panel">
          <div className="ep-filters ep-no-print" style={{ marginBlockEnd: '.85rem' }}>
            {STATUS_FILTERS.map(([code, label]) => (
              <button
                key={code || 'all'}
                type="button"
                className="ep-filter-chip"
                aria-pressed={statusFilter === code}
                onClick={() => setStatusFilter(code)}
              >
                {label}
              </button>
            ))}
            <input
              type="search"
              className="ep-search"
              aria-label="جست‌وجو در مجوزهای خروج"
              placeholder="جست‌وجوی شماره مجوز، گیرنده، کالا یا Lot…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          {loading && !permits.length ? (
            <p className="muted" role="status">
              در حال دریافت فهرست مجوزهای خروج…
            </p>
          ) : !filteredPermits.length ? (
            <p className="muted">مجوز خروجی با این فیلتر پیدا نشد.</p>
          ) : (
            <div className="ep-list">
              {filteredPermits.map((permit) => {
                const isOpen = selectedId === permit.id;
                return (
                  <div
                    key={permit.id}
                    className={`ep-card ${isOpen ? 'ep-card-open' : 'ep-no-print'}`}
                    data-overdue={permit.isOverdue ? 'true' : 'false'}
                  >
                    <button
                      type="button"
                      className="ep-card-toggle ep-no-print"
                      aria-expanded={isOpen}
                      onClick={() => {
                        setOpenPrintForInitial(false);
                        setSelectedId(isOpen ? '' : permit.id);
                      }}
                    >
                      <div className="ep-card-main">
                        <div className="ep-card-title">
                          <bdi dir="ltr">{permit.permitNo}</bdi>
                          <span>·</span>
                          <span>{permit.exitTypeName}</span>
                          <span>—</span>
                          <span>{permit.recipientName}</span>
                          {permit.isOverdue && (
                            <span className="ep-pill" data-tone="danger">
                              {formatNumber(permit.overdueDays)} روز دیرکرد
                            </span>
                          )}
                        </div>
                        <div className="ep-card-meta">
                          <span>درخواست‌کننده: {permit.requesterName}</span>
                          <span>
                            تاریخ خروج مقرر: <bdi dir="ltr">{permit.plannedExitDate}</bdi>
                          </span>
                          {permit.expectedReturnDate && (
                            <span>
                              برگشت مقرر: <bdi dir="ltr">{permit.expectedReturnDate}</bdi>
                            </span>
                          )}
                          <span>
                            {formatNumber(permit.items.length)} قلم (
                            {permit.items.map((item) => item.itemName).slice(0, 2).join('، ')}
                            {permit.items.length > 2 ? '…' : ''})
                          </span>
                        </div>
                      </div>
                      <span className="ep-pill" data-tone={statusTone(permit)}>
                        {permit.statusLabel}
                      </span>
                    </button>

                    {isOpen && (
                      <PermitDetailPanel
                        permitId={permit.id}
                        initialPermit={permit}
                        stockItems={stockItems}
                        capabilities={capabilities}
                        initialPrint={openPrintForInitial}
                        onChanged={() => {
                          void load();
                          onStockChanged?.();
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </article>
      )}
    </section>
  );
}

export default ExitPermitsView;
