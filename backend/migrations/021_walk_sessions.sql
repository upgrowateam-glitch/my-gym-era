-- Walking tracker sessions recorded by clients (background GPS + pedometer,
-- pedometer-only, GPS-estimated on devices without pedometer, web geolocation,
-- or manual entry) and viewable by assigned trainers and admins.

CREATE TABLE IF NOT EXISTS walk_sessions (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id          TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  walk_date        DATE NOT NULL DEFAULT CURRENT_DATE,
  started_at       TIMESTAMPTZ NOT NULL,
  ended_at         TIMESTAMPTZ NOT NULL,
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds >= 0 AND duration_seconds <= 86400),
  steps            INTEGER NOT NULL DEFAULT 0 CHECK (steps >= 0 AND steps <= 500000),
  distance_meters  INTEGER NOT NULL DEFAULT 0 CHECK (distance_meters >= 0 AND distance_meters <= 500000),
  source           TEXT NOT NULL DEFAULT 'sensor_gps'
                     CHECK (source IN ('sensor_gps', 'pedometer', 'gps_estimated', 'web_gps', 'manual')),
  note             TEXT NOT NULL DEFAULT '',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS walk_sessions_user_date_idx
  ON walk_sessions (user_id, walk_date DESC, started_at DESC);
