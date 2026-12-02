// Chat header ⋮ menu (like WhatsApp). For now: Clear chat (only on my screen).

import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Palette } from '@/components/ui/UI';

export function ChatOptionsSheet({ p, open, onClose, onClearChat }: {
  p: Palette; open: boolean; onClose: () => void; onClearChat: () => void;
}) {
  const insets = useSafeAreaInsets();
  if (!open) return null;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={st.backdrop} onPress={onClose}>
        <Pressable onPress={() => {}} style={[st.sheet, { backgroundColor: p.card, borderColor: p.border, paddingBottom: 12 + insets.bottom }]}>
          <View style={[st.grab, { backgroundColor: p.border }]} />
          <Pressable onPress={() => { onClose(); onClearChat(); }} accessibilityRole="button"
            style={({ pressed }) => [st.row, { backgroundColor: pressed ? p.elevated : 'transparent' }]}>
            <Ionicons name="trash-outline" size={21} color="#F87171" />
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#F87171', fontSize: 16, fontWeight: '700' }}>Clear chat</Text>
              <Text style={{ color: p.textSecondary, fontSize: 12.5 }}>Removes the messages from your screen only.</Text>
            </View>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 560, alignSelf: 'center', borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, paddingTop: 10 },
  grab: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 14 },
});
