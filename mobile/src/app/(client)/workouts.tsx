// User → Workouts (deep-link target; main navigation lives under Wellness tab).

import { useApi } from '@/lib/useApi';
import { workouts } from '@/lib/workouts';
import { ClientHeaderActions } from '@/components/notifications/NotificationBell';
import { UserWorkoutsSection } from '@/components/wellness/UserWellness';
import { Page } from '@/components/ui/UI';
import { USER as p } from '@/theme/palettes';

export default function UserWorkouts() {
  const data = useApi(() => workouts.of('me'), 'workouts:me');
  return (
    <Page p={p} kicker="SHAMFIT" title="My Workouts" right={<ClientHeaderActions p={p} />}
      onRefresh={data.reload} refreshing={data.loading && !!data.data}>
      <UserWorkoutsSection p={p} data={data} />
    </Page>
  );
}
