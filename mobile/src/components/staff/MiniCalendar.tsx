// A cute paper wall calendar for the Home banner: a cream paper page hanging
// by little rings from a metal pipe, swaying gently. It shows the month + year
// and the dates; today is a gold circle with a dumbbell that shakes now and
// then. It moves to the next date by itself at midnight.

import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const PAPER = '#FFF8EA';
const INK = '#2B2520';
const FADED = '#B5A894';
const CELL = 24;
const WIDTH = CELL * 7 + 20;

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
      <Ionicons name="barbell" size={12} color={color} />
    </Animated.View>
  );
}

/** One little binder ring holding the paper to the pipe. */
function Ring() {
  return <View style={st.ring} />;
}

export function MiniCalendar({ accent }: { accent: string; text?: string; muted?: string }) {
  const [now, setNow] = useState(() => new Date());
  // Re-check just after midnight so the mark moves to the new day.
  useEffect(() => {
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    const t = setTimeout(() => setNow(new Date()), next.getTime() - now.getTime());
    return () => clearTimeout(t);
  }, [now]);

  // The paper sways gently on its pipe.
  const [sway] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const swing = (to: number, ms: number) => Animated.timing(sway, { toValue: to, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([swing(1, 1600), swing(-1, 1600)]));
    loop.start();
    return () => loop.stop();
  }, [sway]);
  const rotate = sway.interpolate({ inputRange: [-1, 1], outputRange: ['-2.2deg', '2.2deg'] });

  const year = now.getFullYear();
  const month = now.getMonth();
  const today = now.getDate();
  const days = new Date(year, month + 1, 0).getDate();
  const lead = (new Date(year, month, 1).getDay() + 6) % 7; // Monday first
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);

  return (
    <View style={{ width: WIDTH + 24, alignItems: 'center' }}
      accessibilityLabel={`Calendar: ${MONTHS[month].toLowerCase()} ${year}, today is the ${today}th`}>
      {/* The pipe the calendar hangs from */}
      <LinearGradient colors={['#E9E4DA', '#8E8A84', '#5A5753']} style={st.pipe}>
        <View style={[st.cap, { left: -3 }]} />
        <View style={[st.cap, { right: -3 }]} />
      </LinearGradient>

      <Animated.View style={{ transform: [{ rotate }], transformOrigin: 'top', alignItems: 'center' }}>
        <View style={st.rings}><Ring /><Ring /><Ring /></View>

        <View style={st.paper}>
          {/* Header strip with month + year */}
          <View style={[st.header, { backgroundColor: accent }]}>
            <Text style={st.month}>{MONTHS[month]}</Text>
            <Text style={st.year}>{year}</Text>
          </View>

          <View style={{ paddingHorizontal: 10, paddingTop: 6, paddingBottom: 10 }}>
            <View style={st.row}>
              {WEEK.map((w, i) => (
                <Text key={i} style={[st.cell, st.head, { color: i >= 5 ? '#C2410C' : FADED }]}>{w}</Text>
              ))}
            </View>
            {Array.from({ length: cells.length / 7 }, (_, r) => (
              <View key={r} style={st.row}>
                {cells.slice(r * 7, r * 7 + 7).map((d, i) => (
                  <View key={i} style={st.cell}>
                    {d === today ? (
                      <View style={[st.today, { backgroundColor: accent }]}>
                        <Text style={{ color: '#17120A', fontSize: 11, fontWeight: '900' }}>{d}</Text>
                        <ShakingDumbbell color={accent} />
                      </View>
                    ) : d ? (
                      <Text style={{ color: d < today ? FADED : i >= 5 ? '#C2410C' : INK, fontSize: 11, fontWeight: '700' }}>{d}</Text>
                    ) : null}
                  </View>
                ))}
              </View>
            ))}
          </View>

          {/* Little curled page corner */}
          <View style={st.curl} />
        </View>
      </Animated.View>
    </View>
  );
}

const st = StyleSheet.create({
  pipe: { width: WIDTH + 24, height: 7, borderRadius: 4, zIndex: 2 },
  cap: { position: 'absolute', top: -2, width: 9, height: 11, borderRadius: 3, backgroundColor: '#3F3C39' },
  rings: { flexDirection: 'row', justifyContent: 'space-between', width: WIDTH - 40, marginTop: -5, marginBottom: -6, zIndex: 3 },
  ring: { width: 9, height: 16, borderRadius: 5, borderWidth: 2.5, borderColor: '#B8B2A7', backgroundColor: 'transparent' },
  paper: {
    width: WIDTH, borderRadius: 10, backgroundColor: PAPER, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 5 }, elevation: 6,
  },
  header: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 6, paddingTop: 9, paddingBottom: 5 },
  month: { color: '#17120A', fontSize: 13, fontWeight: '900', letterSpacing: 1.5 },
  year: { color: '#17120A', fontSize: 11.5, fontWeight: '700', opacity: 0.75 },
  row: { flexDirection: 'row' },
  cell: { width: CELL, height: 21, alignItems: 'center', justifyContent: 'center' },
  head: { fontSize: 9.5, fontWeight: '900', textAlign: 'center' },
  today: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  bell: {
    position: 'absolute', top: -9, right: -10, width: 16, height: 16, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#17120A',
  },
  curl: {
    position: 'absolute', right: 0, bottom: 0, width: 0, height: 0,
    borderStyle: 'solid', borderLeftWidth: 16, borderTopWidth: 16,
    borderLeftColor: 'transparent', borderTopColor: '#E8DCC4',
  },
});
