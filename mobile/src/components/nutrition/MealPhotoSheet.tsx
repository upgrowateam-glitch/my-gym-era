// Before ticking a meal as eaten: take a photo of it, choose one from the
// gallery, or just mark it as eaten.

import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IconName, Palette } from '@/components/ui/UI';

export type MealPhotoChoice = 'camera' | 'library' | 'none';

function Row({ p, icon, label, detail, onPress, accent }: {
  p: Palette; icon: IconName; label: string; detail?: string; onPress: () => void; accent?: boolean;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => [st.row, { backgroundColor: pressed ? p.elevated : 'transparent' }]}>
      <View style={[st.icon, { backgroundColor: (accent ? p.accent : p.textSecondary) + '22' }]}>
        <Ionicons name={icon} size={21} color={accent ? p.accent : p.text} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: p.text, fontSize: 16, fontWeight: '700' }}>{label}</Text>
        {detail ? <Text style={{ color: p.textSecondary, fontSize: 12.5 }}>{detail}</Text> : null}
      </View>
    </Pressable>
  );
}

export function MealPhotoSheet({ p, mealLabel, adding, onChoose, onClose }: {
  p: Palette; mealLabel: string | null;
  /** Already eaten: only adding more photos (no "Mark as eaten"). */
  adding?: boolean;
  onChoose: (c: MealPhotoChoice) => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  if (!mealLabel) return null;
  const pick = (c: MealPhotoChoice) => { onClose(); onChoose(c); };
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={st.backdrop} onPress={onClose}>
        <Pressable onPress={() => {}} style={[st.sheet, { backgroundColor: p.card, borderColor: p.border, paddingBottom: 12 + insets.bottom }]}>
          <View style={[st.grab, { backgroundColor: p.border }]} />
          <Text style={{ color: p.text, fontSize: 17, fontWeight: '800', paddingHorizontal: 18 }}>{adding ? `Add photos of ${mealLabel}` : `${mealLabel} eaten?`}</Text>
          <Text style={{ color: p.textSecondary, fontSize: 13, paddingHorizontal: 18, marginBottom: 6 }}>
            Add photos of what you ate (you can pick several). Your trainer can see them.
          </Text>
          <Row p={p} icon="camera-outline" label="Take a photo" accent onPress={() => pick('camera')} />
          <Row p={p} icon="images-outline" label="Choose from gallery" detail="Select one or several photos" accent onPress={() => pick('library')} />
          {!adding && <Row p={p} icon="checkmark-circle-outline" label="Mark as eaten" detail="Without a photo" onPress={() => pick('none')} />}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 560, alignSelf: 'center', borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, paddingTop: 10, gap: 2 },
  grab: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 12 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
