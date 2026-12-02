// A small desk calendar for the Home banner (like a spiral-bound paper desk
// calendar on a stand): big month number + month name, the year, and the
// dates with Sundays in red and Saturdays in blue. Today has a gold circle.
// It moves to the next date by itself at midnight.

import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

const WEEK = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const PAPER = '#FBFAF6';
const INK = '#1F1D1B';
const RED = '#B4463C';
const BLUE = '#2F5C8A';
const CELL = 25;
const WIDTH = CELL * 7 + 18;
const COILS = 7;

const dayColor = (col: number) => (col === 0 ? RED : col === 6 ? BLUE : INK);

export function MiniCalendar({ accent }: { accent: string; text?: string; muted?: string }) {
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
  const lead = new Date(year, month, 1).getDay(); // Sunday first
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);

  return (
    <View style={{ width: WIDTH + 8, alignItems: 'center' }}
      accessibilityLabel={`Calendar: ${MONTHS[month].toLowerCase()} ${year}, today is the ${today}th`}>
      {/* Pages behind (the stand) */}
      <View style={[st.back, { bottom: -6, width: WIDTH - 10, opacity: 0.55 }]} />
      <View style={[st.back, { bottom: -3, width: WIDTH - 4, opacity: 0.8 }]} />

      <View style={st.paper}>
        {/* Spiral binding: metal coils through holes in the paper */}
        <View style={st.coils}>
          {Array.from({ length: COILS }, (_, i) => (
            <View key={i} style={{ alignItems: 'center' }}>
              <View style={st.coil} />
              <View style={st.hole} />
            </View>
          ))}
        </View>

        {/* Big month number + month name, year on the right */}
        <View style={st.header}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 5 }}>
            <Text style={st.monthNum}>{month + 1}</Text>
            <Text style={st.monthName}>{MONTHS[month]}</Text>
          </View>
          <Text style={st.year}>{year}</Text>
        </View>

        <View style={st.row}>
          {WEEK.map((w, i) => <Text key={w} style={[st.cell, st.head, { color: dayColor(i) }]}>{w}</Text>)}
        </View>
        {Array.from({ length: cells.length / 7 }, (_, r) => (
          <View key={r} style={st.row}>
            {cells.slice(r * 7, r * 7 + 7).map((d, i) => (
              <View key={i} style={st.cell}>
                {d === today ? (
                  <View style={[st.today, { backgroundColor: accent }]}>
                    <Text style={[st.date, { color: '#17120A' }]}>{d}</Text>
                  </View>
                ) : d ? (
                  <Text style={[st.date, { color: dayColor(i) }]}>{d}</Text>
                ) : null}
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  paper: {
    width: WIDTH, backgroundColor: PAPER, borderRadius: 6, paddingHorizontal: 9, paddingBottom: 9,
    shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 5 }, elevation: 6,
  },
  back: { position: 'absolute', height: 20, borderRadius: 6, backgroundColor: '#E4E0D6', alignSelf: 'center' },
  coils: { flexDirection: 'row', justifyContent: 'space-around', marginTop: -9, marginHorizontal: 6 },
  coil: { width: 7, height: 15, borderRadius: 4, borderWidth: 2, borderColor: '#A9A9AD', backgroundColor: '#D9D9DD' },
  hole: { width: 6, height: 4, borderRadius: 3, backgroundColor: '#3B3A38', marginTop: -3 },
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 3, marginTop: 4, marginBottom: 4 },
  monthNum: { color: INK, fontSize: 24, fontWeight: '900', lineHeight: 26 },
  monthName: { color: INK, fontSize: 9, fontWeight: '800', letterSpacing: 0.6, marginBottom: 4 },
  year: { color: INK, fontSize: 10.5, fontWeight: '800', marginBottom: 4 },
  row: { flexDirection: 'row' },
  cell: { width: CELL, height: 20, alignItems: 'center', justifyContent: 'center' },
  head: { fontSize: 7.5, fontWeight: '900', letterSpacing: 0.2 },
  date: { fontSize: 11.5, fontWeight: '800' },
  today: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
