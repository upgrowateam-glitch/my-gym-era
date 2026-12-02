// Small month calendar for the Home banner: month + year and the dates, with
// today marked by a gold circle and a little dumbbell that shakes now and then.
// It moves to the next date by itself at midnight.

import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function ShakingDumbbell({ color }: { color: string }) {
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const wiggle = (to: number) => Animated.timing(turn, { toValue: to, duration: 70, easing: Easing.linear, useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([
      wiggle(1), wiggle(-1), wiggle(1), wiggle(-1), wiggle(0.5), wiggle(0),
      Animated.delay(1600),
    ]));
    loop.start();
    return () => loop.stop();
  }, [turn]);
  const rotate = turn.interpolate({ inputRange: [-1, 1], outputRange: ['-22deg', '22deg'] });
  return (
    <Animated.View style={[st.bell, { transform: [{ rotate }] }]}>
      <Ionicons name="barbell" size={13} color={color} />
    </Animated.View>
  );
}

export function MiniCalendar({ accent, text, muted }: { accent: string; text: string; muted: string }) {
  const [now, setNow] = useState(() => new Date());
  // Re-check just after midnight so the mark moves to the new day.
  useEffect(() => {
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    const t = setTimeout(() => setNow(new Date()), next.getTime() - now.getTime());
    return () => clearTimeout(t);
  }, [now]);

  const year = now.getFullYear();
  const month = now.getMonth();
  const today = now.getDate();
  const days = new Date(year, month + 1, 0).getDate();
  const lead = (new Date(year, month, 1).getDay() + 6) % 7; // Monday first
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);

  return (
    <View style={[st.card, { borderColor: accent + '44' }]} accessibilityLabel={`${MONTHS[month]} ${year}, today is the ${today}th`}>
      <Text style={{ color: text, fontSize: 13.5, fontWeight: '800', marginBottom: 6 }}>
        {MONTHS[month]} <Text style={{ color: accent }}>{year}</Text>
      </Text>
      <View style={st.row}>
        {WEEK.map((w, i) => <Text key={i} style={[st.cell, st.head, { color: muted }]}>{w}</Text>)}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={st.row}>
          {cells.slice(r * 7, r * 7 + 7).map((d, i) => (
            <View key={i} style={st.cell}>
              {d === today ? (
                <View style={[st.today, { backgroundColor: accent }]}>
                  <Text style={{ color: '#17120A', fontSize: 11.5, fontWeight: '900' }}>{d}</Text>
                  <ShakingDumbbell color={accent} />
                </View>
              ) : d ? (
                <Text style={{ color: d < today ? muted : text, fontSize: 11.5, fontWeight: '600' }}>{d}</Text>
              ) : null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const CELL = 26;
const st = StyleSheet.create({
  card: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 14, borderWidth: 1, backgroundColor: 'rgba(10,11,13,0.55)' },
  row: { flexDirection: 'row' },
  cell: { width: CELL, height: 22, alignItems: 'center', justifyContent: 'center' },
  head: { fontSize: 10.5, fontWeight: '800', textAlign: 'center' },
  today: { width: 21, height: 21, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  bell: {
    position: 'absolute', top: -9, right: -10, width: 17, height: 17, borderRadius: 9,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#17120A',
  },
});
