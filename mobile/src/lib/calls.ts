// In-app voice calls (ShamFit ↔ ShamFit). No phone numbers: each side only
// sees the other person's name. The server decides who rings (a user rings
// their coach; the coach / admins ring the user) and keeps the call history.

import { api } from './api';

export type CallStatus = 'ringing' | 'active' | 'ended' | 'declined' | 'missed' | 'canceled' | 'busy' | 'failed';

export interface Call {
  id: string;
  clientId: string;
  callerId: string | null;
  callerName: string;
  calleeId: string | null;
  calleeName: string;
  status: CallStatus;
  createdAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  endedBy: string | null;
  ringSeconds: number;
  /** Am I the one calling or the one being called? */
  me: 'caller' | 'callee' | null;
  otherName: string | null;
}

/** A one-time pass to join this call's voice room. */
export interface CallMedia { url: string; token: string; room: string }

export const isCallOpen = (c: Pick<Call, 'status'>) => c.status === 'ringing' || c.status === 'active';

export const callsApi = {
  /** Start a call in a chat ("me" for a user's own chat with their coach). */
  start: (clientId: string) => api.post<{ call: Call; media: CallMedia | null }>(`/api/chats/${clientId}/calls`, {}),
  history: (clientId: string) => api.get<{ calls: Call[] }>(`/api/chats/${clientId}/calls`).then((r) => r.calls),
  get: (id: string) => api.get<{ call: Call }>(`/api/calls/${id}`).then((r) => r.call),
  current: () => api.get<{ call: Call | null }>('/api/calls/current').then((r) => r.call),
  accept: (id: string) => api.post<{ call: Call; media: CallMedia }>(`/api/calls/${id}/accept`),
  decline: (id: string) => api.post<{ call: Call }>(`/api/calls/${id}/decline`).then((r) => r.call),
  end: (id: string, reason: 'hangup' | 'failed' = 'hangup') => api.post<{ call: Call }>(`/api/calls/${id}/end`, { reason }).then((r) => r.call),
  join: (id: string) => api.post<{ call: Call; media: CallMedia }>(`/api/calls/${id}/join`),
  heartbeat: (id: string) => api.post<{ call: Call }>(`/api/calls/${id}/heartbeat`).then((r) => r.call),
};

// The caller gets the voice-room pass when starting the call; the call screen
// picks it up from here (so it doesn't have to ask the server again).
const pendingMedia = new Map<string, CallMedia>();
export function stashCallMedia(callId: string, media: CallMedia) { pendingMedia.set(callId, media); }
export function takeCallMedia(callId: string) {
  const m = pendingMedia.get(callId) ?? null;
  pendingMedia.delete(callId);
  return m;
}

/** "0:42", "4:12", "1:02:03" */
export function clockText(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** What the screen says when a call is over. */
export function endedText(call: Call): string {
  switch (call.status) {
    case 'ended': return call.durationSeconds ? `Call ended · ${clockText(call.durationSeconds)}` : 'Call ended';
    case 'declined': return call.me === 'caller' ? `${call.otherName ?? 'They'} declined the call` : 'Call declined';
    case 'missed': return call.me === 'caller' ? 'No answer' : 'Missed call';
    case 'canceled': return call.me === 'caller' ? 'Call cancelled' : 'Missed call';
    case 'busy': return `${call.otherName ?? 'They'} is on another call`;
    case 'failed': return 'Could not connect. Check your internet and try again.';
    default: return '';
  }
}
