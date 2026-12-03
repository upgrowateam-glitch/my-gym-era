// Free nutrition auto-fill: type a food name (with an amount if you like —
// "chicken curry 150 g", "2 chapati", "1 glass milk") and pick a match.
// Calories, protein, carbs and fat are worked out for the amount chosen.
// Matches come from ShamFit's own food list and the free USDA FoodData Central list.

import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ApiError } from '@/lib/api';
import { lookupApi, matchValues, round1, type FoodMatch, type Macros } from '@/lib/nutrition';
import { MacroChips } from '@/components/nutrition/NutritionUI';
import type { Palette } from '@/components/ui/UI';

export type LookupAmount = { grams: number } | { portion: string; count: number };
export type LookupValues = Macros & { grams: number | null; label: string };

const GRAMS = '__grams__';

export function FoodLookup({ p, placeholder, confirmLabel, busy, onConfirm, autoFocus }: {
  p: Palette;
  placeholder?: string;
  confirmLabel: string;
  busy?: boolean;
  autoFocus?: boolean;
  onConfirm: (match: FoodMatch, amount: LookupAmount, values: LookupValues) => void;
}) {
  const [text, setText] = useState('');
  const [results, setResults] = useState<FoodMatch[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<FoodMatch | null>(null);

  // Search a moment after typing stops.
  useEffect(() => {
    const q = text.trim();
    let live = true;
    const t = setTimeout(() => {
      if (q.length < 2) { setResults(null); setLoading(false); return; }
      setLoading(true); setError(null);
      lookupApi.search(q)
        .then((r) => { if (live) setResults(r); })
        .catch((e) => { if (live) setError(e instanceof ApiError ? e.message : 'Could not search. Check your internet.'); })
        .finally(() => { if (live) setLoading(false); });
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [text]);

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: p.border, borderRadius: 14,
        paddingHorizontal: 12, backgroundColor: p.elevated }}>
        <Ionicons name="search" size={18} color={p.textSecondary} />
        <TextInput value={text} onChangeText={(t) => { setText(t); setPicked(null); }} autoFocus={autoFocus}
          placeholder={placeholder ?? 'e.g. chicken curry 150 g, 2 chapati'} placeholderTextColor={p.textSecondary}
          selectionColor={p.accent} maxLength={100} autoCorrect={false} accessibilityLabel="Food name and amount"
          style={{ flex: 1, color: p.text, fontSize: 15.5, paddingVertical: 11, outlineStyle: 'none' } as never} />
        {loading && <ActivityIndicator size="small" color={p.accent} />}
        {!!text && !loading && (
          <Pressable onPress={() => { setText(''); setPicked(null); }} hitSlop={8} accessibilityLabel="Clear">
            <Ionicons name="close-circle" size={18} color={p.textSecondary} />
          </Pressable>
        )}
      </View>
      {error && <Text style={{ color: '#F87171', fontSize: 13 }}>{error}</Text>}

      {picked ? (
        <AmountPicker key={picked.ref} p={p} match={picked} confirmLabel={confirmLabel} busy={busy}
          onBack={() => setPicked(null)} onConfirm={(a, v) => onConfirm(picked, a, v)} />
      ) : results && (
        results.length === 0 ? (
          <Text style={{ color: p.textSecondary, fontSize: 13.5 }}>
            No match found. Try a simpler name (e.g. &quot;dal&quot;, &quot;rice&quot;, &quot;paneer&quot;).
          </Text>
        ) : (
          <View style={{ gap: 6 }}>
            {results.map((m) => (
              <Pressable key={m.ref} onPress={() => setPicked(m)} accessibilityRole="button"
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12,
                  borderWidth: 1, borderColor: p.border, backgroundColor: pressed ? p.elevated : p.card })}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '700' }} numberOfLines={2}>{m.name}</Text>
                  <Text style={{ color: p.textSecondary, fontSize: 12 }} numberOfLines={1}>
                    {m.suggested.label ? `${m.suggested.label} · ` : ''}
                    {m.suggested.calories !== undefined ? `${m.suggested.calories} kcal · ${m.suggested.protein} g protein` : ''}
                  </Text>
                </View>
                <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6,
                  backgroundColor: (m.source === 'ShamFit' ? p.accent : p.textSecondary) + '26' }}>
                  <Text style={{ color: m.source === 'ShamFit' ? p.accent : p.textSecondary, fontSize: 10.5, fontWeight: '800' }}>{m.source}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={p.textSecondary} />
              </Pressable>
            ))}
            <Text style={{ color: p.textSecondary, fontSize: 11 }}>Values: ShamFit food list and USDA FoodData Central (free, public).</Text>
          </View>
        )
      )}
    </View>
  );
}

