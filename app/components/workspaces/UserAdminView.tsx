"use client";
import {DraftForm,useDraftState,useDraftActions} from '../FormDraft';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {ManagerDailyLog} from "../../sections/ManagerDailyLog";
import {NewPasswordConditions} from "../../components/NewPasswordConditions";
import {ActiveSessions} from '../../components/ActiveSessions';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import DetailedAccessEditor from "../../components/DetailedAccessEditor";
import {managerDailyLogScope,permissionAllows} from "../../lib/access-policy.mjs";
import {readableError} from "../../lib/ui-feedback.mjs";
import {
  FormEvent,
  useCallback,
  useEffect,
  useState,
} from "react";










import type {FactoryUser,RolePermission} from './WorkspaceTypes';
import {navItems,formatNumber,JalaliDatePicker} from "./WorkspaceShared";


export function UserAdminView({
  users,
  currentUser,
  onChanged,
  onSessionChanged,
  onOpenOrgChart,
}: {
  users: FactoryUser[];
  currentUser: FactoryUser;
  onChanged: (users: FactoryUser[]) => void;
  onSessionChanged: (user: FactoryUser) => void;
  onOpenOrgChart?: () => void;
}) {
  const [selected, setSelected] = useState<FactoryUser | null>(null);
  const [adminNewPassword, setAdminNewPassword] = useState("");
  const [adminPasswordUsername, setAdminPasswordUsername] = useState("");
  const [adminPasswordMobile, setAdminPasswordMobile] = useState("");
  const userDraftId=`settings-user:${selected?.id||'new'}`;
  const {hasDraft:hasUserDraft}=useDraftActions(userDraftId);
  const [adminPasswordRole, setAdminPasswordRole] = useDraftState(userDraftId,'roleTitle',"کارمند اداری");
  const [adminPasswordPolicy, setAdminPasswordPolicy] = useState<{key:string;minLength:6}|null>(null);
  const passwordPolicyKey = `${selected?.id || ""}|${adminPasswordRole}`;
  const adminPasswordMinimum = adminPasswordPolicy?.key === passwordPolicyKey ? adminPasswordPolicy.minLength : undefined;

  const canReadDailyLog=permissionAllows(currentUser,managerDailyLogScope);
  const defaultAdminTab=permissionAllows(currentUser,'admin:roles')?'roles':permissionAllows(currentUser,'admin:users')?'users':canReadDailyLog?'logs':'users';
  const [requestedAdminTab, setAdminTab] = useState<"roles" | "users" | "logs">(defaultAdminTab);
  const adminTab=requestedAdminTab==='logs'&&!canReadDailyLog?defaultAdminTab:requestedAdminTab;

  const canViewOrgChart = permissionAllows(currentUser, 'org-chart');
  const canEditOrgChart = permissionAllows(currentUser, 'org-chart', 'edit');
  const canViewAccountTitles = canViewOrgChart && permissionAllows(currentUser, 'admin:users');
  const readAccountTitles = canViewAccountTitles && adminTab !== 'logs';
  const [chartDirectory, setChartDirectory] = useState<{
    account: string;
    titles: Record<string, string[]>;
    error?: boolean;
  } | null>(null);
  const visibleChart = readAccountTitles && chartDirectory?.account === currentUser.id ? chartDirectory : null;
  const chartTitle = (user: FactoryUser) => visibleChart && !visibleChart.error
    ? (visibleChart.titles[user.id] ?? []).join('، ') || 'سمتی در چارت ثبت نشده'
    : '—';
  useEffect(() => {
    if (!readAccountTitles) return;
    let request: AbortController | undefined;
    const refresh = async () => {
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const response = await fetch('/api/payroll?scope=account-chart-titles', {
          cache: 'no-store', signal: current.signal,
        });
        if (!response.ok) throw Error('CHART_DIRECTORY_UNAVAILABLE');
        const { titles } = await response.json() as { titles: Record<string, string[]> };
        if (!titles || typeof titles !== "object" || Array.isArray(titles)) throw Error('CHART_DIRECTORY_UNAVAILABLE');
        if (!current.signal.aborted) setChartDirectory({ account: currentUser.id, titles });
      } catch {
        if (!current.signal.aborted) setChartDirectory({ account: currentUser.id, titles: {}, error: true });
      }
    };
    void refresh();
    window.addEventListener('bpa-org-chart-updated', refresh);
    return () => { request?.abort(); window.removeEventListener('bpa-org-chart-updated', refresh); };
  }, [currentUser.id, readAccountTitles]);
  const changeAccessContext=(change:()=>void)=>{if(document.querySelector('.detailed-access[data-access-dirty="true"]')&&!window.confirm('تغییرات دسترسی ذخیره نشده است. کنار گذاشته شود؟'))return;change();};
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  const [selectedRole, setSelectedRole] = useState("");
  const [newRoleName, setNewRoleName] = useDraftState('settings-role:new','roleTitle',"");
  const roleDraftActions=useDraftActions('settings-role:new');
  const [creatingRole, setCreatingRole] = useState(false);
  const [rolesLoading, setRolesLoading] = useState(true);
  const [rolesLoadError, setRolesLoadError] = useState("");
  const refreshRoleAccess = useCallback(async () => {
    if(!permissionAllows(currentUser,'admin:roles')){setRoles([...new Set(users.map(u=>u.roleTitle))]);setRolesLoading(false);return;}
    setRolesLoading(true);
    setRolesLoadError("");
    try {
      const response = await fetch("/api/admin/roles", { cache: "no-store" });
      const data = (await response.json()) as {
        roles?: string[];
        permissions?: RolePermission[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "دریافت سطح دسترسی انجام نشد.");
      }
      setRoles(data.roles ?? []);
      setSelectedRole((current) => data.roles?.includes(current) ? current : data.roles?.[0] || "");
    } catch (error) { setRolesLoadError(error instanceof Error ? error.message : "دریافت نقش‌ها انجام نشد."); }
    finally { setRolesLoading(false); }
  }, [currentUser,users]);
  useEffect(() => {
    void refreshRoleAccess();
  }, [refreshRoleAccess]);

  useEffect(() => {
    setAdminNewPassword("");
    setAdminPasswordUsername(selected?.username || "");
    setAdminPasswordMobile(selected?.mobile || "");
    if(!hasUserDraft)setAdminPasswordRole(selected?.roleTitle || (roles.includes("کارمند اداری") ? "کارمند اداری" : roles[0] || "کارمند اداری"));
  }, [selected, roles,hasUserDraft,setAdminPasswordRole]);
  useEffect(() => {
    let active = true;
    setAdminPasswordPolicy(null);
    if (!permissionAllows(currentUser, 'admin:users', 'edit') || !adminPasswordRole) return;
    const query = new URLSearchParams({passwordPolicy:'1',id:selected?.id || '',roleTitle:adminPasswordRole});
    void fetch(`/api/admin/users?${query}`, {cache:'no-store'}).then(async response => {
      const data = await response.json() as {passwordPolicy?:{minLength?:number}};
      if (active && response.ok && (data.passwordPolicy?.minLength === 6)) setAdminPasswordPolicy({key:passwordPolicyKey,minLength:data.passwordPolicy.minLength});
    }).catch(() => { /* Generic conditions remain visible; server still enforces. */ });
    return () => { active = false; };
  }, [currentUser, selected?.id, adminPasswordRole, passwordPolicyKey]);

  const accessNavItems = navItems.filter((item) => item.id !== "profile" && item.id !== "injection-materials");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setSaving(true);
    setError("");
    setMessage("");
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selected?.id || "",
          username: form.get("username"),
          displayName: form.get("displayName"),
          roleTitle: form.get("roleTitle"),
          email: form.get("email"),
          mobile: form.get("mobile"),
          newPin: form.get("newPin"),
          isActive: form.get("isActive") === "on",
        }),
      });
      const data = (await response.json()) as {
        users?: FactoryUser[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد.");
      markFormCommitted(formElement);
      onChanged(data.users || []);
      setSelected(null);
      setAdminNewPassword("");
      setMessage("اطلاعات کاربر ذخیره شد.");
      formElement.reset();
      await refreshRoleAccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ذخیره انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const createRole = async () => {
    const roleTitle = newRoleName.trim();
    if (!roleTitle) return;
    setSaving(true);
    setCreatingRole(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create-role", roleTitle }),
      });
      const data = (await response.json()) as {
        roleTitle?: string;
        created?: boolean;
        roles?: string[];
        permissions?: RolePermission[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "تعریف نقش انجام نشد.");
      setRoles(data.roles ?? []);
      const savedRole = data.roleTitle || roleTitle;
      if (!data.roles?.includes(savedRole)) throw new Error("پاسخ ثبت نقش کامل نیست؛ فهرست نقش‌ها را تازه‌سازی کنید.");
      roleDraftActions.commit();
      setSelectedRole(savedRole);
      setNewRoleName("");
      setMessage(
        data.created === false ? `نقش «${savedRole}» از قبل وجود دارد؛ دسترسی‌های قبلی آن حفظ شد.` : `نقش «${savedRole}» تعریف شد و در فهرست انتخاب نقش کاربر هم در دسترس است؛ اکنون دسترسی‌های آن را تنظیم کنید.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعریف نقش انجام نشد.");
    } finally {
      setSaving(false);
      setCreatingRole(false);
    }
  };
  useEffect(() => {
    if (selected && adminTab === "users")
      window.requestAnimationFrame(() =>
        document
          .querySelector(".user-admin-form")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
  }, [adminTab, selected]);

  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تعاریف پایه · امنیت سامانه</p>
          <h1>کاربران، نقش‌ها و سطح دسترسی</h1>
          <p className="muted">
            مدیریت محصول در «محصولات و BOM» و تاریخچه ممیزی در «گزارش‌ها» قرار
            دارد.
          </p>
        </div>
        {adminTab === "users" && permissionAllows(currentUser,'admin:users') && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              changeAccessContext(()=>{setSelected(null);setError("");});
            }}
          >
            ＋ کاربر جدید
          </button>
        )}
      </div>
      <div
        className="admin-section-tabs"
        role="tablist"
        aria-label="بخش مدیریت"
      >
        <button
          type="button"
          role="tab"
          aria-selected={adminTab === "roles"}
          className={adminTab === "roles" ? "active" : ""}
          disabled={!permissionAllows(currentUser,'admin:roles')}
          onClick={() => changeAccessContext(()=>setAdminTab("roles"))}
        >
          <b>۱</b>
          <span>تعریف نقش و دسترسی</span>
          <small>{formatNumber(roles.length)} نقش</small>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={adminTab === "users"}
          className={adminTab === "users" ? "active" : ""}
          disabled={!permissionAllows(currentUser,'admin:users')}
          onClick={() => changeAccessContext(()=>setAdminTab("users"))}
        >
          <b>۲</b>
          <span>مدیریت کاربران</span>
          <small>{formatNumber(users.length)} کاربر</small>
        </button>
      </div>
      {error && <div className="form-error">{readableError(error)}</div>}
      {message && (
        <div className="notice">
          <div className="pulse" />
          <span>{message}</span>
        </div>
      )}
      {canReadDailyLog && <button type="button" className="row-edit" aria-pressed={adminTab === "logs"} onClick={()=>changeAccessContext(()=>setAdminTab("logs"))}>سوابق روزانهٔ مدیر</button>}
      {adminTab === "logs" && canReadDailyLog && <ManagerDailyLog DatePicker={JalaliDatePicker}/>}
      {adminTab === "roles" && permissionAllows(currentUser,'admin:roles') && (
        <>
        <article className="panel role-access-panel">
          <div className="panel-head">
            <div>
              <h3>تعریف نقش و سطح دسترسی</h3>
              <p>
                نقش جدید بسازید و مجوزهای هر بخش را جدا تنظیم کنید. برای استثنای یک نفر، از مدیریت کاربران و ویرایش همان کاربر استفاده کنید.
              </p>
            </div>
            <div className="role-access-tools">
              {canViewOrgChart && onOpenOrgChart && (
                <button type="button" className="secondary" onClick={() => changeAccessContext(onOpenOrgChart)}>
                  {canEditOrgChart ? "ویرایش چارت سازمانی" : "مشاهده چارت سازمانی"}
                </button>
              )}
              <label className="role-picker">
                نقش دسترسی
                <select
                  value={selectedRole}
                  onChange={(event) => changeAccessContext(()=>setSelectedRole(event.target.value))}
                >
                  {roles.map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </select>
              </label>
              <DraftForm draftId="settings-role:new" onSubmit={event=>{event.preventDefault();void createRole();}}><label>
                نقش دسترسی جدید
                <span className="inline-role-create">
                  <input
                    value={newRoleName}
                    onChange={(event) => setNewRoleName(event.target.value)}
                    placeholder="مثلاً مسئول فنی"
                  />
                  <button
                    type="button"
                    className="secondary"
                    disabled={saving || rolesLoading || Boolean(rolesLoadError) || !newRoleName.trim()}
                    onClick={() => void createRole()}
                  >
                    {creatingRole ? "در حال تعریف نقش…" : "＋ ثبت نقش جدید"}
                  </button>
                </span>
              </label></DraftForm>
            </div>
          </div>
          {rolesLoading && <p role="status">در حال دریافت فهرست نقش‌ها…</p>}
          {rolesLoadError && <p className="form-error" role="alert">{readableError(rolesLoadError)}</p>}
          <button type="button" className="secondary" disabled={saving || rolesLoading} onClick={() => void refreshRoleAccess()}>تازه‌سازی فهرست نقش‌ها</button>
          {selectedRole && <DetailedAccessEditor key={selectedRole} kind="role" id={selectedRole} items={accessNavItems} canEdit={permissionAllows(currentUser,'admin:roles','edit')} onSaved={async()=>{await refreshRoleAccess(); const response=await fetch('/api/auth/me',{cache:'no-store'});const data=await response.json();if(response.ok&&data.user)onSessionChanged(data.user);}}/>}
        </article>
          {canViewAccountTitles && <article className="panel table-panel">
            <div className="panel-head"><div>
              <h3>حساب‌ها و سمت‌های سازمانی</h3>
              <p>نقش دسترسی، مجوزهای سامانه را تعیین می‌کند. سمت سازمانی از چارت خوانده می‌شود.</p>
            </div></div>
            {!visibleChart && <p role="status">در حال دریافت سمت‌های سازمانی…</p>}
            {visibleChart?.error && <p role="alert">سمت‌های سازمانی دریافت نشدند.</p>}
            <div className="responsive-table">
              <SortableTable>
                <thead><tr><th>نام حساب</th><th>نقش دسترسی</th><th>سمت در چارت</th></tr></thead>
                <tbody>{users.map(user => <tr key={user.id}>
                  <td><b>{user.displayName}</b></td><td>{user.roleTitle}</td><td>{chartTitle(user)}</td>
                </tr>)}</tbody>
              </SortableTable>
            </div>
          </article>}
        </>      )}
      {adminTab === "users" && permissionAllows(currentUser,'admin:users') && (
        <>
          <DraftForm draftId={`settings-user:${selected?.id||'new'}`}
            key={selected?.id || "new-user"}
            className="panel user-admin-form"
            onSubmit={submit}
          >
            <div className="panel-head">
              <div>
                <h3>
                  {selected
                    ? `ویرایش ${selected.displayName}`
                    : "تعریف کاربر جدید"}
                </h3>
                <p>
                  برای کاربر جدید رمز ورود اولیه الزامی است و کاربر در اولین ورود
                  باید آن را تغییر دهد.
                </p>
              </div>
            </div>
            <div className="fields four">
              <label>
                نام و نام خانوادگی
                <input
                  name="displayName"
                  defaultValue={selected?.displayName || ""}
                  required
                />
              </label>
              <label>
                نام کاربری انگلیسی
                <input
                  name="username"
                  onChange={event => setAdminPasswordUsername(event.target.value)}
                  defaultValue={selected?.username || ""}
                  required
                />
              </label>
              <label>
                نقش دسترسی
                <select
                  name="roleTitle"
                  value={adminPasswordRole}
                  onChange={event => setAdminPasswordRole(event.target.value)}
                >
                  {(roles.length
                    ? roles
                    : [
                        "مدیر تولید",
                        "سرپرست تولید",
                        "سرپرست تزریق",
                        "سرپرست QC",
                        "مسئول QC",
                        "سرپرست انبارها",
                        "مسئول انبار کلین‌روم",
                        "مسئول واحد بسته‌بندی",
                        "کمک‌سرپرست تولید",
                        "کارمند اداری",
                      ]
                  ).map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </select>
              </label>
              <label>
                رمز ورود جدید
                <input
                  name="newPin"
                  autoComplete="new-password"
                  value={adminNewPassword}
                  onChange={event => setAdminNewPassword(event.target.value)}
                  type="password"
                style={{ textAlign: "right" }}
                  minLength={adminPasswordMinimum ?? 6}
                  required={!selected}
                  placeholder={selected ? "بدون تغییر" : "حداقل ۶ نویسه"}
                />
              </label>
            </div>
            <NewPasswordConditions password={adminNewPassword} username={adminPasswordUsername} mobile={adminPasswordMobile} minLength={adminPasswordMinimum} />
            <div className="fields three">
              <label>
                شماره موبایل برای ورود
                <input name="mobile" onChange={event => setAdminPasswordMobile(event.target.value)} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" defaultValue={selected?.mobile || ""} placeholder="09xxxxxxxxx" />
              </label>
              <label>
                ایمیل
                <input
                  name="email"
                  type="email"
                  defaultValue={selected?.email || ""}
                />
              </label>
              <label>
                <span>وضعیت حساب</span>
                <span className="checkbox-line">
                  <input
                    name="isActive"
                    type="checkbox"
                    defaultChecked={
                      selected ? Boolean(selected.isActive) : true
                    }
                  />{" "}
                  فعال
                </span>
              </label>
            </div>
            <div className="form-actions">
              <button className="primary" disabled={saving}>
                {saving ? "در حال ذخیره…" : "ذخیره کاربر"}
              </button>
            </div>
          </DraftForm>
          {selected && <article className="panel"><DetailedAccessEditor key={selected.id} kind="user" id={selected.id} items={accessNavItems} canEdit={permissionAllows(currentUser,'admin:users','edit')} onSaved={async()=>{if(selected.id===currentUser.id){const response=await fetch('/api/auth/me',{cache:'no-store'});const data=await response.json();if(response.ok&&data.user)onSessionChanged(data.user);}}}/></article>}
          {selected && permissionAllows(currentUser,'admin:users','view') && permissionAllows(currentUser,'admin:users','edit') && <ActiveSessions key={'sessions:'+selected.id} targetUserId={selected.id}/>}
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>فهرست کاربران</h3>
                <p>برای ویرایش، روی دکمه همان ردیف بزنید.</p>
              </div>
            </div>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>نام</th>
                    <th>نام کاربری</th>
                    <th>نقش دسترسی</th>
                    {canViewAccountTitles && <th>سمت در چارت</th>}
                    <th>وضعیت</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id}>
                      <td>
                        <b>{user.displayName}</b>
                      </td>
                      <td>{user.username}</td>
                      <td>{user.roleTitle}</td>
                      {canViewAccountTitles && <td>{chartTitle(user)}</td>}
                      <td>
                        <span
                          className={`status ${user.isActive ? "done" : "pending"}`}
                        >
                          {user.isActive ? "فعال" : "غیرفعال"}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => {
                            changeAccessContext(()=>{setSelected(user);setError("");});
                          }}
                        >
                          ویرایش
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </SortableTable>
            </div>
          </article>
        </>
      )}
    </section>
  );
}
