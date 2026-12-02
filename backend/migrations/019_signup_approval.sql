-- Optional admin approval gate for new user signups.
-- When app_settings['require_signup_approval'] is true, POST /api/auth/register
-- stores a pending signup request here instead of creating a row in `users`.
-- Only after an Admin / Super Admin approves the request is the `users` account created.

CREATE TABLE signup_requests (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  email           TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  display_name    TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by     TEXT REFERENCES users (id) ON DELETE SET NULL,
  reviewed_at     TIMESTAMPTZ,
  created_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX signup_requests_pending_email_idx
  ON signup_requests (lower(email))
  WHERE status = 'pending';

CREATE INDEX signup_requests_status_created_idx
  ON signup_requests (status, created_at DESC);

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'trainer_assigned',
  'workout_assigned',
  'diet_assigned',
  'message_received',
  'workout_reminder',
  'profile_reminder',
  'missed_call',
  'signup_request'
));
