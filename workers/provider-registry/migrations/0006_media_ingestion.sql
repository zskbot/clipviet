PRAGMA foreign_keys = ON;

-- Explicit, independent permissions. Existing rights records remain denied by default.
ALTER TABLE provider_content_rights ADD COLUMN can_stream INTEGER NOT NULL DEFAULT 0 CHECK (can_stream IN (0,1));
ALTER TABLE provider_content_rights ADD COLUMN can_download INTEGER NOT NULL DEFAULT 0 CHECK (can_download IN (0,1));
ALTER TABLE provider_content_rights ADD COLUMN can_store INTEGER NOT NULL DEFAULT 0 CHECK (can_store IN (0,1));

CREATE TABLE IF NOT EXISTS media_ingestion_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  provider_id TEXT NOT NULL REFERENCES provider_registry(id),
  rights_id TEXT NOT NULL REFERENCES provider_content_rights(id),
  connector_id TEXT NOT NULL,
  source_platform TEXT NOT NULL,
  source_content_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('QUEUED','RUNNING','STORED','FAILED','CANCELLED','BLOCKED')),
  requested_by_role TEXT NOT NULL CHECK (requested_by_role IN ('admin','technical','legal')),
  requested_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  error_code TEXT,
  object_key TEXT,
  UNIQUE(provider_id, rights_id)
);

CREATE INDEX IF NOT EXISTS idx_media_ingestion_jobs_status_requested
  ON media_ingestion_jobs(status, requested_at);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY NOT NULL,
  provider_id TEXT NOT NULL REFERENCES provider_registry(id),
  rights_id TEXT NOT NULL REFERENCES provider_content_rights(id),
  ingestion_job_id TEXT NOT NULL UNIQUE REFERENCES media_ingestion_jobs(id),
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(provider_id, rights_id)
);

CREATE INDEX IF NOT EXISTS idx_media_assets_provider_created
  ON media_assets(provider_id, created_at DESC);
