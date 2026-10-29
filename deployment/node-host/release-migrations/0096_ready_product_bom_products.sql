-- Approved packing-only product masters. No catalog, stock or BOM recipe is created.
-- Names come from the exact existing output identity. Legacy Forceps23 stays pinned.
WITH approved(code,family,catalog_id) AS (
 SELECT 'HPB-L','هندل',id FROM inventory_catalog WHERE code='HPB-L' AND is_active=1 AND base_unit='عدد'
 AND (SELECT COUNT(*) FROM inventory_catalog WHERE code='HPB-L')=1
 UNION ALL
 SELECT 'PA-BF-18','فورسپس',id FROM inventory_catalog WHERE code='PA-BF-18' AND is_active=1 AND base_unit='عدد'
 AND (SELECT COUNT(*) FROM inventory_catalog WHERE code='PA-BF-18')=1
 UNION ALL
 SELECT 'PA-BF-23','فورسپس',id FROM inventory_catalog WHERE is_active=1 AND base_unit='عدد'
 AND (code='PA-BF-23' OR (code='ITM-E72434FC' AND id='CAT-FD96CD1D-2'))
 AND (SELECT COUNT(*) FROM inventory_catalog WHERE code IN ('PA-BF-23','ITM-E72434FC'))=1
)
INSERT INTO products(id,code,name,family,variant,bom_status,created_by_user_id)
SELECT 'PRD-'||a.code,a.code,c.name,a.family,'','needs_source','system'
FROM approved a JOIN inventory_catalog c ON c.id=a.catalog_id
WHERE NOT EXISTS(SELECT 1 FROM products p WHERE p.code=a.code);
