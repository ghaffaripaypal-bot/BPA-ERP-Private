// Generates reviewable SQL only. Never connects to a database or runs on deployment.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import ts from "typescript";
const root = new URL("../", import.meta.url);
let source = await readFile(new URL("db/qc-seeds.ts", root), "utf8");
source = source.replace('import incomingSeedData from "../app/api/qc-inspections/incoming-seeds.generated.json";',
  `const incomingSeedData = ${await readFile(new URL("app/api/qc-inspections/incoming-seeds.generated.json", root), "utf8")};`);
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { seeds } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
const quote = value => value == null ? "NULL" : typeof value === "number" ? String(value) : `'${String(value).replaceAll("'", "''")}'`;
const sql = ["-- Historical candidates only. Review source documents before any approval.",
  "-- Apply all schema migrations first. Empty installations only; execute as ONE transaction.",
  "CREATE TABLE qc_bootstrap_empty_guard (n INTEGER CHECK (n = 0));",
  "INSERT INTO qc_bootstrap_empty_guard SELECT COUNT(*) FROM qc_templates;"];
for (const template of seeds) {
  sql.push(`INSERT INTO qc_templates (id, name, stage, product_pattern, module_pattern, source_type, governance_status, erp_ready) VALUES (${[template.id, template.name, template.stage, template.productPattern, template.modulePattern || "*", template.sourceType, "Candidate", 0].map(quote).join(",")});`);
  template.items.forEach(([category, criterion, specification, resultType, min, max, unit, method = "", frequency = ""], index) => {
    sql.push(`INSERT INTO qc_template_items (id, template_id, sort_order, category, criterion, specification, result_type, min_value, max_value, unit, method_tool, check_frequency) VALUES (${[`${template.id}-${index + 1}`, template.id, index + 1, category, criterion, specification, resultType, min, max, unit, method, frequency].map(quote).join(",")});`);
  });
}
sql.push("DROP TABLE qc_bootstrap_empty_guard;");
await mkdir(new URL("output/", root), { recursive: true });
await writeFile(new URL("output/qc-bootstrap-candidates.sql", root), sql.join("\n") + "\n");
console.log(`Generated ${seeds.length} candidate templates in output/qc-bootstrap-candidates.sql; no database changed.`);
