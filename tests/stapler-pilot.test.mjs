import test from "node:test";
import assert from "node:assert/strict";
import { STAPLER_PRODUCT, STAPLER_STAGES, STAPLER_WIP_ITEMS, stageById, stageOutputCode } from "../app/lib/stapler-pilot.mjs";

test("Stapler 60P route preserves the approved multi-stage and reusable-item rules", () => {
  assert.equal(STAPLER_PRODUCT.code, "STP-60P");
  assert.equal(STAPLER_STAGES.filter(stage => !stage.id.startsWith("record-only-")).length, 13);
  assert.deepEqual(STAPLER_STAGES.map((stage) => stage.order), [...STAPLER_STAGES.map((stage) => stage.order)].sort((a, b) => a - b));
  const holder = stageById("holder-final");
  const holderFire = stageById("holder-fire");
  const performance = stageById("performance-test");
  assert.equal(holder.inputs.find((line) => line.name.includes("هولدر کارتریج"))?.kind, "reusable");
  assert.equal(holder.inputs.find((line) => line.name.includes("هولدر کارتریج"))?.quantity, 0);
  assert.equal(holderFire.inputs.find((line) => line.name.includes("هولدر کارتریج"))?.kind, "reusable");
  assert.equal(holderFire.inputs.find((line) => line.name.includes("هولدر کارتریج"))?.quantity, 0);
  assert.equal(performance.qualityOnly, true);
  assert.equal(performance.inputs[0].kind, "reusable");
  assert.equal(performance.inputs[0].quantity, 0);
  assert.equal(stageOutputCode("ربات پوشر"), "WIP-STP-PUSHER");
  assert.equal(stageOutputCode("استپلر60P"), "60P");
  assert.equal(new Set(STAPLER_WIP_ITEMS.map(([code]) => code)).size, STAPLER_WIP_ITEMS.length);
});

test("Stapler packaging holds the selected authentic-label variant as an explicit input", () => {
  const packaging = stageById("packaging");
  assert.equal(packaging.output, "استپلر60P");
  assert.equal(packaging.inputs.find((line) => line.name === "لیبل محصول")?.quantity, 1.175);
  assert.equal(packaging.inputs.find((line) => line.name === "برچسب اصالت")?.quantity, 1);
  assert.equal(packaging.inputs.filter((line) => line.kind === "wip").length, 1);
});

test('fire QC is record-only and never a fabricated packing material; holder fire retains its own identity',()=>{
 assert.equal(STAPLER_STAGES.find(s=>s.name==='QC فایر').qualityOnly,true);
 assert.deepEqual(STAPLER_STAGES.find(s=>s.name==='QC فایر').inputs,[]);
 assert.equal(stageById('packaging').inputs.some(i=>i.name==='ماژول فایر'),false);
 assert.equal(stageById('holder-fire').output,'مونتاژ هولدر فلزی فایر');
 assert.equal(stageOutputCode(stageById('holder-fire').output),'WIP-STP-HOLDER-FIRE');
});
