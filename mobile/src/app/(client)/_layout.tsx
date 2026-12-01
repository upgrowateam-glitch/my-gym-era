// User area: bottom tabs (Home, Diary, Report, Profile). FitZone gold.
// Only for Users who have finished the fitness profile; others are sent to /profile-setup.

import { Tabs } from 'expo-router';
import { RequireRole } from '@/components/RequireRole';
import { tabIcon } from '@/components/TabIcon';
import { USER, tabBarOptions } from '@/theme/palettes';

export default function UserLayout() {
  return (
    <RequireRole roles={['client']} needsProfile>
      <Tabs screenOptions={tabBarOptions(USER)}>
        <Tabs.Screen name="home" options={{ title: 'Home', tabBarIcon: tabIcon('home-outline') }} />
        <Tabs.Screen name="today" options={{ title: 'Today', tabBarIcon: tabIcon('today-outline') }} />
        <Tabs.Screen name="wellness" options={{ title: 'Wellness', tabBarIcon: tabIcon('fitness-outline') }} />
        <Tabs.Screen name="workouts" options={{ title: 'Workouts', href: null }} />
        <Tabs.Screen name="nutrition" options={{ title: 'Nutrition', href: null }} />
        <Tabs.Screen name="diary" options={{ title: 'Diary', tabBarIcon: tabIcon('calendar-outline'), href: null }} />
        <Tabs.Screen name="report" options={{ title: 'Progress', tabBarIcon: tabIcon('trending-up-outline') }} />
        <Tabs.Screen name="more" options={{ title: 'Profile', tabBarIcon: tabIcon('person-circle-outline') }} />
      </Tabs>
    </RequireRole>
  );
}
