import { CarId, MpClientEvent, MpPlayerPose, MpServerEvent, TrackId } from './types';

export type MpConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private playerId: string | null = null;
  private status: MpConnectionStatus = 'disconnected';
  private listeners = new Set<(event: MpServerEvent) => void>();
  private statusListeners = new Set<(status: MpConnectionStatus) => void>();
  private lastPoseSentAt = 0;
  private reconnectTimer: number | null = null;
  private manualClose = false;

  getPlayerId(): string | null {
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

  private setStatus(next: MpConnectionStatus) {
    if (this.status === next) return;
    this.status = next;
    for (const cb of this.statusListeners) {
      cb(next);
    }
  }

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.manualClose = false;
    this.setStatus('connecting');
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.setStatus('connected');
      };

      ws.onmessage = (evt) => {
        if (this.ws !== ws) return;
        try {
          const parsed = JSON.parse(String(evt.data)) as MpServerEvent;
          if (parsed.type === 'welcome') {
            this.playerId = parsed.playerId;
          }
          for (const cb of this.listeners) {
            cb(parsed);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        this.setStatus('error');
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        this.setStatus('disconnected');
        if (!this.manualClose && this.reconnectTimer === null) {
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
          }, 2000);
        }
      };
    } catch {
      this.setStatus('error');
    }
  }

  disconnect(): void {
    this.manualClose = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.playerId = null;
    this.setStatus('disconnected');
  }

  private send(event: MpClientEvent): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify(event));
    return true;
  }

  createRoom(opts: { nickname: string; carId: CarId; color: string; rating: number; trackId: TrackId }): boolean {
    return this.send({ type: 'room:create', ...opts });
  }

  joinRoom(opts: { code: string; nickname: string; carId: CarId; color: string; rating: number }): boolean {
    return this.send({ type: 'room:join', ...opts });
  }

  leaveRoom(): boolean {
    return this.send({ type: 'room:leave' });
  }

  selectTrack(trackId: TrackId): boolean {
    return this.send({ type: 'room:selectTrack', trackId });
  }

  setCollisions(enabled: boolean): boolean {
    return this.send({ type: 'room:setCollisions', enabled });
  }

  updatePlayer(opts: { nickname?: string; carId?: CarId; color?: string; rating?: number }): boolean {
    return this.send({ type: 'room:updatePlayer', ...opts });
  }

  toggleReady(ready: boolean): boolean {
    return this.send({ type: 'room:toggleReady', ready });
  }

  startRace(): boolean {
    return this.send({ type: 'room:start' });
  }

  resetRoom(): boolean {
    return this.send({ type: 'room:reset' });
  }

  sendPose(pose: Omit<MpPlayerPose, 'playerId'>): void {
    const now = performance.now();
    if (now - this.lastPoseSentAt < 48) return; // ~20Hz
    this.lastPoseSentAt = now;
    this.send({ type: 'race:pose', pose });
  }

  sendFinish(finishTimeSec: number, penaltySec: number): boolean {
    return this.send({ type: 'race:finish', finishTimeSec, penaltySec });
  }
}
