import { getD1 } from "../../../../db";
import { apiJson, apiUser, options } from "../_lib";

export async function OPTIONS() { return options(); }
export async function GET(request: Request) {
  if (!await apiUser(request)) return apiJson({ error: "کلید API معتبر نیست." }, 401);
  const url = new URL(request.url);
  const formType = url.searchParams.get("formType") ?? "";
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? "";
  const clauses: string[] = [];
  const values: string[] = [];
  if (["production", "injection", "qc"].includes(formType)) { clauses.push("form_type = ?"); values.push(formType); }
  if (from) { clauses.push("work_date >= ?"); values.push(from); }
  if (to) { clauses.push("work_date <= ?"); values.push(to); }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const records = await getD1().prepare(`SELECT id, form_type as formType, plan_code as planCode,
    work_order_code as workOrderCode, product_name as productName, work_date as workDate, shift,
    module_name as moduleName, machine_code as machineCode, mold_code as moldCode,
    material_name as materialName, color_name as colorName, material_lot as materialLot,
    qc_stage as qcStage, planned_count as plannedCount, total_count as totalCount,
    accepted_count as acceptedCount, repaired_count as repairedCount, scrap_count as scrapCount,
    rejected_count as rejectedCount, result, inspection_details as inspectionDetails,
    notes, created_by_name as createdByName, created_at as createdAt
    FROM workflow_records ${where} ORDER BY created_at DESC LIMIT 1000`).bind(...values).all();
  return apiJson({ data: records.results, count: records.results.length });
}
