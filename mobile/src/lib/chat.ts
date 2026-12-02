// Phase 9: Messaging (trainer ↔ assigned user, workout & diet doubts) and
// bidirectional coaching feedback + history.

import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { api, ApiError } from './api';
import { subscribeChatEvent } from './socket';
import { getItem, removeItem, setItem } from './storage';
import { invalidateApiCache } from './useApi';
import type { PickedFile } from './upload';

export type ChatTopic = 'general' | 'workout' | 'diet';
export type FeedbackTopic = 'workout' | 'diet' | 'overall';

export const CHAT_TOPICS: { value: ChatTopic; label: string; short: string }[] = [
  { value: 'general', label: 'General', short: 'General' },
  { value: 'workout', label: 'Workout doubt', short: 'Workout' },
  { value: 'diet', label: 'Diet doubt', short: 'Diet' },
];

export const FEEDBACK_TOPICS: { value: FeedbackTopic; label: string }[] = [
  { value: 'workout', label: 'Workout' },
  { value: 'diet', label: 'Diet' },
  { value: 'overall', label: 'Overall' },
];

export interface ChatThread {
  id: string;
  clientId: string;
  clientName: string;
  lastMessage: string;
  lastMessageTime: string | null;
  unreadAdminCount: number;
  unreadClientCount: number;
  otherOnline?: boolean;
}

export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string | null;
  senderRole: 'client' | 'trainer' | 'admin';
  topic: ChatTopic;
  text: string;
  imageUrl: string | null;
  audioUrl?: string | null;
  audioDurationSeconds?: number | null;
  timestamp: string;
  deliveredAt?: string | null;
  readAt?: string | null;
  isRead: boolean;
  status?: MessageStatus;
  /** Set on the line a finished in-app call leaves in the chat. */
  callId?: string | null;
  /** Set when the sender changed the text after sending. */
  editedAt?: string | null;
  /** Everyone's reactions (double-tap 👍). */
  reactions?: MessageReaction[];
}

export function messageStatus(m: ChatMessage): MessageStatus {
  if (m.status === 'pending') return 'pending';
  if (m.isRead || m.readAt) return 'read';
  if (m.deliveredAt) return 'delivered';
  return 'sent';
}

export interface CoachFeedback {
  id: string;
  clientId: string;
  clientName: string | null;
  authorId: string | null;
  authorName: string;
  authorRole: 'client' | 'trainer' | 'admin';
  topic: FeedbackTopic;
  rating: number | null;
  message: string;
  createdAt: string;
}

export async function uploadChatImage(file: PickedFile): Promise<string> {
  const form = new FormData();
  const name = file.fileName?.trim() || 'chat.jpg';
  const type = file.mimeType && file.mimeType.includes('/') ? file.mimeType : 'image/jpeg';
  if (Platform.OS === 'web') {
    const blob = file.file ?? await (await fetch(file.uri)).blob();
    if (!blob || blob.size === 0) {
      throw new ApiError(400, 'Photo was empty. Please retake or pick another image.', 'empty_image');
    }
    form.append('file', blob, name);
  } else {
    form.append('file', { uri: file.uri, name, type } as never);
  }
  const res = await api.upload<{ url: string }>('/api/uploads/chat-image', form);
  return res.url;
}

export async function uploadChatAudio(uri: string, mimeType?: string): Promise<string> {
  const form = new FormData();
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    if (!blob || blob.size === 0) {
      throw new ApiError(400, 'Voice recording was empty. Record for at least 1 second.', 'empty_audio');
    }
    const mt = (blob.type || mimeType || '').toLowerCase();
    const ext = mt.includes('mp4') || mt.includes('m4a')
      ? 'm4a'
      : mt.includes('ogg')
      ? 'ogg'
      : mt.includes('wav')
      ? 'wav'
      : mt.includes('mpeg') || mt.includes('mp3')
      ? 'mp3'
      : mt.includes('aac')
      ? 'aac'
      : 'webm';
    form.append('file', blob, `voice.${ext}`);
  } else {
    const ext = uri.split('.').pop()?.split('?')[0]?.toLowerCase() || 'm4a';
    const type = mimeType || (ext === 'caf' ? 'audio/x-caf' : ext === '3gp' ? 'audio/3gpp' : ext === 'amr' ? 'audio/amr' : 'audio/mp4');
    form.append('file', { uri, name: `voice.${ext}`, type } as never);
  }
  const res = await api.upload<{ url: string }>('/api/uploads/chat-audio', form);
  return res.url;
}

const clearChatCaches = () => {
  invalidateApiCache('chat:');
  invalidateApiCache('dashboard:');
};

export interface MessageReaction { userId: string; emoji: string }

/** Text messages can be edited for this long after sending (same as the server). */
export const EDIT_WINDOW_MS = 15 * 60_000;

