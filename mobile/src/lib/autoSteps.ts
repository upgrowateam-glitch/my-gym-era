/* eslint-disable @typescript-eslint/no-require-imports -- native parts load only when present (older app builds lack them) */
// Automatic daily steps on the phone (no Start / Stop), like the phone's health app:
//  - Android: Health Connect (steps the phone / Samsung Health / Google Fit already
//    counted), and as a backup the phone's step-counter chip, read every ~15 min
//    in the background by our own module (modules/shamfit-steps).
//  - iPhone app (future): Apple's motion chip keeps the last 7 days of steps.
// The days are saved on the server as one "auto" entry per day, so the user,
// their trainer and admins all see them.

import { PermissionsAndroid, Platform, TurboModuleRegistry } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { todayKey } from './workouts';
import { strideMetersForHeight, walksApi } from './walks';

export type AutoStepsStatus = 'ok' | 'needs_permission' | 'unsupported';
export type AutoStepsSource = 'health_connect' | 'phone' | 'iphone';
export interface DaySteps { date: string; steps: number; distanceMeters: number | null }
export interface AutoStepsResult { status: AutoStepsStatus; source: AutoStepsSource | null; days: DaySteps[] }

const DAYS = 7;

/** Does this installed app contain the step-counting parts (newer APKs only)? */
export function autoStepsInstalled() {
  if (Platform.OS === 'ios') return true;
  return !!TurboModuleRegistry.get('HealthConnect') || !!requireOptionalNativeModule('ShamfitSteps');
}

/** The last 7 days (oldest first), each from local midnight to the next (or now). */
function dayRanges() {
  const now = new Date();
  return Array.from({ length: DAYS }, (_, i) => {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (DAYS - 1 - i));
    const end = i === DAYS - 1 ? now : new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
    return { date: todayKey(start), start, end };
  });
}

type ShamfitStepsNative = {
  hasStepCounter(): boolean;
  startBackgroundCounting(): boolean;
  readDailySteps(): Promise<Record<string, number>>;
};

async function readHealthConnect(ask: boolean): Promise<AutoStepsResult | null> {
  if (Platform.OS !== 'android' || !TurboModuleRegistry.get('HealthConnect')) return null;
  const hc = require('react-native-health-connect') as typeof import('react-native-health-connect');
  const sdk = await hc.getSdkStatus();
  if (sdk !== hc.SdkAvailabilityStatus.SDK_AVAILABLE) return null;
  if (!(await hc.initialize())) return null;
  let granted: { recordType?: string; accessType?: string }[] = await hc.getGrantedPermissions();
  const has = (t: string) => granted.some((g) => g.recordType === t && g.accessType === 'read');
  if (!has('Steps') && ask) {
    granted = await hc.requestPermission([
      { accessType: 'read', recordType: 'Steps' },
      { accessType: 'read', recordType: 'Distance' },
    ]);
  }
  if (!has('Steps')) return { status: 'needs_permission', source: 'health_connect', days: [] };
  const days: DaySteps[] = [];
  for (const r of dayRanges()) {
    const timeRangeFilter = { operator: 'between' as const, startTime: r.start.toISOString(), endTime: r.end.toISOString() };
    const steps = await hc.aggregateRecord({ recordType: 'Steps', timeRangeFilter });
    let distanceMeters: number | null = null;
    if (has('Distance')) {
      const dist = await hc.aggregateRecord({ recordType: 'Distance', timeRangeFilter }).catch(() => null);
      distanceMeters = dist?.DISTANCE?.inMeters ?? null;
    }
    days.push({ date: r.date, steps: Math.round(steps.COUNT_TOTAL ?? 0), distanceMeters });
  }
  return { status: 'ok', source: 'health_connect', days };
}

async function readPhoneCounter(ask: boolean): Promise<AutoStepsResult | null> {
  if (Platform.OS !== 'android') return null;
  const mod = requireOptionalNativeModule<ShamfitStepsNative>('ShamfitSteps');
  if (!mod || !mod.hasStepCounter()) return null;
  if (Number(Platform.Version) >= 29) {
    const perm = PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION;
    if (!(await PermissionsAndroid.check(perm))) {
      if (!ask) return { status: 'needs_permission', source: 'phone', days: [] };
      const res = await PermissionsAndroid.request(perm, {
        title: 'Count your steps',
        message: 'ShamFit counts your steps automatically all day, like a health app.',
        buttonPositive: 'Allow',
      });
      if (res !== PermissionsAndroid.RESULTS.GRANTED) return { status: 'needs_permission', source: 'phone', days: [] };
    }
  }
  mod.startBackgroundCounting();
  const map = await mod.readDailySteps();
  return { status: 'ok', source: 'phone', days: dayRanges().map((r) => ({ date: r.date, steps: map[r.date] ?? 0, distanceMeters: null })) };
}

async function readIphone(ask: boolean): Promise<AutoStepsResult | null> {
  if (Platform.OS !== 'ios') return null;
  try {
    const { Pedometer } = require('expo-sensors') as typeof import('expo-sensors');
    if (!(await Pedometer.isAvailableAsync())) return null;
    const perm = ask ? await Pedometer.requestPermissionsAsync() : await Pedometer.getPermissionsAsync();
    if (!perm.granted) return { status: 'needs_permission', source: 'iphone', days: [] };
    const days: DaySteps[] = [];
    for (const r of dayRanges()) {
      const res = await Pedometer.getStepCountAsync(r.start, r.end);
      days.push({ date: r.date, steps: res.steps, distanceMeters: null });
    }
    return { status: 'ok', source: 'iphone', days };
  } catch {
    return null;
  }
}

/** Reads the last 7 days of automatic steps. ask = may show the permission prompts. */
export async function readAutoSteps(ask: boolean): Promise<AutoStepsResult> {
  if (Platform.OS === 'ios') return (await readIphone(ask)) ?? { status: 'unsupported', source: null, days: [] };
  const hc = await readHealthConnect(ask).catch(() => null);
  const hcHasSteps = hc?.status === 'ok' && hc.days.some((d) => d.steps > 0);
  // Health Connect has data → use it. Otherwise (no Health Connect, no step app
  // writing to it, or not allowed) fall back to the phone's own step counter.
  const phone = hcHasSteps ? null : await readPhoneCounter(ask).catch(() => null);
  if (hc?.status === 'ok' && phone?.status === 'ok') {
    // Both: take the bigger number each day.
    return {
      status: 'ok',
      source: hcHasSteps ? 'health_connect' : 'phone',
      days: hc.days.map((d, i) => (phone.days[i] && phone.days[i].steps > d.steps ? phone.days[i] : d)),
    };
  }
  if (hc?.status === 'ok') return hc;
  if (phone?.status === 'ok') return phone;
  if (hc?.status === 'needs_permission' || phone?.status === 'needs_permission') {
    return { status: 'needs_permission', source: hc?.source ?? phone?.source ?? null, days: [] };
  }
  return { status: 'unsupported', source: null, days: [] };
}

/** Reads the automatic steps and saves them on the server. */
export async function syncAutoSteps(ask: boolean, heightCm?: number | null): Promise<AutoStepsResult> {
  const result = await readAutoSteps(ask);
  if (result.status === 'ok') {
    const stride = strideMetersForHeight(heightCm);
    const days = result.days
      .filter((d) => d.steps > 0)
      .map((d) => ({ date: d.date, steps: d.steps, distanceMeters: Math.round(d.distanceMeters ?? d.steps * stride) }));
    if (days.length) await walksApi.autoSync(days);
  }
  return result;
}
