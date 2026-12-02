-- Voice messages in trainer ↔ user chat.
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS audio_url TEXT,
  ADD COLUMN IF NOT EXISTS audio_duration_seconds INTEGER;
