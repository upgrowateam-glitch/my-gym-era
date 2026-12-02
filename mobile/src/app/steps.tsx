// Steps details: how the daily steps changed over a chosen date range.
//   /steps            the signed-in user
//   /steps?userId=…   a user's steps for their trainer / admins
// Range: 7 / 30 / 90 days, this month, or any dates picked on a calendar
// (the server keeps the last 90 days). Bar chart (tap a bar for that day),
// totals, and a day-by-day list.

import { useMemo, useState } from 'react';
import { Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { RequireRole } from '@/components/RequireRole';
import { BackPage } from '@/components/staff/BackPage';
import { Loading } from '@/components/staff/DashboardUI';
import { Card, Chips, Notice } from '@/components/ui/UI';
import { useApi } from '@/lib/useApi';
import { formatSteps, walksApi } from '@/lib/walks';
import { todayKey } from '@/lib/workouts';
import { SUPER as p } from '@/theme/palettes';

const GOAL = 10_000;
const KEEP_DAYS = 90;
type Range = '7' | '30' | '90' | 'month' | 'custom';

const shift = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + n);
  return todayKey(d);
};
const dayName = (date: string, opts: Intl.DateTimeFormatOptions) => new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', opts);

export default function StepsRoute() {
  return (
    <RequireRole roles={['client', 'trainer', 'admin', 'super_admin']}>
      <StepsScreen />
    </RequireRole>
  );
}

