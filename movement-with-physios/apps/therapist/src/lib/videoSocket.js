import { io } from 'socket.io-client';
import { tokenProvider } from './tokenProvider';

const base = (process.env.EXPO_PUBLIC_API_BASE_URL || '').replace(/\/$/, '');
let socket = null;
let connecting = null;
let abortConnect = null;

// Every caller awaits the same handshake. An incoming-call listener may
// already have started it when the therapist reaches the call screen.
function connect() {
  if (socket?.connected) return Promise.resolve(socket);
  if (connecting) return connecting;
  if (!base || !tokenProvider.getMyUserId()) return Promise.reject(new Error('NO_VIDEO_SESSION'));

  if (!socket) {
    socket = io(base + '/video', {
      autoConnect: false, timeout: 10000, reconnectionAttempts: 10,
      auth: async done => done({ token: await tokenProvider.getToken() }),
    });
  }

  const current = socket;
  connecting = new Promise((resolve, reject) => {
    const connected = () => finish(null);
    const failed = error => finish(error || new Error('SOCKET_FAILED'));
    const timer = setTimeout(() => failed(new Error('SOCKET_TIMEOUT')), 12000);
    function finish(error) {
      clearTimeout(timer);
      current.off('connect', connected);
      current.off('connect_error', failed);
      connecting = null;
      abortConnect = null;
      if (error) reject(error);
      else resolve(current);
    }
    abortConnect = failed;
    current.once('connect', connected);
    current.once('connect_error', failed);
    current.connect();
  });
  return connecting;
}

function disconnect() {
  abortConnect?.(new Error('SESSION_ENDED'));
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
}

export const videoSocket = { connect, disconnect };
