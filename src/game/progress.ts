import {
  CAR_CATALOG,
  createDefaultCarBuilds,
  createInitialProgress,
  DEFAULT_GIERKOWOZ_SANDBOX,
  TRACK_CATALOG,
  TRACK_UNLOCK_LEVELS,
} from './catalog';
import { detectMobileTouchDevice, readBrowserMobileEnv } from './mobileDetect';
import { getGraphicsPresetPatch, normalizeSettings } from './settings';
import {
  BuildPresetType,
  CarId,
  EventType,
  GameMode,
  LeaderboardEntry,
  PlayerProgress,
  TrackGhostRun,
  TrackId,
  XpPerkId,
} from './types';

const STORAGE_KEY = 'zelbet_racing_save_v1';

export function xpRequiredForLevel(level: number): number {
  return Math.round(400 * Math.pow(level, 1.35));
}

export function getDiscountedPrice(basePrice: number, progress: PlayerProgress): number {
  const discountLvl = progress.xpPerks.tuner_discount || 0;
  const mult = Math.max(0.55, 1 - discountLvl * 0.06);
  return Math.round(basePrice * mult);
}

export function getCashMultiplier(progress: PlayerProgress, isDrift: boolean): number {
  const cashLvl = progress.xpPerks.cash_mastery || 0;
  const driftLvl = progress.xpPerks.drift_king || 0;
  const levelBonus = Math.min(0.75, (progress.level - 1) * 0.04);
  let mult = 1 + cashLvl * 0.15 + levelBonus;
  if (isDrift) {
    mult += driftLvl * 0.12;
  }
  return mult;
}

export function getXpMultiplier(progress: PlayerProgress): number {
  const xpLvl = progress.xpPerks.xp_accelerator || 0;
  return 1 + xpLvl * 0.18;
}

export const RACE_LAP_OPTIONS = [1, 3, 5, 10] as const;
export type RaceLapOption = (typeof RACE_LAP_OPTIONS)[number];

/**
 * Progressive reward multipliers for selectable race lengths.
 * Per-lap efficiency strictly increases with distance:
 * 1 lap  -> 0.30 / lap (0.30x total)
 * 3 laps -> 0.333 / lap (1.00x total, baseline)
 * 5 laps -> 0.39 / lap (1.95x total, +17% per lap)
 * 10 laps -> 0.48 / lap (4.80x total, +44% per lap)
 */
export function getLapRewardMultiplier(lapCount = 3): { cashMult: number; xpMult: number; bonusPctPerLap: number } {
  if (lapCount <= 1) return { cashMult: 0.3, xpMult: 0.3, bonusPctPerLap: -10 };
  if (lapCount <= 3) return { cashMult: 1.0, xpMult: 1.0, bonusPctPerLap: 0 };
  if (lapCount <= 5) return { cashMult: 1.95, xpMult: 1.9, bonusPctPerLap: 17 };
  if (lapCount >= 10) return { cashMult: 4.8, xpMult: 4.6, bonusPctPerLap: 44 };
  // Smooth fallback for any custom lap count
  const ratio = lapCount / 3;
  const eff = 1 + Math.min(0.44, Math.max(0, (lapCount - 3) * 0.063));
  return {
    cashMult: Number((ratio * eff).toFixed(2)),
    xpMult: Number((ratio * (1 + (eff - 1) * 0.94)).toFixed(2)),
    bonusPctPerLap: Math.round((eff - 1) * 100),
  };
}

export function computeRaceReward(
  trackId: TrackId,
  difficulty: number,
  position: number,
  eliminated: boolean,
  progress: PlayerProgress,
  ratingMultiplier = 1,
  lapCount = 3,
): { cash: number; xp: number; won: boolean } {
  const track = TRACK_CATALOG[trackId];
  const lapMult = getLapRewardMultiplier(lapCount);
  const baseByPos = [12000, 8000, 5500, 3800, 2600, 1800, 1200, 750];
  const rawCash = eliminated ? 400 : (baseByPos[Math.min(7, Math.max(0, position - 1))] ?? 750);
  const diffMult = 1 + (difficulty - 1) * 0.36;
  const cash = Math.round(
    rawCash *
      track.rewardMultiplier *
      diffMult *
      lapMult.cashMult *
      getCashMultiplier(progress, false) *
      Math.max(0.25, ratingMultiplier),
  );

  const rawXp = eliminated ? 60 : Math.max(90, (9 - position) * 95);
  const xp = Math.round(rawXp * track.rewardMultiplier * diffMult * lapMult.xpMult * getXpMultiplier(progress));
  const won = !eliminated && position <= 3;
  return { cash, xp, won };
}

