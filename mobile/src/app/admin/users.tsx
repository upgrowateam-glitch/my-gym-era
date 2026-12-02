// Admin → Users: Overview (the gym dashboard), Users and Trainers.
// Users requires "View all users" access; Trainers is always available for Admins.

import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { can, useAuth } from '@/lib/auth';
import { UsersManager } from '@/components/UsersManager';
import { TrainersManager } from '@/components/TrainersManager';
import { AdminOverview } from '@/components/staff/AdminOverview';
import { Chips, Page } from '@/components/ui/UI';
import { ADMIN as p } from '@/theme/palettes';

type AdminPeopleTab = 'overview' | 'users' | 'trainers';
const isTab = (x: unknown): x is AdminPeopleTab => x === 'overview' || x === 'users' || x === 'trainers';

export default function AdminUsers() {
  const { user } = useAuth();
  const viewUsers = can(user, 'view_users');
  const params = useLocalSearchParams<{ tab?: string }>();
  const [selected, setSelected] = useState<AdminPeopleTab | null>(null);

  const wanted: AdminPeopleTab = isTab(params.tab) ? params.tab : (selected ?? 'overview');
  const tab: AdminPeopleTab = wanted === 'users' && !viewUsers ? 'trainers' : wanted;

  const inviteHref = can(user, 'invite_trainers') ? '/admin/invitations' : undefined;

  return (
    <Page p={p} kicker="ADMIN" title={viewUsers ? 'Users & Trainers' : 'Trainers'} wide>
      {(
        <Chips
          p={p}
          value={tab}
          onChange={(next) => {
            setSelected(next);
            router.setParams({ tab: next });
          }}
          options={[
            { value: 'overview', label: 'Overview', icon: 'stats-chart-outline' },
            ...(viewUsers ? [{ value: 'users' as const, label: 'Users', icon: 'people-outline' as const }] : []),
            { value: 'trainers', label: 'Trainers', icon: 'barbell-outline' },
          ]}
        />
      )}
      {tab === 'overview' ? (
        <AdminOverview />
      ) : tab === 'users' && viewUsers ? (
        <UsersManager p={p} canToggle />
      ) : (
        <TrainersManager p={p} inviteHref={inviteHref} />
      )}
    </Page>
  );
}
