"use client";
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {deadlineFetch} from '../../lib/injection-plan-client.mjs';
import {CollectionTable} from "../../components/CollectionTable";
import {readableError} from "../../lib/ui-feedback.mjs";
import {
  useCallback,
  useEffect,
  useState,
  useRef,
} from "react";










import type {FactoryUser,MaintenanceCount} from './WorkspaceTypes';
import {useActionDialog,DataFeedback,userCan,formatNumber} from "./WorkspaceShared";
import {maintenanceTableLabels,formatJalaliDateTime} from './WorkspacePrivate';


type RecoveryBackup = {
  id: string;
  kind: string;
  fileName: string;
  bytes: number;
  createdAt: string;
  downloadAvailable: boolean;
};
const backupKindLabels: Record<string, string> = {daily: 'کامل روزانه', predeployment: 'پیش از انتشار', manual: 'کامل دستی'};

type ManualJob={id:string;state:'running'|'verified'|'failed';code?:string};
function ManualBackupAction({ready,onVerified}:{ready:boolean;onVerified:()=>Promise<void>}){
  const [job,setJob]=useState<ManualJob|null>(null);
  const [problem,setProblem]=useState('');
  const [checking,setChecking]=useState(true);
  const [sending,setSending]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const request=useRef('');
  const inFlight=useRef(false);
  useEffect(()=>{
    if(!ready)return;
    let stopped=false;
    let timer:ReturnType<typeof setTimeout>;
    const controller=new AbortController();
    const check=async()=>{
      try{
        const response=await deadlineFetch(fetch,10000,'دریافت وضعیت بکاپ بیش از حد طول کشید.')('/api/admin/backups?manual-status=1',{cache:'no-store',signal:controller.signal});
        const result=await response.json();
        if(!response.ok)throw Error(result.error||'دریافت وضعیت بکاپ انجام نشد.');
        if(stopped)return;
        setProblem('');setJob(result.job);
        if(result.job?.state==='running'){
          request.current=result.job.id;
          timer=setTimeout(()=>void check(),3000);
        }else if(result.job?.id===request.current){
          request.current='';
          if(result.job.state==='verified')await onVerified();
        }
      }catch(e){if(!stopped)setProblem(e instanceof Error?e.message:'ارتباط با میزبان برقرار نشد.');}
      finally{if(!stopped)setChecking(false);}
    };
    void check();return ()=>{stopped=true;clearTimeout(timer);controller.abort();};
  },[ready,refresh,onVerified]);
  async function start(){
    if(inFlight.current||!ready||checking||job?.state==='running')return;
    inFlight.current=true;setSending(true);setProblem('');
    if(!request.current)request.current=crypto.randomUUID();
    try{
      const response=await deadlineFetch(fetch,15000,'پاسخ میزبان دریافت نشد؛ وضعیت آخرین درخواست را بررسی کنید.')('/api/admin/backups',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'manual-full',requestId:request.current})});
      const result=await response.json();
      if(!response.ok||!result.job)throw Error(result.error||'ثبت درخواست بکاپ انجام نشد.');
      setJob(result.job);request.current=result.job.id;
      setChecking(true);setRefresh(value=>value+1);
    }catch(e){setProblem(e instanceof Error?e.message:'ارتباط با میزبان برقرار نشد.');}
    finally{inFlight.current=false;setSending(false);}
  }
  const failure=job?.code==='NO_SPACE'?'فضای کافی برای تهیه یا ذخیرهٔ بکاپ وجود ندارد.':job?.code==='VERIFY_FAILED'?'بازخوانی و تطبیق نسخهٔ ذخیره‌شده ناموفق بود.':job?.code==='INTERRUPTED'?'اجرای درخواست قبلی قطع شد و تأیید نهایی ندارد.':'ساخت یا بررسی بکاپ کامل نشد.';
  return <div className="backup-manual-action">
    <button type="button" className="primary" disabled={!ready||checking||sending||job?.state==='running'||Boolean(problem)} onClick={()=>void start()}>تهیهٔ پشتیبان کامل دستی</button>
    {(!ready||job||problem)&&<p role="status">{!ready?'سرویس بکاپ دستی روی میزبان آماده نیست.':problem|| (job?.state==='running'?'در حال تهیه و بررسی پشتیبان…':job?.state==='verified'?'آخرین پشتیبان دستی بازخوانی و تأیید شد.':failure)}</p>}
    {problem&&<button className="secondary" type="button" onClick={()=>{setChecking(true);setRefresh(value=>value+1);}}>بررسی وضعیت درخواست</button>}
  </div>;
}
export function BackupRestoreView({ currentUser }: { currentUser: FactoryUser }) {
  const { openDialog, dialogNode } = useActionDialog();
  const [backupHealth,setBackupHealth]=useState<{status:string;lastSuccess:string;lastFailure:string;message:string}|null>(null);
  const [manualAccess,setManualAccess]=useState({allowed:false,ready:false});
  const [catalogWarning, setCatalogWarning] = useState('');
  const [cleanupError, setCleanupError] = useState('');
  const [maintenanceScreen,setMaintenanceScreen]=useState(false);
  const [history, setHistory] = useState<RecoveryBackup[]>([]);
  const [backupFile, setBackupFile] = useState<{
    name: string;
    data: unknown;
  } | null>(null);
  const [resetToken, setResetToken] = useState("");
  const [cleanupCounts, setCleanupCounts] = useState<MaintenanceCount[]>([]);
  const [cleanupToken, setCleanupToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const canCreateBackup = userCan(currentUser, "backup", "record");
  const canRestoreBackup = userCan(currentUser, "backup", "approve");
  const load = useCallback(async (announce = false) => {
    setRefreshing(true);
    setError("");
    if (announce) setMessage("");
    try {
      const response = await deadlineFetch(fetch,10000,"دریافت فهرست پشتیبان بیش از حد طول کشید؛ دوباره تلاش کنید.")(`/api/admin/backups?catalog=liara-recent&refresh=${Date.now()}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const data = (await response.json()) as {
        health?: {status:string;lastSuccess:string;lastFailure:string;message:string};
        catalogError?: string;
        fullHistory?: RecoveryBackup[];
        canRequestManual?:boolean; manualServiceReady?:boolean;
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "دریافت تاریخچه انجام نشد.");
      const rows = data.fullHistory || [];
      setHistory(rows);
      setManualAccess({allowed:data.canRequestManual===true,ready:data.manualServiceReady===true});
      setBackupHealth(data.health || null);
      setCatalogWarning(data.catalogError || '');
      if (announce && !data.catalogError)
        setMessage(`فهرست به‌روز شد؛ ${formatNumber(rows.length)} نسخه پشتیبان ثبت شده است.`);
    } catch (loadError) {
      setBackupHealth(null);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "دریافت تاریخچه انجام نشد.",
      );
    } finally {
      setRefreshing(false);
    }
  }, []);
  const loadCleanupCounts = useCallback(async () => {
    setCleanupError('');
    try {
      const response = await fetch("/api/admin/system-maintenance", {
        cache: "no-store",
      });
      const data = (await response.json()) as {
        counts?: MaintenanceCount[];
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "بررسی داده‌های عملیاتی انجام نشد.");
      setCleanupCounts(data.counts || []);
    } catch (cleanupError) {
      setCleanupError(
        cleanupError instanceof Error
          ? cleanupError.message
          : "بررسی داده‌های عملیاتی انجام نشد.",
      );
    }
  }, []);
  useEffect(() => {
    void load(false);
  }, [load]);
  useEffect(() => {
    if (maintenanceScreen && canRestoreBackup) void loadCleanupCounts();
  }, [maintenanceScreen, canRestoreBackup, loadCleanupCounts]);

  const download = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "export" }),
        cache: "no-store",
      });
      const data = (await response.json()) as {
        backup?: unknown;
        fileName?: string;
        resetToken?: string;
        error?: string;
      };
      if (!response.ok || !data.backup || !data.resetToken)
        throw new Error(data.error || "تهیه پشتیبان انجام نشد.");
      const fileName =
        data.fileName ||
        `BPA-ERP-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data.backup, null, 2)], {
          type: "application/json;charset=utf-8",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
      setResetToken(data.resetToken);
      await load(false);
      setMessage("پشتیبان فعلی دانلود شد؛ مجوز بازیابی تا ۳۰ دقیقه فعال است.");
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "تهیه پشتیبان انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const chooseFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setError("");
    setMessage("");
    setBackupFile(null);
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as {
        system?: string;
        format?: string;
      };
      if (parsed.system !== "BPA ERP" || parsed.format !== "bpa-backup-v1")
        throw new Error("این فایل پشتیبان معتبر BPA ERP نیست.");
      setBackupFile({ name: file.name, data: parsed });
      setMessage(
        "فایل معتبر است؛ قبل از بازیابی از وضعیت فعلی پشتیبان بگیرید.",
      );
    } catch (fileError) {
      setError(
        fileError instanceof Error
          ? fileError.message
          : "خواندن فایل انجام نشد.",
      );
    }
  };
  const restore = async () => {
    if (!backupFile) return;
    if (!resetToken) {
      setError("ابتدا دکمه «پشتیبان‌گیری از وضعیت فعلی» را بزنید.");
      return;
    }
    const values = await openDialog({
      title: "بازیابی نسخه پشتیبان",
      description:
        "داده‌های فعلی با محتوای فایل انتخاب‌شده جایگزین می‌شوند. این عملیات با نام کاربر ثبت می‌شود.",
      confirmLabel: "بازیابی قطعی",
      tone: "danger",
      fields: [
        {
          name: "confirmation",
          label: "برای تأیید عبارت «بازیابی BPA» را وارد کنید",
          required: true,
        },
      ],
    });
    if (!values) return;
    const confirmation = values.confirmation.trim();
    if (confirmation !== "بازیابی BPA") {
      setError("عبارت تأیید بازیابی صحیح نیست.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "restore",
          confirmation,
          resetToken,
          fileName: backupFile.name,
          backup: backupFile.data,
        }),
      });
      const data = (await response.json()) as {
        restored?: boolean;
        tableCount?: number;
        recordCount?: number;
        error?: string;
      };
      if (!response.ok || !data.restored)
        throw new Error(data.error || "بازیابی انجام نشد.");
      await load(false);
      setResetToken("");
      setBackupFile(null);
      setMessage(
        `${formatNumber(data.recordCount || 0)} رکورد از ${formatNumber(data.tableCount || 0)} جدول بازیابی شد.`,
      );
    } catch (restoreError) {
      setError(
        restoreError instanceof Error
          ? restoreError.message
          : "بازیابی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const prepareCleanup = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        "/api/admin/system-maintenance?action=backup",
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        backup?: unknown;
        resetToken?: string;
        counts?: MaintenanceCount[];
        error?: string;
      };
      if (!response.ok || !data.backup || !data.resetToken)
        throw new Error(data.error || "تهیه نسخه ایمنی انجام نشد.");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data.backup, null, 2)], {
          type: "application/json;charset=utf-8",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `BPA-before-operational-clear-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setCleanupToken(data.resetToken);
      setCleanupCounts(data.counts || []);
      setMessage(
        "نسخه ایمنی داده‌های عملیاتی دانلود شد؛ مجوز پاک‌سازی تا ۳۰ دقیقه فعال است.",
      );
    } catch (cleanupError) {
      setError(
        cleanupError instanceof Error
          ? cleanupError.message
          : "تهیه نسخه ایمنی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const clearOperationalData = async () => {
    if (!cleanupToken) {
      setError("ابتدا نسخه ایمنی داده‌های عملیاتی را دانلود کنید.");
      return;
    }
    const values = await openDialog({
      title: "پاک‌سازی اطلاعات عملیاتی",
      description:
        "تمام ثبت‌های عملیاتی حذف می‌شوند؛ کاربران، نقش‌ها، انبارها، کالاها، محصولات، BOM و قالب‌های QC باقی می‌مانند.",
      confirmLabel: "پاک‌سازی قطعی",
      tone: "danger",
      fields: [
        {
          name: "confirmation",
          label: "برای تأیید عبارت «شروع واقعی BPA» را وارد کنید",
          required: true,
        },
      ],
    });
    if (!values) return;
    const confirmation = values.confirmation.trim();
    if (confirmation !== "شروع واقعی BPA") {
      setError("عبارت تأیید پاک‌سازی صحیح نیست.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/system-maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation, resetToken: cleanupToken }),
      });
      const data = (await response.json()) as {
        reset?: boolean;
        deleted?: number;
        error?: string;
      };
      if (!response.ok || !data.reset)
        throw new Error(data.error || "پاک‌سازی اطلاعات عملیاتی انجام نشد.");
      setCleanupToken("");
      setBackupFile(null);
      setResetToken("");
      await Promise.all([load(false), loadCleanupCounts()]);
      setMessage(
        `${formatNumber(data.deleted || 0)} رکورد عملیاتی پاک شد؛ کاربران، نقش‌ها، انبارها، کالاها، محصولات، BOM و قالب‌های QC حفظ شدند.`,
      );
    } catch (cleanupError) {
      setError(
        cleanupError instanceof Error
          ? cleanupError.message
          : "پاک‌سازی اطلاعات عملیاتی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="backup-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تنظیمات · نگهداری اطلاعات</p>
          <h1>{maintenanceScreen?"عملیات مدیریتی پرخطر":"پشتیبان‌گیری و بازیابی"}</h1>
        </div>
      </div>
      <div className="workspace-subnav no-print"><button type="button" aria-pressed={!maintenanceScreen} onClick={()=>setMaintenanceScreen(false)}>پشتیبان و بازیابی</button>{canRestoreBackup&&<button type="button" aria-pressed={maintenanceScreen} onClick={()=>setMaintenanceScreen(true)}>عملیات مدیریتی پرخطر</button>}</div>
      {(error || message) && (
        <div className={error ? "form-error" : "notice"}>
          {!error && <div className="pulse" />}
          <span>{error ? readableError(error) : message}</span>
        </div>
      )}
      {!maintenanceScreen && <>
      {backupHealth&&!refreshing&&<p className={["healthy","pending","unknown"].includes(backupHealth.status)?"notice":"form-error"} role="status">
        {backupHealth.message} {backupHealth.lastSuccess&&<b>{formatJalaliDateTime(backupHealth.lastSuccess)}</b>}
        {backupHealth.lastFailure&&<> · آخرین شکست: {formatJalaliDateTime(backupHealth.lastFailure)}</>}
      </p>}
      {catalogWarning&&!error&&<p className="notice" role="status">{catalogWarning}</p>}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>پشتیبان‌های لیارا</h3>
            <p>سه پشتیبان موفق روزانهٔ آخر و نسخه‌های دستی و پیش از انتشارِ سه روز اخیر. زمان‌بندی پشتیبان روزانه ۰۰:۳۰ تهران است.</p>
          </div>
          <button type="button" className="secondary" disabled={refreshing} onClick={() => void load(true)}>
            {refreshing ? "در حال به‌روزرسانی…" : "↻ به‌روزرسانی"}
          </button>
        </div>
        {manualAccess.allowed&&<ManualBackupAction ready={manualAccess.ready} onVerified={load}/>}
        <DataFeedback loading={refreshing} error={error} label="فهرست پشتیبان‌ها" onRetry={() => void load(true)}/>
        <div className="responsive-table">
          <CollectionTable label="نسخه‌های پشتیبان" loading={refreshing} error={error}>
            <thead><tr><th>زمان</th><th>نوع</th><th>حجم</th><th>فایل</th><th>دریافت</th></tr></thead>
            <tbody>
              {history.length ? history.map(row => (
                <tr key={row.id}>
                  <td>{formatJalaliDateTime(row.createdAt)}</td>
                  <td>{backupKindLabels[row.kind] || "پشتیبان کامل"}</td>
                  <td>{row.bytes ? `${formatNumber(row.bytes)} بایت` : "نامشخص"}</td>
                  <td><bdi dir="ltr">{row.fileName.split('/').pop()}</bdi></td>
                  <td>{row.downloadAvailable ? <a className="row-edit" href={`/api/admin/backups?download=${encodeURIComponent(row.id)}`}>دانلود رمزگذاری‌شده</a> : "دانلود در دسترس نیست"}</td>
                </tr>
              )) : <tr><td colSpan={5} className="empty-cell">{catalogWarning ? "دسترسی به فایل‌های پشتیبان تأیید نشد." : "پشتیبان قابل بازیابی برای نمایش پیدا نشد."}</td></tr>}
            </tbody>
          </CollectionTable>
        </div>
      </article>
      <details className="backup-risk-area backup-json-restore">
        <summary>بازیابی از فایل JSON</summary>
        <p>ابتدا نسخهٔ ایمنی بگیرید. بازیابی، اطلاعات فعلی را با فایل انتخابی جایگزین می‌کند و دو تأیید لازم دارد.</p>
        <div className="backup-actions backup-json-actions">
          <article className="panel">
            <div>
              <h3>دانلود خروجی ایمنی</h3>
              <p>خروجی JSON برای بازیابی داده‌های عملیاتی و تعاریف است.</p>
              <button type="button" className="primary" disabled={saving || !canCreateBackup} onClick={() => void download()}>
                ⇩ پشتیبان‌گیری از وضعیت فعلی
              </button>
            </div>
          </article>
          <article className="panel">
            <div>
              <h3>انتخاب فایل بازیابی</h3>
              <label className="backup-file">
                انتخاب فایل JSON
                <input type="file" accept=".json,application/json" onChange={(event) => void chooseFile(event)} />
              </label>
              {backupFile && <small>{backupFile.name}</small>}
            </div>
          </article>
          <article className="panel danger">
            <div>
              <h3>بازیابی امن</h3>
              <button type="button" className="row-delete" disabled={saving || !backupFile || !resetToken || !canRestoreBackup} onClick={() => void restore()}>
                بازیابی فایل انتخاب‌شده
              </button>
            </div>
          </article>
        </div>
      </details>
      </>}
      {maintenanceScreen && canRestoreBackup && <details open className="backup-risk-area"><summary>منطقهٔ خطر — پاک‌سازی اطلاعات عملیاتی</summary>{cleanupError&&<p className="form-error" role="alert">{readableError(cleanupError)}</p>}<article className="panel danger-zone">
        <div className="panel-head">
          <div>
            <p className="eyebrow">آماده‌سازی بهره‌برداری واقعی</p>
            <h3>پاک‌سازی اطلاعات عملیاتی و خام‌کردن فرم‌ها</h3>
            <p>
              فقط داده‌های واردشده پاک می‌شوند؛ ساختار فرم‌ها، کاربران، نقش‌ها،
              سطح دسترسی، انبارها، کالاها، محصولات، BOM و قالب‌های QC باقی
              می‌مانند.
            </p>
          </div>
          <span className="badge red">فقط مدیر</span>
        </div>
        <div className="report-kpis">
          <div>
            <span>رکورد عملیاتی فعلی</span>
            <b>
              {formatNumber(
                cleanupCounts.reduce((sum, row) => sum + row.total, 0),
              )}
            </b>
          </div>
          <div>
            <span>جدول دارای داده</span>
            <b>
              {formatNumber(
                cleanupCounts.filter((row) => row.total > 0).length,
              )}
            </b>
          </div>
          <div>
            <span>وضعیت مجوز</span>
            <b>{cleanupToken ? "آماده" : "نیازمند نسخه ایمنی"}</b>
          </div>
        </div>
        {cleanupCounts.some((row) => row.total > 0) && (
          <details className="maintenance-counts">
            <summary>مشاهده ریز داده‌های باقی‌مانده</summary>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>بخش</th>
                    <th>تعداد رکورد</th>
                  </tr>
                </thead>
                <tbody>
                  {cleanupCounts
                    .filter((row) => row.total > 0)
                    .sort((first, second) => second.total - first.total)
                    .map((row) => (
                      <tr key={row.table}>
                        <td>{maintenanceTableLabels[row.table] || row.table}</td>
                        <td>{formatNumber(row.total)}</td>
                      </tr>
                    ))}
                </tbody>
              </SortableTable>
            </div>
          </details>
        )}
        <div className="row-actions">
          <button
            type="button"
            className="secondary"
            disabled={saving || !canCreateBackup}
            onClick={() => void prepareCleanup()}
          >
            ۱. دانلود نسخه ایمنی
          </button>
          <button
            type="button"
            className="row-delete"
            disabled={saving || !cleanupToken || !canRestoreBackup}
            onClick={() => void clearOperationalData()}
          >
            ۲. پاک‌سازی همه اطلاعات ثبت‌شده
          </button>
        </div>
        <div className="notice">
          <span>!</span>
          <b>
            این عملیات قابل بازگشت مستقیم نیست؛ برای همین قبل از فعال‌شدن دکمه
            پاک‌سازی، دانلود نسخه ایمنی و تأیید متنی مدیر الزامی است.
          </b>
        </div>
      </article></details>}
      {dialogNode}
    </section>
  );
}
