import React, { useState } from 'react';
import {
  Award,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crown,
  Flame,
  GraduationCap,
  Lock,
  Map as MapIcon,
  Play,
  Settings,
  ShieldAlert,
  Swords,
  Target,
  Trophy,
  Users,
  Wrench,
} from 'lucide-react';
import {
  CAR_CATALOG,
  CAR_ORDER,
  DRIFT_TRACK_IDS,
  MAX_DIFFICULTY,
  RACE_TRACK_IDS,
  TRACK_CATALOG,
} from '../game/catalog';
import { CAR_GAUGE_THEMES } from '../game/gaugesConfig';
import { extractTrackCornerMarkers, getBonusObjectivesForTrack } from '../game/objectives';
import { computeCarStats, DRIFT_ACADEMY_DRILLS } from '../game/physics';
import {
  computeDriftReward,
  computeRaceReward,
  getAutoPresetForEvent,
  getLapRewardMultiplier,
  getTrackUnlockLevel,
  isTrackUnlockedForMode,
  RACE_LAP_OPTIONS,
  xpRequiredForLevel,
} from '../game/progress';
import {
  computeCarRating,
  computeRatingPayoutMultiplier,
  estimateAverageRivalRatingForDifficulty,
  getRatingTierInfo,
  MAX_CAR_RATING,
} from '../game/rating';
import { GamepadStatus, getGamepadGlyphs } from '../game/gamepad';
import { DriftDrillId, EventType, GameMode, PlayerProgress, TrackId } from '../game/types';
import { BossAvatar } from './BossAvatar';
import { ControllerGlyph } from './ControllerGlyph';

export type HubTab = EventType | 'boss';

const BOSS_ARENA_TRACKS: TrackId[] = ['nowa_huta_loop', 'katowice_spodek', 'zelbet_master'];

function computeXpMissingToLevel(currentLevel: number, currentXp: number, targetLevel: number): number {
  if (currentLevel >= targetLevel) return 0;
  let total = Math.max(0, xpRequiredForLevel(currentLevel) - currentXp);
  for (let lv = currentLevel + 1; lv < targetLevel; lv++) {
    total += xpRequiredForLevel(lv);
  }
  return total;
}

