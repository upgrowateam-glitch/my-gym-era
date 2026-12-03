-- Diet plan amounts in grams / ml (e.g. "100 g of chicken curry" from a
-- "1 bowl (200 g)" serving). The servings are worked out from the amount, so
-- they need more decimals (100 g of a 245 g serving = 0.4082 servings).
ALTER TABLE nutrition_plan_items ALTER COLUMN servings TYPE NUMERIC(9,4);
ALTER TABLE nutrition_plan_items ADD COLUMN IF NOT EXISTS amount NUMERIC(7,1);
ALTER TABLE nutrition_plan_items ADD COLUMN IF NOT EXISTS amount_unit TEXT CHECK (amount_unit IN ('g', 'ml'));
