import { authenticateApiRequest } from "../../../db/auth";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

export async function apiUser(request: Request) {
  const user = await authenticateApiRequest(request);
  if (!user) return null;
  return user;
}

export function apiJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: corsHeaders });
}

export function options() { return new Response(null, { status: 204, headers: corsHeaders }); }
