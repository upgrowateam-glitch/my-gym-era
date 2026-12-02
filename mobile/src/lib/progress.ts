// Phase 8: Progress tracking client API + types.

import { Platform } from 'react-native';
import { api } from './api';
import { invalidateApiCache } from './useApi';
import type { PickedFile } from './upload';
import type { BmiCategory } from './fitness';

export interface WeightHistoryPoint {
  id: string;
  date: string;
  recordedAt: string;
  weightKg: number;
  bmi: number | null;
  bmiCategory: BmiCategory | null;
  source: 'profile' | 'diary' | 'admin';
}

export interface BmiHistoryPoint {
  id: string;
  date: string;
  bmi: number;
  category: BmiCategory | null;
  weightKg: number;
  source: 'profile' | 'diary' | 'admin';
}

export interface RecentWorkoutProgress {
  id: string;
  title: string;
  date: string;
  totalItems: number;
  doneItems: number;
  completed: boolean;
}

export interface ActivityDay {
  date: string;
  exercisesPlanned: number;
  exercisesDone: number;
  mealsPlanned: number;
  mealsDone: number;
  weightKg: number | null;
  photoCount: number;
  walkSteps?: number;
  walkDistanceKm?: number;
  active: boolean;
}

export interface WeeklyReportItem {
  weekStart: string;
  weekEnd: string;
  isCurrent: boolean;
  workoutsTotal: number;
  workoutsCompleted: number;
  exercisesPlanned: number;
  exercisesDone: number;
  workoutPct: number | null;
  mealsPlanned: number;
  mealsDone: number;
  mealPct: number | null;
  adherencePct: number | null;
  startWeightKg: number | null;
  endWeightKg: number | null;
  weightChangeKg: number | null;
  startBmi: number | null;
  endBmi: number | null;
  activeDays: number;
  photosCount: number;
  walkSteps?: number;
  walkDistanceKm?: number;
}

export interface ProgressPhoto {
  id: string;
  imageUrl: string;
  caption: string;
  takenOn: string;
  createdAt: string;
}

export interface UserProgress {
  weight: {
    currentKg: number | null;
    startKg: number | null;
    targetKg: number | null;
    changeKg: number | null;
    pendingRequests: number;
    history: WeightHistoryPoint[];
  };
  bmi: {
    current: number | null;
    category: BmiCategory | null;
    start: number | null;
    startCategory: BmiCategory | null;
    change: number | null;
    heightCm: number | null;
    history: BmiHistoryPoint[];
  };
  workouts: {
    totalWorkouts: number;
    completedWorkouts: number;
    totalExercises: number;
    completedExercises: number;
    completionPct: number | null;
    recentWorkouts: RecentWorkoutProgress[];
  };
  dailyActivity: {
    days: ActivityDay[];
    activeDays: number;
    streakDays: number;
  };
  weeklyReport: {
    current: WeeklyReportItem;
    weeks: WeeklyReportItem[];
  };
  walking?: {
    todaySteps: number;
    todayDistanceKm: number;
    weekSteps: number;
    weekDistanceKm: number;
    totalSteps: number;
    totalDistanceKm: number;
    totalSessions: number;
  };
  photos: ProgressPhoto[];
}

export interface ClientProgressSummary {
  uid: string;
  displayName: string;
  email: string;
  trainerId: string | null;
  currentWeightKg: number | null;
  startWeightKg: number | null;
  targetWeightKg: number | null;
  weightChangeKg: number | null;
  bmi: number | null;
  bmiCategory: BmiCategory | null;
  weekExercisesDone: number;
  weekExercisesPlanned: number;
  weekMealsDone: number;
  weekMealsPlanned: number;
  completedWorkouts: number;
  totalWorkouts: number;
  activeDays7d: number;
  lastActivityDate: string | null;
  photosCount: number;
  todaySteps?: number;
  todayDistanceKm?: number;
  weekSteps?: number;
  weekDistanceKm?: number;
  totalWalkSessions?: number;
}

export interface StaffProgressSummary {
  weekStart: string;
  weekEnd: string;
  totals: {
    clients: number;
    activeClients7d: number;
    weekExercisesDone: number;
    weekExercisesPlanned: number;
    weekMealsDone: number;
    weekMealsPlanned: number;
    completedWorkouts: number;
    totalWorkouts: number;
    todaySteps?: number;
    todayDistanceKm?: number;
    weekSteps?: number;
    weekDistanceKm?: number;
  };
  clients: ClientProgressSummary[];
}

export async function uploadProgressPhoto(file: PickedFile): Promise<string> {
  const form = new FormData();
  const name = file.fileName ?? 'progress.jpg';
  const type = file.mimeType ?? 'image/jpeg';
  if (Platform.OS === 'web') {
    const blob = file.file ?? await (await fetch(file.uri)).blob();
    form.append('file', blob, name);
  } else {
    form.append('file', { uri: file.uri, name, type } as never);
  }
  const res = await api.upload<{ url: string }>('/api/uploads/progress-photo', form);
  return res.url;
}

const clearProgressCaches = () => {
  invalidateApiCache('progress:');
  invalidateApiCache('dashboard:');
};

export const progressApi = {
  of: (userId: string, days = 14) =>
    api.get<UserProgress>(`/api/users/${userId}/progress`, { days }),
  logWeight: async (weight: number) => {
    const res = await api.post<{ ok: true; weight: number }>('/api/users/me/weight/log', { weight });
    clearProgressCaches();
    return res;
  },
  requestWeighIn: async (userId: string) => {
    const res = await api.post<{ request: { id: string } }>(`/api/users/${userId}/weight-requests`, {});
    clearProgressCaches();
    return res;
  },
  addPhoto: async (body: { imageUrl: string; caption?: string; takenOn?: string }) => {
    const res = await api.post<{ photo: ProgressPhoto }>('/api/users/me/progress-photos', body);
    clearProgressCaches();
    return res.photo;
  },
  deletePhoto: async (userId: string, photoId: string) => {
    const res = await api.delete<{ ok: true }>(`/api/users/${userId}/progress-photos/${photoId}`);
    clearProgressCaches();
    return res;
  },
  trainerOverview: () => api.get<StaffProgressSummary>('/api/trainer/progress'),
  adminOverview: () => api.get<StaffProgressSummary>('/api/admin/progress'),
};
