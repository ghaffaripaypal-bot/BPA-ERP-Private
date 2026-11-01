-- Apply explicitly during a future authorized release, never from a GET.
-- Existing tokens remain unscoped and cannot use the new section endpoints.
ALTER TABLE api_access_tokens ADD COLUMN scopes TEXT NOT NULL DEFAULT '[]';
ALTER TABLE api_access_tokens ADD COLUMN expires_at TEXT NOT NULL DEFAULT '';
