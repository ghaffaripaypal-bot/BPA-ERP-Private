import { endSession } from "../../../../db/auth";

export async function POST(request: Request) {
  await endSession(request);
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return Response.json({ loggedOut: true }, { headers: { "Set-Cookie": `bpa_session=; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=0` } });
}
