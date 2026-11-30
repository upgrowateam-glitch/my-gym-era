// Phase 9: Trainer feedback, User feedback & chronological Feedback history.
// Shared between /chat/[id] (Feedback tab) and member/[id] (Feedback section).

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/useApi';
import {
  FEEDBACK_TOPICS, coachFeedbackApi, type CoachFeedback, type FeedbackTopic,
} from '@/lib/chat';
import { Button, Card, Chips, Field, Notice, type Palette } from '@/components/ui/UI';
import { GREEN, Loading, Muted, Panel, shortDate } from '@/components/staff/DashboardUI';

const TOPIC_COLORS: Record<FeedbackTopic, string> = {
  workout: '#C9A66B',
  diet: '#4ADE80',
  overall: '#60A5FA',
};

export function FeedbackPanel({ p, userId, clientName, canPost = true }: {
  p: Palette;
  userId: string;
  clientName?: string;
  canPost?: boolean;
}) {
  const { user } = useAuth();
  const isSelf = userId === 'me' || userId === user?.uid;
  const res = useApi(() => coachFeedbackApi.list(userId), `feedback:user:${userId}`);
  const items = res.data ?? [];

  const [topic, setTopic] = useState<FeedbackTopic>('overall');
  const [rating, setRating] = useState<number>(5);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function submit() {
    setError(null);
    setInfo(null);
    const trimmed = message.trim();
    if (!trimmed) {
      setError('Please write your feedback message.');
      return;
    }
    setSending(true);
    try {
      const entry = await coachFeedbackApi.send(userId, { topic, rating, message: trimmed });
      setMessage('');
      setInfo(isSelf ? 'Feedback sent to your trainer.' : `Feedback saved for ${clientName || 'user'}.`);
      res.setData((cur) => [entry, ...(cur ?? [])]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not submit feedback.');
    } finally {
      setSending(false);
    }
  }

  return (
    <View style={{ gap: 14 }}>
      {canPost && (
        <Panel title={isSelf ? 'Give feedback to your trainer' : `Give trainer feedback${clientName ? ` to ${clientName}` : ''}`} icon="star-outline">
          <Chips p={p} value={topic} onChange={setTopic} options={FEEDBACK_TOPICS} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ color: p.textSecondary, fontSize: 13, marginRight: 4 }}>Rating</Text>
            {[1, 2, 3, 4, 5].map((star) => (
              <Pressable key={star} onPress={() => setRating(star)} hitSlop={6} accessibilityLabel={`${star} stars`}>
                <Ionicons name={star <= rating ? 'star' : 'star-outline'} size={22} color={star <= rating ? p.accent : p.textSecondary} />
              </Pressable>
            ))}
          </View>
          <Field p={p} label="Feedback" icon="chatbox-ellipses-outline" value={message} onChangeText={setMessage}
            multiline maxLength={2000}
            placeholder={isSelf
              ? 'Share how your workouts or diet plan felt this week...'
              : 'Share progress notes, form tips, or diet adjustments...'}
            style={{ flex: 1, color: p.text, fontSize: 15, paddingVertical: 10, minHeight: 74, textAlignVertical: 'top', outlineStyle: 'none' } as never} />
          {error && <Notice text={error} />}
          {info && <Notice kind="info" text={info} />}
          <Button p={p} label="Submit feedback" icon="send-outline" loading={sending} onPress={() => void submit()} />
        </Panel>
      )}

      <Panel title={`Feedback history (${items.length})`} icon="time-outline">
        {res.error && <Notice text={res.error} />}
        {!res.data && !res.error ? <Loading /> : items.length === 0 ? (
          <Muted>No feedback entries yet.</Muted>
        ) : (
          <View style={{ gap: 10 }}>
            {items.map((item) => <FeedbackCard key={item.id} p={p} item={item} viewerId={user?.uid} />)}
          </View>
        )}
      </Panel>
    </View>
  );
}

export function FeedbackCard({ p, item, viewerId, showClient }: {
  p: Palette; item: CoachFeedback; viewerId?: string; showClient?: boolean;
}) {
  const fromMe = !!viewerId && item.authorId === viewerId;
  const roleLabel = item.authorRole === 'client' ? 'User feedback' : item.authorRole === 'trainer' ? 'Trainer feedback' : 'Admin feedback';
  const topicColor = TOPIC_COLORS[item.topic] ?? p.accent;
  return (
    <Card p={p} style={{ gap: 6, padding: 12, backgroundColor: p.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Text style={{ color: p.text, fontWeight: '800', fontSize: 13.5, flex: 1 }} numberOfLines={1}>
          {fromMe ? 'You' : (item.authorName || roleLabel)}
          {showClient && item.clientName ? ` → ${item.clientName}` : ''}
        </Text>
        <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: topicColor + '22' }}>
          <Text style={{ color: topicColor, fontSize: 11.5, fontWeight: '800', textTransform: 'capitalize' }}>{item.topic}</Text>
        </View>
        <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: p.elevated }}>
          <Text style={{ color: item.authorRole === 'client' ? GREEN : p.accent, fontSize: 11, fontWeight: '700' }}>
            {roleLabel}
          </Text>
        </View>
      </View>
      {item.rating !== null && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          {[1, 2, 3, 4, 5].map((s) => (
            <Ionicons key={s} name={s <= item.rating! ? 'star' : 'star-outline'} size={13} color={s <= item.rating! ? p.accent : p.textSecondary} />
          ))}
        </View>
      )}
      <Text style={{ color: p.text, fontSize: 14, lineHeight: 20 }}>{item.message}</Text>
      <Text style={{ color: p.textSecondary, fontSize: 11.5 }}>{shortDate(item.createdAt)}</Text>
    </Card>
  );
}
