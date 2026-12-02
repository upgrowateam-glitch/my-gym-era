// Steps UI (automatic daily steps counted by the phone + manual log)
// and walk records panel (shared by Clients on Home/Progress and Staff on /member/[id]).

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ApiError } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { useApi } from '@/lib/useApi';
import { getFitnessOf } from '@/lib/fitness';
import {
  formatSteps, formatWalkDuration, strideMetersForHeight, WALK_SOURCE_LABELS, walksApi, type WalkSession,
} from '@/lib/walks';
import { autoStepsInstalled, syncAutoSteps, type AutoStepsSource, type AutoStepsStatus } from '@/lib/autoSteps';
import { useLiveStepCounter } from '@/lib/liveSteps';
import { todayKey } from '@/lib/workouts';
import { getItem, setItem } from '@/lib/storage';
import { Button, Card, Notice, type Palette } from '@/components/ui/UI';
import { GREEN, Loading, Mini, MiniRow, Muted, Panel, shortDate } from '@/components/staff/DashboardUI';

function formatWalkTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/**
 * Steps card (Home + Progress): just today's steps & km, counted AUTOMATICALLY
 * by the phone like a health app — no Start / Stop, no manual entry.
 */
export function WalkTrackerCard({
  p,
  heightCm,
  todaySummary,
  onSaved,
}: {
  p: Palette;
  heightCm?: number | null;
  todaySummary?: { steps: number; distanceKm: number } | null;
  /** Called after new automatic steps were saved. */
  onSaved?: (session?: WalkSession) => void;
  compact?: boolean;
}) {
  const [fetchedHeightCm, setFetchedHeightCm] = useState<number | null>(null);
  const resolvedHeightCm = heightCm !== undefined ? (heightCm ?? null) : fetchedHeightCm;

  // Pull user's height from fitness profile when parent doesn't already pass it (e.g. Home screen).
  useEffect(() => {
    if (heightCm !== undefined) return;
    let mounted = true;
    getFitnessOf('me')
      .then((res) => {
        if (mounted) setFetchedHeightCm(res.fitness.body?.heightCm ?? null);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [heightCm]);

  // ── Automatic steps ─────────────────────────────────────────────────────
  const [autoStatus, setAutoStatus] = useState<AutoStepsStatus | 'checking'>('checking');
  const [autoSource, setAutoSource] = useState<AutoStepsSource | null>(null);
  const [syncing, setSyncing] = useState(false);
  const savedRef = useRef(onSaved);
  useEffect(() => { savedRef.current = onSaved; }, [onSaved]);
  const heightRef = useRef(resolvedHeightCm);
  useEffect(() => { heightRef.current = resolvedHeightCm; }, [resolvedHeightCm]);

  // Live counting while the app is open: steps since the last save are added on
  // top of the saved total, so the numbers go up while you walk.
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const live = useLiveStepCounter(Platform.OS !== 'web' && autoStatus === 'ok' && appActive);
  const liveRef = useRef(live);
  useEffect(() => { liveRef.current = live; }, [live]);
  // Today's automatic total that is already saved on the server.
  const savedToday = useRef<{ date: string; steps: number }>({ date: '', steps: 0 });

  const sync = useCallback(async (ask: boolean) => {
    setSyncing(true);
    try {
      const r = await syncAutoSteps(ask, heightRef.current);
      setAutoStatus(r.status);
      setAutoSource(r.source);
      if (r.status === 'ok') {
        // Health Connect / the step chip can lag a few minutes behind the live
        // sensor: keep whichever is higher, save it, then count on from there.
        const day = todayKey();
        const counted = r.days.find((x) => x.date === day)?.steps ?? 0;
        const before = savedToday.current.date === day ? savedToday.current.steps : 0;
        const total = Math.max(counted, before + liveRef.current.count);
        if (total > counted) {
          const stride = strideMetersForHeight(heightRef.current);
          await walksApi.autoSync([{ date: day, steps: total, distanceMeters: Math.round(total * stride) }]).catch(() => {});
        }
        savedToday.current = { date: day, steps: total };
        liveRef.current.restart();
        savedRef.current?.();
      }
    } catch {
      // No connection right now: try again next time the app opens.
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    // First time: ask for permission straight away (once); later just read quietly.
    void (async () => {
      const asked = await getItem(ASKED_KEY).catch(() => null);
      if (!asked) await setItem(ASKED_KEY, '1').catch(() => {});
      await sync(!asked);
    })();
    const sub = AppState.addEventListener('change', (s) => {
      setAppActive(s === 'active');
      if (s === 'active') void sync(false);
    });
    return () => sub.remove();
  }, [sync]);

  // While the app is open: save the live count every 2 minutes (trainers see it too).
  useEffect(() => {
    if (Platform.OS === 'web' || autoStatus !== 'ok' || !appActive) return;
    const t = setInterval(() => { void sync(false); }, 120_000);
    return () => clearInterval(t);
  }, [autoStatus, appActive, sync]);

  const stride = strideMetersForHeight(resolvedHeightCm);
  const shownSteps = (todaySummary?.steps ?? 0) + live.count;
  const shownKm = (todaySummary?.distanceKm ?? 0) + (live.count * stride) / 1000;
  const isLive = Platform.OS !== 'web' && autoStatus === 'ok' && appActive;

  const statusText = autoStatus === 'ok'
    ? (autoSource === 'health_connect' ? 'Counted automatically (Health Connect)' : 'Counted automatically by your phone')
    : autoStatus === 'needs_permission'
      ? 'Allow step counting to see your steps automatically'
      : autoStatus === 'checking'
        ? 'Checking your steps…'
        : Platform.OS === 'web'
          ? 'Automatic steps work in the ShamFit app on your phone'
          : !autoStepsInstalled()
            ? 'Install the latest ShamFit app to count steps automatically'
            : 'This phone cannot count steps automatically';
  const accent = autoStatus === 'ok' ? GREEN : p.accent;

  return (
    <Pressable onPress={() => router.push('/steps')} accessibilityRole="button" accessibilityLabel="Steps today, open details"
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
    <Card p={p} style={{ gap: 12, borderColor: accent + '55', backgroundColor: p.card }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: accent + '20', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="footsteps-outline" size={20} color={accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '800' }}>Steps today</Text>
          <Text style={{ color: p.textSecondary, fontSize: 12 }} numberOfLines={2}>{statusText}</Text>
        </View>
        {isLive ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: GREEN + '22' }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: GREEN }} />
            <Text style={{ color: GREEN, fontSize: 11.5, fontWeight: '800' }}>Live</Text>
          </View>
        ) : syncing ? <Text style={{ color: p.textSecondary, fontSize: 11.5 }}>Updating…</Text> : null}
      </View>

      <MiniRow>
        <Mini label="Steps" value={formatSteps(shownSteps)} />
        <Mini label="Distance" value={`${shownKm.toFixed(2)} km`} />
      </MiniRow>

      {autoStatus === 'needs_permission' && (
        <Button p={p} label="Allow step counting" icon="footsteps-outline" loading={syncing} onPress={() => void sync(true)} />
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
        <Text style={{ color: p.accent, fontSize: 12.5, fontWeight: '700' }}>See details &amp; past days</Text>
        <Ionicons name="chevron-forward" size={15} color={p.accent} />
      </View>
    </Card>
    </Pressable>
  );
}

const ASKED_KEY = 'shamfit.auto_steps_asked.v1';

export function WalkRecordsPanel({
  p,
  userId,
  canDelete = false,
  refreshSignal = 0,
}: {
  p: Palette;
  userId: string;
  canDelete?: boolean;
  refreshSignal?: number;
}) {
  const walks = useApi(() => walksApi.of(userId, 30, 50), `walks:user:${userId}`);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = walks.reload;
  useEffect(() => {
    if (refreshSignal > 0) void reload();
  }, [refreshSignal, reload]);

  const d = walks.data;

  async function handleDelete(s: WalkSession) {
    if (!(await confirm('Delete walk record?', 'This permanently removes this walk entry.', 'Delete'))) return;
    setError(null);
    try {
      await walksApi.remove(userId, s.id);
      await walks.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not delete walk record.');
    }
  }

  return (
    <Panel
      title="Walking records"
      icon="walk-outline"
      action={d && d.sessions.length > 5
        ? { label: showAll ? 'Show less' : `All (${d.sessions.length})`, onPress: () => setShowAll((v) => !v) }
        : undefined}
    >
      {error && <Notice text={error} />}
      {walks.error && !d ? (
        <Notice text={walks.error} />
      ) : !d ? (
        <Loading />
      ) : (
        <>
          <MiniRow>
            <Mini
              label="Today"
              value={`${formatSteps(d.summary.todaySteps)} · ${d.summary.todayDistanceKm.toFixed(2)} km`}
            />
            <Mini
              label="This week"
              value={`${formatSteps(d.summary.weekSteps)} · ${d.summary.weekDistanceKm.toFixed(2)} km`}
            />
            <Mini
              label="Total walks"
              value={`${d.summary.totalSessions} (${d.summary.totalDistanceKm.toFixed(1)} km)`}
            />
          </MiniRow>

          {d.sessions.length === 0 ? (
            <Muted>No walking sessions recorded yet.</Muted>
          ) : (
            <View style={{ gap: 8 }}>
              {(showAll ? d.sessions : d.sessions.slice(0, 5)).map((s) => (
                <View
                  key={s.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    padding: 10,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: p.border,
                    backgroundColor: p.bg,
                  }}
                >
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      backgroundColor: p.accent + '1F',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Ionicons name="footsteps-outline" size={18} color={p.accent} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={{ color: p.text, fontWeight: '800', fontSize: 13.5 }}>
                      {formatSteps(s.steps)} steps · {s.distanceKm.toFixed(2)} km
                    </Text>
                    <Text style={{ color: p.textSecondary, fontSize: 12 }} numberOfLines={2}>
                      {shortDate(s.walkDate)} · {formatWalkTime(s.startedAt)} · {formatWalkDuration(s.durationSeconds)} · {WALK_SOURCE_LABELS[s.source]}
                      {s.note ? ` · ${s.note}` : ''}
                    </Text>
                  </View>
                  {canDelete && (
                    <Pressable
                      onPress={() => void handleDelete(s)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Delete walk record"
                      style={{ padding: 6 }}
                    >
                      <Ionicons name="trash-outline" size={17} color={p.textSecondary} />
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </Panel>
  );
}