export const chatApi = {
  list: (scope?: 'trainer') =>
    api.get<{ chats: ChatThread[] }>('/api/chats', scope ? { scope } : undefined).then((r) => r.chats),
  unreadCount: (scope?: 'trainer') =>
    api.get<{ unread: number }>('/api/chats/unread-count', scope ? { scope } : undefined).then((r) => r.unread),
  get: (clientId: string) =>
    api.get<{ chat: ChatThread }>(`/api/chats/${clientId}`).then((r) => r.chat),
  messages: (clientId: string, topic?: ChatTopic) =>
    api.get<{ messages: ChatMessage[] }>(`/api/chats/${clientId}/messages`, topic ? { topic, limit: 100 } : { limit: 100 }).then((r) => r.messages),
  send: async (clientId: string, body: {
    text?: string; imageUrl?: string; audioUrl?: string; audioDurationSeconds?: number; topic?: ChatTopic;
  }) => {
    const res = await api.post<{ message: ChatMessage; chat: ChatThread }>(`/api/chats/${clientId}/messages`, body);
    clearChatCaches();
    return res;
  },
  /** Remove my message for both people (photo / voice file too). */
  unsend: async (clientId: string, messageId: string) => {
    const res = await api.delete<{ ok: true; chat: ChatThread }>(`/api/chats/${clientId}/messages/${messageId}`);
    clearChatCaches();
    return res;
  },
  edit: (clientId: string, messageId: string, text: string) =>
    api.patch<{ message: ChatMessage }>(`/api/chats/${clientId}/messages/${messageId}`, { text }).then((r) => r.message),
  /** emoji null = remove my reaction. */
  react: (clientId: string, messageId: string, emoji: string | null) =>
    api.put<{ message: ChatMessage }>(`/api/chats/${clientId}/messages/${messageId}/reaction`, { emoji }).then((r) => r.message),
  /** Clear chat: hides all messages up to now from MY view only. */
  clear: async (clientId: string) => {
    const res = await api.post<{ ok: true; clearedAt: string }>(`/api/chats/${clientId}/clear`, {});
    clearChatCaches();
    return res;
  },
  markRead: async (clientId: string) => {
    const res = await api.post<{ chat: ChatThread }>(`/api/chats/${clientId}/read`, {});
    clearChatCaches();
    return res.chat;
  },
};

export const coachFeedbackApi = {
  list: (userId: string) =>
    api.get<{ feedback: CoachFeedback[] }>(`/api/users/${userId}/coach-feedback`).then((r) => r.feedback),
  send: async (userId: string, body: { topic: FeedbackTopic; rating?: number | null; message: string }) => {
    const res = await api.post<{ entry: CoachFeedback }>(`/api/users/${userId}/coach-feedback`, body);
    invalidateApiCache('feedback:');
    invalidateApiCache('dashboard:');
    return res.entry;
  },
  trainerRecent: () =>
    api.get<{ feedback: CoachFeedback[] }>('/api/trainer/feedback').then((r) => r.feedback),
};

// ── Offline outbox queue ─────────────────────────────────────────────────────
export interface QueuedChatMessage {
  localId: string;
  targetUserId: string;
  topic: ChatTopic;
  text: string;
  imageUrl: string | null;
  timestamp: string;
  senderId: string;
  senderRole: 'client' | 'trainer' | 'admin';
}

const outboxKey = (uid: string) => `mge_chat_outbox:${uid}`;

export async function loadOutbox(uid: string): Promise<QueuedChatMessage[]> {
  try {
    const raw = await getItem(outboxKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveOutbox(uid: string, items: QueuedChatMessage[]): Promise<void> {
  try {
    if (items.length === 0) await removeItem(outboxKey(uid));
    else await setItem(outboxKey(uid), JSON.stringify(items.slice(-20)));
  } catch {
    // Ignore storage limits on constrained devices.
  }
}

export async function enqueueOutbox(uid: string, item: QueuedChatMessage): Promise<void> {
  const existing = await loadOutbox(uid);
  await saveOutbox(uid, [...existing, item]);
}

export async function flushOutbox(uid: string, targetUserId?: string): Promise<ChatMessage[]> {
  const items = await loadOutbox(uid);
  if (items.length === 0) return [];
  const remaining: QueuedChatMessage[] = [];
  const sent: ChatMessage[] = [];
  for (const item of items) {
    if (targetUserId && item.targetUserId !== targetUserId) {
      remaining.push(item);
      continue;
    }
    try {
      const r = await chatApi.send(item.targetUserId, {
        text: item.text || undefined,
        imageUrl: item.imageUrl || undefined,
        topic: item.topic,
      });
      sent.push(r.message);
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) {
        remaining.push(item);
      }
      // Validation / auth errors are dropped from queue so they do not block future sends.
    }
  }
  await saveOutbox(uid, remaining);
  return sent;
}

export function queuedToChatMessage(q: QueuedChatMessage): ChatMessage {
  return {
    id: q.localId,
    senderId: q.senderId,
    senderName: 'You',
    senderRole: q.senderRole,
    topic: q.topic,
    text: q.text,
    imageUrl: q.imageUrl,
    timestamp: q.timestamp,
    deliveredAt: null,
    readAt: null,
    isRead: false,
    status: 'pending',
  };
}

/**
 * Live unread message counter kept in sync via REST and Socket.IO events.
 */
export function useUnreadChatCount(scope?: 'trainer', enabled = true): number {
  const [count, setCount] = useState(0);

  const sync = useCallback(() => {
    if (!enabled) return;
    void chatApi.unreadCount(scope).then(setCount).catch(() => {});
  }, [scope, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(sync, 0);
    const unsubNew = subscribeChatEvent('message:new', sync);
    const unsubUpd = subscribeChatEvent('chat:updated', sync);
    const unsubConn = subscribeChatEvent('connect', sync);
    return () => {
      clearTimeout(t);
      unsubNew();
      unsubUpd();
      unsubConn();
    };
  }, [enabled, sync]);

  return enabled ? count : 0;
}
