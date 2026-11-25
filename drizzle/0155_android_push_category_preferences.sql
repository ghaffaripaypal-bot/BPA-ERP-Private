CREATE TABLE IF NOT EXISTS android_push_category_preferences (
  user_id TEXT NOT NULL REFERENCES factory_users(id),
  category TEXT NOT NULL CHECK (category IN (
    'daily-submission','daily-discussion','direct-message','group-mention',
    'daily-overdue','purchase-delay','assigned-discrepancy','task-followup'
  )),
  enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
  enabled_since TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id,category)
);
