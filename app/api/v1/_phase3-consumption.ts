import type { Resource } from "./_phase1";
import { phase2Resources } from "./_phase2-resources";
import { bomSource, manager, sourceRows, stockSource } from "./_report-sources";
import { managesWarehouses } from "./_source-policy";
import { el009VarianceAmount } from '../../lib/el009-variance-policy.mjs';
import { packagingStandardApplies } from '../../lib/consumption-variance-actuals.mjs';

function perUnit(value: unknown, unit: string) {
  const text = String(value ?? "").replace(/[۰-۹٠-٩]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".includes(digit) ? "۰۱۲۳۴۵۶۷۸۹".indexOf(digit) : "٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/٫/g, ".").trim();
  const match = /^(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?(?:\s+(عدد|گرم|کیلوگرم|رول|بسته|g|kg|cc))?$/i.exec(text);
  if (!match || (match[3] && match[3] !== unit)) return null;
  const result = Number(match[1]) / (match[2] ? Number(match[2]) : 1);
  return result > 0 && Number.isFinite(result) ? result : null;
}
const rounded = (value: number) => Math.round(value * 1000) / 1000;

export const consumptionReport: Resource = {
  scope: "reports:read", views: ["reports", "consumption-variance"],
  sources: [phase2Resources["production-orders"], phase2Resources["workflow-records"], phase2Resources["packaging-batches"], stockSource, bomSource],
  allow: (user) => manager(user) || /سرپرست تولید|کمک.?سرپرست تولید|سرپرست انبارها/.test(user.roleTitle),
  filters: { orderId: "order_id" }, requiredParams: ["orderId"],
  fields: ["id", "order_id", "bom_line_id", "section", "item_name", "item_code", "quantity", "unit", "product_name", "bom_revision_id", "notes", "catalog_item_id", "catalog_code", "catalog_unit", "el009_policy", "el009_line_policy", "el009_cutover", "assembly_basis", "packaging_basis", "assembly_basis_min_created", "assembly_basis_max_created", "assembly_basis_missing_created", "packaging_basis_min_created", "packaging_basis_max_created", "packaging_basis_missing_created", "assembly_count", "assembly_visible", "assembly_actual", "assembly_min_unit", "assembly_max_unit", "assembly_min_created", "assembly_max_created", "assembly_missing_created", "packaging_count", "packaging_visible", "packaging_actual", "packaging_min_unit", "packaging_max_unit", "packaging_min_created", "packaging_max_created", "packaging_missing_created"],
  table: (user, values, url) => {
    const orders = sourceRows(phase2Resources["production-orders"], ["id", "order_code", "product_name", "bom_revision_id"], user, values);
    const workflows = sourceRows(phase2Resources["workflow-records"], ["id", "form_type", "work_order_code", "bom_revision_id", "accepted_count", "repaired_count", "result", "created_at"], user, values);
    const inSegment = "(s.unchanged OR w.bom_revision_id=s.revision_id OR (s.accepts_legacy AND COALESCE(w.bom_revision_id,'')=''))";
    const batches = sourceRows(phase2Resources["packaging-batches"], ["id", "source_workflow_record_id", "bom_revision_id", "packed_qty", "created_at"], user, values);
    const stock = sourceRows(stockSource, ["id"], user, values);
    const assemblyVisible = managesWarehouses(user) ? "1 = 1" : "EXISTS (SELECT 1 FROM visible_stock s WHERE s.id = l.inventory_item_id)";
    const packingVisible = managesWarehouses(user) ? "1 = 1" : "EXISTS (SELECT 1 FROM visible_stock s WHERE s.id = c.inventory_item_id)";
    values.push(url.searchParams.get("orderId"));
    return `(WITH orders AS (${orders}), workflows AS (SELECT * FROM (${workflows}) WHERE COALESCE(result,'')<>'cancelled'), batches AS (${batches}), visible_stock AS (${stock}),
      assembly AS (SELECT a.production_order_id, l.bom_line_id, COUNT(*) AS all_count,
        SUM(CASE WHEN ${assemblyVisible} THEN 1 ELSE 0 END) AS visible_count,
        SUM(CASE WHEN ${assemblyVisible} THEN a.quantity END) AS actual_qty,
        MIN(CASE WHEN ${assemblyVisible} THEN a.unit END) AS min_unit,
        MAX(CASE WHEN ${assemblyVisible} THEN a.unit END) AS max_unit,
        MIN(CASE WHEN ${assemblyVisible} THEN a.created_at END) AS min_created,MAX(CASE WHEN ${assemblyVisible} THEN a.created_at END) AS max_created,
        SUM(CASE WHEN ${assemblyVisible} AND (a.created_at IS NULL OR a.created_at='') THEN 1 ELSE 0 END) AS missing_created
        FROM assembly_consumptions a JOIN cleanroom_material_request_lines l ON l.id = a.request_line_id
        GROUP BY a.production_order_id, l.bom_line_id),
      packing AS (SELECT w.work_order_code, c.bom_line_id, COUNT(*) AS all_count,
        SUM(CASE WHEN ${packingVisible} THEN 1 ELSE 0 END) AS visible_count,
        SUM(CASE WHEN ${packingVisible} THEN c.quantity END) AS actual_qty,
        MIN(CASE WHEN ${packingVisible} THEN c.unit END) AS min_unit,
        MAX(CASE WHEN ${packingVisible} THEN c.unit END) AS max_unit,
        MIN(CASE WHEN ${packingVisible} THEN c.created_at END) AS min_created,MAX(CASE WHEN ${packingVisible} THEN c.created_at END) AS max_created,
        SUM(CASE WHEN ${packingVisible} AND (c.created_at IS NULL OR c.created_at='') THEN 1 ELSE 0 END) AS missing_created
        FROM packaging_consumptions c JOIN batches b ON b.id = c.packaging_batch_id
        JOIN workflows w ON w.id = b.source_workflow_record_id GROUP BY w.work_order_code, c.bom_line_id)
      SELECT o.id || ':' || l.id AS id, o.id AS order_id, l.id AS bom_line_id, l.section, l.item_name, l.item_code, l.quantity, l.unit,
        o.product_name,l.bom_revision_id,l.notes,l.catalog_item_id,ic.code AS catalog_code,ic.base_unit AS catalog_unit,op.policy AS el009_policy,lp.policy AS el009_line_policy,cut.applied_at AS el009_cutover,
        (SELECT COALESCE(SUM(w.accepted_count + w.repaired_count),0) FROM workflows w WHERE w.form_type = 'production' AND w.work_order_code IN(o.order_code,o.id) AND ${inSegment}) AS assembly_basis,
        (SELECT COALESCE(SUM(b.packed_qty),0) FROM batches b JOIN workflows w ON w.id = b.source_workflow_record_id WHERE w.work_order_code IN(o.order_code,o.id) AND ${inSegment} AND ${packagingStandardApplies('b','l')}) AS packaging_basis,
        (SELECT MIN(w.created_at) FROM workflows w WHERE w.form_type='production' AND w.work_order_code IN(o.order_code,o.id) AND ${inSegment} AND w.accepted_count+w.repaired_count>0) AS assembly_basis_min_created,
        (SELECT MAX(w.created_at) FROM workflows w WHERE w.form_type='production' AND w.work_order_code IN(o.order_code,o.id) AND ${inSegment} AND w.accepted_count+w.repaired_count>0) AS assembly_basis_max_created,
        (SELECT COUNT(*) FROM workflows w WHERE w.form_type='production' AND w.work_order_code IN(o.order_code,o.id) AND ${inSegment} AND w.accepted_count+w.repaired_count>0 AND (w.created_at IS NULL OR w.created_at='')) AS assembly_basis_missing_created,
        (SELECT MIN(b.created_at) FROM batches b JOIN workflows w ON w.id=b.source_workflow_record_id WHERE w.work_order_code IN(o.order_code,o.id) AND ${inSegment} AND b.packed_qty>0) AS packaging_basis_min_created,
        (SELECT MAX(b.created_at) FROM batches b JOIN workflows w ON w.id=b.source_workflow_record_id WHERE w.work_order_code IN(o.order_code,o.id) AND ${inSegment} AND b.packed_qty>0) AS packaging_basis_max_created,
        (SELECT COUNT(*) FROM batches b JOIN workflows w ON w.id=b.source_workflow_record_id WHERE w.work_order_code IN(o.order_code,o.id) AND ${inSegment} AND b.packed_qty>0 AND (b.created_at IS NULL OR b.created_at='')) AS packaging_basis_missing_created,
        COALESCE(a.all_count,0) AS assembly_count, COALESCE(a.visible_count,0) AS assembly_visible, a.actual_qty AS assembly_actual, a.min_unit AS assembly_min_unit, a.max_unit AS assembly_max_unit,a.min_created AS assembly_min_created,a.max_created AS assembly_max_created,COALESCE(a.missing_created,0) AS assembly_missing_created,
        COALESCE(p.all_count,0) AS packaging_count, COALESCE(p.visible_count,0) AS packaging_visible, p.actual_qty AS packaging_actual, p.min_unit AS packaging_min_unit, p.max_unit AS packaging_max_unit,p.min_created AS packaging_min_created,p.max_created AS packaging_max_created,COALESCE(p.missing_created,0) AS packaging_missing_created
      FROM orders o JOIN bom_order_revision_segments s ON s.order_id=o.id JOIN bom_lines l ON l.bom_revision_id=s.revision_id
      LEFT JOIN inventory_catalog ic ON ic.id=l.catalog_item_id LEFT JOIN el009_order_policy op ON op.order_id=o.id LEFT JOIN el009_line_policy lp ON lp.line_id=l.id LEFT JOIN el009_policy_cutover cut ON cut.id='owner-500-v1'
      LEFT JOIN assembly a ON a.production_order_id = o.id AND a.bom_line_id = l.id
      LEFT JOIN packing p ON p.work_order_code = o.order_code AND p.bom_line_id = l.id WHERE o.id = ?)`;
  },
  project: (row) => {
    const text = `${row.section} ${row.itemName}`;
    const stage = /بسته.?بندی|لیبل|جعبه|کارتن|تایوک|Tyvek|پاکت/i.test(text) ? "packaging" : /مواد اولیه|تزریق|پلیمر|گرانول|مستربچ|پیگمنت|مصرفی/i.test(text) ? "excluded" : "assembly";
    const isEl009=String(row.catalogCode||'').toUpperCase()==='EL009'||String(row.itemCode||'').toUpperCase()==='EL009';
    const unit = String((isEl009?row.catalogUnit:row.unit) ?? "");
    // Public row keys are camelCase, not the internal SQL aliases.
    const basis = stage === "packaging" ? Number(row.packagingBasis) : Number(row.assemblyBasis);
    const count = stage === "packaging" ? Number(row.packagingCount) : Number(row.assemblyCount);
    const visible = stage === "packaging" ? Number(row.packagingVisible) : Number(row.assemblyVisible);
    const minUnit = stage === "packaging" ? row.packagingMinUnit : row.assemblyMinUnit;
    const maxUnit = stage === "packaging" ? row.packagingMaxUnit : row.assemblyMaxUnit;
    const minCreated=stage==='packaging'?row.packagingMinCreated:row.assemblyMinCreated,maxCreated=stage==='packaging'?row.packagingMaxCreated:row.assemblyMaxCreated,missingCreated=Number(stage==='packaging'?row.packagingMissingCreated:row.assemblyMissingCreated);
    const basisMin=stage==='packaging'?row.packagingBasisMinCreated:row.assemblyBasisMinCreated,basisMax=stage==='packaging'?row.packagingBasisMaxCreated:row.assemblyBasisMaxCreated,basisMissing=Number(stage==='packaging'?row.packagingBasisMissingCreated:row.assemblyBasisMissingCreated);
    const activity=[...(count?[{created_at:minCreated},{created_at:maxCreated},...(missingCreated?[{created_at:''}]:[])]:[]),...(basis>0?[{created_at:basisMin},{created_at:basisMax},...(basisMissing?[{created_at:''}]:[])]:[])];
    const checked=isEl009&&count===visible&&row.catalogCode==='EL009'&&row.catalogItemId&&row.catalogUnit?el009VarianceAmount({line:{id:row.bomLineId,bomRevisionId:row.bomRevisionId,productName:row.productName,catalogItemId:row.catalogItemId,quantity:row.quantity,unit:row.unit,notes:row.notes,el009LinePolicy:row.el009LinePolicy},catalog:{id:row.catalogItemId,code:row.catalogCode,baseUnit:row.catalogUnit},policy:row.el009Policy,cutover:row.el009Cutover,activity}):null;
    const perUnitQty=isEl009?(checked?.valid?checked.amount:null):perUnit(row.quantity,unit);
    let status = stage === "excluded" ? "excluded" : count !== visible ? "incomplete_scope" : perUnitQty === null ? "unconfigured" : !unit ? "missing_unit" : !Number.isFinite(basis) || basis < 0 ? "invalid_basis" : !basis ? "no_basis" : !count ? "missing_actual" : minUnit !== unit || maxUnit !== unit ? "unit_mismatch" : "known";
    const standardQty = perUnitQty !== null && unit && Number.isFinite(basis) && basis > 0 && stage !== "excluded" ? rounded(perUnitQty * basis) : null;
    const actual = stage === "packaging" ? row.packagingActual : row.assemblyActual;
    const actualQty = status === "known" && typeof actual === "number" ? rounded(actual) : null;
    const varianceQty = standardQty !== null && actualQty !== null ? rounded(actualQty - standardQty) : null;
    if (status === "known") status = varianceQty! > 0.0001 ? "over" : varianceQty! < -0.0001 ? "under" : "balanced";
    return { id: row.id, orderId: row.orderId, bomLineId: row.bomLineId, stage, itemName: row.itemName, itemCode: row.itemCode, unit, bomQuantity: perUnitQty === null ? null : row.quantity,
      perUnitQty, basisQty: stage === "excluded" || !Number.isFinite(basis) ? null : basis, standardQty, actualQty, varianceQty,
      variancePercent: varianceQty !== null && standardQty! > 0 ? Math.round(varianceQty / standardQty! * 1000) / 10 : null, status,...(isEl009&&perUnitQty===null?{reason:'مبنای لیبل برای این سند یا دورهٔ مصرف قابل اثبات نیست.'}:{}) };
  },
};
