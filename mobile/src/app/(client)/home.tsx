// User Home Studio — styled differently from Wellness / Progress / Profile tabs,
// with a bespoke Hero banner, quick studio tiles, and 2-column desktop/tablet cards.

import { useState } from 'react';
import { Platform, RefreshControl, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { Button, Card, KEYBOARD_DISMISS_MODE } from '@/components/ui/UI';
import { useApi } from '@/lib/useApi';
import { todayKey, workouts } from '@/lib/workouts';
import { plansApi } from '@/lib/nutrition';
import { formatSteps, walksApi } from '@/lib/walks';
import { useUnreadChatCount } from '@/lib/chat';
import { WalkTrackerCard } from '@/components/walks/WalkPanels';
import { ClientHeaderActions } from '@/components/notifications/NotificationBell';
import {
  ACCENTS, HOME_BACKGROUNDS, HomeBackground, dashboardStyles, Hero, HomeActionStrip, TWO_COLUMNS_MIN, USER_HERO_IMAGE,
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
      <HomeBackground image={HOME_BACKGROUNDS.user} />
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
            calendar
            subtitle={user.trainerName ? `Coach: ${user.trainerName}` : 'Trainer assignment pending'}
          >
            {user.profileCompleted && (
              <Button p={p} small label="Today's check-in" icon="today-outline" onPress={() => router.push('/today')} />
            )}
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
                detail: 'Message or call',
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

          <View style={{ gap: 14 }}>
              <WalkTrackerCard
                p={p}
                compact
                todaySummary={walkFeed.data ? { steps: walkFeed.data.summary.todaySteps, distanceKm: walkFeed.data.summary.todayDistanceKm } : null}
                onSaved={() => { void walkFeed.reload(); }}
              />

              {!user.profileCompleted && (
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
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
