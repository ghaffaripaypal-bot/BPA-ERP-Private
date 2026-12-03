CREATE TABLE IF NOT EXISTS erp_assistant_preferences (
  owner_user_id TEXT PRIMARY KEY NOT NULL REFERENCES factory_users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('openai','deepseek')),
  model TEXT NOT NULL,
  reasoning TEXT NOT NULL
);
