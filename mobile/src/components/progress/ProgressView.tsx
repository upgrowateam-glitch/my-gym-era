// Phase 8: Progress tracking view — shared by the User's Progress tab (with
// weight logging and optional progress photos) and the Staff member page
// (Super Admin, Admin, or assigned Trainer only).

import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { ApiError } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { BMI_INFO } from '@/lib/fitness';
import { useApi } from '@/lib/useApi';
import {
  progressApi, uploadProgressPhoto, type ActivityDay, type ProgressPhoto, type UserProgress, type WeeklyReportItem,
} from '@/lib/progress';
import { dayLabel } from '@/lib/workouts';
import { formatSteps } from '@/lib/walks';
import { WalkRecordsPanel, WalkTrackerCard } from '@/components/walks/WalkPanels';
import { Button, Card, Field, Notice, type Palette } from '@/components/ui/UI';
import { AMBER, GREEN, Loading, Muted, Panel, shortDate } from '@/components/staff/DashboardUI';

const KG_PER_STONE = 6.35029318;
const POUNDS_PER_STONE = 14;

const deltaText = (n: number | null, unit: string) => {
  if (n === null) return undefined;
  if (n === 0) return `No change`;
  return `${n > 0 ? '+' : ''}${n} ${unit}`;
};

const SOURCE_LABELS: Record<'profile' | 'diary' | 'admin', string> = {
  profile: 'Starting weight',
  diary: 'Logged',
  admin: 'Coach check-in',
};

