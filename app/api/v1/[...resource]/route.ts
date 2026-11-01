import { phase1Request } from "../_phase1";

export const dynamic = "force-dynamic";
export const GET = phase1Request;
// These handlers only reject and audit unsupported methods. They never mutate.
export const HEAD = phase1Request;
export const POST = phase1Request;
export const PUT = phase1Request;
export const PATCH = phase1Request;
export const DELETE = phase1Request;
export const OPTIONS = phase1Request;
