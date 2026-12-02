-- "Clear chat" (like WhatsApp): hides all messages up to now from ONE person's
-- view. The other person still sees everything; new messages appear as usual.

CREATE TABLE IF NOT EXISTS chat_clears (
  client_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,  -- the chat
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,  -- who cleared it
  cleared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, user_id)
);
