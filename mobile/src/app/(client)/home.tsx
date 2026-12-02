// User Home Studio — styled differently from Wellness / Progress / Profile tabs,
// with a bespoke Hero banner, quick studio tiles, and 2-column desktop/tablet cards.

import { useState } from 'react';
import { Platform, Pressable, RefreshControl, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { Avatar, Button, Card, KEYBOARD_DISMISS_MODE, SectionTitle } from '@/components/ui/UI';
import { useApi } from '@/lib/useApi';
import { todayKey, workouts } from '@/lib/workouts';
import { plansApi } from '@/lib/nutrition';
import { formatSteps, walksApi } from '@/lib/walks';
import { useUnreadChatCount } from '@/lib/chat';
import { WorkoutRow } from '@/components/library/WorkoutList';
import { WalkTrackerCard } from '@/components/walks/WalkPanels';
import { ClientHeaderActions } from '@/components/notifications/NotificationBell';
import {
  ACCENTS, dashboardStyles, Grid, Hero, HomeActionStrip, TWO_COLUMNS_MIN, USER_HERO_IMAGE,
} from '@/components/staff/DashboardUI';
import { USER as p } from '@/theme/palettes';

export default function UserHome() {
  const { user } = useAuth();
  const list = useApi(() => workouts.of('me'), 'workouts:me');
  const diet = useApi(() => plansApi.of('me'), 'nutrition-plans:me');
  const walkFeed = useApi(() => walksApi.of('me', 14, 10), 'walks:me');
  const unread = useUnreadChatCount(undefined, !!user);
  const [width, setWidth] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  if (!user) return null;
  const twoCols = width >= TWO_COLUMNS_MIN;
  const today = todayKey();
  const todays = (list.data ?? []).filter((w) => w.date === today);
  const next = (list.data ?? []).filter((w) => w.date > today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const first = user.displayName?.split(' ')[0] || 'there';

  async function onRefresh() {
    setRefreshing(true);
    try {
      await Promise.all([list.reload(), diet.reload(), walkFeed.reload()]);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={dashboardStyles.page}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={KEYBOARD_DISMISS_MODE}
        refreshControl={Platform.OS !== 'web'
          ? <RefreshControl refreshing={refreshing} onRefresh={() => { void onRefresh(); }} tintColor={p.accent} />
          : undefined}
      >
        <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 16 }}>
          <Hero
            wide={twoCols}
            image={USER_HERO_IMAGE}
            badge="SHAMFIT · MEMBER STUDIO"
            badgeIcon="sparkles-outline"
            accentColor={ACCENTS.user}
            headerRight={<ClientHeaderActions p={p} />}
            hello={`Welcome back, ${first}`}
            title="Your fitness studio"
            subtitle={user.trainerName ? `Coach: ${user.trainerName}` : 'Trainer assignment pending'}
          >
            <Button
              p={p}
              small
              label={user.profileCompleted ? "Today's check-in" : 'Finish profile'}
              icon={user.profileCompleted ? 'today-outline' : 'clipboard-outline'}
              onPress={() => router.push(user.profileCompleted ? '/today' : '/profile-setup')}
            />
            <Button
              p={p}
              small
              kind="outline"
              label={unread ? `Coach chat (${unread})` : 'Coach chat'}
              icon="chatbubbles-outline"
              onPress={() => router.push('/chat/me')}
            />
          </Hero>

          <HomeActionStrip
            accentColor={ACCENTS.user}
            items={[
              {
                icon: 'barbell-outline', label: "Today's workouts",
                badge: todays.length || undefined,
                detail: todays.length ? `${todays.length} scheduled today` : (next ? 'Next workout ready' : 'Check workouts'),
                onPress: () => router.push({ pathname: '/wellness', params: { tab: 'workouts' } }),
              },
              {
                icon: 'nutrition-outline', label: 'Daily nutrition',
                detail: diet.data?.current ? `${diet.data.current.totals.calories} kcal · ${diet.data.current.totals.protein}g P` : 'Meal plan',
                onPress: () => router.push({ pathname: '/wellness', params: { tab: 'nutrition' } }),
              },
              {
                icon: 'chatbubbles-outline', label: 'My coach',
                badge: unread ? `${unread} new` : undefined,
                detail: user.trainerName || 'Message or call',
                onPress: () => router.push('/chat/me'),
              },
              {
                icon: 'trending-up-outline', label: 'Progress & BMI',
                detail: walkFeed.data?.summary.todaySteps
                  ? `${formatSteps(walkFeed.data.summary.todaySteps)} steps today`
                  : 'Weigh-ins & report',
                onPress: () => router.push('/report'),
              },
            ]}
          />

          <Grid twoCols={twoCols}>
            <View style={{ gap: 14 }}>
              <WalkTrackerCard
                p={p}
                compact
                todaySummary={walkFeed.data ? { steps: walkFeed.data.summary.todaySteps, distanceKm: walkFeed.data.summary.todayDistanceKm } : null}
                onSaved={() => { void walkFeed.reload(); }}
              />
              <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, borderColor: ACCENTS.user + '33' }}>
                <Avatar p={p} name={user.displayName || user.email} size={50} />
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text style={{ color: p.text, fontSize: 16.5, fontWeight: '800' }} numberOfLines={1}>
                    {user.displayName || user.email}
                  </Text>
                  <Text style={{ color: p.textSecondary, fontSize: 13 }} numberOfLines={1}>{user.email}</Text>
                </View>
                <Button p={p} small kind="outline" label="Profile" onPress={() => router.push('/more')} />
              </Card>

              {user.profileCompleted ? (
                <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: ACCENTS.user + '1F', alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="clipboard-outline" size={21} color={ACCENTS.user} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: p.text, fontSize: 15, fontWeight: '700' }}>Fitness profile</Text>
                    <Text style={{ color: p.textSecondary, fontSize: 13 }}>Your goals, BMI, routine, food &amp; sleep.</Text>
                  </View>
                  <Button p={p} small kind="outline" label="View" onPress={() => router.push('/profile-setup')} />
                </Card>
              ) : (
                <Card p={p} style={{ gap: 12, borderColor: ACCENTS.user + '88' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Ionicons name="clipboard-outline" size={26} color={ACCENTS.user} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ color: p.text, fontSize: 16, fontWeight: '800' }}>Complete your fitness profile</Text>
                      <Text style={{ color: p.textSecondary, fontSize: 13.5, marginTop: 2 }}>
                        About 3 minutes. Helps your trainer plan workouts and nutrition for you.
                      </Text>
                    </View>
                  </View>
                  <Button p={p} label="Continue profile" icon="arrow-forward" onPress={() => router.push('/profile-setup')} />
                </Card>
              )}

              <SectionTitle p={p} right={<Button p={p} small kind="outline" label="All workouts" onPress={() => router.push({ pathname: '/wellness', params: { tab: 'workouts' } })} />}>
                Today&apos;s workout
              </SectionTitle>
              {todays.length > 0 ? todays.map((w) => <WorkoutRow key={w.id} p={p} w={w} />) : (
                <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Ionicons name="barbell-outline" size={24} color={p.textSecondary} />
                  <Text style={{ color: p.textSecondary, fontSize: 14, flex: 1 }}>
                    {list.data === null ? 'Loading…' : next ? 'No workout today. Your next one is below.' : 'No workout for today. Your trainer will send workouts here.'}
                  </Text>
                </Card>
              )}
              {todays.length === 0 && next && <WorkoutRow p={p} w={next} />}
            </View>

            <View style={{ gap: 14 }}>
              <SectionTitle p={p}>My nutrition</SectionTitle>
              <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: ACCENTS.user + '1F', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="nutrition-outline" size={22} color={diet.data?.current ? ACCENTS.user : p.textSecondary} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  {diet.data?.current ? (
                    <>
                      <Text style={{ color: p.text, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>{diet.data.current.title}</Text>
                      <Text style={{ color: p.textSecondary, fontSize: 13 }}>
                        {diet.data.current.totals.calories} kcal a day · protein {diet.data.current.totals.protein} g
                      </Text>
                    </>
                  ) : (
                    <Text style={{ color: p.textSecondary, fontSize: 14 }}>
                      {diet.data === null ? 'Loading…' : 'No nutrition plan yet. Your trainer will send it here.'}
                    </Text>
                  )}
                </View>
                {diet.data?.current && <Button p={p} small kind="outline" label="View" onPress={() => router.push({ pathname: '/wellness', params: { tab: 'nutrition' } })} />}
              </Card>

              <SectionTitle p={p} right={<Button p={p} small kind="outline" label="Open" onPress={() => router.push('/report')} />}>
                My progress
              </SectionTitle>
              <Card p={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: ACCENTS.user + '1F', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="trending-up-outline" size={22} color={ACCENTS.user} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: p.text, fontSize: 15, fontWeight: '700' }}>Weight, BMI &amp; weekly report</Text>
                  <Text style={{ color: p.textSecondary, fontSize: 13 }}>Log weigh-ins, view daily activity and add progress photos.</Text>
                </View>
                <Button p={p} small kind="outline" label="View" onPress={() => router.push('/report')} />
              </Card>

              <SectionTitle p={p} right={<Button p={p} small kind="outline" label="Open" onPress={() => router.push('/chat/me')} />}>
                Messages &amp; feedback
              </SectionTitle>
              <Card p={p} style={{ gap: 10 }}>
                <Pressable onPress={() => router.push('/chat/me')} accessibilityRole="button"
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.75 : 1 })}>
                  <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: ACCENTS.user + '1F', alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="chatbubbles-outline" size={21} color={ACCENTS.user} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: p.text, fontSize: 15, fontWeight: '700' }}>Ask doubts &amp; share feedback</Text>
                    <Text style={{ color: p.textSecondary, fontSize: 13 }}>
                      {unread ? `${unread} unread message${unread === 1 ? '' : 's'} from your coach.` : 'Workout doubts, diet doubts & feedback history.'}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={p.textSecondary} />
                </Pressable>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Button p={p} small label="Open chat" icon="chatbubbles-outline" onPress={() => router.push('/chat/me')} />
                  <Button p={p} small kind="outline" label="Feedback history" icon="star-outline"
                    onPress={() => router.push({ pathname: '/chat/[id]', params: { id: 'me', tab: 'feedback' } })} />
                </View>
              </Card>
            </View>
          </Grid>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
