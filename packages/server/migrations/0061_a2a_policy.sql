-- a2a-agent-type: which addresses an A2A agent card and its interfaces may come from; one row edited by an admin.
CREATE TABLE a2a_policy (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  settings TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
