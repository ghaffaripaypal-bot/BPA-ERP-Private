"use client";

import {useEffect, useRef, useState, type FormEvent} from "react";
import type {AssemblyModuleDefinition} from "../lib/assembly-module-definitions.mjs";
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {parseIntegerInput} from "../lib/integer-input.mjs";
import {moveModuleTreeInput,type DraftAssemblyModule} from "../lib/product-definition-tree.mjs";
import {ProductDefinitionTree} from "./ProductDefinitionTree";

type ResponseData = {
  revisionId: string;
  modules: AssemblyModuleDefinition[];
  aliases: Record<string, string[]>;
  permissions: {canManage: boolean; canCreate: boolean};
  schemaReady: boolean;
  catalog?: {id: string; code: string; name: string; unit: string}[];
};
type DraftModule = DraftAssemblyModule;
type Draft = {baseRevisionId: string; modules: DraftModule[]; selectedId: string; family: string; reason: string; adding?: boolean; newName?: string};
const families = [["stapler", "استپلر 60P"], ["trocar", "تروکار"], ["clips", "کلیپس"]] as const;
const fromServer = (data: ResponseData): Draft => ({baseRevisionId: data.revisionId, modules: data.modules, selectedId: data.modules[0]?.id || "", family: data.modules[0]?.family || "stapler", reason: ""});
function renderableModule(row: DraftModule): boolean {
  return Boolean(row && typeof row.id === "string" && typeof row.name === "string" && families.some(([family]) => family === row.family)
    && (row.displayName === undefined || typeof row.displayName === "string") && (row.code === undefined || typeof row.code === "string") && ["module", "qc", "disassembly"].includes(row.kind)
    && Array.isArray(row.inputs) && row.inputs.every(input => input && typeof input.name === "string" && typeof input.unit === "string" && (typeof input.quantity === "string" || (typeof input.quantity === "number" && Number.isFinite(input.quantity))))
    && Array.isArray(row.references) && row.references.every(name => typeof name === "string")
    && (row.outputs === undefined || (Array.isArray(row.outputs) && row.outputs.every(output => output && typeof output.name === "string" && typeof output.quantity === "number" && Number.isFinite(output.quantity) && typeof output.unit === "string" && typeof output.disposition === "string")))
    && (row.scrapReferences === undefined || (Array.isArray(row.scrapReferences) && row.scrapReferences.every(name => typeof name === "string"))));
}
function requireResponse(data: ResponseData): ResponseData {
  if (!data || typeof data.revisionId !== "string" || !data.revisionId || typeof data.schemaReady !== "boolean" || typeof data.permissions?.canManage !== "boolean" || typeof data.permissions?.canCreate !== "boolean" || !Array.isArray(data.modules) || !data.modules.every(row => renderableModule(row) && row.inputs.every(input => Number.isSafeInteger(input.quantity) && input.quantity >= 0))) {
    throw new Error("پاسخ معتبر تعریف‌ها دریافت نشد؛ پیش‌نویس حفظ شد.");
  }
  if (data.catalog !== undefined && (!Array.isArray(data.catalog) || data.catalog.some(row => !row || typeof row.id !== "string" || typeof row.code !== "string" || typeof row.name !== "string" || row.unit !== "عدد"))) throw new Error("فهرست معتبر قطعات دریافت نشد؛ پیش‌نویس حفظ شد.");
  return data;
}

type EditorProps = {userId:string;productTree?:boolean;initialProductId?:string;onProductSelection?:(id:string)=>void;onOpenBom?:(id:string)=>void};

export function AssemblyModuleDefinitions(props:EditorProps) {
  return <ModuleDefinitionsEditor key={props.userId} {...props}/>;
}

