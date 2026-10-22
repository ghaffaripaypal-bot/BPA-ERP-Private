import {canReadMonthlyPlan} from "../../../lib/monthly-plan-policy.mjs";
import { getD1 } from "../../../../db";
import { apiJson, apiUser, options } from "../_lib";

export async function OPTIONS() { return options(); }
export async function GET(request: Request) {
  const user=await apiUser(request);
  if (!user) return apiJson({ error: "کلید API معتبر نیست." }, 401);
  if (!canReadMonthlyPlan(user)) return apiJson({error:"دسترسی برنامه ماهانه فعال نیست."},403);
  const plans = await getD1().prepare(`SELECT id, plan_code as planCode, plan_batch_code as planBatchCode, plan_month as planMonth,
    product_name as productName, target_count as targetCount, start_date as startDate, due_date as dueDate,
    lot_number as lotNumber, priority, status, notes, created_by_name as createdByName, created_at as createdAt
    FROM production_plans ORDER BY created_at DESC LIMIT 500`).all();
  return apiJson({ data: plans.results, count: plans.results.length });
}
