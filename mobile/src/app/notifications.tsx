// Phase 10: Notification Center screen (accessible to all signed-in roles).
// Shows real-time alerts & smart reminders with one-tap deep navigation.

import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { notificationsApi, type AppNotification, type NotificationType } from '@/lib/notifications';
import { subscribeChatEvent } from '@/lib/socket';
import { useApi } from '@/lib/useApi';
import { RequireRole } from '@/components/RequireRole';
import { BackPage } from '@/components/staff/BackPage';
import { Loading } from '@/components/staff/DashboardUI';
import { AdminAttentionSection } from '@/components/staff/AdminAttention';
import { Button, Chips, Empty, Notice, type IconName } from '@/components/ui/UI';
import { SUPER as p } from '@/theme/palettes';

const TYPE_META: Record<NotificationType, { icon: IconName; color: string; label: string }> = {
  trainer_assigned: { icon: 'person-add-outline', color: '#38BDF8', label: 'Trainer' },
  workout_assigned: { icon: 'barbell-outline', color: '#C9A66B', label: 'Workout' },
  diet_assigned: { icon: 'nutrition-outline', color: '#4ADE80', label: 'Diet plan' },
  message_received: { icon: 'chatbubbles-outline', color: '#A78BFA', label: 'Message' },
  workout_reminder: { icon: 'alarm-outline', color: '#F59E0B', label: 'Reminder' },
  profile_reminder: { icon: 'clipboard-outline', color: '#F87171', label: 'Profile' },
  missed_call: { icon: 'call-outline', color: '#EF4444', label: 'Missed call' },
  signup_request: { icon: 'person-add-outline', color: '#FBBF24', label: 'Signup' },
};

function relativeTime(iso: string): string {
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export default function NotificationsRoute() {
  return (
    <RequireRole roles={['client', 'trainer', 'admin', 'super_admin']}>
      <NotificationsScreen />
    </RequireRole>
  );
}

function NotificationsScreen() {
  const { user } = useAuth();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const feed = useApi(() => notificationsApi.list(), `notifications:list:${user?.uid ?? ''}`);
  const [busyAll, setBusyAll] = useState(false);

  const reload = feed.reload;
  useEffect(() => {
    const u1 = subscribeChatEvent('notification:new', reload);
    const u2 = subscribeChatEvent('connect', reload);
    return () => { u1(); u2(); };
  }, [reload]);

  const allItems = feed.data?.notifications ?? [];
  const items = filter === 'unread' ? allItems.filter((n) => !n.isRead) : allItems;
  const unread = feed.data?.unread ?? 0;

  async function openNotification(n: AppNotification) {
    if (!n.isRead) {
      feed.setData((cur) => cur ? {
        notifications: cur.notifications.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)),
        unread: Math.max(0, cur.unread - 1),
      } : cur);
      void notificationsApi.markRead(n.id).catch(() => {});
    }
    if (n.link) {
      router.push(n.link as Href);
    }
  }

  async function markAllRead() {
    if (!unread || busyAll) return;
    setBusyAll(true);
    try {
      await notificationsApi.markAllRead();
      feed.setData((cur) => cur ? {
        notifications: cur.notifications.map((x) => ({ ...x, isRead: true })),
        unread: 0,
      } : cur);
    } finally {
      setBusyAll(false);
    }
  }

  async function removeOne(id: string) {
    try {
      const res = await notificationsApi.remove(id);
      feed.setData((cur) => cur ? {
        notifications: cur.notifications.filter((x) => x.id !== id),
        unread: res.unread,
      } : cur);
    } catch {
      // Ignore transient delete failure.
    }
  }

  return (
    <BackPage
      p={p}
      kicker="NOTIFICATIONS"
      title="Activity & alerts"
      onRefresh={feed.reload}
      refreshing={feed.loading && !!feed.data}
      maxWidth={760}
    >
      <AdminAttentionSection />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <Chips
          p={p}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `All (${allItems.length})` },
            { value: 'unread', label: `Unread (${unread})` },
          ]}
        />
        {unread > 0 && (
          <Button p={p} small kind="outline" label="Mark all read" icon="checkmark-done-outline" loading={busyAll}
            onPress={() => void markAllRead()} />
        )}
      </View>

      {feed.error && <Notice text={feed.error} />}
      {!feed.data && !feed.error && <Loading />}

      {feed.data && items.length === 0 && (
        <Empty
          p={p}
          icon="notifications-off-outline"
          text={filter === 'unread' ? 'You are all caught up — no unread notifications.' : 'No notifications yet.'}
        />
      )}

      <View style={{ gap: 10 }}>
        {items.map((n) => {
          const meta = TYPE_META[n.type] ?? { icon: 'notifications-outline', color: p.accent, label: 'Update' };
          return (
            <Pressable
              key={n.id}
              onPress={() => void openNotification(n)}
              accessibilityRole="button"
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 12,
                padding: 14,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: n.isRead ? p.border : meta.color + '88',
                backgroundColor: pressed ? p.elevated : (n.isRead ? p.card : meta.color + '14'),
              })}
            >
              <View style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: meta.color + '24',
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: 2,
              }}>
                <Ionicons name={meta.icon} size={20} color={meta.color} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ color: meta.color, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                    {meta.label}
                  </Text>
                  <Text style={{ color: p.textSecondary, fontSize: 11.5 }}>{relativeTime(n.createdAt)}</Text>
                  {!n.isRead && (
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.accent }} />
                  )}
                </View>
                <Text style={{ color: p.text, fontSize: 15, fontWeight: n.isRead ? '700' : '800' }}>{n.title}</Text>
                {n.body ? <Text style={{ color: p.textSecondary, fontSize: 13, lineHeight: 18 }}>{n.body}</Text> : null}
              </View>
              <Pressable onPress={() => void removeOne(n.id)} hitSlop={10} accessibilityLabel="Dismiss notification">
                <Ionicons name="close" size={18} color={p.textSecondary} />
              </Pressable>
            </Pressable>
          );
        })}
      </View>
    </BackPage>
  );
}
