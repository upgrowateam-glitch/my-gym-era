// Admin → Users & Trainers: combined navigation tab.
// Users requires "View all users" access; Trainers is always available for Admins.

import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { can, useAuth } from '@/lib/auth';
import { UsersManager } from '@/components/UsersManager';
import { TrainersManager } from '@/components/TrainersManager';
import { Chips, Page } from '@/components/ui/UI';
import { ADMIN as p } from '@/theme/palettes';

type AdminPeopleTab = 'users' | 'trainers';

export default function AdminUsers() {
  const { user } = useAuth();
  const viewUsers = can(user, 'view_users');
  const params = useLocalSearchParams<{ tab?: string }>();
  const defaultTab: AdminPeopleTab = viewUsers && params.tab !== 'trainers' ? 'users' : 'trainers';
  const [selected, setSelected] = useState<AdminPeopleTab | null>(null);

  const tab: AdminPeopleTab = !viewUsers
    ? 'trainers'
    : (params.tab === 'trainers' || params.tab === 'users' ? params.tab : (selected ?? defaultTab));

  const inviteHref = can(user, 'invite_trainers') ? '/admin/invitations' : undefined;

  return (
    <Page p={p} kicker="ADMIN" title={viewUsers ? 'Users & Trainers' : 'Trainers'} wide>
      {viewUsers && (
        <Chips
          p={p}
          value={tab}
          onChange={(next) => {
            setSelected(next);
            router.setParams({ tab: next });
          }}
          options={[
            { value: 'users', label: 'Users', icon: 'people-outline' },
            { value: 'trainers', label: 'Trainers', icon: 'barbell-outline' },
          ]}
        />
      )}
      {tab === 'users' && viewUsers ? (
        <UsersManager p={p} canToggle />
      ) : (
        <TrainersManager p={p} inviteHref={inviteHref} />
      )}
    </Page>
  );
}
