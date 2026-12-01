-- Phase 10: In-app notifications for trainer assignment, workouts, diet plans,
-- messages, daily workout reminders, and incomplete profile reminders.

CREATE TABLE notifications (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type       TEXT NOT NULL CHECK (type IN (
    'trainer_assigned',
    'workout_assigned',
    'diet_assigned',
    'message_received',
    'workout_reminder',
    'profile_reminder'
  )),
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  link       TEXT,
  meta       JSONB NOT NULL DEFAULT '{}'::jsonb,
  dedup_key  TEXT,
  is_read    BOOLEAN NOT NULL DEFAULT false,
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC);
CREATE UNIQUE INDEX notifications_user_dedup_idx ON notifications (user_id, dedup_key) WHERE dedup_key IS NOT NULL;
