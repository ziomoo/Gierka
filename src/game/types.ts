export type CarId =
  | 'fiat_126p'
  | 'kret_13'
  | 'skoda_fabia_htp'
  | 'polonez'
  | 'buda_20'
  | 'suzuki_swift'
  | 'opel_astra_h'
  | 'passat_b5'
  | 'toyota_gt86'
  | 'golf_5_gti'
  | 'wisla_coupe'
  | 'sokol_gt'
  | 'bmw_e39'
  | 'toyota_supra_mk4'
  | 'audi_a8'
  | 'wilk_rs'
  | 'zmija_track'
  | 'barka_6x6'
  | 'bugatti_veyron'
  | 'blysk_1000'
  | 'husar_x'
  | 'betoniarka_w16'
  | 'gierkowoz';

export type CarClass = 'gruz' | 'mid' | 'super' | 'hyper' | 'special';

export type TrackId =
  | 'pierzchaly_ring'
  | 'hel_lagoon'
  | 'nowa_huta_loop'
  | 'katowice_spodek'
  | 'autostrada_a4'
  | 'tatry_morskie'
  | 'nurburgring'
  | 'zelbet_master'
  | 'parking_bestia_home'
  | 'parking_galeria'
  | 'zelbet_track'
  | 'drift_academy';

export type GameMode = 'campaign' | 'sandbox' | 'training' | 'drift_tutorial';
export type EventType = 'race' | 'drift';
export type BuildPresetType = 'race' | 'drift';
export type Drivetrain = 'FWD' | 'RWD' | 'AWD';
export type TransmissionMode = 'auto' | 'manual';
export type CameraMode = 'third' | 'first' | 'top' | 'far';
export type AppScreen = 'title' | 'hub' | 'playing' | 'paused' | 'gameover';

export type SurfaceType =
  | 'dry_asphalt'
  | 'wet_asphalt'
  | 'grass'
  | 'sand'
  | 'gravel'
  | 'zelbet'
  | 'water';

export type GraphicsQuality = 'low' | 'medium' | 'high';
export type TouchSteerStyle = 'buttons' | 'slider';

export type RebindAction =
  | 'throttle'
  | 'brake'
  | 'steerLeft'
  | 'steerRight'
  | 'handbrake'
  | 'clutch'
  | 'nitro'
  | 'shiftUp'
  | 'shiftDown'
  | 'recover'
  | 'camera'
  | 'transmission';

export interface GameSettings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  steeringSensitivity: number;
  cameraSensitivity: number;
  graphicsQuality: GraphicsQuality;
  touchButtonScale: number;
  touchOpacity: number;
  touchSteerStyle: TouchSteerStyle;
  autoThrottleOnShift: boolean;
  forceTouchControlsOnHybrid: boolean;
  keyBindings: Record<RebindAction, string>;
}

export type UpgradeKey =
  | 'tires'
  | 'brakes'
  | 'suspension'
  | 'dampers'
  | 'weight'
  | 'angleKit'
  | 'nitro';

export type EngineSwapId =
  | 'stock'
  | 'tdi_19_arl'
  | 'vr6_32'
  | 'bmw_s62_v8'
  | 'toyota_2jz_gte'
  | 'audi_v10_tt'
  | 'zelbet_w16_quad';

export type EnginePartSlot = 'intake' | 'internals' | 'forcedInduction' | 'ecuFuel';

export interface EnginePartTier {
  level: number;
  name: string;
  cost: number;
  hpBonusPct: number;
  torqueBonusPct: number;
  redlineBonus: number;
  summary: string;
}

export interface EngineSwapDefinition {
  id: EngineSwapId;
  name: string;
  shortName: string;
  tier: number;
  maxPartLevel: number;
  price: number;
  baseHp: number;
  baseTorqueNm: number;
  massDeltaKg: number;
  redlineRpm: number;
  idleRpm: number;
  hasTurbo: boolean;
  soundProfile: 'i4' | 'v8' | 'w16' | 'retro' | 'maluch';
  badgeColor: string;
  description: string;
  partTrees: Record<EnginePartSlot, EnginePartTier[]>;
}

export interface CarBuildConfig {
  drivetrain: Drivetrain;
  engineSwap: EngineSwapId;
  engineParts: Record<EnginePartSlot, number>;
  upgrades: Record<UpgradeKey, number>;
}

export interface CarBuilds {
  race: CarBuildConfig;
  drift: CarBuildConfig;
}

export interface SandboxGierkowozTuning {
  horsepower: number;
  torqueNm: number;
  massKg: number;
  gripMultiplier: number;
  drivetrain: Drivetrain;
  steeringLockDeg: number;
  rideHeightOffset: number;
  aeroDownforce: number;
  nitroPower: number;
}

