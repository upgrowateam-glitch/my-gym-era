// Admin / Super Admin "Needs your attention": new signups to approve, users without a
// trainer, unused invitations. Shown at the top of the Notifications screen,
// and its total is added to the bell badge, instead of on the Home screen.

import { router, type Href } from 'expo-router';
import { can, useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useApi } from '@/lib/useApi';
import type { AdminStats } from '@/lib/types';
import { AttentionList, HomeSection, type AttentionItem } from './HomeUI';

/** For Admins and the Super Admin. */
export function useAdminAttention() {
  const { user } = useAuth();
  const isSuper = user?.role === 'super_admin';
  const isAdmin = user?.role === 'admin' || isSuper;
  const base = isSuper ? '/super-admin' : '/admin';
  const viewUsers = can(user, 'view_users');
  const invite = can(user, 'invite_trainers');
  const stats = useApi(
    () => (isAdmin ? api.get<AdminStats>('/api/admin/stats') : Promise.resolve(null)),
    `attention:admin:${user?.uid ?? ''}`,
  );
  const s = stats.data;
  const go = (href: Href) => router.push(href);
  const items: AttentionItem[] = !isAdmin ? [] : [
    ...(viewUsers ? [{
      icon: 'person-add-outline' as const, title: 'New signups to approve', count: s?.pendingSignups ?? 0,
      detail: 'They can start once they are approved.', onPress: () => go({ pathname: `${base}/users` as '/admin/users', params: { tab: 'users' } }),
    }, {
      icon: 'git-network-outline' as const, title: 'Users without a trainer', count: s?.unassignedClients ?? 0,
      detail: 'Assign a trainer so they get plans.', onPress: () => go({ pathname: `${base}/users` as '/admin/users', params: { tab: 'users' } }),
    }] : []),
    ...(invite ? [{
      icon: 'mail-unread-outline' as const, title: 'Invitations not used yet', count: s?.pendingInvitations ?? 0,
      detail: isSuper ? 'Admins and trainers who have not joined.' : 'Trainers you invited who have not joined.',
      onPress: () => go(isSuper ? '/super-admin/invitations' : '/admin/invitations'),
    }] : []),
  ];
  return { isAdmin, items, total: items.reduce((n, i) => n + i.count, 0), loading: isAdmin && !s, reload: stats.reload };
}

/** The "Needs your attention" block for the Notifications screen (Admins and Super Admin). */
export function AdminAttentionSection() {
  const { isAdmin, items, loading } = useAdminAttention();
  if (!isAdmin) return null;
  return (
    <HomeSection title="Needs your attention">
      <AttentionList items={items} loading={loading} />
    </HomeSection>
  );
}