const TrackPreviewSvg: React.FC<{
  points: Array<{ x: number; y: number; z: number }>;
  active: boolean;
  accent?: string;
  showCorners?: boolean;
  large?: boolean;
}> = ({
  points,
  active,
  accent = '#f59e0b',
  showCorners = false,
  large = false,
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
  const view = large ? 160 : 48;
  const pad = large ? 16 : 6;
  const scale = (view - pad * 2) / Math.max(w, h);
  const ox = (view - w * scale) * 0.5;
  const oz = (view - h * scale) * 0.5;
  const pts = points
    .map((p) => `${(ox + (p.x - minX) * scale).toFixed(1)},${(oz + (p.z - minZ) * scale).toFixed(1)}`)
    .join(' ');
  const sx = ox + (points[0].x - minX) * scale;
  const sz = oz + (points[0].z - minZ) * scale;
  const corners = showCorners ? extractTrackCornerMarkers(points) : [];

  return (
    <svg
      viewBox={`0 0 ${view} ${view}`}
      className={
        large
          ? 'w-full h-28 sm:h-32 rounded-xl bg-[#090d14] border border-white/10'
          : 'w-14 h-12 shrink-0 rounded-lg bg-[#0b0f16] border border-white/8'
      }
      aria-hidden="true"
    >
      {large && (
        <defs>
          <pattern id="hub-map-grid" width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M 16 0 L 0 0 0 16" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="0.8" />
          </pattern>
        </defs>
      )}
      {large && <rect x="0" y="0" width={view} height={view} fill="url(#hub-map-grid)" />}
      <polygon
        points={pts}
        fill="none"
        stroke={active ? accent : '#475569'}
        strokeWidth={large ? 4.5 : active ? 2.8 : 2.1}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {corners.map((c) => {
        const cx = ox + (c.x - minX) * scale;
        const cz = oz + (c.z - minZ) * scale;
        const col = c.severity === 'hard' ? '#ef4444' : '#f59e0b';
        return (
          <g key={`c_${c.index}`}>
            <circle cx={cx} cy={cz} r={large ? 4.5 : 2.2} fill={col} stroke="#0b0f16" strokeWidth={large ? 1.2 : 0.6} />
            {large && c.severity === 'hard' && (
              <text
                x={cx}
                y={cz - 6.5}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="700"
                fill="#fca5a5"
                fontFamily="monospace"
              >
                {c.suggestedKmh}
              </text>
            )}
          </g>
        );
      })}
      <circle
        cx={sx}
        cy={sz}
        r={large ? 4.2 : active ? 2.8 : 2.1}
        fill={active ? '#f8fafc' : '#94a3b8'}
        stroke="#0b0e14"
        strokeWidth={large ? 1.2 : 0}
      />
    </svg>
  );
};

interface MainHubProps {
  mode: GameMode;
  hubTab: HubTab;
  selectedTrack: TrackId;
  selectedDrill: DriftDrillId;
  difficulty: number;
  selectedLaps: number;
  progress: PlayerProgress;
  gamepadStatus?: GamepadStatus;
  onChangeMode: (m: GameMode) => void;
  onChangeHubTab: (t: HubTab) => void;
  onSelectTrack: (t: TrackId) => void;
  onSelectDrill: (d: DriftDrillId) => void;
  onChangeDifficulty: (d: number) => void;
  onChangeLaps: (laps: number) => void;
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
  selectedLaps,
  progress,
  gamepadStatus,
  onChangeMode,
  onChangeHubTab,
  onSelectTrack,
  onSelectDrill,
  onChangeDifficulty,
  onChangeLaps,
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
  const [tracksCollapsed, setTracksCollapsed] = useState(false);
  const usePad = Boolean(gamepadStatus?.connected);
  const padBrand = gamepadStatus?.brand === 'playstation' ? 'playstation' : 'xbox';
  const gp = getGamepadGlyphs(padBrand);
  const isDriftAcademy = mode === 'drift_tutorial';
  const isTraining = mode === 'training';
  const isBossTab = !isDriftAcademy && !isTraining && hubTab === 'boss';
  const trackIds = hubTab === 'drift' ? DRIFT_TRACK_IDS : RACE_TRACK_IDS;
  const activeTrack = isDriftAcademy ? TRACK_CATALOG.drift_academy : TRACK_CATALOG[selectedTrack];
  const isRaceEvent = !isDriftAcademy && (isBossTab || activeTrack.eventType === 'race');
  const lapRewardInfo = getLapRewardMultiplier(selectedLaps);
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
  const selectedMissingXp = selectedTrackUnlocked
    ? 0
    : computeXpMissingToLevel(progress.level, progress.xp, selectedUnlockLvl);
  const nextLockedTrackInfo = (() => {
    if (mode !== 'campaign') return null;
    const allIds = [...RACE_TRACK_IDS, ...DRIFT_TRACK_IDS];
    let best: { name: string; level: number; missingXp: number } | null = null;
    for (const id of allIds) {
      const lv = getTrackUnlockLevel(id);
      if (lv > progress.level) {
        const miss = computeXpMissingToLevel(progress.level, progress.xp, lv);
        if (!best || lv < best.level) {
          best = { name: TRACK_CATALOG[id].name, level: lv, missingXp: miss };
        }
      }
    }
    return best;
  })();
  const expectedRewardPreview = (() => {
    if (isDriftAcademy || isTraining || mode !== 'campaign') return null;
    if (isBossTab) {
      return progress.bossGierekDefeated
        ? { cash: 22000, xp: 850, label: 'Wygrana 1v1' }
        : { cash: 35000, xp: 1400, label: '1. wygrana 1v1' };
    }
    if (activeTrack.eventType === 'race') {
      const r = computeRaceReward(selectedTrack, difficulty, 1, false, progress, payoutPreview.multiplier, selectedLaps);
      return { cash: r.cash, xp: r.xp, label: `1. m. · ${selectedLaps} okr.` };
    }
    const d = computeDriftReward(selectedTrack, 12000, false, progress);
    return { cash: d.cash, xp: d.xp, label: 'ok. 12k pkt' };
  })();
  const trackObjectives = isDriftAcademy ? [] : getBonusObjectivesForTrack(activeTrack.id);
  const selectedCornerMarkers = isDriftAcademy ? [] : extractTrackCornerMarkers(activeTrack.controlPoints);

  return (
    <div className="fixed inset-0 z-30 flex flex-col justify-between gap-2.5 p-2.5 sm:p-4 overflow-y-auto lg:overflow-hidden pointer-events-auto lg:pointer-events-none zelbet-scroll">
      {/* Top Paddock Command Bar */}
      <header className="pointer-events-auto anim-enter-down flex flex-wrap lg:flex-nowrap items-center justify-between gap-1.5 sm:gap-2 zelbet-panel rounded-xl px-2.5 sm:px-3.5 py-1.5 sm:py-2 shrink-0 min-w-0">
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

      {/* Middle Showcase Split: Narrower Left Tracks Drawer + Open 3D Car Center + Compact Right Panel */}
      <div className="relative flex flex-col md:flex-row justify-between items-stretch md:items-end gap-3 my-auto py-1 shrink-0 min-h-0">
        {/* Collapsed Left Drawer Re-open Handle */}
        {tracksCollapsed && (
          <button
            type="button"
            data-testid="hub-expand-tracks"
            onClick={() => setTracksCollapsed(false)}
            aria-label="Pokaż wybór map"
            className="pointer-events-auto hidden md:flex items-center gap-1.5 self-center zelbet-panel zelbet-btn-spring rounded-r-xl rounded-l-md px-2.5 py-3 text-xs font-display font-bold uppercase tracking-wider text-[#fbbf24] hover:text-white border-l-0 -ml-4 cursor-pointer anim-enter-left"
          >
            <MapIcon className="w-4 h-4 text-[#f59e0b]" />
            <span className="whitespace-nowrap">Mapy</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        )}

        {/* Left Panel (~33% narrower than before, collapsible to the left) */}
        <section
          data-testid="hub-tracks-panel"
          className={`pointer-events-auto w-full md:w-[314px] lg:w-[324px] xl:w-[342px] shrink-0 zelbet-panel rounded-2xl overflow-hidden max-h-[58vh] lg:max-h-[66vh] flex flex-col zelbet-drawer-left ${
            tracksCollapsed ? 'md:absolute md:left-0 md:bottom-1 zelbet-drawer-closed hidden md:flex' : 'zelbet-drawer-open anim-enter-left'
          }`}
        >
          <div className="zelbet-hazard-bar h-0.5 w-full shrink-0" />
          <div className="px-3 pt-2.5 pb-1.5 flex items-center justify-between gap-2 border-b border-white/8 shrink-0">
            <div className="flex items-center gap-1.5 text-[10px] font-display font-bold uppercase tracking-[0.14em] text-[#cbd5e1]">
              <MapIcon className="w-3.5 h-3.5 text-[#f59e0b]" />
              <span>{isDriftAcademy ? 'Ćwiczenia Driftu' : 'Wybór Trasy'}</span>
            </div>
            <button
              type="button"
              data-testid="hub-collapse-tracks"
              onClick={() => setTracksCollapsed(true)}
              aria-label="Schowaj wybór map"
              title="Schowaj listę tras"
              className="hidden md:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-white/6 hover:bg-white/14 text-[10px] font-semibold text-[#94a3b8] hover:text-white cursor-pointer zelbet-btn-spring"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Schowaj</span>
            </button>
          </div>
          <div className="p-2.5 sm:p-3 flex flex-col min-h-0 flex-1">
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
              <div className={`grid ${isTraining ? 'grid-cols-2' : 'grid-cols-3'} gap-1 bg-[#12161f] p-1 rounded-xl border border-white/8 mb-2.5 shrink-0`}>
                <button
                  type="button"
                  data-gp-tab="true"
                  data-gp-tab-active={hubTab === 'race' ? 'true' : 'false'}
                  onClick={() => {
                    onChangeHubTab('race');
                    if (TRACK_CATALOG[selectedTrack].eventType !== 'race') {
                      onSelectTrack(RACE_TRACK_IDS[0]);
                    }
                  }}
                  className={`flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg font-display font-bold text-[10.5px] uppercase tracking-wide whitespace-nowrap cursor-pointer transition-colors zelbet-btn-spring ${
                    hubTab === 'race' ? 'bg-[#f59e0b] text-[#0b0e14]' : 'text-[#94a3b8] hover:text-white'
                  }`}
                >
                  <Trophy className="w-3 h-3 shrink-0" />
                  <span>Wyścig ({RACE_TRACK_IDS.length})</span>
                </button>
                <button
                  type="button"
                  data-gp-tab="true"
                  data-gp-tab-active={hubTab === 'drift' ? 'true' : 'false'}
                  onClick={() => {
                    onChangeHubTab('drift');
                    onSelectTrack(DRIFT_TRACK_IDS[0]);
                  }}
                  className={`flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg font-display font-bold text-[10.5px] uppercase tracking-wide whitespace-nowrap cursor-pointer transition-colors zelbet-btn-spring ${
                    hubTab === 'drift' ? 'bg-[#38bdf8] text-[#0b0e14]' : 'text-[#94a3b8] hover:text-white'
                  }`}
                >
                  <Flame className="w-3 h-3 shrink-0" />
                  <span>Drift ({DRIFT_TRACK_IDS.length})</span>
                </button>
                {!isTraining && (
                  <button
                    type="button"
                    data-testid="tab-boss-gierek"
                    data-gp-tab="true"
                    data-gp-tab-active={isBossTab ? 'true' : 'false'}
                    onClick={() => {
                      onChangeHubTab('boss');
                      if (!BOSS_ARENA_TRACKS.includes(selectedTrack)) {
                        onSelectTrack('nowa_huta_loop');
                      }
                    }}
                    className={`flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg font-display font-bold text-[10.5px] uppercase tracking-wide whitespace-nowrap cursor-pointer transition-colors zelbet-btn-spring ${
                      isBossTab
                        ? 'bg-[#dc2626] text-white'
                        : 'text-[#fca5a5] hover:bg-[#2a1518]'
                    }`}
                  >
                    <Crown className="w-3 h-3 shrink-0 text-[#fbbf24]" />
                    <span>Boss 1v1</span>
                  </button>
                )}
              </div>

              {isBossTab ? (
                <div className="space-y-3 overflow-y-auto zelbet-scroll pr-1">
                  <div className="bg-[#161114] border border-[#dc2626]/45 rounded-xl p-3.5 flex gap-3.5 items-center">
                    <BossAvatar
                      alt="Boss Edward Gierek"
                      className="w-20 h-24 rounded-lg object-cover border border-[#fbbf24]/70 shrink-0 bg-[#0b0e14]"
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
                            className={`w-full flex items-center gap-2 text-left px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                              isSel
                                ? 'bg-[#221619] border border-[#ef4444]/80'
                                : 'zelbet-card'
                            } ${!unlocked ? 'opacity-65' : ''}`}
                          >
                            <TrackPreviewSvg points={t.controlPoints} active={isSel} accent={unlocked ? '#ef4444' : '#64748b'} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="font-display font-bold text-[13px] text-white truncate flex items-center gap-1">
                                  {!unlocked && <Lock className="w-3 h-3 text-[#f59e0b] shrink-0" />}
                                  <span className="truncate">{t.name}</span>
                                </span>
                                {!unlocked && (
                                  <span className="text-[10px] font-mono-tech text-[#fbbf24] font-bold shrink-0 tabular-nums">
                                    Poz. {unlockLvl}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10.5px] text-[#94a3b8] mt-0.5 line-clamp-1">
                                {unlocked ? `${t.lengthLabel.split('(')[0].trim()} · ${t.subtitle}` : `Odblokuj w Kampanii na Poz. ${unlockLvl} XP`}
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
                        className={`w-full flex items-center gap-2 text-left px-2.5 py-2 rounded-xl cursor-pointer ${
                          isSel ? 'zelbet-card-active' : 'zelbet-card'
                        } ${!unlocked ? 'opacity-65' : ''}`}
                      >
                        <TrackPreviewSvg points={t.controlPoints} active={isSel} accent={unlocked ? accentCol : '#64748b'} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="font-mono-tech text-[10.5px] font-bold shrink-0" style={{ color: unlocked ? accentCol : '#64748b' }}>
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              {!unlocked && <Lock className="w-3 h-3 text-[#f59e0b] shrink-0" />}
                              <span className="font-display font-bold text-[13px] leading-tight text-white truncate">{t.name}</span>
                            </div>
                            {!unlocked && (
                              <span className="text-[10px] font-mono-tech text-[#fbbf24] font-bold shrink-0 tabular-nums">
                                P.{unlockLvl}
                              </span>
                            )}
                          </div>
                          <p className="text-[10.5px] text-[#94a3b8] mt-0.5 line-clamp-1">
                            {unlocked
                              ? t.subtitle
                              : `Brakuje ${computeXpMissingToLevel(progress.level, progress.xp, unlockLvl).toLocaleString('pl-PL')} XP do Poz. ${unlockLvl}`}
                          </p>
                          <div className="mt-1 flex items-center gap-1.5 text-[10px] font-medium tracking-wide text-[#cbd5e1]">
                            {unlocked && (
                              <>
                                <span className="font-mono-tech text-[#94a3b8] shrink-0 tabular-nums">
                                  {t.lengthLabel.split('(')[0].trim()}
                                </span>
                                <span className="text-white/20">·</span>
                              </>
                            )}
                            <span className="text-[#4ade80] shrink-0 tabular-nums">x{t.rewardMultiplier.toFixed(1)}</span>
                            <span className="text-white/20">·</span>
                            <span className="truncate">{unlocked ? best : `Poz. ${unlockLvl}`}</span>
                            {t.isElevatedZelbet && (
                              <ShieldAlert className="w-3 h-3 text-[#f87171] shrink-0" aria-label="Bez barier" />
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

        {/* Right Panel: Vehicle, Laps, Difficulty, Track Preview & Objectives */}
        <section className="pointer-events-auto anim-enter-right w-full md:w-[308px] lg:w-[318px] xl:w-[336px] shrink-0 zelbet-panel rounded-2xl overflow-hidden max-h-[66vh] flex flex-col">
          <div className="zelbet-hazard-bar h-0.5 w-full shrink-0" />
          <div className="p-3 sm:p-3.5 space-y-2.5 overflow-y-auto zelbet-scroll min-h-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#f59e0b]">
                AUTO-PRESET · {autoPreset === 'drift' ? 'DRIFT' : 'WYŚCIG'}
              </div>
              <h3 className="font-display text-lg xl:text-xl leading-tight font-bold text-white mt-0.5 truncate" title={currentCar.name}>
                {currentCar.name}
              </h3>
              <div className="text-[11px] text-[#94a3b8] mt-0.5 truncate">
                Silnik: <span className="text-[#e2e8f0] font-medium">{stats.engineName}</span>
              </div>
            </div>
            <button
              type="button"
              data-testid="hub-garage-btn"
              title={`Otwórz garaż (${CAR_ORDER.length} aut)`}
              onClick={onOpenGarage}
              className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161b26] hover:bg-[#1f2636] border border-[#f59e0b]/45 text-[11px] font-display font-bold uppercase tracking-wider text-[#f59e0b] cursor-pointer transition-colors zelbet-btn-spring"
            >
              <Car className="w-3.5 h-3.5" />
              <span>Garaż</span>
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

          {isRaceEvent && (
            <div data-testid="hub-lap-selector">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#cbd5e1] mb-1">
                <span>Liczba okrążeń</span>
                <span
                  className={`font-mono-tech text-[10.5px] font-bold tabular-nums ${
                    lapRewardInfo.bonusPctPerLap > 0
                      ? 'text-[#4ade80]'
                      : lapRewardInfo.bonusPctPerLap < 0
                        ? 'text-[#f87171]'
                        : 'text-[#fbbf24]'
                  }`}
                >
                  ×{lapRewardInfo.cashMult.toFixed(2)} nagród
                  {lapRewardInfo.bonusPctPerLap > 0 ? ` (+${lapRewardInfo.bonusPctPerLap}%/okr.)` : ''}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {RACE_LAP_OPTIONS.map((lapVal) => {
                  const info = getLapRewardMultiplier(lapVal);
                  const active = selectedLaps === lapVal;
                  return (
                    <button
                      key={lapVal}
                      type="button"
                      data-testid={`lap-option-${lapVal}`}
                      onClick={() => onChangeLaps(lapVal)}
                      className={`py-1.5 rounded-lg font-display font-bold text-xs cursor-pointer zelbet-btn-spring flex flex-col items-center leading-tight ${
                        active
                          ? 'bg-[#38bdf8] text-[#0b0e14] shadow-[0_6px_16px_rgba(56,189,248,0.35)]'
                          : 'bg-[#141923] text-[#cbd5e1] hover:bg-[#1e2533] border border-white/8'
                      }`}
                    >
                      <span>{lapVal} okr.</span>
                      <span className={`font-mono-tech text-[9px] tabular-nums ${active ? 'text-[#0b0e14]/80' : 'text-[#94a3b8]'}`}>
                        ×{info.cashMult.toFixed(lapVal === 5 ? 2 : 1)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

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
                      className={`py-1.5 rounded-lg font-display font-bold text-xs cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed zelbet-btn-spring ${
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

          {/* Pre-race Track Preview with Hard Corner Markers */}
          {!isDriftAcademy && (
            <div className="bg-[#0e131d] border border-white/10 rounded-xl p-2.5 space-y-1.5" data-testid="hub-track-preview">
              <div className="space-y-0.5">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#f8fafc] leading-snug">
                  {activeTrack.name}
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tech text-[#94a3b8]">
                  <span>
                    {activeTrack.lengthLabel.split('(')[0].trim()} · {activeTrack.eventType === 'drift' ? 'Drift' : 'Wyścig'}
                  </span>
                  <span className="shrink-0">
                    {selectedCornerMarkers.filter((c) => c.severity === 'hard').length > 0 && (
                      <span className="text-[#f87171] mr-1.5">
                        ● {selectedCornerMarkers.filter((c) => c.severity === 'hard').length} ostre
                      </span>
                    )}
                    <span className="text-[#fbbf24]">
                      ● {selectedCornerMarkers.filter((c) => c.severity === 'medium').length} średnie
                    </span>
                  </span>
                </div>
              </div>
              <TrackPreviewSvg
                points={activeTrack.controlPoints}
                active={true}
                accent={activeTrack.eventType === 'drift' ? '#38bdf8' : '#f59e0b'}
                showCorners={true}
                large={true}
              />
            </div>
          )}

          {/* Campaign Next Track XP Unlock & Expected Rewards */}
          {(nextLockedTrackInfo || expectedRewardPreview) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10px]" data-testid="hub-campaign-info">
              {expectedRewardPreview && (
                <div className="bg-[#11191a] border border-[#22c55e]/30 rounded-lg px-2.5 py-1.5">
                  <div className="text-[8.5px] uppercase tracking-wider text-[#86efac]">
                    Nagroda ({expectedRewardPreview.label})
                  </div>
                  <div className="font-mono-tech font-bold text-[#4ade80] tabular-nums mt-0.5">
                    +{expectedRewardPreview.cash.toLocaleString('pl-PL')} PLN · +{expectedRewardPreview.xp} XP
                  </div>
                </div>
              )}
              {nextLockedTrackInfo && (
                <div className="bg-[#19160f] border border-[#f59e0b]/35 rounded-lg px-2.5 py-1.5">
                  <div className="text-[8.5px] uppercase tracking-wider text-[#fcd34d] truncate">
                    Nast. tor: {nextLockedTrackInfo.name}
                  </div>
                  <div className="font-mono-tech font-bold text-[#fbbf24] tabular-nums mt-0.5">
                    Brakuje {nextLockedTrackInfo.missingXp.toLocaleString('pl-PL')} XP (Poz. {nextLockedTrackInfo.level})
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Bonus Objectives */}
          {trackObjectives.length > 0 && !isBossTab && !isTraining && (
            <div className="bg-[#111622] border border-white/10 rounded-xl p-2.5 space-y-1.5" data-testid="hub-objectives">
              <div className="flex items-center justify-between text-[9.5px] font-bold uppercase tracking-wider text-[#7dd3fc]">
                <span className="inline-flex items-center gap-1">
                  <Target className="w-3 h-3" /> Cele dodatkowe
                </span>
                <span className="font-mono-tech text-[#94a3b8]">
                  {trackObjectives.filter((o) => progress.completedObjectives?.includes(o.id)).length}/{trackObjectives.length}
                </span>
              </div>
              <div className="space-y-1">
                {trackObjectives.map((obj) => {
                  const done = Boolean(progress.completedObjectives?.includes(obj.id));
                  return (
                    <div
                      key={obj.id}
                      className={`flex items-center justify-between gap-2 px-2 py-1 rounded-md text-[10px] ${
                        done ? 'bg-[#102618] text-[#86efac]' : 'bg-[#0b0f16] text-[#cbd5e1]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0 truncate">
                        <CheckCircle2 className={`w-3 h-3 shrink-0 ${done ? 'text-[#4ade80]' : 'text-[#475569]'}`} />
                        <span className="truncate font-medium">{obj.title}</span>
                      </span>
                      <span className="font-mono-tech text-[9.5px] shrink-0 text-[#4ade80]">
                        {done ? 'GOTOWE' : `+${obj.rewardCash.toLocaleString('pl-PL')} PLN`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenGarage}
            className="w-full py-2 rounded-lg bg-[#12161f] hover:bg-[#1a202e] border border-white/10 flex items-center justify-center gap-2 text-xs font-medium text-[#cbd5e1] cursor-pointer zelbet-btn-spring"
          >
            <Wrench className="w-3.5 h-3.5 text-[#38bdf8]" />
            Edytuj Build „{autoPreset === 'drift' ? 'DRIFT' : 'WYŚCIG'}” lub Zmień Auto
          </button>
          </div>
        </section>
      </div>

      {/* Bottom Center Launch CTA (replaces old WASD shortcut strip) */}
      <div className="pointer-events-auto anim-enter-up flex flex-col items-center justify-center shrink-0 pb-0.5">
        {!selectedTrackUnlocked ? (
          <button
            type="button"
            data-start="true"
            disabled
            className="w-full sm:w-auto sm:min-w-[340px] px-7 py-3 rounded-xl bg-[#252a36]/95 text-[#94a3b8] border border-white/15 font-display font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-not-allowed shadow-xl"
          >
            <Lock className="w-4 h-4 text-[#f59e0b]" />
            Poz. {selectedUnlockLvl} · Brakuje {selectedMissingXp.toLocaleString('pl-PL')} XP
          </button>
        ) : isBossTab ? (
          <button
            type="button"
            data-start="true"
            data-testid="hub-launch-btn"
            onClick={onLaunchBossDuel}
            className="w-full sm:w-auto sm:min-w-[360px] px-8 py-3.5 rounded-xl bg-[#dc2626] hover:bg-[#ef4444] text-white font-display font-bold text-base uppercase tracking-wider shadow-[0_14px_34px_rgba(220,38,38,0.42)] flex items-center justify-center gap-2.5 cursor-pointer zelbet-btn-spring"
          >
            <Swords className="w-5 h-5 text-[#fbbf24]" />
            Pojedynek 1v1 z Edwardem Gierkiem · {selectedLaps} okr.
          </button>
        ) : (
          <button
            type="button"
            data-start="true"
            data-testid="hub-launch-btn"
            onClick={onLaunchRun}
            className={`w-full sm:w-auto sm:min-w-[340px] px-9 py-3.5 rounded-xl font-display font-bold text-base uppercase tracking-wider flex items-center justify-center gap-2.5 cursor-pointer zelbet-btn-spring ${
              isDriftAcademy
                ? 'bg-[#a78bfa] hover:bg-[#c4b5fd] text-[#0b0e14] shadow-[0_14px_34px_rgba(167,139,250,0.35)]'
                : isTraining
                  ? 'bg-[#22c55e] hover:bg-[#4ade80] text-[#0b0e14] shadow-[0_14px_34px_rgba(34,197,94,0.35)]'
                  : 'text-[#0b0e14] zelbet-cta'
            }`}
          >
            <Play className="w-5 h-5 fill-current" />
            <span>
              {isDriftAcademy
                ? 'Rozpocznij Ćwiczenie Driftu'
                : isTraining
                  ? `Rozpocznij Trening · ${selectedLaps} okr.`
                  : activeTrack.eventType === 'drift'
                    ? 'Wyjedź na Arenę Drift'
                    : `Startuj Wyścig · ${selectedLaps} okr.`}
            </span>
          </button>
        )}
        {usePad && (
          <div
            data-testid="hub-gamepad-legend"
            className="mt-1.5 inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-3 py-1 rounded-lg bg-[#0b0e14]/88 border border-white/10 text-[10px] text-[#cbd5e1]"
          >
            <span className="inline-flex items-center gap-1">
              <ControllerGlyph label={gp.dpad} brand={padBrand} />
              <ControllerGlyph label={gp.steer} brand={padBrand} /> Nawiguj
            </span>
            <span className="inline-flex items-center gap-1">
              <ControllerGlyph label={gp.confirm} brand={padBrand} /> Wybierz
            </span>
            <span className="inline-flex items-center gap-1">
              <ControllerGlyph label={gp.tabPrev} brand={padBrand} />
              <ControllerGlyph label={gp.tabNext} brand={padBrand} /> Zakładki
            </span>
            <span className="inline-flex items-center gap-1">
              <ControllerGlyph label={gp.pause} brand={padBrand} /> Start
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
