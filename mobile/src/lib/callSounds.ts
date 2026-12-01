/* eslint-disable @typescript-eslint/no-require-imports -- expo-audio loads only when needed (older app builds lack it) */
// Call sounds on phones: the ringtone (+ vibration) for the person being
// called, and the "ring-ring" the caller hears while waiting.
// expo-audio is loaded only when needed (older installed apps don't have it).

import { Vibration } from 'react-native';

type Player = { play(): void; pause(): void; remove(): void; loop: boolean };
const RINGTONE = require('../../assets/sounds/ringtone.wav');
const RINGBACK = require('../../assets/sounds/ringback.wav');

let player: Player | null = null;

export async function playTone(kind: 'ringtone' | 'ringback') {
  stopTone();
  if (kind === 'ringtone') Vibration.vibrate([0, 900, 1100], true);
  try {
    const audio = require('expo-audio') as typeof import('expo-audio');
    await audio.setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'doNotMix',
      shouldRouteThroughEarpiece: kind === 'ringback',
    });
    const p = audio.createAudioPlayer(kind === 'ringtone' ? RINGTONE : RINGBACK) as unknown as Player;
    p.loop = true;
    p.play();
    player = p;
  } catch {
    // No audio module in this app build: vibration / screen only.
  }
}

export function stopTone() {
  Vibration.cancel();
  if (player) {
    try {
      player.pause();
      player.remove();
    } catch {
      // already released
    }
    player = null;
  }
}
