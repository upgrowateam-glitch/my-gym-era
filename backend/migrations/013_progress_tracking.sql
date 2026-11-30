-- Phase 8: progress photos (optional client progress check-in photos).
-- Weight history, BMI, workout completion, daily meals and weekly plans
-- already live in diary_weigh_ins, weight_requests, client_profiles,
-- workouts, workout_items, weekly_plans and meal_logs.

CREATE TABLE IF NOT EXISTS progress_photos (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  image_url   TEXT NOT NULL,
  caption     TEXT NOT NULL DEFAULT '',
  taken_on    DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS progress_photos_user_idx
  ON progress_photos (user_id, taken_on DESC, created_at DESC);
