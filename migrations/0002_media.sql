CREATE TABLE IF NOT EXISTS quiz_media (
  id TEXT PRIMARY KEY,
  upload_token TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size > 0),
  completed INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS quiz_media_chunks (
  media_id TEXT NOT NULL REFERENCES quiz_media(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (media_id, part)
);
