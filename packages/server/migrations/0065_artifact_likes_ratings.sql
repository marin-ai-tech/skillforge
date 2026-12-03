-- artifact-likes-rating: likes of an artifact, and the cached composite rating.
CREATE TABLE artifact_likes (
  artifact_id TEXT NOT NULL REFERENCES artifacts(id),
  username TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (artifact_id, username)
);

CREATE TABLE artifact_ratings (
  artifact_id TEXT NOT NULL PRIMARY KEY REFERENCES artifacts(id),
  score INTEGER,
  enough INTEGER NOT NULL,
  people INTEGER NOT NULL,
  components TEXT NOT NULL,
  computed_at TEXT NOT NULL
);