export function ProgressView({ p, userId, isSelf = false, canEditPhotos = isSelf, active = true }: {
  p: Palette;
  userId: string;
  isSelf?: boolean;
  canEditPhotos?: boolean;
  active?: boolean;
}) {
  const res = useApi(() => progressApi.of(userId, 14), `progress:user:${userId}`);
  const d = res.data;

  const [weightInput, setWeightInput] = useState('');
  const [unit, setUnit] = useState<'kg' | 'st'>('kg');
  const [stones, setStones] = useState('');
  const [pounds, setPounds] = useState('');
  const [savingWeight, setSavingWeight] = useState(false);

  const [caption, setCaption] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [requestingWeighIn, setRequestingWeighIn] = useState(false);
  const [walkRefreshSignal, setWalkRefreshSignal] = useState(0);
  const [zoomPhoto, setZoomPhoto] = useState<ProgressPhoto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function submitWeight() {
    setError(null);
    setInfo(null);
    let kg: number;
    if (unit === 'kg') {
      kg = Number(weightInput.replace(',', '.'));
    } else {
      const st = Number(stones || '0');
      const lb = Number(pounds || '0');
      kg = Math.round(((st + lb / POUNDS_PER_STONE) * KG_PER_STONE) * 10) / 10;
    }
    if (!Number.isFinite(kg) || kg < 25 || kg > 300) {
      setError('Enter a valid weight between 25 kg and 300 kg.');
      return;
    }
    setSavingWeight(true);
    try {
      await progressApi.logWeight(kg);
      setWeightInput('');
      setStones('');
      setPounds('');
      setInfo(`Weight saved (${kg} kg).`);
      await res.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save weight.');
    } finally {
      setSavingWeight(false);
    }
  }

  async function requestWeighIn() {
    setRequestingWeighIn(true);
    setError(null);
    setInfo(null);
    try {
      await progressApi.requestWeighIn(userId);
      setInfo('Weigh-in request sent to the user.');
      await res.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not request weigh-in.');
    } finally {
      setRequestingWeighIn(false);
    }
  }

  async function pickAndUploadPhoto() {
    setError(null);
    setInfo(null);
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (picked.canceled || !picked.assets[0]) return;
    setUploadingPhoto(true);
    try {
      const imageUrl = await uploadProgressPhoto(picked.assets[0]);
      await progressApi.addPhoto({ imageUrl, caption: caption.trim() || undefined });
      setCaption('');
      setInfo('Progress photo added.');
      await res.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not upload progress photo.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function removePhoto(photo: ProgressPhoto) {
    if (!(await confirm('Delete progress photo?', 'This permanently deletes this photo.', 'Delete'))) return;
    setError(null);
    try {
      await progressApi.deletePhoto(userId, photo.id);
      if (zoomPhoto?.id === photo.id) setZoomPhoto(null);
      await res.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not delete photo.');
    }
  }

  if (res.error && !d) return <Notice text={res.error} />;
  if (!d) return <Loading />;

  const bmiInfo = d.bmi.category ? BMI_INFO[d.bmi.category] : null;
  const currentWeek = d.weeklyReport.current;

  return (
    <View style={{ gap: 16 }}>
      {error && <Notice text={error} />}
      {info && <Notice kind="info" text={info} />}

      {isSelf && d.weight.pendingRequests > 0 && (
        <Card p={p} style={{ borderColor: AMBER + '88', backgroundColor: AMBER + '14', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Ionicons name="scale-outline" size={22} color={AMBER} />
          <Text style={{ flex: 1, color: p.text, fontSize: 13.5, fontWeight: '700' }}>
            Your coach asked for a weight check-in. Log your current weight below!
          </Text>
        </Card>
      )}

      {/* Top progress summary */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <StatTile p={p} icon="scale-outline" label="Current weight"
          value={d.weight.currentKg !== null ? `${d.weight.currentKg} kg` : '—'}
          note={deltaText(d.weight.changeKg, 'kg from start') ?? (d.weight.targetKg ? `Target ${d.weight.targetKg} kg` : 'No weigh-in yet')}
          noteColor={d.weight.changeKg !== null && d.weight.changeKg < 0 ? GREEN : p.textSecondary} />
        <StatTile p={p} icon="analytics-outline" label="Current BMI"
          value={d.bmi.current !== null ? d.bmi.current.toFixed(1) : '—'}
          note={bmiInfo ? `${bmiInfo.label}${d.bmi.change !== null ? ` (${deltaText(d.bmi.change, '')})` : ''}` : 'Needs height & weight'}
          noteColor={bmiInfo?.color ?? p.textSecondary} />
        <StatTile p={p} icon="barbell-outline" label="Workouts done"
          value={d.workouts.totalWorkouts ? `${d.workouts.completedWorkouts}/${d.workouts.totalWorkouts}` : '0'}
          note={d.workouts.completionPct !== null ? `${d.workouts.completionPct}% exercises done` : 'No workouts sent yet'}
          noteColor={d.workouts.completionPct !== null && d.workouts.completionPct >= 75 ? GREEN : p.textSecondary} />
        <StatTile p={p} icon="flame-outline" label="Active streak"
          value={`${d.dailyActivity.streakDays} ${d.dailyActivity.streakDays === 1 ? 'day' : 'days'}`}
          note={`${d.dailyActivity.activeDays}/${d.dailyActivity.days.length} days active`}
          noteColor={d.dailyActivity.streakDays > 0 ? GREEN : p.textSecondary} />
        <Pressable onPress={() => router.push({ pathname: '/steps', params: isSelf ? {} : { userId } })} accessibilityRole="button"
          accessibilityLabel="Walking, open steps details" style={({ pressed }) => ({ flexGrow: 1, flexShrink: 1, flexBasis: 150, minWidth: 0, opacity: pressed ? 0.85 : 1 })}>
          <StatTile p={p} icon="walk-outline" label="Walking (wk) ›"
            value={d.walking ? `${formatSteps(d.walking.weekSteps)} steps` : '0 steps'}
            note={d.walking ? `${d.walking.weekDistanceKm.toFixed(2)} km · ${formatSteps(d.walking.todaySteps)} today` : 'No walks logged'}
            noteColor={d.walking && d.walking.todaySteps > 0 ? GREEN : p.textSecondary} />
        </Pressable>
      </View>

      {/* Live Walking Detector (User only) */}
      {isSelf && (
        <WalkTrackerCard
          p={p}
          heightCm={d.bmi.heightCm}
          todaySummary={d.walking ? { steps: d.walking.todaySteps, distanceKm: d.walking.todayDistanceKm } : null}
          onSaved={() => {
            setWalkRefreshSignal((n) => n + 1);
            void res.reload();
          }}
        />
      )}

      {/* Log weight (User only) */}
      {isSelf && (
        <Panel title="Log weight" icon="scale-outline">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {(['kg', 'st'] as const).map((u) => {
              const on = unit === u;
              return (
                <Pressable key={u} onPress={() => setUnit(u)}
                  style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1,
                    borderColor: on ? p.accent : p.border, backgroundColor: on ? p.accent + '22' : p.elevated }}>
                  <Text style={{ color: on ? p.accent : p.textSecondary, fontWeight: '700', fontSize: 12.5 }}>
                    {u === 'kg' ? 'kg' : 'st + lbs'}
                  </Text>
                </Pressable>
              );
            })}
            {d.weight.targetKg !== null && (
              <Muted>Goal: {d.weight.targetKg} kg</Muted>
            )}
          </View>
          {unit === 'kg' ? (
            <Field p={p} label="Weight (kg)" icon="scale-outline" keyboardType="decimal-pad" maxLength={6}
              value={weightInput} onChangeText={setWeightInput} placeholder={d.weight.currentKg ? `e.g. ${d.weight.currentKg}` : 'e.g. 70.5'} />
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field p={p} label="Stones (st)" keyboardType="number-pad" maxLength={2} value={stones} onChangeText={(t) => setStones(t.replace(/\D/g, ''))} placeholder="11" />
              </View>
              <View style={{ flex: 1 }}>
                <Field p={p} label="Pounds (lbs)" keyboardType="decimal-pad" maxLength={4} value={pounds} onChangeText={setPounds} placeholder="0" />
              </View>
            </View>
          )}
          <Button p={p} label="Save weight" icon="checkmark" loading={savingWeight} onPress={() => void submitWeight()} />
        </Panel>
      )}

      {/* Weekly Progress Report */}
      <Panel title="Weekly progress report" icon="stats-chart-outline">
        <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
          <WeekMetric p={p} label="Adherence" value={currentWeek.adherencePct !== null ? `${currentWeek.adherencePct}%` : '—'}
            color={currentWeek.adherencePct !== null && currentWeek.adherencePct >= 75 ? GREEN : p.accent} />
          <WeekMetric p={p} label="Workouts" value={`${currentWeek.workoutsCompleted}/${currentWeek.workoutsTotal}`} color={p.accent} />
          <WeekMetric p={p} label="Exercises" value={currentWeek.exercisesPlanned ? `${currentWeek.exercisesDone}/${currentWeek.exercisesPlanned}` : '—'} color={p.accent} />
          <WeekMetric p={p} label="Meals" value={currentWeek.mealsPlanned ? `${currentWeek.mealsDone}/${currentWeek.mealsPlanned}` : '—'} color={GREEN} />
          <WeekMetric p={p} label="Active days" value={`${currentWeek.activeDays}/7`} color={p.text} />
        </View>
        <View style={{ gap: 8, marginTop: 4 }}>
          {d.weeklyReport.weeks.map((w) => <WeekRow key={w.weekStart} p={p} week={w} />)}
        </View>
      </Panel>

      {/* Weight & BMI history */}
      <Panel title="Weight & BMI history" icon="trending-up-outline"
        action={!isSelf && active ? { label: requestingWeighIn ? 'Sending…' : 'Request weigh-in', onPress: () => { if (!requestingWeighIn) void requestWeighIn(); } } : undefined}>
        {d.weight.history.length === 0 ? (
          <Muted>{isSelf ? 'Log your first weight above to track your Weight & BMI curve.' : 'No weigh-ins logged yet.'}</Muted>
        ) : (
          <>
            <WeightChart p={p} points={d.weight.history.slice(-10)} />
            <View style={{ gap: 6 }}>
              {[...d.weight.history].reverse().slice(0, 12).map((h) => {
                const cat = h.bmiCategory ? BMI_INFO[h.bmiCategory] : null;
                return (
                  <View key={h.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: p.border + '55' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: p.text, fontWeight: '700', fontSize: 14 }}>{shortDate(h.recordedAt || h.date)}</Text>
                      <Text style={{ color: p.textSecondary, fontSize: 12 }}>{SOURCE_LABELS[h.source]}</Text>
                    </View>
                    <Text style={{ color: p.text, fontWeight: '800', fontSize: 15 }}>{h.weightKg} kg</Text>
                    {h.bmi !== null && (
                      <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, borderWidth: 1,
                        borderColor: (cat?.color ?? p.border) + '88', backgroundColor: (cat?.color ?? p.elevated) + '1F' }}>
                        <Text style={{ color: cat?.color ?? p.textSecondary, fontSize: 12, fontWeight: '700' }}>
                          BMI {h.bmi.toFixed(1)}
                        </Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          </>
        )}
      </Panel>

      {/* Daily Activity */}
      <Panel title={`Daily activity (last ${d.dailyActivity.days.length} days)`} icon="pulse-outline">
        <ActivityStrip p={p} days={d.dailyActivity.days} />
        <Muted>Gold = exercises done · green = meals followed · dot = weight, photo or walk logged.</Muted>
      </Panel>

      {/* Walking Records (User + assigned Trainer + Admin) */}
      <WalkRecordsPanel
        p={p}
        userId={userId}
        canDelete={isSelf || canEditPhotos}
        refreshSignal={walkRefreshSignal}
      />

      {/* Workout completion */}
      <Panel title="Workout completion" icon="checkmark-done-outline">
        {d.workouts.recentWorkouts.length === 0 ? (
          <Muted>No workouts assigned yet.</Muted>
        ) : (
          <View style={{ gap: 8 }}>
            {d.workouts.recentWorkouts.map((w) => (
              <Pressable key={w.id} onPress={() => router.push(`/workout/${w.id}`)} accessibilityRole="button"
                style={({ pressed }) => ({
                  flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12,
                  backgroundColor: pressed ? p.elevated : p.bg, borderWidth: 1, borderColor: w.completed ? GREEN + '55' : p.border,
                })}>
                <Ionicons name={w.completed ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={w.completed ? GREEN : p.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: p.text, fontWeight: '700', fontSize: 14 }} numberOfLines={1}>{w.title}</Text>
                  <Text style={{ color: p.textSecondary, fontSize: 12 }}>{dayLabel(w.date)}</Text>
                </View>
                <Text style={{ color: w.completed ? GREEN : p.textSecondary, fontWeight: '800', fontSize: 13 }}>
                  {w.doneItems}/{w.totalItems}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={p.textSecondary} />
              </Pressable>
            ))}
          </View>
        )}
      </Panel>

      {/* Optional Progress Photos */}
      <Panel title={`Progress photos (${d.photos.length})`} icon="camera-outline">
        {isSelf && (
          <View style={{ gap: 10 }}>
            <Field p={p} label="Caption (optional)" icon="text-outline" maxLength={200}
              value={caption} onChangeText={setCaption} placeholder="e.g. Week 4 morning check-in" />
            <Button p={p} kind="outline" icon="camera-outline"
              label={uploadingPhoto ? 'Uploading photo…' : 'Add progress photo'}
              loading={uploadingPhoto} onPress={() => void pickAndUploadPhoto()} />
          </View>
        )}
        {d.photos.length === 0 ? (
          <Muted>{isSelf ? 'Optional: add photos to compare visual changes over time.' : 'No progress photos uploaded yet.'}</Muted>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {d.photos.map((photo) => (
              <Pressable key={photo.id} onPress={() => setZoomPhoto(photo)} accessibilityRole="button"
                style={{ width: 140, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: p.border, backgroundColor: p.bg }}>
                <Image source={{ uri: photo.imageUrl }} style={{ width: 140, height: 140 }} contentFit="cover" cachePolicy="memory-disk" />
                <View style={{ padding: 8, gap: 2 }}>
                  <Text style={{ color: p.text, fontWeight: '700', fontSize: 12 }}>{shortDate(photo.takenOn)}</Text>
                  {photo.caption ? <Text style={{ color: p.textSecondary, fontSize: 11.5 }} numberOfLines={2}>{photo.caption}</Text> : null}
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </Panel>

      {/* Full-size photo viewer modal */}
      <Modal transparent visible={!!zoomPhoto} animationType="fade" onRequestClose={() => setZoomPhoto(null)} statusBarTranslucent>
        <Pressable onPress={() => setZoomPhoto(null)}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          {zoomPhoto && (
            <Pressable onPress={() => {}} style={{ width: '100%', maxWidth: 540, gap: 12 }}>
              <Image source={{ uri: zoomPhoto.imageUrl }} style={{ width: '100%', aspectRatio: 1, borderRadius: 18, backgroundColor: '#111' }}
                contentFit="contain" cachePolicy="memory-disk" />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>{shortDate(zoomPhoto.takenOn)}</Text>
                  {zoomPhoto.caption ? <Text style={{ color: '#ccc', fontSize: 13 }}>{zoomPhoto.caption}</Text> : null}
                </View>
                {canEditPhotos && (
                  <Button p={p} small kind="danger" icon="trash-outline" label="Delete" onPress={() => void removePhoto(zoomPhoto)} />
                )}
                <Button p={p} small kind="outline" label="Close" onPress={() => setZoomPhoto(null)} />
              </View>
            </Pressable>
          )}
        </Pressable>
      </Modal>
    </View>
  );
}

function StatTile({ p, icon, label, value, note, noteColor }: {
  p: Palette; icon: keyof typeof Ionicons.glyphMap; label: string; value: string; note?: string; noteColor?: string;
}) {
  return (
    <Card p={p} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 150, minWidth: 0, gap: 4, padding: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: p.textSecondary, fontSize: 12.5, fontWeight: '700' }}>{label}</Text>
        <Ionicons name={icon} size={18} color={p.accent} />
      </View>
      <Text style={{ color: p.text, fontSize: 22, fontWeight: '800' }}>{value}</Text>
      <Text style={{ color: noteColor ?? p.textSecondary, fontSize: 12 }} numberOfLines={1}>{note ?? ' '}</Text>
    </Card>
  );
}

function WeekMetric({ p, label, value, color }: { p: Palette; label: string; value: string; color: string }) {
  return (
    <View style={{ minWidth: 88, gap: 2 }}>
      <Text style={{ color: p.textSecondary, fontSize: 11.5 }}>{label}</Text>
      <Text style={{ color, fontSize: 18, fontWeight: '800' }}>{value}</Text>
    </View>
  );
}

function WeekRow({ p, week }: { p: Palette; week: WeeklyReportItem }) {
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: 10, borderRadius: 12,
      backgroundColor: week.isCurrent ? p.accent + '14' : p.bg, borderWidth: 1, borderColor: week.isCurrent ? p.accent + '55' : p.border,
    }}>
      <View style={{ minWidth: 120, flex: 1 }}>
        <Text style={{ color: p.text, fontWeight: '800', fontSize: 13.5 }}>
          {week.isCurrent ? 'This week' : `${shortDate(week.weekStart)} – ${shortDate(week.weekEnd)}`}
        </Text>
        <Text style={{ color: p.textSecondary, fontSize: 12 }}>
          {week.workoutsCompleted}/{week.workoutsTotal} workouts · {week.activeDays}/7 days active
          {week.weightChangeKg !== null ? ` · ${deltaText(week.weightChangeKg, 'kg')}` : ''}
        </Text>
      </View>
      <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: p.elevated }}>
        <Text style={{ color: week.adherencePct !== null && week.adherencePct >= 75 ? GREEN : p.accent, fontWeight: '800', fontSize: 12.5 }}>
          {week.adherencePct !== null ? `${week.adherencePct}% plan` : 'No plan'}
        </Text>
      </View>
    </View>
  );
}

function WeightChart({ p, points }: { p: Palette; points: UserProgress['weight']['history'] }) {
  const weights = points.map((pt) => pt.weightKg);
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  const span = Math.max(2, max - min);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 108, paddingTop: 18 }}>
      {points.map((pt) => {
        const ratio = (pt.weightKg - min) / span;
        const h = Math.round(24 + ratio * 58);
        return (
          <View key={pt.id} style={{ flex: 1, alignItems: 'center', gap: 3 }}>
            <Text style={{ color: p.text, fontSize: 10.5, fontWeight: '700' }}>{pt.weightKg}</Text>
            <View style={{ width: '100%', maxWidth: 26, height: h, borderRadius: 6, backgroundColor: pt.source === 'profile' ? p.border : p.accent }} />
            <Text style={{ color: p.textSecondary, fontSize: 10 }} numberOfLines={1}>{shortDate(pt.date)}</Text>
          </View>
        );
      })}
    </View>
  );
}

function ActivityStrip({ p, days }: { p: Palette; days: ActivityDay[] }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }}>
      {days.map((d) => {
        const exPct = d.exercisesPlanned ? Math.round((d.exercisesDone / d.exercisesPlanned) * 100) : null;
        const mealPct = d.mealsPlanned ? Math.round((d.mealsDone / d.mealsPlanned) * 100) : null;
        const bar = (pct: number | null, color: string) => (
          <View style={{ width: 8, height: 46, borderRadius: 4, backgroundColor: p.elevated, justifyContent: 'flex-end', overflow: 'hidden' }}>
            {pct !== null && <View style={{ height: `${Math.max(8, pct)}%`, backgroundColor: color, borderRadius: 4 }} />}
          </View>
        );
        return (
          <View key={d.date} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            <View style={{ flexDirection: 'row', gap: 2 }}>
              {bar(exPct, p.accent)}
              {bar(mealPct, GREEN)}
            </View>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: d.weightKg !== null || d.photoCount > 0 || (d.walkSteps ?? 0) > 0 ? AMBER : 'transparent' }} />
            <Text style={{ color: p.textSecondary, fontSize: 9.5 }}>
              {new Date(`${d.date}T00:00:00`).getDate()}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
