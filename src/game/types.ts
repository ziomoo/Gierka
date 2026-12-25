export type CarId =
  | 'fiat_126p'
  | 'kret_13'
  | 'peugeot_206'
  | 'skoda_fabia_htp'
  | 'audi_a3_8p'
  | 'polonez'
  | 'buda_20'
  | 'suzuki_swift'
  | 'ursus_c330'
  | 'ursus_c360'
  | 'opel_astra_h'
  | 'dacia_duster'
  | 'passat_b5'
  | 'toyota_gt86'
  | 'golf_5_gti'
  | 'hyundai_i30n'
  | 'audi_tt'
  | 'wisla_coupe'
  | 'sokol_gt'
  | 'bmw_e39'
  | 'toyota_supra_mk4'
  | 'wilk_rs'
  | 'audi_a8'
  | 'chevrolet_corvette'
  | 'porsche_911_gt3rs'
  | 'polestar_1'
  | 'zmija_track'
  | 'aston_martin_vanquish'
  | 'barka_6x6'
  | 'ferrari_sf90'
  | 'bugatti_veyron'
  | 'blysk_1000'
  | 'husar_x'
  | 'betoniarka_w16'
  | 'gierkowoz'
  | 'honda_civic_fn2'
  | 'mercedes_w124'
  | 'ford_focus_st'
  | 'renault_clio_rs'
  | 'alfa_romeo_159'
  | 'fiat_grande_punto'
  | 'skoda_octavia_combi'
  | 'volvo_s60_t6'
  | 'audi_r8'
  | 'skoda_octavia_vrs'
  | 'peugeot_rcz';

export type CarClass = 'gruz' | 'mid' | 'super' | 'hyper' | 'special';

export type TrackId =
  | 'pierzchaly_ring'
  | 'hel_lagoon'
  | 'mazury_rally'
  | 'nowa_huta_loop'
  | 'katowice_spodek'
  | 'silesia_ring_gp'
  | 'autostrada_a4'
  | 'bieszczady_switchbacks'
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
export type CameraMode = 'third' | 'hood' | 'first' | 'top' | 'far';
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
export type WeatherMode = 'auto' | 'clear' | 'rain' | 'fog' | 'sunset' | 'night';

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
  cameraMotionIntensity?: number;
  graphicsQuality: GraphicsQuality;
  touchButtonScale: number;
  touchOpacity: number;
  touchSteerStyle: TouchSteerStyle;
  autoThrottleOnShift: boolean;
  forceTouchControlsOnHybrid: boolean;
  collisionsEnabled: boolean;
  dynamicRacingLine: boolean;
  iblEnabled: boolean;
  toneMappingEnabled: boolean;
  softShadowsEnabled: boolean;
  ambientOcclusionEnabled: boolean;
  bloomEnabled: boolean;
  bloomStrength: number;
  volumetricLightEnabled: boolean;
  weatherEnabled?: boolean;
  weatherMode?: WeatherMode;
  keyBindings: Record<RebindAction, string>;
}

export type DecalStyle =
  | 'none'
  | 'racing_stripes'
  | 'side_band'
  | 'number_circle'
  | 'zelbet_chevron'
  | 'hazard';

export interface CarLiveryConfig {
  paintColor: string;
  rimColor: string;
  decalStyle: DecalStyle;
  decalColor: string;
}

export interface SavedCarLivery extends CarLiveryConfig {
  id: string;
  name: string;
}

export type BonusObjectiveKind = 'no_penalty' | 'win_with_car' | 'drift_seconds' | 'clean_laps';

