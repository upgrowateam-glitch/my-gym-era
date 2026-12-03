// User → Today: the plan for one day — the workout's exercises (sets, reps,
// rest) and the meals in time order. Tick each exercise and each meal as you
// go; the trainer sees how much was followed. Days of the past week and
// tomorrow can be opened too (ticking: the last 7 days only).
// "I also ate…" adds food that was not in the plan (values worked out from the
// typed name and amount); it counts in the day and the trainer sees it.

import { useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View, type ScrollViewInstance } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ApiError } from '@/lib/api';
import { useApi } from '@/lib/useApi';
import { dayLabel, exerciseText, MAX_MEAL_PHOTOS, todayApi, todayKey, uploadMealPhoto, workouts, type FoodExtra, type Workout } from '@/lib/workouts';
import { amountText, mealOf, plansApi, scaled, servingsText, timeText, DEFAULT_MEAL_TIMES, type FoodMatch, type Meal } from '@/lib/nutrition';
import { FoodPicture, mealsInTimeOrder } from '@/components/nutrition/NutritionUI';
import { MealPhotoSheet, type MealPhotoChoice } from '@/components/nutrition/MealPhotoSheet';
import { FoodExtraSheet } from '@/components/nutrition/FoodExtraSheet';
import type { LookupAmount } from '@/components/nutrition/FoodLookup';
import { ClientHeaderActions } from '@/components/notifications/NotificationBell';
import { Notice, Page } from '@/components/ui/UI';
import { Loading } from '@/components/staff/DashboardUI';
import { USER as p } from '@/theme/palettes';

const GREEN = '#4ADE80';

function shift(date: string, n: number) {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + n);
  return todayKey(d);
}

export default function Today() {
  const today = todayKey();
  const [date, setDate] = useState(today);
  const diet = useApi(() => plansApi.of('me').then((r) => r.current), 'nutrition-plans:current:me');
  return (
    // key: each date loads on its own (a fresh screen for each day).
    <DayScreen key={date} date={date} setDate={setDate} diet={diet} />
  );
}

