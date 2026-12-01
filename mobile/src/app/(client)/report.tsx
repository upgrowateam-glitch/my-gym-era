// User → Progress: weight history, BMI history, workout completion,
// daily activity, weekly progress report and optional progress photos.

import { ProgressView } from '@/components/progress/ProgressView';
import { ClientHeaderActions } from '@/components/notifications/NotificationBell';
import { Page } from '@/components/ui/UI';
import { USER as p } from '@/theme/palettes';

export default function ClientProgress() {
  return (
    <Page p={p} kicker="SHAMFIT" title="My Progress" right={<ClientHeaderActions p={p} />}>
      <ProgressView p={p} userId="me" isSelf />
    </Page>
  );
}
