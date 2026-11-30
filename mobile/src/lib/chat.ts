// Phase 9: Messaging (trainer ↔ assigned user, workout & diet doubts) and
// bidirectional coaching feedback + history.

import { Platform } from 'react-native';
import { api } from './api';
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
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string | null;
  senderRole: 'client' | 'trainer' | 'admin';
  topic: ChatTopic;
  text: string;
  imageUrl: string | null;
  timestamp: string;
  isRead: boolean;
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
  const name = file.fileName ?? 'chat.jpg';
  const type = file.mimeType ?? 'image/jpeg';
  if (Platform.OS === 'web') {
    const blob = file.file ?? await (await fetch(file.uri)).blob();
    form.append('file', blob, name);
  } else {
    form.append('file', { uri: file.uri, name, type } as never);
  }
  const res = await api.upload<{ url: string }>('/api/uploads/chat-image', form);
  return res.url;
}

const clearChatCaches = () => {
  invalidateApiCache('chat:');
  invalidateApiCache('dashboard:');
};

export const chatApi = {
  list: (scope?: 'trainer') =>
    api.get<{ chats: ChatThread[] }>('/api/chats', scope ? { scope } : undefined).then((r) => r.chats),
  unreadCount: (scope?: 'trainer') =>
    api.get<{ unread: number }>('/api/chats/unread-count', scope ? { scope } : undefined).then((r) => r.unread),
  get: (clientId: string) =>
    api.get<{ chat: ChatThread }>(`/api/chats/${clientId}`).then((r) => r.chat),
  messages: (clientId: string, topic?: ChatTopic) =>
    api.get<{ messages: ChatMessage[] }>(`/api/chats/${clientId}/messages`, topic ? { topic, limit: 100 } : { limit: 100 }).then((r) => r.messages),
  send: async (clientId: string, body: { text?: string; imageUrl?: string; topic?: ChatTopic }) => {
    const res = await api.post<{ message: ChatMessage; chat: ChatThread }>(`/api/chats/${clientId}/messages`, body);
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
