import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  CarId,
  MpClientEvent,
  MpPlayerPose,
  MpPlayerSummary,
  MpRoomPhase,
  MpRoomState,
  MpServerEvent,
  TrackId,
} from './src/game/types.ts';

const PORT = Number(process.env.PORT || 3000);
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const MAX_PLAYERS_PER_ROOM = 8;
const MAX_ROOMS = 128;
const POSE_BROADCAST_MS = 50; // 20 Hz batched pose updates

const ALLOWED_RACE_TRACKS = new Set<TrackId>([
  'pierzchaly_ring',
  'hel_lagoon',
  'nowa_huta_loop',
  'katowice_spodek',
  'autostrada_a4',
  'tatry_morskie',
  'nurburgring',
  'zelbet_master',
]);

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
  isAlive: boolean;
}

interface RoomPlayer extends MpPlayerSummary {
  pose: MpPlayerPose | null;
}

interface ServerRoom {
  code: string;
  phase: MpRoomPhase;
  trackId: TrackId;
  hostId: string;
  startedAtMs: number | null;
  collisionsEnabled: boolean;
  createdAtMs: number;
  players: Map<string, RoomPlayer>;
  poseDirty: boolean;
}

const clients = new Map<string, ConnectedClient>();
const rooms = new Map<string, ServerRoom>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 32; attempt++) {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

function sanitizeNickname(raw: unknown): string {
  if (typeof raw !== 'string') return 'Kierowca';
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 20);
  return cleaned.length > 0 ? cleaned : 'Kierowca';
}

function sanitizeColor(raw: unknown): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw;
  }
  return '#f59e0b';
}

function sanitizeCarId(raw: unknown): CarId {
  if (typeof raw === 'string' && /^[a-z0-9_]{2,40}$/.test(raw)) {
    return raw as CarId;
  }
  return 'fiat_126p';
}

function sanitizeRating(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 500;
  return Math.max(100, Math.min(9999, Math.round(num)));
}

function sanitizeFinite(raw: unknown, fallback = 0, min = -1e5, max = 1e5): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

function sendEvent(ws: WebSocket, payload: MpServerEvent): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function serializeRoom(room: ServerRoom): MpRoomState {
  const players: MpPlayerSummary[] = Array.from(room.players.values()).map((p) => ({
    id: p.id,
    nickname: p.nickname,
    carId: p.carId,
    color: p.color,
    rating: p.rating,
    ready: p.ready,
    isHost: p.id === room.hostId,
    connected: p.connected,
    lap: p.lap,
    totalProgress: p.totalProgress,
    finished: p.finished,
    finishTimeSec: p.finishTimeSec,
    penaltySec: p.penaltySec,
  }));
  return {
    code: room.code,
    phase: room.phase,
    trackId: room.trackId,
    hostId: room.hostId,
    startedAtMs: room.startedAtMs,
    collisionsEnabled: room.collisionsEnabled,
    players,
  };
}

function broadcastToRoom(room: ServerRoom, event: MpServerEvent, excludeId?: string): void {
  const encoded = JSON.stringify(event);
  for (const playerId of room.players.keys()) {
    if (excludeId && playerId === excludeId) continue;
    const c = clients.get(playerId);
    if (c && c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(encoded);
    }
  }
}

function removeClientFromRoom(client: ConnectedClient, notifyLeft = false): void {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  client.roomCode = null;
  if (!room) {
    if (notifyLeft) sendEvent(client.ws, { type: 'room:left' });
    return;
  }

  room.players.delete(client.id);
  if (room.players.size === 0) {
    rooms.delete(room.code);
  } else {
    if (room.hostId === client.id) {
      const nextHost = room.players.keys().next().value;
      if (nextHost) {
        room.hostId = nextHost;
        const p = room.players.get(nextHost);
        if (p) {
          p.isHost = true;
          p.ready = true;
        }
      }
    }
    broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
  }

  if (notifyLeft) {
    sendEvent(client.ws, { type: 'room:left' });
  }
}

