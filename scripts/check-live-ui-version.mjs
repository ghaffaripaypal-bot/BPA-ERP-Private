import fs from "node:fs";

const args = process.argv.slice(2);
const baseArg = args.find((arg) => !arg.startsWith("--")) || "https://kavkanabadi.site";
const baseUrl = baseArg.replace(/\/$/, "");
const expectedArg = args.find((arg) => arg.startsWith("--expected-version="));
const expectedVersion = expectedArg ? expectedArg.split("=").slice(1).join("=") : JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const skipUiContracts = args.includes("--skip-ui-contracts");

async function fetchText(url) {
  const response = await fetch(url, { headers: { "cache-control": "no-cache" } });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return await response.text();
}

function assetUrl(path) {
  if (/^https?:\/\//.test(path)) return path;
  return `${baseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
}

function unique(values) {
  return [...new Set(values)];
}

const html = await fetchText(`${baseUrl}/`);
const assetPaths = unique([...html.matchAll(/(?:src|href)="([^"]+_next\/[^"]+)"/g)].map((match) => match[1]));
if (assetPaths.length === 0) throw new Error("No built assets were found on the public shell.");

const jsAssets = assetPaths.filter((path) => path.endsWith(".js"));
const cssAssets = assetPaths.filter((path) => path.endsWith(".css"));
const versionHits = [];
let cssText = "";

for (const path of jsAssets) {
  const url = assetUrl(path);
  const text = await fetchText(url);
  for (const match of text.matchAll(/0\.21\.[0-9]+/g)) versionHits.push({ version: match[0], url });
}
for (const path of cssAssets) {
  cssText += `\n/* ${path} */\n` + await fetchText(assetUrl(path));
}

const versions = unique(versionHits.map((hit) => hit.version));
const failures = [];
if (!versions.includes(expectedVersion)) {
  failures.push(`Expected version ${expectedVersion} but public assets expose ${versions.join(", ") || "no version"}.`);
}

if (!skipUiContracts) {
  const compactCss = cssText.replace(/\s+/g, "");
  const cssContracts = [
    ["mobile header grid areas", /grid-template-areas:"profiledatenotificationsmenu"/],
    ["profile grid area", /\.top-actions\{grid-area:profile/],
    ["notification grid area", /\.topbar>\.notification-center\{grid-area:notifications/],
    ["mobile nav grid", /\.mobile-nav\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/],
    ["mobile nav label wrapping", /\.mobile-nav[a-zA-Z0-9.#_>:\-\[\]=",()]*mobile-nav-label[a-zA-Z0-9.#_>:\-\[\]=",()]*white-space:normal!important/],
  ];
  for (const [label, pattern] of cssContracts) {
    if (!pattern.test(compactCss)) failures.push(`Missing CSS contract: ${label}.`);
  }
}

const report = {
  baseUrl,
  expectedVersion,
  discoveredVersions: versions,
  assetCount: assetPaths.length,
  jsAssets: jsAssets.length,
  cssAssets: cssAssets.length,
  checkedUiContracts: !skipUiContracts,
  ok: failures.length === 0,
  failures,
};
console.log(JSON.stringify(report, null, 2));
if (failures.length) process.exit(1);