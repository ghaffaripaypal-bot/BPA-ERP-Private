"use client";
import {DraftForm} from '../FormDraft';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {NumericInput} from '../NumericInput';
import "../../injection-workspace.css";
import {WorkspaceSubnav} from "../../components/Workspace";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {readableError} from "../../lib/ui-feedback.mjs";
import {
  FormEvent,
  useState,
} from "react";










import type {MasterDefinition,FactoryUser} from './WorkspaceTypes';
import {useActionDialog,userCan,formatNumber} from "./WorkspaceShared";
import {useMasterDefinitions} from './WorkspacePrivate';


import { InjectionWeightEntry } from "../InjectionWeightEntry";
import { ExitPermitTypesManager } from "../ExitPermitTypesManager";
import { isSystemOwner } from "../../lib/system-access.mjs";

export function MasterDefinitionsView({ currentUser }: { currentUser: FactoryUser }) {
  const { openDialog, dialogNode } = useActionDialog();
  const { definitions, refresh } = useMasterDefinitions();
  const [category, setCategory] = useState(() => {
    if (typeof window === "undefined") return "machine";
    const requested = new URLSearchParams(window.location.search).get("category") || "";
    const valid = ["machine", "mold", "material", "color", "unit", "department", "job_title", "product_variant", "marital_status", "scrap_reason", "exit_permit_type", "injection_weight"];
    return valid.includes(requested) ? requested : "machine";
  });
  const [editing, setEditing] = useState<MasterDefinition | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const canCreate = userCan(currentUser, "master-definitions", "record");
  const canEdit = userCan(currentUser, "master-definitions", "edit");
  const categories = [
    ["machine", "دستگاه‌ها"],
    ["mold", "قالب‌ها و قطعات"],
    ["material", "مواد اولیه تزریق"],
    ["color", "رنگ، پیگمنت و مستربچ"],
    ["unit", "واحدهای سنجش"],
    ["department", "واحدهای سازمانی"],
    ["job_title", "سمت‌های پرسنلی"],
    ["product_variant", "گونه‌های محصول"],
    ["marital_status", "وضعیت تأهل"],
    ["scrap_reason", "دلایل ضایعات"],
    ["exit_permit_type", "انواع مجوز خروج"],
    ...(isSystemOwner(currentUser) && canEdit ? [["injection_weight", "وزن قطعات تزریقی"]] as const : []),
  ] as const;
  const rows = definitions.filter((row) => row.category === category);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if ((editing && !canEdit) || (!editing && !canCreate)) {
      setError("اجازه ثبت یا ویرایش تعریف پایه برای نقش شما فعال نیست.");
      return;
    }
    // React clears currentTarget after an awaited update; retain the form before saving.
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/master-definitions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          id: editing?.id,
          category,
          code: form.get("code"),
          name: form.get("name"),
          sortOrder: form.get("sortOrder"),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "ذخیره تعریف انجام نشد.");
      markFormCommitted(formElement);
      setEditing(null);
      formElement.reset();
      await refresh();
      setMessage("تعریف پایه ذخیره شد و در منوهای کشویی قابل استفاده است.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "ذخیره تعریف انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const toggle = async (row: MasterDefinition) => {
    const response = await fetch("/api/master-definitions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set-active",
        id: row.id,
        isActive: !row.isActive,
      }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "تغییر وضعیت انجام نشد.");
      return;
    }
    await refresh();
  };
  const remove = async (row: MasterDefinition) => {
    const confirmed = await openDialog({
      draftId:`master-definition-remove:${row.id}`,
      fields: [{name:"confirmCode",label:"کد تعریف را برای تأیید حذف وارد کنید",hint:row.code,required:true}],
      title: "حذف کامل تعریف پایه",
      description: `تعریف «${row.name}» حذف می‌شود؛ عنوان ذخیره‌شده در سوابق قدیمی تغییر نمی‌کند.`,
      confirmLabel: "حذف کامل",
      tone: "danger",
    });
    if (!confirmed) return;
    if(confirmed.confirmCode?.trim()!==row.code){setError("کد تأیید با تعریف انتخاب‌شده مطابقت ندارد؛ حذف انجام نشد.");return;}
    const response = await fetch("/api/master-definitions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", id: row.id }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "حذف تعریف انجام نشد.");
      return;
    }
    if (editing?.id === row.id) setEditing(null);
    markFormCommitted(confirmed);
    await refresh();
    setMessage("تعریف پایه حذف شد.");
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تعاریف پایه دسته‌بندی‌شده</p>
          <h1>دستگاه، قالب و گزینه‌های منو</h1>
          <p className="muted">
            هر گزینه یک کد یکتا دارد؛ حذف عملیاتی به‌صورت بایگانی انجام می‌شود
            تا سوابق قبلی خراب نشوند.
          </p>
        </div>
      </div>
      <WorkspaceSubnav
        label="دسته تعاریف"
        items={categories.map(([id, label]) => ({ id, label }))}
        active={category}
        onChange={(id) => {
          setCategory(id);
          setEditing(null);
        }}
      />
      {category === "injection_weight" ? <InjectionWeightEntry/> : category === "exit_permit_type" ? <ExitPermitTypesManager currentUser={currentUser}/> : <><DraftForm draftId={`master-definition:${category}:${editing?.id||'new'}`}

        key={editing?.id || `new-${category}`}
        className="panel warehouse-form"
        onSubmit={save}
      >
        <div className="panel-head">
          <div>
            <h3>{editing ? "ویرایش تعریف" : "افزودن تعریف جدید"}</h3>
            <p>{categories.find(([id]) => id === category)?.[1]}</p>
          </div>
          {editing && (
            <button
              type="button"
              className="secondary"
              onClick={() => setEditing(null)}
            >
              انصراف
            </button>
          )}
        </div>
        <div className="fields three">
          <label>
            کد یکتا
            <input
              name="code"
              defaultValue={editing?.code || ""}
              dir="ltr"
              required
            />
          </label>
          <label>
            عنوان فارسی
            <input name="name" defaultValue={editing?.name || ""} required />
          </label>
          <label>
            ترتیب نمایش (عدد کمتر، بالاتر)
            <NumericInput
              name="sortOrder"
              type="number"
              min="0"
              defaultValue={editing?.sortOrder || Math.max(0, ...rows.map((row) => row.sortOrder)) + 10}
            />
            <small>۱۰، ۲۰، ۳۰… فاصله‌گذاری عمدی است؛ مثلاً با ۱۵ می‌توانید گزینه‌ای را بین ۱۰ و ۲۰ قرار دهید.</small>
          </label>
        </div>
        {error && <div className="form-error">{readableError(error)}</div>}
        {message && <div className="profile-success">{message}</div>}
        <div className="form-actions">
          <button className="primary" disabled={saving}>
            {saving ? "در حال ذخیره…" : "ذخیره تعریف"}
          </button>
        </div>
      </DraftForm>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>{categories.find(([id]) => id === category)?.[1]}</h3>
            <p>
              فعال‌ها در Dropdown دیده می‌شوند؛ بایگانی سابقه را حفظ می‌کند و
              حذف کامل نیز با ثبت ممیزی در دسترس است.
            </p>
          </div>
          <span className="badge blue">{formatNumber(rows.length)} ردیف</span>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>ترتیب</th>
                <th>کد</th>
                <th>عنوان</th>
                <th>وضعیت</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{formatNumber(row.sortOrder)}</td>
                  <td dir="ltr">{<bdi dir="ltr">{row.code}</bdi>}</td>
                  <td>
                    <b>{row.name}</b>
                  </td>
                  <td>
                    <span
                      className={`status ${row.isActive ? "done" : "pending"}`}
                    >
                      {row.isActive ? "فعال" : "بایگانی"}
                    </span>
                  </td>
                  <td>
                    <details className="row-action-menu"><summary>اقدامات تعریف</summary><div className="row-actions">
                      {canEdit && <button
                        type="button"
                        className="row-edit"
                        onClick={() => setEditing(row)}
                      >
                        ویرایش
                      </button>}
                      {canEdit && <button
                        type="button"
                        className={row.isActive ? "row-delete" : "secondary"}
                        onClick={() => void toggle(row)}
                      >
                        {row.isActive ? "بایگانی" : "بازگردانی"}
                      </button>}
                      {canEdit && <button
                        type="button"
                        className="row-delete"
                        onClick={() => void remove(row)}
                      >
                        حذف کامل
                      </button>}
                    </div></details>
                  </td>
                </tr>
              ))}
            </tbody>
          </SortableTable>
        </div>
      </article>
      </>}
      {dialogNode}
    </section>
  );
}
