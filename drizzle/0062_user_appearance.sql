CREATE TABLE IF NOT EXISTS user_appearance_preferences (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES factory_users(id),
  theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light','dark')),
  background_key TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
