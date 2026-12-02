// Admin → Home: a friendly start screen — what needs attention, today at the
// gym, quick actions and the newest members / your trainers. The detailed
// dashboard lives in Users → Overview. Real data only; what an Admin sees
// follows their access switches (the server enforces the same rules).

import { useState } from 'react';
import { RefreshControl, ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { router, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { can, useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useApi } from '@/lib/useApi';
import { notificationsApi } from '@/lib/notifications';
import type { AdminStats, TrainerSummary, User } from '@/lib/types';
import { Button, Notice } from '@/components/ui/UI';
import { useMasqueradeSwitch } from '@/components/staff/MasqueradeSwitch';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import {
  ACCENTS, HOME_BACKGROUNDS, HomeBackground, ADMIN_HERO_IMAGE, dashboardStyles, fmt, Grid, Hero, HomeActionStrip, shortDate, TWO_COLUMNS_MIN,
} from '@/components/staff/DashboardUI';
import { AttentionList, HomeSection, PeopleStrip, TodayTiles, type TodayTile } from '@/components/staff/HomeUI';
import { greeting } from '@/components/staff/greeting';
import { ADMIN as p } from '@/theme/palettes';

const go = (href: Href) => router.push(href);
const usersTab = (tab: 'overview' | 'users' | 'trainers') => go({ pathname: '/admin/users', params: { tab } });

export default function AdminHome() {
  const { user } = useAuth();
  const { allowed: canActTrainer, switchToTrainer } = useMasqueradeSwitch();
  const viewUsers = can(user, 'view_users');
  const inviteTrainers = can(user, 'invite_trainers');

  const data = useApi(async () => {
    const [stats, trainers, users, activity] = await Promise.all([
      api.get<AdminStats>('/api/admin/stats'),
      api.get<{ trainers: TrainerSummary[] }>('/api/admin/trainers').then((r) => r.trainers),
      viewUsers ? api.get<{ users: User[] }>('/api/users', { role: 'client' }).then((r) => r.users) : Promise.resolve(null),
      viewUsers ? notificationsApi.adminActivity().catch(() => null) : Promise.resolve(null),
    ]);
    return { stats, trainers, users, activity };
  }, `home:admin:${viewUsers}`);
  const d = data.data;

  const [width, setWidth] = useState(0);
  const twoCols = width >= TWO_COLUMNS_MIN;
  const first = user?.displayName?.split(' ')[0] || 'Admin';
  const month = new Date().toISOString().slice(0, 7);
  const newest = d?.users ? [...d.users].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12) : [];
  const s = d?.activity?.summary;

  const today: TodayTile[] = viewUsers ? [
    { icon: 'barbell-outline', label: 'Workouts today', value: s ? `${fmt(s.workoutsCompletedToday)}/${fmt(s.workoutsToday)}` : '–', note: 'done / planned' },
    { icon: 'nutrition-outline', label: 'Meals logged', value: s ? fmt(s.mealsLoggedToday) : '–', note: 'today' },
    { icon: 'chatbubbles-outline', label: 'Messages', value: s ? fmt(s.messages24h) : '–', note: 'last 24 hours' },
    { icon: 'sparkles-outline', label: 'New members', value: d?.users ? fmt(d.users.filter((u) => u.createdAt.slice(0, 7) === month).length) : '–', note: 'this month', onPress: () => usersTab('users') },
  ] : [
    { icon: 'barbell-outline', label: 'My trainers', value: d ? fmt(d.stats.myTrainers) : '–', note: 'you manage', onPress: () => usersTab('trainers') },
    { icon: 'mail-unread-outline', label: 'Invitations', value: d ? fmt(d.stats.pendingInvitations) : '–', note: 'pending', onPress: () => go('/admin/invitations') },
  ];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }} edges={['top', 'left', 'right']}>
      <HomeBackground image={HOME_BACKGROUNDS.admin} />
      <ScrollView contentContainerStyle={dashboardStyles.page}
        refreshControl={<RefreshControl refreshing={data.loading && !!d} onRefresh={data.reload} tintColor={p.accent} />}>
        <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 22 }}>
          <Hero
            wide={twoCols}
            image={ADMIN_HERO_IMAGE}
            badge="ADMIN · HOME"
            badgeIcon="home-outline"
            accentColor={ACCENTS.admin}
            headerRight={<NotificationBell p={p} />}
            hello={`${greeting()}, ${first}`}
            title="Let's run a great gym today"
          >
            {canActTrainer && <Button p={p} small kind="outline" label="Act as Trainer" icon="swap-horizontal-outline" onPress={() => void switchToTrainer()} />}
          </Hero>
          {data.error && <Notice text={data.error} />}

          <Grid twoCols={twoCols}>
            <HomeSection title="Needs your attention">
              <AttentionList loading={!d} items={[
                ...(viewUsers ? [{
                  icon: 'person-add-outline' as const, title: 'New signups to approve', count: d?.stats.pendingSignups ?? 0,
                  detail: 'They can start once you approve them.', onPress: () => usersTab('users'),
                }, {
                  icon: 'git-network-outline' as const, title: 'Users without a trainer', count: d?.stats.unassignedClients ?? 0,
                  detail: 'Assign a trainer so they get plans.', onPress: () => usersTab('users'),
                }] : []),
                ...(inviteTrainers ? [{
                  icon: 'mail-unread-outline' as const, title: 'Invitations not used yet', count: d?.stats.pendingInvitations ?? 0,
                  detail: 'Trainers you invited who have not joined.', onPress: () => go('/admin/invitations'),
                }] : []),
              ]} />
            </HomeSection>
            <HomeSection title={viewUsers ? 'Today at the gym' : 'Your team'}>
              <TodayTiles tiles={today} />
            </HomeSection>
          </Grid>

          <HomeSection title="Quick actions">
            <HomeActionStrip accentColor={ACCENTS.admin} items={[
              ...(viewUsers ? [{ icon: 'people-outline' as const, label: 'Users', detail: 'Approve & assign trainers', onPress: () => usersTab('users') }] : []),
              { icon: 'barbell-outline', label: 'Trainers', detail: 'Your coach team', onPress: () => usersTab('trainers') },
              ...(inviteTrainers ? [{ icon: 'person-add-outline' as const, label: 'Invite trainer', detail: 'Send a join link', onPress: () => go('/admin/invitations') }] : []),
              { icon: 'videocam-outline', label: 'Add video', detail: 'Workout library', onPress: () => go('/video-form') },
              { icon: 'nutrition-outline', label: 'Add food', detail: 'Food library', onPress: () => go('/food-form') },
              { icon: 'stats-chart-outline', label: 'Dashboard', detail: 'Charts & numbers', onPress: () => usersTab('overview') },
            ]} />
          </HomeSection>

          {viewUsers && (
            <HomeSection title="Newest members" action={{ label: 'All users', onPress: () => usersTab('users') }}>
              <PeopleStrip
                people={newest.map((u) => ({ id: u.uid, name: u.displayName || u.email, caption: shortDate(u.createdAt) }))}
                onPress={(id) => go(`/member/${id}`)}
                empty={d ? 'No members yet. Users sign up in the app.' : 'Loading…'}
              />
            </HomeSection>
          )}

          <HomeSection title="Your trainers" action={{ label: 'All trainers', onPress: () => usersTab('trainers') }}>
            <PeopleStrip
              people={(d?.trainers ?? []).map((t) => ({ id: t.uid, name: t.displayName || t.email, caption: `${fmt(t.clientCount)} ${t.clientCount === 1 ? 'user' : 'users'}` }))}
              onPress={(id) => go(`/coach/${id}`)}
              empty={d ? (inviteTrainers ? 'No trainers yet. Invite one with "Invite trainer".' : 'No trainers yet.') : 'Loading…'}
            />
          </HomeSection>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
