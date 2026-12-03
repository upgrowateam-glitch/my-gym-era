// "I also ate…": the user adds food that was not in their diet plan. They type
// the food and amount, pick a match, and the calories, protein, carbs and fat
// are worked out (on the server) for that amount. The trainer sees it.

import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MEALS, type FoodMatch, type Meal } from '@/lib/nutrition';
import { FoodLookup, type LookupAmount } from '@/components/nutrition/FoodLookup';
import type { Palette } from '@/components/ui/UI';

export function FoodExtraSheet({ p, meal, busy, error, onAdd, onClose }: {
  p: Palette;
  /** The meal it opened from (null = closed). */
  meal: Meal | null;
  busy?: boolean;
  error?: string | null;
  onAdd: (meal: Meal, match: FoodMatch, amount: LookupAmount) => void;
  onClose: () => void;
}) {
  if (!meal) return null;
  return <Sheet key={meal} p={p} meal={meal} busy={busy} error={error} onAdd={onAdd} onClose={onClose} />;
}

function Sheet({ p, meal: startMeal, busy, error, onAdd, onClose }: {
  p: Palette; meal: Meal; busy?: boolean; error?: string | null;
  onAdd: (meal: Meal, match: FoodMatch, amount: LookupAmount) => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [meal, setMeal] = useState<Meal>(startMeal);
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <Pressable style={st.backdrop} onPress={onClose}>
          <Pressable onPress={() => {}} style={[st.sheet, { backgroundColor: p.card, borderColor: p.border, paddingBottom: 12 + insets.bottom }]}>
            <View style={[st.grab, { backgroundColor: p.border }]} />
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 18, gap: 10, paddingBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: p.text, fontSize: 17, fontWeight: '800', flex: 1 }}>I also ate…</Text>
                <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close">
                  <Ionicons name="close" size={22} color={p.textSecondary} />
                </Pressable>
              </View>
              <Text style={{ color: p.textSecondary, fontSize: 13 }}>
                Type what you ate and how much — calories and protein are worked out for you. Your trainer can see it.
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {MEALS.map((m) => {
                  const on = m.value === meal;
                  return (
                    <Pressable key={m.value} onPress={() => setMeal(m.value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                      style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1,
                        borderColor: on ? p.accent : p.border, backgroundColor: on ? p.accent : 'transparent' }}>
                      <Text style={{ color: on ? p.onAccent : p.textSecondary, fontSize: 12.5, fontWeight: '800' }}>{m.label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <FoodLookup p={p} autoFocus confirmLabel="Add" busy={busy}
                placeholder="e.g. 2 chapati, chicken curry 150 g, 1 banana"
                onConfirm={(m, a) => onAdd(meal, m, a)} />
              {error ? <Text style={{ color: '#F87171', fontSize: 13 }}>{error}</Text> : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '88%', alignSelf: 'center', borderTopLeftRadius: 22, borderTopRightRadius: 22,
    borderWidth: 1, paddingTop: 10 },
  grab: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 12 },
});
