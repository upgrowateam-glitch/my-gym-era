// Trainer dashboard (gold): the users assigned to this trainer.
// A trainer only ever sees their own users — the server enforces this.
// Real data only; plans, progress and messages arrive in later phases.

import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View, Pressable, type LayoutChangeEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { progressApi, type StaffProgressSummary } from '@/lib/progress';
import { formatSteps } from '@/lib/walks';
import { coachFeedbackApi, type CoachFeedback } from '@/lib/chat';
import { subscribeChatEvent } from '@/lib/socket';
import { useApi } from '@/lib/useApi';
import type { TrainerUser } from '@/lib/types';
import { Button, Notice } from '@/components/ui/UI';
import { useMasqueradeSwitch } from '@/components/staff/MasqueradeSwitch';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import {
  ACCENTS, AMBER, dashboardStyles, fmt, Grid, Hero, HomeActionStrip, Kpi, KpiRow, Loading, Muted, Panel, PersonRow, plural,
  shortDate, TRAINER_HERO_IMAGE, TWO_COLUMNS_MIN, Mini, MiniRow,
} from '@/components/staff/DashboardUI';
import { TRAINER as p } from '@/theme/palettes';

interface TrainerStats { users: number; onboarding: number; unreadMessages: number }

export default function TrainerDashboard() {
  const { user } = useAuth();
  const { actingAsTrainer, adminLabel, switchToAdmin } = useMasqueradeSwitch();
  const data = useApi(async () => {
    const [stats, list, progress, feedback] = await Promise.all([
      api.get<TrainerStats>('/api/trainer/stats'),
      api.get<{ users: TrainerUser[] }>('/api/trainer/users'),
      progressApi.trainerOverview(),
      coachFeedbackApi.trainerRecent().catch(() => []),
    ]);
    return { stats, users: list.users, progress, feedback };
  }, `dashboard:trainer:${user?.uid ?? ''}`);
  const d = data.data;
  const prog: StaffProgressSummary | undefined = d?.progress;
  const recentFeedback: CoachFeedback[] = d?.feedback ?? [];

  const reload = data.reload;
  useEffect(() => {
    const sync = () => { reload(); };
    const u1 = subscribeChatEvent('message:new', sync);
    const u2 = subscribeChatEvent('chat:updated', sync);
    const u3 = subscribeChatEvent('connect', sync);
    return () => { u1(); u2(); u3(); };
  }, [reload]);

  const [width, setWidth] = useState(0);
  const twoCols = width >= TWO_COLUMNS_MIN;
  const first = user?.displayName?.split(' ')[0] || 'Coach';
  const onboarding = d?.users.filter((u) => !u.profileCompleted) ?? [];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={dashboardStyles.page}
        refreshControl={<RefreshControl refreshing={data.loading && !!d} onRefresh={data.reload} tintColor={p.accent} />}>
        <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 16 }}>
          <Hero
            wide={twoCols}
            image={TRAINER_HERO_IMAGE}
            badge="TRAINER · COACH DESK"
            badgeIcon="flame-outline"
            accentColor={ACCENTS.trainer}
            headerRight={<NotificationBell p={p} />}
            hello={`Welcome back, ${first}`}
            title="Coach your clients"
            subtitle={d ? `${plural(d.stats.users, 'user')} assigned to you` : ''}
          >
            <Button p={p} small label="Weekly plan" icon="calendar-outline" onPress={() => router.push('/weekly-plan')} />
            <Button p={p} small kind="outline" label="Send workout" icon="barbell-outline" onPress={() => router.push('/send-workout')} />
            {actingAsTrainer && (
              <Button p={p} small kind="outline" label={`Switch to ${adminLabel}`} icon="shield-checkmark-outline"
                onPress={() => void switchToAdmin()} />
            )}
          </Hero>
          {data.error && <Notice text={data.error} />}

          <HomeActionStrip
            accentColor={ACCENTS.trainer}
            items={[
              {
                icon: 'calendar-outline', label: 'Weekly plan',
                detail: 'Schedule & meals', onPress: () => router.push('/weekly-plan'),
              },
              {
                icon: 'paper-plane-outline', label: 'Send workout',
                detail: 'Single day plan', onPress: () => router.push('/send-workout'),
              },
              {
                icon: 'nutrition-outline', label: 'Diet plan',
                detail: 'Send meal macros', onPress: () => router.push('/nutrition-plan'),
              },
              {
                icon: 'chatbubbles-outline', label: 'Messages',
                badge: d?.stats.unreadMessages ? `${d.stats.unreadMessages} unread` : undefined,
                detail: 'Client chats & calls', onPress: () => router.push('/trainer/messages'),
              },
            ]}
          />

          <KpiRow>
            <Kpi minWidth={150} accentColor={ACCENTS.trainer} icon="people-outline" label="My users" value={d?.stats.users} note="Assigned to you" />
            <Kpi minWidth={150} accentColor={ACCENTS.trainer} icon="hourglass-outline" label="Still onboarding" value={d?.stats.onboarding}
              note={d?.stats.onboarding ? 'Profile not finished' : 'All profiles done'}
              noteColor={d?.stats.onboarding ? AMBER : undefined} />
            <Kpi minWidth={150} accentColor={ACCENTS.trainer} icon="chatbubbles-outline" label="Unread messages" value={d?.stats.unreadMessages}
              onPress={() => router.push('/trainer/messages')} note="From your users" />
          </KpiRow>

          <Grid twoCols={twoCols}>
            {/* My assigned users */}
            <Panel title="My assigned users" icon="people-outline">
              {d && d.users.length > 0 && <Muted>Tap a user to see their fitness profile.</Muted>}
              {!d ? <Loading /> : d.users.length === 0
                ? <Muted>No users assigned to you yet. Your admin will assign users to you.</Muted>
                : d.users.map((u) => (
                  <PersonRow key={u.uid} name={u.displayName || u.email} onPress={() => router.push(`/member/${u.uid}`)}
                    right={u.unreadMessages ? `${fmt(u.unreadMessages)} new` : shortDate(u.createdAt)}
                    detail={`${u.profileCompleted ? 'Profile complete' : 'Onboarding not finished'}${u.currentStreak ? ` · 🔥 ${u.currentStreak}-day streak` : ''}`} />
                ))}
              {onboarding.length > 0 && (
                <Muted>{plural(onboarding.length, 'user')} still {onboarding.length === 1 ? 'needs' : 'need'} to finish the fitness profile.</Muted>
              )}
            </Panel>

            {/* Coming in later phases */}
            <View style={{ gap: 16 }}>
              <Panel title="Workouts & nutrition" icon="barbell-outline" action={{ label: 'Library', onPress: () => router.push('/trainer/library') }}>
                <Muted>Build a weekly plan (workouts with sets, reps and rest) and a daily diet with meal times. You will see how well each user follows it.</Muted>
                <Button p={p} label="Create a weekly plan" icon="calendar-outline" onPress={() => router.push('/weekly-plan')} />
                <Button p={p} kind="outline" label="Send a single workout" icon="paper-plane-outline" onPress={() => router.push('/send-workout')} />
                <Button p={p} kind="outline" label="Send a nutrition plan" icon="nutrition-outline" onPress={() => router.push('/nutrition-plan')} />
              </Panel>
              <Panel title="Progress tracking" icon="trending-up-outline"
                action={{ label: 'View details', onPress: () => router.push('/trainer-progress') }}>
                {!prog ? <Loading /> : prog.clients.length === 0 ? (
                  <Muted>Assigned users&apos; weight, BMI, workouts and weekly adherence appear here.</Muted>
                ) : (
                  <>
                    <Pressable
                      onPress={() => router.push('/trainer-progress')}
                      accessibilityRole="button"
                      accessibilityLabel="Open detailed client progress report"
                      style={({ pressed }) => ({
                        padding: 12,
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: p.accent + '44',
                        backgroundColor: pressed ? p.elevated : p.bg,
                        gap: 8,
                      })}
                    >
                      <MiniRow>
                        <Mini label="Active (7d)" value={`${prog.totals.activeClients7d}/${prog.totals.clients}`} />
                        <Mini label="Workouts" value={`${prog.totals.completedWorkouts}/${prog.totals.totalWorkouts}`} />
                        <Mini label="Exercises (wk)" value={prog.totals.weekExercisesPlanned ? `${Math.round((prog.totals.weekExercisesDone / prog.totals.weekExercisesPlanned) * 100)}%` : '—'} />
                        <Mini label="Meals (wk)" value={prog.totals.weekMealsPlanned ? `${Math.round((prog.totals.weekMealsDone / prog.totals.weekMealsPlanned) * 100)}%` : '—'} />
                        <Mini label="Walks (wk)" value={`${formatSteps(prog.totals.weekSteps ?? 0)} · ${(prog.totals.weekDistanceKm ?? 0).toFixed(1)} km`} />
                      </MiniRow>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Text style={{ color: p.accent, fontSize: 12.5, fontWeight: '700' }}>
                          Tap card for full client progress breakdown
                        </Text>
                        <Ionicons name="chevron-forward" size={16} color={p.accent} />
                      </View>
                    </Pressable>
                    {prog.clients.slice(0, 5).map((c) => {
                      const exPct = c.weekExercisesPlanned ? `${Math.round((c.weekExercisesDone / c.weekExercisesPlanned) * 100)}% ex.` : 'No workouts';
                      const wt = c.currentWeightKg !== null ? `${c.currentWeightKg} kg` : 'No weigh-in';
                      const bmi = c.bmi !== null ? `BMI ${c.bmi.toFixed(1)}` : null;
                      const walk = (c.weekSteps ?? 0) > 0 || (c.weekDistanceKm ?? 0) > 0
                        ? `${formatSteps(c.weekSteps ?? 0)} steps (${(c.weekDistanceKm ?? 0).toFixed(1)} km wk)`
                        : null;
                      return (
                        <PersonRow key={c.uid} name={c.displayName || c.email} onPress={() => router.push(`/member/${c.uid}`)}
                          right={`${c.activeDays7d}/7d`}
                          detail={[wt, bmi, exPct, walk].filter(Boolean).join(' · ')} />
                      );
                    })}
                    <Muted>Showing only users assigned to you. Tap a user for their walking records, full progress &amp; photos.</Muted>
                  </>
                )}
              </Panel>
              <Panel title="Messages & feedback" icon="chatbubbles-outline"
                action={{ label: 'Open messages', onPress: () => router.push('/trainer/messages') }}>
                {!d ? <Loading /> : (
                  <>
                    <Muted>
                      {d.stats.unreadMessages
                        ? `${plural(d.stats.unreadMessages, 'unread message')} from your assigned users.`
                        : 'Private messaging & feedback only for your assigned users.'}
                    </Muted>
                    {recentFeedback.slice(0, 3).map((fb) => (
                      <PersonRow key={fb.id} name={fb.clientName || fb.authorName || 'Assigned user'}
                        onPress={() => router.push({ pathname: '/chat/[id]', params: { id: fb.clientId, tab: 'feedback' } })}
                        right={fb.topic}
                        detail={fb.message} />
                    ))}
                  </>
                )}
                <Button p={p} label="Messages & feedback" icon="chatbubbles-outline" onPress={() => router.push('/trainer/messages')} />
              </Panel>
            </View>
          </Grid>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
