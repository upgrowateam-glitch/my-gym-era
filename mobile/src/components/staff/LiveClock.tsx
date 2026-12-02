// Live clock next to the banner calendar:
//   04:
//   17 PM
// Uses the device's own time zone (so it shows local time in any country)
// and updates on the minute.

import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { font } from '@/theme/colors';

export function LiveClock({ accent, text }: { accent: string; text: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Wait for the next full minute, then tick every minute.
    let interval: ReturnType<typeof setInterval> | undefined;
    const first = setTimeout(() => {
      setNow(new Date());
      interval = setInterval(() => setNow(new Date()), 60_000);
    }, 60_000 - (Date.now() % 60_000) + 50);
    return () => { clearTimeout(first); if (interval) clearInterval(interval); };
  }, []);

  const h24 = now.getHours();
  const hh = String(h24 % 12 || 12).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ampm = h24 < 12 ? 'AM' : 'PM';

  return (
    <View style={st.wrap} accessibilityLabel={`Time ${hh}:${mm} ${ampm}`}>
      <Text style={[st.big, { color: text }]}>{hh}:</Text>
      <View style={st.row}>
        <Text style={[st.big, { color: accent }]}>{mm}</Text>
        <Text style={[st.ampm, { color: accent }]}>{ampm}</Text>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { alignItems: 'flex-start', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  big: { fontSize: 46, lineHeight: 50, fontFamily: font.extrabold, letterSpacing: -1 },
  ampm: { fontSize: 16, fontFamily: font.bold, marginBottom: 9 },
});
