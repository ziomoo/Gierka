import React from 'react';
import {
  Award,
  Car,
  CheckCircle2,
  Compass,
  Crown,
  Flame,
  GraduationCap,
  Lock,
  Play,
  Settings,
  ShieldAlert,
  Swords,
  Trophy,
  Users,
  Wrench,
} from 'lucide-react';
import {
  CAR_CATALOG,
  CAR_ORDER,
  DRIFT_TRACK_IDS,
  GIEREK_BOSS_PORTRAIT,
  MAX_DIFFICULTY,
  RACE_TRACK_IDS,
  TRACK_CATALOG,
} from '../game/catalog';
import { CAR_GAUGE_THEMES } from '../game/gaugesConfig';
import { computeCarStats, DRIFT_ACADEMY_DRILLS } from '../game/physics';
import {
  getAutoPresetForEvent,
  getTrackUnlockLevel,
  isTrackUnlockedForMode,
  xpRequiredForLevel,
} from '../game/progress';
import {
  computeCarRating,
  computeRatingPayoutMultiplier,
  estimateAverageRivalRatingForDifficulty,
  getRatingTierInfo,
  MAX_CAR_RATING,
} from '../game/rating';
import { formatKeyCode } from '../game/settings';
import { DriftDrillId, EventType, GameMode, PlayerProgress, TrackId } from '../game/types';

export type HubTab = EventType | 'boss';

const BOSS_ARENA_TRACKS: TrackId[] = ['nowa_huta_loop', 'katowice_spodek', 'zelbet_master'];

const TrackPreviewSvg: React.FC<{ points: Array<{ x: number; z: number }>; active: boolean; accent?: string }> = ({
  points,
  active,
  accent = '#f59e0b',
}) => {
  if (!points || points.length < 3) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxZ - minZ);
  const pad = 6;
  const view = 48;
  const scale = (view - pad * 2) / Math.max(w, h);
  const ox = (view - w * scale) * 0.5;
  const oz = (view - h * scale) * 0.5;
  const pts = points.map((p) => `${(ox + (p.x - minX) * scale).toFixed(1)},${(oz + (p.z - minZ) * scale).toFixed(1)}`).join(' ');
  const sx = ox + (points[0].x - minX) * scale;
  const sz = oz + (points[0].z - minZ) * scale;

  return (
    <svg
      viewBox={`0 0 ${view} ${view}`}
      className="w-11 h-11 shrink-0 rounded-lg bg-[#0b0f16] border border-white/8"
      aria-hidden="true"
    >
      <polygon
        points={pts}
        fill="none"
        stroke={active ? accent : '#475569'}
        strokeWidth={active ? 2.8 : 2.1}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={sx} cy={sz} r={active ? 2.8 : 2.1} fill={active ? '#f8fafc' : '#94a3b8'} />
    </svg>
  );
};

interface MainHubProps {
  mode: GameMode;
  hubTab: HubTab;
  selectedTrack: TrackId;
  selectedDrill: DriftDrillId;
  difficulty: number;
  progress: PlayerProgress;
  onChangeMode: (m: GameMode) => void;
  onChangeHubTab: (t: HubTab) => void;
  onSelectTrack: (t: TrackId) => void;
  onSelectDrill: (d: DriftDrillId) => void;
  onChangeDifficulty: (d: number) => void;
  onOpenGarage: () => void;
  onOpenXpPerks: () => void;
  onOpenTutorial: () => void;
  onOpenSettings: () => void;
  onOpenLeaderboards: () => void;
  onOpenMultiplayer: () => void;
  onLaunchRun: () => void;
  onLaunchBossDuel: () => void;
  onEditNickname: (nick: string) => void;
}

