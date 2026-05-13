import type { Pool } from "pg";

export async function migrate(pool: Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS meetings (
      id UUID PRIMARY KEY,
      title TEXT NOT NULL,
      agenda_notes TEXT,
      status VARCHAR(32) NOT NULL,
      started_at TIMESTAMPTZ,
      ended_at TIMESTAMPTZ,
      default_recipients JSONB,
      storage_path TEXT NOT NULL,
      join_secret TEXT NOT NULL,
      host_secret TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS participant_sessions (
      id UUID PRIMARY KEY,
      meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      role VARCHAR(16) NOT NULL,
      display_name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_participant_sessions_meeting
      ON participant_sessions(meeting_id)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS media_uploads (
      id UUID PRIMARY KEY,
      meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      participant_session_id UUID NOT NULL REFERENCES participant_sessions(id) ON DELETE CASCADE,
      media_type VARCHAR(32) NOT NULL,
      file_name TEXT NOT NULL,
      mime TEXT NOT NULL,
      total_size BIGINT NOT NULL,
      chunk_size INT NOT NULL,
      status VARCHAR(32) NOT NULL,
      manifest JSONB NOT NULL DEFAULT '{}'::jsonb,
      merged_relative_path TEXT,
      merged_checksum_sha256 TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_media_uploads_meeting
      ON media_uploads(meeting_id)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS assets (
      id UUID PRIMARY KEY,
      meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      upload_id UUID REFERENCES media_uploads(id) ON DELETE SET NULL,
      kind VARCHAR(64) NOT NULL,
      relative_path TEXT NOT NULL,
      mime TEXT NOT NULL,
      size_bytes BIGINT NOT NULL,
      checksum_sha256 TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_assets_meeting ON assets(meeting_id)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS worker_jobs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      kind VARCHAR(64) NOT NULL,
      payload JSONB NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'pending',
      attempts INT NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      available_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_worker_jobs_poll
      ON worker_jobs (status, available_at, created_at)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS transcripts (
      id UUID PRIMARY KEY,
      meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      revision INT NOT NULL,
      source_asset_id UUID REFERENCES assets(id) ON DELETE SET NULL,
      status VARCHAR(32) NOT NULL,
      segments JSONB,
      error_detail TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (meeting_id, revision)
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_transcripts_meeting ON transcripts(meeting_id)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS minute_documents (
      id UUID PRIMARY KEY,
      meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      version INT NOT NULL,
      content_blocks JSONB NOT NULL,
      editor TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (meeting_id, version)
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_minute_documents_meeting ON minute_documents(meeting_id)
  `);

  await pool.query(`
    ALTER TABLE minute_documents
      ADD COLUMN IF NOT EXISTS template_label TEXT
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS email_delivery_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      worker_job_id UUID REFERENCES worker_jobs(id) ON DELETE SET NULL,
      recipients JSONB NOT NULL,
      status VARCHAR(32) NOT NULL,
      message_id TEXT,
      error_detail TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}
