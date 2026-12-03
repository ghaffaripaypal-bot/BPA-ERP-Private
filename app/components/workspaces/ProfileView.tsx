"use client";
import {DraftForm,useDraftState,useDraftActions} from '../FormDraft';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {NewPasswordConditions} from "../../components/NewPasswordConditions";
import {ActiveSessions} from '../../components/ActiveSessions';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {readableError} from "../../lib/ui-feedback.mjs";
import {PersonalRequestArchive} from '../PersonalRequestArchive';
import ErpAssistantSettings from '../ErpAssistantSettings';
import {AppearanceSettings} from '../../components/Appearance';
import {PersonalSoundPreference} from '../PersonalSoundPreference';
import {PushPreferences} from '../../components/PushPreferences';
import {NativePushPreferences} from '../NativePushPreferences';
import { ownerAccountId } from '../../lib/factory-hr-approval.mjs';
import { isQaOwner } from "../../lib/qa-role.mjs";
import {LoginMethods} from '../../components/LoginMethods';
import {SecondFactorSettings} from '../../components/SecondFactor';
import {
  FormEvent,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
} from "react";










import type {View,FactoryUser} from './WorkspaceTypes';
import {useActionDialog,userVisibleViews,UserAvatar,AuditRouteDirectory} from "./WorkspaceShared";


const ApiKeyPanel = lazy(() => import("../ApiKeyPanel").then((module) => ({ default: module.ApiKeyPanel })));

