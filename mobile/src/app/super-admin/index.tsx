// Super Admin → Home: a friendly start screen — what needs attention, today at
// the gym, quick actions, the newest members and the coach team. The detailed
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
  ACCENTS, HOME_BACKGROUNDS, HomeBackground, dashboardStyles, fmt, Grid, Hero, HomeActionStrip, shortDate, SUPER_HERO_IMAGE, TWO_COLUMNS_MIN,
} from '@/components/staff/DashboardUI';
import { AttentionList, HomeSection, PeopleStrip, TodayTiles } from '@/components/staff/HomeUI';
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
          >
            <Button p={p} small kind="outline" label="Act as Trainer" icon="swap-horizontal-outline" onPress={() => void switchToTrainer()} />
          </Hero>
          {overview.error && <Notice text={overview.error} />}

          <Grid twoCols={twoCols}>
            <HomeSection title="Needs your attention">
              <AttentionList loading={!d} items={[
                {
                  icon: 'person-add-outline', title: 'New signups to approve', count: d?.users.pendingSignups ?? 0,
                  detail: 'They can start once they are approved.', onPress: () => usersTab('users'),
                },
                {
                  icon: 'git-network-outline', title: 'Users without a trainer', count: d?.users.unassigned ?? 0,
                  detail: 'Assign a trainer so they get plans.', onPress: () => usersTab('users'),
                },
                {
                  icon: 'mail-unread-outline', title: 'Invitations not used yet', count: d?.invitations.pending ?? 0,
                  detail: 'Admins and trainers who have not joined.', onPress: () => go('/super-admin/invitations'),
                },
              ]} />
            </HomeSection>
            <HomeSection title="Today at the gym">
              <TodayTiles tiles={[
                { icon: 'barbell-outline', label: 'Workouts today', value: s ? `${fmt(s.workoutsCompletedToday)}/${fmt(s.workoutsToday)}` : '–', note: 'done / planned' },
                { icon: 'nutrition-outline', label: 'Meals logged', value: s ? fmt(s.mealsLoggedToday) : '–', note: 'today' },
                { icon: 'chatbubbles-outline', label: 'Messages', value: s ? fmt(s.messages24h) : '–', note: 'last 24 hours' },
                { icon: 'sparkles-outline', label: 'New members', value: d ? fmt(d.totals.newThisMonth.users) : '–', note: 'this month', onPress: () => usersTab('users') },
              ]} />
            </HomeSection>
          </Grid>

          <HomeSection title="Quick actions">
            <HomeActionStrip accentColor={ACCENTS.superAdmin} items={[
              { icon: 'people-outline', label: 'Users', detail: 'Approve & assign trainers', onPress: () => usersTab('users') },
              { icon: 'person-add-outline', label: 'Invite staff', detail: 'Admins & trainers', onPress: () => go('/super-admin/invitations') },
              { icon: 'videocam-outline', label: 'Add video', detail: 'Workout library', onPress: () => go('/video-form') },
              { icon: 'nutrition-outline', label: 'Add food', detail: 'Food library', onPress: () => go('/food-form') },
              { icon: 'stats-chart-outline', label: 'Dashboard', detail: 'Charts & numbers', onPress: () => usersTab('overview') },
              { icon: 'settings-outline', label: 'Settings', detail: 'Support & access', onPress: () => go('/super-admin/settings') },
            ]} />
          </HomeSection>

          <HomeSection title="Newest members" action={{ label: 'All users', onPress: () => usersTab('users') }}>
            <PeopleStrip
              people={(d?.users.recent ?? []).map((u) => ({ id: u.uid, name: u.displayName || u.email, caption: shortDate(u.createdAt) }))}
              onPress={(id) => go(`/member/${id}`)}
              empty={d ? 'No members yet. Users sign up in the app.' : 'Loading…'}
            />
          </HomeSection>

          <HomeSection title="Your trainers" action={{ label: 'All trainers', onPress: () => usersTab('trainers') }}>
            <PeopleStrip
              people={(d?.trainers ?? []).map((t) => ({ id: t.uid, name: t.displayName || t.email, caption: `${fmt(t.clientCount)} ${t.clientCount === 1 ? 'user' : 'users'}` }))}
              onPress={(id) => go(`/coach/${id}`)}
              empty={d ? 'No trainers yet. Invite one with "Invite staff".' : 'Loading…'}
            />
          </HomeSection>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
