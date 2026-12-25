import { useCallback, useEffect, useRef, useState } from 'react';
import { GraduationCap, Play, RotateCcw, Settings, Trophy, Wrench } from 'lucide-react';
import { BossAvatar } from './components/BossAvatar';
import { ControllerGlyph } from './components/ControllerGlyph';
import { GameCanvas, GarageCameraCommand } from './components/GameCanvas';
import { GarageModal } from './components/GarageModal';
import { GaugesHUD } from './components/GaugesHUD';
import { LeaderboardModal } from './components/LeaderboardModal';
import { HubTab, MainHub } from './components/MainHub';
import { MultiplayerModal } from './components/MultiplayerModal';
import { SettingsModal } from './components/SettingsModal';
import { TutorialModal } from './components/TutorialModal';
import { XpPerksModal } from './components/XpPerksModal';
import { CAR_CATALOG, getXpPerkUpgradeCost, MAX_DIFFICULTY, TRACK_CATALOG } from './game/catalog';
import { GamepadBrand, getGamepadBrandLabel, getGamepadGlyphs } from './game/gamepad';
import { useGamepadNavigation } from './game/useGamepadNavigation';
import { useIsMobileDevice } from './game/mobileDetect';
import { MultiplayerClient, MpConnectionStatus } from './game/multiplayer';
import { ReplayCameraMode } from './game/replay';
import { evaluateCompletedObjectives } from './game/objectives';
import { computeCarStats } from './game/physics';
import {
  applyRewardsToProgress,
  computeBossDuelReward,
  computeDriftReward,
  computeRaceReward,
  getAutoPresetForEvent,
  isTrackUnlockedForMode,
  loadProgress,
  recordTrackLeaderboardResult,
  saveProgress,
} from './game/progress';
import { computeCarRating, getRatingTierInfo } from './game/rating';
import { formatKeyCode } from './game/settings';
import {
  AppScreen,
  BuildPresetType,
  CameraMode,
  CarId,
  CarLiveryConfig,
  DriftDrillId,
  Drivetrain,
  EnginePartSlot,
  EngineSwapId,
  GameMode,
  GameSettings,
  LiveTelemetry,
  MpPlayerPose,
  MpRoomState,
  PlayerProgress,
  RunResultSnapshot,
  SandboxGierkowozTuning,
  SavedCarLivery,
  TireCompoundId,
  TouchControlState,
  TrackGhostRun,
  TrackId,
  UpgradeKey,
  XpPerkId,
} from './game/types';

const CAMERA_CYCLE: CameraMode[] = ['third', 'hood', 'first', 'top', 'far'];

