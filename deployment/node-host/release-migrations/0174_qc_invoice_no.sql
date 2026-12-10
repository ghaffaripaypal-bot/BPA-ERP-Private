ALTER TABLE qc_inspections ADD COLUMN invoice_no TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE qc_manual_trace_forms ADD COLUMN invoice_no TEXT NOT NULL DEFAULT '';
