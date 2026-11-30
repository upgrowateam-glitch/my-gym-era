// Trainer → Messages & Feedback: strictly lists ONLY the users assigned to
// this trainer. No option to message another trainer's users.

import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { chatApi, coachFeedbackApi } from '@/lib/chat';
import { subscribeChatEvent } from '@/lib/socket';
import type { TrainerUser } from '@/lib/types';
import { useApi } from '@/lib/useApi';
import { FeedbackCard } from '@/components/chat/FeedbackPanel';
import { Avatar, Notice, Page } from '@/components/ui/UI';
import { Loading, Muted, Panel, shortDate } from '@/components/staff/DashboardUI';
import { TRAINER as p } from '@/theme/palettes';

export default function TrainerMessages() {
  const { user } = useAuth();
  const data = useApi(async () => {
    const [users, chats, feedback] = await Promise.all([
      api.get<{ users: TrainerUser[] }>('/api/trainer/users').then((r) => r.users),
      chatApi.list('trainer'),
      coachFeedbackApi.trainerRecent(),
    ]);
    return { users, chats, feedback };
  }, `chat:trainer-inbox:${user?.uid ?? ''}`);

  const [typingIds, setTypingIds] = useState<Record<string, boolean>>({});
  const reload = data.reload;

  useEffect(() => {
    const onSync = () => { reload(); };
    const u1 = subscribeChatEvent('message:new', onSync);
    const u2 = subscribeChatEvent('chat:updated', onSync);
    const u3 = subscribeChatEvent('connect', onSync);
    const u4 = subscribeChatEvent('typing:update', (ev) => {
      if (ev.role !== 'client') return;
      setTypingIds((cur) => ({ ...cur, [ev.clientId]: ev.isTyping }));
    });
    return () => {
      u1(); u2(); u3(); u4();
    };
  }, [reload]);

  const d = data.data;
  const chatById = new Map((d?.chats ?? []).map((c) => [c.clientId, c]));
  const rows = [...(d?.users ?? [])].sort((a, b) => {
    const ca = chatById.get(a.uid);
    const cb = chatById.get(b.uid);
    const unreadDiff = (cb?.unreadAdminCount ?? 0) - (ca?.unreadAdminCount ?? 0);
    if (unreadDiff !== 0) return unreadDiff;
    return (cb?.lastMessageTime ?? '').localeCompare(ca?.lastMessageTime ?? '');
  });

  return (
    <Page p={p} kicker="TRAINER" title="Messages & Feedback" onRefresh={data.reload} refreshing={data.loading && !!d} wide>
      {data.error && <Notice text={data.error} />}
      {!d && !data.error ? <Loading /> : (
        <>
          <Panel title="My assigned users" icon="chatbubbles-outline">
            {rows.length === 0 ? (
              <Muted>No users assigned to you yet. You can only message users assigned to you.</Muted>
            ) : (
              <View style={{ gap: 8 }}>
                {rows.map((u) => {
                  const c = chatById.get(u.uid);
                  const unread = c?.unreadAdminCount ?? u.unreadMessages ?? 0;
                  return (
                    <Pressable key={u.uid} onPress={() => router.push(`/chat/${u.uid}`)} accessibilityRole="button"
                      style={({ pressed }) => ({
                        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14,
                        borderWidth: 1, borderColor: unread ? p.accent + '88' : p.border,
                        backgroundColor: pressed ? p.elevated : p.bg,
                      })}>
                      <Avatar p={p} name={u.displayName || u.email} size={42} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ color: p.text, fontWeight: '800', fontSize: 15 }} numberOfLines={1}>
                          {u.displayName || u.email}
                        </Text>
                        <Text style={{ color: typingIds[u.uid] ? '#4ADE80' : p.textSecondary, fontSize: 13, fontWeight: typingIds[u.uid] ? '700' : '400' }} numberOfLines={1}>
                          {typingIds[u.uid] ? 'Typing...' : (c?.lastMessage || 'Tap to message or leave feedback')}
                        </Text>
                      </View>
                      {unread > 0 && (
                        <View style={{ minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center' }}>
                          <Text style={{ color: p.onAccent, fontWeight: '800', fontSize: 12 }}>{unread}</Text>
                        </View>
                      )}
                      <Ionicons name="chevron-forward" size={18} color={p.textSecondary} />
                    </Pressable>
                  );
                })}
                <Muted>Only your own assigned users appear here.</Muted>
              </View>
            )}
          </Panel>

          <Panel title="Feedback history (assigned users)" icon="star-outline">
            {(d?.feedback ?? []).length === 0 ? (
              <Muted>No feedback exchanged with your assigned users yet.</Muted>
            ) : (
              <View style={{ gap: 8 }}>
                {d!.feedback.slice(0, 15).map((item) => (
                  <Pressable key={item.id} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: item.clientId, tab: 'feedback' } })}
                    accessibilityRole="button">
                    <FeedbackCard p={p} item={item} viewerId={user?.uid} showClient />
                  </Pressable>
                ))}
                <Muted>Latest {Math.min(15, d!.feedback.length)} entries · updated {shortDate(d!.feedback[0].createdAt)}</Muted>
              </View>
            )}
          </Panel>
        </>
      )}
    </Page>
  );
}
