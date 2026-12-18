import { io } from 'socket.io-client';
import { API_BASE_URL } from '../config/api';

let socket = null;
const listeners = new Map();

export function connectSocket(token) {
  if (!token) return null;
  if (socket && socket.connected && socket.auth?.token === token) {
    return socket;
  }

  if (socket) {
    socket.disconnect();
    socket = null;
  }

  socket = io(API_BASE_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1500,
    reconnectionAttempts: Infinity,
  });

  // Re-registrar suscriptores existentes al conectar o reconectar
  for (const [eventName, fnSet] of listeners.entries()) {
    for (const fn of fnSet) {
      socket.on(eventName, fn);
    }
  }

  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

export function getSocket() {
  return socket;
}

export function subscribeSocketEvent(eventName, handler) {
  if (!listeners.has(eventName)) {
    listeners.set(eventName, new Set());
  }
  listeners.get(eventName).add(handler);
  if (socket) {
    socket.on(eventName, handler);
  }

  return () => {
    listeners.get(eventName)?.delete(handler);
    if (socket) {
      socket.off(eventName, handler);
    }
  };
}

export function joinAlertaRoom(alertaId) {
  if (socket && alertaId) {
    socket.emit('alerta:join', { alertaId });
  }
}

export function leaveAlertaRoom(alertaId) {
  if (socket && alertaId) {
    socket.emit('alerta:leave', { alertaId });
  }
}

export function emitLiveGps(payload) {
  if (socket && socket.connected) {
    socket.emit('gps:ubicacion', payload);
  }
}
