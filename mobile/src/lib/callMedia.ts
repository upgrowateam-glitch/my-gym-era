// Joins a call's voice room (LiveKit) and gives the call screen simple
// controls: mute, speaker, hang up. Works the same on phones and in browsers;
// the differences live in callPlatform(.web).ts.

import { Platform } from 'react-native';
import { callStarted, livekitClient, prepareAudio, releaseAudio, setSpeaker as platformSpeaker } from './callPlatform';
import type { CallMedia } from './calls';

export interface CallHandlers {
  /** The other person is in the room (you can hear each other). */
  onOtherJoined: () => void;
  /** The other person dropped out (app closed, no signal). */
  onOtherLeft: () => void;
  onReconnecting: () => void;
  onReconnected: () => void;
  /** Our own connection is gone for good. */
  onDisconnected: () => void;
}

export interface CallConnection {
  setMuted: (muted: boolean) => Promise<void>;
  setSpeaker: (on: boolean) => Promise<void>;
  /** Call answered: keep it alive with the screen locked (Android). */
  markTalking: (otherName: string, speaker: boolean) => void;
  /** Safari/Chrome: start sound playback after a tap if the browser held it back. */
  unlockAudio: () => void;
  disconnect: () => Promise<void>;
}

export async function joinCall(media: CallMedia, speaker: boolean, h: CallHandlers): Promise<CallConnection> {
  await prepareAudio(speaker);
  const { Room, RoomEvent, Track } = livekitClient();
  const room = new Room({
    adaptiveStream: false,
    dynacast: false,
    audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  let closed = false;
  let speakerOn = speaker;
  const webAudio: HTMLMediaElement[] = [];

  room.on(RoomEvent.ParticipantConnected, () => h.onOtherJoined());
  room.on(RoomEvent.ParticipantDisconnected, () => { if (room.remoteParticipants.size === 0) h.onOtherLeft(); });
  room.on(RoomEvent.Reconnecting, () => h.onReconnecting());
  room.on(RoomEvent.Reconnected, () => h.onReconnected());
  room.on(RoomEvent.Disconnected, () => { if (!closed) h.onDisconnected(); });
  if (Platform.OS === 'web') {
    // Browsers play the other person's voice through a hidden <audio> element.
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== Track.Kind.Audio) return;
      const el = track.attach();
      el.style.display = 'none';
      el.volume = speakerOn ? 1 : 0.45;
      document.body.appendChild(el);
      webAudio.push(el);
    });
    room.on(RoomEvent.TrackUnsubscribed, (track) => { track.detach().forEach((el) => el.remove()); });
  }

  try {
    await room.connect(media.url, media.token, { autoSubscribe: true });
    await room.localParticipant.setMicrophoneEnabled(true);
    if (Platform.OS !== 'web') {
      // Enabling the mic on Android can snap WebRTC back to earpiece; re-apply chosen output.
      await platformSpeaker(speakerOn);
    }
  } catch (err) {
    closed = true;
    await room.disconnect().catch(() => {});
    await releaseAudio();
    throw err;
  }
  if (room.remoteParticipants.size > 0) h.onOtherJoined();

  return {
    setMuted: async (muted) => { await room.localParticipant.setMicrophoneEnabled(!muted); },
    setSpeaker: async (on) => {
      speakerOn = on;
      if (Platform.OS === 'web') {
        webAudio.forEach((el) => { el.volume = on ? 1 : 0.45; });
      }
      await platformSpeaker(on);
    },
    markTalking: (otherName, sp) => callStarted(otherName, sp),
    unlockAudio: () => { void room.startAudio().catch(() => {}); },
    disconnect: async () => {
      if (closed) return;
      closed = true;
      await room.disconnect().catch(() => {});
      webAudio.forEach((el) => el.remove());
      await releaseAudio();
    },
  };
}
