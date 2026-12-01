// Call sounds in the browser. Safari may block sound until the person has
// tapped the page once; the call screen still shows either way.

import { Asset } from 'expo-asset';

const RINGTONE = require('../../assets/sounds/ringtone.wav');
const RINGBACK = require('../../assets/sounds/ringback.wav');

let el: HTMLAudioElement | null = null;

export async function playTone(kind: 'ringtone' | 'ringback') {
  stopTone();
  if (typeof window === 'undefined') return;
  try {
    const a = new Audio(Asset.fromModule(kind === 'ringtone' ? RINGTONE : RINGBACK).uri);
    a.loop = true;
    a.volume = kind === 'ringtone' ? 1 : 0.6;
    el = a;
    await a.play();
  } catch {
    // Autoplay blocked: silent until the page is tapped.
  }
  if (kind === 'ringtone') navigator.vibrate?.([900, 1100, 900, 1100, 900, 1100, 900]);
}

export function stopTone() {
  if (el) {
    el.pause();
    el.src = '';
    el = null;
  }
  if (typeof navigator !== 'undefined') navigator.vibrate?.(0);
}
