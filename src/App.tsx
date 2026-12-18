import { useCallback, useEffect, useRef, useState } from 'react';
import { GraduationCap, Play, RotateCcw, Settings, Trophy, Wrench } from 'lucide-react';
import { GameCanvas } from './components/GameCanvas';
import { GarageModal } from './components/GarageModal';
import { GaugesHUD } from './components/GaugesHUD';
import { LeaderboardModal } from './components/LeaderboardModal';
import { HubTab, MainHub } from './components/MainHub';
import { SettingsModal } from './components/SettingsModal';
import { TutorialModal } from './components/TutorialModal';
import { XpPerksModal } from './components/XpPerksModal';
import { CAR_CATALOG, CAR_ORDER, GIEREK_BOSS_PORTRAIT, MAX_DIFFICULTY, TRACK_CATALOG } from './game/catalog';
import { useIsMobileDevice } from './game/mobileDetect';
import {
  applyRewardsToProgress,
  computeBossDuelReward,
  computeDriftReward,
  computeRaceReward,
  getAutoPresetForEvent,
  loadProgress,
  recordTrackLeaderboardResult,
  saveProgress,
} from './game/progress';
import { formatKeyCode } from './game/settings';
import {
  AppScreen,
  BuildPresetType,
  CameraMode,
  CarId,
  DriftDrillId,
  Drivetrain,
  EnginePartSlot,
  EngineSwapId,
  GameMode,
  GameSettings,
  LiveTelemetry,
  PlayerProgress,
  RunResultSnapshot,
  SandboxGierkowozTuning,
  TouchControlState,
  TrackGhostRun,
  TrackId,
  UpgradeKey,
  XpPerkId,
} from './game/types';

const CAMERA_CYCLE: CameraMode[] = ['third', 'first', 'top', 'far'];

const INITIAL_TELEMETRY: LiveTelemetry = {
  carId: 'fiat_126p',
  horsepower: 24,
  speedKmh: 0,
  rpm: 850,
  redlineRpm: 7000,
  gear: 1,
  clutchPressed: false,
  clutchSlip: 0,
  turboBoostBar: 0,
  nitroPct: 0,
  nitroActive: false,
  backfireActive: false,
  steeringAngleDeg: 0,
  slipAngleDeg: 0,
  isDrifting: false,
  driftDirection: 0,
  currentDriftPoints: 0,
  totalDriftPoints: 0,
  driftDurationSec: 0,
  baseComboMult: 1,
  obstacleNearMult: 0,
  edgeDangerMult: 0,
  activeMultiplier: 1,
  nearObstacleLabel: null,
  nearEdgeActive: false,
  transitionCount: 0,
  offTrackPenalty: false,
  surface: 'dry_asphalt',
  wheelSurfaces: ['dry_asphalt', 'dry_asphalt', 'dry_asphalt', 'dry_asphalt'],
  wheelLoads: [2400, 2400, 2400, 2400],
  brokenBarriersCount: 0,
  throttleInput: 0,
  brakeInput: 0,
  handbrakeActive: false,
  latG: 0,
  longG: 0,
  lap: 1,
  totalLaps: 3,
  position: 1,
  totalRacers: 8,
  elapsedTimeSec: 0,
  baseTimeSec: 0,
  recoveryCount: 0,
  penaltySec: 0,
  adjustedTimeSec: 0,
  currentLapSec: 0,
  bestLapSec: null,
  countdownSec: 3,
  eliminated: false,
  eliminationReason: null,
  finished: false,
  cutWarning: false,
  cutWarningText: null,
  trainingTurnHint: null,
  trainingSuggestedSpeedKmh: null,
  ghostDeltaSec: null,
  drillState: null,
  inWater: false,
  wheelCount: 4,
  minimapPoints: [],
  minimapObstacles: [],
  playerMinimapPos: { x: 0, z: 0, heading: 0 },
  rivalsMinimapPos: [],
  activePreset: 'race',
  installedEngineName: 'Seryjny Silnik Fabryczny',
  isBossDuel: false,
  bossDialogue: null,
  transmissionMode: 'auto',
  cameraMode: 'third',
  lastCallout: null,
};