function StepsScreen() {
  const { userId } = useLocalSearchParams<{ userId?: string }>();
  const who = userId || 'me';
  const data = useApi(() => walksApi.of(who, KEEP_DAYS, 1), `walks:details:${who}`);
  const [range, setRange] = useState<Range>('7');
  const [today] = useState(() => todayKey());
  const oldest = shift(today, -(KEEP_DAYS - 1));
  const [custom, setCustom] = useState<{ start: string; end: string | null }>({ start: shift(today, -13), end: today });
  const [picked, setPicked] = useState<string | null>(null);
  const [chartW, setChartW] = useState(0);

  // The chosen dates (oldest first).
  const [from, to] = useMemo((): [string, string] => {
    if (range === 'month') return [today.slice(0, 8) + '01', today];
    if (range === 'custom') return [custom.start, custom.end ?? custom.start];
    return [shift(today, -(Number(range) - 1)), today];
  }, [range, custom, today]);

  const byDate = useMemo(() => new Map((data.data?.daily ?? []).map((d) => [d.date, d])), [data.data]);
  const days = useMemo(() => {
    const out: { date: string; steps: number; km: number }[] = [];
    for (let d = from; d <= to; d = shift(d, 1)) {
      const x = byDate.get(d);
      out.push({ date: d, steps: x?.steps ?? 0, km: x?.distanceKm ?? 0 });
    }
    return out;
  }, [from, to, byDate]);

  const total = days.reduce((n, d) => n + d.steps, 0);
  const totalKm = days.reduce((n, d) => n + d.km, 0);
  const avg = days.length ? Math.round(total / days.length) : 0;
  const best = days.reduce<{ date: string; steps: number } | null>((b, d) => (d.steps > (b?.steps ?? 0) ? d : b), null);
  const goalDays = days.filter((d) => d.steps >= GOAL).length;
  const scale = Math.max(GOAL, ...days.map((d) => d.steps)) * 1.08;
  const sel = days.find((d) => d.date === picked) ?? days[days.length - 1];

  const CHART_H = 170;
  const gap = days.length > 45 ? 1 : 2;
  const barW = chartW ? Math.max(2, (chartW - gap * (days.length - 1)) / days.length) : 0;
  const goalY = CHART_H - (GOAL / scale) * CHART_H;

  return (
    <BackPage p={p} kicker="WALKING" title="Steps details" onRefresh={data.reload} refreshing={data.loading && !!data.data} maxWidth={760}>
      <Chips p={p} value={range} onChange={(r) => { setRange(r); setPicked(null); }} options={[
        { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' },
        { value: 'month', label: 'This month' }, { value: 'custom', label: 'Pick dates', icon: 'calendar-outline' },
      ]} />

      {range === 'custom' && (
        <RangePicker oldest={oldest} today={today} value={custom}
          onChange={(v) => { setCustom(v); setPicked(null); }} />
      )}

      {data.error && <Notice text={data.error} />}
      {!data.data && !data.error ? <Loading /> : (
        <>
          <Text style={{ color: p.textSecondary, fontSize: 13 }}>
            {dayName(from, { day: 'numeric', month: 'short', year: 'numeric' })} – {dayName(to, { day: 'numeric', month: 'short', year: 'numeric' })}
            {'  ·  '}{days.length} {days.length === 1 ? 'day' : 'days'}
          </Text>

          {/* Totals */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Tile label="Total steps" value={formatSteps(total)} />
            <Tile label="Distance" value={`${totalKm.toFixed(1)} km`} />
            <Tile label="Daily average" value={formatSteps(avg)} />
            <Tile label="Best day" value={best ? formatSteps(best.steps) : '—'} note={best ? dayName(best.date, { weekday: 'short', day: 'numeric', month: 'short' }) : undefined} />
          </View>

          {/* Chart: steps per day */}
          <Card p={p} style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>Steps per day</Text>
              <Text style={{ color: p.textSecondary, fontSize: 12 }}>{goalDays} of {days.length} days reached {formatSteps(GOAL)}</Text>
            </View>
            {sel && (
              <Text style={{ color: p.text, fontSize: 13.5 }}>
                <Text style={{ fontWeight: '800' }}>{dayName(sel.date, { weekday: 'short', day: 'numeric', month: 'short' })}</Text>
                {'  ·  '}{formatSteps(sel.steps)} steps · {sel.km.toFixed(2)} km
              </Text>
            )}
            <View onLayout={(e: LayoutChangeEvent) => setChartW(e.nativeEvent.layout.width)} style={{ height: CHART_H }}>
              {/* Goal line (10,000 steps) */}
              <View style={{ position: 'absolute', left: 0, right: 0, top: goalY, borderTopWidth: 1, borderStyle: 'dashed', borderColor: p.textSecondary + '66' }} />
              <Text style={{ position: 'absolute', right: 0, top: goalY - 16, color: p.textSecondary, fontSize: 10.5 }}>Goal {formatSteps(GOAL)}</Text>
              <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: p.border }} />
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: CHART_H, gap }}>
                {barW > 0 && days.map((d) => {
                  const h = d.steps ? Math.max(4, (d.steps / scale) * CHART_H) : 0;
                  const on = sel?.date === d.date;
                  return (
                    <Pressable key={d.date} onPress={() => setPicked(d.date)} hitSlop={{ top: 0, bottom: 0, left: 2, right: 2 }}
                      accessibilityLabel={`${dayName(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${formatSteps(d.steps)} steps`}
                      style={{ width: barW, height: CHART_H, justifyContent: 'flex-end' }}>
                      <View style={{
                        height: h, borderTopLeftRadius: Math.min(4, barW / 2), borderTopRightRadius: Math.min(4, barW / 2),
                        backgroundColor: on ? p.accent : p.accent + '8C',
                      }} />
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {[from, days.length > 2 ? days[Math.floor(days.length / 2)].date : null, to].filter(Boolean).map((d, i) => (
                <Text key={i} style={{ color: p.textSecondary, fontSize: 11 }}>{dayName(d!, { day: 'numeric', month: 'short' })}</Text>
              ))}
            </View>
            <Text style={{ color: p.textSecondary, fontSize: 11.5 }}>Tap a bar to see that day.</Text>
          </Card>

          {/* Day by day (newest first) */}
          <Card p={p} style={{ gap: 2 }}>
            <Text style={{ color: p.text, fontSize: 15, fontWeight: '800', marginBottom: 6 }}>Day by day</Text>
            {[...days].reverse().map((d) => (
              <Pressable key={d.date} onPress={() => setPicked(d.date)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: p.border }}>
                <Text style={{ color: p.text, fontSize: 13.5, fontWeight: '700', width: 92 }}>
                  {d.date === today ? 'Today' : dayName(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}
                </Text>
                <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: p.elevated, overflow: 'hidden' }}>
                  <View style={{ width: `${Math.min(100, (d.steps / GOAL) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: d.steps >= GOAL ? '#4ADE80' : p.accent }} />
                </View>
                <Text style={{ color: p.text, fontSize: 13.5, fontWeight: '800', width: 64, textAlign: 'right' }}>{formatSteps(d.steps)}</Text>
                <Text style={{ color: p.textSecondary, fontSize: 12.5, width: 58, textAlign: 'right' }}>{d.km.toFixed(2)} km</Text>
              </Pressable>
            ))}
          </Card>
        </>
      )}
    </BackPage>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card p={p} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140, minWidth: 0, gap: 2, padding: 14 }}>
      <Text style={{ color: p.textSecondary, fontSize: 12.5, fontWeight: '700' }}>{label}</Text>
      <Text style={{ color: p.text, fontSize: 22, fontWeight: '900' }} numberOfLines={1}>{value}</Text>
      {note ? <Text style={{ color: p.textSecondary, fontSize: 12 }}>{note}</Text> : null}
    </Card>
  );
}

/** Pick a start and an end date on a month calendar (last 90 days). */
function RangePicker({ oldest, today, value, onChange }: {
  oldest: string; today: string; value: { start: string; end: string | null }; onChange: (v: { start: string; end: string | null }) => void;
}) {
  const [month, setMonth] = useState(() => (value.end ?? value.start).slice(0, 7));
  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const daysInMonth = new Date(y, m, 0).getDate();
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday first
  const cells: (string | null)[] = [...Array(lead).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const goMonth = (n: number) => {
    const d = new Date(y, m - 1 + n, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const canPrev = first > oldest;
  const canNext = `${month}-${String(daysInMonth).padStart(2, '0')}` < today;
  const end = value.end ?? value.start;

  function tap(d: string) {
    // First tap = start, second tap = end (swapped if earlier).
    if (value.end !== null) onChange({ start: d, end: null });
    else onChange(d < value.start ? { start: d, end: value.start } : { start: value.start, end: d });
  }

  return (
    <Card p={p} style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={() => canPrev && goMonth(-1)} disabled={!canPrev} hitSlop={10} accessibilityLabel="Previous month">
          <Ionicons name="chevron-back" size={20} color={canPrev ? p.text : p.border} />
        </Pressable>
        <Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>{dayName(first, { month: 'long', year: 'numeric' })}</Text>
        <Pressable onPress={() => canNext && goMonth(1)} disabled={!canNext} hitSlop={10} accessibilityLabel="Next month">
          <Ionicons name="chevron-forward" size={20} color={canNext ? p.text : p.border} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w, i) => (
          <Text key={i} style={{ flex: 1, textAlign: 'center', color: p.textSecondary, fontSize: 11.5, fontWeight: '800' }}>{w}</Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row' }}>
          {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={{ flex: 1, height: 36 }} />;
            const allowed = d >= oldest && d <= today;
            const inRange = d >= value.start && d <= end;
            const isEdge = d === value.start || d === end;
            return (
              <Pressable key={i} disabled={!allowed} onPress={() => tap(d)} style={{ flex: 1, height: 36, alignItems: 'center', justifyContent: 'center' }}
                accessibilityLabel={dayName(d, { day: 'numeric', month: 'long' })}>
                <View style={{
                  width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: isEdge ? p.accent : inRange ? p.accent + '33' : 'transparent',
                }}>
                  <Text style={{ color: isEdge ? p.onAccent : allowed ? p.text : p.border, fontSize: 13.5, fontWeight: isEdge ? '900' : '600' }}>
                    {Number(d.slice(8))}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
      <Text style={{ color: p.textSecondary, fontSize: 12 }}>
        {value.end === null ? 'Now tap the last day.' : 'Tap a day to start a new range (last 90 days).'}
      </Text>
    </Card>
  );
}