export interface BonusObjectiveDef {
  id: string;
  trackId: TrackId;
  kind: BonusObjectiveKind;
  title: string;
  description: string;
  targetCarId?: CarId;
  targetSec?: number;
  rewardCash: number;
  rewardXp: number;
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
  | 'ursus_diesel_4c'
  | 'tdi_19_arl'
  | 'audi_20_tfsi'
  | 'vr6_32'
  | 'audi_25_tfsi_5cyl'
  | 'bmw_s55_i6'
  | 'bmw_s62_v8'
  | 'toyota_2jz_gte'
  | 'gm_lt2_v8'
  | 'porsche_flat6_40'
  | 'amg_m177_v8'
  | 'audi_v10_tt'
  | 'ferrari_f154_v8'
  | 'aston_v12_tt'
  | 'koenigsegg_v8_tt'
  | 'rimac_quad_ev'
  | 'zelbet_w16_quad';

export type TireCompoundId =
  | 'vintage_allseason'
  | 'street'
  | 'drift'
  | 'semislick'
  | 'slick'
  | 'drag';

export interface TireCompoundDef {
  id: TireCompoundId;
  name: string;
  shortName: string;
  price: number;
  gripMult: number;
  lateralMult: number;
  longMult: number;
  driftSlipMult: number;
  badgeColor: string;
  description: string;
}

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
  isElectric?: boolean;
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
  tireCompound?: TireCompoundId;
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
  compatibleSwaps?: EngineSwapId[];
  maxUpgradeLevel?: number;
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
  tireCompound?: TireCompoundId;
  tireCompoundName?: string;
  tireLateralMult?: number;
  tireLongMult?: number;
  tireDriftSlipMult?: number;
  maxUpgradeLevel?: number;
  maxPowerKw?: number;
  offroadGripMult?: number;
  recoveryPenaltySec?: number;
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
  | 'mazury_lake'
  | 'nowa_huta'
  | 'katowice_night'
  | 'silesia_gp'
  | 'highway_a4'
  | 'bieszczady'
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
  unlockLevel?: number;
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
  | 'xp_accelerator'
  | 'engine_builder'
  | 'feather_chassis'
  | 'carbon_brakes'
  | 'aero_master'
  | 'offroad_specialist'
  | 'clean_escape';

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
  sectorTimes?: number[];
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
  carLiveries?: Partial<Record<CarId, CarLiveryConfig>>;
  savedLiveries?: Partial<Record<CarId, SavedCarLivery[]>>;
  completedObjectives?: string[];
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

export interface RatingPayoutInfo {
  playerRating: number;
  avgRivalRating: number;
  diffPct: number;
  multiplier: number;
  tier: 'penalty' | 'fair' | 'bonus';
  label: string;
}

export interface GridEntry {
  id: string;
  name: string;
  carId: CarId;
  carName: string;
  rating: number;
  isPlayer: boolean;
  skillPct?: number;
}

export interface LiveTelemetry {
  carId: CarId;
  horsepower: number;
  playerRating?: number;
  avgRivalRating?: number;
  ratingDiffPct?: number;
  ratingPayoutMult?: number;
  introCutsceneSec?: number;
  introGridEntries?: GridEntry[];
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  gear: number;
  isElectric?: boolean;
  powerKw?: number;
  maxPowerKw?: number;
  regenPct?: number;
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
  upcomingTurnDir?: 'left' | 'right' | null;
  upcomingTurnUrgency?: number;
  ghostDeltaSec: number | null;
  sectorSplits?: Array<number | null>;
  ghostSectorSplits?: Array<number | null>;
  lastSectorDeltaSec?: number | null;
  lastSectorIdx?: number | null;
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
  playerRating?: number;
  avgRivalRating?: number;
  ratingDiffPct?: number;
  ratingPayoutMult?: number;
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
  completedObjectiveTitles?: string[];
  objectiveCashBonus?: number;
  objectiveXpBonus?: number;
  totalDriftTimeSec?: number;
  lapCount?: number;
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

export interface MpPlayerSummary {
  id: string;
  nickname: string;
  carId: CarId;
  color: string;
  rating: number;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
  joinedAt?: number;
  lap: number;
  totalProgress: number;
  finished: boolean;
  finishTimeSec: number | null;
  penaltySec: number;
}

export interface MpPlayerPose {
  playerId: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  speedMs: number;
  wheelSteerAngle: number;
  braking: boolean;
  lap: number;
  totalProgress: number;
  penaltySec: number;
  finished: boolean;
  finishTimeSec: number | null;
  sentAtMs?: number;
}

export type MpRoomPhase = 'lobby' | 'racing' | 'finished';

export interface MpRoomState {
  code: string;
  roomName?: string;
  phase: MpRoomPhase;
  trackId: TrackId;
  hostId: string;
  startedAtMs: number | null;
  collisionsEnabled?: boolean;
  players: MpPlayerSummary[];
}

export type MpClientEvent =
  | { type: 'room:create'; nickname: string; carId: CarId; color: string; rating: number; trackId: TrackId }
  | { type: 'room:join'; code: string; nickname: string; carId: CarId; color: string; rating: number }
  | { type: 'room:leave' }
  | { type: 'room:selectTrack'; trackId: TrackId }
  | { type: 'room:setCollisions'; enabled: boolean }
  | { type: 'room:updatePlayer'; nickname?: string; carId?: CarId; color?: string; rating?: number }
  | { type: 'room:toggleReady'; ready: boolean }
  | { type: 'room:start' }
  | { type: 'room:reset' }
  | { type: 'race:pose'; pose: Omit<MpPlayerPose, 'playerId'> }
  | { type: 'race:finish'; finishTimeSec: number; penaltySec: number };

export type MpServerEvent =
  | { type: 'welcome'; playerId: string }
  | { type: 'room:state'; room: MpRoomState }
  | { type: 'room:error'; message: string }
  | { type: 'room:left' }
  | { type: 'race:started'; room: MpRoomState; startDelaySec: number }
  | { type: 'race:poses'; poses: MpPlayerPose[] };
