// Top-right Notification Bell icon button with live unread badge,
// plus combined ClientHeaderActions (Bell + Message icon) for User views.

import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useUnreadNotificationsCount } from '@/lib/notifications';
import { ChatHeaderButton } from '@/components/chat/ChatHeaderButton';
import type { Palette } from '@/components/ui/UI';
import { useAdminAttention } from '@/components/staff/AdminAttention';

export function NotificationBell({ p }: { p: Palette }) {
  // Admins: things waiting for them (signups, users without a trainer…) count too.
  const attention = useAdminAttention().total;
  const unread = useUnreadNotificationsCount() + attention;

  return (
    <Pressable
      onPress={() => router.push('/notifications')}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={unread > 0 ? `Notifications (${unread} unread)` : 'Notifications'}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: p.card,
        borderWidth: 1,
        borderColor: unread > 0 ? p.accent + '88' : p.border,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Ionicons name={unread > 0 ? 'notifications' : 'notifications-outline'} size={21} color={unread > 0 ? p.accent : p.text} />
      {unread > 0 && (
        <View style={{
          position: 'absolute',
          top: -4,
          right: -4,
          minWidth: 20,
          height: 20,
          borderRadius: 10,
          paddingHorizontal: 5,
          backgroundColor: '#EF4444',
          borderWidth: 2,
          borderColor: p.bg,
          alignItems: 'center',
          justifyContent: 'center',
        }}>
          <Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' }}>
            {unread > 99 ? '99+' : unread}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function ClientHeaderActions({ p }: { p: Palette }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <NotificationBell p={p} />
      <ChatHeaderButton p={p} />
    </View>
  );
}
