// Shared User Workouts & Nutrition sections (rendered inside the Wellness tab
// as well as /workouts and /nutrition deep-link routes).

import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useApi } from '@/lib/useApi';
import { workouts } from '@/lib/workouts';
import { plansApi } from '@/lib/nutrition';
import { WorkoutSections } from '@/components/library/WorkoutList';
import { PlanView } from '@/components/nutrition/NutritionUI';
import { Button, Card, Notice, SectionTitle, type Palette } from '@/components/ui/UI';
import { Loading } from '@/components/staff/DashboardUI';

export function UserWorkoutsSection({
  p,
  data,
}: {
  p: Palette;
  data?: ReturnType<typeof useApi<Awaited<ReturnType<typeof workouts.of>>>>;
}) {
  const owned = useApi(() => workouts.of('me'), 'workouts:me');
  const feed = data ?? owned;
  const list = feed.data ?? [];
  const done = list.filter((w) => w.completed).length;

  return (
    <>
      {feed.error && <Notice text={feed.error} />}
      {!feed.data && !feed.error && <Loading />}
      {feed.data && list.length > 0 && (
        <Card p={p} style={{ flexDirection: 'row', gap: 10 }}>
          <Stat p={p} label="Sent to you" value={list.length} />
          <Stat p={p} label="Completed" value={done} />
          <Stat p={p} label="To do" value={list.length - done} />
        </Card>
      )}
      {feed.data && <WorkoutSections p={p} list={list} emptyText="No workouts yet. Your trainer will send them here." />}
    </>
  );
}

export function UserNutritionSection({
  p,
  data,
}: {
  p: Palette;
  data?: ReturnType<typeof useApi<Awaited<ReturnType<typeof plansApi.of>>>>;
}) {
  const owned = useApi(() => plansApi.of('me'), 'nutrition-plans:me');
  const feed = data ?? owned;
  const current = feed.data?.current ?? null;
  const history = feed.data?.history ?? [];

  return (
    <>
      {feed.error && <Notice text={feed.error} />}
      {!feed.data && !feed.error && <Loading />}
      {feed.data && !current && (
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 30 }}>
          <Ionicons name="nutrition-outline" size={34} color={p.textSecondary} />
          <Text style={{ color: p.textSecondary, textAlign: 'center' }}>No nutrition plan yet. Your trainer will send it here.</Text>
        </View>
      )}
      {current && (
        <>
          <View>
            <Text style={{ color: p.text, fontSize: 19, fontWeight: '800' }}>{current.title}</Text>
            <Text style={{ color: p.textSecondary, fontSize: 13 }}>
              Your plan for every day{current.sentByName ? ` · from ${current.sentByName}` : ''} · since{' '}
              {new Date(current.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
            </Text>
          </View>
          <PlanView p={p} plan={current} />
          <Button p={p} kind="outline" icon="chatbubbles-outline" label="Ask diet doubt to trainer"
            onPress={() => router.push({ pathname: '/chat/[id]', params: { id: 'me', topic: 'diet' } })} />
          <Text style={{ color: p.textSecondary, fontSize: 12, textAlign: 'center' }} onPress={() => router.push('/photo-credits')}>
            Food photos: <Text style={{ color: p.accent }}>credits</Text>
          </Text>
        </>
      )}
      {history.length > 0 && (
        <>
          <SectionTitle p={p}>Earlier plans</SectionTitle>
          {history.map((h) => (
            <Pressable key={h.id} onPress={() => router.push(`/nutrition/${h.id}`)} accessibilityRole="button"
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1,
                borderColor: p.border, backgroundColor: pressed ? p.elevated : p.card,
              })}>
              <Ionicons name="document-text-outline" size={20} color={p.textSecondary} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: p.text, fontWeight: '700' }} numberOfLines={1}>{h.title}</Text>
                <Text style={{ color: p.textSecondary, fontSize: 12.5 }}>
                  {new Date(h.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} · {h.totals.calories} kcal
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={p.textSecondary} />
            </Pressable>
          ))}
        </>
      )}
    </>
  );
}

function Stat({ p, label, value }: { p: Palette; label: string; value: number }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <Text style={{ color: p.text, fontSize: 22, fontWeight: '800' }}>{value}</Text>
      <Text style={{ color: p.textSecondary, fontSize: 12.5 }}>{label}</Text>
    </View>
  );
}
