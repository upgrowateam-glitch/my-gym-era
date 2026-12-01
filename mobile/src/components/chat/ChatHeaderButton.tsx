// Top-right message icon button with live unread notification badge for User screens.

import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useUnreadChatCount } from '@/lib/chat';
import type { Palette } from '@/components/ui/UI';

export function ChatHeaderButton({ p }: { p: Palette }) {
  const unread = useUnreadChatCount();

  return (
    <Pressable
      onPress={() => router.push('/chat/me')}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={unread > 0 ? `Messages (${unread} unread)` : 'Messages'}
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
      <Ionicons name="chatbubbles-outline" size={21} color={unread > 0 ? p.accent : p.text} />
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
