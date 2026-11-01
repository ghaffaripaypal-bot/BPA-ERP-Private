ALTER TABLE injection_material_requests ADD COLUMN drying_duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK(drying_duration_minutes >= 0);
