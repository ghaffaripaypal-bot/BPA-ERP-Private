import { getSessionUser } from "../../../../db/auth";
import { RUNTIME_SCHEMA_MISSING, runtimeSchemaErrorMessage } from "../../../../db/runtime-schema";

export async function GET(request: Request) {
  try {
    const user = await getSessionUser(request);
    if (!user) return Response.json({ user: null }, { status: 401 });
    return Response.json({ user });
  } catch (error) {
    const schemaMessage = runtimeSchemaErrorMessage(error, "دریافت نشست انجام نشد.");
    return Response.json(
      { error: schemaMessage },
      { status: schemaMessage.startsWith(RUNTIME_SCHEMA_MISSING) ? 503 : 500 },
    );
  }
}
