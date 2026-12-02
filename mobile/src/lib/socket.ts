// Global Socket.IO connection for live chat messages, typing indicators,
// delivery/read receipts, and automatic reconnect catch-up.

import { io, type Socket } from 'socket.io-client';
import { API_URL } from './api';
import type { ChatMessage, ChatThread } from './chat';
import type { AppNotification } from './notifications';
import type { Call } from './calls';

export interface TypingEventPayload {
  clientId: string;
  userId: string;
  userName: string | null;
  role: 'client' | 'trainer' | 'admin';
  isTyping: boolean;
}

export interface MessagesDeliveredPayload {
  clientId: string;
  messageIds: string[];
  deliveredAt: string;
}

export interface MessagesReadPayload {
  clientId: string;
  readerRole: 'client' | 'staff';
  messageIds: string[];
  readAt: string;
}

export interface PresenceEventPayload {
  clientId: string;
  userId: string;
  role: 'client' | 'trainer' | 'admin';
  online: boolean;
}

export interface ChatServerEvents {
  'message:new': (payload: { clientId: string; message: ChatMessage }) => void;
  /** A message was edited or got a reaction. */
  'message:updated': (payload: { clientId: string; message: ChatMessage }) => void;
  /** The sender unsent a message: remove it. */
  'message:deleted': (payload: { clientId: string; messageId: string }) => void;
  'chat:updated': (payload: { chat: ChatThread }) => void;
  'messages:delivered': (payload: MessagesDeliveredPayload) => void;
  'messages:read': (payload: MessagesReadPayload) => void;
  'typing:update': (payload: TypingEventPayload) => void;
  'presence:update': (payload: PresenceEventPayload) => void;
  'notification:new': (payload: { notification: AppNotification }) => void;
  'notifications:unread': (payload: { unread: number }) => void;
  /** Someone is calling me (in-app voice call). */
  'call:incoming': (payload: { call: Call }) => void;
  /** A call I am part of changed (answered, declined, ended, missed…). */
  'call:update': (payload: { call: Call }) => void;
  connect: () => void;
  disconnect: () => void;
}

type EventName = keyof ChatServerEvents;

let socket: Socket | null = null;
let currentToken: string | null = null;
const listeners = new Map<EventName, Set<(...args: unknown[]) => void>>();

function dispatch<K extends EventName>(event: K, ...args: Parameters<ChatServerEvents[K]>) {
  const set = listeners.get(event);
  if (!set) return;
  for (const fn of set) fn(...args);
}

export function connectChatSocket(token: string | null) {
  if (!token) {
    disconnectChatSocket();
    return;
  }
  if (socket && currentToken === token) {
    if (!socket.connected) socket.connect();
    return;
  }
  disconnectChatSocket();
  currentToken = token;
  const s = io(API_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
  });
  const events: EventName[] = [
    'message:new',
    'message:updated',
    'message:deleted',
    'chat:updated',
    'messages:delivered',
    'messages:read',
    'typing:update',
    'presence:update',
    'notification:new',
    'notifications:unread',
    'call:incoming',
    'call:update',
    'connect',
    'disconnect',
  ];
  for (const ev of events) {
    s.on(ev, (...args: unknown[]) => {
      dispatch(ev, ...(args as Parameters<ChatServerEvents[typeof ev]>));
    });
  }
  socket = s;
}

export function disconnectChatSocket() {
  currentToken = null;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}

export function isChatSocketConnected(): boolean {
  return Boolean(socket?.connected);
}

export function ensureChatSocketConnected() {
  if (!socket || !currentToken) return;
  if (!socket.connected) socket.connect();
}

export function subscribeChatEvent<K extends EventName>(event: K, handler: ChatServerEvents[K]): () => void {
  let set = listeners.get(event);
  if (!set) {
    set = new Set();
    listeners.set(event, set);
  }
  const fn = handler as (...args: unknown[]) => void;
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

export function emitTyping(clientId: string, isTyping: boolean) {
  if (!socket?.connected || !clientId) return;
  socket.emit(isTyping ? 'typing:start' : 'typing:stop', { clientId });
}
