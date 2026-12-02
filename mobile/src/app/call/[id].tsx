// In-app voice call screen (ShamFit ↔ ShamFit, no phone numbers).
//   Caller:   "Calling Farhan…"  → (answered) Farhan · 0:42  [mute] [speaker] [end]
//   Receiver: "Akshaya is calling…"  [Reject] [Accept]  → Akshaya · 0:42 …
// Opened from the chat's call button, from the live "call:incoming" event
// (CallManager) or by tapping the incoming-call notification (?answer=1 when
// the notification's Answer button was used).

import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '@/lib/api';
import { homeRouteFor, useAuth } from '@/lib/auth';
import { callsApi, clockText, endedText, isCallOpen, takeCallMedia, type Call, type CallMedia } from '@/lib/calls';
import { joinCall, type CallConnection } from '@/lib/callMedia';
import { callsSupported, ensureMicPermission } from '@/lib/callPlatform';
import { playTone, stopTone } from '@/lib/callSounds';
import { dismissCallNotifications } from '@/lib/pushNotifications';
import { subscribeChatEvent } from '@/lib/socket';
import { Avatar } from '@/components/ui/UI';
import { SUPER as p } from '@/theme/palettes';

const GREEN = '#22C55E';
const RED = '#EF4444';
const OTHER_GONE_MS = 20_000;   // other person dropped out this long → end the call
const HEARTBEAT_MS = 20_000;
const CLOSE_AFTER_MS = 2500;    // show "Call ended" briefly, then close

