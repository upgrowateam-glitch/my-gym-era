// Super Admin → Home: a friendly start screen with today at the gym. (What
// needs attention is in Notifications 🔔.) The detailed
// dashboard lives in Users → Overview. Data: GET /api/admin/overview (real numbers only).

import { useState } from 'react';
import { RefreshControl, ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { router, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useApi } from '@/lib/useApi';
import type { SuperOverview } from '@/lib/types';
import { Button, Notice } from '@/components/ui/UI';
import { useMasqueradeSwitch } from '@/components/staff/MasqueradeSwitch';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import {
  ACCENTS, HOME_BACKGROUNDS, HomeBackground, dashboardStyles, fmt, Hero, SUPER_HERO_IMAGE, TWO_COLUMNS_MIN,
} from '@/components/staff/DashboardUI';
import { HomeSection, TodayTiles } from '@/components/staff/HomeUI';
import { greeting } from '@/components/staff/greeting';
import { SUPER as p } from '@/theme/palettes';

const go = (href: Href) => router.push(href);
const usersTab = (tab: 'overview' | 'admins' | 'trainers' | 'users') => go({ pathname: '/super-admin/users', params: { tab } });

export default function SuperAdminHome() {
  const { user } = useAuth();
  const { switchToTrainer } = useMasqueradeSwitch();
  const overview = useApi(() => api.get<SuperOverview>('/api/admin/overview'), 'dashboard:super-admin');
  const d = overview.data;
  const s = d?.activity?.summary;
  const [width, setWidth] = useState(0);
  const twoCols = width >= TWO_COLUMNS_MIN;
  const first = user?.displayName?.split(' ')[0] || 'Super Admin';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }} edges={['top', 'left', 'right']}>
      <HomeBackground image={HOME_BACKGROUNDS.superAdmin} />
      <ScrollView contentContainerStyle={dashboardStyles.page}
        refreshControl={<RefreshControl refreshing={overview.loading && !!d} onRefresh={overview.reload} tintColor={p.accent} />}>
        <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 22 }}>
          <Hero
            wide={twoCols}
            image={SUPER_HERO_IMAGE}
            badge="SUPER ADMIN · HOME"
            badgeIcon="home-outline"
            accentColor={ACCENTS.superAdmin}
            headerRight={<NotificationBell p={p} />}
            hello={`${greeting()}, ${first}`}
            title="Your gym, all in one place"
            calendar
          >
            <Button p={p} small kind="outline" label="Act as Trainer" icon="swap-horizontal-outline" onPress={() => void switchToTrainer()} />
          </Hero>
          {overview.error && <Notice text={overview.error} />}

          <HomeSection title="Today at the gym">
            <TodayTiles tiles={[
              { icon: 'barbell-outline', label: 'Workouts today', value: s ? `${fmt(s.workoutsCompletedToday)}/${fmt(s.workoutsToday)}` : '–', note: 'done / planned' },
              { icon: 'nutrition-outline', label: 'Meals logged', value: s ? fmt(s.mealsLoggedToday) : '–', note: 'today' },
              { icon: 'chatbubbles-outline', label: 'Messages', value: s ? fmt(s.messages24h) : '–', note: 'last 24 hours' },
              { icon: 'sparkles-outline', label: 'New members', value: d ? fmt(d.totals.newThisMonth.users) : '–', note: 'this month', onPress: () => usersTab('users') },
            ]} />
          </HomeSection>


        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
