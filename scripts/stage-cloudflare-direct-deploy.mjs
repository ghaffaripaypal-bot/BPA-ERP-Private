import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const origin = process.env.BPA_DEPLOY_ORIGIN || "https://kavkanabadi.site";
const identity = process.env.BPA_DEPLOY_IDENTITY || "milad.zamani";
const pin = process.env.BPA_DEPLOY_PIN;
if (!pin) throw new Error("BPA_DEPLOY_PIN is required");

const login = await fetch(`${origin}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ identity, pin }),
});
if (!login.ok) throw new Error(`Login failed (${login.status})`);
const cookie = login.headers.get("set-cookie")?.split(";")[0];
if (!cookie) throw new Error("Login cookie was not returned");

const profileResponse = await fetch(`${origin}/api/profile`, { headers: { Cookie: cookie } });
if (!profileResponse.ok) throw new Error(`Profile read failed (${profileResponse.status})`);
const profile = await profileResponse.json();

const payload = await readFile(resolve("output/cloudflare-direct-deploy.json.gz"));
const upload = await fetch(`${origin}/api/profile`, {
  method: "PATCH",
  headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify({ avatarData: `data:image/png;base64,${payload.toString("base64")}` }),
});
if (!upload.ok) throw new Error(`Private staging upload failed (${upload.status}): ${await upload.text()}`);
const uploaded = await upload.json();

console.log(JSON.stringify({
  userId: profile.user.id,
  previousAvatarKey: profile.user.avatarKey || "",
  stagedKey: uploaded.user.avatarKey,
  compressedBytes: payload.length,
}));
