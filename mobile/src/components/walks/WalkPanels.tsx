// Walking tracker UI (live background step/km/time recorder + manual fallback)
// and walk records panel (shared by Clients on Home/Progress and Staff on /member/[id]).

import { useEffect, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ApiError } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { useApi } from '@/lib/useApi';
import { getFitnessOf } from '@/lib/fitness';
import {
  formatSteps, formatWalkDuration, WALK_SOURCE_LABELS, walksApi, type WalkSession,
} from '@/lib/walks';
import {
  cancelWalk, logManualWalk, pauseWalk, resumeWalk, startWalk, stopAndSaveWalk, useWalkTracker,
} from '@/lib/walkTracker';
import { Button, Card, Field, Notice, type Palette } from '@/components/ui/UI';
import { AMBER, GREEN, Loading, Mini, MiniRow, Muted, Panel, shortDate } from '@/components/staff/DashboardUI';

function formatWalkTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function WalkTrackerCard({
  p,
  heightCm,
  todaySummary,
  onSaved,
  compact = false,
}: {
  p: Palette;
  heightCm?: number | null;
  todaySummary?: { steps: number; distanceKm: number } | null;
  onSaved?: (session: WalkSession) => void;
  compact?: boolean;
}) {
  const tracker = useWalkTracker();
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

  const [manualOpen, setManualOpen] = useState(false);
  const [manualSteps, setManualSteps] = useState('');
  const [manualKm, setManualKm] = useState('');
  const [manualMinutes, setManualMinutes] = useState('');
  const [walkNote, setWalkNote] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const isRunning = tracker.status === 'recording' || tracker.status === 'paused' || tracker.status === 'saving';
  const isBusy = tracker.status === 'starting' || tracker.status === 'saving' || manualBusy;

  async function onStart() {
    setFeedback(null);
    setManualOpen(false);
    await startWalk({ heightCm: resolvedHeightCm });
  }

  async function onStopAndSave() {
    setFeedback(null);
    const saved = await stopAndSaveWalk(walkNote);
    if (saved) {
      setWalkNote('');
      setFeedback({
        kind: 'info',
        text: `Walk saved: ${formatSteps(saved.steps)} steps · ${saved.distanceKm.toFixed(2)} km (${formatWalkDuration(saved.durationSeconds)}).`,
      });
      onSaved?.(saved);
    }
  }

  async function onDiscard() {
    if (!(await confirm('Discard current walk?', 'This active walk will not be saved.', 'Discard'))) return;
    setWalkNote('');
    setFeedback(null);
    await cancelWalk();
  }

  async function onSaveManual() {
    setFeedback(null);
    const stepsNum = Number(manualSteps.trim() || '0');
    const kmNum = Number(manualKm.trim().replace(',', '.') || '0');
    const minNum = Number(manualMinutes.trim().replace(',', '.') || '0');
    if ((!Number.isFinite(stepsNum) || stepsNum <= 0) && (!Number.isFinite(kmNum) || kmNum <= 0)) {
      setFeedback({ kind: 'error', text: 'Enter steps or distance in km.' });
      return;
    }
    if (!Number.isFinite(minNum) || minNum < 0 || minNum > 1440) {
      setFeedback({ kind: 'error', text: 'Duration must be between 0 and 1440 minutes.' });
      return;
    }
    setManualBusy(true);
    try {
      const saved = await logManualWalk({
        steps: Math.round(stepsNum || 0),
        distanceKm: kmNum || 0,
        durationMinutes: minNum || 0,
        note: walkNote,
        heightCm: resolvedHeightCm,
      });
      setManualSteps('');
      setManualKm('');
      setManualMinutes('');
      setWalkNote('');
      setManualOpen(false);
      setFeedback({
        kind: 'info',
        text: `Walk logged: ${formatSteps(saved.steps)} steps · ${saved.distanceKm.toFixed(2)} km.`,
      });
      onSaved?.(saved);
    } catch (e) {
      setFeedback({ kind: 'error', text: e instanceof ApiError ? e.message : 'Could not save walk.' });
    } finally {
      setManualBusy(false);
    }
  }

  const badgeLabel = tracker.status === 'recording'
    ? (tracker.backgroundActive ? 'Background active' : 'Recording')
    : tracker.status === 'paused'
      ? 'Paused'
      : tracker.status === 'starting'
        ? 'Starting…'
        : tracker.status === 'saving'
          ? 'Saving…'
          : Platform.OS === 'web'
            ? 'Browser GPS'
            : 'Background ready';

  const badgeColor = tracker.status === 'recording'
    ? GREEN
    : tracker.status === 'paused'
      ? AMBER
      : p.accent;

  return (
    <Card
      p={p}
      style={{
        gap: 12,
        borderColor: isRunning ? badgeColor + '77' : p.accent + '44',
        backgroundColor: p.card,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            backgroundColor: badgeColor + '20',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="walk-outline" size={20} color={badgeColor} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '800' }}>Walking detector</Text>
          <Text style={{ color: p.textSecondary, fontSize: 12 }} numberOfLines={2}>
            {isRunning
              ? `${WALK_SOURCE_LABELS[tracker.source]}${tracker.locationMode === 'background' ? ' · locked-screen ready' : ''}`
              : Platform.OS === 'web'
                ? 'Tracks outdoor GPS km or log treadmill/indoor walks'
                : 'Turn on to record steps, km & time even with screen locked'}
          </Text>
        </View>
        <View
          style={{
            paddingHorizontal: 10,
            paddingVertical: 4,
            borderRadius: 999,
            backgroundColor: badgeColor + '22',
            borderWidth: 1,
            borderColor: badgeColor + '55',
          }}
        >
          <Text style={{ color: badgeColor, fontSize: 11.5, fontWeight: '800' }}>{badgeLabel}</Text>
        </View>
      </View>

      {feedback && <Notice kind={feedback.kind} text={feedback.text} />}
      {tracker.error && <Notice text={tracker.error} />}
      {isRunning && tracker.notice && <Notice kind="info" text={tracker.notice} />}

      {/* Live readout while walking, or Today's summary when idle */}
      {(isRunning || todaySummary) && (
        <MiniRow>
          <Mini
            label={isRunning ? 'Live steps' : 'Today steps'}
            value={formatSteps(isRunning ? tracker.steps : (todaySummary?.steps ?? 0))}
          />
          <Mini
            label={isRunning ? 'Distance' : 'Today km'}
            value={`${(isRunning ? tracker.distanceKm : (todaySummary?.distanceKm ?? 0)).toFixed(2)} km`}
          />
          {isRunning && (
            <Mini label="Time" value={formatWalkDuration(tracker.elapsedSeconds)} />
          )}
        </MiniRow>
      )}

      {isRunning ? (
        <View style={{ gap: 10 }}>
          {!compact && (
            <Field
              p={p}
              label="Walk note (optional)"
              icon="text-outline"
              maxLength={200}
              value={walkNote}
              onChangeText={setWalkNote}
              placeholder="e.g. Evening outdoor brisk walk"
            />
          )}
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <View style={{ flex: 1, minWidth: 130 }}>
              <Button
                p={p}
                label="Stop & Save"
                icon="checkmark-circle-outline"
                loading={tracker.status === 'saving'}
                disabled={isBusy}
                onPress={() => void onStopAndSave()}
              />
            </View>
            <Button
              p={p}
              kind="outline"
              label={tracker.status === 'paused' ? 'Resume' : 'Pause'}
              icon={tracker.status === 'paused' ? 'play-outline' : 'pause-outline'}
              disabled={isBusy}
              onPress={() => void (tracker.status === 'paused' ? resumeWalk() : pauseWalk())}
            />
            <Button
              p={p}
              kind="danger"
              label="Discard"
              icon="close-outline"
              disabled={isBusy}
              onPress={() => void onDiscard()}
            />
          </View>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <View style={{ flex: 1, minWidth: 140 }}>
              <Button
                p={p}
                label={Platform.OS === 'web' ? 'Start GPS walk' : 'Start walk'}
                icon="play-outline"
                loading={tracker.status === 'starting'}
                disabled={isBusy}
                onPress={() => void onStart()}
              />
            </View>
            <Button
              p={p}
              kind="outline"
              label={manualOpen ? 'Hide manual' : 'Log manually'}
              icon="create-outline"
              disabled={isBusy}
              onPress={() => setManualOpen((v) => !v)}
            />
          </View>

          {manualOpen && (
            <View
              style={{
                gap: 10,
                padding: 12,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: p.border,
                backgroundColor: p.elevated,
              }}
            >
              <Text style={{ color: p.text, fontWeight: '700', fontSize: 13.5 }}>
                Manual walk entry (treadmill, watch, or indoor walk)
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <View style={{ flex: 1, minWidth: 95 }}>
                  <Field
                    p={p}
                    label="Steps"
                    keyboardType="number-pad"
                    maxLength={6}
                    value={manualSteps}
                    onChangeText={(t) => setManualSteps(t.replace(/\D/g, ''))}
                    placeholder="5000"
                  />
                </View>
                <View style={{ flex: 1, minWidth: 95 }}>
                  <Field
                    p={p}
                    label="Distance (km)"
                    keyboardType="decimal-pad"
                    maxLength={6}
                    value={manualKm}
                    onChangeText={setManualKm}
                    placeholder="3.5"
                  />
                </View>
                <View style={{ flex: 1, minWidth: 95 }}>
                  <Field
                    p={p}
                    label="Minutes"
                    keyboardType="number-pad"
                    maxLength={4}
                    value={manualMinutes}
                    onChangeText={(t) => setManualMinutes(t.replace(/\D/g, ''))}
                    placeholder="40"
                  />
                </View>
              </View>
              <Field
                p={p}
                label="Note (optional)"
                maxLength={200}
                value={walkNote}
                onChangeText={setWalkNote}
                placeholder="e.g. Morning park walk"
              />
              <Button
                p={p}
                label="Save walk record"
                icon="checkmark"
                loading={manualBusy}
                onPress={() => void onSaveManual()}
              />
            </View>
          )}
        </View>
      )}
    </Card>
  );
}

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
