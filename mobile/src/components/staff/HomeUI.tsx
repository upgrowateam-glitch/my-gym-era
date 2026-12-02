// Building blocks for the staff Home screens (Super Admin, Admin, Trainer):
// "Needs your attention", "Today" tiles and a row of people as round avatars.
// The detailed numbers live on the Dashboard / Overview screens.

import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, type IconName } from '@/components/ui/UI';
import { AMBER, dashboardPalette as p, fmt, GREEN } from './DashboardUI';

export function HomeSection({ title, action, children }: {
  title: string; action?: { label: string; onPress: () => void }; children: ReactNode;
}) {
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={st.sectionTitle}>{title}</Text>
        {action && (
          <Pressable onPress={action.onPress} hitSlop={8} accessibilityRole="button">
            <Text style={{ color: p.accent, fontSize: 13, fontWeight: '700' }}>{action.label} ›</Text>
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}

export interface AttentionItem { icon: IconName; title: string; detail: string; count: number; onPress: () => void }

/** Things to act on; only items with a count show. Nothing to do → "All caught up". */
export function AttentionList({ items, loading }: { items: AttentionItem[]; loading?: boolean }) {
  const open = items.filter((i) => i.count > 0);
  if (loading) return <View style={[st.card, { alignItems: 'center' }]}><Text style={{ color: p.textSecondary }}>Loading…</Text></View>;
  if (open.length === 0) {
    return (
      <View style={[st.card, { flexDirection: 'row', alignItems: 'center', gap: 14, borderColor: GREEN + '55' }]}>
        <View style={[st.bigIcon, { backgroundColor: GREEN + '1F' }]}>
          <Ionicons name="checkmark-done" size={24} color={GREEN} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: p.text, fontSize: 16.5, fontWeight: '800' }}>All caught up</Text>
          <Text style={{ color: p.textSecondary, fontSize: 13.5 }}>Nothing needs your attention right now.</Text>
        </View>
      </View>
    );
  }
  return (
    <View style={{ gap: 10 }}>
      {open.map((i) => (
        <Pressable key={i.title} onPress={i.onPress} accessibilityRole="button"
          style={({ pressed }) => [st.card, { flexDirection: 'row', alignItems: 'center', gap: 14, borderColor: AMBER + '55' }, pressed && { opacity: 0.85 }]}>
          <View style={[st.bigIcon, { backgroundColor: AMBER + '1F' }]}>
            <Ionicons name={i.icon} size={22} color={AMBER} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '800' }} numberOfLines={1}>{i.title}</Text>
            <Text style={{ color: p.textSecondary, fontSize: 13 }} numberOfLines={2}>{i.detail}</Text>
          </View>
          <View style={[st.countPill, { backgroundColor: AMBER }]}>
            <Text style={{ color: '#17120A', fontWeight: '900', fontSize: 14 }}>{fmt(i.count)}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={p.textSecondary} />
        </Pressable>
      ))}
    </View>
  );
}

export interface TodayTile { icon: IconName; label: string; value: string; note?: string; color?: string; onPress?: () => void }

/** 2 × 2 (or wider) tiles with one big number each. */
export function TodayTiles({ tiles }: { tiles: TodayTile[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {tiles.map((t) => {
        const c = t.color ?? p.accent;
        return (
          <Pressable key={t.label} onPress={t.onPress} disabled={!t.onPress}
            style={({ pressed }) => [st.card, st.tile, pressed && { opacity: 0.85 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name={t.icon} size={17} color={c} />
              <Text style={{ color: p.textSecondary, fontSize: 12.5, fontWeight: '700', flex: 1 }} numberOfLines={1}>{t.label}</Text>
            </View>
            <Text style={{ color: p.text, fontSize: 26, fontWeight: '900' }} numberOfLines={1}>{t.value}</Text>
            {t.note ? <Text style={{ color: p.textSecondary, fontSize: 12 }} numberOfLines={1}>{t.note}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export interface PersonBubble { id: string; name: string; caption?: string; /** 0–1: ring fill colour (green / amber / grey). */ level?: number }

/** Horizontal row of round avatars with a short caption under each. */
export function PeopleStrip({ people, onPress, empty }: { people: PersonBubble[]; onPress: (id: string) => void; empty: string }) {
  if (people.length === 0) return <View style={st.card}><Text style={{ color: p.textSecondary, fontSize: 13.5 }}>{empty}</Text></View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingRight: 6 }}>
      {people.map((m) => {
        const ring = m.level === undefined ? p.accent + '66' : m.level >= 0.6 ? GREEN : m.level >= 0.3 ? AMBER : p.border;
        return (
          <Pressable key={m.id} onPress={() => onPress(m.id)} accessibilityRole="button" accessibilityLabel={m.name}
            style={({ pressed }) => ({ width: 74, alignItems: 'center', gap: 6, opacity: pressed ? 0.8 : 1 })}>
            <View style={{ padding: 3, borderRadius: 40, borderWidth: 2.5, borderColor: ring }}>
              <Avatar p={p} name={m.name} size={56} />
            </View>
            <Text style={{ color: p.text, fontSize: 12.5, fontWeight: '700', textAlign: 'center' }} numberOfLines={1}>{m.name.split(' ')[0]}</Text>
            {m.caption ? <Text style={{ color: p.textSecondary, fontSize: 11, textAlign: 'center', marginTop: -4 }} numberOfLines={1}>{m.caption}</Text> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  sectionTitle: { color: p.textSecondary, fontSize: 12.5, fontWeight: '800', letterSpacing: 1.3, textTransform: 'uppercase' },
  card: { padding: 14, borderRadius: 18, borderWidth: 1, borderColor: p.border, backgroundColor: p.card },
  bigIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  countPill: { minWidth: 32, height: 28, borderRadius: 14, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  tile: { flexGrow: 1, flexShrink: 1, flexBasis: 150, minWidth: 0, gap: 4 },
});
