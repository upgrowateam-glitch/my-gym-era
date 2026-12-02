-- Automatic daily steps (like the phone's health app): the app reads the
-- steps the phone counted by itself (Health Connect / the step-counter chip)
-- and saves ONE "auto" entry per user per day. Because it is a walk session,
-- every existing report (progress, trainer and admin dashboards) includes it.

ALTER TABLE walk_sessions DROP CONSTRAINT IF EXISTS walk_sessions_source_check;
ALTER TABLE walk_sessions ADD CONSTRAINT walk_sessions_source_check
  CHECK (source IN ('sensor_gps', 'pedometer', 'gps_estimated', 'web_gps', 'manual', 'auto'));

CREATE UNIQUE INDEX IF NOT EXISTS walk_sessions_auto_day_idx
  ON walk_sessions (user_id, walk_date) WHERE source = 'auto';