export interface CarDefinition {
  id: CarId;
  name: string;
  shortName: string;
  tagline: string;
  carClass: CarClass;
  price: number;
  sandboxOnly?: boolean;
  isBoat?: boolean;
  isElectric?: boolean;
  wheelCount?: 4 | 6;
  defaultDrivetrain: Drivetrain;
  baseHp: number;
  baseTorqueNm: number;
  baseMassKg: number;
  baseGrip: number;
  baseBrakeForce: number;
  baseSteeringLockDeg: number;
  baseAero: number;
  redlineRpm: number;
  idleRpm: number;
  gearRatios: number[];
  finalDrive: number;
  primaryColor: string;
  accentColor: string;
  dimensions: {
    length: number;
    width: number;
    height: number;
    wheelRadius: number;
    wheelBase: number;
  };
  engineSoundProfile: 'i4' | 'v8' | 'w16' | 'retro' | 'maluch';
}

export interface ComputedCarStats {
  horsepower: number;
  torqueNm: number;
  massKg: number;
  grip: number;
  driftSlipFactor: number;
  brakeForce: number;
  steeringLockDeg: number;
  aeroDownforce: number;
  suspensionStiffness: number;
  rideHeightDrop: number;
  nitroCapacity: number;
  nitroBoostFactor: number;
  drivetrain: Drivetrain;
  maxSpeedKmh: number;
  redlineRpm: number;
  idleRpm: number;
  gearRatios: number[];
  finalDrive: number;
  hasTurbo: boolean;
  cdA: number;
  wheelRadius: number;
  wheelBase: number;
  trackWidth: number;
  frontWeightDist: number;
  cgHeight: number;
  engineName: string;
  soundProfile: 'i4' | 'v8' | 'w16' | 'retro' | 'maluch';
  wheelCount: 4 | 6;
  isBoat: boolean;
  isElectric: boolean;
}

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
}

export interface TrackObstacle {
  x: number;
  z: number;
  radius: number;
  height: number;
  kind: 'pillar' | 'container' | 'planter' | 'barrier' | 'bollard';
  label?: string;
}

export type TrackTheme =
  | 'mountains_sowie'
  | 'coastal_hel'
  | 'nowa_huta'
  | 'katowice_night'
  | 'highway_a4'
  | 'tatry_alpine'
  | 'nurburgring'
  | 'zelbet_sky'
  | 'parking_bestia'
  | 'parking_galeria'
  | 'drift_academy';

export interface TrackDefinition {
  id: TrackId;
  name: string;
  subtitle: string;
  eventType: EventType;
  theme: TrackTheme;
  lengthLabel: string;
  laps: number;
  roadWidth: number;
  closedLoop: boolean;
  isElevatedZelbet: boolean;
  edgeDangerBonus: boolean;
  rewardMultiplier: number;
  controlPoints: TrackPoint[];
  obstacles: TrackObstacle[];
  unlockCost?: number;
  skyColor: string;
  fogColor: string;
  difficultyLabels: string[];
}

export type XpPerkId =
  | 'cash_mastery'
  | 'drift_king'
  | 'tuner_discount'
  | 'tire_whisperer'
  | 'nitro_chemist'
  | 'xp_accelerator';

export interface XpPerkDefinition {
  id: XpPerkId;
  name: string;
  description: string;
  maxLevel: number;
  bonusPerLevelLabel: string;
}

export type DriftDrillId =
  | 'slide_init'
  | 'countersteer'
  | 'throttle_ctrl'
  | 'corner_link';

export interface DriftDrillState {
  drillId: DriftDrillId;
  title: string;
  goalText: string;
  progressPct: number;
  completed: boolean;
  feedbackText: string | null;
}

export interface GhostFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  h: number;
  p: number;
  r: number;
}

export interface TrackGhostRun {
  carId: CarId;
  adjustedTimeSec: number;
  frames: GhostFrame[];
}

export interface LeaderboardEntry {
  trackId: TrackId;
  carId: CarId;
  carName: string;
  nickname: string;
  baseTimeSec: number;
  penaltySec: number;
  adjustedTimeSec: number;
  recoveryCount: number;
  driftPoints: number;
  dateIso: string;
}