function handleClientMessage(client: ConnectedClient, rawText: string): void {
  let msg: MpClientEvent;
  try {
    msg = JSON.parse(rawText) as MpClientEvent;
  } catch {
    sendEvent(client.ws, { type: 'room:error', message: 'Nieprawidłowy format wiadomości.' });
    return;
  }

  if (!msg || typeof msg.type !== 'string') return;

  switch (msg.type) {
    case 'room:create': {
      removeClientFromRoom(client, false);
      if (rooms.size >= MAX_ROOMS) {
        sendEvent(client.ws, { type: 'room:error', message: 'Osiągnięto limit aktywnych pokojów.' });
        return;
      }
      const trackId: TrackId = ALLOWED_RACE_TRACKS.has(msg.trackId) ? msg.trackId : 'pierzchaly_ring';
      const code = generateRoomCode();
      const player: RoomPlayer = {
        id: client.id,
        nickname: sanitizeNickname(msg.nickname),
        carId: sanitizeCarId(msg.carId),
        color: sanitizeColor(msg.color),
        rating: sanitizeRating(msg.rating),
        ready: true,
        isHost: true,
        connected: true,
        lap: 1,
        totalProgress: 0,
        finished: false,
        finishTimeSec: null,
        penaltySec: 0,
        pose: null,
      };
      const room: ServerRoom = {
        code,
        phase: 'lobby',
        trackId,
        hostId: client.id,
        startedAtMs: null,
        collisionsEnabled: true,
        createdAtMs: Date.now(),
        players: new Map([[client.id, player]]),
        poseDirty: false,
      };
      rooms.set(code, room);
      client.roomCode = code;
      sendEvent(client.ws, { type: 'room:state', room: serializeRoom(room) });
      return;
    }

    case 'room:join': {
      const code = normalizeRoomCode(msg.code);
      if (code.length !== CODE_LENGTH) {
        sendEvent(client.ws, { type: 'room:error', message: 'Kod pokoju musi mieć dokładnie 8 znaków.' });
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        sendEvent(client.ws, { type: 'room:error', message: `Nie znaleziono pokoju o kodzie ${code}.` });
        return;
      }
      if (room.phase === 'racing') {
        sendEvent(client.ws, { type: 'room:error', message: 'Wyścig w tym pokoju już trwa. Poczekaj na koniec.' });
        return;
      }
      if (room.players.size >= MAX_PLAYERS_PER_ROOM && !room.players.has(client.id)) {
        sendEvent(client.ws, { type: 'room:error', message: 'Pokój jest pełny (maks. 8 graczy).' });
        return;
      }
      if (client.roomCode && client.roomCode !== code) {
        removeClientFromRoom(client, false);
      }
      const player: RoomPlayer = {
        id: client.id,
        nickname: sanitizeNickname(msg.nickname),
        carId: sanitizeCarId(msg.carId),
        color: sanitizeColor(msg.color),
        rating: sanitizeRating(msg.rating),
        ready: false,
        isHost: room.hostId === client.id,
        connected: true,
        lap: 1,
        totalProgress: 0,
        finished: false,
        finishTimeSec: null,
        penaltySec: 0,
        pose: null,
      };
      room.players.set(client.id, player);
      client.roomCode = code;
      broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
      return;
    }

    case 'room:leave': {
      removeClientFromRoom(client, true);
      return;
    }

    case 'room:selectTrack': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostId !== client.id || room.phase !== 'lobby') return;
      if (!ALLOWED_RACE_TRACKS.has(msg.trackId)) return;
      room.trackId = msg.trackId;
      broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
      return;
    }

    case 'room:setCollisions': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostId !== client.id || room.phase !== 'lobby') return;
      room.collisionsEnabled = Boolean(msg.enabled);
      broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
      return;
    }

    case 'room:updatePlayer': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room) return;
      const player = room.players.get(client.id);
      if (!player) return;
      if (msg.nickname !== undefined) player.nickname = sanitizeNickname(msg.nickname);
      if (msg.carId !== undefined) player.carId = sanitizeCarId(msg.carId);
      if (msg.color !== undefined) player.color = sanitizeColor(msg.color);
      if (msg.rating !== undefined) player.rating = sanitizeRating(msg.rating);
      broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
      return;
    }

    case 'room:toggleReady': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'lobby') return;
      const player = room.players.get(client.id);
      if (!player) return;
      player.ready = player.id === room.hostId ? true : Boolean(msg.ready);
      broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
      return;
    }

    case 'room:start': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostId !== client.id || room.phase !== 'lobby') return;
      room.phase = 'racing';
      room.startedAtMs = Date.now() + 3000;
      for (const p of room.players.values()) {
        p.lap = 1;
        p.totalProgress = 0;
        p.finished = false;
        p.finishTimeSec = null;
        p.penaltySec = 0;
        p.pose = null;
      }
      room.poseDirty = false;
      broadcastToRoom(room, {
        type: 'race:started',
        room: serializeRoom(room),
        startDelaySec: 3.0,
      });
      return;
    }

    case 'room:reset': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostId !== client.id) return;
      room.phase = 'lobby';
      room.startedAtMs = null;
      for (const p of room.players.values()) {
        p.ready = p.id === room.hostId;
        p.lap = 1;
        p.totalProgress = 0;
        p.finished = false;
        p.finishTimeSec = null;
        p.penaltySec = 0;
        p.pose = null;
      }
      broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
      return;
    }

    case 'race:pose': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'racing') return;
      const player = room.players.get(client.id);
      if (!player || !msg.pose) return;
      const p = msg.pose;
      const safePose: MpPlayerPose = {
        playerId: client.id,
        x: sanitizeFinite(p.x, 0, -25000, 25000),
        y: sanitizeFinite(p.y, 0, -500, 5000),
        z: sanitizeFinite(p.z, 0, -25000, 25000),
        heading: sanitizeFinite(p.heading, 0, -100, 100),
        speedMs: sanitizeFinite(p.speedMs, 0, -50, 220),
        wheelSteerAngle: sanitizeFinite(p.wheelSteerAngle, 0, -1.2, 1.2),
        braking: Boolean(p.braking),
        lap: Math.max(1, Math.min(20, Math.round(sanitizeFinite(p.lap, 1, 1, 20)))),
        totalProgress: sanitizeFinite(p.totalProgress, 0, -1, 25),
        penaltySec: sanitizeFinite(p.penaltySec, 0, 0, 3600),
        finished: Boolean(p.finished),
        finishTimeSec: p.finishTimeSec === null ? null : sanitizeFinite(p.finishTimeSec, 0, 0, 7200),
      };
      player.pose = safePose;
      player.lap = safePose.lap;
      player.totalProgress = safePose.totalProgress;
      player.penaltySec = safePose.penaltySec;
      if (safePose.finished) {
        player.finished = true;
        if (safePose.finishTimeSec !== null) player.finishTimeSec = safePose.finishTimeSec;
      }
      room.poseDirty = true;
      return;
    }

    case 'race:finish': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'racing') return;
      const player = room.players.get(client.id);
      if (!player) return;
      player.finished = true;
      player.finishTimeSec = sanitizeFinite(msg.finishTimeSec, 0, 0, 7200);
      player.penaltySec = sanitizeFinite(msg.penaltySec, 0, 0, 3600);
      const allDone = Array.from(room.players.values()).every((p) => p.finished || !p.connected);
      if (allDone) {
        room.phase = 'finished';
      }
      broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
      return;
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, clients: clients.size });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const server = http.createServer(app);

  // WebSocket Server mounted on /ws on the same port 3000
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

  wss.on('connection', (ws) => {
    const playerId = crypto.randomUUID();
    const client: ConnectedClient = {
      id: playerId,
      ws,
      roomCode: null,
      isAlive: true,
    };
    clients.set(playerId, client);
    sendEvent(ws, { type: 'welcome', playerId });

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      handleClientMessage(client, text);
    });

    ws.on('close', () => {
      removeClientFromRoom(client, false);
      clients.delete(playerId);
    });

    ws.on('error', () => {
      removeClientFromRoom(client, false);
      clients.delete(playerId);
    });
  });

  // 20 Hz batched pose relay for active racing rooms
  const poseInterval = setInterval(() => {
    for (const room of rooms.values()) {
      if (room.phase !== 'racing' || !room.poseDirty) continue;
      room.poseDirty = false;
      const poses: MpPlayerPose[] = [];
      for (const p of room.players.values()) {
        if (p.pose) poses.push(p.pose);
      }
      if (poses.length > 0) {
        broadcastToRoom(room, { type: 'race:poses', poses });
      }
    }
  }, POSE_BROADCAST_MS);

  // Connection heartbeat every 30s
  const heartbeatInterval = setInterval(() => {
    for (const client of clients.values()) {
      if (!client.isAlive) {
        client.ws.terminate();
        removeClientFromRoom(client, false);
        clients.delete(client.id);
        continue;
      }
      client.isAlive = false;
      client.ws.ping();
    }
  }, 30000);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.on('close', () => {
    clearInterval(poseInterval);
    clearInterval(heartbeatInterval);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Eternite Racing server listening on http://localhost:${PORT} (WS at /ws)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
