import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const origin = process.env.BPA_DEPLOY_ORIGIN || "https://kavkanabadi.site";
const identity = process.env.BPA_DEPLOY_IDENTITY || "ghavamzadeh";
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

const warehouseId = process.env.BPA_DEPLOY_WAREHOUSE || "WHS-WH-RAW";

const encoded = (await readFile(resolve("output/cloudflare-direct-deploy.json.gz"))).toString("base64");
const chunkSize = 350_000;
const chunks = Array.from({ length: Math.ceil(encoded.length / chunkSize) }, (_, index) => encoded.slice(index * chunkSize, (index + 1) * chunkSize));
const batchId = `BPADEPLOY-${Date.now()}`;

for (const [index, notes] of chunks.entries()) {
  const response = await fetch(`${origin}/api/purchase-requests`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({
      action: "create",
      subject: `__${batchId}__${String(index).padStart(3, "0")}__${String(chunks.length).padStart(3, "0")}`,
      warehouseId,
      priority: "normal",
      items: [{ itemName: "بسته موقت انتشار", quantity: 1, unit: "عدد", description: "رکورد موقت؛ حذف خودکار پس از انتشار" }],
      notes,
    }),
  });
  if (!response.ok) throw new Error(`Staging chunk ${index + 1} failed (${response.status}): ${await response.text()}`);
}

console.log(JSON.stringify({ batchId, chunkCount: chunks.length, encodedBytes: encoded.length }));