export function computeDriftReward(
  trackId: TrackId,
  driftPoints: number,
  eliminated: boolean,
  progress: PlayerProgress,
): { cash: number; xp: number } {
  const track = TRACK_CATALOG[trackId];
  const effectivePoints = eliminated ? Math.round(driftPoints * 0.5) : driftPoints;
  const cash = Math.round((effectivePoints * 0.11) * track.rewardMultiplier * getCashMultiplier(progress, true));
  const xp = Math.round((effectivePoints * 0.018) * track.rewardMultiplier * getXpMultiplier(progress));
  return { cash, xp };
}

export function computeBossDuelReward(
  won: boolean,
  firstTimeWin: boolean,
  progress: PlayerProgress,
  ratingMultiplier = 1,
): { cash: number; xp: number } {
  const baseCash = won ? (firstTimeWin ? 35000 : 22000) : 1800;
  const baseXp = won ? (firstTimeWin ? 1400 : 850) : 180;
  return {
    cash: Math.round(baseCash * getCashMultiplier(progress, false) * Math.max(0.25, ratingMultiplier)),
    xp: Math.round(baseXp * getXpMultiplier(progress)),
  };
}

export function applyRewardsToProgress(
  progress: PlayerProgress,
  cashEarned: number,
  xpEarned: number,
): { next: PlayerProgress; leveledUp: boolean } {
  let xp = progress.xp + xpEarned;
  let level = progress.level;
  let skillPoints = progress.skillPoints;
  let leveledUp = false;

  while (xp >= xpRequiredForLevel(level)) {
    xp -= xpRequiredForLevel(level);
    level += 1;
    skillPoints += 1;
    leveledUp = true;
  }

  return {
    next: {
      ...progress,
      cash: progress.cash + cashEarned,
      xp,
      level,
      skillPoints,
    },
    leveledUp,
  };
}

export function getAutoPresetForEvent(eventType: EventType): BuildPresetType {
  return eventType === 'drift' ? 'drift' : 'race';
}

export function getEligibleCarsForMode(mode: GameMode): CarId[] {
  return (Object.keys(CAR_CATALOG) as CarId[]).filter(
    (id) => mode === 'sandbox' || !CAR_CATALOG[id].sandboxOnly,
  );
}

export function getTrackUnlockLevel(trackId: TrackId): number {
  return TRACK_UNLOCK_LEVELS[trackId] ?? 1;
}

export function isTrackUnlockedForMode(trackId: TrackId, playerLevel: number, mode: GameMode): boolean {
  if (mode === 'sandbox' || mode === 'training' || mode === 'drift_tutorial') return true;
  return playerLevel >= getTrackUnlockLevel(trackId);
}

export function recordTrackLeaderboardResult(
  progress: PlayerProgress,
  entry: LeaderboardEntry,
  ghostRun?: TrackGhostRun | null,
): { next: PlayerProgress; isNewRecord: boolean } {
  const existing = [...(progress.leaderboards[entry.trackId] ?? [])];
  const prevBest = progress.bestLapTimes[entry.trackId];
  const isNewRecord = typeof prevBest !== 'number' || entry.adjustedTimeSec < prevBest;

  existing.push(entry);
  existing.sort((a, b) => a.adjustedTimeSec - b.adjustedTimeSec);
  const trimmed = existing.slice(0, 10);

  const nextBestLapTimes = {
    ...progress.bestLapTimes,
    [entry.trackId]: isNewRecord ? entry.adjustedTimeSec : prevBest!,
  };

  const nextGhostRuns = { ...progress.ghostRuns };
  if (ghostRun && ghostRun.frames.length > 0 && isNewRecord) {
    nextGhostRuns[entry.trackId] = ghostRun;
  }

  return {
    next: {
      ...progress,
      bestLapTimes: nextBestLapTimes,
      leaderboards: {
        ...progress.leaderboards,
        [entry.trackId]: trimmed,
      },
      ghostRuns: nextGhostRuns,
    },
    isNewRecord,
  };
}