export default function App() {
  const [progress, setProgress] = useState<PlayerProgress>(() => loadProgress());
  const [screen, setScreen] = useState<AppScreen>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' ? 'playing' : 'title';
  });
  const [mode, setMode] = useState<GameMode>('campaign');
  const [hubTab, setHubTab] = useState<HubTab>('race');
  const [isBossDuel, setIsBossDuel] = useState<boolean>(false);
  const [selectedTrack, setSelectedTrack] = useState<TrackId>('pierzchaly_ring');
  const [selectedDrill, setSelectedDrill] = useState<DriftDrillId>('slide_init');
  const [difficulty, setDifficulty] = useState<number>(1);
  const [runNonce, setRunNonce] = useState<number>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' ? 1 : 0;
  });
  const [finishDriftTrigger, setFinishDriftTrigger] = useState<number>(0);
  const [recoverTriggerNonce, setRecoverTriggerNonce] = useState<number>(0);
  const [resetDrillNonce, setResetDrillNonce] = useState<number>(0);

  const [showTutorial, setShowTutorial] = useState<boolean>(false);
  const [showGarage, setShowGarage] = useState<boolean>(false);
  const [showXpPerks, setShowXpPerks] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showLeaderboards, setShowLeaderboards] = useState<boolean>(false);

  const [telemetry, setTelemetry] = useState<LiveTelemetry>(INITIAL_TELEMETRY);
  const [runResult, setRunResult] = useState<RunResultSnapshot | null>(null);
  const isMobileDevice = useIsMobileDevice();
  const touchInputRef = useRef<TouchControlState>({
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
    steerAxis: null,
    handbrake: false,
    clutch: false,
    nitro: false,
    shiftUpQueued: false,
    shiftDownQueued: false,
    recoverQueued: false,
  });

  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

  useEffect(() => {
    const mapped = screen === 'hub' ? 'title' : screen;
    document.body.dataset.state = mapped;
    if (screen !== 'playing') {
      const tc = touchInputRef.current;
      tc.throttle = false;
      tc.brake = false;
      tc.steerLeft = false;
      tc.steerRight = false;
      tc.steerAxis = null;
      tc.handbrake = false;
      tc.clutch = false;
      tc.nitro = false;
      tc.shiftUpQueued = false;
      tc.shiftDownQueued = false;
      tc.recoverQueued = false;
    }
  }, [screen]);

  const handleChangeMode = useCallback(
    (nextMode: GameMode) => {
      setMode(nextMode);
      if (nextMode === 'campaign' && CAR_CATALOG[progress.selectedCar].sandboxOnly) {
        setProgress((prev) => ({
          ...prev,
          selectedCar: prev.ownedCars[0] || 'fiat_126p',
        }));
      }
      if (nextMode === 'campaign') {
        const beaten = progress.campaignProgress[selectedTrack] || 0;
        setDifficulty((d) => Math.min(MAX_DIFFICULTY, Math.min(d, Math.max(1, beaten + 1))));
      }
      if (nextMode === 'training' && hubTab === 'boss') {
        setHubTab('race');
      }
    },
    [progress.selectedCar, progress.campaignProgress, selectedTrack, hubTab],
  );

  const handleLaunchRun = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setIsBossDuel(false);
    setRunResult(null);
    setRunNonce((n) => n + 1);
    setScreen('playing');
  }, []);

  const handleLaunchBossDuel = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setIsBossDuel(true);
    setRunResult(null);
    setRunNonce((n) => n + 1);
    setScreen('playing');
  }, []);

  const handleEnterHub = useCallback(() => {
    setScreen('hub');
    if (!progress.tutorialCompleted) {
      setShowTutorial(true);
    }
  }, [progress.tutorialCompleted]);

  const handleCloseTutorial = useCallback(() => {
    setShowTutorial(false);
    setProgress((p) => (p.tutorialCompleted ? p : { ...p, tutorialCompleted: true }));
  }, []);

  // Global keyboard shortcuts synced with user keyBindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName.toLowerCase();
      const typing = activeTag === 'input' || activeTag === 'textarea';
      if (showSettings) return;

      if (screen === 'title' && !typing && !showTutorial && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleEnterHub();
        return;
      }

      const bindings = progress.settings.keyBindings;
      if (screen === 'playing') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          e.preventDefault();
          setScreen('paused');
        } else if (e.code === bindings.camera) {
          setProgress((p) => {
            const idx = CAMERA_CYCLE.indexOf(p.cameraMode);
            return { ...p, cameraMode: CAMERA_CYCLE[(idx + 1) % CAMERA_CYCLE.length] };
          });
        } else if (e.code === bindings.transmission) {
          setProgress((p) => ({
            ...p,
            transmissionMode: p.transmissionMode === 'auto' ? 'manual' : 'auto',
          }));
        } else if (e.code === 'KeyF' && TRACK_CATALOG[selectedTrack].eventType === 'drift' && mode !== 'drift_tutorial') {
          setFinishDriftTrigger((n) => n + 1);
        }
      } else if (screen === 'paused') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          e.preventDefault();
          setScreen('playing');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, showTutorial, showSettings, selectedTrack, mode, progress.settings.keyBindings, handleEnterHub]);

  const handleDrillCompleted = useCallback((drillId: DriftDrillId) => {
    setProgress((p) => {
      if (p.driftAcademyCompleted[drillId]) return p;
      return {
        ...p,
        driftAcademyCompleted: {
          ...p.driftAcademyCompleted,
          [drillId]: true,
        },
      };
    });
  }, []);

  const handleSaveGhostRun = useCallback((trackId: TrackId, ghostRun: TrackGhostRun) => {
    setProgress((p) => {
      const prevBest = p.bestLapTimes?.[trackId];
      if (typeof prevBest === 'number' && ghostRun.adjustedTimeSec >= prevBest) {
        return p;
      }
      return {
        ...p,
        bestLapTimes: {
          ...p.bestLapTimes,
          [trackId]: ghostRun.adjustedTimeSec,
        },
        ghostRuns: {
          ...p.ghostRuns,
          [trackId]: ghostRun,
        },
      };
    });
  }, []);

  const handleRunComplete = useCallback(
    (raw: Omit<RunResultSnapshot, 'cashEarned' | 'xpEarned' | 'leveledUp' | 'newLevel' | 'wonCampaignLevel'>) => {
      // Training & Sandbox & Drift Academy don't award Campaign Cash/XP, except Leaderboard recording on Race tracks!
      if (raw.mode === 'sandbox' || raw.mode === 'training' || raw.mode === 'drift_tutorial') {
        let isNewRecord = false;
        if (raw.eventType === 'race' && !raw.eliminated) {
          setProgress((prev) => {
            const lb = recordTrackLeaderboardResult(prev, {
              trackId: raw.trackId,
              carId: raw.carId,
              carName: raw.carName,
              nickname: prev.nickname || 'Kierowca',
              baseTimeSec: raw.baseTimeSec,
              penaltySec: raw.penaltySec,
              adjustedTimeSec: raw.timeSec,
              recoveryCount: raw.recoveryCount,
              driftPoints: raw.driftPoints,
              dateIso: new Date().toISOString(),
            });
            isNewRecord = lb.isNewRecord;
            return {
              ...lb.next,
              stats: {
                ...lb.next.stats,
                totalRecoveries: lb.next.stats.totalRecoveries + raw.recoveryCount,
              },
            };
          });
        }
        setRunResult({
          ...raw,
          cashEarned: 0,
          xpEarned: 0,
          leveledUp: false,
          newLevel: progress.level,
          wonCampaignLevel: false,
          isNewRecord,
        });
        setScreen('gameover');
        return;
      }

      let cashEarned = 0;
      let xpEarned = 0;
      let wonLevel = false;

      if (raw.isBossDuel) {
        const wonBoss = !raw.eliminated && raw.position === 1;
        const firstWin = !progress.bossGierekDefeated;
        const r = computeBossDuelReward(wonBoss, firstWin, progress);
        cashEarned = r.cash;
        xpEarned = r.xp;
        wonLevel = wonBoss;
      } else if (raw.eventType === 'race') {
        const r = computeRaceReward(raw.trackId, raw.difficulty, raw.position, raw.eliminated, progress);
        cashEarned = r.cash;
        xpEarned = r.xp;
        wonLevel = r.won;
      } else {
        const r = computeDriftReward(raw.trackId, raw.driftPoints, raw.eliminated, progress);
        cashEarned = r.cash;
        xpEarned = r.xp;
      }

      const { next, leveledUp } = applyRewardsToProgress(progress, cashEarned, xpEarned);

      const updatedCampaign = { ...next.campaignProgress };
      if (!raw.isBossDuel && wonLevel && raw.difficulty > (updatedCampaign[raw.trackId] || 0)) {
        updatedCampaign[raw.trackId] = raw.difficulty;
      }

      const updatedBestDrift = { ...next.bestDriftScores };
      if (raw.eventType === 'drift' && raw.driftPoints > (updatedBestDrift[raw.trackId] || 0)) {
        updatedBestDrift[raw.trackId] = raw.driftPoints;
      }

      const bossDefeated = Boolean(next.bossGierekDefeated || (raw.isBossDuel && wonLevel));
      const prevBossTime = next.bossDuelBestTimeSec ?? null;
      const newBossTime =
        raw.isBossDuel && wonLevel
          ? prevBossTime === null
            ? raw.timeSec
            : Math.min(prevBossTime, raw.timeSec)
          : prevBossTime;

      let finalNext: PlayerProgress = {
        ...next,
        campaignProgress: updatedCampaign,
        bestDriftScores: updatedBestDrift,
        bossGierekDefeated: bossDefeated,
        bossDuelBestTimeSec: newBossTime,
        stats: {
          totalRaces: next.stats.totalRaces + 1,
          totalWins: next.stats.totalWins + (!raw.eliminated && raw.position === 1 ? 1 : 0),
          totalDriftPoints: next.stats.totalDriftPoints + raw.driftPoints,
          totalRecoveries: next.stats.totalRecoveries + raw.recoveryCount,
        },
      };

      let isNewRecord = false;
      if (raw.eventType === 'race' && !raw.eliminated) {
        const lb = recordTrackLeaderboardResult(finalNext, {
          trackId: raw.trackId,
          carId: raw.carId,
          carName: raw.carName,
          nickname: finalNext.nickname || 'Kierowca',
          baseTimeSec: raw.baseTimeSec,
          penaltySec: raw.penaltySec,
          adjustedTimeSec: raw.timeSec,
          recoveryCount: raw.recoveryCount,
          driftPoints: raw.driftPoints,
          dateIso: new Date().toISOString(),
        });
        finalNext = lb.next;
        isNewRecord = lb.isNewRecord;
      }

      setProgress(finalNext);

      setRunResult({
        ...raw,
        cashEarned,
        xpEarned,
        leveledUp,
        newLevel: next.level,
        wonCampaignLevel: wonLevel,
        isNewRecord,
      });
      setScreen('gameover');
    },
    [progress],
  );

  // Garage & Settings Handlers
  const handleSelectCar = (carId: CarId) => {
    setProgress((p) => ({ ...p, selectedCar: carId }));
  };

  const handleBuyCar = (carId: CarId) => {
    const car = CAR_CATALOG[carId];
    if (car.sandboxOnly) return;
    const discountMult = Math.max(0.55, 1 - (progress.xpPerks.tuner_discount || 0) * 0.06);
    const price = Math.round(car.price * discountMult);
    if (progress.cash < price || progress.ownedCars.includes(carId)) return;

    setProgress((p) => ({
      ...p,
      cash: p.cash - price,
      ownedCars: [...p.ownedCars, carId],
      selectedCar: carId,
    }));
  };

  const handleUpgradePart = (
    carId: CarId,
    preset: BuildPresetType,
    key: UpgradeKey,
    nextLevel: number,
    cost: number,
  ) => {
    if (mode === 'campaign' && progress.cash < cost) return;
    setProgress((p) => ({
      ...p,
      cash: mode === 'campaign' ? p.cash - cost : p.cash,
      carBuilds: {
        ...p.carBuilds,
        [carId]: {
          ...p.carBuilds[carId],
          [preset]: {
            ...p.carBuilds[carId][preset],
            upgrades: {
              ...p.carBuilds[carId][preset].upgrades,
              [key]: nextLevel,
            },
          },
        },
      },
    }));
  };

  const handleSelectOrBuyEngineSwap = (
    carId: CarId,
    preset: BuildPresetType,
    swapId: EngineSwapId,
    cost: number,
    maxPartLevel: number,
  ) => {
    setProgress((p) => {
      const carUnlocks = p.unlockedEngineSwaps?.[carId] || ['stock'];
      const alreadyUnlocked = mode !== 'campaign' || swapId === 'stock' || carUnlocks.includes(swapId);
      const effectiveCost = alreadyUnlocked ? 0 : cost;
      if (mode === 'campaign' && p.cash < effectiveCost) return p;

      const prevParts = p.carBuilds[carId][preset].engineParts || {
        intake: 0,
        internals: 0,
        forcedInduction: 0,
        ecuFuel: 0,
      };
      const clampedParts: Record<EnginePartSlot, number> = {
        intake: Math.min(maxPartLevel, prevParts.intake || 0),
        internals: Math.min(maxPartLevel, prevParts.internals || 0),
        forcedInduction: Math.min(maxPartLevel, prevParts.forcedInduction || 0),
        ecuFuel: Math.min(maxPartLevel, prevParts.ecuFuel || 0),
      };

      return {
        ...p,
        cash: mode === 'campaign' ? p.cash - effectiveCost : p.cash,
        unlockedEngineSwaps: {
          ...p.unlockedEngineSwaps,
          [carId]: alreadyUnlocked ? carUnlocks : [...carUnlocks, swapId],
        },
        carBuilds: {
          ...p.carBuilds,
          [carId]: {
            ...p.carBuilds[carId],
            [preset]: {
              ...p.carBuilds[carId][preset],
              engineSwap: swapId,
              engineParts: clampedParts,
            },
          },
        },
      };
    });
  };

  const handleUpgradeEnginePart = (
    carId: CarId,
    preset: BuildPresetType,
    slot: EnginePartSlot,
    nextLevel: number,
    cost: number,
  ) => {
    if (mode === 'campaign' && progress.cash < cost) return;
    setProgress((p) => ({
      ...p,
      cash: mode === 'campaign' ? p.cash - cost : p.cash,
      carBuilds: {
        ...p.carBuilds,
        [carId]: {
          ...p.carBuilds[carId],
          [preset]: {
            ...p.carBuilds[carId][preset],
            engineParts: {
              ...(p.carBuilds[carId][preset].engineParts || {
                intake: 0,
                internals: 0,
                forcedInduction: 0,
                ecuFuel: 0,
              }),
              [slot]: nextLevel,
            },
          },
        },
      },
    }));
  };

  const handleChangeCarColor = (carId: CarId, hex: string) => {
    setProgress((p) => {
      const nextColors = { ...(p.carColors || {}) };
      if (!hex) {
        delete nextColors[carId];
      } else {
        nextColors[carId] = hex;
      }
      return { ...p, carColors: nextColors };
    });
  };

  const handleChangeDrivetrain = (carId: CarId, preset: BuildPresetType, drivetrain: Drivetrain) => {
    const discountMult = Math.max(0.55, 1 - (progress.xpPerks.tuner_discount || 0) * 0.06);
    const cost = mode !== 'campaign' ? 0 : Math.round(3000 * discountMult);
    if (mode === 'campaign' && progress.cash < cost) return;
    setProgress((p) => ({
      ...p,
      cash: mode === 'campaign' ? p.cash - cost : p.cash,
      carBuilds: {
        ...p.carBuilds,
        [carId]: {
          ...p.carBuilds[carId],
          [preset]: {
            ...p.carBuilds[carId][preset],
            drivetrain,
          },
        },
      },
    }));
  };

  const handleUpdateGierkowoz = (patch: Partial<SandboxGierkowozTuning>) => {
    setProgress((p) => ({
      ...p,
      sandboxGierkowoz: { ...p.sandboxGierkowoz, ...patch },
    }));
  };

  const handleUpgradePerk = (perkId: XpPerkId) => {
    if (progress.skillPoints < 1) return;
    setProgress((p) => ({
      ...p,
      skillPoints: p.skillPoints - 1,
      xpPerks: {
        ...p.xpPerks,
        [perkId]: (p.xpPerks[perkId] || 0) + 1,
      },
    }));
  };

  const handleUpdateSettings = (patch: Partial<GameSettings>) => {
    setProgress((p) => ({
      ...p,
      settings: {
        ...p.settings,
        ...patch,
      },
    }));
  };

  const activeAutoPreset = getAutoPresetForEvent(
    mode === 'drift_tutorial' ? 'drift' : TRACK_CATALOG[selectedTrack].eventType,
  );
  const keys = progress.settings.keyBindings;

  return (
    <div className="relative w-full h-full overflow-hidden">
      <GameCanvas
        screen={screen}
        mode={mode}
        isBossDuel={isBossDuel}
        trackId={selectedTrack}
        driftDrillId={selectedDrill}
        difficulty={difficulty}
        carId={progress.selectedCar}
        progress={progress}
        cameraMode={progress.cameraMode}
        transmissionMode={progress.transmissionMode}
        runNonce={runNonce}
        finishDriftTrigger={finishDriftTrigger}
        recoverTriggerNonce={recoverTriggerNonce}
        resetDrillNonce={resetDrillNonce}
        touchInputRef={touchInputRef}
        onTelemetry={setTelemetry}
        onDrillCompleted={handleDrillCompleted}
        onSaveGhostRun={handleSaveGhostRun}
        onRunComplete={handleRunComplete}
      />

      {/* TITLE SCREEN */}
      {screen === 'title' && (
        <div className="fixed inset-0 z-30 flex flex-col justify-between p-6 sm:p-10 pointer-events-none">
          <div className="my-auto w-full max-w-[440px] pointer-events-auto bg-[#0b0e14]/94 border border-white/12 rounded-2xl p-6 sm:p-7 shadow-[0_24px_64px_rgba(0,0,0,0.68)]">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#94a3b8] mb-3">
              <span className="text-[#f59e0b]">PADDOCK EDITION</span>
              <span>{CAR_ORDER.length} POJAZDÓW · FIZYKA 4-KOŁOWA</span>
            </div>

            <svg viewBox="0 0 380 84" className="w-full max-w-[330px] h-auto" aria-label="Żelbet Racing">
              <rect x="0" y="8" width="8" height="68" rx="2" fill="#f59e0b" />
              <text
                x="20"
                y="46"
                fill="#f8fafc"
                fontFamily="Chakra Petch, sans-serif"
                fontWeight="700"
                fontSize="44"
                letterSpacing="2"
              >
                ŻELBET
              </text>
              <text
                x="20"
                y="76"
                fill="#f59e0b"
                fontFamily="Chakra Petch, sans-serif"
                fontWeight="700"
                fontSize="26"
                letterSpacing="6.5"
              >
                RACING
              </text>
              <line x1="158" y1="67" x2="365" y2="67" stroke="#334155" strokeWidth="2.5" />
            </svg>

            <p className="mt-2.5 text-xs leading-relaxed text-[#94a3b8]">
              Wyścigi na wielkiej płycie, drift z niezależną przyczepnością 4 kół, Barka 6x6 na Bałtyku i pojedynek 1 na 1 o honor toru.
            </p>

            <div className="mt-5 pt-4 border-t border-white/10">
              <label htmlFor="title-nickname" className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#cbd5e1] mb-1.5">
                Nick Kierowcy
              </label>
              <input
                id="title-nickname"
                type="text"
                maxLength={18}
                placeholder="Wpisz swój nick..."
                value={progress.nickname}
                onChange={(e) => setProgress((p) => ({ ...p, nickname: e.target.value }))}
                className="w-full bg-[#131720] border border-white/12 focus:border-[#f59e0b] rounded-lg px-3.5 py-2.5 text-sm font-medium text-white outline-none transition-colors"
              />
            </div>

            <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                data-start="true"
                onClick={handleEnterHub}
                className="flex-1 py-3 px-5 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#0b0e14] font-display font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                Wejdź do Gry
              </button>

              <button
                type="button"
                onClick={() => setShowTutorial(true)}
                className="py-2.5 px-4 rounded-lg bg-[#141923] hover:bg-[#1d2432] border border-white/12 text-xs font-semibold text-[#e2e8f0] flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
              >
                <img
                  src="/assets/aistudio/image_36ae499e.png"
                  alt="Marek Woch"
                  className="w-6 h-6 rounded-full object-cover border border-[#f59e0b]/80"
                />
                Poradnik Wocha
              </button>
            </div>
          </div>

          {!isMobileDevice && (
            <div className="mx-auto bg-[#0b0e14]/88 px-4 py-1.5 rounded-lg text-center text-[11px] tracking-wide text-[#94a3b8] border border-white/10">
              <span className="text-[#e2e8f0] font-semibold">
                {formatKeyCode(keys.throttle)}/{formatKeyCode(keys.steerLeft)}/{formatKeyCode(keys.brake)}/{formatKeyCode(keys.steerRight)}
              </span>{' '}
              Gaz & Skręt · <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.handbrake)}</span> Ręczny ·{' '}
              <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.recover)}</span> Wróć na tor (+5s) ·{' '}
              <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.camera)}</span> Kamery ·{' '}
              <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.transmission)}</span> Skrzynia
            </div>
          )}
        </div>
      )}

      {/* MAIN HUB */}
      {screen === 'hub' && (
        <MainHub
          mode={mode}
          hubTab={hubTab}
          selectedTrack={selectedTrack}
          selectedDrill={selectedDrill}
          difficulty={difficulty}
          progress={progress}
          onChangeMode={handleChangeMode}
          onChangeHubTab={setHubTab}
          onSelectTrack={(tId) => {
            setSelectedTrack(tId);
            if (mode === 'campaign') {
              const beaten = progress.campaignProgress[tId] || 0;
              setDifficulty(Math.min(MAX_DIFFICULTY, Math.max(1, beaten + 1)));
            }
          }}
          onSelectDrill={setSelectedDrill}
          onChangeDifficulty={setDifficulty}
          onOpenGarage={() => setShowGarage(true)}
          onOpenXpPerks={() => setShowXpPerks(true)}
          onOpenTutorial={() => setShowTutorial(true)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenLeaderboards={() => setShowLeaderboards(true)}
          onLaunchRun={handleLaunchRun}
          onLaunchBossDuel={handleLaunchBossDuel}
          onEditNickname={(nick) => setProgress((p) => ({ ...p, nickname: nick }))}
        />
      )}

      {/* ACTIVE GAMEPLAY HUD */}
      {screen === 'playing' && (
        <GaugesHUD
          telemetry={telemetry}
          trackId={mode === 'drift_tutorial' ? 'drift_academy' : selectedTrack}
          mode={mode}
          muted={progress.muted}
          transmissionMode={progress.transmissionMode}
          isMobileDevice={isMobileDevice}
          settings={progress.settings}
          touchInputRef={touchInputRef}
          onToggleMute={() => setProgress((p) => ({ ...p, muted: !p.muted }))}
          onTogglePause={() => setScreen('paused')}
          onCycleCamera={() =>
            setProgress((p) => {
              const idx = CAMERA_CYCLE.indexOf(p.cameraMode);
              return { ...p, cameraMode: CAMERA_CYCLE[(idx + 1) % CAMERA_CYCLE.length] };
            })
          }
          onToggleTransmission={() =>
            setProgress((p) => ({
              ...p,
              transmissionMode: p.transmissionMode === 'auto' ? 'manual' : 'auto',
            }))
          }
          onFinishDrift={() => setFinishDriftTrigger((n) => n + 1)}
          onRecover={() => setRecoverTriggerNonce((n) => n + 1)}
          onResetDrill={() => setResetDrillNonce((n) => n + 1)}
          onExitTrainingOrDrill={() => setScreen('hub')}
        />
      )}

      {/* PAUSE MODAL */}
      {screen === 'paused' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md bg-[#0d1016] border border-white/14 rounded-2xl p-6 shadow-2xl space-y-5">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#f59e0b]">PAUZA</div>
              <h2 id="pause-title" className="font-display text-2xl font-bold text-white mt-1">
                {TRACK_CATALOG[mode === 'drift_tutorial' ? 'drift_academy' : selectedTrack].name}
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="bg-[#1e232d] p-3 rounded-lg">
                <div className="text-[10px] uppercase text-[#94a3b8]">Skrzynia [{formatKeyCode(keys.transmission)}]</div>
                <div className="font-display font-bold text-sm text-white mt-0.5">
                  {progress.transmissionMode === 'manual' ? 'Manual + Sprzęgło' : 'Automatyczna'}
                </div>
              </div>
              <div className="bg-[#1e232d] p-3 rounded-lg">
                <div className="text-[10px] uppercase text-[#94a3b8]">Preset Auta</div>
                <div className="font-display font-bold text-sm text-[#f59e0b] mt-0.5">
                  {activeAutoPreset === 'drift' ? 'DRIFT' : 'WYŚCIG'}
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setScreen('playing')}
                className="w-full py-3 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#111316] font-display font-bold text-sm uppercase tracking-wider cursor-pointer"
              >
                Wznów Jazdę
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecoverTriggerNonce((n) => n + 1);
                  setScreen('playing');
                }}
                className="w-full py-2.5 rounded-lg bg-[#2a1d11] hover:bg-[#3d2914] border border-[#f59e0b]/45 text-[#fbbf24] font-display font-bold text-sm uppercase tracking-wider cursor-pointer"
              >
                Wróć na Tor (+5s kary)
              </button>
              <button
                type="button"
                onClick={isBossDuel ? handleLaunchBossDuel : handleLaunchRun}
                className="w-full py-2.5 rounded-lg bg-[#222732] hover:bg-[#2d3342] text-white font-display font-bold text-sm uppercase tracking-wider cursor-pointer"
              >
                Restartuj Przejazd
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowSettings(true)}
                  className="py-2.5 rounded-lg bg-[#222732] hover:bg-[#2d3342] text-[#cbd5e1] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-[#f59e0b]" />
                  Ustawienia
                </button>
                <button
                  type="button"
                  onClick={() => setShowTutorial(true)}
                  className="py-2.5 rounded-lg bg-[#222732] hover:bg-[#2d3342] text-[#cbd5e1] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <GraduationCap className="w-4 h-4 text-[#f59e0b]" />
                  Marek Woch
                </button>
              </div>
              <button
                type="button"
                onClick={() => setScreen('hub')}
                className="w-full py-2.5 rounded-lg bg-[#1a1d24] hover:bg-[#252a36] border border-[#323846] text-xs font-semibold text-[#94a3b8] hover:text-white cursor-pointer"
              >
                Wróć do Garażu / Mapy
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESULTS / GAME OVER MODAL */}
      {screen === 'gameover' && runResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="result-title"
          data-testid="gameover-modal"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4"
        >
          <div className="w-full max-w-lg bg-[#0d1016] border border-white/14 rounded-2xl overflow-hidden shadow-2xl">
            <div className="zelbet-hazard-bar h-1.5 w-full" />
            <div className="p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#f59e0b]">
                    {runResult.eliminated
                      ? 'ELIMINACJA Z TORU'
                      : runResult.isBossDuel
                        ? runResult.position === 1
                          ? 'BOSS POKONANY · POJEDYNEK 1v1'
                          : 'PRZEGRANY POJEDYNEK 1v1'
                        : runResult.mode === 'training'
                          ? 'TRENING UKOŃCZONY'
                          : runResult.eventType === 'drift'
                            ? 'SESJA DRIFT ZAKOŃCZONA'
                            : 'META WYŚCIGU'}
                  </div>
                  <h2 id="result-title" className="font-display text-3xl font-bold text-white mt-1">
                    {runResult.eliminated
                      ? runResult.eliminationReason || 'Odpadłeś!'
                      : runResult.isBossDuel
                        ? runResult.position === 1
                          ? 'Pokonałeś Edwarda Gierka!'
                          : 'Edward Gierek wygrał 1v1'
                        : runResult.eventType === 'drift'
                          ? `${runResult.driftPoints.toLocaleString('pl-PL')} PKT`
                          : `${runResult.position}. MIEJSCE / ${runResult.totalRacers}`}
                  </h2>
                  <p className="text-xs text-[#94a3b8] mt-1">
                    {runResult.trackName} · {runResult.carName}
                  </p>
                </div>
                {runResult.isBossDuel ? (
                  <img
                    src={GIEREK_BOSS_PORTRAIT}
                    alt="Edward Gierek"
                    className="w-16 h-20 rounded-lg object-cover border border-[#fbbf24]/80 grayscale shrink-0"
                  />
                ) : (
                  <Trophy className={`w-9 h-9 ${runResult.eliminated ? 'text-[#ef4444]' : 'text-[#f59e0b]'}`} />
                )}
              </div>

              {runResult.isBossDuel && (
                <div className="bg-[#191216] border border-[#dc2626]/40 p-3.5 rounded-xl text-xs italic text-[#e2e8f0]">
                  {runResult.position === 1 && !runResult.eliminated
                    ? '„Dobrze pojechane, towarzyszu kierowco! Zasłużyliście na pełną premię z Komitetu!”'
                    : '„Jeszcze za wolno, obywatelu! Podkręćcie silnik w garażu i uważajcie na kary!”'}
                </div>
              )}

              {/* Penalty Breakdown Banner when recoveries occurred */}
              {runResult.eventType === 'race' && (
                <div className="bg-[#151a24] border border-white/10 rounded-xl px-4 py-2.5 flex items-center justify-between text-xs">
                  <span className="text-[#94a3b8]">
                    Czas jazdy: <strong className="font-mono-tech text-white">{runResult.baseTimeSec.toFixed(2)}s</strong>
                    {runResult.penaltySec > 0 && (
                      <>
                        {' '}+ Kara <strong className="font-mono-tech text-[#f87171]">+{runResult.penaltySec}s</strong> ({runResult.recoveryCount}x Wróć na tor)
                      </>
                    )}
                  </span>
                  <span className="font-mono-tech font-bold text-[#4ade80]">
                    = {runResult.timeSec.toFixed(2)}s
                  </span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="bg-[#1d222c] p-3 rounded-lg">
                  <div className="text-[10px] uppercase text-[#94a3b8]">Czas Końcowy</div>
                  <div className="font-mono-tech text-base font-bold text-white tabular-nums">
                    {runResult.timeSec.toFixed(1)}s
                  </div>
                </div>
                <div className="bg-[#1d222c] p-3 rounded-lg">
                  <div className="text-[10px] uppercase text-[#94a3b8]">
                    {runResult.mode !== 'campaign' ? 'Tryb' : 'Zarobek PLN'}
                  </div>
                  <div className="font-mono-tech text-base font-bold text-[#4ade80] tabular-nums">
                    {runResult.mode === 'sandbox'
                      ? 'SANDBOX'
                      : runResult.mode === 'training'
                        ? 'TRENING'
                        : runResult.mode === 'drift_tutorial'
                          ? 'AKADEMIA'
                          : `+${runResult.cashEarned.toLocaleString('pl-PL')}`}
                  </div>
                </div>
                <div className="bg-[#1d222c] p-3 rounded-lg">
                  <div className="text-[10px] uppercase text-[#94a3b8]">Doświadczenie</div>
                  <div className="font-mono-tech text-base font-bold text-[#f59e0b] tabular-nums">
                    {runResult.mode !== 'campaign' ? '—' : `+${runResult.xpEarned} XP`}
                  </div>
                </div>
              </div>

              {runResult.isNewRecord && (
                <div className="bg-[#122a1c] border border-[#22c55e] p-2.5 rounded-lg text-center text-xs font-bold text-[#4ade80]">
                  NOWY REKORD TORU! Przejazd zapisany w Klasyfikacji i jako Duch do Treningu!
                </div>
              )}

              {runResult.leveledUp && (
                <div className="bg-[#282112] border border-[#f59e0b] p-3 rounded-lg text-center text-xs font-bold text-[#fbbf24]">
                  AWANS! Osiągnąłeś Poziom {runResult.newLevel} — masz nowy Punkt Rozwoju XP do wydania!
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  data-start="true"
                  onClick={runResult.isBossDuel ? handleLaunchBossDuel : handleLaunchRun}
                  className="flex-1 py-3 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#111316] font-display font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  {runResult.isBossDuel ? 'Rewanż z Gierkiem' : 'Jedź Ponownie'}
                </button>
                <button
                  type="button"
                  onClick={() => setScreen('hub')}
                  className="flex-1 py-3 rounded-lg bg-[#222732] hover:bg-[#2d3342] text-white font-display font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Wrench className="w-4 h-4" />
                  Garaż / Wybór Toru
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODALS */}
      {showGarage && (
        <GarageModal
          mode={mode}
          progress={progress}
          initialPreset={activeAutoPreset}
          onSelectCar={handleSelectCar}
          onBuyCar={handleBuyCar}
          onUpgradePart={handleUpgradePart}
          onSelectEngineSwap={handleSelectOrBuyEngineSwap}
          onUpgradeEnginePart={handleUpgradeEnginePart}
          onChangeCarColor={handleChangeCarColor}
          onChangeDrivetrain={handleChangeDrivetrain}
          onUpdateGierkowoz={handleUpdateGierkowoz}
          onClose={() => setShowGarage(false)}
        />
      )}

      {showXpPerks && (
        <XpPerksModal
          progress={progress}
          onUpgradePerk={handleUpgradePerk}
          onClose={() => setShowXpPerks(false)}
        />
      )}

      {showTutorial && <TutorialModal nickname={progress.nickname} onClose={handleCloseTutorial} />}

      {showSettings && (
        <SettingsModal
          progress={progress}
          onUpdateSettings={handleUpdateSettings}
          onImportProgress={(imported) => {
            setProgress(imported);
            saveProgress(imported);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showLeaderboards && (
        <LeaderboardModal
          progress={progress}
          initialTrackId={selectedTrack}
          onClose={() => setShowLeaderboards(false)}
        />
      )}
    </div>
  );
}
