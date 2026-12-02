// Phase 10: In-app notifications client + live unread count hook + Admin Activity API.

import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { subscribeChatEvent } from './socket';
import { invalidateApiCache } from './useApi';

export type NotificationType =
  | 'trainer_assigned'
  | 'workout_assigned'
  | 'diet_assigned'
  | 'message_received'
  | 'workout_reminder'
  | 'profile_reminder'
  | 'missed_call'
  | 'signup_request';

export interface AppNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  meta: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface AdminActivitySummary {
  workoutsToday: number;
  workoutsCompletedToday: number;
  mealsLoggedToday: number;
  messages24h: number;
  incompleteProfiles: number;
  unassignedUsers: number;
  workoutsSent7d: number;
  nutritionPlans7d: number;
}

export interface AdminTrainerActivity {
  uid: string;
  displayName: string;
  email: string;
  role: string;
  clientCount: number;
  workoutsSent7d: number;
  nutritionPlans7d: number;
  messages7d: number;
}

export interface AdminActivityEvent {
  id: string;
  kind: 'workout_sent' | 'diet_sent' | 'user_joined' | 'feedback';
  title: string;
  subtitle: string;
  targetId: string;
  timestamp: string;
}

export interface AdminActivityOverview {
  summary: AdminActivitySummary;
  trainerActivity: AdminTrainerActivity[];
  recentEvents: AdminActivityEvent[];
}

export const notificationsApi = {
  list: (unreadOnly = false) =>
    api.get<{ notifications: AppNotification[]; unread: number }>(
      '/api/notifications',
      unreadOnly ? { unread: 'true' } : undefined,
    ),
  unreadCount: () =>
    api.get<{ unread: number }>('/api/notifications/unread-count').then((r) => r.unread),
  markRead: async (id: string) => {
    const res = await api.post<{ notification: AppNotification; unread: number }>(`/api/notifications/${id}/read`, {});
    invalidateApiCache('notifications:');
    return res;
  },
  markAllRead: async () => {
    const res = await api.post<{ ok: boolean; unread: number }>('/api/notifications/read-all', {});
    invalidateApiCache('notifications:');
    return res;
  },
  remove: async (id: string) => {
    const res = await api.delete<{ ok: boolean; unread: number }>(`/api/notifications/${id}`);
    invalidateApiCache('notifications:');
    return res;
  },
  adminActivity: () => api.get<AdminActivityOverview>('/api/admin/activity'),
  registerPushToken: (token: string, platform: string) =>
    api.post<{ ok: boolean }>('/api/notifications/push-token', { token, platform }),
  unregisterPushToken: (token?: string) =>
    api.delete<{ ok: boolean }>('/api/notifications/push-token', token ? { token } : undefined),
};

/** Live unread notifications counter kept in sync via REST and Socket.IO. */
export function useUnreadNotificationsCount(enabled = true): number {
  const [count, setCount] = useState(0);

  const sync = useCallback(() => {
    if (!enabled) return;
    void notificationsApi.unreadCount().then(setCount).catch(() => {});
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(sync, 0);
    const unsubUnread = subscribeChatEvent('notifications:unread', ({ unread }) => setCount(unread));
    const unsubNew = subscribeChatEvent('notification:new', sync);
    const unsubConn = subscribeChatEvent('connect', sync);
    return () => {
      clearTimeout(t);
      unsubUnread();
      unsubNew();
      unsubConn();
    };
  }, [enabled, sync]);

  return enabled ? count : 0;
}
