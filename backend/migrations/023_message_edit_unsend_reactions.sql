-- Chat message actions (like Instagram / WhatsApp):
--  - Unsend: the sender removes their own message for both people (the row is deleted).
--  - Edit: the sender changes the text of a text message shortly after sending.
--  - React: double-tap a message to add 👍 (one reaction per person per message).

ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);
