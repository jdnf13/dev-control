import type { Server as HttpsServer } from 'node:https';
import { Server } from 'socket.io';
import { TOPICS, type ClientToServerEvents, type ServerToClientEvents, type Topic } from '@devcontrol/shared';
import { sameOrigin, sessionIdFrom } from '../security/auth.ts';
import type { SessionStore } from '../security/sessions.ts';
import type { Hub } from './hub.ts';

const TOPIC_SET = new Set<string>(TOPICS);

export function createRealtime(
  server: HttpsServer,
  deps: { hub: Hub; sessions: SessionStore; isAllowed: (addr: string | undefined) => boolean; version: string },
): Server<ClientToServerEvents, ServerToClientEvents> {
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
    path: '/socket.io',
    serveClient: false,
    maxHttpBufferSize: 4096, // el cliente solo envía "subscribe"
    pingInterval: 20_000,
    pingTimeout: 15_000,
    // Filtro previo al handshake (también cubre el upgrade a WebSocket).
    allowRequest: (req, cb) => {
      const ok =
        deps.isAllowed(req.socket.remoteAddress) &&
        !!req.headers.origin &&
        sameOrigin(req.headers.origin, req.headers.host) &&
        !!deps.sessions.validate(sessionIdFrom(req.headers.cookie));
      cb(ok ? null : 'unauthorized', ok);
    },
  });

  io.use((socket, next) => {
    if (!deps.sessions.validate(sessionIdFrom(socket.handshake.headers.cookie))) return next(new Error('unauthorized'));
    next();
  });

  io.on('connection', (socket) => {
    socket.emit('server:hello', { version: deps.version, serverTime: Date.now() });

    socket.on('subscribe', (topics) => {
      // Revalida la sesión en cada cambio de suscripción (logout / caducidad).
      if (!deps.sessions.validate(sessionIdFrom(socket.handshake.headers.cookie))) {
        socket.disconnect(true);
        return;
      }
      if (!Array.isArray(topics)) return;
      const wanted = new Set(topics.filter((t): t is Topic => typeof t === 'string' && TOPIC_SET.has(t)));
      for (const t of TOPICS) {
        if (wanted.has(t) && !socket.rooms.has(t)) {
          socket.join(t);
          void deps.hub.onSubscribe(t, (data, seq) =>
            socket.emit(`${t}:update` as const, { seq, ts: Date.now(), data } as never),
          );
        } else if (!wanted.has(t) && socket.rooms.has(t)) {
          socket.leave(t);
        }
      }
    });
  });

  return io;
}
