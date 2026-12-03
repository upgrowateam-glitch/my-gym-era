// Free nutrition lookup (no paid service): ShamFit's own food library first,
// then an offline list of 12,819 foods from USDA FoodData Central (public
// domain, backend/data/usda-foods.json).
//
//   parseFoodText("chicken curry 150 g") → { query: "chicken curry", grams: 150 }
//   parseFoodText("2 chapati")           → { query: "chapati", count: 2 }
//   searchFoods(query, libraryFoods)     → best matches, each with portions
//   resolveAmount(match, amount)         → grams + calories / protein / carbs / fat

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'usda-foods.json');
let usda = null;
function usdaFoods() {
  if (!usda) {
    try {
      usda = JSON.parse(readFileSync(DATA, 'utf8')).map((f) => ({ ...f, words: wordsOf(f.n) }));
    } catch {
      usda = []; // no data file: library search still works
    }
  }
  return usda;
}

const r1 = (n) => Math.round(n * 10) / 10;
const wordsOf = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// Indian / everyday words → the words the USDA list uses.
const ALIASES = {
  curd: 'yogurt', dahi: 'yogurt', chawal: 'rice', chana: 'chickpeas', chole: 'chickpeas', rajma: 'kidney beans',
  moong: 'mung', aloo: 'potato', gobi: 'cauliflower', palak: 'spinach', bhindi: 'okra', brinjal: 'eggplant',
  baingan: 'eggplant', methi: 'fenugreek', atta: 'whole wheat flour', besan: 'chickpea flour', ghee: 'butter oil',
  toor: 'pigeon peas', arhar: 'pigeon peas', tuvar: 'pigeon peas', masoor: 'lentils', urad: 'black gram',
  mutton: 'lamb', anda: 'egg', eggs: 'egg', doodh: 'milk', chai: 'tea', kela: 'banana', seb: 'apple', aam: 'mango',
  groundnut: 'peanuts', peanut: 'peanuts', almond: 'almonds', biriyani: 'biryani', briyani: 'biryani',
};
const STOP = new Set(['of', 'with', 'and', 'a', 'an', 'the', 'some', 'plate', 'serving', 'servings', 'my']);

const NUMBER_WORDS = { half: 0.5, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, quarter: 0.25, '½': 0.5, '¼': 0.25 };
const UNIT_WORDS = 'cups?|bowls?|katori|pieces?|pcs|slices?|tbsp|tablespoons?|tsp|teaspoons?|glass(?:es)?|plates?|nos?|medium|large|small';
const UNIT_ALIASES = {
  cups: 'cup', bowls: 'bowl', pieces: 'piece', pcs: 'piece', no: 'piece', nos: 'piece', slices: 'slice',
  tablespoon: 'tbsp', tablespoons: 'tbsp', teaspoon: 'tsp', teaspoons: 'tsp', glasses: 'glass', plates: 'plate',
};

/** "chicken curry 150 g" / "2 chapati" / "1 cup rice" / "200ml milk" → query + amount. */
export function parseFoodText(text) {
  let s = ` ${String(text ?? '').toLowerCase().trim()} `;
  let grams = null; let ml = null; let count = null; let unit = null;
  const g = /\s(\d+(?:\.\d+)?)\s*(g|gm|gms|grams?)\b/.exec(s);
  if (g) { grams = Number(g[1]); s = s.replace(g[0], ' '); }
  const m = /\s(\d+(?:\.\d+)?)\s*(ml|millilitres?|milliliters?)\b/.exec(s);
  if (m) { ml = Number(m[1]); s = s.replace(m[0], ' '); }
  if (grams === null && ml === null) {
    const c = new RegExp(`\\s(\\d+(?:\\.\\d+)?|half|one|two|three|four|five|six|quarter|½|¼)\\s*(${UNIT_WORDS})?\\b`).exec(s);
    if (c) {
      count = NUMBER_WORDS[c[1]] ?? Number(c[1]);
      unit = c[2] ? (UNIT_ALIASES[c[2]] ?? c[2]) : null;
      s = s.replace(c[0], ' ');
    }
  }
  const query = s.replace(/\s+/g, ' ').trim();
  return { query, grams, ml, count, unit };
}

