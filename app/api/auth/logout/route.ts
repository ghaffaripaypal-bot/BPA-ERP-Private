import { endSession } from "../../../../db/auth";
import {browserSessionCookie} from "../../../../db/session-management.mjs";

export async function POST(request: Request) {
  await endSession(request);
  return Response.json({ loggedOut: true }, { headers: { "Set-Cookie": browserSessionCookie(request,""), "Cache-Control":"private, no-store" } });
}
