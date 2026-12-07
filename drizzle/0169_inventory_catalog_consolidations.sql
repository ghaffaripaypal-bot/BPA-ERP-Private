-- Only owner-reviewed pairs. Installing the schema performs no data writes.
CREATE VIEW IF NOT EXISTS inventory_catalog_consolidation_pairs AS
SELECT column1 AS source_id,
  column2 AS source_code,
  column3 AS source_name,
  column4 AS source_barcode,
  column5 AS source_category,
  column6 AS target_id,
  column7 AS target_code,
  column8 AS target_name,
  column9 AS target_barcode,
  column10 AS target_category,
  column11 AS unit,
  column12 AS history_policy
FROM (VALUES
  ('CAT-E439A4E4-B','EP045','تایوک چاپدار تروکار سایز 12','EP045','','CAT-EE20C015-6','ET056','تایوک چاپ‌دار تروکار سایز 12','ET056','','عدد','tyvek'),
  ('CAT-C7681305-2','EO1016','کویته قالبهای استپلر','EO1016','','CAT-08C0EC00-D','EO1011','کویته قالب های استپلر','EO1011','','عدد','stock'),
  ('CAT-5ECF3C09-9','EO946','سنبه پران گرد3 MM','EO946','','CAT-AAA317B6-B','EO933','سنبه پران گرد3MM','EO933','','عدد','stock'),
  ('CAT-081D1502-C','EO981','سنبه پران گرد4 MM','EO981','','CAT-84B4E5F2-3','EO935','سنبه پران گرد4MM','EO935','','عدد','stock'),
  ('CAT-29D588A9-5','EO974','سنبه پران گرد1/5 MM','EO974','','CAT-2B055FE1-4','EO942','سنبه پران گرد1/5MM','EO942','','عدد','stock'),
  ('CAT-B0F4D5FB-0','EO967','سنبه پران تیغه ای 1MM','EO967','','CAT-68C99629-3','EO952','سنبه پران تیغه ای1MM','EO952','','عدد','stock'),
  ('CAT-92139E18-0','EO966','سنبه پران تیغه ای 1/44MM','EO966','','CAT-D83BF17C-5','EO962','سنبه پران تیغه ای1/44MM','EO962','','عدد','stock'),
  ('CAT-4b748789-2','ITM-9ADAADDF','پیش دستی یکبار مصرف','','purchase','CAT-4ABC6C58-6','EO1456','پیش‌دستی یکبار مصرف','EO1456','','عدد','purchase-opening'),
  ('CAT-C94EEFD5-1','ITM-FE8B5A0C','تیغ سایز 5','','ماندرین 5','CAT-7EF096FB-4','ET001','تیغ تروکار سایز 5','ET001','','عدد','mandrel-blade'),
  ('CAT-DA639947-2','ITM-55B210CF','فنر کلید','','ماندرین 5','CAT-29810109-5','ET022','فنر کلید سایز 5-10-12','ET022','','عدد','mandrel-spring'));
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS inventory_catalog_consolidation_status AS
SELECT p.*,a.id AS audit_id,a.action,a.before_data,a.after_data
FROM inventory_catalog_consolidation_pairs p LEFT JOIN audit_events a ON a.rowid=(
  SELECT e.rowid FROM audit_events e WHERE e.entity_type='inventory_catalog' AND e.entity_id=p.source_id
    AND e.action IN ('inventory-catalog-consolidation:apply','inventory-catalog-consolidation:reverse')
  ORDER BY e.rowid DESC LIMIT 1
);
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS inventory_catalog_consolidation_active AS
SELECT * FROM inventory_catalog_consolidation_status WHERE action='inventory-catalog-consolidation:apply';
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS inventory_consolidation_stock_insert
BEFORE INSERT ON inventory_items
WHEN EXISTS(SELECT 1 FROM inventory_catalog_consolidation_active p WHERE p.source_id=NEW.catalog_item_id)
BEGIN SELECT RAISE(ABORT,'INVENTORY_CATALOG_RETIRED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS inventory_consolidation_stock_update
BEFORE UPDATE OF catalog_item_id ON inventory_items
WHEN EXISTS(SELECT 1 FROM inventory_catalog_consolidation_active p WHERE p.source_id=NEW.catalog_item_id)
BEGIN SELECT RAISE(ABORT,'INVENTORY_CATALOG_RETIRED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS inventory_consolidation_bom_insert
BEFORE INSERT ON bom_lines
WHEN EXISTS(SELECT 1 FROM inventory_catalog_consolidation_active p
  WHERE p.source_id=NEW.catalog_item_id OR p.source_code=upper(trim(NEW.item_code)))
BEGIN SELECT RAISE(ABORT,'INVENTORY_CATALOG_RETIRED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS inventory_consolidation_bom_update
BEFORE UPDATE OF catalog_item_id,item_code ON bom_lines
WHEN EXISTS(SELECT 1 FROM inventory_catalog_consolidation_active p
  WHERE p.source_id=NEW.catalog_item_id OR p.source_code=upper(trim(NEW.item_code)))
BEGIN SELECT RAISE(ABORT,'INVENTORY_CATALOG_RETIRED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS inventory_consolidation_catalog_update
BEFORE UPDATE ON inventory_catalog
WHEN EXISTS(SELECT 1 FROM inventory_catalog_consolidation_active p WHERE
  OLD.id=p.source_id OR NEW.id=p.source_id OR upper(trim(NEW.code))=p.source_code
  OR (NEW.barcode IS NOT OLD.barcode AND upper(trim(NEW.barcode))=p.source_code)
  OR (NEW.id<>p.target_id AND NEW.base_unit=p.unit AND NEW.name IN (p.source_name,p.target_name)))
BEGIN SELECT RAISE(ABORT,'INVENTORY_CATALOG_RETIRED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS inventory_consolidation_catalog_insert
BEFORE INSERT ON inventory_catalog
WHEN EXISTS(SELECT 1 FROM inventory_catalog_consolidation_active p WHERE
  NEW.id=p.source_id OR upper(trim(NEW.code))=p.source_code OR upper(trim(NEW.barcode))=p.source_code
  OR (NEW.id<>p.target_id AND NEW.base_unit=p.unit AND NEW.name IN (p.source_name,p.target_name)))
BEGIN SELECT RAISE(ABORT,'INVENTORY_CATALOG_RETIRED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS inventory_consolidation_protect_target
BEFORE UPDATE OF id,code,name,base_unit,barcode,is_active ON inventory_catalog
WHEN EXISTS(SELECT 1 FROM inventory_catalog_consolidation_active p WHERE p.target_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'INVENTORY_CATALOG_CONSOLIDATION_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS inventory_consolidation_catalog_delete
BEFORE DELETE ON inventory_catalog
WHEN EXISTS(SELECT 1 FROM inventory_catalog_consolidation_active p WHERE OLD.id IN (p.source_id,p.target_id))
BEGIN SELECT RAISE(ABORT,'INVENTORY_CATALOG_CONSOLIDATION_LOCKED'); END;
