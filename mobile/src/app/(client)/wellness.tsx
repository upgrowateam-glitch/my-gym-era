// User → Wellness: combined navigation tab for Workouts and Nutrition.

import { router, useLocalSearchParams } from 'expo-router';
import { useApi } from '@/lib/useApi';
import { workouts } from '@/lib/workouts';
import { plansApi } from '@/lib/nutrition';
import { ClientHeaderActions } from '@/components/notifications/NotificationBell';
import { UserNutritionSection, UserWorkoutsSection } from '@/components/wellness/UserWellness';
import { Chips, Page } from '@/components/ui/UI';
import { USER as p } from '@/theme/palettes';

type WellnessTab = 'workouts' | 'nutrition';

export default function UserWellness() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const tab: WellnessTab = params.tab === 'nutrition' ? 'nutrition' : 'workouts';

  const workoutFeed = useApi(() => workouts.of('me'), 'workouts:me');
  const nutritionFeed = useApi(() => plansApi.of('me'), 'nutrition-plans:me');
  const activeFeed = tab === 'workouts' ? workoutFeed : nutritionFeed;

  return (
    <Page
      p={p}
      kicker="SHAMFIT"
      title="Wellness"
      right={<ClientHeaderActions p={p} />}
      onRefresh={() => { void activeFeed.reload(); }}
      refreshing={activeFeed.loading && !!activeFeed.data}
    >
      <Chips
        p={p}
        value={tab}
        onChange={(next) => router.setParams({ tab: next })}
        options={[
          { value: 'workouts', label: 'Workouts', icon: 'barbell-outline' },
          { value: 'nutrition', label: 'Nutrition', icon: 'nutrition-outline' },
        ]}
      />
      {tab === 'workouts'
        ? <UserWorkoutsSection p={p} data={workoutFeed} />
        : <UserNutritionSection p={p} data={nutritionFeed} />}
    </Page>
  );
}
