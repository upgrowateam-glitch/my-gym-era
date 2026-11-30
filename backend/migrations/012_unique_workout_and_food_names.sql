-- Prevent duplicate workout titles and duplicate food names (case-insensitive, trimmed).
-- First collapse any existing duplicates safely so the unique indexes never fail
-- on already-populated databases, keeping historical plan/workout links intact.

DO $$
DECLARE
  rec RECORD;
BEGIN
  -- Collapse duplicate workout_videos by lower(btrim(title))
  FOR rec IN
    SELECT
      array_agg(
        id ORDER BY (source IS NOT NULL) DESC, created_at ASC, id ASC
      ) AS ids
    FROM workout_videos
    GROUP BY lower(btrim(title))
    HAVING count(*) > 1
  LOOP
    UPDATE workout_items
    SET video_id = rec.ids[1]
    WHERE video_id = ANY(rec.ids[2:array_length(rec.ids, 1)]);

    DELETE FROM workout_videos
    WHERE id = ANY(rec.ids[2:array_length(rec.ids, 1)]);
  END LOOP;

  -- Collapse duplicate foods by lower(btrim(name))
  FOR rec IN
    SELECT
      array_agg(
        id ORDER BY (image_url IS NOT NULL) DESC, created_at ASC, id ASC
      ) AS ids
    FROM foods
    GROUP BY lower(btrim(name))
    HAVING count(*) > 1
  LOOP
    UPDATE nutrition_plan_items
    SET food_id = rec.ids[1]
    WHERE food_id = ANY(rec.ids[2:array_length(rec.ids, 1)]);

    DELETE FROM foods
    WHERE id = ANY(rec.ids[2:array_length(rec.ids, 1)]);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS workout_videos_title_unique_idx
  ON workout_videos (lower(btrim(title)));

CREATE UNIQUE INDEX IF NOT EXISTS foods_name_unique_idx
  ON foods (lower(btrim(name)));
