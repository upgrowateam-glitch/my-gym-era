// Trainer area (gold). Computer / tablet: menu in a left sidebar; phone: bottom tabs.

import { Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import { RequireRole } from '@/components/RequireRole';
import { tabIcon } from '@/components/TabIcon';
import { Sidebar, SIDEBAR_MIN_WIDTH } from '@/components/staff/Sidebar';
import { MasqueradeBanner } from '@/components/staff/MasqueradeSwitch';
import { useUnreadChatCount } from '@/lib/chat';
import { TRAINER, tabBarOptions } from '@/theme/palettes';

export default function TrainerLayout() {
  const wide = useWindowDimensions().width >= SIDEBAR_MIN_WIDTH;
  const unread = useUnreadChatCount('trainer');
  return (
    <RequireRole roles={['trainer']}>
      {!wide && <MasqueradeBanner p={TRAINER} />}
      <Tabs
        screenOptions={{ ...tabBarOptions(TRAINER), tabBarPosition: wide ? 'left' : 'bottom' }}
        tabBar={wide ? (props) => <Sidebar {...props} p={TRAINER} /> : undefined}
      >
        <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: tabIcon('home-outline') }} />
        <Tabs.Screen name="dashboard" options={{ title: 'Dashboard', tabBarIcon: tabIcon('stats-chart-outline') }} />
        <Tabs.Screen
          name="messages"
          options={{
            title: 'Messages',
            tabBarIcon: tabIcon('chatbubbles-outline'),
            tabBarBadge: unread > 0 ? unread : undefined,
          }}
        />
        <Tabs.Screen name="library" options={{ title: 'Library', tabBarIcon: tabIcon('film-outline') }} />
        <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: tabIcon('person-circle-outline') }} />
      </Tabs>
    </RequireRole>
  );
}
