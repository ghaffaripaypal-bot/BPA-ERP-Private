-- NULL means an older delivery has no recorded actual color quantity.
ALTER TABLE injection_material_requests ADD COLUMN delivered_color_grams REAL CHECK(delivered_color_grams>=0);
ALTER TABLE injection_material_requests ADD COLUMN delivered_color_item_id TEXT NOT NULL DEFAULT '';
ALTER TABLE injection_material_requests ADD COLUMN delivered_color_name TEXT NOT NULL DEFAULT '';
ALTER TABLE injection_material_requests ADD COLUMN delivered_color_lot TEXT NOT NULL DEFAULT '';
ALTER TABLE injection_material_requests ADD COLUMN delivery_request_key TEXT NOT NULL DEFAULT '';
ALTER TABLE injection_material_requests ADD COLUMN delivery_user_id TEXT NOT NULL DEFAULT '';
ALTER TABLE injection_material_requests ADD COLUMN delivery_original_kg REAL;
