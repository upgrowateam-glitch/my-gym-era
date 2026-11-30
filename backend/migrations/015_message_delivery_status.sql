-- WhatsApp-style delivery & read timestamps on chat messages so senders see:
--   sent       (delivered_at IS NULL)
--   delivered  (delivered_at IS NOT NULL, is_read = false)
--   read       (is_read = true)

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

-- Any previously read messages were also delivered.
UPDATE messages
SET delivered_at = COALESCE(delivered_at, sent_at),
    read_at = COALESCE(read_at, sent_at)
WHERE is_read = true;
