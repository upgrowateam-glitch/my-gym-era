-- In-app voice calls (ShamFit ↔ ShamFit, over the internet through LiveKit).
-- No phone numbers are involved: people are identified by their account, so
-- each side only ever sees the other person's name.
--
-- One row per call attempt. status:
--   ringing   waiting for the receiver to answer
--   active    answered, both connected
--   ended     answered and later hung up (duration_seconds = talk time)
--   declined  the receiver pressed Reject
--   missed    nobody answered in time
--   canceled  the caller hung up before it was answered
--   busy      the receiver was already on another call
--   failed    could not be connected (e.g. a phone lost its connection)

CREATE TABLE calls (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  -- The user (client) whose coach chat this call belongs to.
  client_id        TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  caller_id        TEXT REFERENCES users (id) ON DELETE SET NULL,
  callee_id        TEXT REFERENCES users (id) ON DELETE SET NULL,
  caller_name      TEXT NOT NULL,
  callee_name      TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN (
    'ringing', 'active', 'ended', 'declined', 'missed', 'canceled', 'busy', 'failed'
  )),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),   -- started ringing
  answered_at      TIMESTAMPTZ,
  ended_at         TIMESTAMPTZ,
  duration_seconds INTEGER,                               -- talk time (answered calls)
  ended_by         TEXT REFERENCES users (id) ON DELETE SET NULL,
  -- The apps report "still on the call" every ~20 s; if both go quiet
  -- (phone died, no signal) the server closes the call by itself.
  heartbeat_at     TIMESTAMPTZ
);

CREATE INDEX calls_client_created_idx ON calls (client_id, created_at DESC);
CREATE INDEX calls_caller_idx ON calls (caller_id, created_at DESC);
CREATE INDEX calls_callee_idx ON calls (callee_id, created_at DESC);
CREATE INDEX calls_open_idx ON calls (status) WHERE status IN ('ringing', 'active');

-- A finished call leaves one line in the chat ("Voice call · 4 min 12 s").
ALTER TABLE messages ADD COLUMN call_id TEXT REFERENCES calls (id) ON DELETE SET NULL;

-- "Missed call from …" in the notification bell.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'trainer_assigned',
  'workout_assigned',
  'diet_assigned',
  'message_received',
  'workout_reminder',
  'profile_reminder',
  'missed_call'
));
