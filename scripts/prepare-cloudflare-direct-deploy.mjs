import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { extname, relative, resolve, sep } from "node:path";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";

const workspace = resolve(import.meta.dirname, "..");
const assetRoot = resolve(workspace, "dist/client");
const moduleRoot = resolve(workspace, ".wrangler-upload-fixed");
const outputPath = resolve(workspace, "output/cloudflare-direct-deploy.json.gz");

async function filesBelow(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) result.push(...await filesBelow(path));
    else if (entry.isFile()) result.push(path);
  }
  return result;
}

function webPath(root, path) {
  return relative(root, path).split(sep).join("/");
}

function assetType(path) {
  return ({
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
  })[extname(path).toLowerCase()] || "application/octet-stream";
}

const manifest = {};
const assets = {};
for (const path of await filesBelow(assetRoot)) {
  const content = await readFile(path);
  const extension = extname(path).slice(1);
  const hash = createHash("sha256").update(content.toString("base64") + extension).digest("hex").slice(0, 32);
  manifest[`/${webPath(assetRoot, path)}`] = { hash, size: content.length };
  assets[hash] = { contentBase64: content.toString("base64"), contentType: assetType(path) };
}

const modules = [];
for (const path of await filesBelow(moduleRoot)) {
  if (extname(path).toLowerCase() !== ".js") continue;
  modules.push({
    name: webPath(moduleRoot, path),
    contentBase64: (await readFile(path)).toString("base64"),
    contentType: "application/javascript+module",
  });
}

const payload = {
  scriptName: "bpa-erp",
  compatibilityDate: "2026-08-12",
  compatibilityFlags: ["nodejs_compat"],
  manifest,
  assets,
  modules,
};

await mkdir(resolve(workspace, "output"), { recursive: true });
await writeFile(outputPath, gzipSync(Buffer.from(JSON.stringify(payload)), { level: 9 }));
const size = (await readFile(outputPath)).length;
console.log(JSON.stringify({ outputPath, compressedBytes: size, assets: Object.keys(assets).length, modules: modules.length }));
