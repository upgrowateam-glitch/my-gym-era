// Trainer → Home: a friendly start screen — your clients at a glance (how
// active each was this week), what needs attention, this week's numbers and
// quick actions. The detailed lists and numbers are on Trainer → Dashboard.
// A trainer only ever sees their own users — the server enforces this.

import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { progressApi } from '@/lib/progress';
import { formatSteps } from '@/lib/walks';
import { subscribeChatEvent } from '@/lib/socket';
import { useApi } from '@/lib/useApi';
import { todayKey } from '@/lib/workouts';
import type { TrainerUser } from '@/lib/types';
import { Button, Notice } from '@/components/ui/UI';
import { useMasqueradeSwitch } from '@/components/staff/MasqueradeSwitch';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import {
  ACCENTS, dashboardStyles, fmt, Grid, Hero, HomeActionStrip, TRAINER_HERO_IMAGE, TWO_COLUMNS_MIN,
} from '@/components/staff/DashboardUI';
import { AttentionList, HomeSection, PeopleStrip, TodayTiles } from '@/components/staff/HomeUI';
import { greeting } from '@/components/staff/greeting';
import { TRAINER as p } from '@/theme/palettes';

interface TrainerStats { users: number; onboarding: number; unreadMessages: number }

/** Days since a YYYY-MM-DD date (null = never active). */
function daysSince(date: string | null) {
  if (!date) return null;
  const a = new Date(`${date}T00:00:00`).getTime();
  const b = new Date(`${todayKey()}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

export default function TrainerHome() {
  const { user } = useAuth();
  const { actingAsTrainer, adminLabel, switchToAdmin } = useMasqueradeSwitch();
  const data = useApi(async () => {
    const [stats, list, progress] = await Promise.all([
      api.get<TrainerStats>('/api/trainer/stats'),
      api.get<{ users: TrainerUser[] }>('/api/trainer/users'),
      progressApi.trainerOverview(),
    ]);
    return { stats, users: list.users, progress };
  }, `home:trainer:${user?.uid ?? ''}`);
  const d = data.data;

  // New messages change the "unread" count live.
  const reload = data.reload;
  useEffect(() => {
    const sync = () => { reload(); };
    const u1 = subscribeChatEvent('message:new', sync);
    const u2 = subscribeChatEvent('chat:updated', sync);
    return () => { u1(); u2(); };
  }, [reload]);

  const [width, setWidth] = useState(0);
  const twoCols = width >= TWO_COLUMNS_MIN;
  const first = user?.displayName?.split(' ')[0] || 'Coach';
  const clients = d?.progress.clients ?? [];
  const quiet = clients.filter((c) => { const n = daysSince(c.lastActivityDate); return n === null || n >= 3; });
  const t = d?.progress.totals;
  const exPct = t?.weekExercisesPlanned ? `${Math.round((t.weekExercisesDone / t.weekExercisesPlanned) * 100)}%` : '–';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={dashboardStyles.page}
        refreshControl={<RefreshControl refreshing={data.loading && !!d} onRefresh={data.reload} tintColor={p.accent} />}>
        <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 22 }}>
          <Hero
            wide={twoCols}
            image={TRAINER_HERO_IMAGE}
            badge="TRAINER · HOME"
            badgeIcon="home-outline"
            accentColor={ACCENTS.trainer}
            headerRight={<NotificationBell p={p} />}
            hello={`${greeting()}, ${first}`}
            title="Ready to coach today?"
          >
            {actingAsTrainer && (
              <Button p={p} small kind="outline" label={`Switch to ${adminLabel}`} icon="shield-checkmark-outline"
                onPress={() => void switchToAdmin()} />
            )}
          </Hero>
          {data.error && <Notice text={data.error} />}

          <HomeSection title="Your clients this week" action={{ label: 'Dashboard', onPress: () => router.push('/trainer/dashboard') }}>
            <PeopleStrip
              people={clients.map((c) => ({
                id: c.uid, name: c.displayName || c.email, level: c.activeDays7d / 7, caption: `${c.activeDays7d}/7 days`,
              }))}
              onPress={(id) => router.push(`/member/${id}`)}
              empty={d ? 'No users assigned to you yet. Your admin will assign users to you.' : 'Loading…'}
            />
          </HomeSection>

          <Grid twoCols={twoCols}>
            <HomeSection title="Needs your attention">
              <AttentionList loading={!d} items={[
                {
                  icon: 'chatbubbles-outline', title: 'Unread messages', count: d?.stats.unreadMessages ?? 0,
                  detail: 'Reply to your users.', onPress: () => router.push('/trainer/messages'),
                },
                {
                  icon: 'moon-outline', title: 'Quiet for 3+ days', count: quiet.length,
                  detail: quiet.length ? quiet.slice(0, 3).map((c) => (c.displayName || c.email).split(' ')[0]).join(', ') + (quiet.length > 3 ? '…' : '') : '',
                  onPress: () => router.push('/trainer-progress'),
                },
                {
                  icon: 'clipboard-outline', title: 'Profiles not finished', count: d?.stats.onboarding ?? 0,
                  detail: 'They still need to fill in the fitness profile.', onPress: () => router.push('/trainer/dashboard'),
                },
              ]} />
            </HomeSection>
            <HomeSection title="This week">
              <TodayTiles tiles={[
                { icon: 'people-outline', label: 'Active users', value: t ? `${fmt(t.activeClients7d)}/${fmt(t.clients)}` : '–', note: 'last 7 days' },
                { icon: 'barbell-outline', label: 'Exercises done', value: exPct, note: 'of planned' },
                { icon: 'nutrition-outline', label: 'Meals followed', value: t?.weekMealsPlanned ? `${Math.round((t.weekMealsDone / t.weekMealsPlanned) * 100)}%` : '–', note: 'of planned' },
                { icon: 'walk-outline', label: 'Steps', value: t ? formatSteps(t.weekSteps ?? 0) : '–', note: t ? `${(t.weekDistanceKm ?? 0).toFixed(1)} km walked` : '' },
              ]} />
            </HomeSection>
          </Grid>

          <HomeSection title="Quick actions">
            <HomeActionStrip accentColor={ACCENTS.trainer} items={[
              { icon: 'calendar-outline', label: 'Weekly plan', detail: 'Workouts & meals', onPress: () => router.push('/weekly-plan') },
              { icon: 'paper-plane-outline', label: 'Send workout', detail: 'One day', onPress: () => router.push('/send-workout') },
              { icon: 'nutrition-outline', label: 'Diet plan', detail: 'Meals & macros', onPress: () => router.push('/nutrition-plan') },
              { icon: 'chatbubbles-outline', label: 'Messages', detail: 'Chats & calls', onPress: () => router.push('/trainer/messages') },
            ]} />
          </HomeSection>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
