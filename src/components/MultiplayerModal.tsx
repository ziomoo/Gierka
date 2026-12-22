import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Flag,
  LogOut,
  Play,
  RefreshCw,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { CAR_CATALOG, RACE_TRACK_IDS, TRACK_CATALOG } from '../game/catalog';
import { MpConnectionStatus, normalizeRoomSlug } from '../game/multiplayer';
import { computeCarStats } from '../game/physics';
import { computeCarRating, getRatingTierInfo } from '../game/rating';
import { getAutoPresetForEvent } from '../game/progress';
import { CarId, MpRoomState, PlayerProgress, TrackId } from '../game/types';

interface MultiplayerModalProps {
  open: boolean;
  status: MpConnectionStatus;
  myPlayerId: string | null;
  room: MpRoomState | null;
  errorMessage: string | null;
  progress: PlayerProgress;
  selectedCarId: CarId;
  onClose: () => void;
  onClearError: () => void;
  onSelectCar: (carId: CarId) => void;
  onCreateRoom: (trackId: TrackId, roomName?: string) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onSelectTrack: (trackId: TrackId) => void;
  onSetCollisions?: (enabled: boolean) => void;
  onToggleReady: (ready: boolean) => void;
  onStartRace: () => void;
  onResetRoom: () => void;
  onUpdateNickname: (nickname: string) => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  open,
  status,
  myPlayerId,
  room,
  errorMessage,
  progress,
  selectedCarId,
  onClose,
  onClearError,
  onSelectCar,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSelectTrack,
  onSetCollisions,
  onToggleReady,
  onStartRace,
  onResetRoom,
  onUpdateNickname,
}) => {
  const [createRoomName, setCreateRoomName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [createTrackId, setCreateTrackId] = useState<TrackId>(RACE_TRACK_IDS[0]);
  const [copied, setCopied] = useState(false);

  const ownedCars = useMemo(() => {
    const unique = Array.from(new Set(progress.ownedCars));
    return unique.filter((id) => Boolean(CAR_CATALOG[id]));
  }, [progress.ownedCars]);

  const carRatings = useMemo(() => {
    const map: Partial<Record<CarId, number>> = {};
    for (const id of ownedCars) {
      const preset = getAutoPresetForEvent('race');
      const build = progress.carBuilds[id]?.[preset];
      const stats = computeCarStats(id, build, 'campaign', progress.sandboxGierkowoz, progress);
      map[id] = computeCarRating(stats);
    }
    return map;
  }, [ownedCars, progress]);

  if (!open) return null;

  const isHost = Boolean(room && myPlayerId && room.hostId === myPlayerId);
  const myRoomPlayer = room?.players.find((p) => p.id === myPlayerId) ?? null;
  const activeTrackId: TrackId = room ? room.trackId : createTrackId;
  const activeTrack = TRACK_CATALOG[activeTrackId];
  const allReady = room ? room.players.every((p) => p.isHost || p.ready) : false;

  const handleCopyCode = () => {
    if (!room) return;
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeRoomSlug(joinCode);
    if (clean.length < 2) return;
    onClearError();
    onJoinRoom(joinCode.trim());
  };

  const sortedStandings = room
    ? [...room.players].sort((a, b) => {
        if (a.finished && b.finished) {
          return (a.finishTimeSec ?? 9999) + a.penaltySec - ((b.finishTimeSec ?? 9999) + b.penaltySec);
        }
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.totalProgress - a.totalProgress;
      })
    : [];

  return (
    <div
      data-testid="multiplayer-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6"
    >
      <div className="relative flex w-full max-w-5xl max-h-[92vh] flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-[#12151b] text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 bg-[#171b23] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-black uppercase tracking-wider text-white">
                Tryb Multiplayer
              </h2>
              <p className="text-[11px] font-medium text-zinc-400">
                Supabase Realtime (Broadcast + Presence) · wpisz nazwę pokoju i ścigaj się na żywo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider ${
                status === 'connected'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : status === 'connecting'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              }`}
            >
              {status === 'connected' ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span>
                {status === 'connected'
                  ? 'Połączono'
                  : status === 'connecting'
                    ? 'Łączenie...'
                    : 'Rozłączono'}
              </span>
            </div>
            <button
              onClick={onClose}
              aria-label="Zamknij multiplayer"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700 hover:text-white transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Error banner */}
        {errorMessage && (
          <div className="flex items-center justify-between gap-3 border-b border-rose-500/40 bg-rose-950/60 px-5 py-2.5 text-xs font-semibold text-rose-200">
            <span>{errorMessage}</span>
            <button onClick={onClearError} className="text-rose-300 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {!room ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Create Room Card */}
              <div className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-[#181c24] p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black uppercase tracking-wider text-amber-400">
                    Utwórz pokój
                  </h3>
                  <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-300">
                    Maks. 8 graczy
                  </span>
                </div>

                <label className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                  Twój nick w wyścigu
                  <input
                    type="text"
                    maxLength={20}
                    value={progress.nickname}
                    onChange={(e) => onUpdateNickname(e.target.value)}
                    placeholder="Wpisz nick"
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-[#101319] px-3 py-2 text-sm font-semibold text-white outline-none focus:border-amber-500"
                  />
                </label>

                <label className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                  Nazwa pokoju (opcjonalna — lub losowy kod)
                  <input
                    type="text"
                    data-testid="mp-create-name-input"
                    maxLength={28}
                    value={createRoomName}
                    onChange={(e) => setCreateRoomName(e.target.value)}
                    placeholder="np. wieczor-drift (puste = kod losowy)"
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-[#101319] px-3 py-2 text-sm font-semibold text-white outline-none focus:border-amber-500"
                  />
                </label>

                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                    Wybierz mapę wyścigu (wszystkie {RACE_TRACK_IDS.length} torów)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-1">
                    {RACE_TRACK_IDS.map((tid) => {
                      const t = TRACK_CATALOG[tid];
                      const active = createTrackId === tid;
                      return (
                        <button
                          key={tid}
                          type="button"
                          onClick={() => setCreateTrackId(tid)}
                          className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition ${
                            active
                              ? 'border-amber-400 bg-amber-500/15 text-white'
                              : 'border-zinc-800 bg-[#11141a] text-zinc-300 hover:border-zinc-600'
                          }`}
                        >
                          <span className="text-xs font-bold leading-tight">{t.name}</span>
                          <span className="text-[10px] text-zinc-400">{t.laps} okr. · {t.lengthLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="mp-create-room-btn"
                  disabled={status !== 'connected'}
                  onClick={() => {
                    onClearError();
                    onCreateRoom(createTrackId, createRoomName.trim() || undefined);
                  }}
                  className="mt-auto flex items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-black uppercase tracking-wider text-zinc-950 hover:bg-amber-400 disabled:opacity-40 transition"
                >
                  <Crown className="h-4 w-4" />
                  <span>Utwórz / Otwórz pokój</span>
                </button>
              </div>

              {/* Join Room Card */}
              <form
                onSubmit={handleJoinSubmit}
                className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-[#181c24] p-4"
              >
                <h3 className="text-sm font-black uppercase tracking-wider text-sky-400">
                  Dołącz do pokoju
                </h3>
                <p className="text-xs text-zinc-400">
                  Wpisz nazwę lub kod pokoju podany przez znajomego — połączycie się bezpośrednio przez Supabase Realtime (Presence + Broadcast).
                </p>

                <label className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                  Nazwa lub kod pokoju
                  <input
                    type="text"
                    data-testid="mp-join-code-input"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.slice(0, 32))}
                    placeholder="np. wieczor-drift lub AB7K9M"
                    maxLength={32}
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-[#101319] px-4 py-3 text-center font-mono text-xl font-black tracking-wider text-amber-300 outline-none focus:border-sky-400"
                  />
                </label>

                <div className="mt-auto flex flex-col gap-2">
                  <button
                    type="submit"
                    data-testid="mp-join-room-btn"
                    disabled={status !== 'connected' || normalizeRoomSlug(joinCode).length < 2}
                    className="flex items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-black uppercase tracking-wider text-zinc-950 hover:bg-sky-400 disabled:opacity-40 transition"
                  >
                    <Users className="h-4 w-4" />
                    <span>Dołącz do sesji</span>
                  </button>
                </div>
              </form>

              {/* Owned car quick picker */}
              <div className="lg:col-span-2 rounded-xl border border-zinc-800 bg-[#181c24] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-black uppercase tracking-wider text-zinc-300">
                    Twój samochód (odblokowane w kampanii: {ownedCars.length})
                  </h3>
                  <span className="text-xs font-bold text-amber-400">
                    Wybrano: {CAR_CATALOG[selectedCarId]?.shortName}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 max-h-40 overflow-y-auto pr-1">
                  {ownedCars.map((cid) => {
                    const car = CAR_CATALOG[cid];
                    const active = selectedCarId === cid;
                    const rating = carRatings[cid] ?? 0;
                    const cls = getRatingTierInfo(rating);
                    return (
                      <button
                        key={cid}
                        type="button"
                        onClick={() => onSelectCar(cid)}
                        className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                          active
                            ? 'border-amber-400 bg-amber-500/15 text-white'
                            : 'border-zinc-800 bg-[#11141a] text-zinc-300 hover:border-zinc-600'
                        }`}
                      >
                        <div className="min-w-0 pr-1">
                          <div className="truncate text-[11px] font-bold">{car.shortName}</div>
                          <div className="text-[10px] text-zinc-400">{car.defaultDrivetrain} · {rating}</div>
                        </div>
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-black"
                          style={{ backgroundColor: `${cls.color}22`, color: cls.color }}
                        >
                          {cls.code}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            /* INSIDE ROOM LOBBY / RESULTS */
            <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
              {/* Left: Room Code + Roster */}
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-[#1b1f29] px-4 py-3">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
                      Pokój Realtime (podaj znajomym)
                    </div>
                    <div
                      data-testid="mp-room-code"
                      className="font-mono text-2xl sm:text-3xl font-black tracking-wider text-white break-all"
                    >
                      {room.roomName || room.code}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/25 transition"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copied ? 'Skopiowano' : 'Kopiuj kod'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onLeaveRoom}
                      className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-bold text-zinc-300 hover:bg-rose-900/50 hover:text-rose-200 transition"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Wyjdź</span>
                    </button>
                  </div>
                </div>

                {/* Roster */}
                <div className="rounded-xl border border-zinc-800 bg-[#181c24] p-3.5">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-black uppercase tracking-wider text-zinc-300">
                      {room.phase === 'finished' ? 'Wyniki wyścigu' : `Gracze w pokoju (${room.players.length}/8)`}
                    </h3>
                    <span className="text-[11px] font-bold text-sky-400">
                      Tor: {activeTrack?.name} · {activeTrack?.laps} okr.
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    {(room.phase === 'finished' ? sortedStandings : room.players).map((p, idx) => {
                      const cls = getRatingTierInfo(p.rating);
                      const isMe = p.id === myPlayerId;
                      return (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                            isMe ? 'border-amber-500/50 bg-amber-500/10' : 'border-zinc-800 bg-[#11141a]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-5 text-center font-mono text-xs font-black text-zinc-400">
                              {idx + 1}.
                            </span>
                            <div
                              className="h-3 w-3 shrink-0 rounded-full border border-white/20"
                              style={{ backgroundColor: p.color }}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs font-bold text-white truncate">
                                <span className="truncate">{p.nickname}</span>
                                {p.isHost && <Crown className="h-3 w-3 text-amber-400 shrink-0" />}
                                {isMe && (
                                  <span className="rounded bg-amber-500/20 px-1 text-[9px] font-black text-amber-300">
                                    TY
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-zinc-400 truncate">
                                {CAR_CATALOG[p.carId]?.shortName ?? p.carId} ·{' '}
                                <span style={{ color: cls.color }}>
                                  {cls.code} {p.rating}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            {room.phase === 'finished' && p.finishTimeSec !== null ? (
                              <div className="font-mono text-xs font-black text-emerald-400">
                                {(p.finishTimeSec + p.penaltySec).toFixed(2)}s
                                {p.penaltySec > 0 && (
                                  <span className="ml-1 text-[10px] text-rose-400">(+{p.penaltySec}s)</span>
                                )}
                              </div>
                            ) : (
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                                  p.isHost || p.ready
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    : 'bg-zinc-800 text-zinc-400'
                                }`}
                              >
                                {p.isHost ? 'Host' : p.ready ? 'Gotowy' : 'Czeka'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Collision toggle (host controlled, visible to all) */}
                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-[#181c24] px-3.5 py-2.5">
                  <div>
                    <div className="text-xs font-black uppercase tracking-wider text-zinc-200">
                      Kolizje między graczami
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      {isHost
                        ? 'Jako host możesz włączyć kontakt fizyczny lub tryb duchów.'
                        : 'Ustawienie kontrolowane przez hosta pokoju.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="mp-collisions-toggle"
                    disabled={!isHost || room.phase !== 'lobby'}
                    onClick={() => onSetCollisions?.(!(room.collisionsEnabled ?? true))}
                    className={`rounded-lg border px-3 py-1.5 text-[11px] font-black uppercase tracking-wider transition disabled:opacity-65 cursor-pointer ${
                      (room.collisionsEnabled ?? true)
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {(room.collisionsEnabled ?? true) ? 'WŁĄCZONE' : 'WYŁĄCZONE'}
                  </button>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  {room.phase === 'lobby' && isHost && (
                    <button
                      type="button"
                      data-testid="mp-start-race-btn"
                      onClick={onStartRace}
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-black uppercase tracking-wider text-zinc-950 hover:bg-amber-400 transition"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      <span>
                        {allReady || room.players.length === 1
                          ? 'Rozpocznij wyścig'
                          : 'Startuj mimo niegotowych'}
                      </span>
                    </button>
                  )}
                  {room.phase === 'lobby' && !isHost && (
                    <button
                      type="button"
                      onClick={() => onToggleReady(!myRoomPlayer?.ready)}
                      className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-black uppercase tracking-wider transition ${
                        myRoomPlayer?.ready
                          ? 'border border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                          : 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                      }`}
                    >
                      <Flag className="h-4 w-4" />
                      <span>{myRoomPlayer?.ready ? 'Anuluj gotowość' : 'Jestem gotowy'}</span>
                    </button>
                  )}
                  {room.phase === 'finished' && isHost && (
                    <button
                      type="button"
                      onClick={onResetRoom}
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-black uppercase tracking-wider text-zinc-950 hover:bg-amber-400 transition"
                    >
                      <RefreshCw className="h-4 w-4" />
                      <span>Wróć do lobby (rewanż)</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Right: Track & Car Selection */}
              <div className="flex flex-col gap-3">
                <div className="rounded-xl border border-zinc-800 bg-[#181c24] p-3.5">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-black uppercase tracking-wider text-zinc-300">
                      Mapa wyścigu
                    </h3>
                    <span className="text-[10px] font-semibold text-zinc-500">
                      {isHost ? 'Wybiera host' : 'Tylko host zmienia'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
                    {RACE_TRACK_IDS.map((tid) => {
                      const t = TRACK_CATALOG[tid];
                      const active = room.trackId === tid;
                      return (
                        <button
                          key={tid}
                          type="button"
                          disabled={!isHost || room.phase !== 'lobby'}
                          onClick={() => onSelectTrack(tid)}
                          className={`rounded-lg border px-2 py-1.5 text-left transition disabled:opacity-65 ${
                            active
                              ? 'border-amber-400 bg-amber-500/15 text-white'
                              : 'border-zinc-800 bg-[#11141a] text-zinc-400 hover:border-zinc-600'
                          }`}
                        >
                          <div className="truncate text-[11px] font-bold">{t.name}</div>
                          <div className="text-[9px] text-zinc-400">{t.laps} okr.</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800 bg-[#181c24] p-3.5">
                  <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-zinc-300">
                    Twoje auto (odblokowane w kampanii)
                  </h3>
                  <div className="flex flex-col gap-1 max-h-48 overflow-y-auto pr-1">
                    {ownedCars.map((cid) => {
                      const car = CAR_CATALOG[cid];
                      const active = selectedCarId === cid;
                      const rating = carRatings[cid] ?? 0;
                      const cls = getRatingTierInfo(rating);
                      return (
                        <button
                          key={cid}
                          type="button"
                          disabled={room.phase !== 'lobby'}
                          onClick={() => onSelectCar(cid)}
                          className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                            active
                              ? 'border-amber-400 bg-amber-500/15 text-white'
                              : 'border-zinc-800 bg-[#11141a] text-zinc-300 hover:border-zinc-600'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="truncate text-[11px] font-bold">{car.shortName}</div>
                            <div className="text-[10px] text-zinc-400">{car.defaultDrivetrain}</div>
                          </div>
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-black"
                            style={{ backgroundColor: `${cls.color}22`, color: cls.color }}
                          >
                            {cls.code} {rating}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
