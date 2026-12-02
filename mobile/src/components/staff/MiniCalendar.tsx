// A cute doodle desk calendar for the Home banner (in ShamFit gold): a cream
// page with chunky gold rings and a little dumbbell. Swipe left / right (or tap
// ‹ ›) for the next / previous month; tap the month name to come back to today.
// Two coloured pages are stacked behind it, two coloured pages stacked
// behind it, and the pages flutter gently as if in a small breeze.
// Shows the dates of this month; today has a gold circle. It moves to the
// next date by itself at midnight.

import { useEffect, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { font } from '@/theme/colors';

const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PAPER = '#FFF9EE';
const INK = '#2E2822';
const LINE = '#5A4A36';        // soft dark outline
const GOLD = '#C9A66B';         // ShamFit gold
const GOLD_LIGHT = '#E8CF9F';
const BRONZE = '#9C7A45';
const CELL = 19;
const W = CELL * 7 + 16;

/** A gentle back-and-forth "breeze" rotation, each page with its own speed. */
function useFlutter(degrees: number, ms: number, delay: number) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const go = (to: number) => Animated.timing(v, { toValue: to, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([Animated.delay(delay), go(1), go(-0.6), go(0.4), go(0)]));
    loop.start();
    return () => loop.stop();
  }, [v, ms, delay]);
  return v.interpolate({ inputRange: [-1, 1], outputRange: [`${-degrees}deg`, `${degrees}deg`] });
}

export function MiniCalendar(_props: { accent?: string; text?: string; muted?: string }) {
  const [now, setNow] = useState(() => new Date());
  // Re-check just after midnight so the mark moves to the new day.
  useEffect(() => {
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    const t = setTimeout(() => setNow(new Date()), next.getTime() - now.getTime());
    return () => clearTimeout(t);
  }, [now]);

  const front = useFlutter(1.6, 1400, 0);
  const middle = useFlutter(2.6, 1700, 250);
  const back = useFlutter(3.4, 2000, 500);

  // Which month is shown: 0 = this month, 1 = next, -1 = previous …
  const [offset, setOffset] = useState(0);
  const [slide] = useState(() => new Animated.Value(0));
  const [turn] = useState(() => (dir: 1 | -1) => {
    // Slide the page out, switch month, slide the new page in.
    Animated.timing(slide, { toValue: -dir, duration: 140, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
      setOffset((o) => o + dir);
      slide.setValue(dir);
      Animated.timing(slide, { toValue: 0, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    });
  });
  const [pan] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_e, g) => {
      if (g.dx < -30) turn(1);
      else if (g.dx > 30) turn(-1);
    },
  }));
  const pageX = slide.interpolate({ inputRange: [-1, 1], outputRange: [-W * 0.55, W * 0.55] });
  const pageFade = slide.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] });

  const shown = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const year = shown.getFullYear();
  const month = shown.getMonth();
  const today = offset === 0 ? now.getDate() : -1;
  const days = new Date(year, month + 1, 0).getDate();
  const lead = new Date(year, month, 1).getDay(); // Sunday first
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const rows = cells.length / 7;
  const pageH = 46 + rows * 17;

  return (
    // userSelect: no blue text highlight when swiping with a mouse on the website.
    <View style={{ width: W + 26, height: pageH + 30, userSelect: 'none' } as never}
      accessibilityLabel={`Calendar: ${MONTHS[month]} ${year}. Swipe for other months.`} {...pan.panHandlers}>
      {/* Pages stacked behind, fluttering a little more */}
      <Animated.View style={[st.page, { height: pageH, backgroundColor: BRONZE, left: 20, top: 18, transform: [{ rotate: back }] }]} />
      <Animated.View style={[st.page, { height: pageH, backgroundColor: GOLD_LIGHT, left: 10, top: 13, transform: [{ rotate: middle }] }]} />

      {/* Front page */}
      <Animated.View style={[st.page, { height: pageH, backgroundColor: PAPER, left: 0, top: 8, transform: [{ rotate: front }] }]}>
        <Animated.View style={{ transform: [{ translateX: pageX }], opacity: pageFade }}>
        <View style={st.heartRow}>
          <Pressable onPress={() => turn(-1)} hitSlop={8} accessibilityLabel="Previous month">
            <Ionicons name="chevron-back" size={11} color={GOLD} />
          </Pressable>
          <Pressable onPress={() => offset !== 0 && setOffset(0)} accessibilityLabel="Back to this month">
            <Text style={st.monthName}>{MONTHS[month]} {year}</Text>
          </Pressable>
          <Ionicons name="barbell" size={11} color={GOLD} />
          <Pressable onPress={() => turn(1)} hitSlop={8} accessibilityLabel="Next month">
            <Ionicons name="chevron-forward" size={11} color={GOLD} />
          </Pressable>
        </View>
        <View style={st.row}>
          {WEEK.map((w, i) => (
            <Text key={i} style={[st.cell, st.head, { color: i === 0 || i === 6 ? GOLD : INK }]}>{w}</Text>
          ))}
        </View>
        {Array.from({ length: rows }, (_, r) => (
          <View key={r} style={st.row}>
            {cells.slice(r * 7, r * 7 + 7).map((d, i) => (
              <View key={i} style={st.cell}>
                {d === today ? (
                  <View style={st.today}><Text style={[st.date, { color: '#17120A' }]}>{d}</Text></View>
                ) : d ? <Text style={st.date}>{d}</Text> : null}
              </View>
            ))}
          </View>
        ))}
        </Animated.View>
      </Animated.View>

      {/* Chunky gold rings over the top edge */}
      <View style={st.rings}>
        {[0, 1, 2, 3].map((i) => <View key={i} style={st.ring} />)}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  page: {
    position: 'absolute', width: W, borderRadius: 12, borderWidth: 2.5, borderColor: LINE,
    transformOrigin: 'top', paddingHorizontal: 6, paddingTop: 12,
  },
  rings: { position: 'absolute', top: 0, left: 18, right: 30, flexDirection: 'row', justifyContent: 'space-between' },
  ring: { width: 9, height: 18, borderRadius: 5, borderWidth: 3, borderColor: GOLD, backgroundColor: 'transparent' },
  heartRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, marginBottom: 2 },
  monthName: { color: INK, fontSize: 9, fontFamily: font.bold },
  row: { flexDirection: 'row' },
  cell: { width: CELL, height: 17, alignItems: 'center', justifyContent: 'center' },
  head: { fontSize: 10.5, fontFamily: font.extrabold },
  date: { color: INK, fontSize: 10, fontFamily: font.semibold },
  today: { width: 16, height: 16, borderRadius: 8, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
});
