-- Food a user ate that is not in their diet plan ("I also ate…"), added from
-- the Today screen. Values are worked out on the server from the ShamFit food
-- library or the offline USDA list, for the amount eaten.
CREATE TABLE IF NOT EXISTS food_extras (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  log_date      DATE NOT NULL,
  meal          TEXT NOT NULL CHECK (meal IN ('breakfast', 'mid_morning', 'lunch', 'pre_workout', 'post_workout', 'evening_snack', 'dinner')),
  name          TEXT NOT NULL,
  amount_label  TEXT NOT NULL,
  grams         NUMERIC(7,1),
  calories      NUMERIC(7,1) NOT NULL,
  protein_g     NUMERIC(6,1) NOT NULL,
  carbs_g       NUMERIC(6,1) NOT NULL,
  fat_g         NUMERIC(6,1) NOT NULL,
  source_ref    TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS food_extras_user_date ON food_extras (user_id, log_date);