const INITIAL_TELEMETRY: LiveTelemetry = {
  carId: 'fiat_126p',
  horsepower: 24,
  isElectric: false,
  powerKw: 0,
  maxPowerKw: 18,
  regenPct: 0,
  playerRating: 487,
  avgRivalRating: 564,
  ratingDiffPct: 0,
  ratingPayoutMult: 1,
  introCutsceneSec: 0,
  introGridEntries: [],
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
  const [selectedLaps, setSelectedLaps] = useState<number>(3);
  const [garagePreviewCarId, setGaragePreviewCarId] = useState<CarId | null>(null);
  const garageCameraCmdRef = useRef<GarageCameraCommand>({
    zoomDelta: 0,
    resetNonce: 0,
    autoRotateNonce: 0,
  });
  const [runNonce, setRunNonce] = useState<number>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' ? 1 : 0;
  });
  const [finishDriftTrigger, setFinishDriftTrigger] = useState<number>(0);
  const [recoverTriggerNonce, setRecoverTriggerNonce] = useState<number>(0);
  const [resetDrillNonce, setResetDrillNonce] = useState<number>(0);
  const [skipIntroNonce, setSkipIntroNonce] = useState<number>(0);

  const [showTutorial, setShowTutorial] = useState<boolean>(false);
  const [showGarage, setShowGarage] = useState<boolean>(false);
  const [showXpPerks, setShowXpPerks] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showLeaderboards, setShowLeaderboards] = useState<boolean>(false);
  const [showMultiplayer, setShowMultiplayer] = useState<boolean>(false);

  // Real-time WebSocket multiplayer state
  const mpClientRef = useRef<MultiplayerClient | null>(null);
  const mpRemotePosesRef = useRef<Record<string, MpPlayerPose>>({});
  const [mpStatus, setMpStatus] = useState<MpConnectionStatus>('disconnected');
  const [mpMyPlayerId, setMpMyPlayerId] = useState<string | null>(null);
  const [mpRoom, setMpRoom] = useState<MpRoomState | null>(null);
  const [mpError, setMpError] = useState<string | null>(null);
  const [mpRaceActive, setMpRaceActive] = useState<boolean>(false);

  const [telemetry, setTelemetry] = useState<LiveTelemetry>(INITIAL_TELEMETRY);
  const [runResult, setRunResult] = useState<RunResultSnapshot | null>(null);
  const [photoMode, setPhotoMode] = useState<boolean>(false);
  const [replayActive, setReplayActive] = useState<boolean>(false);
  const [replayCameraMode, setReplayCameraMode] = useState<ReplayCameraMode>('chase');
  const [replayDurationSec, setReplayDurationSec] = useState<number>(0);
  const [ghostVisible, setGhostVisible] = useState<boolean>(true);
  const [gamepadStatus, setGamepadStatus] = useState<{ connected: boolean; brand: GamepadBrand; name: string }>({
    connected: false,
    brand: 'generic',
    name: '',
  });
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

  // [O] toggles Photo Mode during active driving (P stays bound to Pause)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyO' && screen === 'playing' && !replayActive) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        setPhotoMode((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, replayActive]);

  useEffect(() => {
    if (screen !== 'playing' && photoMode) setPhotoMode(false);
    if (screen !== 'gameover' && replayActive) setReplayActive(false);
  }, [screen, photoMode, replayActive]);

  // Connect WebSocket client lazily when multiplayer modal opens or while in a room
  useEffect(() => {
    if (!showMultiplayer && !mpRoom && !mpRaceActive) return;
    if (!mpClientRef.current) {
      const client = new MultiplayerClient();
      mpClientRef.current = client;
      client.onStatusChange((st) => setMpStatus(st));
      client.onEvent((evt) => {
        if (evt.type === 'welcome') {
          setMpMyPlayerId(evt.playerId);
        } else if (evt.type === 'room:state') {
          setMpRoom(evt.room);
          if (evt.room.phase === 'lobby') {
            setMpRaceActive(false);
          }
        } else if (evt.type === 'room:left') {
          setMpRoom(null);
          setMpRaceActive(false);
          mpRemotePosesRef.current = {};
        } else if (evt.type === 'room:error') {
          setMpError(evt.message);
        } else if (evt.type === 'race:started') {
          mpRemotePosesRef.current = {};
          setMpRoom(evt.room);
          setMpError(null);
          setShowMultiplayer(false);
          setSelectedTrack(evt.room.trackId);
          setIsBossDuel(false);
          setMpRaceActive(true);
          setScreen('playing');
          setRunNonce((n) => n + 1);
        } else if (evt.type === 'race:poses') {
          const next = mpRemotePosesRef.current;
          for (const p of evt.poses) {
            next[p.playerId] = p;
          }
        }
      });
    }
    mpClientRef.current.connect();
  }, [showMultiplayer, mpRoom, mpRaceActive]);

  useEffect(() => {
    return () => {
      mpClientRef.current?.disconnect();
    };
  }, []);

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
        const trackSafe = isTrackUnlockedForMode(selectedTrack, progress.level, 'campaign')
          ? selectedTrack
          : TRACK_CATALOG[selectedTrack].eventType === 'drift'
            ? 'parking_bestia_home'
            : 'pierzchaly_ring';
        if (trackSafe !== selectedTrack) {
          setSelectedTrack(trackSafe);
        }
        const beaten = progress.campaignProgress[trackSafe] || 0;
        setDifficulty((d) => Math.min(MAX_DIFFICULTY, Math.min(d, Math.max(1, beaten + 1))));
      }
      if (nextMode === 'training' && hubTab === 'boss') {
        setHubTab('race');
      }
    },
    [progress.selectedCar, progress.campaignProgress, progress.level, selectedTrack, hubTab],
  );

  const handleLaunchRun = useCallback(() => {
    if (mode === 'campaign' && !isTrackUnlockedForMode(selectedTrack, progress.level, mode)) {
      return;
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setIsBossDuel(false);
    setRunResult(null);
    const track = TRACK_CATALOG[selectedTrack];
    if (track.eventType === 'race' && mode !== 'training' && mode !== 'drift_tutorial') {
      setTelemetry((t) => ({ ...t, introCutsceneSec: 4.4, introGridEntries: [] }));
    } else {
      setTelemetry((t) => ({ ...t, introCutsceneSec: 0, introGridEntries: [] }));
    }
    setRunNonce((n) => n + 1);
    setScreen('playing');
  }, [selectedTrack, mode, progress.level]);

  const handleLaunchBossDuel = useCallback(() => {
    if (mode === 'campaign' && !isTrackUnlockedForMode(selectedTrack, progress.level, mode)) {
      return;
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setIsBossDuel(true);
    setRunResult(null);
    setTelemetry((t) => ({ ...t, introCutsceneSec: 4.4, introGridEntries: [] }));
    setRunNonce((n) => n + 1);
    setScreen('playing');
  }, [selectedTrack, mode, progress.level]);

  const handleEnterHub = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setScreen('hub');
  }, []);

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
        handleLaunchRun();
        return;
      }

      const bindings = progress.settings.keyBindings;
      if (screen === 'playing') {
        if ((telemetry.introCutsceneSec ?? 0) > 0 && (e.code === 'Space' || e.code === 'Enter')) {
          e.preventDefault();
          setSkipIntroNonce((n) => n + 1);
          return;
        }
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
  }, [screen, showTutorial, showSettings, selectedTrack, mode, progress.settings.keyBindings, telemetry.introCutsceneSec, handleLaunchRun]);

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

      const ratingMult = raw.ratingPayoutMult ?? 1;
      if (raw.isBossDuel) {
        const wonBoss = !raw.eliminated && raw.position === 1;
        const firstWin = !progress.bossGierekDefeated;
        const r = computeBossDuelReward(wonBoss, firstWin, progress, ratingMult);
        cashEarned = r.cash;
        xpEarned = r.xp;
        wonLevel = wonBoss;
      } else if (raw.eventType === 'race') {
        const r = computeRaceReward(
          raw.trackId,
          raw.difficulty,
          raw.position,
          raw.eliminated,
          progress,
          ratingMult,
          raw.lapCount ?? selectedLaps,
        );
        cashEarned = r.cash;
        xpEarned = r.xp;
        wonLevel = r.won;
      } else {
        const r = computeDriftReward(raw.trackId, raw.driftPoints, raw.eliminated, progress);
        cashEarned = r.cash;
        xpEarned = r.xp;
      }

      const objEval = !raw.isBossDuel
        ? evaluateCompletedObjectives({
            trackId: raw.trackId,
            carId: raw.carId,
            position: raw.position,
            penaltySec: raw.penaltySec,
            recoveryCount: raw.recoveryCount,
            eliminated: raw.eliminated,
            totalDriftTimeSec: raw.totalDriftTimeSec ?? 0,
            alreadyCompleted: progress.completedObjectives ?? [],
          })
        : { newlyCompleted: [], bonusCash: 0, bonusXp: 0 };

      cashEarned += objEval.bonusCash;
      xpEarned += objEval.bonusXp;

      const { next, leveledUp } = applyRewardsToProgress(progress, cashEarned, xpEarned);

      const updatedCampaign = { ...next.campaignProgress };
      if (!raw.isBossDuel && wonLevel && raw.difficulty > (updatedCampaign[raw.trackId] || 0)) {
        updatedCampaign[raw.trackId] = raw.difficulty;
      }

      const updatedBestDrift = { ...next.bestDriftScores };
      if (raw.eventType === 'drift' && raw.driftPoints > (updatedBestDrift[raw.trackId] || 0)) {
        updatedBestDrift[raw.trackId] = raw.driftPoints;
      }

      const updatedObjectives = Array.from(
        new Set([...(next.completedObjectives ?? []), ...objEval.newlyCompleted.map((o) => o.id)]),
      );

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
        completedObjectives: updatedObjectives,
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
        completedObjectiveTitles: objEval.newlyCompleted.map((o) => o.title),
        objectiveCashBonus: objEval.bonusCash,
        objectiveXpBonus: objEval.bonusXp,
      });
      setScreen('gameover');
    },
    [progress, selectedLaps],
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

  const handleSelectTireCompound = (
    carId: CarId,
    preset: BuildPresetType,
    compound: TireCompoundId,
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
            tireCompound: compound,
          },
        },
      },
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
      const nextLiveries = { ...(p.carLiveries || {}) };
      if (nextLiveries[carId]) {
        nextLiveries[carId] = {
          ...nextLiveries[carId]!,
          paintColor: hex || CAR_CATALOG[carId].primaryColor,
        };
      }
      return { ...p, carColors: nextColors, carLiveries: nextLiveries };
    });
  };

  const handleChangeCarLivery = (carId: CarId, livery: CarLiveryConfig) => {
    setProgress((p) => ({
      ...p,
      carColors: { ...(p.carColors || {}), [carId]: livery.paintColor },
      carLiveries: { ...(p.carLiveries || {}), [carId]: livery },
    }));
  };

  const handleSaveCarLiverySlot = (carId: CarId, name: string, livery: CarLiveryConfig) => {
    setProgress((p) => {
      const existing = [...(p.savedLiveries?.[carId] ?? [])];
      const newSlot: SavedCarLivery = {
        ...livery,
        id: `liv_${Date.now()}`,
        name: name.trim().slice(0, 20) || `Wygląd ${existing.length + 1}`,
      };
      const updated = [newSlot, ...existing].slice(0, 6);
      return {
        ...p,
        savedLiveries: { ...(p.savedLiveries || {}), [carId]: updated },
      };
    });
  };

  const handleDeleteCarLiverySlot = (carId: CarId, slotId: string) => {
    setProgress((p) => {
      const existing = p.savedLiveries?.[carId] ?? [];
      return {
        ...p,
        savedLiveries: {
          ...(p.savedLiveries || {}),
          [carId]: existing.filter((s) => s.id !== slotId),
        },
      };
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
    setProgress((p) => {
      const currentLvl = p.xpPerks[perkId] || 0;
      const cost = getXpPerkUpgradeCost(currentLvl);
      if (currentLvl >= 5 || p.skillPoints < cost) return p;
      return {
        ...p,
        skillPoints: p.skillPoints - cost,
        xpPerks: {
          ...p.xpPerks,
          [perkId]: currentLvl + 1,
        },
      };
    });
  };

  const handleCycleCamera = useCallback(() => {
    setProgress((p) => {
      const idx = CAMERA_CYCLE.indexOf(p.cameraMode);
      return { ...p, cameraMode: CAMERA_CYCLE[(idx + 1) % CAMERA_CYCLE.length] };
    });
  }, []);

  const handleToggleTransmission = useCallback(() => {
    setProgress((p) => ({
      ...p,
      transmissionMode: p.transmissionMode === 'auto' ? 'manual' : 'auto',
    }));
  }, []);

  const handleGamepadPause = useCallback(() => {
    setScreen((prev) => (prev === 'playing' ? 'paused' : prev === 'paused' ? 'playing' : prev));
  }, []);

  const anyModalOpen =
    showSettings || showGarage || showXpPerks || showLeaderboards || showTutorial || showMultiplayer;

  const handleGamepadBack = useCallback(() => {
    if (showSettings) setShowSettings(false);
    else if (showTutorial) setShowTutorial(false);
    else if (showXpPerks) setShowXpPerks(false);
    else if (showLeaderboards) setShowLeaderboards(false);
    else if (showMultiplayer) setShowMultiplayer(false);
    else if (showGarage) {
      setShowGarage(false);
      setGaragePreviewCarId(null);
    } else if (screen === 'paused') {
      setScreen('playing');
    } else if (screen === 'gameover') {
      setScreen('hub');
    }
  }, [showSettings, showTutorial, showXpPerks, showLeaderboards, showMultiplayer, showGarage, screen]);

  const handleGamepadStart = useCallback(() => {
    if (anyModalOpen) return;
    if (screen === 'title') {
      handleEnterHub();
    } else if (screen === 'hub') {
      if (hubTab === 'boss' && mode !== 'training' && mode !== 'drift_tutorial') {
        handleLaunchBossDuel();
      } else {
        handleLaunchRun();
      }
    } else if (screen === 'paused') {
      setScreen('playing');
    } else if (screen === 'gameover') {
      if (runResult?.isBossDuel) handleLaunchBossDuel();
      else handleLaunchRun();
    }
  }, [anyModalOpen, screen, hubTab, mode, runResult, handleEnterHub, handleLaunchBossDuel, handleLaunchRun]);

  useGamepadNavigation({
    menuNavActive: screen !== 'playing' || anyModalOpen,
    onBack: handleGamepadBack,
    onStart: handleGamepadStart,
    onStatusChange: setGamepadStatus,
  });

  const handleGamepadConfirm = useCallback(() => {
    if (anyModalOpen) return;
    if (screen === 'title') {
      handleEnterHub();
    } else if (screen === 'playing' && (telemetry.introCutsceneSec ?? 0) > 0) {
      setSkipIntroNonce((n) => n + 1);
    } else if (screen === 'paused') {
      setScreen('playing');
    }
  }, [anyModalOpen, screen, telemetry.introCutsceneSec, handleEnterHub]);

  const padBrand = gamepadStatus.brand === 'playstation' ? 'playstation' : 'xbox';
  const gpGlyphs = getGamepadGlyphs(padBrand);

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
        selectedLaps={selectedLaps}
        isGarageOpen={showGarage}
        garagePreviewCarId={showGarage ? garagePreviewCarId : null}
        garageCameraCmdRef={garageCameraCmdRef}
        carId={progress.selectedCar}
        progress={progress}
        isMobileDevice={isMobileDevice}
        cameraMode={progress.cameraMode}
        transmissionMode={progress.transmissionMode}
        runNonce={runNonce}
        finishDriftTrigger={finishDriftTrigger}
        recoverTriggerNonce={recoverTriggerNonce}
        resetDrillNonce={resetDrillNonce}
        skipIntroNonce={skipIntroNonce}
        photoMode={photoMode}
        replayActive={replayActive}
        replayCameraMode={replayCameraMode}
        ghostVisible={ghostVisible}
        onReplayReady={setReplayDurationSec}
        touchInputRef={touchInputRef}
        multiplayerSession={
          mpRaceActive && mpRoom
            ? {
                active: true,
                roomCode: mpRoom.code,
                myPlayerId: mpMyPlayerId,
                remotePlayers: mpRoom.players,
                remotePosesRef: mpRemotePosesRef,
                collisionsEnabled: mpRoom.collisionsEnabled ?? true,
                onSendPose: (pose) => mpClientRef.current?.sendPose(pose),
                onFinishMp: (finishTimeSec, penaltySec) => {
                  mpClientRef.current?.sendFinish(finishTimeSec, penaltySec);
                  setMpRaceActive(false);
                },
              }
            : undefined
        }
        onTelemetry={setTelemetry}
        onDrillCompleted={handleDrillCompleted}
        onSaveGhostRun={handleSaveGhostRun}
        onRunComplete={handleRunComplete}
        onGamepadStatusChange={setGamepadStatus}
        onGamepadPause={handleGamepadPause}
        onGamepadConfirm={handleGamepadConfirm}
        onCycleCamera={handleCycleCamera}
        onToggleTransmission={handleToggleTransmission}
      />

      {/* TITLE SCREEN */}
      {screen === 'title' && (
        <div className="fixed inset-0 z-30 flex flex-col justify-between p-6 sm:p-10 pointer-events-none">
          <div className="my-auto w-full max-w-[440px] pointer-events-auto anim-enter-left zelbet-panel rounded-2xl overflow-hidden">
            <div className="zelbet-hazard-bar h-1 w-full" />
            <div className="p-6 sm:p-7">
            <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#94a3b8] mb-3.5 whitespace-nowrap">
              <span className="text-[#fbbf24]">ŻELBET EDITION</span>
              {gamepadStatus.connected && (
                <span data-testid="title-gamepad-badge" className="text-[#4ade80] font-mono-tech inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4ade80]" />
                  PAD: {getGamepadBrandLabel(gamepadStatus.brand).toUpperCase()}
                </span>
              )}
            </div>

            <svg viewBox="0 0 420 92" className="w-full max-w-[355px] h-auto" aria-label="Eternite Racing">
              <defs>
                <linearGradient id="etnGold" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#fde68a" />
                  <stop offset="50%" stopColor="#f59e0b" />
                  <stop offset="100%" stopColor="#ea580c" />
                </linearGradient>
                <linearGradient id="etnSteel" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="100%" stopColor="#cbd5e1" />
                </linearGradient>
              </defs>
              {/* Split-apex infinity chevron emblem */}
              <polygon points="4,46 28,14 48,14 24,46 48,78 28,78" fill="url(#etnGold)" />
              <polygon points="28,46 46,24 62,24 44,46 62,68 46,68" fill="#38bdf8" opacity="0.9" />
              <text
                x="76"
                y="49"
                fill="url(#etnSteel)"
                fontFamily="Chakra Petch, sans-serif"
                fontStyle="italic"
                fontWeight="700"
                fontSize="44"
                letterSpacing="2.5"
              >
                ETERNITE
              </text>
              <text
                x="78"
                y="79"
                fill="url(#etnGold)"
                fontFamily="Chakra Petch, sans-serif"
                fontWeight="700"
                fontSize="23"
                letterSpacing="9.5"
              >
                RACING
              </text>
              <line x1="232" y1="71" x2="404" y2="71" stroke="#38bdf8" strokeWidth="2" strokeOpacity="0.45" />
            </svg>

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

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                data-testid="title-hub-btn"
                data-start="true"
                onClick={handleEnterHub}
                className="w-full py-3.5 px-5 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#0b0e14] font-display font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer zelbet-cta"
              >
                <Wrench className="w-4 h-4" />
                Garaż
              </button>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  data-testid="title-settings-btn"
                  onClick={() => setShowSettings(true)}
                  className="flex-1 py-2.5 px-4 rounded-lg bg-[#161e2e] hover:bg-[#1f2a40] border border-[#38bdf8]/40 text-xs font-display font-bold uppercase tracking-wider text-[#e2e8f0] flex items-center justify-center gap-2 cursor-pointer zelbet-btn-spring"
                >
                  <Settings className="w-3.5 h-3.5 text-[#38bdf8]" />
                  Ustawienia
                </button>

                <button
                  type="button"
                  onClick={() => setShowTutorial(true)}
                  className="flex-1 py-2.5 px-4 rounded-lg bg-[#141923] hover:bg-[#1d2432] border border-white/12 text-xs font-semibold text-[#e2e8f0] flex items-center justify-center gap-2 cursor-pointer zelbet-btn-spring"
                >
                  <img
                    src="/assets/aistudio/image_36ae499e.png"
                    alt="Marek Woch"
                    className="w-5 h-5 rounded-full object-cover border border-[#f59e0b]/80"
                  />
                  Poradnik Wocha
                </button>
              </div>
            </div>
            </div>
          </div>

          {!isMobileDevice && (
            <div
              data-testid="title-controls-bar"
              className="mx-auto bg-[#0b0e14]/88 px-4 py-1.5 rounded-lg text-center text-[11px] tracking-wide text-[#94a3b8] border border-white/10 inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1"
            >
              {gamepadStatus.connected ? (
                <>
                  <span className="inline-flex items-center gap-1 text-[#e2e8f0]">
                    <ControllerGlyph label={gpGlyphs.throttle} brand={padBrand} />
                    <ControllerGlyph label={gpGlyphs.brake} brand={padBrand} />
                    <ControllerGlyph label={gpGlyphs.steer} brand={padBrand} /> Gaz & Skręt
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ControllerGlyph label={gpGlyphs.handbrake} brand={padBrand} /> Ręczny
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ControllerGlyph label={gpGlyphs.nitro} brand={padBrand} /> Nitro
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ControllerGlyph label={gpGlyphs.camera} brand={padBrand} /> Kamery
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ControllerGlyph label={gpGlyphs.recover} brand={padBrand} /> Wróć (+5s)
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#fbbf24]">
                    <ControllerGlyph label={gpGlyphs.dpad} brand={padBrand} /> Nawiguj ·{' '}
                    <ControllerGlyph label={gpGlyphs.confirm} brand={padBrand} /> OK
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[#e2e8f0] font-semibold">
                    {formatKeyCode(keys.throttle)}/{formatKeyCode(keys.steerLeft)}/{formatKeyCode(keys.brake)}/{formatKeyCode(keys.steerRight)}
                  </span>{' '}
                  Gaz & Skręt · <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.handbrake)}</span> Ręczny ·{' '}
                  <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.recover)}</span> Wróć na tor (+5s) ·{' '}
                  <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.camera)}</span> Kamery ·{' '}
                  <span className="text-[#e2e8f0] font-semibold">{formatKeyCode(keys.transmission)}</span> Skrzynia
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* MAIN HUB */}
      {screen === 'hub' && !showGarage && (
        <MainHub
          mode={mode}
          hubTab={hubTab}
          selectedTrack={selectedTrack}
          selectedDrill={selectedDrill}
          difficulty={difficulty}
          selectedLaps={selectedLaps}
          progress={progress}
          gamepadStatus={gamepadStatus}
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
          onChangeLaps={setSelectedLaps}
          onOpenGarage={() => {
            setGaragePreviewCarId(progress.selectedCar);
            setShowGarage(true);
          }}
          onOpenXpPerks={() => setShowXpPerks(true)}
          onOpenTutorial={() => setShowTutorial(true)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenLeaderboards={() => setShowLeaderboards(true)}
          onOpenMultiplayer={() => setShowMultiplayer(true)}
          onLaunchRun={handleLaunchRun}
          onLaunchBossDuel={handleLaunchBossDuel}
          onEditNickname={(nick) => setProgress((p) => ({ ...p, nickname: nick }))}
        />
      )}

      {/* ACTIVE GAMEPLAY HUD */}
      {screen === 'playing' && !photoMode && (
        <GaugesHUD
          telemetry={telemetry}
          trackId={mode === 'drift_tutorial' ? 'drift_academy' : selectedTrack}
          mode={mode}
          muted={progress.muted}
          transmissionMode={progress.transmissionMode}
          isMobileDevice={isMobileDevice}
          settings={progress.settings}
          gamepadStatus={gamepadStatus}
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
          onSkipIntro={() => setSkipIntroNonce((n) => n + 1)}
          onExitTrainingOrDrill={() => setScreen('hub')}
          hasSavedGhost={Boolean(progress.ghostRuns?.[selectedTrack]?.frames?.length)}
          ghostVisible={ghostVisible}
          onToggleGhost={() => setGhostVisible((v) => !v)}
          onEnterPhotoMode={() => setPhotoMode(true)}
        />
      )}

      {/* PHOTO MODE MINIMAL OVERLAY */}
      {screen === 'playing' && photoMode && (
        <div className="fixed inset-x-0 bottom-5 z-40 flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto zelbet-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-3 text-xs text-[#e2e8f0]">
            <span className="font-display font-bold uppercase tracking-wider text-[#f59e0b]">Tryb foto</span>
            <span className="text-[#94a3b8]">Przeciągnij / strzałki: obrót · Kółko: zoom</span>
            <button
              type="button"
              onClick={() => setPhotoMode(false)}
              className="px-3 py-1 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#0b0e14] font-display font-bold uppercase text-[11px] cursor-pointer"
            >
              Wyjdź [O]
            </button>
          </div>
        </div>
      )}

      {/* CINEMATIC REPLAY CONTROLS */}
      {screen === 'gameover' && replayActive && (
        <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto zelbet-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-display font-bold uppercase tracking-wider text-[#f59e0b] mr-1">
              Powtórka ({replayDurationSec.toFixed(0)}s)
            </span>
            {([
              ['chase', 'Za autem'],
              ['trackside', 'Przy torze'],
              ['orbit', 'Orbita'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setReplayCameraMode(id)}
                className={`px-2.5 py-1 rounded-lg font-display font-bold uppercase text-[11px] cursor-pointer ${
                  replayCameraMode === id
                    ? 'bg-[#38bdf8] text-[#0b0e14]'
                    : 'bg-[#1a202c] hover:bg-[#252d3d] text-[#cbd5e1]'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setReplayActive(false)}
              className="ml-1 px-3 py-1 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#0b0e14] font-display font-bold uppercase text-[11px] cursor-pointer"
            >
              Zakończ powtórkę
            </button>
          </div>
        </div>
      )}

      {/* PAUSE MODAL */}
      {screen === 'paused' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md zelbet-panel rounded-2xl overflow-hidden">
            <div className="zelbet-hazard-bar h-1 w-full" />
            <div className="p-6 space-y-5">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#f59e0b]">PAUZA</div>
              <h2 id="pause-title" className="font-display text-2xl font-bold text-white mt-1">
                {TRACK_CATALOG[mode === 'drift_tutorial' ? 'drift_academy' : selectedTrack].name}
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="bg-[#1e232d] p-3 rounded-lg">
                <div className="text-[10px] uppercase text-[#94a3b8]">
                  Skrzynia [{gamepadStatus.connected ? gpGlyphs.transmission : formatKeyCode(keys.transmission)}]
                </div>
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
              {gamepadStatus.connected && (
                <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] text-[#94a3b8]">
                  <span className="inline-flex items-center gap-1">
                    <ControllerGlyph label={gpGlyphs.dpad} brand={padBrand} /> Wybór
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ControllerGlyph label={gpGlyphs.confirm} brand={padBrand} /> Zatwierdź
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ControllerGlyph label={gpGlyphs.back} brand={padBrand} /> Wznów
                  </span>
                </div>
              )}
            </div>
            </div>
          </div>
        </div>
      )}

      {/* RESULTS / GAME OVER MODAL */}
      {screen === 'gameover' && !replayActive && runResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="result-title"
          data-testid="gameover-modal"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4"
        >
          <div className="w-full max-w-lg zelbet-panel rounded-2xl overflow-hidden">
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
                  <BossAvatar
                    alt="Edward Gierek"
                    className="w-16 h-20 rounded-lg object-cover border border-[#fbbf24]/80 shrink-0"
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

              {/* Rating comparison & payout multiplier */}
              {runResult.eventType === 'race' &&
                typeof runResult.playerRating === 'number' &&
                typeof runResult.avgRivalRating === 'number' &&
                runResult.mode === 'campaign' && (
                  <div
                    data-testid="gameover-rating-breakdown"
                    className="bg-[#151a24] border border-white/10 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[#94a3b8] inline-flex items-center gap-1.5 flex-wrap">
                      <span>Ocena:</span>
                      <span
                        className="px-1.5 py-0.5 rounded font-display font-bold text-[10px] text-[#0b0e14]"
                        style={{ backgroundColor: getRatingTierInfo(runResult.playerRating).color }}
                      >
                        {getRatingTierInfo(runResult.playerRating).code}
                      </span>
                      <strong className="font-mono-tech text-[#f59e0b]">{runResult.playerRating}</strong>
                      <span>vs rywale</span>
                      <strong className="font-mono-tech text-white">{runResult.avgRivalRating}</strong>
                      <span className="font-mono-tech text-[#cbd5e1]">
                        ({(runResult.ratingDiffPct ?? 0) >= 0 ? '+' : ''}
                        {Math.round((runResult.ratingDiffPct ?? 0) * 100)}%)
                      </span>
                    </span>
                    <span
                      className={`font-mono-tech font-bold px-2 py-0.5 rounded ${
                        (runResult.ratingPayoutMult ?? 1) < 0.99
                          ? 'bg-[#3b1d1d] text-[#f87171]'
                          : (runResult.ratingPayoutMult ?? 1) > 1.01
                            ? 'bg-[#122a1c] text-[#4ade80]'
                            : 'bg-[#1f2532] text-[#e2e8f0]'
                      }`}
                    >
                      Mnożnik PLN: x{(runResult.ratingPayoutMult ?? 1).toFixed(2)}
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

              {runResult.completedObjectiveTitles && runResult.completedObjectiveTitles.length > 0 && (
                <div className="bg-[#122436] border border-[#38bdf8]/60 p-2.5 rounded-lg text-center text-xs font-bold text-[#7dd3fc]">
                  Cele dodatkowe zaliczone: {runResult.completedObjectiveTitles.join(', ')} (+
                  {(runResult.objectiveCashBonus ?? 0).toLocaleString('pl-PL')} PLN · +{runResult.objectiveXpBonus ?? 0} XP)
                </div>
              )}

              {runResult.leveledUp && (
                <div className="bg-[#282112] border border-[#f59e0b] p-3 rounded-lg text-center text-xs font-bold text-[#fbbf24]">
                  AWANS! Osiągnąłeś Poziom {runResult.newLevel} — masz nowy Punkt Rozwoju XP do wydania!
                </div>
              )}

              {replayDurationSec >= 1.5 && (
                <button
                  type="button"
                  data-testid="results-replay-btn"
                  onClick={() => setReplayActive(true)}
                  className="w-full py-2.5 rounded-lg bg-[#112432] hover:bg-[#183347] border border-[#38bdf8]/55 text-[#7dd3fc] font-display font-bold text-xs uppercase tracking-wider cursor-pointer"
                >
                  Powtórka wyścigu ({replayDurationSec.toFixed(0)}s · kamery filmowe)
                </button>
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
              {gamepadStatus.connected && (
                <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] text-[#94a3b8]">
                  <span className="inline-flex items-center gap-1">
                    <ControllerGlyph label={gpGlyphs.confirm} brand={padBrand} /> Zatwierdź
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ControllerGlyph label={gpGlyphs.back} brand={padBrand} /> Garaż
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ControllerGlyph label={gpGlyphs.pause} brand={padBrand} /> Restart
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODALS */}
      {showGarage && (
        <GarageModal
          mode={mode}
          progress={progress}
          gamepadStatus={gamepadStatus}
          initialPreset={activeAutoPreset}
          onSelectCar={handleSelectCar}
          onPreviewCarChange={setGaragePreviewCarId}
          onCameraZoom={(delta) => {
            garageCameraCmdRef.current.zoomDelta += delta;
          }}
          onCameraReset={() => {
            garageCameraCmdRef.current.resetNonce += 1;
          }}
          onCameraAutoRotate={() => {
            garageCameraCmdRef.current.autoRotateNonce += 1;
          }}
          onBuyCar={handleBuyCar}
          onUpgradePart={handleUpgradePart}
          onSelectEngineSwap={handleSelectOrBuyEngineSwap}
          onUpgradeEnginePart={handleUpgradeEnginePart}
          onChangeCarColor={handleChangeCarColor}
          onChangeCarLivery={handleChangeCarLivery}
          onSaveCarLiverySlot={handleSaveCarLiverySlot}
          onDeleteCarLiverySlot={handleDeleteCarLiverySlot}
          onChangeDrivetrain={handleChangeDrivetrain}
          onSelectTireCompound={handleSelectTireCompound}
          onUpdateGierkowoz={handleUpdateGierkowoz}
          onClose={() => {
            setShowGarage(false);
            setGaragePreviewCarId(null);
          }}
        />
      )}

      {showXpPerks && (
        <XpPerksModal
          progress={progress}
          onUpgradePerk={handleUpgradePerk}
          onClose={() => setShowXpPerks(false)}
        />
      )}

      {showTutorial && (
        <TutorialModal
          nickname={progress.nickname}
          gamepadStatus={gamepadStatus}
          onClose={handleCloseTutorial}
        />
      )}

      {showSettings && (
        <SettingsModal
          progress={progress}
          gamepadStatus={gamepadStatus}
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

      <MultiplayerModal
        open={showMultiplayer}
        status={mpStatus}
        myPlayerId={mpMyPlayerId}
        room={mpRoom}
        errorMessage={mpError}
        progress={progress}
        selectedCarId={
          progress.ownedCars.includes(progress.selectedCar)
            ? progress.selectedCar
            : progress.ownedCars[0] || 'fiat_126p'
        }
        onClose={() => setShowMultiplayer(false)}
        onClearError={() => setMpError(null)}
        onSelectCar={(cid) => {
          handleSelectCar(cid);
          const preset = getAutoPresetForEvent('race');
          const stats = computeCarStats(cid, progress.carBuilds[cid]?.[preset], 'campaign', progress.sandboxGierkowoz, progress);
          mpClientRef.current?.updatePlayer({
            carId: cid,
            color: progress.carColors[cid] || CAR_CATALOG[cid].primaryColor,
            rating: computeCarRating(stats),
          });
        }}
        onUpdateNickname={(nickname) => {
          setProgress((p) => ({ ...p, nickname }));
          mpClientRef.current?.updatePlayer({ nickname });
        }}
        onCreateRoom={(trackId, roomName) => {
          const cid = progress.ownedCars.includes(progress.selectedCar)
            ? progress.selectedCar
            : progress.ownedCars[0] || 'fiat_126p';
          const preset = getAutoPresetForEvent('race');
          const stats = computeCarStats(cid, progress.carBuilds[cid]?.[preset], 'campaign', progress.sandboxGierkowoz, progress);
          mpClientRef.current?.createRoom({
            roomName,
            nickname: progress.nickname || 'Kierowca',
            carId: cid,
            color: progress.carColors[cid] || CAR_CATALOG[cid].primaryColor,
            rating: computeCarRating(stats),
            trackId,
          });
        }}
        onJoinRoom={(code) => {
          const cid = progress.ownedCars.includes(progress.selectedCar)
            ? progress.selectedCar
            : progress.ownedCars[0] || 'fiat_126p';
          const preset = getAutoPresetForEvent('race');
          const stats = computeCarStats(cid, progress.carBuilds[cid]?.[preset], 'campaign', progress.sandboxGierkowoz, progress);
          mpClientRef.current?.joinRoom({
            code,
            nickname: progress.nickname || 'Kierowca',
            carId: cid,
            color: progress.carColors[cid] || CAR_CATALOG[cid].primaryColor,
            rating: computeCarRating(stats),
          });
        }}
        onLeaveRoom={() => mpClientRef.current?.leaveRoom()}
        onSelectTrack={(trackId) => mpClientRef.current?.selectTrack(trackId)}
        onSetCollisions={(enabled) => mpClientRef.current?.setCollisions(enabled)}
        onToggleReady={(ready) => mpClientRef.current?.toggleReady(ready)}
        onStartRace={() => mpClientRef.current?.startRace()}
        onResetRoom={() => mpClientRef.current?.resetRoom()}
      />
    </div>
  );
}
