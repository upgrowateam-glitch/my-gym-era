// Walking tracker API client, types & shared formatting helpers.

import { api } from './api';
import { invalidateApiCache } from './useApi';

export type WalkSource = 'sensor_gps' | 'pedometer' | 'gps_estimated' | 'web_gps' | 'manual' | 'auto';

export interface WalkSession {
  id: string;
  walkDate: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  steps: number;
  distanceMeters: number;
  distanceKm: number;
  source: WalkSource;
  note: string;
  createdAt: string;
}

export interface WalkSummary {
  todaySteps: number;
  todayDistanceKm: number;
  todayDurationSeconds: number;
  todaySessions: number;
  weekSteps: number;
  weekDistanceKm: number;
  weekDurationSeconds: number;
  weekSessions: number;
  totalSteps: number;
  totalDistanceKm: number;
  totalDurationSeconds: number;
  totalSessions: number;
}

export interface WalkDaily {
  date: string;
  steps: number;
  distanceMeters: number;
  distanceKm: number;
  durationSeconds: number;
  sessions: number;
}

export interface WalksResponse {
  summary: WalkSummary;
  daily: WalkDaily[];
  sessions: WalkSession[];
}

export const WALK_SOURCE_LABELS: Record<WalkSource, string> = {
  sensor_gps: 'Sensor + GPS',
  pedometer: 'Step sensor',
  gps_estimated: 'GPS tracked',
  web_gps: 'Browser GPS',
  manual: 'Manual log',
  auto: 'Counted automatically',
};

export function strideMetersForHeight(heightCm?: number | null): number {
  if (!heightCm || !Number.isFinite(heightCm) || heightCm < 100 || heightCm > 240) {
    return 0.72;
  }
  return Math.max(0.55, Math.min(0.95, (heightCm * 0.415) / 100));
}

export function formatWalkDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}:${pad(m)}:${pad(sec)}`;
  return `${pad(m)}:${pad(sec)}`;
}

export function formatSteps(steps: number): string {
  return Math.max(0, Math.round(steps)).toLocaleString('en-US');
}

export function formatKm(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return '0.00 km';
  return `${km.toFixed(2)} km`;
}

export const clearWalkCaches = () => {
  invalidateApiCache('walks:');
  invalidateApiCache('progress:');
  invalidateApiCache('dashboard:');
};

export const walksApi = {
  of: (userId: string, days = 30, limit = 50) =>
    api.get<WalksResponse>(`/api/users/${userId}/walks`, { days, limit }),
  save: async (body: {
    startedAt: string;
    endedAt: string;
    walkDate: string;
    durationSeconds: number;
    steps: number;
    distanceMeters: number;
    source: WalkSource;
    note?: string;
  }) => {
    const res = await api.post<{ session: WalkSession }>('/api/users/me/walks', body);
    clearWalkCaches();
    return res.session;
  },
  /** Automatic daily steps from the phone (one entry per day on the server). */
  autoSync: async (days: { date: string; steps: number; distanceMeters: number }[]) => {
    const res = await api.put<{ days: WalkSession[] }>('/api/users/me/walks/auto', { days });
    clearWalkCaches();
    return res.days;
  },
  remove: async (userId: string, walkId: string) => {
    const res = await api.delete<{ ok: true }>(`/api/users/${userId}/walks/${walkId}`);
    clearWalkCaches();
    return res;
  },
};
