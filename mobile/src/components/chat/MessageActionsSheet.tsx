// Long-press on your own message (like Instagram): Edit · Copy · Unsend.
// Edit only for text messages within 15 minutes of sending.

import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IconName, Palette } from '@/components/ui/UI';
import type { ChatMessage } from '@/lib/chat';

function Row({ p, icon, label, color, onPress }: { p: Palette; icon: IconName; label: string; color?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => [st.row, { backgroundColor: pressed ? p.elevated : 'transparent' }]}>
      <Ionicons name={icon} size={21} color={color ?? p.text} />
      <Text style={{ color: color ?? p.text, fontSize: 16, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

export function MessageActionsSheet({ p, message, canEdit, onClose, onEdit, onCopy, onUnsend }: {
  p: Palette;
  message: ChatMessage | null;
  /** Text message sent less than 15 minutes ago (worked out when the menu opened). */
  canEdit: boolean;
  onClose: () => void;
  onEdit: (m: ChatMessage) => void;
  onCopy: (m: ChatMessage) => void;
  onUnsend: (m: ChatMessage) => void;
}) {
  const insets = useSafeAreaInsets();
  if (!message) return null;
  const textOnly = !!message.text && !message.imageUrl && !message.audioUrl;
  const preview = message.text || (message.imageUrl ? '📷 Photo' : message.audioUrl ? '🎤 Voice message' : '');

  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={st.backdrop} onPress={onClose}>
        <Pressable onPress={() => {}} style={[st.sheet, { backgroundColor: p.card, borderColor: p.border, paddingBottom: 12 + insets.bottom }]}>
          <View style={[st.grab, { backgroundColor: p.border }]} />
          <Text style={{ color: p.textSecondary, fontSize: 13.5, paddingHorizontal: 18, marginBottom: 6 }} numberOfLines={2}>{preview}</Text>
          {canEdit && <Row p={p} icon="create-outline" label="Edit" onPress={() => { onClose(); onEdit(message); }} />}
          {!!message.text && <Row p={p} icon="copy-outline" label="Copy" onPress={() => { onClose(); onCopy(message); }} />}
          <Row p={p} icon="arrow-undo-outline" label="Unsend" color="#F87171" onPress={() => { onClose(); onUnsend(message); }} />
          {textOnly && !canEdit && (
            <Text style={{ color: p.textSecondary, fontSize: 12, paddingHorizontal: 18, marginTop: 4 }}>
              Messages can be edited for 15 minutes after sending.
            </Text>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 560, alignSelf: 'center', borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, paddingTop: 10, gap: 2 },
  grab: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 14 },
});
