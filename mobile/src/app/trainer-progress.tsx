// Trainer Progress Details — full view of all assigned clients' weekly progress,
// workouts, meals, weight, BMI, and walking steps / km.

import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { homeRouteFor, useAuth } from '@/lib/auth';
import { progressApi, type ClientProgressSummary } from '@/lib/progress';
import { formatSteps } from '@/lib/walks';
import { useApi } from '@/lib/useApi';
import { BMI_INFO } from '@/lib/fitness';
import { Chips, Field, Notice } from '@/components/ui/UI';
import { RequireRole } from '@/components/RequireRole';
import {
  AMBER, dashboardStyles, fmt, GREEN, Kpi, KpiRow, Loading, Mini, MiniRow, Muted, Panel, shortDate,
} from '@/components/staff/DashboardUI';
import { TRAINER as p } from '@/theme/palettes';

type FilterMode = 'all' | 'active' | 'walking';

export default function TrainerProgressDetailsRoute() {
  return (
    <RequireRole roles={['trainer']}>
      <TrainerProgressDetails />
    </RequireRole>
  );
}

function TrainerProgressDetails() {
  const { user, masqueradeRole } = useAuth();
  const res = useApi(() => progressApi.trainerOverview(), `progress:trainer:${user?.uid ?? ''}`);
  const d = res.data;

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');

  const back = () => {
    if (router.canGoBack()) router.back();
    else if (user) router.replace(homeRouteFor(user, masqueradeRole));
  };

  const q = search.trim().toLowerCase();
  const filtered: ClientProgressSummary[] = (d?.clients ?? [])
    .filter((c) => {
      if (filter === 'active' && c.activeDays7d === 0) return false;
      if (filter === 'walking' && (c.weekSteps ?? 0) === 0 && (c.weekDistanceKm ?? 0) === 0) return false;
      if (!q) return true;
      return (c.displayName || '').toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      if (filter === 'walking') return (b.weekSteps ?? 0) - (a.weekSteps ?? 0);
      return b.activeDays7d - a.activeDays7d || (a.displayName || a.email).localeCompare(b.displayName || b.email);
    });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={dashboardStyles.page}
        refreshControl={<RefreshControl refreshing={res.loading && !!d} onRefresh={res.reload} tintColor={p.accent} />}
      >
        <View style={{ gap: 16 }}>
          <Pressable
            onPress={back}
            hitSlop={10}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}
          >
            <Ionicons name="chevron-back" size={20} color={p.accent} />
            <Text style={{ color: p.accent, fontWeight: '700', fontSize: 14.5 }}>Back</Text>
          </Pressable>

          <View style={{ gap: 4 }}>
            <Text style={{ color: p.accent, fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>TRAINER · PROGRESS</Text>
            <Text style={{ color: p.text, fontSize: 26, fontWeight: '800' }}>Client progress details</Text>
            {d && (
              <Text style={{ color: p.textSecondary, fontSize: 13.5 }}>
                Week of {shortDate(d.weekStart)} – {shortDate(d.weekEnd)} · Tap any user for full charts &amp; walking history
              </Text>
            )}
          </View>

          {res.error && <Notice text={res.error} />}
          {!d && !res.error ? <Loading /> : d && (
            <>
              <KpiRow>
                <Kpi
                  minWidth={140}
                  icon="people-outline"
                  label="Active (7d)"
                  value={`${d.totals.activeClients7d}/${d.totals.clients}`}
                  note="Assigned clients"
                />
                <Kpi
                  minWidth={140}
                  icon="barbell-outline"
                  label="Workouts done"
                  value={`${d.totals.completedWorkouts}/${d.totals.totalWorkouts}`}
                  note={d.totals.weekExercisesPlanned
                    ? `${Math.round((d.totals.weekExercisesDone / d.totals.weekExercisesPlanned) * 100)}% exercises this wk`
                    : 'This week'}
                />
                <Kpi
                  minWidth={140}
                  icon="nutrition-outline"
                  label="Meals (wk)"
                  value={d.totals.weekMealsPlanned
                    ? `${Math.round((d.totals.weekMealsDone / d.totals.weekMealsPlanned) * 100)}%`
                    : '—'}
                  note={`${fmt(d.totals.weekMealsDone)}/${fmt(d.totals.weekMealsPlanned)} meals`}
                />
                <Kpi
                  minWidth={140}
                  icon="walk-outline"
                  label="Walks (wk)"
                  value={formatSteps(d.totals.weekSteps ?? 0)}
                  note={`${(d.totals.weekDistanceKm ?? 0).toFixed(2)} km · ${formatSteps(d.totals.todaySteps ?? 0)} today`}
                />
              </KpiRow>

              <Field
                p={p}
                label="Search assigned users"
                icon="search-outline"
                value={search}
                onChangeText={setSearch}
                placeholder="Name or email"
                autoCapitalize="none"
              />

              <Chips
                p={p}
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: `All (${d.clients.length})` },
                  { value: 'active', label: `Active (${d.clients.filter((c) => c.activeDays7d > 0).length})` },
                  { value: 'walking', label: 'With walks' },
                ]}
              />

              <Panel title={`Assigned users (${filtered.length})`} icon="trending-up-outline">
                {filtered.length === 0 ? (
                  <Muted>No assigned users match this filter.</Muted>
                ) : (
                  <View style={{ gap: 10 }}>
                    {filtered.map((c) => {
                      const exPct = c.weekExercisesPlanned
                        ? `${Math.round((c.weekExercisesDone / c.weekExercisesPlanned) * 100)}%`
                        : '—';
                      const mealPct = c.weekMealsPlanned
                        ? `${Math.round((c.weekMealsDone / c.weekMealsPlanned) * 100)}%`
                        : '—';
                      const bmiInfo = c.bmiCategory ? BMI_INFO[c.bmiCategory] : null;
                      return (
                        <Pressable
                          key={c.uid}
                          onPress={() => router.push(`/member/${c.uid}`)}
                          accessibilityRole="button"
                          style={({ pressed }) => ({
                            padding: 14,
                            borderRadius: 14,
                            borderWidth: 1,
                            borderColor: p.border,
                            backgroundColor: pressed ? p.elevated : p.bg,
                            gap: 10,
                          })}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '800' }} numberOfLines={1}>
                                {c.displayName || c.email}
                              </Text>
                              <Text style={{ color: p.textSecondary, fontSize: 12 }} numberOfLines={1}>
                                {c.lastActivityDate ? `Last active ${shortDate(c.lastActivityDate)}` : 'No recent activity'}
                                {c.photosCount > 0 ? ` · ${c.photosCount} progress photo${c.photosCount === 1 ? '' : 's'}` : ''}
                              </Text>
                            </View>
                            <View
                              style={{
                                paddingHorizontal: 10,
                                paddingVertical: 4,
                                borderRadius: 999,
                                backgroundColor: c.activeDays7d > 0 ? GREEN + '1F' : p.elevated,
                              }}
                            >
                              <Text style={{ color: c.activeDays7d > 0 ? GREEN : p.textSecondary, fontSize: 12, fontWeight: '800' }}>
                                {c.activeDays7d}/7d active
                              </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={18} color={p.textSecondary} />
                          </View>

                          <MiniRow>
                            <Mini
                              label="Weight"
                              value={c.currentWeightKg !== null ? `${c.currentWeightKg} kg` : '—'}
                            />
                            <Mini
                              label="BMI"
                              value={c.bmi !== null ? `${c.bmi.toFixed(1)}${bmiInfo ? ` (${bmiInfo.label})` : ''}` : '—'}
                            />
                            <Mini
                              label="Workouts"
                              value={`${c.completedWorkouts}/${c.totalWorkouts} (${exPct})`}
                            />
                            <Mini label="Meals (wk)" value={mealPct} />
                            <Mini
                              label="Walks (wk)"
                              value={`${formatSteps(c.weekSteps ?? 0)} · ${(c.weekDistanceKm ?? 0).toFixed(2)} km`}
                              warn={(c.weekSteps ?? 0) === 0 && c.activeDays7d === 0}
                            />
                          </MiniRow>
                          {(c.todaySteps ?? 0) > 0 && (
                            <Text style={{ color: AMBER, fontSize: 12, fontWeight: '700' }}>
                              Today&apos;s walk: {formatSteps(c.todaySteps ?? 0)} steps · {(c.todayDistanceKm ?? 0).toFixed(2)} km
                            </Text>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </Panel>
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