export interface PlayerProgress {
  nickname: string;
  tutorialCompleted: boolean;
  cash: number;
  xp: number;
  level: number;
  skillPoints: number;
  ownedCars: CarId[];
  selectedCar: CarId;
  carBuilds: Record<CarId, CarBuilds>;
  unlockedEngineSwaps: Partial<Record<CarId, EngineSwapId[]>>;
  carColors: Partial<Record<CarId, string>>;
  sandboxGierkowoz: SandboxGierkowozTuning;
  transmissionMode: TransmissionMode;
  cameraMode: CameraMode;
  xpPerks: Record<XpPerkId, number>;
  campaignProgress: Record<TrackId, number>;
  bestDriftScores: Record<TrackId, number>;
  bestLapTimes: Partial<Record<TrackId, number>>;
  leaderboards: Partial<Record<TrackId, LeaderboardEntry[]>>;
  ghostRuns: Partial<Record<TrackId, TrackGhostRun>>;
  driftAcademyCompleted: Partial<Record<DriftDrillId, boolean>>;
  achievements: string[];
  stats: {
    totalRaces: number;
    totalWins: number;
    totalDriftPoints: number;
    totalRecoveries: number;
  };
  settings: GameSettings;
  bossGierekDefeated?: boolean;
  bossDuelBestTimeSec?: number | null;
  muted: boolean;
}

export interface UpgradeTier {
  level: number;
  name: string;
  cost: number;
  summary: string;
}

export interface UpgradeCategoryDef {
  key: UpgradeKey;
  label: string;
  icon: string;
  tiers: UpgradeTier[];
}

export interface LiveTelemetry {
  carId: CarId;
  horsepower: number;
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  gear: number;
  clutchPressed: boolean;
  clutchSlip: number;
  turboBoostBar: number;
  nitroPct: number;
  nitroActive: boolean;
  backfireActive: boolean;
  steeringAngleDeg: number;
  slipAngleDeg: number;
  isDrifting: boolean;
  driftDirection: -1 | 0 | 1;
  currentDriftPoints: number;
  totalDriftPoints: number;
  driftDurationSec: number;
  baseComboMult: number;
  obstacleNearMult: number;
  edgeDangerMult: number;
  activeMultiplier: number;
  nearObstacleLabel: string | null;
  nearEdgeActive: boolean;
  transitionCount: number;
  offTrackPenalty: boolean;
  surface: SurfaceType;
  wheelSurfaces: [SurfaceType, SurfaceType, SurfaceType, SurfaceType];
  wheelLoads: [number, number, number, number];
  brokenBarriersCount: number;
  throttleInput: number;
  brakeInput: number;
  handbrakeActive: boolean;
  latG: number;
  longG: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  elapsedTimeSec: number;
  baseTimeSec: number;
  recoveryCount: number;
  penaltySec: number;
  adjustedTimeSec: number;
  currentLapSec: number;
  bestLapSec: number | null;
  countdownSec: number;
  eliminated: boolean;
  eliminationReason: string | null;
  finished: boolean;
  cutWarning: boolean;
  cutWarningText: string | null;
  trainingTurnHint: string | null;
  trainingSuggestedSpeedKmh: number | null;
  ghostDeltaSec: number | null;
  drillState: DriftDrillState | null;
  inWater: boolean;
  wheelCount: 4 | 6;
  minimapPoints: Array<{ x: number; z: number }>;
  minimapObstacles: Array<{ x: number; z: number }>;
  playerMinimapPos: { x: number; z: number; heading: number };
  rivalsMinimapPos: Array<{ x: number; z: number; name: string; ahead: boolean; isLeader: boolean }>;
  activePreset: BuildPresetType;
  installedEngineName: string;
  isBossDuel: boolean;
  bossDialogue: string | null;
  transmissionMode: TransmissionMode;
  cameraMode: CameraMode;
  lastCallout: string | null;
}

export interface RunResultSnapshot {
  eventType: EventType;
  mode: GameMode;
  isBossDuel?: boolean;
  trackId: TrackId;
  trackName: string;
  carId: CarId;
  carName: string;
  difficulty: number;
  position: number;
  totalRacers: number;
  baseTimeSec: number;
  penaltySec: number;
  recoveryCount: number;
  timeSec: number; // adjusted final time = baseTimeSec + penaltySec
  driftPoints: number;
  maxComboMult: number;
  eliminated: boolean;
  eliminationReason: string | null;
  cashEarned: number;
  xpEarned: number;
  leveledUp: boolean;
  newLevel: number;
  wonCampaignLevel: boolean;
  isNewRecord?: boolean;
  drillCompleted?: DriftDrillId;
}

export interface TouchControlState {
  throttle: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  steerAxis: number | null;
  handbrake: boolean;
  clutch: boolean;
  nitro: boolean;
  shiftUpQueued: boolean;
  shiftDownQueued: boolean;
  recoverQueued: boolean;
}
