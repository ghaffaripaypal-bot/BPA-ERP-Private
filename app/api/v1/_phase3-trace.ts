import type { Resource } from "./_phase1";
import { phase2Resources as source } from "./_phase2-resources";
import { manager, movementSource, sourceRows } from "./_report-sources";

export const traceReport: Resource = {
  scope: "reports:read", views: ["reports", "lot-traceability"],
  sources: [source["production-plans"], source["workflow-records"], source["quality-releases"], source["packaging-batches"], movementSource, source["sterile-dispatches"], source["qc-inspections"]],
  allow: (user) => manager(user) || /سرپرست تولید/.test(user.roleTitle),
  fields: ["id", "stage", "source_id", "event_date", "item_name", "lot_number", "quantity", "unit", "status", "requested_lot"],
  filters: { lot: "requested_lot", stage: "stage" }, date: "event_date", requiredParams: ["lot"],
  table: (user, values, url) => {
    values.push(url.searchParams.get("lot"));
    const plans = sourceRows(source["production-plans"], ["id", "start_date", "product_name", "lot_number", "target_count", "status"], user, values);
    const workflows = sourceRows(source["workflow-records"], ["id", "work_date", "form_type", "product_name", "material_lot", "accepted_count", "repaired_count", "result"], user, values);
    const releases = sourceRows(source["quality-releases"], ["id", "source_record_id", "created_at", "qc_at", "received_at", "item_name", "lot_number", "quantity", "unit", "status"], user, values);
    const packaging = sourceRows(source["packaging-batches"], ["id", "source_workflow_record_id", "packaging_date", "product_name", "source_lot", "final_lot", "packed_qty", "status"], user, values);
    const movements = sourceRows(movementSource, ["id", "movement_date", "item_name", "lot_number", "quantity", "unit", "movement_type"], user, values);
    const dispatches = sourceRows(source["sterile-dispatches"], ["id", "dispatch_date", "item_name", "lot_number", "quantity", "unit", "status"], user, values);
    const inspections = sourceRows(source["qc-inspections"], ["id", "inspected_at", "product_name", "lot_number", "received_qty", "result"], user, values);
    return `(WITH needle AS (SELECT ? AS lot), plans AS (${plans}), workflows AS (${workflows}), releases AS (${releases}),
      packaging AS (${packaging}), movements AS (${movements}), dispatches AS (${dispatches}), inspections AS (${inspections}),
      related AS (SELECT lot FROM needle UNION SELECT p.source_lot FROM packaging p, needle n WHERE (p.source_lot = n.lot OR p.final_lot = n.lot) AND trim(p.source_lot) <> ''
        UNION SELECT p.final_lot FROM packaging p, needle n WHERE (p.source_lot = n.lot OR p.final_lot = n.lot) AND trim(p.final_lot) <> ''),
      events AS (
        SELECT '10:plan:' || id AS id, 'plan' AS stage, id AS source_id, start_date AS event_date, product_name AS item_name, lot_number, target_count AS quantity, 'عدد' AS unit, status
          FROM plans WHERE lot_number IN (SELECT lot FROM related)
        UNION ALL SELECT '40:workflow:' || id, 'workflow', id, work_date, product_name, material_lot, accepted_count + repaired_count, 'عدد', result
          FROM workflows WHERE material_lot IN (SELECT lot FROM related)
            OR id IN (SELECT source_record_id FROM releases WHERE lot_number IN (SELECT lot FROM related))
            OR id IN (SELECT p.source_workflow_record_id FROM packaging p, needle n WHERE p.source_lot = n.lot OR p.final_lot = n.lot)
        UNION ALL SELECT '50:release:' || id, 'quality-release', id, COALESCE(NULLIF(qc_at,''),NULLIF(received_at,''),created_at), item_name, lot_number, quantity, unit, status
          FROM releases WHERE lot_number IN (SELECT lot FROM related)
        UNION ALL SELECT '60:pack:' || p.id, 'packaging', p.id, p.packaging_date, p.product_name, p.final_lot, p.packed_qty, 'عدد', p.status
          FROM packaging p, needle n WHERE p.source_lot = n.lot OR p.final_lot = n.lot
        UNION ALL SELECT '75:inspection:' || id, 'inspection', id, inspected_at, product_name, lot_number, received_qty, 'عدد', result
          FROM inspections WHERE lot_number IN (SELECT lot FROM related)
        UNION ALL SELECT '80:movement:' || id, 'inventory', id, movement_date, item_name, lot_number, quantity, unit, movement_type
          FROM movements WHERE lot_number IN (SELECT lot FROM related)
        UNION ALL SELECT '90:dispatch:' || id, 'dispatch', id, dispatch_date, item_name, lot_number, quantity, unit, status
          FROM dispatches WHERE lot_number IN (SELECT lot FROM related))
      SELECT e.id,e.stage,e.source_id,e.event_date,e.item_name,e.lot_number,e.quantity,e.unit,e.status,n.lot AS requested_lot FROM events e CROSS JOIN needle n)`;
  },
};
