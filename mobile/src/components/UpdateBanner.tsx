// Over-the-air updates (EAS Update).
//
// Checks for a newer compatible version on launch AND whenever the app returns
// to the foreground, downloads it in the background, and surfaces a bottom
// "Update" banner (plus a manual "Check for updates" card on Profile).
//
// Only active in installed Android / iPhone builds: not on the web and not
// while developing with `npx expo start` / Expo Go.

import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Updates from 'expo-updates';
import { fitzone as c, font } from '@/theme/colors';
import { GOLD } from '@/components/auth/AuthUI';
import { Button, Card, Notice, SectionTitle, type Palette } from '@/components/ui/UI';
import { applyPendingUpdate, checkAndFetchUpdate, UPDATES_ACTIVE } from '@/lib/updates';

export function UpdateBanner() {
  return UPDATES_ACTIVE ? <Banner /> : null;
}

function Banner() {
  const {
    isUpdatePending,
    isRestarting,
    isStartupProcedureRunning,
    isChecking,
    isDownloading,
  } = Updates.useUpdates();
  const [downloaded, setDownloaded] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const runAutoCheck = async () => {
      if (isUpdatePending || downloaded || isStartupProcedureRunning || isChecking || isDownloading) {
        return;
      }
      const result = await checkAndFetchUpdate({ automatic: true });
      if (!cancelled && result.status === 'downloaded') {
        setDownloaded(true);
        setHidden(false);
      }
    };

    void runAutoCheck();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') void runAutoCheck();
    });

    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [isUpdatePending, downloaded, isStartupProcedureRunning, isChecking, isDownloading]);

  const ready = isUpdatePending || downloaded;
  if (!ready || hidden) return null;

  async function restart() {
    setReloading(true);
    const ok = await applyPendingUpdate();
    if (!ok) {
      setFailed(true); // the new version will still be used at the next start
      setReloading(false);
    }
  }

  return (
    <SafeAreaView edges={['bottom']} style={styles.wrap} pointerEvents="box-none">
      <View style={styles.card}>
        <Ionicons name="cloud-download-outline" size={22} color={GOLD.main} />
        <Text style={styles.text}>
          {failed ? 'Close and reopen the app to use the new version.' : 'A new version of ShamFit is ready.'}
        </Text>
        {!failed && (
          <Pressable onPress={restart} disabled={isRestarting || reloading} style={styles.button} accessibilityRole="button">
            <Text style={styles.buttonText}>{isRestarting || reloading ? 'Updating…' : 'Update'}</Text>
          </Pressable>
        )}
        <Pressable onPress={() => setHidden(true)} hitSlop={10} accessibilityLabel="Later">
          <Ionicons name="close" size={20} color={c.textSecondary} />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

/** Profile card showing the active runtime/channel and a manual Check for updates action. */
export function UpdateStatusCard({ p }: { p: Palette }) {
  const { isUpdatePending, isRestarting } = Updates.useUpdates();
  const [downloaded, setDownloaded] = useState(false);
  const [checking, setChecking] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const ready = isUpdatePending || downloaded;

  async function onCheck() {
    setChecking(true);
    setFeedback(null);
    const result = await checkAndFetchUpdate();
    setChecking(false);

    if (result.status === 'downloaded') {
      setDownloaded(true);
      setFeedback({ kind: 'success', text: 'New update downloaded. Tap Update & restart below.' });
    } else if (result.status === 'up-to-date') {
      setFeedback({
        kind: 'success',
        text: `Already on the latest update${Updates.runtimeVersion ? ` for v${Updates.runtimeVersion}` : ''}.`,
      });
    } else if (result.status === 'error') {
      setFeedback({ kind: 'error', text: result.message });
    }
  }

  async function onApply() {
    setReloading(true);
    const ok = await applyPendingUpdate();
    if (!ok) {
      setReloading(false);
      setFeedback({ kind: 'error', text: 'Close and reopen ShamFit completely to apply the downloaded update.' });
    }
  }

  const runtimeLabel = Updates.runtimeVersion ?? 'Not set';
  const channelLabel = Updates.channel ?? (UPDATES_ACTIVE ? 'default' : 'dev / web');
  const buildLabel = !UPDATES_ACTIVE
    ? 'Live / Expo Go (no APK)'
    : Updates.isEmbeddedLaunch
      ? 'APK built-in bundle'
      : `OTA ${Updates.updateId ? Updates.updateId.slice(0, 8) : ''}`.trim();

  return (
    <>
      <SectionTitle p={p}>App updates</SectionTitle>
      <Card p={p}>
        <View style={styles.metaRow}>
          <Text style={[styles.metaLabel, { color: p.textSecondary }]}>App runtime</Text>
          <Text style={[styles.metaValue, { color: p.text }]}>{runtimeLabel}</Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={[styles.metaLabel, { color: p.textSecondary }]}>Channel</Text>
          <Text style={[styles.metaValue, { color: p.text }]}>{channelLabel}</Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={[styles.metaLabel, { color: p.textSecondary }]}>Running bundle</Text>
          <Text style={[styles.metaValue, { color: p.text }]}>{buildLabel}</Text>
        </View>

        {!UPDATES_ACTIVE && (
          <Notice
            kind="error"
            text="Over-the-air updates only apply in installed EAS APK/IPA builds, not Expo Go or web."
          />
        )}
        {feedback && <Notice kind={feedback.kind} text={feedback.text} />}

        {ready ? (
          <Button
            p={p}
            label={isRestarting || reloading ? 'Updating…' : 'Update & restart'}
            icon="cloud-download-outline"
            onPress={onApply}
            loading={isRestarting || reloading}
          />
        ) : (
          <Button
            p={p}
            label="Check for updates"
            kind="outline"
            icon="refresh-outline"
            onPress={onCheck}
            loading={checking}
            disabled={!UPDATES_ACTIVE}
          />
        )}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  // Bottom of the screen, lifted above the tab bar (about 60 pt) so tabs stay tappable.
  wrap: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 12, paddingBottom: 72 },
  card: {
    width: '100%', maxWidth: 640, alignSelf: 'center',
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#1E1F23', borderColor: 'rgba(201,166,107,0.55)', borderWidth: 1, borderRadius: 16,
    paddingVertical: 12, paddingHorizontal: 14,
  },
  text: { flex: 1, minWidth: 0, color: c.text, fontFamily: font.medium, fontSize: 14 },
  button: { backgroundColor: GOLD.main, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 },
  buttonText: { color: GOLD.on, fontFamily: font.semibold, fontSize: 13.5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 2 },
  metaLabel: { fontFamily: font.regular, fontSize: 13.5 },
  metaValue: { fontFamily: font.semibold, fontSize: 13.5, flexShrink: 1, textAlign: 'right' },
});