function scoreName(qWords, words, name) {
  let hits = 0;
  let exact = 0;
  for (const q of qWords) {
    if (words.includes(q)) { hits++; exact++; continue; }
    if (words.some((w) => w.startsWith(q) || (q.length > 4 && w.startsWith(q.slice(0, -1))))) hits++;
    else return 0; // every word must match
  }
  const lower = name.toLowerCase();
  const typed = qWords.join(' ');
  let score = hits * 10 + exact * 3;                            // "egg" beats "eggnog"
  const head = lower.split(',')[0].trim();
  if (head === typed || head === `${typed}s` || head === `${typed}es`) score += 9; // "rice" → "Rice, cooked", "apple" → "Apples, raw"
  else if (lower.startsWith(typed)) score += 6;                 // "chicken curry" → "Chicken curry"
  else if (words[0] && words[0].startsWith(qWords[0])) score += 3;
  if (/\bcooked\b/.test(lower)) score += 2;                     // dal, rice, chicken: as eaten
  if (/\bnfs\b|\bboiled\b|\bplain\b|\bwhole\b|\braw\b/.test(lower)) score += 1; // the everyday version
  if (/\bdried\b|\bcreamed\b|\bdehydrated\b|\bcanned\b|\bfrozen\b|\bpowder\b/.test(lower)) score -= 2;
  score -= Math.min(6, words.length * 0.4);                     // prefer short, plain names
  return score;
}

function expand(query) {
  const words = wordsOf(query).filter((w) => !STOP.has(w));
  return words.flatMap((w) => wordsOf(ALIASES[w] ?? w));
}

/**
 * Best matches for a food name. `library` = ShamFit's own foods
 * ({ id, name, serving_size, calories, protein_g, carbs_g, fat_g, servingGrams }).
 */
export function searchFoods(query, library = [], limit = 8) {
  const qWords = expand(query);
  if (!qWords.length) return [];
  let out = collect(qWords, library);
  // Nothing for every word (e.g. "toor dal"): try again leaving out one word at a time.
  for (let drop = qWords.length - 1; !out.length && qWords.length > 1 && drop >= 0; drop--) {
    out = collect(qWords.filter((_, i) => i !== drop), library);
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit).map((x) => x.item);
}

function collect(qWords, library) {
  const out = [];
  for (const f of library) {
    const sc = scoreName(qWords, wordsOf(f.name), f.name);
    if (sc > 0) out.push({ score: sc + 5, item: libraryItem(f) }); // own foods first when equally good
  }
  for (const f of usdaFoods()) {
    const sc = scoreName(qWords, f.words, f.n);
    if (sc > 0) out.push({ score: sc + (f.s === 'fndds' ? 1 : 0), item: usdaItem(f) });
  }
  return out;
}

/** One match as the app sees it: per-100 g values (when the weight is known) and portions. */
function usdaItem(f) {
  return {
    ref: `usda:${f.i}`, source: 'USDA', name: f.n, category: f.c,
    per100g: { calories: f.k, protein: f.p, carbs: f.cb, fat: f.f },
    perServing: null,
    portions: [
      ...f.po.filter(([label]) => !/guideline|per fl oz/i.test(label)).map(([label, grams]) => ({ label, grams })),
      { label: '100 g', grams: 100 },
    ],
  };
}

