// Trainer → Home: a friendly start screen with this week's numbers.
// The detailed lists and numbers are on Trainer → Dashboard.
// A trainer only ever sees their own users — the server enforces this.

import { useState } from 'react';
import { RefreshControl, ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { progressApi } from '@/lib/progress';
import { formatSteps } from '@/lib/walks';
import { useApi } from '@/lib/useApi';
import { Button, Notice } from '@/components/ui/UI';
import { useMasqueradeSwitch } from '@/components/staff/MasqueradeSwitch';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import {
  ACCENTS, HOME_BACKGROUNDS, HomeBackground, dashboardStyles, fmt, Hero, TRAINER_HERO_IMAGE, TWO_COLUMNS_MIN,
} from '@/components/staff/DashboardUI';
import { HomeSection, TodayTiles } from '@/components/staff/HomeUI';
import { greeting } from '@/components/staff/greeting';
import { TRAINER as p } from '@/theme/palettes';

export default function TrainerHome() {
  const { user } = useAuth();
  const { actingAsTrainer, adminLabel, switchToAdmin } = useMasqueradeSwitch();
  const data = useApi(() => progressApi.trainerOverview(), `home:trainer:${user?.uid ?? ''}`);
  const d = data.data;

  const [width, setWidth] = useState(0);
  const twoCols = width >= TWO_COLUMNS_MIN;
  const first = user?.displayName?.split(' ')[0] || 'Coach';
  const t = d?.totals;
  const exPct = t?.weekExercisesPlanned ? `${Math.round((t.weekExercisesDone / t.weekExercisesPlanned) * 100)}%` : '–';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }} edges={['top', 'left', 'right']}>
      <HomeBackground image={HOME_BACKGROUNDS.trainer} />
      <ScrollView contentContainerStyle={dashboardStyles.page}
        refreshControl={<RefreshControl refreshing={data.loading && !!d} onRefresh={data.reload} tintColor={p.accent} />}>
        <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 22 }}>
          <Hero
            wide={twoCols}
            image={TRAINER_HERO_IMAGE}
            badge="TRAINER · HOME"
            badgeIcon="home-outline"
            accentColor={ACCENTS.trainer}
            headerRight={<NotificationBell p={p} />}
            hello={`${greeting()}, ${first}`}
            title="Ready to coach today?"
            calendar
          >
            {actingAsTrainer && (
              <Button p={p} small kind="outline" label={`Switch to ${adminLabel}`} icon="shield-checkmark-outline"
                onPress={() => void switchToAdmin()} />
            )}
          </Hero>
          {data.error && <Notice text={data.error} />}

          <HomeSection title="This week">
            <TodayTiles tiles={[
              { icon: 'people-outline', label: 'Active users', value: t ? `${fmt(t.activeClients7d)}/${fmt(t.clients)}` : '–', note: 'last 7 days' },
              { icon: 'barbell-outline', label: 'Exercises done', value: exPct, note: 'of planned' },
              { icon: 'nutrition-outline', label: 'Meals followed', value: t?.weekMealsPlanned ? `${Math.round((t.weekMealsDone / t.weekMealsPlanned) * 100)}%` : '–', note: 'of planned' },
              { icon: 'walk-outline', label: 'Steps', value: t ? formatSteps(t.weekSteps ?? 0) : '–', note: t ? `${(t.weekDistanceKm ?? 0).toFixed(1)} km walked` : '' },
            ]} />
          </HomeSection>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
