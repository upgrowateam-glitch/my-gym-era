-- Phase 9: Messaging topics (workout doubts, diet doubts, general) and
-- bidirectional coaching feedback (trainer feedback, user feedback & history).

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS topic TEXT NOT NULL DEFAULT 'general'
  CHECK (topic IN ('general', 'workout', 'diet'));

CREATE TABLE IF NOT EXISTS coach_feedback (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  client_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  author_id    TEXT REFERENCES users (id) ON DELETE SET NULL,
  author_name  TEXT NOT NULL DEFAULT '',
  author_role  TEXT NOT NULL CHECK (author_role IN ('client', 'trainer', 'admin')),
  topic        TEXT NOT NULL DEFAULT 'overall' CHECK (topic IN ('workout', 'diet', 'overall')),
  rating       INTEGER CHECK (rating BETWEEN 1 AND 5),
  message      TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS coach_feedback_client_idx
  ON coach_feedback (client_id, created_at DESC);
