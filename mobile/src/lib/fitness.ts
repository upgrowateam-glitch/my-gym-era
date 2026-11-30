// Fitness profile (Phase 2): types, answer options and server calls.
// The server validates every answer and calculates BMI / age / sleep hours;
// the app only calculates BMI itself for the live preview while typing.

import { api } from '@/lib/api';
import type { User } from '@/lib/types';
import type { IconName } from '@/components/ui/UI';

export type Gender = 'male' | 'female' | 'other' | 'prefer_not_to_say';
export type Smoking = 'never' | 'quit' | 'current';
export type Goal = 'lose_weight' | 'build_muscle' | 'get_fitter' | 'endurance' | 'flexibility' | 'stay_healthy';
export type Experience = 'beginner' | 'intermediate' | 'advanced';
export type PastTraining = 'gym' | 'home' | 'running' | 'yoga' | 'sports' | 'swimming' | 'none';
export type TrainingDuration = 'under_6_months' | '6_to_12_months' | '1_to_3_years' | 'over_3_years';
export type WorkType = 'desk' | 'mixed' | 'physical';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
export type WorkoutTime = 'early_morning' | 'morning' | 'afternoon' | 'evening' | 'night' | 'flexible';
export type DietType = 'vegetarian' | 'non_vegetarian' | 'eggetarian' | 'vegan' | 'jain';
export type EatingOut = 'rarely' | 'weekly' | 'few_times_week' | 'daily';
export type SleepQuality = 'poor' | 'fair' | 'good' | 'great';
export type BmiCategory = 'underweight' | 'normal' | 'overweight' | 'obese';
export type HeightUnit = 'cm' | 'in';
export type WeightUnit = 'kg' | 'st';

export const CM_PER_INCH = 2.54;
export const KG_PER_STONE = 6.35029318;

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

export const cmToIn = (cm: number) => round1(cm / CM_PER_INCH);
export const inToCm = (inches: number) => round1(inches * CM_PER_INCH);
export const kgToSt = (kg: number) => round2(kg / KG_PER_STONE);
export const stToKg = (stone: number) => round1(stone * KG_PER_STONE);

export function formatFeetInches(inches: number): string {
  const total = Math.round(inches);
  return `${Math.floor(total / 12)} ft ${total % 12} in`;
}

export function formatStonePounds(stone: number): string {
  const totalLb = Math.round(stone * 14);
  return `${Math.floor(totalLb / 14)} st ${totalLb % 14} lb`;
}

export interface FitnessProfile {
  personal: { displayName: string; gender: Gender; dateOfBirth: string; whatsapp: string | null } | null;
  body: { heightCm: number; weightKg: number; targetWeightKg: number | null } | null;
  health: { injuries: string; medicalConditions: string; smoking: Smoking } | null;
  goals: {
    mainGoal: Goal; extraGoals: Goal[]; experience: Experience;
    // Added later: older profiles may not have these yet.
    pastTraining?: PastTraining[]; trainingDuration?: TrainingDuration | null; experienceNotes?: string;
  } | null;
  routine: { workType: WorkType; activityLevel: ActivityLevel; workoutDays: number; workoutTime: WorkoutTime } | null;
  food: { dietType: DietType; mealsPerDay: number; waterLitres: number; avoidFoods: string; eatingOut: EatingOut } | null;
  sleep: { bedtime: string; wakeTime: string; sleepHours: number; quality: SleepQuality } | null;
  bmi: { value: number; category: BmiCategory } | null;
  age: number | null;
  missing: Section[];
  completedAt: string | null;
  updatedAt: string | null;
}

export type Section = 'personal' | 'body' | 'health' | 'goals' | 'routine' | 'food' | 'sleep';

export interface Option<T extends string> { value: T; label: string; detail?: string; icon?: IconName }

