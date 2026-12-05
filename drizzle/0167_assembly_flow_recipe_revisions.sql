CREATE TABLE IF NOT EXISTS assembly_flow_recipe_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  flow_version_id TEXT NOT NULL REFERENCES assembly_flow_versions(id),
  revision_no INTEGER NOT NULL CHECK (revision_no > 0),
  previous_id TEXT NOT NULL,
  recipes_json TEXT NOT NULL CHECK (json_valid(recipes_json) AND json_type(recipes_json) = 'object'),
  reason TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (flow_version_id, revision_no)
);
CREATE TRIGGER IF NOT EXISTS assembly_flow_recipe_revision_no_update BEFORE UPDATE ON assembly_flow_recipe_revisions
BEGIN SELECT RAISE(ABORT,'ASSEMBLY_RECIPE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS assembly_flow_recipe_revision_no_delete BEFORE DELETE ON assembly_flow_recipe_revisions
BEGIN SELECT RAISE(ABORT,'ASSEMBLY_RECIPE_IMMUTABLE'); END;
