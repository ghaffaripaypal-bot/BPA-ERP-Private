ALTER TABLE injection_material_requests ADD COLUMN softener_weight_grams REAL CHECK (softener_weight_grams IS NULL OR softener_weight_grams >= 0);