function libraryItem(f) {
  const g = f.servingGrams;
  const per = { calories: Number(f.calories), protein: Number(f.protein_g), carbs: Number(f.carbs_g), fat: Number(f.fat_g) };
  return {
    ref: `food:${f.id}`, source: 'ShamFit', name: f.name, category: f.category_name ?? '',
    per100g: g ? { calories: r1((per.calories / g) * 100), protein: r1((per.protein / g) * 100), carbs: r1((per.carbs / g) * 100), fat: r1((per.fat / g) * 100) } : null,
    perServing: { ...per, servingSize: f.serving_size },
    portions: [
      { label: String(f.serving_size), grams: g ?? null },
      ...(g ? [{ label: '100 g', grams: 100 }] : []),
    ],
  };
}

/** Looks a match up again by its ref (so values always come from the server, never the phone). */
export function findByRef(ref, library = []) {
  if (typeof ref !== 'string') return null;
  if (ref.startsWith('usda:')) {
    const f = usdaFoods().find((x) => x.i === ref.slice(5));
    return f ? usdaItem(f) : null;
  }
  if (ref.startsWith('food:')) {
    const f = library.find((x) => x.id === ref.slice(5));
    return f ? libraryItem(f) : null;
  }
  return null;
}

/**
 * Values for an amount of a match: { grams } or { portion: label, count } or { servings }.
 * Returns { grams, label, calories, protein, carbs, fat } or null when it can't be worked out.
 */
export function resolveAmount(item, amount) {
  let grams = null; let label = '';
  if (amount?.grams > 0) {
    grams = amount.grams; label = `${r1(grams)} g`;
  } else if (amount?.portion) {
    const p = item.portions.find((x) => x.label === amount.portion);
    const count = amount.count > 0 ? amount.count : 1;
    if (!p) return null;
    if (p.grams) grams = p.grams * count;
    label = count === 1 ? p.label : `${r1(count)} × ${p.label}`;
    if (!p.grams && item.perServing) return scaleServing(item, count, label);
  } else if (amount?.servings > 0 && item.perServing) {
    return scaleServing(item, amount.servings, `${r1(amount.servings)} × ${item.perServing.servingSize}`);
  }
  if (!(grams > 0) || !item.per100g) return null;
  const x = grams / 100;
  return {
    grams: r1(grams), label,
    calories: Math.round(item.per100g.calories * x), protein: r1(item.per100g.protein * x),
    carbs: r1(item.per100g.carbs * x), fat: r1(item.per100g.fat * x),
  };
}

function scaleServing(item, servings, label) {
  const s = item.perServing;
  return {
    grams: null, label,
    calories: Math.round(s.calories * servings), protein: r1(s.protein * servings), carbs: r1(s.carbs * servings), fat: r1(s.fat * servings),
  };
}

/** A sensible default amount for a parsed request ("150 g", "2 pieces", or the first portion). */
export function defaultAmount(item, parsed) {
  if (parsed.grams) return { grams: parsed.grams };
  if (parsed.ml) return { grams: parsed.ml }; // ~1 g per ml for drinks and curries
  const count = parsed.count ?? 1;
  // "glass" / "katori" / "bowl" → the cup portion when the food has no such portion.
  const unit = parsed.unit && ({ glass: 'cup', katori: 'cup', bowl: 'cup', plate: 'cup' }[parsed.unit] ?? parsed.unit);
  const byUnit = unit && (item.portions.find((p) => p.label.toLowerCase().includes(parsed.unit))
    ?? item.portions.find((p) => p.label.toLowerCase().includes(unit)));
  // Otherwise a natural single item ("1 medium", "1 piece", "1 egg") rather than "1 cup, mashed".
  const headWord = wordsOf(item.name)[0]?.replace(/e?s$/, '') ?? 'x';
  const natural = [/medium/i, new RegExp(`^1 ${headWord}`, 'i'), /\bpiece\b|\bitem\b|\bfruit\b|\begg\b|individual|serving/i, /small/i, /large/i, /slice/i]
    .map((re) => item.portions.find((p) => p.grams && re.test(p.label)))
    .find(Boolean);
  const first = byUnit ?? natural ?? item.portions.find((p) => p.grams && p.label !== '100 g') ?? item.portions[0];
  return { portion: first.label, count };
}
