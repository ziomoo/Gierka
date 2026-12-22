import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  CarId,
  MpPlayerPose,
  MpPlayerSummary,
  MpRoomPhase,
  MpRoomState,
  MpServerEvent,
  TrackId,
} from './types';

export type MpConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export function normalizeSupabaseUrl(raw: string): string {
  return raw.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

export function normalizeRoomSlug(name: string): string {
  const folded = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return folded;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

interface PresencePayload {
  id: string;
  nickname: string;
  carId: CarId;
  color: string;
  rating: number;
  ready: boolean;
  joinedAt: number;
  trackId: TrackId;
  collisionsEnabled: boolean;
  phase: MpRoomPhase;
  startedAtMs: number | null;
  lap: number;
  totalProgress: number;
  finished: boolean;
  finishTimeSec: number | null;
  penaltySec: number;
}

function makeClientId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fallback below
  }
  return `drv-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
}

// Public client-side Supabase project config (publishable key only — never a service_role/secret key).
// Overridden automatically whenever VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are set (e.g. on Vercel).
const PUBLIC_SUPABASE_URL = 'https://jbqvmbeysjcbywhzcsof.supabase.co';
const PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_2kNpZCDYkoBGh3140RNemQ_4V9jQdn2';

function readSupabaseConfig(): { url: string; key: string } | null {
  let rawUrl = '';
  let rawKey = '';
  try {
    const metaEnv = import.meta.env;
    if (metaEnv) {
      rawUrl = String(metaEnv.VITE_SUPABASE_URL ?? '');
      rawKey = String(metaEnv.VITE_SUPABASE_ANON_KEY ?? metaEnv.VITE_SUPABASE_PUBLISHABLE_KEY ?? '');
    }
  } catch {
    // Running outside Vite (e.g. Node unit tests)
  }
  const url = normalizeSupabaseUrl(rawUrl || PUBLIC_SUPABASE_URL);
  const key = (rawKey || PUBLIC_SUPABASE_PUBLISHABLE_KEY).trim();
  if (!url || !key) return null;
  return { url, key };
}

/**
 * Browser-only Supabase Realtime multiplayer client (Broadcast + Presence).
 * Zero backend server required — ready for static hosting on Vercel.
 */
export class MultiplayerClient {
  private supabase: SupabaseClient | null = null;
  private channel: RealtimeChannel | null = null;
  private playerId: string = makeClientId();
  private status: MpConnectionStatus = 'disconnected';
  private listeners = new Set<(event: MpServerEvent) => void>();
  private statusListeners = new Set<(status: MpConnectionStatus) => void>();
  private lastPoseSentAt = 0;

  private roomSlug: string | null = null;
  private roomLabel = '';
  private roomPhase: MpRoomPhase = 'lobby';
  private trackId: TrackId = 'pierzchaly_ring';
  private collisionsEnabled = true;
  private startedAtMs: number | null = null;
  private joinedAt = 0;
  private selfPresence: PresencePayload | null = null;
  private currentRoom: MpRoomState | null = null;

  getPlayerId(): string {
    return this.playerId;
  }

  getStatus(): MpConnectionStatus {
    return this.status;
  }

  onEvent(cb: (event: MpServerEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  onStatusChange(cb: (status: MpConnectionStatus) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.status);
    return () => this.statusListeners.delete(cb);
  }

  private emit(event: MpServerEvent): void {
    for (const cb of this.listeners) {
      cb(event);
    }
  }

  private setStatus(next: MpConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const cb of this.statusListeners) {
      cb(next);
    }
  }

  private ensureClient(): SupabaseClient | null {
    if (this.supabase) return this.supabase;
    const cfg = readSupabaseConfig();
    if (!cfg) {
      this.setStatus('error');
      this.emit({
        type: 'room:error',
        message: 'Brak konfiguracji Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).',
      });
      return null;
    }
    this.supabase = createClient(cfg.url, cfg.key, {
      realtime: {
        params: {
          eventsPerSecond: 30,
        },
      },
    });
    return this.supabase;
  }

  connect(): void {
    const client = this.ensureClient();
    if (!client) return;
    this.emit({ type: 'welcome', playerId: this.playerId });
    if (!this.channel) {
      this.setStatus('connected');
    }
  }

  disconnect(): void {
    void this.leaveRoom();
    this.setStatus('disconnected');
  }

  private electHostAndBuildRoom(): MpRoomState | null {
    if (!this.channel || !this.roomSlug) return null;
    const rawState = this.channel.presenceState<PresencePayload>();
    const entries: PresencePayload[] = [];
    for (const key of Object.keys(rawState)) {
      const list = rawState[key];
      if (list && list.length > 0) {
        entries.push(list[list.length - 1]);
      }
    }
    if (this.selfPresence && !entries.some((e) => e.id === this.playerId)) {
      entries.push(this.selfPresence);
    }
    if (entries.length === 0) return null;

    entries.sort((a, b) => {
      if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
      return a.id.localeCompare(b.id);
    });

    const host = entries[0];
    // Sync room metadata from host presence if we are not host
    if (host.id !== this.playerId) {
      if (host.trackId) this.trackId = host.trackId;
      if (typeof host.collisionsEnabled === 'boolean') this.collisionsEnabled = host.collisionsEnabled;
      if (host.phase && this.roomPhase === 'lobby' && host.phase !== 'lobby') {
        // Leave starting transition to explicit broadcast unless joining mid-race
        this.roomPhase = host.phase;
      }
    }

    const players: MpPlayerSummary[] = entries.slice(0, 8).map((p) => ({
      id: p.id,
      nickname: p.nickname || 'Kierowca',
      carId: p.carId,
      color: p.color || '#f59e0b',
      rating: p.rating || 500,
      ready: p.id === host.id ? true : Boolean(p.ready),
      isHost: p.id === host.id,
      connected: true,
      joinedAt: p.joinedAt,
      lap: p.lap ?? 1,
      totalProgress: p.totalProgress ?? 0,
      finished: Boolean(p.finished),
      finishTimeSec: p.finishTimeSec ?? null,
      penaltySec: p.penaltySec ?? 0,
    }));

    const room: MpRoomState = {
      code: this.roomSlug.toUpperCase(),
      roomName: this.roomLabel || this.roomSlug,
      phase: this.roomPhase,
      trackId: this.trackId,
      hostId: host.id,
      startedAtMs: this.startedAtMs,
      collisionsEnabled: this.collisionsEnabled,
      players,
    };
    this.currentRoom = room;
    return room;
  }

  private async trackSelf(): Promise<void> {
    if (!this.channel || !this.selfPresence) return;
    try {
      await this.channel.track(this.selfPresence);
    } catch {
      // ignore transient track error
    }
  }

  private subscribeToRoom(opts: {
    roomName: string;
    nickname: string;
    carId: CarId;
    color: string;
    rating: number;
    trackId?: TrackId;
    isCreator?: boolean;
  }): boolean {
    const client = this.ensureClient();
    if (!client) return false;

    const slug = normalizeRoomSlug(opts.roomName);
    if (!slug || slug.length < 2) {
      this.emit({ type: 'room:error', message: 'Wpisz nazwę pokoju (min. 2 znaki).' });
      return false;
    }

    if (this.channel) {
      const old = this.channel;
      this.channel = null;
      void client.removeChannel(old);
    }

    this.roomSlug = slug;
    this.roomLabel = opts.roomName.trim() || slug;
    this.roomPhase = 'lobby';
    this.startedAtMs = null;
    this.collisionsEnabled = true;
    this.trackId = opts.trackId ?? this.trackId ?? 'pierzchaly_ring';
    // Creators get a tiny timestamp advantage only if creating fresh; deterministic tie-break still safe
    this.joinedAt = Date.now() - (opts.isCreator ? 1 : 0);

    this.selfPresence = {
      id: this.playerId,
      nickname: opts.nickname.trim() || 'Kierowca',
      carId: opts.carId,
      color: opts.color,
      rating: opts.rating,
      ready: Boolean(opts.isCreator),
      joinedAt: this.joinedAt,
      trackId: this.trackId,
      collisionsEnabled: this.collisionsEnabled,
      phase: 'lobby',
      startedAtMs: null,
      lap: 1,
      totalProgress: 0,
      finished: false,
      finishTimeSec: null,
      penaltySec: 0,
    };

    this.emit({ type: 'welcome', playerId: this.playerId });
    this.setStatus('connecting');

    const channel = client.channel(`eternite-room-${slug}`, {
      config: {
        presence: { key: this.playerId },
        broadcast: { self: false, ack: false },
      },
    });
    this.channel = channel;

    const syncRoom = () => {
      if (this.channel !== channel) return;
      const room = this.electHostAndBuildRoom();
      if (room) {
        this.emit({ type: 'room:state', room });
      }
    };

    channel
      .on('presence', { event: 'sync' }, syncRoom)
      .on('presence', { event: 'join' }, syncRoom)
      .on('presence', { event: 'leave' }, syncRoom)
      .on('broadcast', { event: 'room:settings' }, ({ payload }) => {
        if (this.channel !== channel || !payload) return;
        if (payload.trackId) this.trackId = payload.trackId as TrackId;
        if (typeof payload.collisionsEnabled === 'boolean') {
          this.collisionsEnabled = payload.collisionsEnabled;
        }
        syncRoom();
      })
      .on('broadcast', { event: 'race:start' }, ({ payload }) => {
        if (this.channel !== channel || !payload) return;
        this.trackId = (payload.trackId as TrackId) || this.trackId;
        if (typeof payload.collisionsEnabled === 'boolean') {
          this.collisionsEnabled = payload.collisionsEnabled;
        }
        this.roomPhase = 'racing';
        this.startedAtMs = Number(payload.startedAtMs) || Date.now();
        if (this.selfPresence) {
          this.selfPresence = {
            ...this.selfPresence,
            phase: 'racing',
            startedAtMs: this.startedAtMs,
            lap: 1,
            totalProgress: 0,
            finished: false,
            finishTimeSec: null,
            penaltySec: 0,
          };
          void this.trackSelf();
        }
        const room = this.electHostAndBuildRoom();
        if (room) {
          this.emit({ type: 'race:started', room, startDelaySec: 3 });
        }
      })
      .on('broadcast', { event: 'race:reset' }, () => {
        if (this.channel !== channel) return;
        this.roomPhase = 'lobby';
        this.startedAtMs = null;
        if (this.selfPresence) {
          this.selfPresence = {
            ...this.selfPresence,
            phase: 'lobby',
            startedAtMs: null,
            ready: this.currentRoom?.hostId === this.playerId,
            lap: 1,
            totalProgress: 0,
            finished: false,
            finishTimeSec: null,
            penaltySec: 0,
          };
          void this.trackSelf();
        }
        syncRoom();
      })
      .on('broadcast', { event: 'race:pose' }, ({ payload }) => {
        if (this.channel !== channel || !payload || !payload.playerId) return;
        const pose: MpPlayerPose = {
          ...(payload as MpPlayerPose),
          sentAtMs: Date.now(),
        };
        this.emit({ type: 'race:poses', poses: [pose] });
      })
      .on('broadcast', { event: 'race:finish' }, ({ payload }) => {
        if (this.channel !== channel || !payload || !this.currentRoom) return;
        const updatedPlayers = this.currentRoom.players.map((p) =>
          p.id === payload.playerId
            ? {
                ...p,
                finished: true,
                finishTimeSec: Number(payload.finishTimeSec) || 0,
                penaltySec: Number(payload.penaltySec) || 0,
              }
            : p,
        );
        const allDone = updatedPlayers.every((p) => p.finished);
        if (allDone) this.roomPhase = 'finished';
        this.currentRoom = { ...this.currentRoom, phase: this.roomPhase, players: updatedPlayers };
        this.emit({ type: 'room:state', room: this.currentRoom });
      })
      .subscribe(async (status) => {
        if (this.channel !== channel) return;
        if (status === 'SUBSCRIBED') {
          this.setStatus('connected');
          await this.trackSelf();
          syncRoom();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.setStatus('error');
          this.emit({
            type: 'room:error',
            message: 'Nie udało się połączyć z pokojem Supabase Realtime. Spróbuj ponownie.',
          });
        } else if (status === 'CLOSED') {
          this.setStatus('disconnected');
        }
      });

    return true;
  }

  createRoom(opts: {
    roomName?: string;
    nickname: string;
    carId: CarId;
    color: string;
    rating: number;
    trackId: TrackId;
  }): boolean {
    const desiredName = opts.roomName?.trim() || generateRoomCode();
    return this.subscribeToRoom({
      roomName: desiredName,
      nickname: opts.nickname,
      carId: opts.carId,
      color: opts.color,
      rating: opts.rating,
      trackId: opts.trackId,
      isCreator: true,
    });
  }

  joinRoom(opts: {
    code: string;
    nickname: string;
    carId: CarId;
    color: string;
    rating: number;
  }): boolean {
    return this.subscribeToRoom({
      roomName: opts.code,
      nickname: opts.nickname,
      carId: opts.carId,
      color: opts.color,
      rating: opts.rating,
      isCreator: false,
    });
  }

  leaveRoom(): boolean {
    if (this.channel && this.supabase) {
      const ch = this.channel;
      this.channel = null;
      void ch.untrack().catch(() => {});
      void this.supabase.removeChannel(ch);
    }
    this.roomSlug = null;
    this.roomLabel = '';
    this.roomPhase = 'lobby';
    this.startedAtMs = null;
    this.selfPresence = null;
    this.currentRoom = null;
    this.emit({ type: 'room:left' });
    if (this.supabase) {
      this.setStatus('connected');
    }
    return true;
  }

  selectTrack(trackId: TrackId): boolean {
    this.trackId = trackId;
    if (this.selfPresence) {
      this.selfPresence = { ...this.selfPresence, trackId };
      void this.trackSelf();
    }
    void this.channel?.send({
      type: 'broadcast',
      event: 'room:settings',
      payload: { trackId, collisionsEnabled: this.collisionsEnabled },
    });
    const room = this.electHostAndBuildRoom();
    if (room) this.emit({ type: 'room:state', room });
    return true;
  }

  setCollisions(enabled: boolean): boolean {
    this.collisionsEnabled = enabled;
    if (this.selfPresence) {
      this.selfPresence = { ...this.selfPresence, collisionsEnabled: enabled };
      void this.trackSelf();
    }
    void this.channel?.send({
      type: 'broadcast',
      event: 'room:settings',
      payload: { trackId: this.trackId, collisionsEnabled: enabled },
    });
    const room = this.electHostAndBuildRoom();
    if (room) this.emit({ type: 'room:state', room });
    return true;
  }

  updatePlayer(opts: { nickname?: string; carId?: CarId; color?: string; rating?: number }): boolean {
    if (!this.selfPresence) return false;
    this.selfPresence = {
      ...this.selfPresence,
      ...(opts.nickname !== undefined ? { nickname: opts.nickname.trim() || 'Kierowca' } : {}),
      ...(opts.carId !== undefined ? { carId: opts.carId } : {}),
      ...(opts.color !== undefined ? { color: opts.color } : {}),
      ...(opts.rating !== undefined ? { rating: opts.rating } : {}),
    };
    void this.trackSelf();
    const room = this.electHostAndBuildRoom();
    if (room) this.emit({ type: 'room:state', room });
    return true;
  }

  toggleReady(ready: boolean): boolean {
    if (!this.selfPresence) return false;
    this.selfPresence = { ...this.selfPresence, ready };
    void this.trackSelf();
    const room = this.electHostAndBuildRoom();
    if (room) this.emit({ type: 'room:state', room });
    return true;
  }

  startRace(): boolean {
    if (!this.channel) return false;
    const startedAtMs = Date.now();
    this.roomPhase = 'racing';
    this.startedAtMs = startedAtMs;
    if (this.selfPresence) {
      this.selfPresence = {
        ...this.selfPresence,
        phase: 'racing',
        startedAtMs,
        lap: 1,
        totalProgress: 0,
        finished: false,
        finishTimeSec: null,
        penaltySec: 0,
      };
      void this.trackSelf();
    }
    void this.channel.send({
      type: 'broadcast',
      event: 'race:start',
      payload: {
        trackId: this.trackId,
        collisionsEnabled: this.collisionsEnabled,
        startedAtMs,
      },
    });
    const room = this.electHostAndBuildRoom();
    if (room) {
      this.emit({ type: 'race:started', room, startDelaySec: 3 });
    }
    return true;
  }

  resetRoom(): boolean {
    if (!this.channel) return false;
    this.roomPhase = 'lobby';
    this.startedAtMs = null;
    if (this.selfPresence) {
      this.selfPresence = {
        ...this.selfPresence,
        phase: 'lobby',
        startedAtMs: null,
        ready: this.currentRoom?.hostId === this.playerId,
        lap: 1,
        totalProgress: 0,
        finished: false,
        finishTimeSec: null,
        penaltySec: 0,
      };
      void this.trackSelf();
    }
    void this.channel.send({
      type: 'broadcast',
      event: 'race:reset',
      payload: {},
    });
    const room = this.electHostAndBuildRoom();
    if (room) this.emit({ type: 'room:state', room });
    return true;
  }

  sendPose(pose: Omit<MpPlayerPose, 'playerId'>): void {
    if (!this.channel) return;
    const now = performance.now();
    if (now - this.lastPoseSentAt < 48) return; // ~20Hz smooth broadcast sync
    this.lastPoseSentAt = now;
    void this.channel.send({
      type: 'broadcast',
      event: 'race:pose',
      payload: {
        ...pose,
        playerId: this.playerId,
        sentAtMs: Date.now(),
      },
    });
  }

  sendFinish(finishTimeSec: number, penaltySec: number): boolean {
    if (!this.channel || !this.selfPresence) return false;
    this.selfPresence = {
      ...this.selfPresence,
      finished: true,
      finishTimeSec,
      penaltySec,
    };
    void this.trackSelf();
    void this.channel.send({
      type: 'broadcast',
      event: 'race:finish',
      payload: {
        playerId: this.playerId,
        finishTimeSec,
        penaltySec,
      },
    });
    const room = this.electHostAndBuildRoom();
    if (room) {
      const allDone = room.players.every((p) => p.finished);
      if (allDone) {
        this.roomPhase = 'finished';
        this.emit({ type: 'room:state', room: { ...room, phase: 'finished' } });
      } else {
        this.emit({ type: 'room:state', room });
      }
    }
    return true;
  }
}
