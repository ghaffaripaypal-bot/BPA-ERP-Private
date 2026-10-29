-- Preserve all historical scrap quantities; only new documents use the return field.
ALTER TABLE packaging_batches ADD COLUMN returned_to_assembly_qty INTEGER NOT NULL DEFAULT 0;
