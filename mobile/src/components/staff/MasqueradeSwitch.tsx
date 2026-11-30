// Role masquerade controls for Super Admins and Admins who also coach clients.
// Lets the same account switch smoothly between their Admin/Super Admin view
// and Trainer mode (where they coach their own assigned clients).

import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { canSwitchToTrainer, useAuth } from '@/lib/auth';
import { ROLE_LABELS } from '@/lib/types';
import { Button, Card, type Palette } from '@/components/ui/UI';

/** Hook to toggle between Admin/Super Admin mode and Trainer mode. */
export function useMasqueradeSwitch() {
  const { user, masqueradeRole, setMasqueradeRole } = useAuth();
  const allowed = canSwitchToTrainer(user);
  const actingAsTrainer = masqueradeRole === 'trainer';
  const adminLabel = user ? ROLE_LABELS[user.role] : 'Admin';

  async function switchToTrainer() {
    if (!user || !allowed) return;
    await setMasqueradeRole('trainer');
    router.replace('/trainer');
  }

  async function switchToAdmin() {
    if (!user) return;
    await setMasqueradeRole(null);
    router.replace(user.role === 'super_admin' ? '/super-admin' : '/admin');
  }

  async function toggle() {
    if (actingAsTrainer) await switchToAdmin();
    else await switchToTrainer();
  }

  return { allowed, actingAsTrainer, adminLabel, switchToTrainer, switchToAdmin, toggle };
}

/** Top strip shown inside the Trainer area whenever an Admin/Super Admin is masquerading as Trainer. */
export function MasqueradeBanner({ p }: { p: Palette }) {
  const { actingAsTrainer, adminLabel, switchToAdmin } = useMasqueradeSwitch();
  if (!actingAsTrainer) return null;
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ backgroundColor: p.card, borderBottomWidth: 1, borderBottomColor: p.accent + '55' }}>
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8,
        backgroundColor: p.accent + '18',
      }}>
        <Ionicons name="swap-horizontal" size={18} color={p.accent} />
        <Text style={{ flex: 1, color: p.text, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
          Trainer mode <Text style={{ color: p.textSecondary, fontWeight: '500' }}>· Signed in as {adminLabel}</Text>
        </Text>
        <Pressable onPress={() => void switchToAdmin()} accessibilityRole="button"
          style={({ pressed }) => ({
            flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 6,
            borderRadius: 999, backgroundColor: p.accent, opacity: pressed ? 0.85 : 1,
          })}>
          <Ionicons name="shield-checkmark-outline" size={14} color={p.onAccent} />
          <Text style={{ color: p.onAccent, fontSize: 12.5, fontWeight: '800' }}>Back to {adminLabel}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

/** Card shown on Profile / Settings screens so staff can switch roles on phones too. */
export function MasqueradeCard({ p }: { p: Palette }) {
  const { allowed, actingAsTrainer, adminLabel, toggle } = useMasqueradeSwitch();
  if (!allowed) return null;
  return (
    <Card p={p} style={{ gap: 10, borderColor: p.accent + '55' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: p.accent + '22', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={actingAsTrainer ? 'shield-checkmark-outline' : 'barbell-outline'} size={21} color={p.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '800' }}>
            {actingAsTrainer ? 'Currently in Trainer mode' : 'Act as Trainer (Masquerade)'}
          </Text>
          <Text style={{ color: p.textSecondary, fontSize: 12.5, marginTop: 2 }}>
            {actingAsTrainer
              ? `Viewing only users assigned to you. Switch back to ${adminLabel} at any time.`
              : 'Switch to Trainer mode to coach the users assigned directly to you.'}
          </Text>
        </View>
      </View>
      <Button
        p={p}
        kind={actingAsTrainer ? 'primary' : 'outline'}
        icon="swap-horizontal-outline"
        label={actingAsTrainer ? `Switch back to ${adminLabel}` : 'Switch to Trainer mode'}
        onPress={() => void toggle()}
      />
    </Card>
  );
}
