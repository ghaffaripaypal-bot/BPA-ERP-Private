import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
const source = readFileSync(new URL("../app/data/factory-source-data.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { isAssemblyPersonnel, authoritativePersonnel } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
test("assembly selection retains source assembly identities with generic titles and includes packing and supervisors", () => {
  const person = { fullName: "زهرا منصوری", department: "کلین روم", jobTitle: "اپراتور", isActive: 1 };
  assert.equal(isAssemblyPersonnel(person), true);
  assert.equal(isAssemblyPersonnel({ ...person, fullName: "یزدان شش یکانی", jobTitle: "سرپرست تولید" }), true);
  assert.equal(isAssemblyPersonnel({ ...person, fullName: "آمنه دانشی کهن", jobTitle: "بسته‌بندی" }), true);
  for (const row of authoritativePersonnel.filter(row => /مونتاژ|بسته بندی|سرپرست تولید/.test(row.jobTitle))) {
    assert.equal(isAssemblyPersonnel({ ...person, fullName: row.fullName, jobTitle: row.jobTitle, department: row.workplace }), true);
  }
});
test("assembly selection excludes inactive and explicitly reassigned non-assembly staff without inventing identities", () => {
  const person = { fullName: "زهرا منصوری", department: "مونتاژ", jobTitle: "مونتاژکار", isActive: 1 };
  assert.equal(isAssemblyPersonnel({ ...person, isActive: 0 }), false);
  for (const jobTitle of ["انباردار", "تزریق کار", "کنترل کیفیت", "کارمند اداری", "خدمات"]) assert.equal(isAssemblyPersonnel({ ...person, jobTitle }), false);
  assert.equal(isAssemblyPersonnel({ ...person, fullName: "نام فاقد مرجع", department: "کلین روم", jobTitle: "اپراتور" }), false);
});
