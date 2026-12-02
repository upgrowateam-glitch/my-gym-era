// Platform-aware Walking Tracker Engine:
// - iOS: Native background GPS (CoreLocation + TaskManager) + CoreMotion hardware
//        Pedometer (with getStepCountAsync historical reconciliation across screen locks).
// - Android: Foreground Service notification + Background GPS (Location + TaskManager) +
//            hardware Pedometer (with Accelerometer peak fallback + GPS-stride fallback
//            for devices without a hardware step counter).
// - Web: Browser Geolocation (HTTPS) with stride-based step estimation + manual log fallback.

import { useEffect, useState } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import * as Location from 'expo-location';
import { Accelerometer, Pedometer } from 'expo-sensors';
import * as TaskManager from 'expo-task-manager';
import { getItem, removeItem, setItem } from './storage';
import { strideMetersForHeight, walksApi, type WalkSession, type WalkSource } from './walks';

export const WALK_LOCATION_TASK = 'shamfit-walk-location-task';
const ACTIVE_WALK_KEY = 'shamfit.active_walk.v1';

interface GeoPoint {
  lat: number;
  lon: number;
  ts: number;
}

interface ActiveSegment {
  startMs: number;
  endMs: number | null;
}

interface PersistedWalkSession {
  id: string;
  startedAtMs: number;
  status: 'recording' | 'paused';
  pausedAtMs: number | null;
  totalPausedMs: number;
  strideMeters: number;
  hasHardwarePedometer: boolean;
  hasAccelerometerFallback: boolean;
  hasBackgroundLocation: boolean;
  hasForegroundLocation: boolean;
  /** Completed-segment pedometer steps (Android / Accelerometer). */
  baseSensorSteps: number;
  /** Crash/kill recovery snapshot of live segment steps (folded in only on cold restore). */
  recoveredSteps: number;
  /** Latest CoreMotion reconciled step total (iOS). */
  iosCoreMotionSteps: number;
  /** GPS distance accumulated across foreground/background updates (meters). */
  gpsDistanceMeters: number;
  lastCoord: GeoPoint | null;
  segments: ActiveSegment[];
  notice: string | null;
}

export interface WalkTrackerState {
  status: 'idle' | 'starting' | 'recording' | 'paused' | 'saving';
  startedAtMs: number | null;
  elapsedSeconds: number;
  steps: number;
  distanceMeters: number;
  distanceKm: number;
  source: WalkSource;
  backgroundActive: boolean;
  pedometerAvailable: boolean | null;
  locationMode: 'background' | 'foreground' | 'web_gps' | 'none';
  notice: string | null;
  error: string | null;
}

// ── Geometry & Helpers ──────────────────────────────────────────────────────

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function localDateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeElapsedSeconds(s: PersistedWalkSession, now = Date.now()): number {
  const effectiveNow = s.status === 'paused' && s.pausedAtMs ? s.pausedAtMs : now;
  return Math.max(0, Math.floor((effectiveNow - s.startedAtMs - s.totalPausedMs) / 1000));
}

function appendLocationBatch(session: PersistedWalkSession, locations: Location.LocationObject[]): boolean {
  let changed = false;
  const sorted = [...locations].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  for (const loc of sorted) {
    const acc = loc.coords.accuracy;
    if (typeof acc === 'number' && acc > 50) continue;

    const pt: GeoPoint = {
      lat: loc.coords.latitude,
      lon: loc.coords.longitude,
      ts: loc.timestamp || Date.now(),
    };

    if (!session.lastCoord) {
      session.lastCoord = pt;
      changed = true;
      continue;
    }

    const dtSec = Math.max(1, (pt.ts - session.lastCoord.ts) / 1000);
    const dist = haversineMeters(session.lastCoord.lat, session.lastCoord.lon, pt.lat, pt.lon);

    // Reject tiny stationary GPS drift and sudden multi-hundred-meter teleport spikes.
    if (dist < 2.5) continue;
    if (dist / dtSec > 6.5) continue;
    if (dist > 300 && dtSec < 15) continue;

    session.gpsDistanceMeters = Math.round(session.gpsDistanceMeters + dist);
    session.lastCoord = pt;
    changed = true;
  }

  return changed;
}

