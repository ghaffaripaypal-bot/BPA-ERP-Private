import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
const source = readFileSync(new URL("../app/data/factory-source-data.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { isAssemblyPersonnel } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
const {authoritativePersonnel,personnelAssemblyEligible}=await import('../db/personnel-source.mjs');
const select=person=>isAssemblyPersonnel({...person,assemblyEligible:personnelAssemblyEligible(person)});

test("assembly selection retains source assembly identities with generic titles and includes packing and supervisors", () => {
  const person = { fullName: "زهرا منصوری", department: "کلین روم", jobTitle: "اپراتور", isActive: 1 };
  assert.equal(select(person), true);
  assert.equal(select({ ...person, fullName: "یزدان شش یکانی", jobTitle: "سرپرست تولید" }), true);
  assert.equal(select({ ...person, fullName: "آمنه دانشی کهن", jobTitle: "بسته‌بندی" }), true);
  for (const row of authoritativePersonnel.filter(row => /مونتاژ|بسته بندی|سرپرست تولید/.test(row.jobTitle))) {
    assert.equal(select({ ...person, fullName: row.fullName, jobTitle: row.jobTitle, department: row.workplace }), true);
  }
});
test("assembly selection excludes inactive and explicitly reassigned non-assembly staff without inventing identities", () => {
  const person = { fullName: "زهرا منصوری", department: "مونتاژ", jobTitle: "مونتاژکار", isActive: 1 };
  assert.equal(select({ ...person, isActive: 0 }), false);
  for (const jobTitle of ["انباردار", "تزریق کار", "کنترل کیفیت", "کارمند اداری", "خدمات"]) assert.equal(select({ ...person, jobTitle }), false);
  assert.equal(select({ ...person, fullName: "نام فاقد مرجع", department: "کلین روم", jobTitle: "اپراتور" }), false);
});

test('client generic-title fallback requires explicit server eligibility',()=>{assert.equal(isAssemblyPersonnel({fullName:'زهرا منصوری',department:'کلین روم',jobTitle:'اپراتور',isActive:1}),false);});
