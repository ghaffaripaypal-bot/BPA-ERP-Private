"use client";

export type AssemblyTraceSource = {itemId: string; name: string; role: "holder" | "anvil"; available: number; label: string};
export type AssemblyTracePair = {pairId: string; holderCode: string; anvilCode: string; label: string};
type Props = {moduleName: string; totalCount: number; repairPendingCount?:number; sources: AssemblyTraceSource[]; pairs: AssemblyTracePair[]; enabled: boolean};

/** The enclosing module form owns submission, validation errors and its draft. */
export function AssemblyModuleTraceFields({moduleName, totalCount, repairPendingCount=0, sources, pairs, enabled}: Props) {
  const brandOnly = moduleName === "لیزر لوله";
  const pairing = moduleName === "لیزر کارتریج" || moduleName === "لیزر فک فلزی";
  if (!brandOnly && !pairing && !pairs.length) return null;
  const count = Number.isSafeInteger(totalCount) && totalCount > 0 ? totalCount.toLocaleString("fa-IR") : "به تعداد کل";
  return <fieldset dir="rtl" disabled={!enabled} data-assembly-trace-fields style={{minWidth: 0, border: "1px solid var(--border, #d8e0e8)", borderRadius: 12, padding: 16, marginBlock: 16, overflowWrap: "anywhere"}}>
    <legend>{brandOnly ? "برند روی لوله" : pairing ? "هویت جفت هولدر و انویل" : "پیوند هویت قطعات"}</legend>
    {brandOnly ? <>
      <p className="muted">لیزر لوله فقط برند است؛ کد ردیابی جفت در این مرحله ثبت نمی‌شود.</p>
      <label>متن برند روی لوله<textarea name="traceBrandText" required dir="auto" rows={2}/></label>
    </> : pairing ? <>
      <p className="muted">هولدر و انویل ورودی را انتخاب کنید و کد یکتای هر جفت را بنویسید. این کدها مستقل از Lot هستند.</p>
      <div style={{display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: 12}}>
        <label>مرجع هولدر<select name="traceHolderSourceId" required defaultValue=""><option value="">انتخاب هولدر ورودی</option>{sources.filter(source => source.role === "holder").map(source => <option key={source.itemId} value={source.itemId}>{source.label || source.name} · موجود {source.available.toLocaleString("fa-IR")}</option>)}</select></label>
        <label>مرجع انویل / فک فلزی<select name="traceAnvilSourceId" required defaultValue=""><option value="">انتخاب انویل ورودی</option>{sources.filter(source => source.role === "anvil").map(source => <option key={source.itemId} value={source.itemId}>{source.label || source.name} · موجود {source.available.toLocaleString("fa-IR")}</option>)}</select></label>
      </div>
      <label style={{display: "block", marginBlock: 16}}>کدهای جفت هولدر و انویل
        <textarea name="tracePairRows" required dir="ltr" rows={5} spellCheck={false} placeholder="HOLDER|ANVIL" style={{textAlign: "left"}}/>
        <small>هر خط: کد هولدر | کد انویل؛ {count} خط وارد کنید.</small>
      </label>
      {pairs.length > 0 && <label style={{display: "block", marginBlock: 16}}>جفت‌های قبلی برای جایگزینی صریح (اختیاری)
        <select name="traceReplacePairIds" multiple defaultValue={[]} size={Math.min(5, Math.max(2, pairs.length))}>{pairs.map(pair => <option key={pair.pairId} value={pair.pairId}>{pair.label || `${pair.holderCode} / ${pair.anvilCode}`}</option>)}</select>
        <small>فقط برای تغییر طرف جفت، رابطه قبلی را انتخاب کنید. لیزر مرحله دوم با همان دو کد، هویت و جفت قبلی را حفظ می‌کند.</small>
      </label>}
      <label style={{display: "block", marginBlock: 16}}>دلیل ثبت یا جایگزینی جفت<textarea name="traceReason" required minLength={5} rows={2}/></label>
    </> : <><label>جفت‌های مرتبط با این مرحله
      <select name="tracePairIds" multiple defaultValue={[]} size={Math.min(5, Math.max(2, pairs.length))}>{pairs.map(pair => <option key={pair.pairId} value={pair.pairId}>{pair.label || `${pair.holderCode} / ${pair.anvilCode}`}</option>)}</select>
      <small>اگر ورودی کد ردیابی دارد، جفت‌های همان قطعات را انتخاب کنید؛ کد کارتریج همان شماره هولدر حفظ می‌شود.</small>
    </label>{repairPendingCount>0&&<label>کدهای قطعات تعمیری<select name="traceRepairPairIds" multiple defaultValue={[]} size={Math.min(5,Math.max(2,pairs.length))}>{pairs.map(pair=><option key={pair.pairId} value={pair.pairId}>{pair.label}</option>)}</select><small>دقیقاً {repairPendingCount.toLocaleString('fa-IR')} جفت مربوط به قطعات تعمیری را انتخاب کنید.</small></label>}</>}
  </fieldset>;
}
