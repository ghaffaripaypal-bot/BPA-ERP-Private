import fs from "node:fs";

const args = process.argv.slice(2);
const baseArgs = args.filter((arg) => !arg.startsWith("--"));
const baseUrls = (baseArgs.length ? baseArgs : ["https://erp.evotecmed.com"]).map((base) => base.replace(/\/$/, ""));
const expectedArg = args.find((arg) => arg.startsWith("--expected-version="));
const expectedVersion = expectedArg ? expectedArg.split("=").slice(1).join("=") : JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const skipUiContracts = args.includes("--skip-ui-contracts");

async function fetchText(url) {
  const response = await fetch(url, { headers: { "cache-control": "no-cache" } });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return await response.text();
}

function assetUrl(baseUrl, path) {
  if (/^https?:\/\//.test(path)) return path;
  return `${baseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
}

function unique(values) {
  return [...new Set(values)];
}

async function checkBase(baseUrl) {
  const html = await fetchText(`${baseUrl}/`);
  const assetPaths = unique([...html.matchAll(/(?:src|href)="([^"]+_next\/[^"]+)"/g)].map((match) => match[1]));
  if (assetPaths.length === 0) throw new Error("No built assets were found on the public shell.");

  const jsAssets = assetPaths.filter((path) => path.endsWith(".js"));
  const cssAssets = assetPaths.filter((path) => path.endsWith(".css"));
  const versionHits = [];
  let cssText = "";

  for (const path of jsAssets) {
    const url = assetUrl(baseUrl, path);
    const text = await fetchText(url);
    for (const match of text.matchAll(/0\.[0-9]+\.[0-9]+/g)) versionHits.push({ version: match[0], url });
  }
  for (const path of cssAssets) {
    cssText += `\n/* ${path} */\n` + await fetchText(assetUrl(baseUrl, path));
  }

  const versions = unique(versionHits.map((hit) => hit.version));
  // Only the app's own version family is judged, so a bundled dependency such as
  // 0.25.1 cannot confuse the check. 0.90.30 shipped with the server on 0.90.30 and
  // this banner constant still on 0.90.29, and a loose "expected appears somewhere"
  // rule would have passed if both numbers were present.
  const family = String(expectedVersion).replace(/^(\d+\.\d+)\..*$/, "$1");
  const appVersions = versions.filter((version) => version.startsWith(family + "."));
  const unexpected = appVersions.filter((version) => version !== expectedVersion);
  const failures = [];
  if (!appVersions.includes(expectedVersion)) {
    failures.push(`Expected version ${expectedVersion} but public assets expose ${appVersions.join(", ") || "no version"}.`);
  } else if (unexpected.length) {
    failures.push(`Public assets expose more than one application version: ${appVersions.join(", ")}; expected only ${expectedVersion}.`);
  }

  if (!skipUiContracts) {
    const compactCss = cssText.replace(/\s+/g, "");
    const cssContracts = [
      ["mobile header grid areas", /grid-template-areas:"profiledatenotificationsmenu"/],
      ["profile grid area", /\.top-actions\{[^}]*grid-area:profile/],
      ["notification grid area", /\.topbar>\.notification-center\{[^}]*grid-area:notifications/],
      ["mobile nav grid", /\.mobile-nav\{(?=[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\))(?=[^}]*display:grid)[^}]*\}/],
      ["mobile nav label wrapping", /\.mobile-nav[^{}]*mobile-nav-label\{[^}]*white-space:normal!important/],
    ];
    for (const [label, pattern] of cssContracts) {
      if (!pattern.test(compactCss)) failures.push(`Missing CSS contract: ${label}.`);
    }
  }

  return {
    baseUrl,
    expectedVersion,
    discoveredVersions: appVersions,
    assetCount: assetPaths.length,
    jsAssets: jsAssets.length,
    cssAssets: cssAssets.length,
    checkedUiContracts: !skipUiContracts,
    ok: failures.length === 0,
    failures,
  };
}

const reports = [];
for (const baseUrl of baseUrls) {
  try {
    reports.push(await checkBase(baseUrl));
  } catch (error) {
    reports.push({ baseUrl, expectedVersion, ok: false, failures: [error instanceof Error ? error.message : String(error)] });
  }
}
const ok = reports.every((report) => report.ok);
console.log(JSON.stringify({ expectedVersion, ok, reports }, null, 2));
if (!ok) process.exit(1);
