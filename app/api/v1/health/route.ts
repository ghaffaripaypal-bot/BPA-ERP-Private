import { apiJson, apiUser, options } from "../_lib";

export async function OPTIONS() { return options(); }
export async function GET(request: Request) {
  if (!await apiUser(request)) return apiJson({ error: "کلید API معتبر نیست." }, 401);
  return apiJson({ status: "ok", service: "BPA ERP API", version: "v1", timestamp: new Date().toISOString() });
}
