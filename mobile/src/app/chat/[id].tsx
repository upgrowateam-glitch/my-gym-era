// Phase 9: Trainer ↔ assigned User chat (general, workout doubts, diet doubts)
// and bidirectional coaching Feedback & History, with real-time Socket.IO
// "Typing..." indicator, offline persistence/sync, and WhatsApp status ticks.
// Route: /chat/me (User) or /chat/<clientId> (assigned Trainer / Admin / Super Admin).

import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AppState, Keyboard, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, TextInput, View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import {
  getRecordingPermissionsAsync, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@/lib/api';
import { homeRouteFor, useAuth } from '@/lib/auth';
import {
  CHAT_TOPICS, chatApi, EDIT_WINDOW_MS, enqueueOutbox, flushOutbox, loadOutbox, messageStatus, queuedToChatMessage,
  uploadChatAudio, uploadChatImage, type ChatMessage, type ChatTopic, type MessageStatus,
} from '@/lib/chat';
import { emitTyping, subscribeChatEvent } from '@/lib/socket';
import { confirm } from '@/lib/confirm';
import { FeedbackPanel } from '@/components/chat/FeedbackPanel';
import { VoiceMessageBubble } from '@/components/chat/VoiceMessageBubble';
import { MessageActionsSheet } from '@/components/chat/MessageActionsSheet';
import { ChatOptionsSheet } from '@/components/chat/ChatOptionsSheet';
import { ImageCropSendModal, WebCameraModal } from '@/components/chat/PhotoCaptureModal';
import type { PickedFile } from '@/lib/upload';
import { RequireRole } from '@/components/RequireRole';
import { Avatar, Chips, KEYBOARD_DISMISS_MODE, Notice } from '@/components/ui/UI';
import { Loading } from '@/components/staff/DashboardUI';
import { SUPER as p } from '@/theme/palettes';

const TOPIC_COLORS: Record<ChatTopic, string> = {
  general: '#9CA3AF',
  workout: '#C9A66B',
  diet: '#4ADE80',
};

const BLUE_TICK = '#34B7F1';
const GREY_TICK = '#9CA3AF';
const TYPING_GREEN = '#4ADE80';

function calcAndroidKbPad(closedH: number, curH: number, kbH: number, bottomInset: number): number {
  const shrink = Math.max(0, closedH - curH);
  // On Android edge-to-edge, endCoordinates.height omits the bottom nav-bar inset (bottomInset);
  // on adjustResize devices (shrink > 40), subtract the OS resize to avoid double-padding.
  return shrink > 40 ? Math.max(0, kbH - shrink - bottomInset) : kbH + bottomInset + 4;
}

function MessageTicks({ status }: { status: MessageStatus }) {
  if (status === 'pending') return <Ionicons name="time-outline" size={13} color={GREY_TICK} />;
  if (status === 'sent') return <Ionicons name="checkmark" size={14} color={GREY_TICK} />;
  if (status === 'delivered') return <Ionicons name="checkmark-done" size={14} color={GREY_TICK} />;
  return <Ionicons name="checkmark-done" size={14} color={BLUE_TICK} />;
}

/** Photos that can be picked and sent at once from the gallery. */
const MAX_PHOTOS_AT_ONCE = 10;

export default function ChatRoute() {
  return (
    <RequireRole roles={['client', 'trainer', 'admin', 'super_admin']}>
      <ChatPage />
    </RequireRole>
  );
}

function ChatPage() {
  const params = useLocalSearchParams<{ id: string; topic?: string; tab?: string }>();
  const id = params.id || 'me';
  const initialTopic: ChatTopic = params.topic === 'workout' || params.topic === 'diet' ? params.topic : 'general';
  const initialTab = params.tab === 'feedback' ? 'feedback' : 'chat';

  return <ChatScreen key={id} id={id} initialTopic={initialTopic} initialTab={initialTab} />;
}

function ChatScreen({ id, initialTopic, initialTab }: {
  id: string; initialTopic: ChatTopic; initialTab: 'chat' | 'feedback';
}) {
  const { user, masqueradeRole } = useAuth();
  const isClient = user?.role === 'client';
  const targetUserId = isClient ? 'me' : id;
  const resolvedClientId = isClient ? (user?.uid ?? '') : id;

  const tab = initialTab;
  const [filterTopic, setFilterTopic] = useState<'all' | ChatTopic>('all');
  const [composeTopic, setComposeTopic] = useState<ChatTopic>(initialTopic);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [topicPickerOpen, setTopicPickerOpen] = useState(false);
  const [chatName, setChatName] = useState('');
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState('');
  // Long-press menu (own messages) and the message being edited.
  const [actionFor, setActionFor] = useState<{ message: ChatMessage; canEdit: boolean } | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const lastTap = useRef<{ id: string; at: number } | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [webInputHeight, setWebInputHeight] = useState(36);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [webCamOpen, setWebCamOpen] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<{ file: PickedFile; source: 'camera' | 'library' } | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 250);
  const [otherOnline, setOtherOnline] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);

  const insets = useSafeAreaInsets();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  // Open at the newest message (bottom), like WhatsApp; keep following new
  // messages only while the person is at the bottom (not while reading older ones).
  const atBottom = useRef(true);
  const toBottom = useCallback(() => { scroller.current?.scrollToEnd({ animated: false }); }, []);
  const hasMessages = messages !== null;
  useEffect(() => {
    if (!hasMessages) return;
    atBottom.current = true;
    // Again after photos / voice notes / layout settle.
    const timers = [0, 120, 350, 800].map((ms) => setTimeout(() => { if (atBottom.current) toBottom(); }, ms));
    return () => timers.forEach(clearTimeout);
  }, [hasMessages, toBottom]);
  const closedHeightRef = useRef(0);
  const curHeightRef = useRef(0);
  const kbHeightRef = useRef(0);
  const kbOpenRef = useRef(false);
  const flushingRef = useRef(false);
  const lastTypingEmitRef = useRef(0);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [kbOpen, setKbOpen] = useState(false);
  const [androidKbPad, setAndroidKbPad] = useState(0);
  const msgTouchRef = useRef({ x: 0, y: 0 });

  const stopTypingNow = useCallback(() => {
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (lastTypingEmitRef.current > 0 && resolvedClientId) {
      lastTypingEmitRef.current = 0;
      emitTyping(resolvedClientId, false);
    }
  }, [resolvedClientId]);

  useEffect(() => () => stopTypingNow(), [stopTypingNow]);

  // Recover a camera photo if Android destroyed MainActivity while the system camera was open.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    ImagePicker.getPendingResultAsync()
      .then((res) => {
        if (res && 'canceled' in res && !res.canceled && res.assets?.[0]) {
          setPendingPhoto({ file: res.assets[0], source: 'camera' });
        }
      })
      .catch(() => {});
  }, []);

  const handleTextChange = (next: string) => {
    setText(next);
    if (Platform.OS === 'web' && !next) setWebInputHeight(36);
    if (!resolvedClientId || tab !== 'chat') return;
    if (!next.trim()) {
      stopTypingNow();
      return;
    }
    const now = Date.now();
    if (now - lastTypingEmitRef.current > 1500) {
      lastTypingEmitRef.current = now;
      emitTyping(resolvedClientId, true);
    }
    if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
    typingStopTimerRef.current = setTimeout(() => {
      lastTypingEmitRef.current = 0;
      typingStopTimerRef.current = null;
      emitTyping(resolvedClientId, false);
    }, 2500);
  };

  useEffect(() => {
    const syncAndroidPad = () => {
      if (Platform.OS !== 'android' || !kbOpenRef.current) return;
      setAndroidKbPad(calcAndroidKbPad(closedHeightRef.current, curHeightRef.current, kbHeightRef.current, insets.bottom));
    };
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = Keyboard.addListener(showEvent, (e) => {
      kbOpenRef.current = true;
      kbHeightRef.current = e.endCoordinates.height;
      setKbOpen(true);
      syncAndroidPad();
      requestAnimationFrame(() => scroller.current?.scrollToEnd({ animated: true }));
    });
    const onHide = Keyboard.addListener(hideEvent, () => {
      kbOpenRef.current = false;
      kbHeightRef.current = 0;
      setKbOpen(false);
      setAndroidKbPad(0);
    });
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, [insets.bottom]);

  // Real-time sync, catch-up on reconnect, typing indicator, delivery & read receipts.
  useEffect(() => {
    let cancelled = false;
    const uid = user?.uid ?? '';
    const topicFilter = filterTopic === 'all' ? undefined : filterTopic;

    const syncFromServer = async () => {
      try {
        if (uid && !flushingRef.current) {
          flushingRef.current = true;
          try { await flushOutbox(uid, targetUserId); } finally { flushingRef.current = false; }
        }
        const [thread, msgs, queued] = await Promise.all([
          chatApi.get(targetUserId),
          chatApi.messages(targetUserId, topicFilter),
          uid ? loadOutbox(uid) : Promise.resolve([]),
        ]);
        if (cancelled) return;
        setChatName(thread.clientName);
        setOtherOnline(Boolean(thread.otherOnline));
        const pendingHere = queued
          .filter((q) => q.targetUserId === targetUserId && (!topicFilter || q.topic === topicFilter))
          .map(queuedToChatMessage);
        // Backend returns newest first; show oldest at top, newest at bottom, plus any offline queued messages.
        setMessages([...[...msgs].reverse(), ...pendingHere]);
        const hasUnread = isClient ? thread.unreadClientCount > 0 : thread.unreadAdminCount > 0;
        if (tab === 'chat' && hasUnread) void chatApi.markRead(targetUserId);
        setError(null);
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 0 && uid) {
          const queued = await loadOutbox(uid);
          const pendingHere = queued
            .filter((q) => q.targetUserId === targetUserId && (!topicFilter || q.topic === topicFilter))
            .map(queuedToChatMessage);
          setMessages((cur) => {
            const existing = (cur ?? []).filter((m) => m.status !== 'pending');
            return [...existing, ...pendingHere];
          });
        } else {
          setError(e instanceof ApiError ? e.message : 'Could not open this chat.');
        }
      }
    };

    const t = setTimeout(() => { void syncFromServer(); }, 0);

    const unsubConn = subscribeChatEvent('connect', () => {
      void syncFromServer();
    });

    const unsubNew = subscribeChatEvent('message:new', ({ clientId, message }) => {
      if (clientId !== resolvedClientId) return;
      if (message.senderId !== uid) setOtherTyping(false);
      if (topicFilter && message.topic !== topicFilter) return;
      setMessages((cur) => {
        const list = cur ?? [];
        if (list.some((x) => x.id === message.id)) return list;
        return [...list, message];
      });
      requestAnimationFrame(() => scroller.current?.scrollToEnd({ animated: true }));
      const fromOther = isClient ? message.senderRole !== 'client' : message.senderRole === 'client';
      if (tab === 'chat' && fromOther) {
        void chatApi.markRead(targetUserId).catch(() => {});
      }
    });

    const unsubUpdated = subscribeChatEvent('message:updated', ({ clientId, message }) => {
      if (clientId !== resolvedClientId) return;
      setMessages((cur) => cur?.map((m) => (m.id === message.id ? { ...m, ...message } : m)) ?? null);
    });
    const unsubDeleted = subscribeChatEvent('message:deleted', ({ clientId, messageId }) => {
      if (clientId !== resolvedClientId) return;
      setMessages((cur) => cur?.filter((m) => m.id !== messageId) ?? null);
      setEditing((e) => (e?.id === messageId ? null : e));
    });

    const unsubDelivered = subscribeChatEvent('messages:delivered', ({ clientId, messageIds, deliveredAt }) => {
      if (clientId !== resolvedClientId) return;
      const ids = new Set(messageIds);
      setMessages((cur) => cur?.map((m) => (
        ids.has(m.id)
          ? { ...m, deliveredAt, status: m.isRead ? 'read' : 'delivered' }
          : m
      )) ?? null);
    });

    const unsubRead = subscribeChatEvent('messages:read', ({ clientId, messageIds, readAt }) => {
      if (clientId !== resolvedClientId) return;
      const ids = new Set(messageIds);
      setMessages((cur) => cur?.map((m) => (
        ids.has(m.id)
          ? { ...m, isRead: true, readAt, deliveredAt: m.deliveredAt ?? readAt, status: 'read' }
          : m
      )) ?? null);
    });

    const unsubTyping = subscribeChatEvent('typing:update', (ev) => {
      if (ev.clientId !== resolvedClientId || ev.userId === uid) return;
      setOtherTyping(ev.isTyping);
      if (ev.isTyping) requestAnimationFrame(() => scroller.current?.scrollToEnd({ animated: true }));
    });

    const unsubPresence = subscribeChatEvent('presence:update', (ev) => {
      if (ev.clientId !== resolvedClientId || ev.userId === uid) return;
      setOtherOnline(ev.online);
    });

    // Re-sync immediately when returning to the app or tab after leaving it.
    const appSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void syncFromServer();
    });
    let removeVis: (() => void) | undefined;
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const onVis = () => {
        if (document.visibilityState === 'visible') void syncFromServer();
      };
      document.addEventListener('visibilitychange', onVis);
      removeVis = () => document.removeEventListener('visibilitychange', onVis);
    }

    // Fallback periodic sync in case a Socket.IO frame was missed on spotty mobile networks.
    const poll = tab === 'chat' ? setInterval(() => { void syncFromServer(); }, 15000) : null;

    return () => {
      cancelled = true;
      clearTimeout(t);
      if (poll) clearInterval(poll);
      appSub.remove();
      removeVis?.();
      unsubConn();
      unsubNew();
      unsubDelivered(); unsubUpdated(); unsubDeleted();
      unsubRead();
      unsubTyping();
      unsubPresence();
    };
  }, [targetUserId, resolvedClientId, filterTopic, isClient, tab, user?.uid]);

  // Double-tap any message → 👍 (again → remove). Instant on screen, then saved.
  async function toggleThumb(m: ChatMessage) {
    if (!user || m.callId || messageStatus(m) === 'pending') return;
    const mineReaction = m.reactions?.find((r) => r.userId === user.uid);
    const next = mineReaction?.emoji === '👍' ? null : '👍';
    const others = (m.reactions ?? []).filter((r) => r.userId !== user.uid);
    const optimistic = next ? [...others, { userId: user.uid, emoji: next }] : others;
    setMessages((cur) => cur?.map((x) => (x.id === m.id ? { ...x, reactions: optimistic } : x)) ?? null);
    try {
      const updated = await chatApi.react(targetUserId, m.id, next);
      setMessages((cur) => cur?.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)) ?? null);
    } catch (e) {
      setMessages((cur) => cur?.map((x) => (x.id === m.id ? { ...x, reactions: m.reactions } : x)) ?? null);
      setError(e instanceof ApiError ? e.message : 'Could not react. Please try again.');
    }
  }

  const onBubblePress = useCallback((m: ChatMessage) => {
    const now = Date.now();
    if (lastTap.current && lastTap.current.id === m.id && now - lastTap.current.at < 320) {
      lastTap.current = null;
      void toggleThumb(m);
    } else {
      lastTap.current = { id: m.id, at: now };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, targetUserId]);

  // Long-press on my message: Edit only for text messages within 15 minutes.
  const openActions = useCallback((m: ChatMessage) => {
    const textOnly = !!m.text && !m.imageUrl && !m.audioUrl;
    setActionFor({ message: m, canEdit: textOnly && Date.now() - new Date(m.timestamp).getTime() < EDIT_WINDOW_MS });
  }, []);

  async function unsendMessage(m: ChatMessage) {
    const ok = await confirm('Unsend message?', 'It will be removed for everyone in this chat.', 'Unsend', { tone: 'danger', icon: 'arrow-undo-outline' });
    if (!ok) return;
    try {
      await chatApi.unsend(targetUserId, m.id);
      setMessages((cur) => cur?.filter((x) => x.id !== m.id) ?? null);
      if (editing?.id === m.id) { setEditing(null); setText(''); }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not unsend the message.');
    }
  }

  async function clearChat() {
    const ok = await confirm('Clear this chat?',
      'All messages will be removed from your screen only. The other person will still see them.',
      'Clear chat', { tone: 'danger', icon: 'trash-outline' });
    if (!ok) return;
    try {
      await chatApi.clear(targetUserId);
      setMessages([]);
      setEditing(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not clear the chat.');
    }
  }

  function startEdit(m: ChatMessage) {
    setEditing(m);
    setText(m.text);
  }

  const appendSentMessage = useCallback((msg: ChatMessage) => {
    if (filterTopic === 'all' || filterTopic === composeTopic) {
      setMessages((cur) => {
        const list = cur ?? [];
        return list.some((m) => m.id === msg.id) ? list : [...list, msg];
      });
      requestAnimationFrame(() => scroller.current?.scrollToEnd({ animated: true }));
    } else {
      setFilterTopic('all');
    }
  }, [filterTopic, composeTopic]);

  async function sendText() {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    if (editing) {
      setSending(true);
      setError(null);
      try {
        const updated = await chatApi.edit(targetUserId, editing.id, trimmed);
        setMessages((cur) => cur?.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)) ?? null);
        setEditing(null);
        setText('');
        setWebInputHeight(36);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not edit the message.');
      } finally {
        setSending(false);
      }
      return;
    }
    stopTypingNow();
    setSending(true);
    setError(null);
    try {
      const r = await chatApi.send(targetUserId, { text: trimmed, topic: composeTopic });
      setText('');
      setWebInputHeight(36);
      appendSentMessage(r.message);
    } catch (e) {
      if (e instanceof ApiError && e.status === 0 && user) {
        const queuedItem = {
          localId: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          targetUserId,
          topic: composeTopic,
          text: trimmed,
          imageUrl: null,
          timestamp: new Date().toISOString(),
          senderId: user.uid,
          senderRole: (user.role === 'super_admin' ? 'admin' : user.role) as 'client' | 'trainer' | 'admin',
        };
        await enqueueOutbox(user.uid, queuedItem);
        setText('');
        appendSentMessage(queuedToChatMessage(queuedItem));
      } else {
        setError(e instanceof ApiError ? e.message : 'Could not send message.');
      }
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    if (!recording) return;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      setRecordElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);
    return () => clearInterval(timer);
  }, [recording]);

  async function launchPickerFor(source: 'library' | 'camera') {
    setError(null);
    try {
      if (source === 'camera' && Platform.OS !== 'web') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          const openSettings = await confirm(
            'Camera needed',
            'Allow ShamFit to use the camera to take and share photos.',
            'Open Settings',
            { icon: 'camera-outline' },
          );
          if (openSettings) void Linking.openSettings();
          return;
        }
      }
      const picked = source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], allowsEditing: true, quality: 0.8 })
        // Gallery: pick one photo (then preview / crop / caption) or several at once.
        : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'], quality: 0.8, allowsMultipleSelection: true, selectionLimit: MAX_PHOTOS_AT_ONCE, orderedSelection: true,
        });
      if (picked.canceled || !picked.assets?.[0]) return;
      if (picked.assets.length > 1) {
        await sendSeveralPhotos(picked.assets.slice(0, MAX_PHOTOS_AT_ONCE));
        return;
      }
      setPendingPhoto({ file: picked.assets[0], source });
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not open camera or photo picker.');
    }
  }

  // Several photos picked at once: each is sent as its own photo message
  // (any typed text goes with the first one), like WhatsApp.
  async function sendSeveralPhotos(files: PickedFile[]) {
    const ok = await confirm(`Send ${files.length} photos?`, 'Each photo is sent as its own message.', 'Send', { icon: 'images-outline' });
    if (!ok) return;
    stopTypingNow();
    setUploading(true);
    setError(null);
    let caption = text.trim();
    let sent = 0;
    try {
      for (const file of files) {
        const imageUrl = await uploadChatImage(file);
        const r = await chatApi.send(targetUserId, { text: caption || undefined, imageUrl, topic: composeTopic });
        appendSentMessage(r.message);
        caption = '';
        sent += 1;
      }
      setText('');
      setWebInputHeight(36);
    } catch (e) {
      const why = e instanceof ApiError || e instanceof Error ? e.message : 'Please try again.';
      setError(sent ? `Sent ${sent} of ${files.length} photos. ${why}` : `Could not send the photos. ${why}`);
    } finally {
      setUploading(false);
    }
  }

  async function sendImage(source: 'library' | 'camera' = 'library') {
    if (uploading || sending || recording) return;
    if (
      source === 'camera'
      && Platform.OS === 'web'
      && typeof navigator !== 'undefined'
      && typeof navigator.mediaDevices?.getUserMedia === 'function'
    ) {
      setError(null);
      setWebCamOpen(true);
      return;
    }
    await launchPickerFor(source);
  }

  async function confirmSendPhoto(file: PickedFile, caption: string) {
    if (uploading || sending) return;
    stopTypingNow();
    setUploading(true);
    setError(null);
    try {
      const imageUrl = await uploadChatImage(file);
      const r = await chatApi.send(targetUserId, {
        text: caption || text.trim() || undefined,
        imageUrl,
        topic: composeTopic,
      });
      setPendingPhoto(null);
      setText('');
      setWebInputHeight(36);
      appendSentMessage(r.message);
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Could not send image.');
    } finally {
      setUploading(false);
    }
  }

  async function promptMicForVoiceNote() {
    const openSettings = await confirm(
      'Microphone needed',
      'Allow ShamFit to record voice messages in chat.',
      Platform.OS === 'web' ? 'OK' : 'Open Settings',
      { hideCancel: Platform.OS === 'web', icon: 'mic-off-outline' },
    );
    if (openSettings && Platform.OS !== 'web') void Linking.openSettings();
  }

  async function startVoiceRecording() {
    if (uploading || sending || recording) return;
    setError(null);
    setRecordElapsedSec(0);
    try {
      const existing = await getRecordingPermissionsAsync().catch(() => null);
      const perm = existing?.granted ? existing : await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        await promptMicForVoiceNote();
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      const curStatus = recorder.getStatus();
      if (recorder.isRecording || curStatus.isRecording || curStatus.canRecord) {
        await recorder.stop().catch(() => {});
      }
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
    } catch (e) {
      setRecording(false);
      await recorder.stop().catch(() => {});
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      setError(e instanceof Error && e.message ? e.message : 'Could not start voice recording on this device.');
    }
  }

  async function cancelVoiceRecording() {
    if (!recording) return;
    setRecording(false);
    setRecordElapsedSec(0);
    try {
      await recorder.stop();
    } catch {
      // Ignore already-stopped errors.
    } finally {
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    }
  }

  async function sendVoiceRecording() {
    if (!recording || uploading || sending) return;
    const durationSec = Math.max(
      1,
      Math.round((recorderState.durationMillis > 0 ? recorderState.durationMillis / 1000 : recordElapsedSec)),
    );
    setRecording(false);
    setRecordElapsedSec(0);
    setUploading(true);
    setError(null);
    stopTypingNow();
    try {
      const stopped = (await recorder.stop()) as unknown as { url?: string | null } | undefined;
      const uri = stopped?.url || recorder.uri || recorder.getStatus().url;
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      if (!uri) throw new Error('No audio recorded. Please record for at least 1 second.');
      const audioUrl = await uploadChatAudio(uri);
      const r = await chatApi.send(targetUserId, {
        audioUrl,
        audioDurationSeconds: durationSec,
        topic: composeTopic,
      });
      appendSentMessage(r.message);
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Could not send voice message.');
    } finally {
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      setUploading(false);
    }
  }

  const back = () => {
    stopTypingNow();
    if (router.canGoBack()) router.back();
    else if (user) router.replace(homeRouteFor(user, masqueradeRole));
  };

  const title = isClient
    ? (user?.trainerName || 'Coach')
    : (chatName || 'User Chat');

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const visibleMessages = trimmedQuery
    ? (messages ?? []).filter((m) => m.text.toLowerCase().includes(trimmedQuery))
    : messages;

  const toggleSearch = () => {
    if (searchOpen) {
      setSearchOpen(false);
      setSearchQuery('');
      setFilterTopic('all');
    } else {
      setSearchOpen(true);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, width: '100%', backgroundColor: p.bg }} edges={['top', 'left', 'right']}>
      <View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          curHeightRef.current = h;
          if (!kbOpenRef.current) {
            closedHeightRef.current = h;
          } else if (Platform.OS === 'android') {
            setAndroidKbPad(calcAndroidKbPad(closedHeightRef.current, h, kbHeightRef.current, insets.bottom));
          }
        }}
        style={{ flex: 1, width: '100%', paddingBottom: kbOpen ? (Platform.OS === 'android' ? androidKbPad : 0) : insets.bottom }}
      >
      <KeyboardAvoidingView style={{ flex: 1, width: '100%', maxWidth: 860, alignSelf: 'center' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Header (clean WhatsApp-style single bar + expandable Search/Filter drawer) */}
        <View style={{ paddingHorizontal: 14, paddingVertical: 10, gap: 10, borderBottomWidth: 1, borderBottomColor: p.border, backgroundColor: p.card }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable onPress={back} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back"
              style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4, paddingRight: 2 }}>
              <Ionicons name="chevron-back" size={24} color={p.accent} />
            </Pressable>
            <Avatar p={p} name={title} size={38} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: p.text, fontSize: 16.5, fontWeight: '800' }} numberOfLines={1}>{title}</Text>
              <Text numberOfLines={1} style={{
                color: tab === 'chat' && otherOnline ? TYPING_GREEN : p.textSecondary,
                fontSize: 12,
                fontWeight: tab === 'chat' && otherOnline ? '700' : '400',
              }}>
                {tab === 'feedback'
                  ? 'Feedback & History'
                  : otherOnline
                  ? 'Online'
                  : (isClient ? 'Coach' : 'Assigned user')}
              </Text>
            </View>
            {tab === 'chat' && (
              <Pressable
                onPress={toggleSearch}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Search & filter messages"
                style={({ pressed }) => ({
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: searchOpen || filterTopic !== 'all' ? p.accent + '22' : 'transparent',
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <Ionicons
                  name={searchOpen ? 'close' : 'search-outline'}
                  size={21}
                  color={searchOpen || filterTopic !== 'all' ? p.accent : p.text}
                />
              </Pressable>
            )}
            {tab === 'chat' && (
              <Pressable onPress={() => setOptionsOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="More options"
                style={({ pressed }) => ({ width: 34, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 })}>
                <Ionicons name="ellipsis-vertical" size={20} color={p.text} />
              </Pressable>
            )}
          </View>

          {tab === 'chat' && searchOpen && (
            <View style={{ gap: 8, paddingTop: 2 }}>
              <View style={{
                flexDirection: 'row', alignItems: 'center', gap: 8,
                paddingHorizontal: 12, height: 40, borderRadius: 12,
                backgroundColor: p.bg, borderWidth: 1, borderColor: p.border,
              }}>
                <Ionicons name="search-outline" size={16} color={p.textSecondary} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search messages..."
                  placeholderTextColor={p.textSecondary + '99'}
                  selectionColor={p.accent}
                  autoFocus
                  style={{ flex: 1, minWidth: 0, color: p.text, fontSize: Platform.OS === 'web' ? 16 : 14, outlineStyle: 'none' } as never}
                />
                {searchQuery.length > 0 && (
                  <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={17} color={p.textSecondary} />
                  </Pressable>
                )}
              </View>
              <Chips p={p} value={filterTopic} onChange={setFilterTopic} options={[
                { value: 'all', label: 'All' },
                { value: 'workout', label: 'Workout doubts' },
                { value: 'diet', label: 'Diet doubts' },
                { value: 'general', label: 'General' },
              ]} />
            </View>
          )}
        </View>

        {error && <View style={{ paddingHorizontal: 16, paddingTop: 10 }}><Notice text={error} /></View>}

        {isClient && !user?.trainerName && (
          <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
            <Notice kind="info" text="You do not have an assigned trainer yet. Once assigned, your trainer can see and reply here." />
          </View>
        )}

        {tab === 'feedback' ? (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled"
            keyboardDismissMode={KEYBOARD_DISMISS_MODE}>
            <FeedbackPanel p={p} userId={targetUserId} clientName={chatName} />
          </ScrollView>
        ) : (
          <>
            <ScrollView ref={scroller} style={{ flex: 1, backgroundColor: '#0A0B0D' }}
              contentContainerStyle={{ padding: 14, gap: 8 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={KEYBOARD_DISMISS_MODE}
              onTouchStart={(e) => {
                msgTouchRef.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
              }}
              onTouchEnd={(e) => {
                if (!kbOpen) return;
                const dx = e.nativeEvent.pageX - msgTouchRef.current.x;
                const dy = e.nativeEvent.pageY - msgTouchRef.current.y;
                if (Math.hypot(dx, dy) < 8) Keyboard.dismiss();
              }}
              scrollEventThrottle={100}
              onScroll={(e) => {
                const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
                atBottom.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 120;
              }}
              onLayout={() => { if (atBottom.current) toBottom(); }}
              onContentSizeChange={() => { if (atBottom.current) toBottom(); }}>
              {!visibleMessages && !error && <Loading />}
              {visibleMessages && visibleMessages.length === 0 && !otherTyping && (
                <View style={{ paddingVertical: 40, alignItems: 'center', gap: 8 }}>
                  <Ionicons name="chatbubbles-outline" size={34} color={p.textSecondary} />
                  <Text style={{ color: p.textSecondary, textAlign: 'center', maxWidth: 320 }}>
                    {trimmedQuery || filterTopic !== 'all'
                      ? 'No matching messages.'
                      : isClient
                      ? 'Say hi or ask your trainer a workout or diet doubt below.'
                      : 'No messages yet. Send a message below.'}
                  </Text>
                </View>
              )}
              {visibleMessages?.map((m) => {
                // A finished call: a small centred line ("📞 Voice call · 4 min 12 s").
                if (m.callId) {
                  const missed = !m.text.startsWith('📞 Voice call');
                  return (
                    <View key={m.id} style={{
                      alignSelf: 'center', maxWidth: '92%', flexDirection: 'row', flexWrap: 'wrap',
                      alignItems: 'center', justifyContent: 'center', gap: 6,
                      paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999,
                      backgroundColor: p.card, borderWidth: 1, borderColor: p.border,
                    }}>
                      <Text style={{ color: missed ? '#F87171' : p.text, fontSize: 12.5, fontWeight: '600', flexShrink: 1, textAlign: 'center' }}>{m.text}</Text>
                      <Text style={{ color: p.textSecondary, fontSize: 11 }}>
                        {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </Text>
                    </View>
                  );
                }
                const mine = isClient ? m.senderRole === 'client' : m.senderRole !== 'client';
                const topicColor = TOPIC_COLORS[m.topic] ?? p.textSecondary;
                const status = messageStatus(m);
                const thumbs = (m.reactions ?? []).length;
                const iReacted = !!user && (m.reactions ?? []).some((r) => r.userId === user.uid);
                return (
                  <View key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', marginBottom: thumbs ? 10 : 0 }}>
                  <Pressable
                    onPress={() => onBubblePress(m)}
                    onLongPress={mine && status !== 'pending' ? () => openActions(m) : undefined}
                    delayLongPress={350}
                    accessibilityHint={mine ? 'Double-tap to like, hold for more options' : 'Double-tap to like'}
                    style={{
                    alignSelf: mine ? 'flex-end' : 'flex-start',
                    maxWidth: '100%',
                    paddingHorizontal: 12,
                    paddingTop: 8,
                    paddingBottom: 6,
                    borderRadius: 16,
                    borderBottomRightRadius: mine ? 4 : 16,
                    borderBottomLeftRadius: mine ? 16 : 4,
                    borderWidth: 1,
                    gap: 4,
                    backgroundColor: mine ? '#241E14' : p.card,
                    borderColor: mine ? p.accent + '44' : p.border,
                  }}>
                    {m.topic !== 'general' && (
                      <View style={{
                        alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 1,
                        borderRadius: 999, backgroundColor: topicColor + '26',
                      }}>
                        <Text style={{ color: topicColor, fontSize: 10, fontWeight: '800' }}>
                          {m.topic === 'workout' ? 'Workout doubt' : 'Diet doubt'}
                        </Text>
                      </View>
                    )}
                    {m.imageUrl && (
                      <Image source={{ uri: m.imageUrl }} style={{ width: 210, maxWidth: '100%', height: 170, borderRadius: 10 }}
                        contentFit="cover" cachePolicy="memory-disk" />
                    )}
                    {m.audioUrl && (
                      <VoiceMessageBubble
                        uri={m.audioUrl}
                        durationSeconds={m.audioDurationSeconds}
                        accent={p.accent}
                        text={p.text}
                        muted={p.textSecondary}
                        mine={mine}
                      />
                    )}
                    {m.text ? <Text style={{ color: p.text, fontSize: 15, lineHeight: 20 }}>{m.text}</Text> : null}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end', marginTop: 1 }}>
                      {m.editedAt ? <Text style={{ color: p.textSecondary, fontSize: 10.5, fontStyle: 'italic' }}>Edited</Text> : null}
                      <Text style={{ color: p.textSecondary, fontSize: 10.5 }}>
                        {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </Text>
                      {mine && <MessageTicks status={status} />}
                    </View>
                  </Pressable>
                  {thumbs > 0 && (
                    <Pressable onPress={() => void toggleThumb(m)} accessibilityLabel={iReacted ? 'Remove your like' : 'Like'}
                      style={{
                        position: 'absolute', bottom: -13, left: 10,
                        flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2,
                        borderRadius: 999, borderWidth: 1, borderColor: iReacted ? p.accent : p.border, backgroundColor: p.elevated,
                      }}>
                      <Text style={{ fontSize: 13 }}>👍</Text>
                      {thumbs > 1 && <Text style={{ color: p.text, fontSize: 11.5, fontWeight: '700' }}>{thumbs}</Text>}
                    </Pressable>
                  )}
                  </View>
                );
              })}

              {otherTyping && (
                <View style={{ alignSelf: 'flex-start', maxWidth: '72%' }}>
                  <View style={{
                    paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderBottomLeftRadius: 4, borderWidth: 1,
                    backgroundColor: p.card, borderColor: TYPING_GREEN + '66',
                    flexDirection: 'row', alignItems: 'center', gap: 6,
                  }}>
                    <Ionicons name="ellipsis-horizontal" size={16} color={TYPING_GREEN} />
                    <Text style={{ color: TYPING_GREEN, fontSize: 13, fontWeight: '700' }}>Typing...</Text>
                  </View>
                </View>
              )}
            </ScrollView>

            {/* WhatsApp-style sleek pill composer */}
            <View style={{ paddingHorizontal: 10, paddingVertical: 8, gap: 6, backgroundColor: '#0A0B0D' }}>
              {topicPickerOpen && (
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', paddingHorizontal: 4 }}>
                  {CHAT_TOPICS.map((t) => {
                    const on = composeTopic === t.value;
                    const tc = TOPIC_COLORS[t.value];
                    return (
                      <Pressable key={t.value} onPress={() => { setComposeTopic(t.value); setTopicPickerOpen(false); }}
                        style={{
                          paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1,
                          borderColor: on ? tc : p.border, backgroundColor: on ? tc + '24' : p.card,
                        }}>
                        <Text style={{ color: on ? tc : p.textSecondary, fontSize: 12, fontWeight: '700' }}>{t.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              {editing && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8 }}>
                  <Ionicons name="create-outline" size={18} color={p.accent} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: p.accent, fontSize: 12.5, fontWeight: '800' }}>Editing message</Text>
                    <Text style={{ color: p.textSecondary, fontSize: 12.5 }} numberOfLines={1}>{editing.text}</Text>
                  </View>
                  <Pressable onPress={() => { setEditing(null); setText(''); }} hitSlop={10} accessibilityLabel="Cancel editing">
                    <Ionicons name="close" size={20} color={p.textSecondary} />
                  </Pressable>
                </View>
              )}
              {recording ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{
                    flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10,
                    backgroundColor: p.card, borderRadius: 24, borderWidth: 1, borderColor: '#EF444466',
                    paddingHorizontal: 10, paddingVertical: 6, minHeight: 46,
                  }}>
                    <Pressable onPress={() => { void cancelVoiceRecording(); }} hitSlop={8} accessibilityLabel="Cancel recording"
                      style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EF444422' }}>
                      <Ionicons name="trash-outline" size={18} color="#F87171" />
                    </Pressable>
                    <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: '#EF4444' }} />
                    <Text style={{ color: p.text, fontSize: 15, fontWeight: '700', flex: 1 }} numberOfLines={1}>
                      Recording · {Math.floor((recorderState.durationMillis > 0 ? recorderState.durationMillis / 1000 : recordElapsedSec) / 60)}:
                      {String(Math.floor((recorderState.durationMillis > 0 ? recorderState.durationMillis / 1000 : recordElapsedSec) % 60)).padStart(2, '0')}
                    </Text>
                  </View>
                  <Pressable onPress={() => { void sendVoiceRecording(); }} accessibilityRole="button" accessibilityLabel="Send voice message"
                    style={{
                      width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
                      backgroundColor: p.accent,
                    }}>
                    <Ionicons name="send" size={19} color={p.onAccent} />
                  </Pressable>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                  <View style={{
                    flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-end', gap: 2,
                    backgroundColor: p.card, borderRadius: 23, borderWidth: 1, borderColor: p.border,
                    paddingHorizontal: 8, paddingVertical: 4, minHeight: 46,
                  }}>
                    <Pressable onPress={() => { void sendImage('library'); }} disabled={uploading} hitSlop={6} accessibilityLabel="Choose photo"
                      style={{ width: 34, height: 36, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name={uploading ? 'cloud-upload-outline' : 'attach-outline'} size={21} color={p.textSecondary} />
                    </Pressable>
                    <Pressable onPress={() => { void sendImage('camera'); }} disabled={uploading} hitSlop={6} accessibilityLabel="Take a photo"
                      style={{ width: 34, height: 36, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="camera-outline" size={20} color={p.textSecondary} />
                    </Pressable>
                    <TextInput
                      value={text}
                      onChangeText={handleTextChange}
                      onBlur={stopTypingNow}
                      placeholder={composeTopic === 'workout'
                        ? 'Ask or reply about workout...'
                        : composeTopic === 'diet'
                        ? 'Ask or reply about diet...'
                        : 'Type a message'}
                      placeholderTextColor={p.textSecondary + '99'}
                      selectionColor={p.accent}
                      multiline
                      numberOfLines={Platform.OS === 'web' ? 1 : undefined}
                      textAlignVertical="center"
                      maxLength={2000}
                      returnKeyType="send"
                      submitBehavior="submit"
                      onSubmitEditing={() => void sendText()}
                      onContentSizeChange={(e) => {
                        if (Platform.OS !== 'web') return;
                        const h = Math.ceil(e.nativeEvent.contentSize.height);
                        setWebInputHeight(text ? Math.min(110, Math.max(36, h)) : 36);
                      }}
                      onKeyPress={(e) => {
                        if (Platform.OS === 'web') {
                          const ne = e.nativeEvent as { key?: string; shiftKey?: boolean };
                          if (ne.key === 'Enter' && !ne.shiftKey) {
                            e.preventDefault?.();
                            void sendText();
                          }
                        }
                      }}
                      onFocus={() => requestAnimationFrame(() => scroller.current?.scrollToEnd({ animated: true }))}
                      style={{
                        flex: 1, minWidth: 0, color: p.text, fontSize: Platform.OS === 'web' ? 16 : 15, lineHeight: 20,
                        maxHeight: 110, paddingHorizontal: 6, paddingTop: 8, paddingBottom: 8,
                        ...(Platform.OS === 'web'
                          ? { height: webInputHeight, overflowY: webInputHeight >= 110 ? 'auto' : 'hidden', resize: 'none' }
                          : { minHeight: 36 }),
                        outlineStyle: 'none',
                      } as never}
                    />
                    <Pressable onPress={() => setTopicPickerOpen((o) => !o)} hitSlop={6} accessibilityLabel="Message tag"
                      style={{
                        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
                        height: 36, minWidth: 34, paddingHorizontal: 7,
                        borderRadius: 16, backgroundColor: composeTopic !== 'general' ? TOPIC_COLORS[composeTopic] + '24' : 'transparent',
                      }}>
                      <Ionicons
                        name="pricetag-outline"
                        size={16}
                        color={composeTopic !== 'general' ? TOPIC_COLORS[composeTopic] : p.textSecondary}
                      />
                      {composeTopic !== 'general' && (
                        <Text style={{ color: TOPIC_COLORS[composeTopic], fontSize: 11, fontWeight: '800' }}>
                          {composeTopic === 'workout' ? 'Workout' : 'Diet'}
                        </Text>
                      )}
                    </Pressable>
                    {/* WhatsApp style: the mic sits inside the box and becomes Send while typing. */}
                    {text.trim() ? (
                      <Pressable onPress={() => void sendText()} disabled={sending} hitSlop={6} accessibilityRole="button" accessibilityLabel="Send message"
                        style={{
                          width: 38, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
                          backgroundColor: p.accent, marginLeft: 2, opacity: sending ? 0.6 : 1,
                        }}>
                        <Ionicons name="send" size={17} color={p.onAccent} />
                      </Pressable>
                    ) : (
                      <Pressable onPress={() => { void startVoiceRecording(); }} disabled={uploading || sending} hitSlop={6}
                        accessibilityRole="button" accessibilityLabel="Record voice message"
                        style={{
                          width: 38, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
                          marginLeft: 2, opacity: uploading || sending ? 0.6 : 1,
                        }}>
                        <Ionicons name="mic-outline" size={22} color={p.text} />
                      </Pressable>
                    )}
                  </View>
                </View>
              )}
            </View>
          </>
        )}
      </KeyboardAvoidingView>
      </View>
      <ChatOptionsSheet p={p} open={optionsOpen} onClose={() => setOptionsOpen(false)} onClearChat={() => { void clearChat(); }} />
      <MessageActionsSheet
        p={p}
        message={actionFor?.message ?? null}
        canEdit={!!actionFor?.canEdit}
        onClose={() => setActionFor(null)}
        onEdit={startEdit}
        onCopy={(m) => { void Clipboard.setStringAsync(m.text); }}
        onUnsend={(m) => { void unsendMessage(m); }}
      />
      <WebCameraModal
        visible={webCamOpen}
        p={p}
        onCapture={(file) => {
          setWebCamOpen(false);
          setPendingPhoto({ file, source: 'camera' });
        }}
        onPickFallback={() => {
          setWebCamOpen(false);
          void launchPickerFor('camera');
        }}
        onClose={() => setWebCamOpen(false)}
      />
      <ImageCropSendModal
        visible={!!pendingPhoto}
        file={pendingPhoto?.file ?? null}
        initialText={text}
        p={p}
        sending={uploading}
        error={error}
        onRecrop={pendingPhoto ? () => {
          const src = pendingPhoto.source;
          setPendingPhoto(null);
          void sendImage(src);
        } : undefined}
        onConfirm={(croppedFile, caption) => {
          void confirmSendPhoto(croppedFile, caption);
        }}
        onCancel={() => {
          if (!uploading) setPendingPhoto(null);
        }}
      />
    </SafeAreaView>
  );
}
