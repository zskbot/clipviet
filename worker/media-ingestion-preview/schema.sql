CREATE TABLE IF NOT EXISTS media_rights (
  provider_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('QUARANTINED','APPROVED','REVOKED')),
  can_stream INTEGER NOT NULL DEFAULT 0 CHECK (can_stream IN (0,1)),
  can_download INTEGER NOT NULL DEFAULT 0 CHECK (can_download IN (0,1)),
  can_store INTEGER NOT NULL DEFAULT 0 CHECK (can_store IN (0,1)),
  performer_age_verified INTEGER NOT NULL DEFAULT 0 CHECK (performer_age_verified IN (0,1)),
  performer_consent_verified INTEGER NOT NULL DEFAULT 0 CHECK (performer_consent_verified IN (0,1)),
  distribution_rights_verified INTEGER NOT NULL DEFAULT 0 CHECK (legal_age_assurance_verified IN (0,1)),
  allowed_hosts_json TEXT NOT NULL DEFAULT '[]',
  evidence_ref TEXT,
  expires_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (provider_id, video_id)
);
CREATE TABLE IF NOT EXISTS media_jobs (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('QUEUED','PROCESSING','STORED','FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  object_key TEXT,
  size_bytes INTEGER,
  error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS media_jobs_queue_idx ON media_jobs(status, created_at);
CREATE TABLE IF NOT EXISTS media_objects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  size_bytes INTEGER NOT NULL,
  content_type TEXT NOT NULL,
  etag TEXT,
  status TEXT NOT NULL CHECK (status IN ('STORED','REVOKED','DELETED')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS media_objects_video_idx ON media_objects(provider_id, video_id, status);