function ModuleDefinitionsEditor({userId,productTree=false,initialProductId,onProductSelection,onOpenBom}:EditorProps) {
  const storageKey = `bpa-module-definitions-draft:${userId}`;
  const [server, setServer] = useState<ResponseData | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const dirtyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [restored, setRestored] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [storageWarning, setStorageWarning] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [editorOpen,setEditorOpen]=useState(false);
  const [reviewing,setReviewing]=useState(false);

  function setCurrent(value: Draft, changed: boolean) {
    if(reviewing)setReviewing(false);
    draftRef.current = value;
    setDraft(value);
    dirtyRef.current = changed;
    setDirty(changed);
    if (changed) {
      try {localStorage.setItem(storageKey, JSON.stringify(value)); setStorageWarning("");}
      catch {setStorageWarning("ذخیره پیش‌نویس در این مرورگر ممکن نیست؛ تا ذخیره نهایی صفحه را نبندید.");}
    }
  }

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const response = await fetch("/api/module-definitions", {cache: "no-store"});
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "دریافت تعریف ماژول‌ها انجام نشد.");
        requireResponse(data);
        if (!active) return;
        setServer(data);
        let initial = fromServer(data);
        try {
          const stored = localStorage.getItem(storageKey);
          if (stored) {
            const saved = JSON.parse(stored) as Draft;
            if (!saved || typeof saved.baseRevisionId !== "string" || !Array.isArray(saved.modules) || !saved.modules.every(renderableModule) || typeof saved.reason !== "string" || typeof saved.selectedId !== "string" || !families.some(([family]) => family === saved.family) || (saved.adding !== undefined && typeof saved.adding !== "boolean") || (saved.newName !== undefined && typeof saved.newName !== "string")) throw new Error("invalid draft");
            initial = saved;
            dirtyRef.current = true;
            setDirty(true);
            setRestored(true);
            setAdding(Boolean(saved.adding));
            setNewName(saved.newName || "");
          }
        } catch {setStorageWarning("پیش‌نویس این مرورگر قابل بازیابی نیست؛ نسخه سرور نمایش داده شد و پیش‌نویس حذف نشد.");}
        draftRef.current = initial;
        setDraft(initial);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "ارتباط با سرور برقرار نشد.");
      } finally {if (active) setLoading(false);}
    }
    void initialize();
    return () => {active = false;};
  }, [storageKey]);

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/module-definitions", {cache: "no-store"});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "دریافت تعریف ماژول‌ها انجام نشد.");
      requireResponse(data);
      setServer(data);
      if (!dirtyRef.current) {
        const previous = draftRef.current;
        const next = fromServer(data);
        if (previous && data.modules.some((row: AssemblyModuleDefinition) => row.id === previous.selectedId)) {
          next.selectedId = previous.selectedId;
          next.family = previous.family;
        }
        setCurrent(next, false);
      }
      setMessage("اطلاعات سرور به‌روز شد؛ ویرایش ذخیره‌نشده حفظ می‌شود.");
    } catch (refreshError) {setError(refreshError instanceof Error ? refreshError.message : "ارتباط با سرور برقرار نشد.");}
    finally {setLoading(false);}
  }

  function clearDraft() {
    if (!server) return;
    try {localStorage.removeItem(storageKey);} catch {setStorageWarning("پاک کردن پیش‌نویس مرورگر انجام نشد."); return;}
    setCurrent(fromServer(server), false);
    setRestored(false);
    setAdding(false);
    setNewName("");
    setError("");
    setMessage("");
    setStorageWarning("");
  }

  const selected = draft?.modules.find(row => row.id === draft.selectedId);
  const moduleChoices = draft?.modules.filter(row => row.family === selected?.family && row.id !== selected?.id && row.kind === "module") || [];
  const catalogChoices = server?.catalog || [];
  const isNew = selected && server && !server.modules.some(row => row.id === selected.id);
  const definitionCurrent = draft?.baseRevisionId === server?.revisionId;
  const canEditModule=(id:string)=>Boolean(server?.schemaReady&&(!productTree||definitionCurrent)&&!saving&&!loading
    &&(server.modules.some(row=>row.id===id)?server.permissions.canManage:server.permissions.canCreate));
  const editable = Boolean(selected&&canEditModule(selected.id));
  const latestModules=new Map(server?.modules.map(row=>[row.id,row]));
  const changedStages=draft?.modules.filter(row=>JSON.stringify(row)!==JSON.stringify(latestModules.get(row.id)))||[];
  function chooseTreeStage(id:string) {
    const row=draft?.modules.find(item=>item.id===id);
    if(!row||!draft||saving)return;
    setCurrent({...draft,selectedId:id,family:row.family},dirtyRef.current);
    setAdding(false);
    setEditorOpen(true);
  }
  function moveTreeInput(from:{stageId:string;index:number},to:string) {
    if(!draft||!canEditModule(from.stageId)||!canEditModule(to))return false;
    try {
      const modules=moveModuleTreeInput(draft.modules,from.stageId,from.index,to);
      setCurrent({...draft,modules,selectedId:to},true);
      setEditorOpen(true);
      setError("");
      setMessage("جزء در پیش‌نویس جابه‌جا شد.");
      return true;
    } catch (moveError) {
      setError(moveError instanceof Error?moveError.message:"جابه‌جایی جزء انجام نشد.");
      return false;
    }
  }
  function updateSelected(change: Partial<DraftModule>) {
    if (!draft || !selected || !editable) return;
    setCurrent({...draft, modules: draft.modules.map(row => row.id === selected.id ? {...row, ...change} : row)}, true);
    setMessage("");
  }
  function addModule() {
    if (!draft || !server?.schemaReady || !server.permissions.canCreate) return;
    const name = newName.trim();
    if (!name) {setError("نام ماژول جدید را وارد کنید."); return;}
    const id = `${draft.family}:${name}`;
    if (draft.modules.some(row => row.id === id)) {setError("ماژولی با این نام در این خانواده وجود دارد."); return;}
    const added: DraftModule = {id, family: draft.family, name, displayName: name, kind: "module", inputs: [], references: [], source: "manual"};
    setCurrent({...draft, modules: [...draft.modules, added], selectedId: id, adding: false, newName: ""}, true);
    setAdding(false);
    setNewName("");
    setError("");
  }
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget;
    if (!draft || !server?.schemaReady || (productTree&&!definitionCurrent) || saving || loading || (!server.permissions.canManage && !server.permissions.canCreate)) return;
    setError("");
    setMessage("");
    if (adding) {setError("ابتدا ماژول جدید را در پیش‌نویس ایجاد کنید."); return;}
    if (draft.reason.trim().length < 5) {setError("دلیل تغییر را با حداقل ۵ نویسه بنویسید."); return;}
    const modules: AssemblyModuleDefinition[] = [];
    for (const row of draft.modules) {
      const previous = server.modules.find(item => item.id === row.id);
      if ((!previous || previous.code) && !row.code?.trim()) {setError(`کد مستقل ماژول «${row.displayName || row.name}» را وارد کنید.`); return;}
      const inputs: AssemblyModuleDefinition["inputs"] = [];
      for (const input of row.inputs) {
        const parsed = parseIntegerInput(input.quantity, 0);
        if (!input.name.trim() || !parsed.valid || parsed.empty || parsed.value === null) {setError(`نام و مقدار صحیح نامنفی اجزای «${row.displayName || row.name}» را کامل کنید.`); return;}
        inputs.push({...input, name: input.name.trim(), quantity: parsed.value});
      }
      if (row.kind !== "qc" && !inputs.some(input => input.quantity > 0)) {setError(`ماژول «${row.displayName || row.name}» باید حداقل یک ورودی با مقدار مثبت داشته باشد.`); return;}
      if (row.kind === "qc" && (inputs.some(input => input.quantity > 0) || row.outputs?.length)) {setError("کنترل کیفیت مصرف یا خروجی انبار ندارد."); return;}
      modules.push({...row, inputs});
    }
    if(productTree&&!reviewing){
      if(!changedStages.length){setError("برای ذخیره، دست‌کم یک تعریف را تغییر دهید.");return;}
      setReviewing(true);
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/module-definitions", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({baseRevisionId: draft.baseRevisionId, modules, reason: draft.reason.trim()})});
      const data = await response.json();
      if (!response.ok) {setError(data.error || "ذخیره انجام نشد؛ پیش‌نویس حفظ شد."); return;}
      requireResponse(data);
      setServer(data);
      setCurrent({...fromServer(data), selectedId: draft.selectedId, family: draft.family}, false);
      setRestored(false);
      try {localStorage.removeItem(storageKey);} catch {setStorageWarning("ذخیره سرور موفق بود؛ پاک کردن پیش‌نویس مرورگر انجام نشد.");}
      markFormCommitted(form);
      setMessage("نسخه جدید تعریف‌ها ذخیره شد.");
    } catch {setError("ارتباط با سرور قطع شد؛ پیش‌نویس حفظ شد. پیش از تلاش دوباره اطلاعات سرور را بررسی کنید.");}
    finally {setSaving(false);setReviewing(false);}
  }

  return <section dir="rtl" data-module-definitions className="panel" style={{minWidth: 0, overflowWrap: "anywhere"}}>
    <div className="panel-head"><div><h2>{productTree?"درخت محصول":"تعریف ماژول و اجزای آن"}</h2><p className="muted">برای هر واحد خروجی، فقط ورودی‌های مستقیم همین مرحله مصرف می‌شوند. ضریب صفر مصرف ندارد.</p></div>
      <button type="button" className="secondary" disabled={loading || saving} onClick={() => void refresh()}>{productTree?'تازه‌سازی تعریف‌ها':'رفرش دستی'}</button></div>
    {error && <p role="alert" className="form-error">{error}</p>}
    {storageWarning && <p role="alert" className="form-error">{storageWarning}</p>}
    {message && <p role="status" className="profile-success">{message}</p>}
    {restored && <p role="status">پیش‌نویس ذخیره‌شده بازیابی شد؛ مجوز و نسخهٔ سرور دوباره بررسی شده است.</p>}
    {server && !server.schemaReady && <p role="alert">تعریف‌های نسخه‌دار هنوز راه‌اندازی نشده‌اند.</p>}
    {server && draft && draft.baseRevisionId !== server.revisionId && <p role="alert">نسخه سرور تغییر کرده است؛ پیش‌نویس و نسخهٔ مبنای آن حفظ شد. برای شروع از نسخهٔ تازه، پیش‌نویس را صریحاً پاک کنید.</p>}
    {loading && <p role="status">در حال دریافت تعریف‌ها…</p>}
    {draft && server && <div className={productTree?"product-tree-workspace":undefined}>
      {productTree&&<ProductDefinitionTree userId={userId} initialProductId={initialProductId} onProductSelection={onProductSelection} onOpenBom={onOpenBom}
        modules={draft.modules} revisionId={server.revisionId} selectedId={draft.selectedId}
        canEdit={canEditModule} onSelect={chooseTreeStage} onProductChange={()=>{setEditorOpen(false);setReviewing(false);}} onMove={moveTreeInput}/>}
      <div className={productTree?'product-tree-editor-panel':undefined}>
      {productTree&&<h3>تعریف نسخه‌دار ماژول</h3>}
      {productTree&&!editorOpen?<>
        <p className="muted">برای تغییر ضریب مصرف در ثبت مستقل، تعریف نسخه‌دار همان مرحله را باز کنید.</p>
        <button type="button" className="secondary" onClick={()=>setEditorOpen(true)}>مدیریت تعریف ماژول‌ها</button>
      </>:<>
      <div className="fields two">
        <label>خانواده محصول<select value={draft.family} disabled={saving} onChange={event => {const family = event.target.value; setCurrent({...draft, family, selectedId: draft.modules.find(row => row.family === family)?.id || ""}, dirtyRef.current); setAdding(false);}}>{families.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>ماژول<select aria-label="ماژول" value={draft.selectedId} disabled={saving} onChange={event => setCurrent({...draft, selectedId: event.target.value}, dirtyRef.current)}>{!draft.modules.some(row => row.family === draft.family) && <option value="">ماژولی تعریف نشده</option>}{draft.modules.filter(row => row.family === draft.family).map(row => <option key={row.id} value={row.id}>{row.code ? `${row.code} · ` : ""}{row.displayName || row.name}</option>)}</select></label>
      </div>
      <div className="form-actions"><button type="button" className="secondary" disabled={!server.schemaReady || !server.permissions.canCreate || saving || loading} onClick={() => {setAdding(true); setCurrent({...draft, adding: true, newName}, true);}}>افزودن ماژول</button><button type="button" className="secondary" disabled={saving || loading || (!dirty && !storageWarning)} onClick={clearDraft}>پاک کردن پیش‌نویس</button></div>
      {adding && <div className="fields two"><label>نام ماژول جدید<input value={newName} onChange={event => {setNewName(event.target.value); setCurrent({...draft, adding: true, newName: event.target.value}, true);}} disabled={saving || loading || !server.schemaReady || !server.permissions.canCreate}/></label><button type="button" className="secondary" disabled={saving || loading || !server.schemaReady || !server.permissions.canCreate} onClick={addModule}>ایجاد در پیش‌نویس</button></div>}
      <form onSubmit={save}>
        {selected && <>
          <label>نام نمایشی ماژول<input value={selected.displayName ?? selected.name} disabled={!editable} onChange={event => updateSelected({displayName: event.target.value})}/></label>
          <label>کد مستقل ماژول<input dir="auto" maxLength={100} aria-required={Boolean(isNew || server.modules.find(row => row.id === selected.id)?.code)} value={selected.code ?? ""} disabled={!editable} onChange={event => updateSelected({code: event.target.value})}/></label>
          <p className="muted">کد را خودتان تعیین کنید؛ برای ماژول جدید الزامی و مستقل از کد کالای پایه است. تعریف‌های قدیمی بدون کد حفظ می‌شوند.</p>
          <p className="muted">نام ثابت: {selected.name} · {selected.kind === "qc" ? "کنترل کیفیت" : selected.kind === "disassembly" ? "دمونتاژ" : "مونتاژ"}</p>
          {selected.kind === "qc" ? <p>این مرحله کنترل کیفیت است و مصرف یا خروجی انبار ندارد.</p> : <>
            {selected.kind === "disassembly" && <p>برای حفظ مرجع فیزیکی دمونتاژ، ورودی و خروجی این مرحله ثابت است.</p>}
            <h3>ورودی‌های مستقیم برای یک واحد خروجی</h3>
            {selected.inputs.map((input, index) => <fieldset key={index} style={{minWidth: 0, padding: 12, marginBlock: 12, border: "1px solid var(--border, #d8e0e8)", borderRadius: 12}} disabled={!editable || selected.kind !== "module"}><legend>جزء {index + 1}</legend><div style={{display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))", gap: 12}}>
              <label>نام جزء {index + 1}<select value={input.moduleId ? `module:${input.moduleId}` : input.catalogItemId ? `catalog:${input.catalogItemId}` : "legacy"} onChange={event => {
                const choice = event.target.value;
                const componentModule = moduleChoices.find(row => `module:${row.id}` === choice);
                const catalog = catalogChoices.find(row => `catalog:${row.id}` === choice);
                if (!componentModule && !catalog) return;
                const replacement = componentModule ? {name: componentModule.name, moduleId: componentModule.id, unit: "عدد", quantity: input.quantity, source: "manual"} : {name: catalog!.name, catalogItemId: catalog!.id, unit: catalog!.unit, quantity: input.quantity, source: "manual"};
                updateSelected({inputs: selected.inputs.map((row, rowIndex) => rowIndex === index ? replacement : row)});
              }}>
                {!input.moduleId && !input.catalogItemId && <option value="legacy">{input.name ? `${input.name} · تعریف قبلی بدون اتصال` : "انتخاب جزء…"}</option>}
                {input.moduleId && !moduleChoices.some(row => row.id === input.moduleId) && <option value={`module:${input.moduleId}`}>{input.name} · مرجع نیازمند بازبینی</option>}
                {input.catalogItemId && !catalogChoices.some(row => row.id === input.catalogItemId) && <option value={`catalog:${input.catalogItemId}`}>{input.name} · قطعه در فهرست فعال نیست</option>}
                <optgroup label="ماژول‌های همین خانواده">{moduleChoices.map(row => <option key={row.id} value={`module:${row.id}`}>{row.code ? `${row.code} · ` : ""}{row.displayName || row.name}</option>)}</optgroup>
                <optgroup label="قطعات کاتالوگ با واحد عدد">{catalogChoices.map(row => <option key={row.id} value={`catalog:${row.id}`}>{row.code} · {row.name}</option>)}</optgroup>
              </select></label>
              <label>مقدار جزء {index + 1}<input inputMode="numeric" value={input.quantity} onChange={event => updateSelected({inputs: selected.inputs.map((row, rowIndex) => rowIndex === index ? {...row, quantity: event.target.value} : row)})}/></label>
              <label>واحد جزء {index + 1}<select value={input.unit} disabled><option value={input.unit}>{input.unit}</option></select></label>
            </div><button type="button" className="secondary" onClick={() => updateSelected({inputs: selected.inputs.filter((_, rowIndex) => rowIndex !== index)})}>حذف جزء {index + 1}</button></fieldset>)}
            {selected.kind === "module" && <button type="button" className="secondary" disabled={!editable} onClick={() => updateSelected({inputs: [...selected.inputs, {name: "", quantity: "", unit: "عدد", source: "manual"}]})}>افزودن جزء</button>}
          </>}
          {selected.references.length > 0 && <p className="muted">ارجاع مرحله: {selected.references.join("، ")}</p>}
          {selected.outputs?.length ? <p className="muted">خروجی ثبت‌شده: {selected.outputs.map(row => `${row.name} (${row.quantity} ${row.unit})`).join("، ")}</p> : null}
        </>}
        <label style={{display: "block", marginBlock: 16}}>دلیل تغییر<textarea value={draft.reason} disabled={saving || !server.schemaReady || (!server.permissions.canManage && !server.permissions.canCreate)} onChange={event => setCurrent({...draft, reason: event.target.value}, true)} minLength={5}/></label>
        {productTree&&reviewing&&<div className="product-tree-issue" role="status">
          <p>نسخهٔ جدید تعریف این مرحله‌ها در ثبت‌های مستقل بعدی اعمال می‌شود.</p>
          <ul>{changedStages.map(row=><li key={row.id}>{row.displayName||row.name}</li>)}</ul>
        </div>}
        <div className="form-actions">
          <button className="primary" disabled={saving || loading || !dirty || !server.schemaReady || (productTree&&!definitionCurrent) || (!server.permissions.canManage && !server.permissions.canCreate)}>{saving?"در حال ذخیره…":productTree&&!reviewing?"بازبینی تغییرات":"ذخیره نسخه جدید"}</button>
          {productTree&&reviewing&&<button type="button" className="secondary" onClick={()=>setReviewing(false)}>بازگشت به پیش‌نویس</button>}
        </div>
      </form>
    </>}</div></div>}
  </section>;
}
