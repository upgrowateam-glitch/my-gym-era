// Phase 6: food & nutrition. Types, labels and server calls.
// Food values are for ONE serving. The server checks who may do what.

import { api } from './api';
import { cachedFetch, invalidateApiCache } from './useApi';
import type { IconName } from '@/components/ui/UI';

export type Meal = 'breakfast' | 'mid_morning' | 'lunch' | 'pre_workout' | 'post_workout' | 'evening_snack' | 'dinner';
export type FoodDiet = 'vegan' | 'veg' | 'egg' | 'non_veg';

export interface FoodCategory { id: string; name: string; foodCount: number }

export interface Food {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  servingSize: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  dietType: FoodDiet | null;
  imageUrl: string | null;
}

export interface PlanItem {
  id: string;
  foodId: string | null;
  meal: Meal;
  position: number;
  servings: number;
  note: string;
  name: string;
  servingSize: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** The food's current photo (null if none / food deleted). */
  imageUrl?: string | null;
  /** Given as an amount (e.g. 100 g) instead of servings; servings are worked out from it. */
  amount?: number | null;
  amountUnit?: AmountUnit | null;
}

export interface Macros { calories: number; protein: number; carbs: number; fat: number }

export interface NutritionPlan {
  id: string;
  userId: string;
  title: string;
  note: string;
  sentBy: string | null;
  sentByName: string | null;
  createdAt: string;
  /** { breakfast: "08:00", … } 24-hour */
  mealTimes: Partial<Record<Meal, string>>;
  items: PlanItem[];
  totals: Macros;
}

