"use client";
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { DraftForm } from './FormDraft';
import { NumericInput } from './NumericInput';
import { SortableTable } from './SortableTable';
import { markFormCommitted } from '../lib/form-draft-events.mjs';
import { readableError } from '../lib/ui-feedback.mjs';
import type { ExitPermitTypeRow } from '../lib/exit-permit-types.mjs';
import type { FactoryUser } from './workspaces/WorkspaceTypes';
import { formatNumber, useActionDialog, userCan } from './workspaces/WorkspaceShared';

export function ExitPermitTypesManager({ currentUser }: { currentUser: FactoryUser }) {
  const { openDialog, dialogNode } = useActionDialog();
  const [types, setTypes] = useState<ExitPermitTypeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ExitPermitTypeRow | null>(null);
  const [requiresReturn, setRequiresReturn] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const canCreate = userCan(currentUser, 'master-definitions', 'record');
  const canEdit = userCan(currentUser, 'master-definitions', 'edit');
  const canDelete = userCan(currentUser, 'master-definitions', 'delete');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/exit-permit-types', { cache: 'no-store' });
      const data = (await response.json()) as { types?: ExitPermitTypeRow[]; error?: string };
      if (!response.ok) throw new Error(data.error || 'دریافت انواع مجوز خروج انجام نشد.');
      setTypes(Array.isArray(data.types) ? data.types : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'دریافت انواع مجوز خروج انجام نشد.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setRequiresReturn(Boolean(editing?.requiresReturn));
  }, [editing]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if ((editing && !canEdit) || (!editing && !canCreate)) {
      setError('اجازه ثبت یا ویرایش نوع خروج برای نقش شما فعال نیست.');
      return;
    }
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/exit-permit-types', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          id: editing?.id,
          code: form.get('code'),
          name: form.get('name'),
          sortOrder: form.get('sortOrder'),
          requiresReturn,
        }),
      });
      const data = (await response.json()) as { types?: ExitPermitTypeRow[]; error?: string };
      if (!response.ok) throw new Error(data.error || 'ذخیره نوع خروج انجام نشد.');
      markFormCommitted(formElement);
      setEditing(null);
      setRequiresReturn(false);
      formElement.reset();
      if (Array.isArray(data.types)) setTypes(data.types);
      else await load();
      setMessage('نوع مجوز خروج ذخیره شد و بلافاصله در فرم ثبت مجوز خروج نمایش داده می‌شود.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ذخیره نوع خروج انجام نشد.');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (row: ExitPermitTypeRow) => {
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/exit-permit-types', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set-active',
          id: row.id,
          isActive: !row.isActive,
        }),
      });
      const data = (await response.json()) as { types?: ExitPermitTypeRow[]; error?: string };
      if (!response.ok) throw new Error(data.error || 'تغییر وضعیت انجام نشد.');
      if (Array.isArray(data.types)) setTypes(data.types);
      else await load();
      setMessage(row.isActive ? `نوع خروج «${row.name}» غیرفعال شد.` : `نوع خروج «${row.name}» فعال شد.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تغییر وضعیت انجام نشد.');
    }
  };

  const remove = async (row: ExitPermitTypeRow) => {
    const confirmed = await openDialog({
      draftId: `exit-permit-type-remove:${row.id}`,
      fields: [
        {
          name: 'confirmCode',
          label: 'کد نوع خروج را برای تأیید حذف وارد کنید',
          hint: row.code,
          required: true,
        },
      ],
      title: 'حذف نوع مجوز خروج',
      description: `نوع خروج «${row.name}» از فهرست حذف می‌شود؛ مجوزهای خروج قبلی با عنوان ذخیره‌شدهٔ خود حفظ می‌شوند.`,
      confirmLabel: 'حذف کامل',
      tone: 'danger',
    });
    if (!confirmed) return;
    if (confirmed.confirmCode?.trim().toUpperCase() !== row.code) {
      setError('کد تأیید با نوع خروج انتخاب‌شده مطابقت ندارد؛ حذف انجام نشد.');
      return;
    }
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/exit-permit-types', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', id: row.id }),
      });
      const data = (await response.json()) as { types?: ExitPermitTypeRow[]; error?: string };
      if (!response.ok) throw new Error(data.error || 'حذف نوع خروج انجام نشد.');
      if (editing?.id === row.id) setEditing(null);
      markFormCommitted(confirmed);
      if (Array.isArray(data.types)) setTypes(data.types);
      else await load();
      setMessage('نوع مجوز خروج حذف شد.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'حذف نوع خروج انجام نشد.');
    }
  };

  return (
    <>
      <DraftForm
        draftId={`exit-permit-type:${editing?.id || 'new'}`}
        key={editing?.id || 'new-exit-permit-type'}
        className="panel warehouse-form"
        onSubmit={save}
      >
        <div className="panel-head">
          <div>
            <h3>{editing ? 'ویرایش نوع مجوز خروج' : 'افزودن نوع مجوز خروج جدید'}</h3>
            <p>
              انواع فعال در فرم ثبت مجوز خروج دیده می‌شوند. برای انواع دارای «نیاز به برگشت» (مانند امانی و تعمیر)،
              تاریخ برگشت اجباری است و در گزارش دیرکرد پیگیری می‌شوند.
            </p>
          </div>
          {editing && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setEditing(null);
                setRequiresReturn(false);
              }}
            >
              انصراف
            </button>
          )}
        </div>
        <div className="fields three">
          <label>
            کد یکتا (لاتین)
            <input
              name="code"
              defaultValue={editing?.code || ''}
              dir="ltr"
              placeholder="مثلاً SAMPLE"
              required
            />
          </label>
          <label>
            عنوان فارسی
            <input
              name="name"
              defaultValue={editing?.name || ''}
              placeholder="مثلاً نمونه آزمایشگاهی"
              required
            />
          </label>
          <label>
            ترتیب نمایش (عدد کمتر، بالاتر)
            <NumericInput
              name="sortOrder"
              type="number"
              min="0"
              defaultValue={
                editing?.sortOrder ??
                Math.max(0, ...types.map((row) => row.sortOrder)) + 10
              }
            />
          </label>
        </div>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '.55rem',
            marginBlockStart: '.75rem',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={requiresReturn}
            onChange={(event) => setRequiresReturn(event.target.checked)}
            style={{ inlineSize: '1.2rem', blockSize: '1.2rem', margin: 0 }}
          />
          <span>نیاز به برگشت دارد (تاریخ برگشت اجباری + ثبت برگشت در انبار + پیگیری دیرکرد)</span>
        </label>
        {error && <div className="form-error">{readableError(error)}</div>}
        {message && <div className="profile-success">{message}</div>}
        <div className="form-actions">
          <button
            className="primary"
            disabled={saving || (editing ? !canEdit : !canCreate)}
          >
            {saving ? 'در حال ذخیره…' : editing ? 'ذخیره تغییرات' : 'افزودن نوع خروج'}
          </button>
        </div>
      </DraftForm>

      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>انواع مجوز خروج</h3>
            <p>
              انواع پیش‌فرض (محصول، امانی، تعمیر) قابل ویرایش، غیرفعال‌سازی یا حذف هستند؛ اسناد ثبت‌شدهٔ قبلی تغییر
              نمی‌کنند.
            </p>
          </div>
          <span className="badge blue">{formatNumber(types.length)} نوع</span>
        </div>
        {loading ? (
          <p className="muted" role="status">
            در حال دریافت انواع مجوز خروج…
          </p>
        ) : (
          <div className="responsive-table">
            <SortableTable>
              <thead>
                <tr>
                  <th>ترتیب</th>
                  <th>کد</th>
                  <th>عنوان</th>
                  <th>الزام تاریخ برگشت</th>
                  <th>وضعیت</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {types.map((row) => (
                  <tr key={row.id} style={{ contentVisibility: 'visible' }}>
                    <td data-label="ترتیب">{formatNumber(row.sortOrder)}</td>
                    <td dir="ltr" data-label="کد">
                      <bdi dir="ltr">{row.code}</bdi>
                    </td>
                    <td data-label="عنوان">{row.name}</td>
                    <td data-label="الزام تاریخ برگشت">
                      <span className={`status ${row.requiresReturn ? 'pending' : 'done'}`}>
                        {row.requiresReturn ? 'تاریخ برگشت اجباری' : 'تاریخ برگشت اختیاری'}
                      </span>
                    </td>
                    <td data-label="وضعیت">
                      <span className={`status ${row.isActive ? 'done' : 'pending'}`}>
                        {row.isActive ? 'فعال' : 'غیرفعال'}
                      </span>
                    </td>
                    <td data-label="عملیات">
                      <div className="row-actions">
                        {canEdit && (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => {
                              setEditing(row);
                              setError('');
                              setMessage('');
                            }}
                          >
                            ویرایش
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => void toggle(row)}
                          >
                            {row.isActive ? 'غیرفعال' : 'فعال‌سازی'}
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => void remove(row)}
                          >
                            حذف
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!types.length && (
                  <tr>
                    <td colSpan={6} className="muted">
                      هنوز نوع خروجی تعریف نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </SortableTable>
          </div>
        )}
      </article>
      {dialogNode}
    </>
  );
}