export function ProfileView({
  currentUser,
  organizationalTitle,
  onChanged,
  onNavigate,
}: {
  currentUser: FactoryUser;
  organizationalTitle?: string;
  onChanged: (user: FactoryUser) => void;
  onNavigate: (view: View, qcSection?: string) => void;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const draftId=`profile:${currentUser.id}`;
  const {hasDraft}=useDraftActions(draftId);
  const [username, setUsername] = useDraftState(draftId,'username',currentUser.username);
  const [email, setEmail] = useDraftState(draftId,'email',currentUser.email || "");
  const [mobile, setMobile] = useDraftState(draftId,'mobile',currentUser.mobile || "");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [profilePasswordPolicy, setProfilePasswordPolicy] = useState<{id:string;minLength:6}|null>(null);
  const profilePasswordMinimum = profilePasswordPolicy?.id === currentUser.id ? profilePasswordPolicy.minLength : undefined;
  const [confirmPin, setConfirmPin] = useState("");
  const [avatarData, setAvatarData] = useDraftState(draftId,'avatarData',"");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const isOwnerAccount = currentUser.id === ownerAccountId;

  const refresh = useCallback(async () => {
    const response = await fetch("/api/profile", { cache: "no-store" });
    const data = (await response.json()) as {
      user?: FactoryUser;
      passwordPolicy?: {minLength?: number};
    };
    if (response.ok) {
      if (data.user) {
        onChanged(data.user);
        if(!hasDraft){setUsername(data.user.username);setEmail(data.user.email || "");setMobile(data.user.mobile || "");}
      }
      if (data.user && (data.passwordPolicy?.minLength === 6)) setProfilePasswordPolicy({id:data.user.id,minLength:data.passwordPolicy.minLength});
    }
  }, [onChanged,hasDraft,setUsername,setEmail,setMobile]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement=event.currentTarget;
    setError("");
    setMessage("");
    if (newPin && newPin !== confirmPin) {
      setError("رمز ورود جدید و تکرار آن یکسان نیست.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, email, mobile, currentPin, newPin, avatarData }),
      });
      const data = (await response.json()) as {
        user?: FactoryUser;
        error?: string;
        warning?: string;
      };
      if (!response.ok || !data.user)
        throw new Error(data.error || "ذخیره تغییرات انجام نشد.");
      markFormCommitted(formElement);
      onChanged(data.user);
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      if (data.warning) {
        setError(data.warning);
      } else {
        setAvatarData("");
        setMessage("اطلاعات حساب شما ذخیره شد.");
      }
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "ذخیره تغییرات انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const chooseAvatar = (file?: File) => {
    if (!file) return;
    if (
      !/^image\/(png|jpeg|webp)$/.test(file.type) ||
      file.size > 2 * 1024 * 1024
    ) {
      setError("عکس PNG، JPG یا WebP و حداکثر ۲ مگابایت انتخاب کنید.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setAvatarData(String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  return (
    <section className="profile-workspace">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">حساب کاربری و اتصال‌ها</p>
          <h1>پروفایل {currentUser.displayName}</h1>
          <p className="muted">
            شماره موبایل، ایمیل، عکس و رمز ورود شخصی خود را مدیریت کنید. تغییر رمز
            و تغییر شمارهٔ موبایل با واردکردن رمز ورود فعلی انجام می‌شود.
          </p>
        </div>
        <div>{organizationalTitle&&<span className="revision-chip">{organizationalTitle}</span>}
          <span className="revision-chip">نقش دسترسی · {currentUser.roleTitle}</span></div>
      </div>

      <nav className="profile-section-nav" aria-label="بخش‌های حساب کاربری">{[['account','اطلاعات و رمز'],['requests','آرشیو درخواست‌های من'],['appearance','ظاهر'],...(isOwnerAccount ? [['assistant','دستیار ERP']] : []),['notifications','اعلان‌ها'],['security','امنیت ورود']].map(([id,label])=><button type="button" className="secondary" key={id} aria-label={`بازکردن ${label}`} aria-controls={`profile-${id}`} onClick={()=>{const section=document.getElementById(`profile-${id}`) as HTMLDetailsElement|null;if(section){section.open=true;section.querySelector('summary')?.focus();section.scrollIntoView({block:'start'});}}}>{label}</button>)}</nav>
      <details className="profile-section" id="profile-account" open><summary>اطلاعات حساب، عکس و رمز عبور</summary>
      <article className="panel profile-photo-panel">
        <div>
          <UserAvatar
            name={currentUser.displayName}
            avatarKey={avatarData ? undefined : currentUser.avatarKey}
            large
          />
          {avatarData && (
            <img
              className="profile-avatar-preview"
              src={avatarData}
              alt="پیش‌نمایش عکس پروفایل"
            />
          )}
        </div>
        <span>
          <b>عکس پروفایل</b>
          <small>در چت و سربرگ حساب نمایش داده می‌شود.</small>
        </span>
        <label className="backup-file">
          انتخاب عکس
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => chooseAvatar(event.target.files?.[0])}
          />
        </label>
      </article>
        <DraftForm draftId={`profile:${currentUser.id}`} className="panel profile-form" onSubmit={saveProfile}>
          <div className="panel-head">
            <div>
              <h3>اطلاعات ورود و تماس</h3>
              <p>این تنظیمات فقط مربوط به حساب خود شماست.</p>
            </div>
          </div>
          <div className="fields three">
            <label>
              نام کاربری
              <input
                dir="ltr"
                value={username}
                onChange={(event) => setUsername(event.target.value.toLowerCase())}
                minLength={3}
                maxLength={32}
                pattern="[a-z0-9][a-z0-9._-]{2,31}"
                name="username" autoComplete="username"
                spellCheck={false}
                placeholder="مثال: zamani"
              />
              <small>برای ورود بعدی از نام جدید استفاده کنید.</small>
            </label>
            <label>
              شماره موبایل
              <input
                type="tel"
                inputMode="numeric"
                dir="ltr"
                value={mobile}
                onChange={(event) => setMobile(event.target.value)}
                placeholder="0912xxxxxxx"
              />
            </label>
            <label>
              ایمیل
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@company.com"
              />
            </label>
          </div>
          <div className="form-section-head separated">
            <span>۱</span>
            <div>
              <h3>تغییر رمز ورود</h3>
              <p>برای تغییر شمارهٔ موبایل یا رمز ورود، رمز فعلی را وارد کنید؛ در غیر این صورت این بخش را خالی بگذارید.</p>
            </div>
          </div>
          <div className="fields three">
            <label>
              رمز ورود فعلی
              <input
                type="password"
                style={{ textAlign: "right" }}
                name="currentPin" autoComplete="current-password" value={currentPin}
                onChange={(event) => setCurrentPin(event.target.value)}
              />
            </label>
            <label>
              رمز ورود جدید
              <input
                type="password"
                style={{ textAlign: "right" }}
                minLength={profilePasswordMinimum ?? 6}
                name="newPin" autoComplete="new-password" value={newPin}
                onChange={(event) => setNewPin(event.target.value)}
              />
            </label>
            <label>
              تکرار رمز ورود جدید
              <input
                type="password"
                style={{ textAlign: "right" }}
                minLength={profilePasswordMinimum ?? 6}
                name="confirmPin" autoComplete="new-password" value={confirmPin}
                onChange={(event) => setConfirmPin(event.target.value)}
              />
            </label>
          </div>
          <NewPasswordConditions password={newPin} username={username} mobile={mobile} minLength={profilePasswordMinimum} />
          {error && <div className="form-error" role="alert">{readableError(error)}</div>}
          {message && <div className="profile-success" role="status">{message}</div>}
          <div className="form-actions">
            <button className="primary" type="submit" disabled={saving}>
              {saving ? "در حال ذخیره…" : "ذخیره تغییرات"}
            </button>
          </div>
        </DraftForm>      </details>
      <PersonalRequestArchive key={currentUser.id}/>
      <details className="profile-section" id="profile-appearance"><summary>ظاهر و پس‌زمینه</summary><AppearanceSettings /></details>
      {isOwnerAccount && <ErpAssistantSettings key={currentUser.id} />}
      <details className="profile-section" id="profile-notifications"><summary>اعلان‌ها و دستگاه‌های من</summary><PersonalSoundPreference key={currentUser.id} userId={currentUser.id}/><PushPreferences /><NativePushPreferences userId={currentUser.id}/></details>
      <details className="profile-section" id="profile-security"><summary>روش ورود، نشست‌ها و تأیید دومرحله‌ای</summary><ActiveSessions key={currentUser.id}/><LoginMethods /><SecondFactorSettings /></details>
        {isOwnerAccount && (<details className="profile-section" id="profile-connections"><summary>اتصال‌های نرم‌افزاری</summary>
          <Suspense fallback={<article className="panel api-panel" role="status">در حال بارگذاری مدیریت کلیدها…</article>}>
            <ApiKeyPanel canManage={isOwnerAccount} confirmRevoke={async (label) => Boolean(await openDialog({
              title: "لغو کلید API", description: `دسترسی اتصال «${label}» بلافاصله قطع می‌شود و لغو قابل بازگشت نیست.`,
              confirmLabel: "لغو کلید", tone: "danger",
            }))} />
          </Suspense>
</details>)}
      {isQaOwner(currentUser)&&<details className="profile-section" id="profile-audit"><summary>نقشه دسترسی و ابزارهای مدیر</summary><AuditRouteDirectory allowedViews={userVisibleViews(currentUser)} onNavigate={onNavigate}/></details>}
      {dialogNode}
    </section>
  );
}
