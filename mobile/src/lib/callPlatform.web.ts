// Browser (Safari / Chrome) side of in-app calls: the browser's own WebRTC.

import * as LivekitClient from 'livekit-client';

export function callsSupported() {
  return typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

export function livekitClient(): typeof import('livekit-client') {
  return LivekitClient;
}

export async function prepareAudio(_speaker: boolean) {}
export async function setSpeaker(_on: boolean) {} // browsers choose the output themselves
export function callStarted(_otherName: string, _speaker: boolean) {}
export async function releaseAudio() {}

/** The browser asks for the microphone (Safari: "Allow ShamFit to use your microphone?"). */
export async function ensureMicPermission(): Promise<boolean> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    return true;
  } catch {
    return false;
  }
}
