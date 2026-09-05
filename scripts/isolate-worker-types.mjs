import { readFileSync, writeFileSync } from "node:fs";
const path = new URL("../worker-configuration.d.ts", import.meta.url);
const source = readFileSync(path, "utf8");
// Keep Worker HTMLRewriter types out of the browser DOM namespace.
const exports = "export { D1Database, D1PreparedStatement, R2Bucket, R2Object, Fetcher, ExecutionContext, ScheduledController, Env };";
if (!source.startsWith(exports)) writeFileSync(path, `${exports}\n${source.replace(/^export \{\};\s*/, "")}`);