export default function CallScreen() {
  const { id, answer } = useLocalSearchParams<{ id: string; answer?: string }>();
  const { user, masqueradeRole } = useAuth();
  const [call, setCall] = useState<Call | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [otherHere, setOtherHere] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(Platform.OS === 'web');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const conn = useRef<CallConnection | null>(null);
  const connecting = useRef(false);
  const callRef = useRef<Call | null>(null);
  const finished = useRef(false);
  const speakerRef = useRef(speaker);
  const rejoins = useRef(0);
  const otherGoneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoAnswered = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectRef = useRef<() => void>(() => {});
  const supported = callsSupported();

  const apply = useCallback((c: Call) => {
    if (c.id !== id) return;
    // Never go back from a finished call to an open one (late / out-of-order updates).
    if (callRef.current && !isCallOpen(callRef.current) && isCallOpen(c)) return;
    callRef.current = c;
    setCall(c);
  }, [id]);

  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else if (user) router.replace(homeRouteFor(user, masqueradeRole));
  }, [user, masqueradeRole]);

  // ── Load the call and follow its changes ──────────────────────────────────
  useEffect(() => {
    let alive = true;
    callsApi.get(id).then((c) => { if (alive) apply(c); })
      .catch((e) => { if (alive) setError(e instanceof ApiError ? e.message : 'Could not load the call.'); });
    const offUpdate = subscribeChatEvent('call:update', ({ call: c }) => apply(c));
    const offIncoming = subscribeChatEvent('call:incoming', ({ call: c }) => apply(c));
    // Backup if the live connection drops for a moment.
    const poll = setInterval(() => {
      const c = callRef.current;
      if (!c || isCallOpen(c)) callsApi.get(id).then((x) => { if (alive) apply(x); }).catch(() => {});
    }, 4000);
    return () => { alive = false; offUpdate(); offIncoming(); clearInterval(poll); };
  }, [id, apply]);

  // ── Voice connection ──────────────────────────────────────────────────────
  const endCall = useCallback(async (reason: 'hangup' | 'failed' = 'hangup') => {
    try {
      apply(await callsApi.end(id, reason));
    } catch {
      const c = await callsApi.get(id).catch(() => null);
      if (c) apply(c);
    }
  }, [id, apply]);

  const connect = useCallback(async (media?: CallMedia) => {
    if (conn.current || connecting.current || finished.current) return;
    connecting.current = true;
    try {
      if (!(await ensureMicPermission())) {
        setError('ShamFit needs the microphone for calls. Allow it in your phone settings and try again.');
        await endCall('failed');
        return;
      }
      const m = media ?? takeCallMedia(id) ?? (await callsApi.join(id)).media;
      const c = await joinCall(m, speakerRef.current, {
        onOtherJoined: () => {
          setOtherHere(true);
          if (otherGoneTimer.current) clearTimeout(otherGoneTimer.current);
          otherGoneTimer.current = null;
        },
        onOtherLeft: () => {
          setOtherHere(false);
          if (callRef.current?.status !== 'active') return;
          if (otherGoneTimer.current) clearTimeout(otherGoneTimer.current);
          otherGoneTimer.current = setTimeout(() => {
            if (callRef.current?.status === 'active') void endCall();
          }, OTHER_GONE_MS);
        },
        onReconnecting: () => setReconnecting(true),
        onReconnected: () => setReconnecting(false),
        onDisconnected: () => {
          conn.current = null;
          setJoined(false);
          setReconnecting(false);
          if (finished.current) return;
          // Lost our own connection: try to get back in, else end the call.
          void callsApi.get(id).then((c) => {
            apply(c);
            if (!isCallOpen(c)) return;
            if (rejoins.current < 2) { rejoins.current += 1; reconnectRef.current(); } else void endCall('failed');
          }).catch(() => {});
        },
      });
      if (finished.current) { await c.disconnect(); return; }
      conn.current = c;
      setJoined(true);
    } catch (e) {
      if (finished.current) return;
      if (e instanceof ApiError && e.code === 'call_over') {
        const c = (e.details as { call?: Call } | undefined)?.call;
        if (c) apply(c);
        return;
      }
      const cur = callRef.current;
      // The caller's early join (while it still rings) failed: keep ringing and
      // try again once it's answered — a slow network shouldn't cut the call off.
      if (cur?.status === 'ringing') return;
      if (cur?.status === 'active' && rejoins.current < 2) {
        rejoins.current += 1;
        setTimeout(() => reconnectRef.current(), 1000);
        return;
      }
      setError('Could not connect the call. Check your internet and try again.');
      await endCall('failed');
    } finally {
      connecting.current = false;
    }
  }, [id, apply, endCall]);
  useEffect(() => { reconnectRef.current = () => { void connect(); }; }, [connect]);

  // ── React to the call's status ────────────────────────────────────────────
  const status = call?.status;
  const me = call?.me;
  useEffect(() => {
    if (!status || !supported) return;
    if (status === 'ringing') {
      void playTone(me === 'callee' ? 'ringtone' : 'ringback');
      if (me === 'caller') reconnectRef.current(); // join early so it connects the moment they answer
    } else {
      stopTone();
    }
    if (status === 'active' && !conn.current && !connecting.current) reconnectRef.current(); // e.g. app reopened mid-call
    if (status && !isCallOpen({ status })) {
      if (finished.current) return;
      finished.current = true;
      stopTone();
      if (otherGoneTimer.current) clearTimeout(otherGoneTimer.current);
      void conn.current?.disconnect();
      conn.current = null;
      void dismissCallNotifications(id);
      closeTimer.current = setTimeout(close, CLOSE_AFTER_MS);
    }
  }, [status, me, supported, close, id]);

  // Answered and connected: keep it alive with the screen locked; tell the server we're still here.
  useEffect(() => {
    if (status !== 'active' || !joined) return;
    conn.current?.markTalking(call?.otherName ?? 'ShamFit', speakerRef.current);
    const hb = setInterval(() => { void callsApi.heartbeat(id).then(apply).catch(() => {}); }, HEARTBEAT_MS);
    return () => clearInterval(hb);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, joined, id]);

  // Clock while talking.
  useEffect(() => {
    if (status !== 'active') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [status]);

  // Leaving the screen while a call is open ends it; always stop sounds.
  useEffect(() => () => {
    stopTone();
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (otherGoneTimer.current) clearTimeout(otherGoneTimer.current);
    void conn.current?.disconnect();
    const c = callRef.current;
    if (c && isCallOpen(c) && !finished.current) {
      if (c.status === 'ringing' && c.me === 'callee') void callsApi.decline(c.id).catch(() => {});
      else void callsApi.end(c.id).catch(() => {});
    }
  }, []);

  // Android back button: use the on-screen buttons while the call is open.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => !!callRef.current && isCallOpen(callRef.current));
    return () => sub.remove();
  }, []);

  // ── Buttons ───────────────────────────────────────────────────────────────
  const accept = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    stopTone();
    try {
      if (!(await ensureMicPermission())) {
        setError('ShamFit needs the microphone for calls. Allow it in your phone settings and try again.');
        apply(await callsApi.decline(id));
        return;
      }
      connecting.current = true; // so the status change below doesn't start a second connection
      const r = await callsApi.accept(id);
      apply(r.call);
      connecting.current = false;
      await connect(r.media);
    } catch (e) {
      connecting.current = false;
      if (e instanceof ApiError && e.code === 'call_over') {
        const c = (e.details as { call?: Call } | undefined)?.call;
        if (c) apply(c);
      } else {
        setError(e instanceof ApiError ? e.message : 'Could not answer. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }, [busy, id, apply, connect]);

  const decline = useCallback(async () => {
    stopTone();
    try { apply(await callsApi.decline(id)); } catch { /* the poll will catch up */ }
  }, [id, apply]);

  const hangUp = useCallback(() => {
    stopTone();
    void conn.current?.disconnect();
    conn.current = null;
    void endCall();
  }, [endCall]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    void conn.current?.setMuted(next);
  }, [muted]);

  const toggleSpeaker = useCallback(() => {
    const next = !speaker;
    setSpeaker(next);
    speakerRef.current = next;
    void conn.current?.setSpeaker(next);
  }, [speaker]);

  // Notification "Answer" button → answer straight away.
  useEffect(() => {
    if (answer === '1' && call?.status === 'ringing' && call.me === 'callee' && !autoAnswered.current && supported) {
      autoAnswered.current = true;
      void accept();
    }
  }, [answer, call, accept, supported]);

  // ── Screen ────────────────────────────────────────────────────────────────
  const name = call?.otherName ?? '';
  const open = call ? isCallOpen(call) : true;
  let headline = '';
  let sub = '';
  if (!supported) {
    headline = 'Update ShamFit to use calls';
    sub = 'Calls need the newest version of the app. Please install it and try again.';
  } else if (!call) {
    headline = error ? 'Call unavailable' : 'Connecting…';
    sub = error ?? '';
  } else if (call.status === 'ringing') {
    headline = call.me === 'caller' ? `Calling ${name}…` : `${name} is calling…`;
    sub = call.me === 'caller' ? (joined ? 'Ringing' : 'Connecting…') : 'ShamFit voice call';
  } else if (call.status === 'active') {
    headline = name;
    sub = reconnecting ? 'Reconnecting…' : !joined || !otherHere ? 'Connecting…'
      : clockText((now - new Date(call.answeredAt ?? call.createdAt).getTime()) / 1000);
  } else {
    headline = name;
    sub = endedText(call);
  }

  const incoming = supported && call?.status === 'ringing' && call.me === 'callee';
  const talking = supported && call && open && !incoming;
  const { width, height } = useWindowDimensions();
  const compact = height < 680 || width < 360;

  return (
    <View style={{ flex: 1, width: '100%', backgroundColor: '#0B0C0E' }} onTouchStart={() => conn.current?.unlockAudio()}>
      <Stack.Screen options={{ headerShown: false, presentation: 'fullScreenModal', gestureEnabled: false, animation: 'fade' }} />
      <LinearGradient colors={['#2A2418', '#121212', '#0B0C0E']} style={{ position: 'absolute', inset: 0 }} />
      <SafeAreaView style={{
        flex: 1, width: '100%', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: compact ? 16 : 24, paddingVertical: compact ? 16 : 28,
      }}>
        <View style={{ alignItems: 'center', gap: 6, marginTop: compact ? 8 : 24, width: '100%', maxWidth: 420, flexShrink: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, flexWrap: 'wrap' }}>
            <Ionicons name="lock-closed" size={11} color={p.textSecondary} />
            <Text style={{ color: p.textSecondary, fontSize: 13, fontWeight: '700', letterSpacing: 1.5, textAlign: 'center' }}>
              SHAMFIT VOICE CALL
            </Text>
          </View>
          <View style={{
            marginTop: compact ? 14 : 28, marginBottom: compact ? 10 : 18, padding: compact ? 8 : 10, borderRadius: 80, borderWidth: 2,
            borderColor: call?.status === 'ringing' ? p.accent + '88' : 'transparent',
          }}>
            <Avatar p={p} name={name || '?'} size={compact ? 84 : 116} />
          </View>
          <Text
            style={{ color: p.text, fontSize: compact ? 22 : 26, fontWeight: '800', textAlign: 'center', width: '100%', paddingHorizontal: 8 }}
            numberOfLines={2}
            adjustsFontSizeToFit
          >
            {headline}
          </Text>
          {sub ? <Text style={{ color: call && !open && call.status !== 'ended' ? '#FCA5A5' : p.textSecondary, fontSize: compact ? 14.5 : 16, textAlign: 'center', paddingHorizontal: 8 }}>{sub}</Text> : null}
          {error && call ? <Text style={{ color: '#FCA5A5', fontSize: 13.5, textAlign: 'center', marginTop: 8, paddingHorizontal: 8 }}>{error}</Text> : null}
        </View>

        <View style={{ width: '100%', maxWidth: 420, gap: compact ? 18 : 26, marginBottom: 8 }}>
          {talking && (
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: compact ? 20 : 28 }}>
              <RoundButton icon={muted ? 'mic-off' : 'mic'} label={muted ? 'Unmute' : 'Mute'} on={muted} onPress={toggleMute} />
              {Platform.OS !== 'web' && (
                <RoundButton icon={speaker ? 'volume-high' : 'volume-low'} label="Speaker" on={speaker} onPress={toggleSpeaker} />
              )}
            </View>
          )}

          {incoming ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-around', width: '100%', gap: 16 }}>
              <BigButton color={RED} icon="call" rotate label="Reject" onPress={decline} />
              <BigButton color={GREEN} icon="call" label={busy ? 'Answering…' : 'Accept'} onPress={accept} />
            </View>
          ) : talking ? (
            <View style={{ alignItems: 'center' }}>
              <BigButton color={RED} icon="call" rotate label="End" onPress={hangUp} />
            </View>
          ) : (!call || !open || !supported) && (error || !supported) ? (
            <View style={{ alignItems: 'center' }}>
              <Pressable onPress={close} style={{ paddingHorizontal: 28, paddingVertical: 12, borderRadius: 999, backgroundColor: p.elevated }}>
                <Text style={{ color: p.text, fontWeight: '800' }}>Close</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </SafeAreaView>
    </View>
  );
}

function BigButton({ color, icon, label, onPress, rotate }: {
  color: string; icon: 'call'; label: string; onPress: () => void; rotate?: boolean;
}) {
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
        style={({ pressed }) => ({ width: 72, height: 72, borderRadius: 36, backgroundColor: color, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}>
        <Ionicons name={icon} size={32} color="#fff" style={rotate ? { transform: [{ rotate: '135deg' }] } : undefined} />
      </Pressable>
      <Text style={{ color: p.text, fontSize: 13.5, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

function RoundButton({ icon, label, on, onPress }: {
  icon: 'mic' | 'mic-off' | 'volume-high' | 'volume-low'; label: string; on: boolean; onPress: () => void;
}) {
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <Pressable onPress={onPress} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={label}
        style={({ pressed }) => ({ width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center',
          backgroundColor: on ? '#F4F4F5' : 'rgba(255,255,255,0.12)', opacity: pressed ? 0.8 : 1 })}>
        <Ionicons name={icon} size={26} color={on ? '#111' : '#fff'} />
      </Pressable>
      <Text style={{ color: p.textSecondary, fontSize: 12.5, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}
