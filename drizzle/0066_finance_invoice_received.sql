-- Delivery tracking is independent from official-invoice classification.
-- Existing rows remain unconfirmed. No amounts or balances are changed.
ALTER TABLE finance_transactions ADD COLUMN invoice_received INTEGER NOT NULL DEFAULT 0 CHECK(invoice_received IN (0,1));
