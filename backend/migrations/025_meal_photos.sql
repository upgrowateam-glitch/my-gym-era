-- Photos of what the user actually ate (one or several per meal), added when
-- ticking a meal as eaten or later from the eaten meal.
ALTER TABLE meal_logs ADD COLUMN IF NOT EXISTS photo_urls TEXT[] NOT NULL DEFAULT '{}';
