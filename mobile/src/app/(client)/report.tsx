// User → Progress: weight history, BMI history, workout completion,
// daily activity, weekly progress report and optional progress photos.

import { ProgressView } from '@/components/progress/ProgressView';
import { Page } from '@/components/ui/UI';
import { USER as p } from '@/theme/palettes';

export default function ClientProgress() {
  return (
    <Page p={p} kicker="SHAMFIT" title="My Progress">
      <ProgressView p={p} userId="me" isSelf />
    </Page>
  );
}