// ── Module Singleton State ──────────────────────────────────────────────────

let session: PersistedWalkSession | null = null;
let transientStatus: 'starting' | 'saving' | null = null;
let liveSegmentSteps = 0;
let lastError: string | null = null;

let pedometerSub: { remove: () => void } | null = null;
let accelSub: { remove: () => void } | null = null;
let fgLocationSub: Location.LocationSubscription | null = null;
let webWatchId: number | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let syncTimer: ReturnType<typeof setInterval> | null = null;
let appStateSub: { remove: () => void } | null = null;
let initialized = false;

const listeners = new Set<(state: WalkTrackerState) => void>();
let persistQueue: Promise<void> = Promise.resolve();

function queuePersist(next: PersistedWalkSession | null): Promise<void> {
  persistQueue = persistQueue
    .then(async () => {
      if (!next) {
        await removeItem(ACTIVE_WALK_KEY);
      } else {
        await setItem(ACTIVE_WALK_KEY, JSON.stringify(next));
      }
    })
    .catch(() => {});
  return persistQueue;
}

async function readPersistedSession(): Promise<PersistedWalkSession | null> {
  try {
    const raw = await getItem(ACTIVE_WALK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedWalkSession;
    if (!parsed || typeof parsed.startedAtMs !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

function resolveMetrics(s: PersistedWalkSession | null, now = Date.now()): {
  steps: number;
  distanceMeters: number;
  source: WalkSource;
} {
  if (!s) {
    return {
      steps: 0,
      distanceMeters: 0,
      source: Platform.OS === 'web' ? 'web_gps' : 'sensor_gps',
    };
  }

  const activeSteps = liveSegmentSteps > 0 ? liveSegmentSteps : (s.recoveredSteps || 0);
  const hardwareSteps = Platform.OS === 'ios'
    ? Math.max(s.iosCoreMotionSteps, s.baseSensorSteps + activeSteps)
    : s.baseSensorSteps + activeSteps;

  const gpsEstimatedSteps = s.gpsDistanceMeters > 0
    ? Math.round(s.gpsDistanceMeters / s.strideMeters)
    : 0;

  let steps = hardwareSteps;
  if (!s.hasHardwarePedometer && !s.hasAccelerometerFallback) {
    steps = gpsEstimatedSteps;
  } else if (gpsEstimatedSteps > hardwareSteps + 25 && hardwareSteps === 0) {
    // Fallback if hardware step counter stayed idle (e.g. sensor blocked while locked on OEM Android).
    steps = gpsEstimatedSteps;
  }

  const strideMetersFromSteps = steps > 0 ? Math.round(steps * s.strideMeters) : 0;
  // Outdoors, prefer actual GPS distance when >= 15 m; indoors (GPS near zero), fall back to stride estimate.
  const distanceMeters = s.gpsDistanceMeters >= 15
    ? Math.max(s.gpsDistanceMeters, Math.round(strideMetersFromSteps * 0.85))
    : strideMetersFromSteps;

  let source: WalkSource;
  if (Platform.OS === 'web') {
    source = s.hasForegroundLocation ? 'web_gps' : 'manual';
  } else if (hardwareSteps > 0 && s.hasForegroundLocation) {
    source = 'sensor_gps';
  } else if (hardwareSteps > 0) {
    source = 'pedometer';
  } else {
    source = 'gps_estimated';
  }

  return { steps, distanceMeters, source };
}

export function getWalkTrackerSnapshot(): WalkTrackerState {
  const s = session;
  const now = Date.now();
  const { steps, distanceMeters, source } = resolveMetrics(s, now);
  const status: WalkTrackerState['status'] = transientStatus ?? (s ? s.status : 'idle');

  const locationMode: WalkTrackerState['locationMode'] = !s
    ? 'none'
    : Platform.OS === 'web'
      ? (s.hasForegroundLocation ? 'web_gps' : 'none')
      : s.hasBackgroundLocation
        ? 'background'
        : s.hasForegroundLocation
          ? 'foreground'
          : 'none';

  return {
    status,
    startedAtMs: s?.startedAtMs ?? null,
    elapsedSeconds: s ? computeElapsedSeconds(s, now) : 0,
    steps,
    distanceMeters,
    distanceKm: Math.round((distanceMeters / 1000) * 100) / 100,
    source,
    backgroundActive: !!s && s.status === 'recording' && (s.hasBackgroundLocation || Platform.OS === 'ios'),
    pedometerAvailable: s ? s.hasHardwarePedometer : null,
    locationMode,
    notice: s?.notice ?? null,
    error: lastError,
  };
}

function emit() {
  const snap = getWalkTrackerSnapshot();
  for (const fn of listeners) fn(snap);
}

// ── Top-level Native Background Location Task ───────────────────────────────
// Must run at module evaluation time so Android/iOS background wakes find it.
if (Platform.OS !== 'web') {
  try {
    TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(
      WALK_LOCATION_TASK,
      async ({ data, error }) => {
        if (error) return;
        const locations = data?.locations;
        if (!locations || locations.length === 0) return;

        let active = session ?? await readPersistedSession();
        if (!active || active.status !== 'recording') return;

        if (appendLocationBatch(active, locations)) {
          session = active;
          await queuePersist(active);
          emit();
        }
      },
    );
  } catch {
    // Ignore duplicate registration on fast refresh.
  }
}

// ── iOS CoreMotion & Reconcilers ────────────────────────────────────────────

async function syncIosCoreMotion(active: PersistedWalkSession): Promise<void> {
  if (Platform.OS !== 'ios' || !active.hasHardwarePedometer) return;
  try {
    const now = Date.now();
    let total = 0;
    for (const seg of active.segments) {
      const end = seg.endMs ?? (active.status === 'paused' && active.pausedAtMs ? active.pausedAtMs : now);
      if (end <= seg.startMs) continue;
      const res = await Pedometer.getStepCountAsync(new Date(seg.startMs), new Date(end));
      total += Math.max(0, Math.round(res.steps || 0));
    }
    if (total > active.iosCoreMotionSteps) {
      active.iosCoreMotionSteps = total;
      await queuePersist(active);
      emit();
    }
  } catch {
    // Keep foreground watch count if CoreMotion history temporarily unavailable.
  }
}

async function stopActiveStreams(): Promise<void> {
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  if (pedometerSub) {
    pedometerSub.remove();
    pedometerSub = null;
  }
  if (accelSub) {
    accelSub.remove();
    accelSub = null;
  }
  if (fgLocationSub) {
    fgLocationSub.remove();
    fgLocationSub = null;
  }
  if (webWatchId !== null && typeof globalThis.navigator?.geolocation?.clearWatch === 'function') {
    globalThis.navigator.geolocation.clearWatch(webWatchId);
    webWatchId = null;
  }
  if (Platform.OS !== 'web') {
    try {
      const running = await Location.hasStartedLocationUpdatesAsync(WALK_LOCATION_TASK);
      if (running) await Location.stopLocationUpdatesAsync(WALK_LOCATION_TASK);
    } catch {
      // Task may already be stopped.
    }
  }
}

async function attachTrackingStreams(active: PersistedWalkSession): Promise<void> {
  await stopActiveStreams();
  liveSegmentSteps = 0;

  if (active.status !== 'recording') return;

  // 1. UI ticker + periodic persistence/iOS CoreMotion sync
  tickTimer = setInterval(() => emit(), 1000);
  syncTimer = setInterval(() => {
    if (!session || session.status !== 'recording') return;
    if (Platform.OS === 'ios') {
      void syncIosCoreMotion(session);
    } else if (liveSegmentSteps > 0) {
      // Save live step checkpoint separately so cold app restarts recover steps without double-counting.
      session.recoveredSteps = liveSegmentSteps;
      void queuePersist(session);
    }
  }, 10000);

  // 2. Step Sensor or Accelerometer Fallback
  if (Platform.OS !== 'web') {
    if (active.hasHardwarePedometer) {
      pedometerSub = Pedometer.watchStepCount((res) => {
        liveSegmentSteps = Math.max(0, Math.round(res.steps || 0));
        emit();
      });
    } else if (active.hasAccelerometerFallback) {
      Accelerometer.setUpdateInterval(50);
      let avgMag = 1;
      let lastStepAt = 0;
      accelSub = Accelerometer.addListener(({ x, y, z }) => {
        const mag = Math.sqrt(x * x + y * y + z * z);
        avgMag = avgMag * 0.9 + mag * 0.1;
        const delta = mag - avgMag;
        const now = Date.now();
        if (delta > 0.14 && now - lastStepAt > 330) {
          lastStepAt = now;
          liveSegmentSteps += 1;
          emit();
        }
      });
    }
  }

  // 3. Location Stream (Native Background Task / Foreground fallback / Web Geolocation)
  if (Platform.OS === 'web') {
    if (active.hasForegroundLocation && typeof globalThis.navigator?.geolocation?.watchPosition === 'function') {
      webWatchId = globalThis.navigator.geolocation.watchPosition(
        (pos) => {
          if (!session || session.status !== 'recording') return;
          const locObj: Location.LocationObject = {
            coords: {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              altitude: pos.coords.altitude,
              accuracy: pos.coords.accuracy,
              altitudeAccuracy: pos.coords.altitudeAccuracy,
              heading: pos.coords.heading,
              speed: pos.coords.speed,
            },
            timestamp: pos.timestamp || Date.now(),
          };
          if (appendLocationBatch(session, [locObj])) {
            void queuePersist(session);
            emit();
          }
        },
        () => {
          if (session) {
            session.notice = 'GPS signal paused on browser. Keep location enabled outdoors or use Manual Log.';
            emit();
          }
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
      );
    }
    return;
  }

  if (active.hasBackgroundLocation) {
    try {
      await Location.startLocationUpdatesAsync(WALK_LOCATION_TASK, {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 4000,
        distanceInterval: 5,
        deferredUpdatesInterval: 5000,
        deferredUpdatesDistance: 5,
        activityType: Location.ActivityType.Fitness,
        showsBackgroundLocationIndicator: true,
        pausesUpdatesAutomatically: false,
        foregroundService: {
          notificationTitle: 'ShamFit · Walk Tracker Active',
          notificationBody: 'Recording your steps, distance (km) & time in the background.',
          notificationColor: '#C9A66B',
          killServiceOnDestroy: false,
        },
      });
      return;
    } catch {
      // Fall back to foreground watchPositionAsync if background start is disallowed on OS.
      active.hasBackgroundLocation = false;
    }
  }

  if (active.hasForegroundLocation) {
    try {
      fgLocationSub = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: 4000,
          distanceInterval: 5,
        },
        (loc) => {
          if (!session || session.status !== 'recording') return;
          if (appendLocationBatch(session, [loc])) {
            void queuePersist(session);
            emit();
          }
        },
      );
    } catch {
      // Non-fatal: pedometer / stride distance still runs.
    }
  }
}

async function handleAppStateChange(nextState: AppStateStatus): Promise<void> {
  if (nextState !== 'active' || !session) return;

  // Merge any GPS updates persisted by the background TaskManager while screen was locked.
  const latest = await readPersistedSession();
  if (latest && latest.id === session.id) {
    if (latest.gpsDistanceMeters > session.gpsDistanceMeters) {
      session.gpsDistanceMeters = latest.gpsDistanceMeters;
      session.lastCoord = latest.lastCoord;
    }
  }

  if (session.status === 'recording') {
    if (Platform.OS === 'ios') {
      await syncIosCoreMotion(session);
    }
    if (!tickTimer) {
      await attachTrackingStreams(session);
    }
  }
  emit();
}

export async function initializeWalkTracker(): Promise<void> {
  if (initialized) return;
  initialized = true;

  if (Platform.OS !== 'web' && !appStateSub) {
    appStateSub = AppState.addEventListener('change', (s) => {
      void handleAppStateChange(s);
    });
  }

  const saved = await readPersistedSession();
  if (!saved) return;

  // Cold restore: fold any recovered step checkpoint into baseSensorSteps before attaching new watchers.
  if (saved.recoveredSteps > 0) {
    saved.baseSensorSteps += saved.recoveredSteps;
    saved.recoveredSteps = 0;
    await queuePersist(saved);
  }

  session = saved;
  if (saved.status === 'recording') {
    await attachTrackingStreams(saved);
    if (Platform.OS === 'ios') await syncIosCoreMotion(saved);
  }
  emit();
}

// ── Public Tracker Actions ──────────────────────────────────────────────────

export async function startWalk(options?: { heightCm?: number | null }): Promise<void> {
  if (session || transientStatus) return;
  lastError = null;
  transientStatus = 'starting';
  emit();

  try {
    const strideMeters = strideMetersForHeight(options?.heightCm);
    const notices: string[] = [];

    let hasHardwarePedometer = false;
    let hasAccelerometerFallback = false;
    let hasForegroundLocation = false;
    let hasBackgroundLocation = false;

    if (Platform.OS === 'web') {
      if (typeof globalThis.navigator?.geolocation !== 'undefined') {
        hasForegroundLocation = true;
        notices.push('Web browsers do not expose phone step sensors. Keep this tab open outdoors for GPS km & estimated steps, or use Manual Log.');
      } else {
        notices.push('Browser location unavailable. Use Manual Log to save steps and km.');
      }
    } else {
      // Request motion/pedometer permission on iOS & Android 10+.
      try {
        const available = await Pedometer.isAvailableAsync();
        if (available) {
          const perm = await Pedometer.requestPermissionsAsync();
          hasHardwarePedometer = perm.granted;
          if (!perm.granted) {
            notices.push('Motion permission not granted — estimating steps from GPS.');
          }
        }
      } catch {
        hasHardwarePedometer = false;
      }

      if (!hasHardwarePedometer) {
        try {
          const accelAvail = await Accelerometer.isAvailableAsync();
          if (accelAvail) {
            hasAccelerometerFallback = true;
            notices.push('No hardware step counter detected — using accelerometer + GPS fallback.');
          } else {
            notices.push('Step sensor unavailable on this device — estimating steps from GPS.');
          }
        } catch {
          notices.push('Step sensor unavailable on this device — estimating steps from GPS.');
        }
      }

      // Request Foreground & Background Location for GPS km and Android foreground service.
      try {
        const fg = await Location.requestForegroundPermissionsAsync();
        hasForegroundLocation = fg.granted;
        if (fg.granted) {
          const bg = await Location.requestBackgroundPermissionsAsync();
          hasBackgroundLocation = bg.granted;
          if (!bg.granted) {
            notices.push('Background location set to "While using app". Allow "Always" for full locked-screen GPS tracking.');
          }
        } else if (hasHardwarePedometer) {
          notices.push('Location denied — calculating km from your step stride length.');
        } else {
          notices.push('Location denied — grant location permission for outdoor GPS tracking.');
        }
      } catch {
        // Fallback to pedometer stride distance.
      }
    }

    const now = Date.now();
    const nextSession: PersistedWalkSession = {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      startedAtMs: now,
      status: 'recording',
      pausedAtMs: null,
      totalPausedMs: 0,
      strideMeters,
      hasHardwarePedometer,
      hasAccelerometerFallback,
      hasBackgroundLocation,
      hasForegroundLocation,
      baseSensorSteps: 0,
      recoveredSteps: 0,
      iosCoreMotionSteps: 0,
      gpsDistanceMeters: 0,
      lastCoord: null,
      segments: [{ startMs: now, endMs: null }],
      notice: notices.length > 0 ? notices[0] : null,
    };

    session = nextSession;
    transientStatus = null;
    await queuePersist(nextSession);
    await attachTrackingStreams(nextSession);
    emit();
  } catch (e) {
    transientStatus = null;
    lastError = e instanceof Error ? e.message : 'Could not start walk tracker.';
    emit();
  }
}

export async function pauseWalk(): Promise<void> {
  if (!session || session.status !== 'recording') return;
  const now = Date.now();
  if (Platform.OS === 'ios') {
    await syncIosCoreMotion(session);
  }
  session.baseSensorSteps += liveSegmentSteps;
  session.recoveredSteps = 0;
  liveSegmentSteps = 0;
  session.status = 'paused';
  session.pausedAtMs = now;
  const lastSeg = session.segments.at(-1);
  if (lastSeg && lastSeg.endMs === null) lastSeg.endMs = now;

  await stopActiveStreams();
  await queuePersist(session);
  emit();
}

export async function resumeWalk(): Promise<void> {
  if (!session || session.status !== 'paused') return;
  const now = Date.now();
  if (session.pausedAtMs) {
    session.totalPausedMs += Math.max(0, now - session.pausedAtMs);
  }
  session.pausedAtMs = null;
  session.status = 'recording';
  session.segments.push({ startMs: now, endMs: null });

  await queuePersist(session);
  await attachTrackingStreams(session);
  emit();
}

export async function stopAndSaveWalk(note?: string): Promise<WalkSession | null> {
  if (!session) return null;
  const active = session;
  lastError = null;
  transientStatus = 'saving';
  emit();

  try {
    const now = Date.now();
    if (Platform.OS === 'ios' && active.status === 'recording') {
      await syncIosCoreMotion(active);
    }
    const lastSeg = active.segments.at(-1);
    if (lastSeg && lastSeg.endMs === null) {
      lastSeg.endMs = active.pausedAtMs ?? now;
    }

    const { steps, distanceMeters, source } = resolveMetrics(active, now);
    const durationSeconds = computeElapsedSeconds(active, now);

    await stopActiveStreams();

    if (steps === 0 && distanceMeters === 0 && durationSeconds < 5) {
      session = null;
      liveSegmentSteps = 0;
      transientStatus = null;
      await queuePersist(null);
      lastError = 'Walk was under 5 seconds with no steps/distance — discarded.';
      emit();
      return null;
    }

    const saved = await walksApi.save({
      startedAt: new Date(active.startedAtMs).toISOString(),
      endedAt: new Date(now).toISOString(),
      walkDate: localDateKey(new Date(active.startedAtMs)),
      durationSeconds,
      steps,
      distanceMeters,
      source,
      note: note?.trim() || undefined,
    });

    session = null;
    liveSegmentSteps = 0;
    transientStatus = null;
    await queuePersist(null);
    emit();
    return saved;
  } catch (e) {
    // Keep session intact so user can retry saving instead of losing recorded walk!
    transientStatus = null;
    lastError = e instanceof Error ? e.message : 'Could not save walk. Tap Stop & Save to retry.';
    emit();
    return null;
  }
}

export async function cancelWalk(): Promise<void> {
  await stopActiveStreams();
  session = null;
  liveSegmentSteps = 0;
  transientStatus = null;
  lastError = null;
  await queuePersist(null);
  emit();
}

export async function logManualWalk(input: {
  steps: number;
  distanceKm: number;
  durationMinutes: number;
  note?: string;
  heightCm?: number | null;
}): Promise<WalkSession> {
  const stride = strideMetersForHeight(input.heightCm);
  const steps = Math.max(0, Math.round(input.steps));
  let distanceMeters = Math.max(0, Math.round(input.distanceKm * 1000));
  if (distanceMeters === 0 && steps > 0) {
    distanceMeters = Math.round(steps * stride);
  }
  const estimatedSteps = steps > 0 ? steps : (distanceMeters > 0 ? Math.round(distanceMeters / stride) : 0);
  const durationSeconds = Math.max(0, Math.round(input.durationMinutes * 60));
  const now = new Date();
  const startedAt = new Date(now.getTime() - durationSeconds * 1000);

  return walksApi.save({
    startedAt: startedAt.toISOString(),
    endedAt: now.toISOString(),
    walkDate: localDateKey(now),
    durationSeconds,
    steps: estimatedSteps,
    distanceMeters,
    source: 'manual',
    note: input.note?.trim() || undefined,
  });
}

// ── React Hook ──────────────────────────────────────────────────────────────

export function useWalkTracker(): WalkTrackerState {
  const [state, setState] = useState<WalkTrackerState>(() => getWalkTrackerSnapshot());

  useEffect(() => {
    let active = true;
    listeners.add(setState);
    void initializeWalkTracker().then(() => {
      if (active) setState(getWalkTrackerSnapshot());
    });
    return () => {
      active = false;
      listeners.delete(setState);
    };
  }, []);

  return state;
}
