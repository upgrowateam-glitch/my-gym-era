# Offline food data

`usda-foods.json` — 12,819 foods with calories, protein, carbohydrate and fat
per 100 g, plus typical portion weights. Used to auto-fill nutrition when an
admin adds a food or a user logs something they ate.

Source: U.S. Department of Agriculture, Agricultural Research Service.
FoodData Central — Food and Nutrient Database for Dietary Studies (FNDDS) 2024
and SR Legacy 2018. https://fdc.nal.usda.gov/ — public domain (CC0 1.0),
free to use, no key or payment needed.

Fields: i = id, n = name, c = category, k = kcal, p = protein g, cb = carbs g,
f = fat g (all per 100 g), s = dataset (fndds | sr), po = [[portion, grams], …].