export const GENDERS: Option<Gender>[] = [
  { value: 'male', label: 'Male', icon: 'male' },
  { value: 'female', label: 'Female', icon: 'female' },
  { value: 'other', label: 'Other', icon: 'person' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say', icon: 'remove-circle-outline' },
];

export const SMOKING: Option<Smoking>[] = [
  { value: 'never', label: 'Never smoked' },
  { value: 'quit', label: 'Quit' },
  { value: 'current', label: 'I smoke' },
];

export const GOALS: Option<Goal>[] = [
  { value: 'lose_weight', label: 'Lose weight', detail: 'Burn fat and get leaner', icon: 'flame-outline' },
  { value: 'build_muscle', label: 'Build muscle', detail: 'Get stronger and add muscle', icon: 'barbell-outline' },
  { value: 'get_fitter', label: 'Get fitter', detail: 'Feel fitter in daily life', icon: 'fitness-outline' },
  { value: 'endurance', label: 'Improve endurance', detail: 'Run, cycle or play longer', icon: 'bicycle-outline' },
  { value: 'flexibility', label: 'Flexibility & mobility', detail: 'Move freely, less stiffness', icon: 'body-outline' },
  { value: 'stay_healthy', label: 'Stay healthy', detail: 'Keep a healthy routine', icon: 'heart-outline' },
];

export const EXPERIENCE: Option<Experience>[] = [
  { value: 'beginner', label: 'Beginner', detail: 'New to training or restarting' },
  { value: 'intermediate', label: 'Intermediate', detail: 'Training regularly for 6+ months' },
  { value: 'advanced', label: 'Advanced', detail: 'Training seriously for years' },
];

export const PAST_TRAINING: Option<PastTraining>[] = [
  { value: 'gym', label: 'Gym / weights', icon: 'barbell-outline' },
  { value: 'home', label: 'Home workouts', icon: 'home-outline' },
  { value: 'running', label: 'Running / cycling', icon: 'walk-outline' },
  { value: 'yoga', label: 'Yoga / pilates', icon: 'body-outline' },
  { value: 'sports', label: 'Sports', icon: 'football-outline' },
  { value: 'swimming', label: 'Swimming', icon: 'water-outline' },
  { value: 'none', label: 'None yet', icon: 'remove-circle-outline' },
];

export const TRAINING_DURATION: Option<TrainingDuration>[] = [
  { value: 'under_6_months', label: 'Under 6 months' },
  { value: '6_to_12_months', label: '6–12 months' },
  { value: '1_to_3_years', label: '1–3 years' },
  { value: 'over_3_years', label: 'Over 3 years' },
];

export const WORK_TYPES: Option<WorkType>[] = [
  { value: 'desk', label: 'Desk job', detail: 'Mostly sitting', icon: 'laptop-outline' },
  { value: 'mixed', label: 'Mixed', detail: 'Some walking and standing', icon: 'walk-outline' },
  { value: 'physical', label: 'Physical work', detail: 'On my feet, lifting', icon: 'construct-outline' },
];

export const ACTIVITY_LEVELS: Option<ActivityLevel>[] = [
  { value: 'sedentary', label: 'Sedentary', detail: 'Little or no exercise' },
  { value: 'light', label: 'Lightly active', detail: 'Exercise 1–3 days a week' },
  { value: 'moderate', label: 'Moderately active', detail: 'Exercise 3–5 days a week' },
  { value: 'active', label: 'Very active', detail: 'Hard exercise 6–7 days a week' },
  { value: 'very_active', label: 'Extremely active', detail: 'Hard daily training or a physical job' },
];

export const WORKOUT_TIMES: Option<WorkoutTime>[] = [
  { value: 'early_morning', label: 'Early morning', detail: '5–7 am' },
  { value: 'morning', label: 'Morning', detail: '7–11 am' },
  { value: 'afternoon', label: 'Afternoon', detail: '12–4 pm' },
  { value: 'evening', label: 'Evening', detail: '4–8 pm' },
  { value: 'night', label: 'Night', detail: 'After 8 pm' },
  { value: 'flexible', label: 'Flexible', detail: 'Any time' },
];

export const DIET_TYPES: Option<DietType>[] = [
  { value: 'vegetarian', label: 'Vegetarian', detail: 'No meat, fish or eggs', icon: 'leaf-outline' },
  { value: 'non_vegetarian', label: 'Non-vegetarian', detail: 'Meat, fish and eggs', icon: 'fish-outline' },
  { value: 'eggetarian', label: 'Eggetarian', detail: 'Vegetarian + eggs', icon: 'egg-outline' },
  { value: 'vegan', label: 'Vegan', detail: 'No animal products, no dairy', icon: 'nutrition-outline' },
  { value: 'jain', label: 'Jain', detail: 'No root vegetables, onion or garlic', icon: 'flower-outline' },
];

export const EATING_OUT: Option<EatingOut>[] = [
  { value: 'rarely', label: 'Rarely' },
  { value: 'weekly', label: 'Once a week' },
  { value: 'few_times_week', label: 'A few times a week' },
  { value: 'daily', label: 'Almost daily' },
];

export const SLEEP_QUALITY: Option<SleepQuality>[] = [
  { value: 'poor', label: 'Poor' },
  { value: 'fair', label: 'Fair' },
  { value: 'good', label: 'Good' },
  { value: 'great', label: 'Great' },
];

export const BMI_INFO: Record<BmiCategory, { label: string; color: string; range: string; note: string }> = {
  underweight: { label: 'Underweight', color: '#64B5F6', range: 'below 18.5', note: 'Your trainer can help you gain healthy weight and strength.' },
  normal: { label: 'Healthy weight', color: '#6FE0A0', range: '18.5 – 24.9', note: 'You are in the healthy range. Great place to build from.' },
  overweight: { label: 'Overweight', color: '#F2C14E', range: '25 – 29.9', note: 'Small, steady changes in training and food make a big difference.' },
  obese: { label: 'Obese', color: '#EF7A6A', range: '30 and above', note: 'Your trainer will start gently and build up safely with you.' },
};

export const labelOf = <T extends string>(opts: Option<T>[], v: T | null | undefined) =>
  opts.find((o) => o.value === v)?.label ?? '—';

/** "Before: Gym / weights, Yoga / pilates · 6–12 months" (or a note that it is not answered yet). */
export function pastTrainingText(g: NonNullable<FitnessProfile['goals']>): string {
  if (!g.pastTraining?.length) return 'Past training: not answered yet';
  if (g.pastTraining.includes('none')) return 'No previous training';
  const kinds = g.pastTraining.map((t) => labelOf(PAST_TRAINING, t)).join(', ');
  return `Before: ${kinds}${g.trainingDuration ? ` · ${labelOf(TRAINING_DURATION, g.trainingDuration).toLowerCase()}` : ''}`;
}

/** Same formula as the server (kg / m²), for the live preview. */
export function bmiFor(heightCm: number, weightKg: number): { value: number; category: BmiCategory } | null {
  if (!(heightCm >= 100 && heightCm <= 250 && weightKg >= 25 && weightKg <= 300)) return null;
  const value = Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10;
  const category: BmiCategory = value < 18.5 ? 'underweight' : value < 25 ? 'normal' : value < 30 ? 'overweight' : 'obese';
  return { value, category };
}

export function sleepHoursFor(bedtime: string, wakeTime: string): number {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let diff = toMin(wakeTime) - toMin(bedtime);
  if (diff <= 0) diff += 24 * 60;
  return Math.round((diff / 60) * 10) / 10;
}

export function ageFrom(dob: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (!m) return null;
  const now = new Date();
  let age = now.getFullYear() - Number(m[1]);
  if (now.getMonth() + 1 < Number(m[2]) || (now.getMonth() + 1 === Number(m[2]) && now.getDate() < Number(m[3]))) age -= 1;
  return age;
}

export const getFitness = () =>
  api.get<{ fitness: FitnessProfile; profileCompleted: boolean }>('/api/users/me/fitness-profile');

export const saveSection = <S extends Section>(section: S, data: object) =>
  api.put<{ fitness: FitnessProfile; user?: User }>(`/api/users/me/fitness-profile/${section}`, { data });

/** Staff: one User's profile (the server checks who may see it). */
export const getFitnessOf = (uid: string) =>
  api.get<{ fitness: FitnessProfile; profileCompleted: boolean }>(`/api/users/${uid}/fitness-profile`);

export const completeFitness = () =>
  api.post<{ fitness: FitnessProfile; user: User }>('/api/users/me/fitness-profile/complete');