export function normalizeProgress(parsed?: Partial<PlayerProgress> | null): PlayerProgress {
  const base = createInitialProgress();
  if (!parsed || typeof parsed !== 'object') return base;

  const defaultBuilds = createDefaultCarBuilds();
  const mergedBuilds = { ...defaultBuilds };
  if (parsed.carBuilds) {
    for (const id of Object.keys(defaultBuilds) as CarId[]) {
      if (parsed.carBuilds[id]) {
        mergedBuilds[id] = {
          race: {
            drivetrain: parsed.carBuilds[id].race?.drivetrain ?? defaultBuilds[id].race.drivetrain,
            engineSwap: parsed.carBuilds[id].race?.engineSwap ?? 'stock',
            engineParts: {
              ...defaultBuilds[id].race.engineParts,
              ...(parsed.carBuilds[id].race?.engineParts ?? {}),
            },
            upgrades: { ...defaultBuilds[id].race.upgrades, ...(parsed.carBuilds[id].race?.upgrades ?? {}) },
            tireCompound: parsed.carBuilds[id].race?.tireCompound ?? defaultBuilds[id].race.tireCompound ?? 'street',
          },
          drift: {
            drivetrain: parsed.carBuilds[id].drift?.drivetrain ?? defaultBuilds[id].drift.drivetrain,
            engineSwap: parsed.carBuilds[id].drift?.engineSwap ?? 'stock',
            engineParts: {
              ...defaultBuilds[id].drift.engineParts,
              ...(parsed.carBuilds[id].drift?.engineParts ?? {}),
            },
            upgrades: { ...defaultBuilds[id].drift.upgrades, ...(parsed.carBuilds[id].drift?.upgrades ?? {}) },
            tireCompound: parsed.carBuilds[id].drift?.tireCompound ?? defaultBuilds[id].drift.tireCompound ?? 'street',
          },
        };
      }
    }
  }

  const ownedCars =
    Array.isArray(parsed.ownedCars) && parsed.ownedCars.length > 0
      ? parsed.ownedCars.filter((c) => c in CAR_CATALOG && !CAR_CATALOG[c].sandboxOnly)
      : base.ownedCars;

  return {
    ...base,
    ...parsed,
    ownedCars: ownedCars.length > 0 ? ownedCars : base.ownedCars,
    selectedCar:
      parsed.selectedCar && parsed.selectedCar in CAR_CATALOG ? parsed.selectedCar : base.selectedCar,
    carBuilds: mergedBuilds,
    unlockedEngineSwaps: parsed.unlockedEngineSwaps ?? {},
    carColors: parsed.carColors ?? {},
    carLiveries: parsed.carLiveries ?? {},
    savedLiveries: parsed.savedLiveries ?? {},
    completedObjectives: Array.isArray(parsed.completedObjectives) ? parsed.completedObjectives : [],
    sandboxGierkowoz: { ...DEFAULT_GIERKOWOZ_SANDBOX, ...(parsed.sandboxGierkowoz ?? {}) },
    xpPerks: { ...base.xpPerks, ...(parsed.xpPerks ?? {}) } as Record<XpPerkId, number>,
    campaignProgress: { ...base.campaignProgress, ...(parsed.campaignProgress ?? {}) },
    bestDriftScores: { ...base.bestDriftScores, ...(parsed.bestDriftScores ?? {}) },
    bestLapTimes: { ...(parsed.bestLapTimes ?? {}) },
    leaderboards: { ...(parsed.leaderboards ?? {}) },
    ghostRuns: { ...(parsed.ghostRuns ?? {}) },
    driftAcademyCompleted: { ...(parsed.driftAcademyCompleted ?? {}) },
    achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
    stats: {
      totalRaces: parsed.stats?.totalRaces ?? 0,
      totalWins: parsed.stats?.totalWins ?? 0,
      totalDriftPoints: parsed.stats?.totalDriftPoints ?? 0,
      totalRecoveries: parsed.stats?.totalRecoveries ?? 0,
    },
    settings: normalizeSettings(parsed.settings),
  };
}

export function loadProgress(): PlayerProgress {
  const base = createInitialProgress();
  const isMobile = detectMobileTouchDevice(readBrowserMobileEnv());
  const mobileBase: PlayerProgress = isMobile
    ? {
        ...base,
        settings: normalizeSettings({ ...base.settings, ...getGraphicsPresetPatch('low') }),
      }
    : base;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return mobileBase;
    const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
    return normalizeProgress(parsed);
  } catch {
    return mobileBase;
  }
}

export function saveProgress(progress: PlayerProgress): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // ignore storage quota errors
  }
}
