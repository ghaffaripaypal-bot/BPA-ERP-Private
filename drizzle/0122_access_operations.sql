-- Independent operations start denied. Existing role grants and history are untouched.
CREATE TABLE IF NOT EXISTS access_operation_grants (
 subject_type TEXT NOT NULL CHECK(subject_type IN ('role','user')),
 subject_id TEXT NOT NULL,
 scope TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('delete','export','print')),
 allowed INTEGER NOT NULL DEFAULT 0 CHECK(allowed IN (0,1)),
 PRIMARY KEY(subject_type,subject_id,scope,action)
);
