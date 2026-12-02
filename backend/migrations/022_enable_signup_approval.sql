-- Enable admin signup approval for new user self-signups by default.
-- Invitation signups (Admin / Trainer invite links) continue to create accounts directly.

INSERT INTO app_settings (key, value)
VALUES ('require_signup_approval', 'true'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = 'true'::jsonb;
