// User → Nutrition (deep-link target; main navigation lives under Wellness tab).

import { useApi } from '@/lib/useApi';
import { plansApi } from '@/lib/nutrition';
import { ClientHeaderActions } from '@/components/notifications/NotificationBell';
import { UserNutritionSection } from '@/components/wellness/UserWellness';
import { Page } from '@/components/ui/UI';
import { USER as p } from '@/theme/palettes';

export default function UserNutrition() {
  const data = useApi(() => plansApi.of('me'), 'nutrition-plans:me');
  return (
    <Page p={p} kicker="SHAMFIT" title="My Nutrition" right={<ClientHeaderActions p={p} />}
      onRefresh={data.reload} refreshing={data.loading && !!data.data}>
      <UserNutritionSection p={p} data={data} />
    </Page>
  );
}
