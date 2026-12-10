import {qcLookups} from "../app/lib/qc-workspace-data.mjs";
import {qcPartCode,qcPartStage,qcPartStageReviewSql,qcPartStageVersionsSql} from "../app/lib/qc-workspace.mjs";
import {installQcCatalogChecklistsAction,qcCatalogChecklistInstallStatements} from "../app/lib/qc-catalog-checklists.mjs";
import sourceTemplates from "../app/data/qc-source-templates.json";
// Definition changes, deduplication and audit are one D1 transaction.
type User = { id: string; displayName: string };
type Row = Record<string, unknown>;
const OFFICIAL = "Official Controlled Current";
export class QcDefinitionError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
const value = (p: Row, key: string) => String(p[key] ?? "").trim();
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
const locked = (row: Row) => row.governance_status === OFFICIAL || Number(row.used) > 0;
const lockedMessage = "قالب رسمی یا دارای سابقه قابل ویرایش نیست؛ ابتدا نسخه جدید بسازید.";
const stageChangedMessage = "مرحله یا مشخصه‌های نسخهٔ جاری تغییر کرده‌اند؛ فهرست را تازه‌سازی و دوباره بازبینی کنید.";

export async function handleQcDefinition(d1: D1Database, user: User, payload: Row) {
  const action = value(payload, "action");
  const requestId = value(payload, "requestId");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new QcDefinitionError("شناسه درخواست معتبر نیست؛ صفحه را تازه‌سازی کنید و دوباره ثبت کنید.");
  }
  const { requestId: _requestId, ...body } = payload;
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(body))));
  const hash = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  const replay = async () => {
    const row = await d1.prepare("SELECT * FROM qc_definition_requests WHERE request_id = ?").bind(requestId).first<Row>();
    if (!row) return null;
    if (row.user_id !== user.id || row.action !== action || row.payload_hash !== hash) throw new QcDefinitionError("این شناسه قبلاً برای درخواست دیگری استفاده شده است.", 409);
    return { entityId: String(row.entity_id), replayed: true };
  };
  const previous = await replay();
  if (previous) return previous;
  let entityId = value(payload, "templateId");
  let templateId = entityId;
  let before: Row | null = null;
  let item: Row | null = null;
  if (action.endsWith("template-item") && action !== "add-template-item") {
    entityId = value(payload, "itemId");
    item = await d1.prepare("SELECT * FROM qc_template_items WHERE id = ?").bind(entityId).first<Row>();
    if (!item) throw new QcDefinitionError("مشخصه QC پیدا نشد.", 404);
    templateId = String(item.template_id);
  }
  if (action !== "create-template" && action !== "import-source-template" && action !== installQcCatalogChecklistsAction) {
    before = await d1.prepare(`SELECT *,
      (SELECT source_template_id FROM qc_template_versions v WHERE v.template_id=qc_templates.id) as source_template_id,
      (EXISTS(SELECT 1 FROM qc_inspections q WHERE q.template_id = qc_templates.id)
      OR EXISTS(SELECT 1 FROM production_in_process_inspections p WHERE p.criteria_template_id = qc_templates.id)) as used
      FROM qc_templates WHERE id = ?`).bind(templateId).first<Row>();
    if (!before) throw new QcDefinitionError("قالب QC پیدا نشد.", 404);
    if (locked(before) && !["set-template-active", "clone-template", "link-source-catalog"].includes(action)) throw new QcDefinitionError(lockedMessage, 409);
  }
  const statements: D1PreparedStatement[] = [];
  let partStageGuarded = false;
  const product = async (id: string) => {
    const row = await d1.prepare("SELECT id, name, family FROM products WHERE id = ? AND is_active = 1").bind(id).first<{ id: string; name: string; family: string }>();
    if (!row) throw new QcDefinitionError("محصول فعال را از فهرست انتخاب کنید.");
    return row;
  };
  if (action === installQcCatalogChecklistsAction) {
    entityId = "qc-catalog-card7";
    statements.push(...qcCatalogChecklistInstallStatements(d1,user,requestId));
  } else if (action === "import-source-template") {
    const source = sourceTemplates.find(row => row.key === value(payload,"sourceKey"));
    if (!source) throw new QcDefinitionError("فرم مرجع پیدا نشد.");
    const catalogByCode=["injection","imported"].includes(source.stage) && source.entityCode
      ? await d1.prepare("SELECT id FROM inventory_catalog WHERE UPPER(code)=UPPER(?) AND is_active=1 LIMIT 1").bind(source.entityCode).first<{id:string}>() : null;
    const independent = ["injection","imported"].includes(source.stage) && (Boolean(source.importIssues?.length) || !catalogByCode);
    if (source.importIssues?.length && (!independent || source.importIssues.some(issue=>!issue.includes("کد مشترک")))) throw new QcDefinitionError(source.importIssues.join("؛ "));
    const partStage = ["incoming","imported","injection"].includes(source.stage);
    const selected = !partStage ? await product(value(payload,"productId")) : null;
    const catalog = partStage && !independent ? await d1.prepare("SELECT id,code,name FROM inventory_catalog WHERE id=? AND is_active=1")
      .bind(value(payload,"catalogItemId")).first<{id:string;code:string;name:string}>() : null;
    if (partStage && !independent && (!catalog || qcPartCode(catalog.code) !== qcPartCode(source.entityCode))) throw new QcDefinitionError("کد قلم در کاتالوگ باید دقیقاً با کد اکسل مرجع تطابق داشته باشد.");
    const moduleName = source.stage === "in_process" ? value(payload,"moduleName") : "*";
    if (source.stage === "in_process") {
      const matchedModule = (await qcLookups(d1)).modules.some((row:{productId:string;moduleName:string})=>row.productId===selected!.id && row.moduleName===moduleName);
      if (!matchedModule) throw new QcDefinitionError("ماژول را از ماژول‌های موجود همین محصول انتخاب کنید؛ شماره اکسل به‌تنهایی نگاشت نیست.");
    }
    const duplicate = await d1.prepare(`SELECT id FROM qc_templates WHERE is_active=1 AND (json_extract(layout_json,'$.sourceKey')=? OR
      (catalog_item_id=? AND product_id=? AND module_pattern=? AND json_extract(layout_json,'$.source.sha256')=? AND json_extract(layout_json,'$.source.sheet')=?))`)
      .bind(source.key,catalog?.id || '',selected?.id || '',moduleName,source.source.sha256,source.source.sheet).first();
    if (duplicate) throw new QcDefinitionError("این مرجع برای همین قطعه یا محصول قبلاً وارد شده است؛ قالب موجود را بررسی کنید.",409);
    entityId = `QCT-${crypto.randomUUID()}`;
    const reference = [source.source, ...(source.mergedSources || [])]
      .map(row => `${row.archive} / ${row.file} / ${row.sheet} / SHA256 ${row.sha256}`).join(" + ");
    statements.push(d1.prepare(`INSERT INTO qc_templates (id,name,stage,product_pattern,module_pattern,source_type,product_id,product_family,catalog_item_id,layout_json,governance_status,erp_ready,created_by_user_id,created_by_name)
      VALUES (?,?,?,?,?,?,?,?,?,?,'Candidate',0,?,?)`).bind(entityId,`${source.source.form} · ${source.label} · ${source.source.sheet}`,
      source.stage==='imported'?'incoming':source.stage,catalog?.name || source.label || selected!.name,moduleName,
      source.stage==='imported'?'imported':source.stage==='injection'?'injection':source.stage==='final'?'packaging':source.stage==='in_process'?'production':'',
      selected?.id || '',selected?.family || '',catalog?.id || '',JSON.stringify({source:source.source,mergedSources:source.mergedSources,sourceKey:independent?source.key:undefined,sampleMode:source.sampleMode,scrapFields:source.scrapFields}),user.id,user.displayName));
    for (const [index,item] of source.parameters.entries()) statements.push(d1.prepare(`INSERT INTO qc_template_items (id,template_id,sort_order,category,criterion,specification,result_type,min_value,max_value,unit,method_tool,is_required)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`).bind(`${entityId}:${index}`,entityId,index,item.category,item.criterion,item.specification,item.resultType,item.minValue,item.maxValue,item.unit,item.methodTool));
    statements.push(d1.prepare("INSERT INTO qc_template_versions (template_id,source_reference) VALUES (?,?)").bind(entityId,reference));
  } else if (action === "link-source-catalog") {
    const sourceKey=String(JSON.parse(String(before?.layout_json||'{}')).sourceKey||'');
    const source=sourceTemplates.find(row=>row.key===sourceKey);
    if (!source || !["injection","imported"].includes(source.stage)) throw new QcDefinitionError("این قالب مرجع مستقل QC ندارد.");
    const catalog=await d1.prepare("SELECT id FROM inventory_catalog WHERE id=? AND is_active=1").bind(value(payload,"catalogItemId")).first<{id:string}>();
    if (!catalog) throw new QcDefinitionError("کالای فعال انبار را انتخاب کنید.");
    const previous=await d1.prepare("SELECT catalog_item_id as catalogItemId FROM qc_source_catalog_links WHERE source_key=?").bind(sourceKey).first<{catalogItemId:string}>();
    if (previous && previous.catalogItemId!==catalog.id) throw new QcDefinitionError("تغییر نگاشت قبلی نیازمند گردش اصلاح جداگانه است.",409);
    statements.push(d1.prepare(`INSERT INTO qc_source_catalog_links(source_key,catalog_item_id,linked_by_user_id,linked_by_name)
      VALUES(?,?,?,?) ON CONFLICT(source_key) DO NOTHING`).bind(sourceKey,catalog.id,user.id,user.displayName));
  } else if (action === "create-template" || action === "clone-template") {
    const name = value(payload, "name");
    const stage = before ? String(before.stage) : value(payload, "stage");
    if (!name || !["incoming", "injection", "in_process", "final"].includes(stage)) throw new QcDefinitionError("نام و مرحله معتبر قالب الزامی است.");
    entityId = `QCT-${crypto.randomUUID()}`;
    const selected = value(payload, "productId") ? await product(value(payload, "productId")) : null;
    statements.push(d1.prepare(`INSERT INTO qc_templates (id, name, stage, product_pattern, module_pattern, source_type,
      product_id, product_family, governance_status, erp_ready, created_by_user_id, created_by_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Candidate', 0, ?, ?)`).bind(entityId, name, stage,
      selected?.name || before?.product_pattern || value(payload, "productPattern") || "*",
      before?.module_pattern || value(payload, "modulePattern") || "*", before?.source_type || value(payload, "sourceType"),
      selected?.id || before?.product_id || "", selected?.family || before?.product_family || "", user.id, user.displayName));
    if (before) {
      // One INSERT SELECT: copy a consistent set, without one binding/query per criterion.
      statements.push(d1.prepare(`INSERT INTO qc_template_items (id, template_id, sort_order, category, criterion, specification,
        result_type, options_json, min_value, max_value, unit, method_tool, check_frequency, is_required)
        SELECT ? || ':' || id, ?, sort_order, category, criterion, specification, result_type, options_json,
        min_value, max_value, unit, method_tool, check_frequency, is_required FROM qc_template_items WHERE template_id = ?`)
        .bind(entityId, entityId, templateId));
    }
    statements.push(d1.prepare("INSERT INTO qc_template_versions (template_id, source_template_id) VALUES (?, ?)").bind(entityId, before ? templateId : ""));
    if (before) statements.push(d1.prepare("UPDATE qc_templates SET catalog_item_id=?,layout_json=? WHERE id=?").bind(before.catalog_item_id || '',before.layout_json || '{}',entityId));
  } else if (action === "save-template-mapping") {
    if (JSON.parse(String(before?.layout_json || '{}')).partStageChange === true)
      throw new QcDefinitionError("نگاشت نسخهٔ قطعه از شناسنامهٔ آن خوانده می‌شود.");
    const selected = await product(value(payload, "productId"));
    const modulePattern = value(payload, "modulePattern");
    if (!modulePattern) throw new QcDefinitionError("محدوده ماژول الزامی است.");
    statements.push(d1.prepare("UPDATE qc_templates SET product_id = ?, product_family = ?, product_pattern = ?, module_pattern = ?, erp_ready = 0 WHERE id = ?")
      .bind(selected.id, selected.family, selected.name, modulePattern, templateId));
  } else if (action === "update-template") {
    const name = value(payload, "name"); const stage = value(payload, "stage");
    if (!name || !["incoming", "injection", "in_process", "final"].includes(stage)) throw new QcDefinitionError("نام و مرحله معتبر الزامی است.");
    // A mapped product remains authoritative, including its display pattern.
    const selected = before?.product_id ? await product(String(before.product_id)) : null;
    const sourceType = value(payload, "sourceType");
    const layout = JSON.parse(String(before?.layout_json || '{}'));
    const originalPartStage = qcPartStage(before?.stage, before?.source_type);
    const changed = stage !== before?.stage || sourceType !== before?.source_type;
    if (before?.catalog_item_id && ((changed && originalPartStage) || layout.partStageChange === true || value(payload, "expectedPartStage"))) {
      if (!originalPartStage || !qcPartStage(stage, sourceType) || !before.source_template_id
        || selected || layout.sourceKey || before.governance_status !== "Candidate") {
        throw new QcDefinitionError("تغییر گروه فقط برای نسخهٔ پیش‌نویسِ متصل به کالای دقیق وارداتی یا تزریقی مجاز است.");
      }
      if (value(payload, "expectedPartStage") !== originalPartStage) throw new QcDefinitionError(stageChangedMessage, 409);
      partStageGuarded = true;
      statements.push(d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM qc_templates
        WHERE id=? AND stage=? AND source_type=? AND layout_json=? AND governance_status='Candidate')
        THEN 1 ELSE json_extract('[]', '$..QC_PART_STAGE_CHANGED') END`).bind(templateId, before.stage, before.source_type, before.layout_json));
      if (changed) {
        const base = await d1.prepare("SELECT stage,source_type,layout_json FROM qc_templates WHERE id=? AND catalog_item_id=?")
          .bind(before.source_template_id,before.catalog_item_id).first<Row>();
        if (!base) throw new QcDefinitionError("نسخهٔ مبنا با شناسنامهٔ این قطعه مطابقت ندارد.",409);
        const baseLayout = JSON.parse(String(base.layout_json || '{}'));
        const {partStageChange: _partStageChange, ...sourceLayout} = layout;
        const changedFromBase = baseLayout.partStageChange === true || qcPartStage(base.stage, base.source_type) !== qcPartStage(stage, sourceType);
        statements.push(d1.prepare("UPDATE qc_templates SET layout_json=? WHERE id=?")
          .bind(JSON.stringify({...sourceLayout,partStageChange:changedFromBase || undefined}),templateId));
      }
    }
    statements.push(d1.prepare("UPDATE qc_templates SET name = ?, stage = ?, product_pattern = ?, module_pattern = ?, source_type = ?, erp_ready = 0 WHERE id = ?")
      .bind(name, stage, selected?.name || value(payload, "productPattern") || "*", value(payload, "modulePattern") || "*", sourceType, templateId));
  } else if (action === "set-template-active") {
    statements.push(d1.prepare("UPDATE qc_templates SET is_active = ? WHERE id = ?").bind(payload.isActive === true ? 1 : 0, templateId));
  } else if (action === "delete-template") {
    statements.push(d1.prepare("DELETE FROM qc_template_items WHERE template_id = ?").bind(templateId),
      d1.prepare("DELETE FROM qc_template_versions WHERE template_id = ?").bind(templateId),
      d1.prepare("DELETE FROM qc_templates WHERE id = ?").bind(templateId));
  } else if (action === "add-template-item" || action === "update-template-item") {
    const criterion = value(payload, "criterion"); const type = value(payload, "resultType") || "pass_fail";
    const number = (key: string) => payload[key] === "" || payload[key] == null ? null : Number(payload[key]);
    const min = number("minValue"); const max = number("maxValue");
    if (!criterion || !["pass_fail", "number", "text", "select"].includes(type)) throw new QcDefinitionError("عنوان و نوع معتبر مشخصه الزامی است.");
    if ((min !== null && !Number.isFinite(min)) || (max !== null && !Number.isFinite(max)) || (min !== null && max !== null && min > max)) throw new QcDefinitionError("حداقل و حداکثر مشخصه معتبر نیست.");
    const fields = [value(payload, "category"), criterion, value(payload, "specification"), type, min, max,
      value(payload, "unit"), value(payload, "methodTool"), value(payload, "checkFrequency"), payload.isRequired === false ? 0 : 1];
    if (action === "add-template-item") {
      entityId = `QCI-${crypto.randomUUID()}`;
      statements.push(d1.prepare(`INSERT INTO qc_template_items (id, template_id, sort_order, category, criterion, specification,
        result_type, min_value, max_value, unit, method_tool, check_frequency, is_required)
        VALUES (?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM qc_template_items WHERE template_id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(entityId, templateId, templateId, ...fields));
    } else {
      statements.push(d1.prepare(`UPDATE qc_template_items SET category = ?, criterion = ?, specification = ?, result_type = ?,
        min_value = ?, max_value = ?, unit = ?, method_tool = ?, check_frequency = ?, is_required = ? WHERE id = ?`).bind(...fields, entityId));
    }
  } else if (action === "delete-template-item") {
    statements.push(d1.prepare("DELETE FROM qc_template_items WHERE id = ?").bind(entityId));
  } else if (action === "approve-template") {
    const reference = value(payload, "sourceReference");
    if (!reference || reference.length > 1000) throw new QcDefinitionError("شماره سند مرجع، بازنگری و محل سند معتبر را وارد کنید.");
    if (before?.governance_status !== "Candidate" || !Number(before?.is_active)) throw new QcDefinitionError("فقط پیش‌نویس فعال قابل تأیید است.");
    const selected = before?.product_id ? await product(String(before.product_id)) : null;
    if (before?.stage === "in_process" && !selected) throw new QcDefinitionError("محصول دقیق قالب حین تولید را انتخاب کنید.");
    if (selected && selected.family !== before?.product_family) throw new QcDefinitionError("خانواده محصول تغییر کرده؛ ابتدا نگاشت را اصلاح کنید.");
    if (!selected && (!String(before?.product_pattern || "").trim() || before?.product_pattern === "*")) throw new QcDefinitionError("محدوده دقیق کالا یا محصول را طبق سند مشخص کنید؛ قالب عمومی قابل تأیید نیست.");
    const criteria = await d1.prepare("SELECT * FROM qc_template_items WHERE template_id = ?").bind(templateId).all<Row>();
    if (!criteria.results.length || criteria.results.some(row => !String(row.specification).trim()
      || !["pass_fail", "number", "text"].includes(String(row.result_type))
      || (row.result_type === "number" && row.min_value == null && row.max_value == null))) {
      throw new QcDefinitionError("مشخصه‌ها، استاندارد پذیرش و حدود عددی را طبق سند مرجع تکمیل کنید.");
    }
    const layout = JSON.parse(String(before.layout_json || '{}'));
    if (layout.partStageChange === true) {
      const currentStage = qcPartStage(before.stage, before.source_type);
      const review = value(payload, "partStageReview");
      if (!before.catalog_item_id || !before.source_template_id || layout.sourceKey || !currentStage
        || !review || value(payload, "expectedPartStage") !== currentStage) throw new QcDefinitionError(stageChangedMessage, 409);
      partStageGuarded = true;
      statements.push(d1.prepare(`WITH current AS (${qcPartStageVersionsSql()})
        SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM current WHERE id<>?)
        AND EXISTS (SELECT 1 FROM qc_templates base WHERE base.id=? AND base.catalog_item_id=?)
        AND EXISTS (SELECT 1 FROM qc_templates q WHERE q.id=? AND ${qcPartStageReviewSql('q')}=?)
        THEN 1 ELSE json_extract('[]', '$..QC_PART_STAGE_CHANGED') END`)
        .bind(before.catalog_item_id,before.source_template_id,before.source_template_id,before.catalog_item_id,templateId,review));
    } else if (before.catalog_item_id && before.source_template_id && qcPartStage(before.stage, before.source_type) && !layout.sourceKey) {
      partStageGuarded = true;
      statements.push(d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM qc_templates
        WHERE id=? AND stage=? AND source_type=? AND layout_json=? AND governance_status='Candidate')
        THEN 1 ELSE json_extract('[]', '$..QC_PART_STAGE_CHANGED') END`).bind(templateId,before.stage,before.source_type,before.layout_json));
    }
    statements.push(d1.prepare(`INSERT INTO qc_template_versions (template_id, source_reference, approved_by_user_id, approved_by_name, approved_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(template_id) DO UPDATE SET source_reference = excluded.source_reference,
      approved_by_user_id = excluded.approved_by_user_id, approved_by_name = excluded.approved_by_name, approved_at = excluded.approved_at`)
      .bind(templateId, reference, user.id, user.displayName));
    statements.push(d1.prepare("UPDATE qc_templates SET governance_status = ?, erp_ready = 1 WHERE id = ?").bind(OFFICIAL, templateId));
  } else throw new QcDefinitionError("عملیات تعریف QC شناخته نشد.");

  const auditBefore = item || before;
  try {
    await d1.batch([
      d1.prepare("INSERT INTO qc_definition_requests (request_id, user_id, action, payload_hash, entity_id) VALUES (?, ?, ?, ?, ?)")
        .bind(requestId, user.id, action, hash, entityId),
      ...statements,
      d1.prepare(`INSERT INTO audit_events (id, area, action, entity_type, entity_id, summary, before_data, after_data,
        created_by_user_id, created_by_name) VALUES (?, 'qc', ?, 'qc_definition', ?, ?, ?, ?, ?, ?)`)
        .bind(crypto.randomUUID(), action.replaceAll("-", "_"), entityId, `تعریف QC: ${action}`, JSON.stringify(auditBefore), JSON.stringify(body), user.id, user.displayName),
    ]);
  } catch (error) {
    const winner = await replay();
    if (winner) return winner;
    if (error instanceof Error && error.message.includes("QC_CATALOG_ALREADY_INSTALLED"))
      throw new QcDefinitionError("قالب‌های تطبیق کاتالوگ قبلاً ثبت شده‌اند؛ فهرست را تازه‌سازی کنید.",409);
    if (error instanceof Error && error.message.includes("QC_CATALOG_IDENTITY_CHANGED"))
      throw new QcDefinitionError("یکی از کدهای این تطبیق در کاتالوگ فعال پیدا نشد یا یکتا نیست؛ هیچ قالبی ثبت نشد.",409);
    if (error instanceof Error && error.message.includes("QC_CATALOG_TEMPLATE_CHANGED"))
      throw new QcDefinitionError("قالب جاری یکی از قطعات متوقف، چندگانه یا در گروه دیگری است؛ ابتدا تعریف آن را بازبینی کنید. هیچ قالبی ثبت نشد.",409);
    if (partStageGuarded && error instanceof Error && error.message.includes("QC_PART_STAGE_CHANGED")) throw new QcDefinitionError(stageChangedMessage, 409);
    if (error instanceof Error && error.message.includes("QC_DEFINITION_LOCKED")) throw new QcDefinitionError(lockedMessage, 409);
    if (error instanceof Error && error.message.includes("QC_APPROVAL_INCOMPLETE")) throw new QcDefinitionError("تعریف قالب هنگام تأیید کامل یا معتبر نبود؛ فهرست را تازه‌سازی و سند را دوباره تطبیق دهید.", 409);
    throw error;
  }
  return { entityId, replayed: false };
}
