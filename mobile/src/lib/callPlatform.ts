/* eslint-disable @typescript-eslint/no-require-imports -- native parts load only when a call starts (older app builds lack them) */
// Phone (Android / iPhone app) side of in-app calls: LiveKit's native audio.
// Everything native is loaded only when a call starts and only if this app
// build contains it — an older installed app just says "update the app".

import { NativeModules, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

type LiveKitNative = typeof import('@livekit/react-native');
type ShamfitCallNative = {
  startOngoingCall(title: string, text: string): boolean;
  stopOngoingCall(): boolean;
  setProximityScreenOff(enabled: boolean): boolean;
};

let globalsDone = false;
const native = (): LiveKitNative => require('@livekit/react-native') as LiveKitNative;
const callService = () => (Platform.OS === 'android' ? requireOptionalNativeModule<ShamfitCallNative>('ShamfitCall') : null);

/** Does this installed app contain the calling parts? */
export function callsSupported() {
  return NativeModules.LKRNWebRTCModule != null;
}

export function livekitClient(): typeof import('livekit-client') {
  return require('livekit-client') as typeof import('livekit-client');
}

/** Before joining: phone call audio (earpiece by default, echo cancellation on). */
export async function prepareAudio(speaker: boolean) {
  const lk = native();
  if (!globalsDone) {
    lk.registerGlobals();
    globalsDone = true;
  }
  await lk.AudioSession.configureAudio({
    android: {
      preferredOutputList: speaker ? ['speaker'] : ['bluetooth', 'headset', 'earpiece'],
      audioTypeOptions: lk.AndroidAudioTypePresets.communication,
    },
    ios: { defaultOutput: speaker ? 'speaker' : 'earpiece' },
  });
  await lk.AudioSession.startAudioSession();
}

export async function setSpeaker(on: boolean) {
  const lk = native();
  try {
    if (Platform.OS === 'ios') await lk.AudioSession.selectAudioOutput(on ? 'force_speaker' : 'default');
    else {
      const outputs = await lk.AudioSession.getAudioOutputs();
      const pick = on ? 'speaker' : (['bluetooth', 'headset', 'earpiece'].find((o) => outputs.includes(o)) ?? 'earpiece');
      await lk.AudioSession.selectAudioOutput(pick);
    }
  } catch {
    // Output not available on this phone: keep the current one.
  }
  // Screen-off at the ear only makes sense on the earpiece.
  callService()?.setProximityScreenOff(!on);
}

/** While talking: keep the call alive with the screen locked (Android). */
export function callStarted(otherName: string, speaker: boolean) {
  const svc = callService();
  svc?.startOngoingCall(`Voice call with ${otherName}`, 'ShamFit · tap to return to the call');
  svc?.setProximityScreenOff(!speaker);
}

export async function releaseAudio() {
  const svc = callService();
  svc?.setProximityScreenOff(false);
  svc?.stopOngoingCall();
  try {
    await native().AudioSession.stopAudioSession();
  } catch {
    // Already stopped.
  }
}

/** Ask for the microphone before the call (Android shows the system prompt). */
export async function ensureMicPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const { PermissionsAndroid } = require('react-native') as typeof import('react-native');
  const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
    title: 'Microphone for calls',
    message: 'ShamFit needs the microphone so the other person can hear you.',
    buttonPositive: 'Allow',
  });
  return res === PermissionsAndroid.RESULTS.GRANTED;
}