function DayScreen({ date, setDate, diet }: {
  date: string; setDate: (d: string) => void;
  diet: ReturnType<typeof useApi<Awaited<ReturnType<typeof plansApi.of>>['current']>>;
}) {
  // The day strip opens scrolled so the selected day is visible.
  const strip = useRef<ScrollViewInstance>(null);
  const today = todayKey();
  const day = useApi(() => todayApi.day('me', date), `today:day:${date}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const future = date > today;
  const canTick = !future && date >= shift(today, -6);

  const d = day.data?.date === date ? day.data : null;
  const plan = diet.data ?? null;
  const meals = plan ? mealsInTimeOrder(plan).filter((m) => plan.items.some((i) => i.meal === m.value)) : [];
  const doneMeals = new Set(d?.mealsDone.map((m) => m.meal) ?? []);
  const mealPhotos = (meal: string) => d?.mealsDone.find((m) => m.meal === meal)?.photoUrls ?? [];
  const exercises = d?.workouts.flatMap((w) => w.items) ?? [];
  const exDone = exercises.filter((i) => i.completedAt).length;
  const total = exercises.length + meals.length;
  const done = exDone + meals.filter((m) => doneMeals.has(m.value)).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const extras = d?.extras ?? [];
  const extrasOf = (meal: string) => extras.filter((x) => x.meal === meal);
  const extraKcal = Math.round(extras.reduce((n, x) => n + x.calories, 0));
  // Extras for meals that are not in the diet plan (or when there is no plan).
  const otherExtras = extras.filter((x) => !meals.some((m) => m.value === x.meal));

  const [extraFor, setExtraFor] = useState<Meal | null>(null);
  const [extraBusy, setExtraBusy] = useState(false);
  const [extraError, setExtraError] = useState<string | null>(null);

  async function addExtra(meal: Meal, match: FoodMatch, amount: LookupAmount) {
    setExtraBusy(true); setExtraError(null);
    try {
      const r = await todayApi.addExtra({ date, meal, ref: match.ref, amount });
      day.setData((cur) => (cur ? { ...cur, extras: r.extras } : cur));
      setExtraFor(null);
    } catch (e) {
      setExtraError(e instanceof ApiError ? e.message : 'Could not add. Please try again.');
    } finally { setExtraBusy(false); }
  }

  async function removeExtra(x: FoodExtra) {
    setBusy(x.id); setError(null);
    try {
      const r = await todayApi.removeExtra(x.id);
      day.setData((cur) => (cur ? { ...cur, extras: r.extras } : cur));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not remove. Please try again.');
    } finally { setBusy(null); }
  }

  const extraRow = (x: FoodExtra) => (
    <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 36, opacity: busy === x.id ? 0.5 : 1 }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: p.accent + '22' }}>
        <Ionicons name="add" size={16} color={p.accent} />
      </View>
      <Text style={{ flex: 1, color: p.text, fontSize: 13.5 }} numberOfLines={2}>
        {x.name} · <Text style={{ color: p.textSecondary }}>{x.amountLabel}</Text>
      </Text>
      <Text style={{ color: p.textSecondary, fontSize: 12.5 }}>{Math.round(x.calories)}</Text>
      {canTick && (
        <Pressable onPress={() => removeExtra(x)} hitSlop={8} accessibilityLabel={`Remove ${x.name}`}>
          <Ionicons name="close-circle-outline" size={20} color={p.textSecondary} />
        </Pressable>
      )}
    </View>
  );
  const alsoAte = (meal: Meal, label = 'I also ate…') => canTick && (
    <Pressable onPress={() => { setExtraError(null); setExtraFor(meal); }} accessibilityRole="button" hitSlop={4}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginLeft: 36, paddingHorizontal: 10, paddingVertical: 5,
        borderRadius: 999, borderWidth: 1, borderStyle: 'dashed', borderColor: p.accent + '88' }}>
      <Ionicons name="add" size={15} color={p.accent} />
      <Text style={{ color: p.accent, fontSize: 12.5, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );

  async function tickExercise(w: Workout, itemId: string, on: boolean) {
    setBusy(itemId); setError(null);
    try {
      const updated = await workouts.setDone(w.id, itemId, on);
      day.setData((cur) => (cur ? { ...cur, workouts: cur.workouts.map((x) => (x.id === w.id ? updated : x)) } : cur));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save. Please try again.');
    } finally { setBusy(null); }
  }

  // Tapping a meal that is not eaten yet first asks for photos of it; an eaten
  // meal has a small camera button to add more photos later.
  const [photoFor, setPhotoFor] = useState<{ meal: string; label: string; adding: boolean } | null>(null);

  async function eatWithPhoto(meal: string, choice: MealPhotoChoice) {
    if (choice === 'none') { await tickMeal(meal, true); return; }
    setError(null);
    try {
      if (choice === 'camera' && Platform.OS !== 'web') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) { setError('Allow the camera in your phone settings to take a meal photo.'); return; }
      }
      const room = Math.max(1, MAX_MEAL_PHOTOS - mealPhotos(meal).length);
      const res = choice === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
        // Gallery: pick several photos at once.
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, allowsMultipleSelection: true, selectionLimit: room, orderedSelection: true });
      const picked = (res.canceled ? [] : res.assets ?? []).slice(0, room);
      if (!picked.length) return;
      setBusy(meal);
      const urls: string[] = [];
      for (const asset of picked) urls.push(await uploadMealPhoto(asset));
      await tickMeal(meal, true, urls);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not add the photo. Please try again.');
      setBusy(null);
    }
  }

  async function tickMeal(meal: string, on: boolean, photoUrls?: string[]) {
    setBusy(meal); setError(null);
    try {
      const r = await todayApi.tickMeal(date, meal, on, photoUrls);
      day.setData((cur) => (cur ? { ...cur, mealsDone: r.mealsDone } : cur));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save. Please try again.');
    } finally { setBusy(null); }
  }

  return (
    <Page p={p} kicker="SHAMFIT" title="Today" right={<ClientHeaderActions p={p} />}
      onRefresh={() => { void day.reload(); void diet.reload(); }} refreshing={day.loading && !!d}>
      {/* Day strip: last 6 days, today, tomorrow */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}
        ref={strip} onContentSizeChange={() => {
          // Show the selected day (each chip is 54 wide + 8 gap); today is the 7th of 8.
          const idx = Array.from({ length: 8 }, (_, i) => shift(today, i - 6)).indexOf(date);
          strip.current?.scrollTo({ x: Math.max(0, idx * 62 - 120), animated: false });
        }}>
        {Array.from({ length: 8 }, (_, i) => shift(today, i - 6)).map((x) => {
          const on = x === date;
          const dt = new Date(`${x}T00:00:00`);
          return (
            <Pressable key={x} onPress={() => setDate(x)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={{ width: 54, alignItems: 'center', paddingVertical: 8, borderRadius: 16, borderWidth: 1,
                borderColor: on ? p.accent : p.border, backgroundColor: on ? p.accent : p.card }}>
              <Text style={{ color: on ? p.onAccent : p.textSecondary, fontSize: 11.5, fontWeight: '700' }}>
                {x === today ? 'Today' : dt.toLocaleDateString('en-GB', { weekday: 'short' })}
              </Text>
              <Text style={{ color: on ? p.onAccent : p.text, fontSize: 17, fontWeight: '800' }}>{dt.getDate()}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {(day.error || diet.error) && <Notice text={(day.error ?? diet.error)!} />}
      {error && <Notice text={error} />}
      {!d && !day.error && <Loading />}

      {d && (
        <>
          {/* Progress */}
          <View style={{ padding: 16, borderRadius: 18, borderWidth: 1, borderColor: p.border, backgroundColor: p.card, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 58, height: 58, borderRadius: 29, borderWidth: 5, borderColor: pct === 100 ? GREEN : p.accent,
                alignItems: 'center', justifyContent: 'center', opacity: total ? 1 : 0.4 }}>
                <Text style={{ color: p.text, fontWeight: '800', fontSize: 15 }}>{pct}%</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: p.text, fontSize: 17, fontWeight: '800' }}>{dayLabel(date)}</Text>
                <Text style={{ color: p.textSecondary, fontSize: 13 }}>
                  {total === 0 ? 'Nothing planned for this day.'
                    : `${exDone}/${exercises.length} exercises · ${meals.filter((m) => doneMeals.has(m.value)).length}/${meals.length} meals`}
                </Text>
                {extras.length > 0 && (
                  <Text style={{ color: p.accent, fontSize: 12.5, fontWeight: '700' }}>+ {extraKcal} kcal extra food ({extras.length})</Text>
                )}
                {pct === 100 && total > 0 && <Text style={{ color: GREEN, fontWeight: '800', fontSize: 13 }}>All done — great job! 💪</Text>}
              </View>
            </View>
            {future && <Text style={{ color: p.textSecondary, fontSize: 12.5 }}>This is a future day — you can tick it on the day.</Text>}
            {!future && !canTick && <Text style={{ color: p.textSecondary, fontSize: 12.5 }}>Older than a week — shown for reference.</Text>}
          </View>

          {/* Workout */}
          <Text style={st.section}>WORKOUT</Text>
          {d.workouts.length === 0 ? (
            <View style={st.card}>
              <Text style={{ color: p.textSecondary }}>No workout this day — rest and recover. 😴</Text>
            </View>
          ) : d.workouts.map((w) => (
            <View key={w.id} style={[st.card, { gap: 4 }]}>
              <Pressable onPress={() => router.push(`/workout/${w.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <Ionicons name="barbell-outline" size={20} color={p.accent} />
                <Text style={{ flex: 1, color: p.text, fontSize: 16.5, fontWeight: '800' }}>{w.title}</Text>
                <Text style={{ color: p.accent, fontSize: 13, fontWeight: '700' }}>Videos ›</Text>
              </Pressable>
              {w.note ? <Text style={{ color: p.textSecondary, fontSize: 13, marginBottom: 4 }}>{w.note}</Text> : null}
              {w.items.map((item) => {
                const ok = !!item.completedAt;
                return (
                  <Pressable key={item.id} disabled={!canTick || busy === item.id} onPress={() => tickExercise(w, item.id, !ok)}
                    accessibilityRole="checkbox" accessibilityState={{ checked: ok }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9, opacity: busy === item.id ? 0.5 : 1 }}>
                    <Ionicons name={ok ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={ok ? GREEN : canTick ? p.accent : p.textSecondary} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: p.text, fontSize: 15, fontWeight: '700', textDecorationLine: ok ? 'line-through' : 'none' }}>{item.title}</Text>
                      {exerciseText(item) ? <Text style={{ color: p.accent, fontSize: 13, fontWeight: '700' }}>{exerciseText(item)}</Text> : null}
                      {item.note ? <Text style={{ color: p.textSecondary, fontSize: 12.5 }}>{item.note}</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}

          {/* Meals */}
          <Text style={st.section}>MEALS</Text>
          {!plan ? (
            <View style={st.card}><Text style={{ color: p.textSecondary }}>No diet plan yet. Your trainer will send it.</Text></View>
          ) : meals.map((m) => {
            const items = plan.items.filter((i) => i.meal === m.value);
            const kcal = Math.round(items.reduce((n, i) => n + i.calories * i.servings, 0));
            const mine = extrasOf(m.value);
            const mineKcal = Math.round(mine.reduce((n, x) => n + x.calories, 0));
            const ok = doneMeals.has(m.value);
            return (
              <Pressable key={m.value} disabled={!canTick || busy === m.value} onPress={() => (ok ? tickMeal(m.value, false) : setPhotoFor({ meal: m.value, label: m.label, adding: false }))}
                accessibilityRole="checkbox" accessibilityState={{ checked: ok }}
                style={[st.card, { gap: 8, borderColor: ok ? GREEN + '77' : p.border, opacity: busy === m.value ? 0.5 : 1 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name={ok ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={ok ? GREEN : canTick ? p.accent : p.textSecondary} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: p.text, fontSize: 16, fontWeight: '800' }}>{m.label}</Text>
                    <Text style={{ color: p.accent, fontSize: 12.5, fontWeight: '700' }}>
                      {timeText(plan.mealTimes[m.value] ?? DEFAULT_MEAL_TIMES[m.value])} · {kcal} kcal{mineKcal ? ` + ${mineKcal} extra` : ''}
                    </Text>
                  </View>
                  {ok && <Text style={{ color: GREEN, fontWeight: '800', fontSize: 12.5 }}>Eaten</Text>}
                  {ok && canTick && mealPhotos(m.value).length < MAX_MEAL_PHOTOS && (
                    <Pressable onPress={() => setPhotoFor({ meal: m.value, label: m.label, adding: true })} hitSlop={8}
                      accessibilityLabel={`Add photos of ${m.label}`}
                      style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: p.elevated }}>
                      <Ionicons name="camera-outline" size={18} color={p.accent} />
                    </Pressable>
                  )}
                </View>
                {items.map((i) => (
                  <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 36 }}>
                    <FoodPicture p={p} name={i.name} imageUrl={i.imageUrl} size={30} />
                    <Text style={{ flex: 1, color: p.textSecondary, fontSize: 13.5 }} numberOfLines={1}>
                      {i.amount && i.amountUnit ? `${i.name} · ${amountText(i)}` : `${servingsText(i.servings)} × ${i.name} (${i.servingSize})`}
                    </Text>
                    <Text style={{ color: p.textSecondary, fontSize: 12.5 }}>{scaled(i, i.servings).calories}</Text>
                  </View>
                ))}
                {mine.map(extraRow)}
                {alsoAte(m.value)}
                {ok && mealPhotos(m.value).length > 0 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginLeft: 36 }} contentContainerStyle={{ gap: 8 }}>
                    {mealPhotos(m.value).map((url, n) => (
                      <Image key={url + n} source={{ uri: url }} style={{ width: mealPhotos(m.value).length === 1 ? 220 : 130, height: 120, borderRadius: 12 }}
                        contentFit="cover" cachePolicy="memory-disk" accessibilityLabel={`Photo ${n + 1} of ${m.label}`} />
                    ))}
                  </ScrollView>
                ) : null}
              </Pressable>
            );
          })}

          {/* Food eaten outside the planned meals (or with no plan yet) */}
          {(otherExtras.length > 0 || canTick) && (
            <View style={[st.card, { gap: 8 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons name="fast-food-outline" size={22} color={p.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: p.text, fontSize: 16, fontWeight: '800' }}>{plan ? 'Other food' : 'Food you ate'}</Text>
                  <Text style={{ color: p.textSecondary, fontSize: 12.5 }}>
                    {otherExtras.length ? `${Math.round(otherExtras.reduce((n, x) => n + x.calories, 0))} kcal` : 'Snacks or meals not in your plan'}
                  </Text>
                </View>
              </View>
              {otherExtras.map((x) => (
                <View key={x.id} style={{ gap: 2 }}>
                  <Text style={{ color: p.textSecondary, fontSize: 11.5, fontWeight: '700', paddingLeft: 36 }}>{mealOf(x.meal as Meal).label}</Text>
                  {extraRow(x)}
                </View>
              ))}
              {alsoAte((meals.length ? 'evening_snack' : 'lunch') as Meal, 'Add food you ate')}
            </View>
          )}
        </>
      )}
      <FoodExtraSheet p={p} meal={extraFor} busy={extraBusy} error={extraError} onClose={() => setExtraFor(null)} onAdd={addExtra} />
      <MealPhotoSheet p={p} mealLabel={photoFor?.label ?? null} adding={!!photoFor?.adding} onClose={() => setPhotoFor(null)}
        onChoose={(c) => { if (photoFor) void eatWithPhoto(photoFor.meal, c); }} />
    </Page>
  );
}

const st = {
  section: { color: p.textSecondary, fontSize: 12.5, fontWeight: '800' as const, letterSpacing: 1.2, marginTop: 4 },
  card: { padding: 14, borderRadius: 18, borderWidth: 1, borderColor: p.border, backgroundColor: p.card },
};