/** Choose how much: one of the food's portions × a count, or grams. */
function AmountPicker({ p, match, confirmLabel, busy, onBack, onConfirm }: {
  p: Palette; match: FoodMatch; confirmLabel: string; busy?: boolean;
  onBack: () => void; onConfirm: (a: LookupAmount, v: LookupValues) => void;
}) {
  const s = match.suggested.amount;
  const canGrams = !!match.per100g;
  const firstPortion = match.portions.find((x) => x.label !== '100 g')?.label ?? match.portions[0]?.label ?? GRAMS;
  const [mode, setMode] = useState<string>(s.grams ? GRAMS : s.portion ?? firstPortion);
  const [count, setCount] = useState(s.count ?? 1);
  const [gramsText, setGramsText] = useState(String(s.grams ?? match.suggested.grams ?? 100));

  const grams = Number(gramsText.replace(',', '.'));
  const amount: LookupAmount | null = mode === GRAMS
    ? (grams >= 1 && grams <= 5000 ? { grams } : null)
    : { portion: mode, count };
  const values = amount ? matchValues(match, amount) : null;
  const portions = match.portions.filter((x) => x.label !== '100 g');

  return (
    <View style={{ gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: p.accent + '66', backgroundColor: p.card }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <Pressable onPress={onBack} hitSlop={8} accessibilityLabel="Back to results" style={{ paddingTop: 2 }}>
          <Ionicons name="chevron-back" size={20} color={p.accent} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '800' }}>{match.name}</Text>
          <Text style={{ color: p.textSecondary, fontSize: 12 }}>
            {match.per100g ? `100 g = ${Math.round(match.per100g.calories)} kcal` : match.perServing ? `1 serving = ${match.perServing.servingSize}` : ''}
            {' · '}{match.source}
          </Text>
        </View>
      </View>

      <Text style={{ color: p.textSecondary, fontSize: 12.5, fontWeight: '700' }}>HOW MUCH?</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {[...portions.map((x) => ({ value: x.label, label: x.grams ? `${x.label} (${round1(x.grams)} g)` : x.label })),
          ...(canGrams ? [{ value: GRAMS, label: 'Grams' }] : [])].map((o) => {
          const on = o.value === mode;
          return (
            <Pressable key={o.value} onPress={() => setMode(o.value)} accessibilityRole="button" accessibilityState={{ selected: on }}
              style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1,
                borderColor: on ? p.accent : p.border, backgroundColor: on ? p.accent + '22' : 'transparent' }}>
              <Text style={{ color: on ? p.accent : p.textSecondary, fontSize: 12.5, fontWeight: '800' }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {mode === GRAMS ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Round p={p} icon="remove" label="Less" onPress={() => setGramsText(String(Math.max(5, (grams || 0) - 10)))} />
          <TextInput value={gramsText} onChangeText={(t) => setGramsText(t.replace(/[^\d.,]/g, ''))} keyboardType="decimal-pad"
            maxLength={6} selectionColor={p.accent} accessibilityLabel="Grams"
            style={{ width: 80, color: p.text, fontSize: 16, fontWeight: '800', textAlign: 'center', borderWidth: 1, borderColor: p.border,
              borderRadius: 10, paddingVertical: 6, outlineStyle: 'none' } as never} />
          <Text style={{ color: p.text, fontWeight: '700' }}>g</Text>
          <Round p={p} icon="add" label="More" onPress={() => setGramsText(String(Math.min(5000, (grams || 0) + 10)))} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Round p={p} icon="remove" label="Less" onPress={() => setCount((c) => Math.max(0.5, c - 0.5))} />
          <Text style={{ color: p.text, fontSize: 16, fontWeight: '800', minWidth: 36, textAlign: 'center' }}>{round1(count)}</Text>
          <Round p={p} icon="add" label="More" onPress={() => setCount((c) => Math.min(20, c + 0.5))} />
          <Text style={{ color: p.textSecondary, fontSize: 13, flex: 1 }} numberOfLines={2}>× {mode}</Text>
        </View>
      )}

      {values ? (
        <View style={{ gap: 6 }}>
          <Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>
            {values.label}{values.grams && !/\bg$/.test(values.label) ? ` · ${values.grams} g` : ''} = {values.calories} kcal
          </Text>
          <MacroChips m={{ protein: values.protein, carbs: values.carbs, fat: values.fat }} />
        </View>
      ) : (
        <Text style={{ color: '#FBBF24', fontSize: 13 }}>Enter an amount between 1 and 5000 g.</Text>
      )}

      <Pressable disabled={!values || !amount || busy} onPress={() => amount && values && onConfirm(amount, values)} accessibilityRole="button"
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 46, borderRadius: 14,
          backgroundColor: p.accent, opacity: !values || busy ? 0.5 : 1 }}>
        {busy ? <ActivityIndicator color={p.onAccent} /> : <Ionicons name="checkmark" size={18} color={p.onAccent} />}
        <Text style={{ color: p.onAccent, fontSize: 15, fontWeight: '800' }}>{confirmLabel}</Text>
      </Pressable>
    </View>
  );
}

function Round({ p, icon, label, onPress }: { p: Palette; icon: 'add' | 'remove'; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={6}
      style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: p.elevated }}>
      <Ionicons name={icon} size={18} color={p.accent} />
    </Pressable>
  );
}
