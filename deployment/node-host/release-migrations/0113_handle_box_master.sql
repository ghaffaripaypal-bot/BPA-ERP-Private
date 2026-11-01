-- AnbarOnline Product/Edit/2317: EP020, جعبه هندل استپلر.
-- Owner confirmed the missing unit as عدد on 2026-10-28.
-- Catalog definition only: no stock, recipe, legacy identity or movement changes.
SELECT CASE WHEN EXISTS(
 SELECT 1 FROM inventory_catalog WHERE (code='EP020' OR name='جعبه هندل استپلر')
 AND NOT(code='EP020' AND name='جعبه هندل استپلر' AND base_unit='عدد' AND is_active=1)
) OR (SELECT COUNT(*) FROM inventory_catalog WHERE code='EP020' OR name='جعبه هندل استپلر')>1
THEN json('HANDLE_BOX_MASTER_CONFLICT') ELSE 1 END;
INSERT INTO inventory_catalog(id,code,name,base_unit,description,created_by_user_id,created_by_name)
SELECT 'CAT-EP020-HANDLE-BOX','EP020','جعبه هندل استپلر','عدد',
 'مرجع: https://bpa.anbaronline.ir/Product/Edit/2317؛ واحد عدد با تأیید مدیر در ۲۰۲۶/۱۰/۲۸.',
 'system','سیستم'
WHERE NOT EXISTS(SELECT 1 FROM inventory_catalog WHERE code='EP020');
