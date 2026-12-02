// Playable voice message bubble for chat messages (Android, iOS, and Web).

import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';

function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function VoiceMessageBubble({
  uri,
  durationSeconds,
  accent,
  text,
  muted,
  mine,
}: {
  uri: string;
  durationSeconds?: number | null;
  accent: string;
  text: string;
  muted: string;
  mine: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  const player = useAudioPlayer(loaded ? uri : null, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);

  const totalSec = status.duration > 0 ? status.duration : (durationSeconds ?? 0);
  const progress = totalSec > 0 ? Math.min(1, Math.max(0, status.currentTime / totalSec)) : 0;
  const shownClock = status.playing || status.currentTime > 0
    ? formatClock(status.currentTime)
    : totalSec > 0
      ? formatClock(totalSec)
      : 'Voice';

  async function togglePlay() {
    if (!loaded) {
      setLoaded(true);
      player.replace(uri);
      player.play();
      return;
    }
    if (status.playing) {
      player.pause();
      return;
    }
    if (status.didJustFinish || (totalSec > 0 && status.currentTime >= totalSec - 0.1)) {
      await player.seekTo(0);
    }
    player.play();
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 190, maxWidth: '100%', paddingVertical: 2 }}>
      <Pressable
        onPress={() => { void togglePlay(); }}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? 'Pause voice message' : 'Play voice message'}
        style={{
          width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
          backgroundColor: accent,
        }}
      >
        {loaded && status.isBuffering && !status.playing ? (
          <ActivityIndicator size="small" color="#17120A" />
        ) : (
          <Ionicons name={status.playing ? 'pause' : 'play'} size={18} color="#17120A" style={!status.playing ? { marginLeft: 2 } : undefined} />
        )}
      </Pressable>
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <View style={{ height: 5, borderRadius: 3, backgroundColor: mine ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
          <View style={{ height: '100%', width: `${Math.round(progress * 100)}%`, backgroundColor: accent, borderRadius: 3 }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Ionicons name="mic-outline" size={12} color={muted} />
            <Text style={{ color: text, fontSize: 11.5, fontWeight: '600' }}>{shownClock}</Text>
          </View>
          {status.error ? (
            <Text style={{ color: '#F87171', fontSize: 10.5 }} numberOfLines={1}>Unable to play</Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}