export const MainHub: React.FC<MainHubProps> = ({
  mode,
  hubTab,
  selectedTrack,
  selectedDrill,
  difficulty,
  progress,
  onChangeMode,
  onChangeHubTab,
  onSelectTrack,
  onSelectDrill,
  onChangeDifficulty,
  onOpenGarage,
  onOpenXpPerks,
  onOpenTutorial,
  onOpenSettings,
  onOpenLeaderboards,
  onOpenMultiplayer,
  onLaunchRun,
  onLaunchBossDuel,
  onEditNickname,
}) => {
  const isDriftAcademy = mode === 'drift_tutorial';
  const isTraining = mode === 'training';
  const isBossTab = !isDriftAcademy && !isTraining && hubTab === 'boss';
  const trackIds = hubTab === 'drift' ? DRIFT_TRACK_IDS : RACE_TRACK_IDS;
  const activeTrack = isDriftAcademy ? TRACK_CATALOG.drift_academy : TRACK_CATALOG[selectedTrack];
  const autoPreset = isDriftAcademy ? 'drift' : isBossTab ? 'race' : getAutoPresetForEvent(activeTrack.eventType);
  const currentCar = CAR_CATALOG[progress.selectedCar];
  const build = progress.carBuilds[progress.selectedCar][autoPreset];
  const stats = computeCarStats(progress.selectedCar, build, mode, progress.sandboxGierkowoz, progress);
  const playerRating = computeCarRating(stats);
  const ratingTier = getRatingTierInfo(playerRating);
  const estRivalRating = isBossTab
    ? 4400
    : estimateAverageRivalRatingForDifficulty(difficulty);
  const payoutPreview = computeRatingPayoutMultiplier(playerRating, estRivalRating);
  const reqXp = xpRequiredForLevel(progress.level);
  const beatenLvl = progress.campaignProgress[selectedTrack] || 0;
  const selectedUnlockLvl = getTrackUnlockLevel(selectedTrack);
  const selectedTrackUnlocked = isDriftAcademy || isTrackUnlockedForMode(selectedTrack, progress.level, mode);
  const keys = progress.settings.keyBindings;

  return (
    <div className="fixed inset-0 z-30 flex flex-col justify-between gap-2.5 p-2.5 sm:p-5 overflow-y-auto lg:overflow-hidden pointer-events-auto lg:pointer-events-none zelbet-scroll">
      {/* Top Paddock Command Bar */}
      <header className="pointer-events-auto flex flex-wrap lg:flex-nowrap items-center justify-between gap-1.5 sm:gap-2 zelbet-panel rounded-xl px-2.5 sm:px-3.5 py-1.5 sm:py-2 shrink-0 min-w-0">
        {/* Left: Brand Lockup & Driver Name */}
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          <div className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <svg viewBox="0 0 28 24" className="w-5 h-4 sm:w-6 sm:h-5 shrink-0" aria-hidden="true">
              <polygon points="1,12 10,1 18,1 9,12 18,23 10,23" fill="#f59e0b" />
              <polygon points="12,12 19,4 26,4 19,12 26,20 19,20" fill="#38bdf8" opacity="0.9" />
            </svg>
            <span className="font-display italic text-sm sm:text-base font-bold tracking-[0.05em] text-white">
              ETERNITE <span className="text-[#f59e0b]">RACING</span>
            </span>
          </div>
          <div className="h-4 w-px bg-white/12 hidden sm:block" />
          <div className="flex items-center gap-1.5">
            <label htmlFor="hub-nick" className="text-[10px] font-medium uppercase tracking-[0.1em] text-[#94a3b8] hidden 2xl:inline whitespace-nowrap">
              Kierowca
            </label>
            <input
              id="hub-nick"
              type="text"
              maxLength={18}
              value={progress.nickname}
              onChange={(e) => onEditNickname(e.target.value)}
              className="w-20 sm:w-24 bg-[#0b1019] border border-white/12 focus:border-[#f59e0b] rounded-md px-2 py-1 text-[11px] font-semibold text-white outline-none transition-colors"
            />
          </div>
        </div>

        {/* Center: 4 Modes Selector */}
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-0.5 zelbet-surface-inset p-0.5 sm:p-1 rounded-lg shrink-0">
          <button
            type="button"
            data-testid="mode-campaign"
            onClick={() => onChangeMode('campaign')}
            className={`px-2 py-1 rounded-md font-display font-bold text-[10.5px] uppercase tracking-wide whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              mode === 'campaign' ? 'bg-[#f59e0b] text-[#0b0e14]' : 'text-[#94a3b8] hover:text-white'
            }`}
          >
            Kampania
          </button>
          <button
            type="button"
            data-testid="mode-sandbox"
            onClick={() => onChangeMode('sandbox')}
            className={`px-2 py-1 rounded-md font-display font-bold text-[10.5px] uppercase tracking-wide whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              mode === 'sandbox' ? 'bg-[#38bdf8] text-[#0b0e14]' : 'text-[#94a3b8] hover:text-white'
            }`}
          >
            Sandbox
          </button>
          <button
            type="button"
            data-testid="mode-training"
            onClick={() => onChangeMode('training')}
            className={`px-2 py-1 rounded-md font-display font-bold text-[10.5px] uppercase tracking-wide whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              mode === 'training' ? 'bg-[#22c55e] text-[#0b0e14]' : 'text-[#94a3b8] hover:text-white'
            }`}
          >
            Trening
          </button>
          <button
            type="button"
            data-testid="mode-drift-tutorial"
            onClick={() => onChangeMode('drift_tutorial')}
            className={`px-2 py-1 rounded-md font-display font-bold text-[10.5px] uppercase tracking-wide whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              mode === 'drift_tutorial' ? 'bg-[#a78bfa] text-[#0b0e14]' : 'text-[#94a3b8] hover:text-white'
            }`}
          >
            Akademia Driftu
          </button>
        </div>

        {/* Right: Career Telemetry + Leaderboards + Tutorial + Settings */}
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 shrink-0">
          {mode === 'campaign' ? (
            <div className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
              <span className="font-mono-tech font-bold text-xs text-[#4ade80] tabular-nums">
                {progress.cash.toLocaleString('pl-PL')} PLN
              </span>
              <span className="text-white/20 hidden sm:inline">·</span>
              <button
                type="button"
                onClick={onOpenXpPerks}
                className="flex items-center gap-1 text-[#e2e8f0] hover:text-[#fbbf24] font-semibold cursor-pointer transition-colors"
                title="Poziom i ulepszenia XP"
              >
                <Award className="w-3.5 h-3.5 text-[#f59e0b]" />
                <span className="tabular-nums">
                  Poz. {progress.level}
                  <span className="hidden 2xl:inline"> ({progress.xp}/{reqXp})</span>
                </span>
                {progress.skillPoints > 0 && (
                  <span className="text-[#f59e0b] font-bold">+{progress.skillPoints}</span>
                )}
              </button>
            </div>
          ) : (
            <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#38bdf8] hidden 2xl:block whitespace-nowrap">
              {mode === 'training'
                ? 'Linia + Duch'
                : mode === 'drift_tutorial'
                  ? '4 Ćwiczenia'
                  : 'Gierkowóz 10K'}
            </div>
          )}

          <div className="h-4 w-px bg-white/12 hidden sm:block" />

          <button
            type="button"
            data-testid="hub-multiplayer-btn"
            onClick={onOpenMultiplayer}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#112432] hover:bg-[#183347] border border-[#38bdf8]/55 text-[11px] font-display font-bold uppercase tracking-wide text-[#7dd3fc] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            title="Tryb Multiplayer Online"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Multiplayer</span>
          </button>

          <button
            type="button"
            data-testid="hub-leaderboards-btn"
            onClick={onOpenLeaderboards}
            className="zelbet-btn-ghost flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold text-[#e2e8f0] whitespace-nowrap shrink-0 cursor-pointer"
            title="Rekordy"
          >
            <Trophy className="w-3.5 h-3.5 text-[#f59e0b]" />
            <span className="hidden sm:inline">Rekordy</span>
          </button>

          <button
            type="button"
            onClick={onOpenTutorial}
            className="zelbet-btn-ghost flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold text-[#e2e8f0] whitespace-nowrap shrink-0 cursor-pointer"
            title="Poradnik Marka Wocha"
          >
            <GraduationCap className="w-3.5 h-3.5 text-[#38bdf8]" />
            <span className="hidden 2xl:inline">Marek Woch</span>
          </button>

          <button
            type="button"
            data-testid="hub-settings-btn"
            onClick={onOpenSettings}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#171e2d] hover:bg-[#222c42] border border-[#f59e0b]/45 text-[11px] font-semibold text-[#fbbf24] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Ustawienia</span>
          </button>
        </div>
      </header>

      {/* Middle Showcase Split */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 lg:gap-4 my-auto py-1 sm:py-2 items-start lg:items-end shrink-0">
        {/* Left Panel */}
        <section className="pointer-events-auto md:col-span-6 lg:col-span-5 zelbet-panel rounded-2xl overflow-hidden max-h-[60vh] lg:max-h-[64vh] flex flex-col">
          <div className="zelbet-hazard-bar h-0.5 w-full shrink-0" />
          <div className="p-3.5 sm:p-4 flex flex-col min-h-0 flex-1">
          {isDriftAcademy ? (
            <div className="space-y-3 overflow-y-auto zelbet-scroll pr-1">
              <div className="bg-[#151324] border border-[#a78bfa]/45 rounded-xl p-3.5">
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#c4b5fd]">
                  PRAKTYCZNY SAMOUCZEK DRIFTU
                </div>
                <h3 className="font-display text-lg font-bold text-white mt-0.5">
                  Akademia Driftu · 4 Ćwiczenia na Arenie
                </h3>
                <p className="text-[11px] text-[#cbd5e1] mt-1">
                  Bezpieczny betonowy plac z pachołkami i kręgami. Opanuj poślizg, kontrę kierownicą, gaz i przekładkę.
                </p>
              </div>

              <div className="space-y-2">
                {DRIFT_ACADEMY_DRILLS.map((drill) => {
                  const isSel = selectedDrill === drill.id;
                  const done = !!progress.driftAcademyCompleted[drill.id];
                  return (
                    <button
                      key={drill.id}
                      type="button"
                      data-testid={`drill-card-${drill.id}`}
                      onClick={() => onSelectDrill(drill.id)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                        isSel
                          ? 'bg-[#1c1830] border-[#a78bfa]'
                          : 'bg-[#11151d]/75 border-white/8 hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold text-sm text-white">{drill.title}</span>
                        {done && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-[#4ade80]">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Zaliczono
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#94a3b8] mt-1">{drill.goalText}</p>
                      <p className="text-[10.5px] text-[#c4b5fd] mt-0.5 italic">{drill.hintText}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              <div className={`grid ${isTraining ? 'grid-cols-2' : 'grid-cols-3'} gap-1 bg-[#12161f] p-1 rounded-xl border border-white/8 mb-3`}>
                <button
                  type="button"
                  onClick={() => {
                    onChangeHubTab('race');
                    if (TRACK_CATALOG[selectedTrack].eventType !== 'race') {
                      onSelectTrack(RACE_TRACK_IDS[0]);
                    }
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg font-display font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors ${
                    hubTab === 'race' ? 'bg-[#f59e0b] text-[#0b0e14]' : 'text-[#94a3b8] hover:text-white'
                  }`}
                >
                  <Trophy className="w-3.5 h-3.5" />
                  Wyścigi ({RACE_TRACK_IDS.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChangeHubTab('drift');
                    onSelectTrack(DRIFT_TRACK_IDS[0]);
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg font-display font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors ${
                    hubTab === 'drift' ? 'bg-[#38bdf8] text-[#0b0e14]' : 'text-[#94a3b8] hover:text-white'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5" />
                  Drift ({DRIFT_TRACK_IDS.length})
                </button>
                {!isTraining && (
                  <button
                    type="button"
                    data-testid="tab-boss-gierek"
                    onClick={() => {
                      onChangeHubTab('boss');
                      if (!BOSS_ARENA_TRACKS.includes(selectedTrack)) {
                        onSelectTrack('nowa_huta_loop');
                      }
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-lg font-display font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors ${
                      isBossTab
                        ? 'bg-[#dc2626] text-white'
                        : 'text-[#fca5a5] hover:bg-[#2a1518]'
                    }`}
                  >
                    <Crown className="w-3.5 h-3.5 text-[#fbbf24]" />
                    BOSS 1v1
                  </button>
                )}
              </div>

              {isBossTab ? (
                <div className="space-y-3 overflow-y-auto zelbet-scroll pr-1">
                  <div className="bg-[#161114] border border-[#dc2626]/45 rounded-xl p-3.5 flex gap-3.5 items-center">
                    <img
                      src={GIEREK_BOSS_PORTRAIT}
                      alt="Boss Edward Gierek"
                      className="w-20 h-24 rounded-lg object-cover border border-[#fbbf24]/70 shrink-0 grayscale contrast-125 bg-[#0b0e14]"
                    />
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#f87171]">
                        BOSS POJEDYNEK 1 NA 1{progress.bossGierekDefeated ? ' · POKONANY' : ''}
                      </div>
                      <h3 className="font-display text-lg font-bold text-white mt-0.5">
                        Edward Gierek
                      </h3>
                      <p className="text-[11px] text-[#cbd5e1] font-medium">
                        Gierkowóz „Pierwszy Sekretarz” (1850 KM)
                      </p>
                      <p className="text-[11px] italic text-[#94a3b8] mt-1 leading-snug">
                        „Pomożecie?! Zobaczmy, czy Twoje auto dotrzyma kroku budowie dekady!”
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-white/10 border-y border-white/10 py-2.5 text-center">
                    <div className="px-2">
                      <div className="text-[10px] uppercase tracking-wider text-[#94a3b8]">Nagroda za Wygraną</div>
                      <div className="font-mono-tech text-xs font-bold text-[#4ade80] mt-0.5 tabular-nums">
                        {mode === 'sandbox'
                          ? 'Honor Mistrza'
                          : progress.bossGierekDefeated
                            ? '+22 000 PLN · +850 XP'
                            : '+35 000 PLN · +1400 XP'}
                      </div>
                    </div>
                    <div className="px-2">
                      <div className="text-[10px] uppercase tracking-wider text-[#94a3b8]">Rekord Czasu 1v1</div>
                      <div className="font-mono-tech text-xs font-bold text-[#fbbf24] mt-0.5 tabular-nums">
                        {progress.bossDuelBestTimeSec ? `${progress.bossDuelBestTimeSec.toFixed(1)}s` : '—'}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#94a3b8] mb-1.5">
                      Arena Pojedynku 1v1
                    </div>
                    <div className="space-y-1.5">
                      {BOSS_ARENA_TRACKS.map((tId) => {
                        const t = TRACK_CATALOG[tId];
                        const isSel = selectedTrack === tId;
                        const unlockLvl = getTrackUnlockLevel(tId);
                        const unlocked = isTrackUnlockedForMode(tId, progress.level, mode);
                        return (
                          <button
                            key={tId}
                            type="button"
                            onClick={() => onSelectTrack(tId)}
                            className={`w-full flex items-center gap-3 text-left px-3 py-2 rounded-xl cursor-pointer transition-colors ${
                              isSel
                                ? 'bg-[#221619] border border-[#ef4444]/80'
                                : 'zelbet-card'
                            } ${!unlocked ? 'opacity-65' : ''}`}
                          >
                            <TrackPreviewSvg points={t.controlPoints} active={isSel} accent={unlocked ? '#ef4444' : '#64748b'} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-display font-bold text-sm text-white truncate flex items-center gap-1.5">
                                  {!unlocked && <Lock className="w-3.5 h-3.5 text-[#f59e0b] shrink-0" />}
                                  {t.name}
                                </span>
                                <span className="text-[11px] font-mono-tech text-[#f59e0b] shrink-0 tabular-nums">
                                  {unlocked ? t.lengthLabel : `Poz. ${unlockLvl}`}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#94a3b8] mt-0.5 line-clamp-1">
                                {unlocked ? t.subtitle : `Odblokuj w Kampanii na Poziomie ${unlockLvl} XP`}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5 overflow-y-auto zelbet-scroll pr-1">
                  {isTraining && (
                    <div className="mb-2 bg-[#0f1f17] border border-[#22c55e]/45 rounded-xl px-3.5 py-2 flex items-center gap-2.5 text-xs text-[#bbf7d0]">
                      <Compass className="w-4 h-4 text-[#4ade80] shrink-0" />
                      <span>
                        <strong>Trening z Linią Przejazdu:</strong> Czerwone/zielone strefy hamowania, wskazówki zakrętów i przejazd Ducha rekordu!
                      </span>
                    </div>
                  )}

                  {trackIds.map((tId, idx) => {
                    const t = TRACK_CATALOG[tId];
                    const isSel = selectedTrack === tId;
                    const unlockLvl = getTrackUnlockLevel(tId);
                    const unlocked = isTrackUnlockedForMode(tId, progress.level, mode);
                    const bestTime = progress.bestLapTimes?.[tId];
                    const progCount = progress.campaignProgress[tId] || 0;
                    const accentCol = t.eventType === 'drift' ? '#38bdf8' : '#f59e0b';
                    const best =
                      t.eventType === 'race'
                        ? isTraining
                          ? `Rekord: ${typeof bestTime === 'number' ? `${bestTime.toFixed(2)}s` : 'Brak'} · Duch: ${progress.ghostRuns?.[tId] ? 'Gotowy' : 'Po 1. przejeździe'}`
                          : `Ukończono ${progCount}/${MAX_DIFFICULTY}`
                        : `Rekord ${(progress.bestDriftScores[tId] || 0).toLocaleString('pl-PL')} pkt`;

                    return (
                      <button
                        key={tId}
                        type="button"
                        data-testid={`track-card-${tId}`}
                        onClick={() => onSelectTrack(tId)}
                        className={`w-full flex items-center gap-3 text-left px-3 py-2 rounded-xl cursor-pointer ${
                          isSel ? 'zelbet-card-active' : 'zelbet-card'
                        } ${!unlocked ? 'opacity-65' : ''}`}
                      >
                        <TrackPreviewSvg points={t.controlPoints} active={isSel} accent={unlocked ? accentCol : '#64748b'} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-mono-tech text-[11px] font-bold" style={{ color: unlocked ? accentCol : '#64748b' }}>
                                0{idx + 1}
                              </span>
                              {!unlocked && <Lock className="w-3.5 h-3.5 text-[#f59e0b] shrink-0" />}
                              <span className="font-display font-bold text-sm text-white truncate">{t.name}</span>
                            </div>
                            <span
                              className={`text-[10.5px] font-mono-tech shrink-0 tabular-nums ${
                                unlocked ? 'text-[#94a3b8]' : 'text-[#fbbf24] font-bold'
                              }`}
                            >
                              {unlocked ? t.lengthLabel : `Poz. ${unlockLvl}`}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#94a3b8] mt-0.5 line-clamp-1">
                            {unlocked ? t.subtitle : `Odblokuj: Poz. ${unlockLvl} XP (Twój poz. ${progress.level})`}
                          </p>
                          <div className="mt-1 flex items-center gap-2 text-[10px] font-medium tracking-wide text-[#cbd5e1]">
                            <span className="text-[#4ade80] tabular-nums">x{t.rewardMultiplier.toFixed(1)} nagród</span>
                            <span className="text-white/20">·</span>
                            <span className="truncate">{unlocked ? best : `Wymagany Poz. ${unlockLvl}`}</span>
                            {t.isElevatedZelbet && (
                              <>
                                <span className="text-white/20">·</span>
                                <span className="inline-flex items-center gap-1 text-[#f87171] shrink-0">
                                  <ShieldAlert className="w-3 h-3" />
                                  Bez barier
                                </span>
                              </>
                            )}
                          </div>
                          {t.eventType === 'race' && !isTraining && unlocked && (
                            <div className="mt-1.5 h-1 rounded-full bg-white/8 overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${(progCount / MAX_DIFFICULTY) * 100}%`,
                                  backgroundColor: progCount >= MAX_DIFFICULTY ? '#4ade80' : '#f59e0b',
                                }}
                              />
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
          </div>
        </section>

        <div className="hidden lg:block lg:col-span-3" />

        {/* Right Panel: Vehicle & Launch */}
        <section className="pointer-events-auto md:col-span-6 lg:col-span-4 zelbet-panel rounded-2xl overflow-hidden">
          <div className="zelbet-hazard-bar h-0.5 w-full" />
          <div className="p-3.5 sm:p-5 space-y-3 sm:space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#f59e0b]">
                AUTO-PRESET · {autoPreset === 'drift' ? 'DRIFT' : 'WYŚCIG'}
              </div>
              <h3 className="font-display text-2xl font-bold text-white mt-0.5 truncate">{currentCar.name}</h3>
              <div className="text-xs text-[#94a3b8] mt-0.5 truncate">
                Silnik: <span className="text-[#e2e8f0] font-medium">{stats.engineName}</span>
              </div>
            </div>
            <button
              type="button"
              data-testid="hub-garage-btn"
              onClick={onOpenGarage}
              className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#161b26] hover:bg-[#1f2636] border border-[#f59e0b]/45 text-xs font-display font-bold uppercase tracking-wider text-[#f59e0b] cursor-pointer transition-colors"
            >
              <Car className="w-3.5 h-3.5" />
              Garaż ({CAR_ORDER.length})
            </button>
          </div>

          <div
            data-testid="hub-car-rating"
            className="flex flex-wrap items-center justify-between gap-2 bg-[#12161f] border border-white/10 rounded-xl px-3 py-2"
          >
            <div className="flex items-center gap-2">
              <span
                className="w-7 h-7 rounded inline-flex items-center justify-center font-display font-bold text-sm text-[#0b0e14] shrink-0"
                style={{
                  backgroundColor: ratingTier.color,
                  boxShadow: ratingTier.code === 'Z' ? '0 0 14px rgba(232,121,249,0.7)' : undefined,
                }}
              >
                {ratingTier.code}
              </span>
              <div>
                <div className="text-[9px] uppercase tracking-wider text-[#94a3b8]">Ocena Auta (PI)</div>
                <div className="font-mono-tech text-sm font-bold text-white tabular-nums leading-none">
                  {playerRating}
                  <span className="text-[10px] text-[#64748b] font-normal"> / {MAX_CAR_RATING}</span>
                </div>
              </div>
            </div>
            {!isTraining && !isDriftAcademy && (isBossTab || activeTrack.eventType === 'race') && (
              <div className="text-right">
                <div className="text-[9px] uppercase tracking-wider text-[#94a3b8]">
                  Rywale śr. {estRivalRating}
                </div>
                <div
                  className={`font-mono-tech text-[11px] font-bold ${
                    payoutPreview.tier === 'penalty'
                      ? 'text-[#f87171]'
                      : payoutPreview.tier === 'bonus'
                        ? 'text-[#4ade80]'
                        : 'text-[#e2e8f0]'
                  }`}
                >
                  {mode === 'campaign' ? payoutPreview.label : `Klasa ${ratingTier.label}`}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="grid grid-cols-4 divide-x divide-white/10 border-y border-white/10 py-2.5 text-center">
              <div className="px-1">
                <div className="text-[9px] uppercase tracking-wider text-[#94a3b8]">Moc</div>
                <div className="font-mono-tech text-xs font-bold text-[#f59e0b] mt-0.5 tabular-nums">{stats.horsepower} KM</div>
              </div>
              <div className="px-1">
                <div className="text-[9px] uppercase tracking-wider text-[#94a3b8]">Moment</div>
                <div className="font-mono-tech text-xs font-bold text-white mt-0.5 tabular-nums">{stats.torqueNm} Nm</div>
              </div>
              <div className="px-1">
                <div className="text-[9px] uppercase tracking-wider text-[#94a3b8]">Napęd</div>
                <div className="font-mono-tech text-xs font-bold text-[#38bdf8] mt-0.5">{stats.drivetrain}</div>
              </div>
              <div className="px-1">
                <div className="text-[9px] uppercase tracking-wider text-[#94a3b8]">V-Max</div>
                <div className="font-mono-tech text-xs font-bold text-white mt-0.5 tabular-nums">{Math.round(stats.maxSpeedKmh)}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-[10px]">
              <div>
                <div className="flex items-center justify-between gap-1.5 text-[#94a3b8] mb-1">
                  <span className="whitespace-nowrap shrink-0">Zegary</span>
                  <span className="font-semibold text-[#e2e8f0] truncate max-w-[115px]">
                    {CAR_GAUGE_THEMES[progress.selectedCar].clusterTitle}
                  </span>
                </div>
                <div className="h-1 bg-[#181d26] rounded-full overflow-hidden">
                  <div
                    className="h-full transition-all"
                    style={{
                      width: `${Math.min(100, Math.max(18, (stats.horsepower / 1200) * 100))}%`,
                      backgroundColor: CAR_GAUGE_THEMES[progress.selectedCar].accentColor,
                    }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[#94a3b8] mb-1">
                  <span>Przyczepność</span>
                  <span className="font-mono-tech font-semibold text-[#4ade80]">{stats.grip.toFixed(2)}x</span>
                </div>
                <div className="h-1 bg-[#181d26] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#4ade80] transition-all"
                    style={{ width: `${Math.min(100, (stats.grip / 2.2) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {!isBossTab && !isTraining && !isDriftAcademy && activeTrack.eventType === 'race' && (
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-[#cbd5e1] mb-1.5">
                <span>Poziom · {activeTrack.difficultyLabels[difficulty - 1] || `Poz. ${difficulty}`}</span>
                <span className="font-mono-tech text-[#f59e0b]">{difficulty}/{MAX_DIFFICULTY}</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {Array.from({ length: MAX_DIFFICULTY }, (_, idx) => idx + 1).map((lvl) => {
                  const lockedInCampaign = mode === 'campaign' && lvl > beatenLvl + 1;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      disabled={lockedInCampaign}
                      onClick={() => onChangeDifficulty(lvl)}
                      className={`py-1.5 rounded-lg font-display font-bold text-xs cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors ${
                        difficulty === lvl
                          ? 'bg-[#f59e0b] text-[#0b0e14]'
                          : 'bg-[#141923] text-[#cbd5e1] hover:bg-[#1e2533] border border-white/8'
                      }`}
                    >
                      Poz. {lvl}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenGarage}
            className="w-full py-2 rounded-lg bg-[#12161f] hover:bg-[#1a202e] border border-white/10 flex items-center justify-center gap-2 text-xs font-medium text-[#cbd5e1] cursor-pointer transition-colors"
          >
            <Wrench className="w-3.5 h-3.5 text-[#38bdf8]" />
            Edytuj Build „{autoPreset === 'drift' ? 'DRIFT' : 'WYŚCIG'}” lub Zmień Auto
          </button>

          {!selectedTrackUnlocked ? (
            <button
              type="button"
              data-start="true"
              disabled
              className="w-full py-3.5 rounded-xl bg-[#252a36] text-[#94a3b8] border border-white/10 font-display font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-not-allowed"
            >
              <Lock className="w-4 h-4 text-[#f59e0b]" />
              Wymagany Poz. {selectedUnlockLvl} XP (Twój poz. {progress.level})
            </button>
          ) : isBossTab ? (
            <button
              type="button"
              data-start="true"
              onClick={onLaunchBossDuel}
              className="w-full py-3.5 rounded-xl bg-[#dc2626] hover:bg-[#ef4444] text-white font-display font-bold text-base uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Swords className="w-5 h-5 text-[#fbbf24]" />
              Pojedynek 1v1 z Edwardem Gierkiem
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onLaunchRun}
              className={`w-full py-3.5 rounded-xl font-display font-bold text-base uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                isDriftAcademy
                  ? 'bg-[#a78bfa] hover:bg-[#c4b5fd] text-[#0b0e14]'
                  : isTraining
                    ? 'bg-[#22c55e] hover:bg-[#4ade80] text-[#0b0e14]'
                    : 'bg-[#f59e0b] hover:bg-[#fbbf24] text-[#0b0e14] zelbet-cta'
              }`}
            >
              <Play className="w-5 h-5 fill-current" />
              {isDriftAcademy
                ? 'Rozpocznij Ćwiczenie Driftu'
                : isTraining
                  ? 'Rozpocznij Trening z Linią i Duchem'
                  : activeTrack.eventType === 'drift'
                    ? 'Wyjedź na Arenę Drift'
                    : 'Startuj Wyścig (8 Aut)'}
            </button>
          )}
          </div>
        </section>
      </div>

      {/* Bottom Minimal Shortcut Strip */}
      <div className="hidden lg:block mx-auto zelbet-panel-soft px-4 py-1.5 rounded-lg text-center text-[11px] tracking-wide text-[#94a3b8] shrink-0">
        <span className="text-[#e2e8f0] font-semibold">
          {formatKeyCode(keys.throttle)}/{formatKeyCode(keys.steerLeft)}/{formatKeyCode(keys.brake)}/{formatKeyCode(keys.steerRight)}
        </span>{' '}
        Jazda · <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.handbrake)}</span> Ręczny ·{' '}
        <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.recover)}</span> Wróć na tor (+5s) ·{' '}
        <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.camera)}</span> Kamery ·{' '}
        <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.transmission)}</span> Skrzynia
      </div>
    </div>
  );
};
