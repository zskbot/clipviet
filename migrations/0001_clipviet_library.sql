-- ClipViet shared video library (Preview D1)
CREATE TABLE IF NOT EXISTS clipviet_library_videos (
  video_id TEXT PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  host TEXT NOT NULL,
  title TEXT NOT NULL,
  media_type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  source_batch_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clipviet_library_videos_created
  ON clipviet_library_videos(created_at DESC);

CREATE TABLE IF NOT EXISTS clipviet_library_batches (
  batch_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  submitted INTEGER NOT NULL,
  accepted INTEGER NOT NULL,
  saved INTEGER NOT NULL,
  duplicate_count INTEGER NOT NULL,
  invalid_json TEXT NOT NULL,
  video_ids_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clipviet_library_batches_created
  ON clipviet_library_batches(created_at DESC);

CREATE TABLE IF NOT EXISTS clipviet_library_history (
  event_id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  event TEXT NOT NULL,
  player TEXT NOT NULL,
  result TEXT NOT NULL,
  error_code TEXT,
  FOREIGN KEY(video_id) REFERENCES clipviet_library_videos(video_id)
);
CREATE INDEX IF NOT EXISTS idx_clipviet_library_history_time
  ON clipviet_library_history(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_clipviet_library_history_video
  ON clipviet_library_history(video_id, occurred_at DESC);