export const MEALS: { value: Meal; label: string; icon: IconName }[] = [
  { value: 'breakfast', label: 'Breakfast', icon: 'sunny-outline' },
  { value: 'mid_morning', label: 'Mid-morning', icon: 'cafe-outline' },
  { value: 'lunch', label: 'Lunch', icon: 'restaurant-outline' },
  { value: 'pre_workout', label: 'Pre-workout', icon: 'flash-outline' },
  { value: 'post_workout', label: 'Post-workout', icon: 'barbell-outline' },
  { value: 'evening_snack', label: 'Evening snack', icon: 'nutrition-outline' },
  { value: 'dinner', label: 'Dinner', icon: 'moon-outline' },
];
/** Usual times, used when the trainer has not set one. */
export const DEFAULT_MEAL_TIMES: Record<Meal, string> = {
  breakfast: '08:00', mid_morning: '10:30', lunch: '13:30', pre_workout: '17:00', post_workout: '18:30', evening_snack: '16:30', dinner: '20:30',
};
/** "13:30" → "1:30 PM" */
export function timeText(t: string | undefined | null): string {
  const m = t ? /^(\d{2}):(\d{2})$/.exec(t) : null;
  if (!m) return '';
  const h = Number(m[1]);
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

export const mealOf = (m: Meal) => MEALS.find((x) => x.value === m) ?? MEALS[0];

export const FOOD_DIETS: { value: FoodDiet; label: string; color: string }[] = [
  { value: 'vegan', label: 'Vegan', color: '#4ADE80' },
  { value: 'veg', label: 'Vegetarian', color: '#22C55E' },
  { value: 'egg', label: 'Contains egg', color: '#FBBF24' },
  { value: 'non_veg', label: 'Non-veg', color: '#EF5350' },
];
export const dietOf = (d: FoodDiet | null) => FOOD_DIETS.find((x) => x.value === d) ?? null;

/** Macro colours used everywhere (protein / carbs / fat). */
export const MACRO_COLORS = { protein: '#60A5FA', carbs: '#FBBF24', fat: '#F472B6' };

export const round1 = (n: number) => Math.round(n * 10) / 10;
/** "1.5" / "2" / "0.25" */
export const servingsText = (n: number) => String(round1(n * 100) / 100).replace(/\.0$/, '');

export type AmountUnit = 'g' | 'ml';

/** Grams / ml in one serving, read from its text: "1 bowl (200 g)" → { value: 200, unit: 'g' } (same rule as the server). */
export function servingAmountOf(servingSize: string): { value: number; unit: AmountUnit } | null {
  const all = [...String(servingSize ?? '').matchAll(/(\d+(?:\.\d+)?)\s*(g|gm|gms|grams?|ml)\b/gi)];
  const last = all[all.length - 1];
  if (!last) return null;
  const value = Number(last[1]);
  if (!(value > 0)) return null;
  return { value, unit: last[2].toLowerCase() === 'ml' ? 'ml' : 'g' };
}

/** How much of an item: "100 g" when given in grams / ml, else "1.5 × 1 cup (158 g)". */
export function amountText(item: { amount?: number | null; amountUnit?: AmountUnit | null; servings: number; servingSize: string }) {
  if (item.amount && item.amountUnit) return `${String(item.amount).replace(/\.0$/, '')} ${item.amountUnit}`;
  return `${servingsText(item.servings)} × ${item.servingSize}`;
}

/** Values for `servings` servings of an item/food. */
export function scaled(x: Macros, servings: number): Macros {
  return { calories: Math.round(x.calories * servings), protein: round1(x.protein * servings), carbs: round1(x.carbs * servings), fat: round1(x.fat * servings) };
}

export function totalOf(items: { servings: number; calories: number; protein: number; carbs: number; fat: number }[]): Macros {
  const sum = (k: keyof Macros) => items.reduce((n, i) => n + i[k] * i.servings, 0);
  return { calories: Math.round(sum('calories')), protein: round1(sum('protein')), carbs: round1(sum('carbs')), fat: round1(sum('fat')) };
}

// ── Server calls ────────────────────────────────────────────────────────────

/** Last loaded food list and categories, so opening a food is instant. */
export const foodCache: { foods: Food[] | null; categories: FoodCategory[] | null } = { foods: null, categories: null };

const NUTRITION_STALE_MS = 60_000;

const clearFoodCaches = () => {
  invalidateApiCache('nutrition:');
  invalidateApiCache('nutrition-plan:');
  invalidateApiCache('dashboard:');
};

export const foodsApi = {
  categories: () => cachedFetch(
    'nutrition:categories',
    () => api.get<{ categories: FoodCategory[] }>('/api/nutrition/categories').then((r) => (foodCache.categories = r.categories)),
    NUTRITION_STALE_MS,
  ),
  addCategory: async (name: string) => {
    const res = await api.post<{ category: FoodCategory }>('/api/nutrition/categories', { name });
    clearFoodCaches();
    return res;
  },
  renameCategory: async (id: string, name: string) => {
    const res = await api.patch<{ category: FoodCategory }>(`/api/nutrition/categories/${id}`, { name });
    clearFoodCaches();
    return res;
  },
  deleteCategory: async (id: string) => {
    const res = await api.delete<{ ok: true }>(`/api/nutrition/categories/${id}`);
    clearFoodCaches();
    return res;
  },
  foods: () => cachedFetch(
    'nutrition:foods',
    () => api.get<{ foods: Food[] }>('/api/nutrition/foods').then((r) => (foodCache.foods = r.foods)),
    NUTRITION_STALE_MS,
  ),
  photoCredits: () => cachedFetch(
    'nutrition:credits',
    () => api.get<{ credits: { food: string; author: string; license: string; source: string }[] }>('/api/nutrition/photo-credits').then((r) => r.credits),
    300_000,
  ),
  food: (id: string) => api.get<{ food: Food }>(`/api/nutrition/foods/${id}`).then((r) => r.food),
  saveFood: async (id: string | null, food: object) => {
    const res = await (id
      ? api.put<{ food: Food }>(`/api/nutrition/foods/${id}`, { food })
      : api.post<{ food: Food }>('/api/nutrition/foods', { food })).then((r) => r.food);
    clearFoodCaches();
    return res;
  },
  deleteFood: async (id: string) => {
    const res = await api.delete<{ ok: true }>(`/api/nutrition/foods/${id}`);
    clearFoodCaches();
    return res;
  },
};

/** One match from the free nutrition lookup (ShamFit library or the offline USDA list). */
export interface FoodMatch {
  ref: string;
  source: 'ShamFit' | 'USDA';
  name: string;
  category: string;
  /** Values per 100 g (null when the weight of a serving is unknown). */
  per100g: Macros | null;
  perServing: (Macros & { servingSize: string }) | null;
  portions: { label: string; grams: number | null }[];
  dietType: FoodDiet | null;
  /** The amount the typed text asked for ("150 g", "2 chapati"), worked out. */
  suggested: { amount: { grams?: number; portion?: string; count?: number; servings?: number }; grams?: number | null; label?: string } & Partial<Macros>;
}

/** Free name search: "chicken curry 150 g" → matches with calories, protein, carbs and fat. */
export const lookupApi = {
  search: (q: string) => api.get<{ results: FoodMatch[] }>('/api/nutrition/lookup', { q }).then((r) => r.results),
};

/** Values for an amount of a match, worked out on the phone for the preview (the server works them out again on save). */
export function matchValues(m: FoodMatch, amount: { grams?: number; portion?: string; count?: number; servings?: number }):
  (Macros & { grams: number | null; label: string }) | null {
  let grams: number | null = null; let label = '';
  if (amount.grams && amount.grams > 0) { grams = amount.grams; label = `${round1(grams)} g`; }
  else if (amount.portion) {
    const p = m.portions.find((x) => x.label === amount.portion);
    if (!p) return null;
    const count = amount.count && amount.count > 0 ? amount.count : 1;
    label = count === 1 ? p.label : `${round1(count)} × ${p.label}`;
    if (p.grams) grams = p.grams * count;
    else if (m.perServing) return { ...scaledServing(m.perServing, count), grams: null, label };
  } else if (amount.servings && m.perServing) {
    return { ...scaledServing(m.perServing, amount.servings), grams: null, label: `${round1(amount.servings)} × ${m.perServing.servingSize}` };
  }
  if (!grams || !m.per100g) return null;
  const x = grams / 100;
  return { grams: round1(grams), label, calories: Math.round(m.per100g.calories * x), protein: round1(m.per100g.protein * x),
    carbs: round1(m.per100g.carbs * x), fat: round1(m.per100g.fat * x) };
}
const scaledServing = (s: Macros, n: number): Macros => ({
  calories: Math.round(s.calories * n), protein: round1(s.protein * n), carbs: round1(s.carbs * n), fat: round1(s.fat * n),
});

export const plansApi = {
  of: (userId: string) => api.get<{ current: NutritionPlan | null; history: NutritionPlan[] }>('/api/nutrition/plans', { userId }),
  get: (id: string) => api.get<{ plan: NutritionPlan }>(`/api/nutrition/plans/${id}`).then((r) => r.plan),
  send: async (body: { userId: string; title: string; note: string; mealTimes: Partial<Record<Meal, string>>; items: { foodId: string; meal: Meal; servings?: number; amount?: { value: number; unit: AmountUnit }; note: string }[] }) => {
    const res = await api.post<{ plan: NutritionPlan }>('/api/nutrition/plans', body).then((r) => r.plan);
    invalidateApiCache('nutrition-plans:');
    invalidateApiCache('today:');
    invalidateApiCache('weekly-plan:');
    invalidateApiCache('dashboard:');
    return res;
  },
  remove: async (id: string) => {
    const res = await api.delete<{ ok: true }>(`/api/nutrition/plans/${id}`);
    invalidateApiCache('nutrition-plans:');
    invalidateApiCache('today:');
    invalidateApiCache('weekly-plan:');
    invalidateApiCache('dashboard:');
    return res;
  },
};
