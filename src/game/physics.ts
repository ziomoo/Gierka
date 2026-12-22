import {
  CAR_CATALOG,
  ENGINE_SWAP_CATALOG,
  TIRE_COMPOUND_CATALOG,
  createEmptyBuild,
  getEnginePartTier,
  getMaxUpgradeLevelForCar,
} from './catalog';
import {
  computeCarRating,
  getRivalSkillRangeForDifficulty,
  getRivalUpgradeFactorForDifficulty,
} from './rating';
import {
  BARRIER_SEGMENT_METERS,
  checkFourWheelTrackBounds,
  checkObstaclesProximity,
  findClosestOnTrack,
  getUpcomingTurnWarning,
  PARKING_BESTIA_LOT_BOUNDS,
  resolveContinuousBarrierSegmentCheck,
  TrackSpline,
} from './spline';
import {
  BuildPresetType,
  CarBuildConfig,
  CarId,
  ComputedCarStats,
  DriftDrillId,
  DriftDrillState,
  EnginePartSlot,
  GameMode,
  GhostFrame,
  PlayerProgress,
  SandboxGierkowozTuning,
  SurfaceType,
  TrackDefinition,
  TrackGhostRun,
} from './types';

export { BARRIER_SEGMENT_METERS };

export const FIXED_PHYSICS_DT = 1 / 120;
export const RECOVERY_PENALTY_SECONDS = 5;

const SURFACE_MU: Record<SurfaceType, number> = {
  dry_asphalt: 1.0,
  zelbet: 0.98,
  wet_asphalt: 0.72,
  gravel: 0.56,
  sand: 0.48,
  grass: 0.46,
  water: 0.28,
};

const SURFACE_DRAG_MULT: Record<SurfaceType, number> = {
  dry_asphalt: 1.0,
  zelbet: 1.0,
  wet_asphalt: 1.15,
  gravel: 3.1,
  sand: 4.4,
  grass: 3.4,
  water: 5.8,
};

export interface ControlInputs {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
  clutch: boolean;
  nitro: boolean;
  shiftUpPressed: boolean;
  shiftDownPressed: boolean;
}

export interface VehicleSimState {
  x: number;
  y: number;
  z: number;
  vy: number;
  heading: number;
  vx: number;
  vz: number;
  angularVel: number;
  wheelSteerAngle: number;
  wheelSpinAngle: number;
  rpm: number;
  gear: number; // -1 = R, 0 = N, 1..6
  shiftCooldown: number;
  clutchSlip: number;
  wheelSpinRatio: number;
  turboBoostBar: number;
  nitroPct: number;
  nitroActive: boolean;
  backfireTimer: number;
  prevThrottle: number;
  longAccelSmooth: number;
  latAccelSmooth: number;
  rearGripRecovery: number; // 0.78..1.0 gradual grip restoration after slip
  suspensionOffset: number;
  suspensionVel: number;
  wheelLoads: [number, number, number, number]; // FL, FR, RL, RR in Newtons
  wheelSurfaces: [SurfaceType, SurfaceType, SurfaceType, SurfaceType];
  dominantSurface: SurfaceType;
  offTrackPenalty: boolean;
  inWater: boolean;
  brokenBarriers: Set<number>;

  // Drift scoring state
  isDrifting: boolean;
  driftDirection: -1 | 0 | 1;
  lastDriftDirection: -1 | 0 | 1;
  timeSinceDriftEnd: number;
  driftDurationSec: number;
  currentDriftPoints: number;
  totalDriftPoints: number;
  maxComboMult: number;
  baseComboMult: number;
  obstacleNearMult: number;
  edgeDangerMult: number;
  activeMultiplier: number;
  nearObstacleLabel: string | null;
  nearEdgeActive: boolean;
  transitionCount: number;
  lastCallout: string | null;
  calloutTimer: number;

  // Track & Race progress + anti-cut + recovery penalties
  sampleIndex: number;
  lastT: number;
  sectorsCleared: boolean[];
  lastSafeCheckpointIdx: number;
  cutWarning: boolean;
  cutWarningTimer: number;
  cutWarningText: string | null;
  recoveryCount: number;
  penaltySec: number;
  offTrackTimerSec?: number;
  offTrackPenaltyCooldownSec?: number;
  lap: number;
  lapStartSec: number;
  currentLapSec: number;
  bestLapSec: number | null;
  totalProgress: number;
  finished: boolean;
  finishTimeSec: number;
  eliminated: boolean;
  eliminationReason: string | null;
  fallingOff: boolean;
  hitFlashTimer: number;
  cameraTrauma: number;
  collisionCooldown: number;

  // Training & Drift Academy helpers
  trainingTurnHint: string | null;
  trainingSuggestedSpeedKmh: number | null;
  upcomingTurnDir?: 'left' | 'right' | null;
  upcomingTurnUrgency?: number;
  totalDriftTimeSec?: number;
  drillProgressSec: number;
  drillCompleted: boolean;
  drillFeedback: string | null;
}

export interface AiRivalSim {
  id: string;
  name: string;
  carId: CarId;
  x: number;
  y: number;
  z: number;
  heading: number;
  speedMs: number;
  lateralTarget: number;
  sampleIndex: number;
  lastT: number;
  lap: number;
  passedMidLap?: boolean;
  totalProgress: number;
  finished: boolean;
  finishTimeSec: number;
  penaltySec?: number;
  offTrackPenalty?: boolean;
  offTrackTimerSec?: number;
  offTrackPenaltyCooldownSec?: number;
  eliminated: boolean;
  basePaceMs: number;
  skillFactor: number;
  skillPct?: number;
  rating?: number;
  wheelSpinAngle: number;
  maxSpeedMs?: number;
  accelMs2?: number;
  cornerGripFactor?: number;
  difficulty?: number;
}

export function getBarrierSegmentCount(spline: TrackSpline): number {
  return spline.barrierSegmentCount;
}

export function getBarrierSegmentIndex(sampleIndex: number, spline: TrackSpline): number {
  const segCount = spline.barrierSegmentCount;
  const ratio = sampleIndex / Math.max(1, spline.samples.length);
  return Math.floor(ratio * segCount) % segCount;
}

export function computeCarStats(
  carId: CarId,
  build: CarBuildConfig,
  mode: GameMode,
  sandboxGierkowoz: SandboxGierkowozTuning,
  progress?: PlayerProgress,
): ComputedCarStats {
  const base = CAR_CATALOG[carId];

  if (carId === 'gierkowoz' && mode === 'sandbox') {
    const hp = Math.max(100, Math.min(10000, sandboxGierkowoz.horsepower));
    const torque = Math.max(150, Math.min(15000, sandboxGierkowoz.torqueNm));
    const mass = Math.max(400, Math.min(5000, sandboxGierkowoz.massKg));
    const grip = Math.max(0.3, Math.min(4.0, sandboxGierkowoz.gripMultiplier));
    const powerWatts = hp * 745.7;
    const gierkoCdA = Math.max(0.42, 0.68 - sandboxGierkowoz.aeroDownforce * 0.04);
    const aeroTopMs = Math.pow((2 * powerWatts * 0.9) / (1.225 * gierkoCdA), 1 / 3);
    const maxSpeedKmh = Math.min(680, Math.max(160, Math.round(aeroTopMs * 3.6)));

    return {
      horsepower: hp,
      torqueNm: torque,
      massKg: mass,
      grip,
      driftSlipFactor: sandboxGierkowoz.drivetrain === 'RWD' ? 1.25 : 0.95,
      brakeForce: 1.5 + sandboxGierkowoz.aeroDownforce * 0.25,
      steeringLockDeg: Math.max(30, Math.min(80, sandboxGierkowoz.steeringLockDeg)),
      aeroDownforce: sandboxGierkowoz.aeroDownforce,
      suspensionStiffness: 1.4,
      rideHeightDrop: -sandboxGierkowoz.rideHeightOffset,
      nitroCapacity: 100,
      nitroBoostFactor: 1 + sandboxGierkowoz.nitroPower * 0.35,
      drivetrain: sandboxGierkowoz.drivetrain,
      maxSpeedKmh,
      redlineRpm: base.redlineRpm,
      idleRpm: base.idleRpm,
      gearRatios: base.gearRatios,
      finalDrive: base.finalDrive,
      hasTurbo: hp > 600,
      cdA: gierkoCdA,
      wheelRadius: base.dimensions.wheelRadius,
      wheelBase: base.dimensions.wheelBase,
      trackWidth: base.dimensions.width * 0.9,
      frontWeightDist: 0.51,
      cgHeight: Math.max(0.36, 0.52 - sandboxGierkowoz.rideHeightOffset * 0.4),
      engineName: 'Prototyp 10K KM',
      soundProfile: 'w16',
      wheelCount: 4,
      isBoat: false,
      isElectric: false,
      maxPowerKw: Math.round(hp * 0.7457),
      tireCompound: 'slick',
      tireCompoundName: TIRE_COMPOUND_CATALOG.slick.shortName,
      tireLateralMult: 1.25,
      tireLongMult: 1.25,
      tireDriftSlipMult: 1.0,
      maxUpgradeLevel: 5,
    };
  }

  const swapId = build.engineSwap ?? 'stock';
  const swap = ENGINE_SWAP_CATALOG[swapId] ?? ENGINE_SWAP_CATALOG.stock;
  const parts = build.engineParts ?? { intake: 0, internals: 0, forcedInduction: 0, ecuFuel: 0 };

  let hpPctSum = 0;
  let torquePctSum = 0;
  let redlineBonusSum = 0;
  for (const slot of ['intake', 'internals', 'forcedInduction', 'ecuFuel'] as EnginePartSlot[]) {
    const tier = getEnginePartTier(swap.id, slot, parts[slot] ?? 0);
    if (tier) {
      hpPctSum += tier.hpBonusPct;
      torquePctSum += tier.torqueBonusPct;
      redlineBonusSum += tier.redlineBonus;
    }
  }

  const isElectric = swap.id === 'stock' ? Boolean(base.isElectric) : Boolean(swap.isElectric);
  const engineBaseHp = swap.id === 'stock' ? base.baseHp : swap.baseHp;
  const engineBaseTorque = swap.id === 'stock' ? base.baseTorqueNm : swap.baseTorqueNm;
  const engineBaseRedline = swap.id === 'stock' ? base.redlineRpm : swap.redlineRpm;
  const engineIdleRpm = swap.id === 'stock' ? base.idleRpm : swap.idleRpm;

  const maxUpgradeLevel = getMaxUpgradeLevelForCar(carId);
  const clampUpg = (val: number | undefined) => Math.max(0, Math.min(maxUpgradeLevel, val ?? 0));
  const u = build.upgrades;
  const tireLvl = clampUpg(u.tires);
  const brakeLvl = clampUpg(u.brakes);
  const suspLvl = clampUpg(u.suspension);
  const damperLvl = clampUpg(u.dampers);
  const weightLvl = clampUpg(u.weight);
  const angleLvl = clampUpg(u.angleKit);
  const nitroLvl = clampUpg(u.nitro);

  const compoundId = build.tireCompound && TIRE_COMPOUND_CATALOG[build.tireCompound] ? build.tireCompound : 'street';
  const compound = TIRE_COMPOUND_CATALOG[compoundId];

  // Separate grip upgrade scales up to +67% at tier 5 (1.67x)
  const tireGripMult = [1.0, 1.12, 1.25, 1.39, 1.53, 1.67][tireLvl] ?? 1.0;
  const brakeMult = [1.0, 1.14, 1.28, 1.42, 1.56, 1.72][brakeLvl] ?? 1.0;
  const aeroMult = [1.0, 1.08, 1.17, 1.27, 1.38, 1.5][suspLvl] ?? 1.0;
  const rideDrop = [0, 0.015, 0.028, 0.04, 0.052, 0.062][suspLvl] ?? 0;
  const damperMult = [1.0, 1.1, 1.2, 1.31, 1.42, 1.54][damperLvl] ?? 1.0;
  const weightMult = [1.0, 0.94, 0.89, 0.84, 0.79, 0.74][weightLvl] ?? 1.0;
  const angleBonus = [0, 6, 12, 18, 24, 30][angleLvl] ?? 0;
  const nitroBonus = [0, 0.16, 0.3, 0.45, 0.62, 0.8][nitroLvl] ?? 0;

  const perkGrip = 1 + ((progress?.xpPerks.tire_whisperer ?? 0) * 0.04);
  const perkNitro = 1 + ((progress?.xpPerks.nitro_chemist ?? 0) * 0.15);
  const perkPower = 1 + ((progress?.xpPerks.engine_builder ?? 0) * 0.03);
  const perkMass = Math.max(0.75, 1 - ((progress?.xpPerks.feather_chassis ?? 0) * 0.025));
  const perkBrake = 1 + ((progress?.xpPerks.carbon_brakes ?? 0) * 0.07);
  const perkAero = 1 + ((progress?.xpPerks.aero_master ?? 0) * 0.09);
  const perkOffroad = 1 + ((progress?.xpPerks.offroad_specialist ?? 0) * 0.10);
  const perkCleanEscape = Math.max(0.2, 1 - ((progress?.xpPerks.clean_escape ?? 0) * 0.15));

  const intakeMult = 1 + ((getEnginePartTier(swap.id, 'intake', parts.intake)?.hpBonusPct ?? 0) / 100);
  const internalsMult = 1 + ((getEnginePartTier(swap.id, 'internals', parts.internals)?.hpBonusPct ?? 0) / 100);
  const fiMult = 1 + ((getEnginePartTier(swap.id, 'forcedInduction', parts.forcedInduction)?.hpBonusPct ?? 0) / 100);
  const ecuMult = 1 + ((getEnginePartTier(swap.id, 'ecuFuel', parts.ecuFuel)?.hpBonusPct ?? 0) / 100);

  const combinedHpMult = Math.max(1 + hpPctSum / 100, intakeMult * internalsMult * fiMult * ecuMult * 0.92);
  const hp = Math.round(engineBaseHp * combinedHpMult * perkPower);
  const torqueNm = Math.round(engineBaseTorque * (1 + torquePctSum / 100) * (1 + (fiMult - 1) * 0.35) * perkPower);
  const massKg = Math.max(480, Math.round((base.baseMassKg + swap.massDeltaKg) * weightMult * perkMass));
  // Base grip increased x1.33 globally + tire compound + separate grip upgrade (up to +67%)
  const grip = Number((base.baseGrip * 1.33 * compound.gripMult * tireGripMult * perkGrip * (1 + (aeroMult - 1) * 0.2)).toFixed(2));

  const baseCdA =
    carId === 'betoniarka_w16'
      ? 1.95
      : carId === 'barka_6x6'
        ? 2.15
        : carId === 'ursus_c330' || carId === 'ursus_c360'
          ? 2.05
          : carId === 'dacia_duster' || carId === 'wisla_coupe'
            ? 0.92
            : carId === 'husar_x'
              ? 0.54
              : carId === 'blysk_1000' || carId === 'ferrari_sf90'
                ? 0.62
                : carId === 'bugatti_veyron' || carId === 'porsche_911_gt3rs' || carId === 'aston_martin_vanquish' || carId === 'chevrolet_corvette'
                  ? 0.65
                  : carId === 'zmija_track' || carId === 'wilk_rs' || carId === 'sokol_gt'
                    ? 0.67
                    : carId === 'toyota_supra_mk4' || carId === 'toyota_gt86' || carId === 'audi_tt'
                      ? 0.64
                      : carId === 'fiat_126p'
                        ? 0.84
                        : carId === 'skoda_fabia_htp' || carId === 'kret_13' || carId === 'peugeot_206'
                          ? 0.74
                          : 0.71;
  const effectiveCdA = baseCdA * (1 - (aeroMult - 1) * 0.08);
  const powerWatts = hp * 745.7;
  const aeroTopMs = Math.pow((2 * powerWatts * 0.88) / (1.225 * effectiveCdA), 1 / 3);
  const maxSpeedKmh =
    carId === 'ursus_c330' && swap.id === 'stock'
      ? Math.min(48, Math.round(aeroTopMs * 3.6))
      : carId === 'ursus_c360' && swap.id === 'stock'
        ? Math.min(56, Math.round(aeroTopMs * 3.6))
        : Math.min(590, Math.round(aeroTopMs * 3.6));

  const frontWeightDist =
    carId === 'fiat_126p'
      ? 0.41
      : carId === 'porsche_911_gt3rs'
        ? 0.39
        : carId === 'ursus_c330' || carId === 'ursus_c360'
          ? 0.36
          : carId === 'wilk_rs'
            ? 0.56
            : carId === 'ferrari_sf90' || carId === 'chevrolet_corvette' || carId === 'husar_x' || carId === 'bugatti_veyron'
              ? 0.44
              : carId === 'betoniarka_w16' || carId === 'barka_6x6'
                ? 0.49
                : base.defaultDrivetrain === 'FWD'
                  ? 0.58
                  : 0.51;
  const cgHeight =
    carId === 'betoniarka_w16'
      ? 0.94
      : carId === 'barka_6x6' || carId === 'ursus_c330' || carId === 'ursus_c360'
        ? 0.82
        : carId === 'dacia_duster' || carId === 'wisla_coupe'
          ? Math.max(0.5, 0.64 - rideDrop)
          : Math.max(
              0.34,
              (carId === 'bugatti_veyron' ||
              carId === 'toyota_supra_mk4' ||
              carId === 'husar_x' ||
              carId === 'ferrari_sf90' ||
              carId === 'blysk_1000' ||
              carId === 'porsche_911_gt3rs' ||
              carId === 'chevrolet_corvette'
                ? 0.42
                : 0.5) - rideDrop,
            );

  const baseDriftSlip = build.drivetrain === 'RWD' ? 1.24 : build.drivetrain === 'AWD' ? 0.96 : 0.78;

  return {
    horsepower: hp,
    torqueNm,
    massKg,
    grip,
    driftSlipFactor: Number((baseDriftSlip * compound.driftSlipMult).toFixed(2)),
    brakeForce: base.baseBrakeForce * brakeMult * perkBrake,
    steeringLockDeg: base.baseSteeringLockDeg + angleBonus,
    aeroDownforce: base.baseAero * aeroMult * perkAero,
    suspensionStiffness: damperMult,
    rideHeightDrop: rideDrop,
    nitroCapacity: nitroLvl > 0 ? Math.round(100 * perkNitro) : 0,
    nitroBoostFactor: (1 + nitroBonus) * (1 + ((progress?.xpPerks.nitro_chemist ?? 0) * 0.05)),
    drivetrain: build.drivetrain,
    maxSpeedKmh,
    redlineRpm: engineBaseRedline + redlineBonusSum,
    idleRpm: isElectric ? 0 : engineIdleRpm,
    gearRatios: base.gearRatios,
    finalDrive: base.finalDrive,
    hasTurbo:
      !isElectric &&
      (swap.hasTurbo ||
        parts.forcedInduction > 0 ||
        carId === 'betoniarka_w16' ||
        carId === 'bugatti_veyron' ||
        carId === 'toyota_supra_mk4' ||
        carId === 'sokol_gt' ||
        carId === 'husar_x' ||
        carId === 'ferrari_sf90' ||
        carId === 'aston_martin_vanquish' ||
        carId === 'zmija_track' ||
        carId === 'wilk_rs'),
    cdA: effectiveCdA,
    wheelRadius: base.dimensions.wheelRadius,
    wheelBase: base.dimensions.wheelBase,
    trackWidth: base.dimensions.width * 0.9,
    frontWeightDist,
    cgHeight,
    engineName: swap.id === 'stock' ? (isElectric ? 'Quad-Motor EV' : 'Seryjny Silnik') : swap.shortName,
    soundProfile: swap.id === 'stock' ? base.engineSoundProfile : swap.soundProfile,
    wheelCount: base.wheelCount ?? 4,
    isBoat: Boolean(base.isBoat),
    isElectric,
    maxPowerKw: Math.round(hp * 0.7457),
    tireCompound: compound.id,
    tireCompoundName: compound.shortName,
    tireLateralMult: compound.lateralMult,
    tireLongMult: compound.longMult,
    tireDriftSlipMult: compound.driftSlipMult,
    maxUpgradeLevel,
    offroadGripMult: perkOffroad,
    recoveryPenaltySec: Math.max(1, Number((RECOVERY_PENALTY_SECONDS * perkCleanEscape).toFixed(1))),
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function pacejkaLateralForce(
  alphaRad: number,
  fzN: number,
  mu: number,
  B: number,
  C: number,
  E: number,
): number {
  const D = mu * fzN;
  const bx = B * alphaRad;
  const atanBx = Math.atan(bx);
  return D * Math.sin(C * Math.atan(bx - E * (bx - atanBx)));
}

export function getGearMaxSpeedMs(stats: ComputedCarStats, gear: number): number {
  const overdriveTopMs = (stats.maxSpeedKmh / 3.6) * 1.2;
  const topGearRatio = stats.gearRatios[6] || 0.65;
  if (gear === 0) return 0;
  if (gear === -1) {
    const revRatio = Math.abs(stats.gearRatios[0] || 3.3);
    return overdriveTopMs * (topGearRatio / revRatio) * 0.8;
  }
  const ratio = stats.gearRatios[gear] || topGearRatio;
  return overdriveTopMs * (topGearRatio / ratio);
}

export function createInitialVehicleState(
  spline: TrackSpline,
  stats: ComputedCarStats,
  startOffsetAlong = 0,
  startLateral = 0,
): VehicleSimState {
  const n = spline.samples.length;
  const idx = ((startOffsetAlong % n) + n) % n;
  const s = spline.samples[idx];
  const heading = Math.atan2(s.tz, s.tx);
  const wN = stats.massKg * 9.81;
  const fzFEach = (wN * stats.frontWeightDist) * 0.5;
  const fzREach = (wN * (1 - stats.frontWeightDist)) * 0.5;

  return {
    x: s.x + s.rx * startLateral,
    y: s.y,
    z: s.z + s.rz * startLateral,
    vy: 0,
    heading,
    vx: 0,
    vz: 0,
    angularVel: 0,
    wheelSteerAngle: 0,
    wheelSpinAngle: 0,
    rpm: stats.idleRpm,
    gear: 1,
    shiftCooldown: 0,
    clutchSlip: 0,
    wheelSpinRatio: 0,
    turboBoostBar: 0,
    nitroPct: stats.nitroCapacity > 0 ? 100 : 0,
    nitroActive: false,
    backfireTimer: 0,
    prevThrottle: 0,
    longAccelSmooth: 0,
    latAccelSmooth: 0,
    rearGripRecovery: 1.0,
    suspensionOffset: 0,
    suspensionVel: 0,
    wheelLoads: [fzFEach, fzFEach, fzREach, fzREach],
    wheelSurfaces: ['dry_asphalt', 'dry_asphalt', 'dry_asphalt', 'dry_asphalt'],
    dominantSurface: 'dry_asphalt',
    offTrackPenalty: false,
    inWater: false,
    brokenBarriers: new Set<number>(),
    isDrifting: false,
    driftDirection: 0,
    lastDriftDirection: 0,
    timeSinceDriftEnd: 99,
    driftDurationSec: 0,
    currentDriftPoints: 0,
    totalDriftPoints: 0,
    maxComboMult: 1,
    baseComboMult: 1,
    obstacleNearMult: 0,
    edgeDangerMult: 0,
    activeMultiplier: 1,
    nearObstacleLabel: null,
    nearEdgeActive: false,
    transitionCount: 0,
    lastCallout: null,
    calloutTimer: 0,
    sampleIndex: idx,
    lastT: s.t,
    sectorsCleared: [true, false, false, false, false, false, false, false],
    lastSafeCheckpointIdx: 0,
    cutWarning: false,
    cutWarningTimer: 0,
    cutWarningText: null,
    recoveryCount: 0,
    penaltySec: 0,
    offTrackTimerSec: 0,
    offTrackPenaltyCooldownSec: 0,
    lap: 1,
    lapStartSec: 0,
    currentLapSec: 0,
    bestLapSec: null,
    totalProgress: 0,
    finished: false,
    finishTimeSec: 0,
    eliminated: false,
    eliminationReason: null,
    fallingOff: false,
    hitFlashTimer: 0,
    cameraTrauma: 0,
    collisionCooldown: 0,
    trainingTurnHint: null,
    trainingSuggestedSpeedKmh: null,
    upcomingTurnDir: null,
    upcomingTurnUrgency: 0,
    totalDriftTimeSec: 0,
    drillProgressSec: 0,
    drillCompleted: false,
    drillFeedback: null,
  };
}

/**
 * Safely returns the vehicle to the track at the last validly cleared checkpoint.
 * Aligns heading forward along track tangent, clears spin/velocity, and adds exact +5s penalty in races.
 */
export function recoverVehicleToTrack(
  state: VehicleSimState,
  stats: ComputedCarStats,
  track: TrackDefinition,
  spline: TrackSpline,
  applyPenalty = true,
): void {
  const n = spline.samples.length;
  const safeIdx = ((state.lastSafeCheckpointIdx % n) + n) % n;
  const safeSample = spline.samples[safeIdx];

  state.x = safeSample.x;
  state.y = safeSample.y;
  state.z = safeSample.z;
  state.vy = 0;
  state.vx = 0;
  state.vz = 0;
  state.angularVel = 0;
  state.wheelSteerAngle = 0;
  state.heading = Math.atan2(safeSample.tz, safeSample.tx);
  state.sampleIndex = safeIdx;
  state.lastT = safeSample.t;
  state.rpm = stats.idleRpm;
  state.gear = Math.max(1, state.gear);
  state.clutchSlip = 0;
  state.wheelSpinRatio = 0;
  state.fallingOff = false;
  state.offTrackPenalty = false;
  state.offTrackTimerSec = 0;
  state.offTrackPenaltyCooldownSec = 1.5;
  state.inWater = false;
  state.rearGripRecovery = 1.0;
  state.currentDriftPoints = 0;
  state.isDrifting = false;
  state.baseComboMult = 1;
  state.activeMultiplier = 1;
  state.cutWarning = false;
  state.cutWarningTimer = 0;

  if (applyPenalty && track.eventType === 'race' && !state.finished && !state.eliminated) {
    const pen = stats.recoveryPenaltySec ?? RECOVERY_PENALTY_SECONDS;
    state.recoveryCount += 1;
    state.penaltySec = Number((state.penaltySec + pen).toFixed(1));
    state.lastCallout = `POWRÓT NA TOR (+${pen}s KARY · ŁĄCZNIE +${state.penaltySec}s)`;
    state.calloutTimer = 2.4;
  } else {
    state.lastCallout = 'USTAWIONO NA TORZE';
    state.calloutTimer = 1.6;
  }
}

export interface BrokenBarrierEvent {
  segmentIdx: number;
  side: -1 | 1;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  speedMs: number;
}

export interface StepPhysicsResult {
  events: Array<'shift' | 'crash' | 'przekladka' | 'bank' | 'fall' | 'nitro' | 'finish'>;
  brokenBarriers: BrokenBarrierEvent[];
}

export function stepVehiclePhysics(
  state: VehicleSimState,
  stats: ComputedCarStats,
  inputs: ControlInputs,
  track: TrackDefinition,
  spline: TrackSpline,
  transmissionMode: 'auto' | 'manual',
  presetType: BuildPresetType,
  dt: number,
  elapsedRaceSec: number,
  countdownActive: boolean,
): StepPhysicsResult {
  const events: StepPhysicsResult['events'] = [];
  const brokenBarrierEvents: BrokenBarrierEvent[] = [];

  if (state.calloutTimer > 0) {
    state.calloutTimer = Math.max(0, state.calloutTimer - dt);
    if (state.calloutTimer === 0) state.lastCallout = null;
  }
  if (state.cutWarningTimer > 0) {
    state.cutWarningTimer = Math.max(0, state.cutWarningTimer - dt);
    if (state.cutWarningTimer === 0) {
      state.cutWarning = false;
      state.cutWarningText = null;
    }
  }
  if (state.backfireTimer > 0) state.backfireTimer = Math.max(0, state.backfireTimer - dt);
  if (state.hitFlashTimer > 0) state.hitFlashTimer = Math.max(0, state.hitFlashTimer - dt);
  if (state.collisionCooldown > 0) state.collisionCooldown = Math.max(0, state.collisionCooldown - dt);
  state.cameraTrauma = Math.max(0, state.cameraTrauma - dt * 1.8);

  if (state.fallingOff) {
    state.vy -= 26 * dt;
    state.y += state.vy * dt;
    state.x += state.vx * dt;
    state.z += state.vz * dt;
    state.heading += state.angularVel * dt;
    if (state.y < 12) {
      // Falling off Żelbet block adds +20s penalty and safely recovers car instead of ending the race
      state.penaltySec = Number((state.penaltySec + 20).toFixed(1));
      state.recoveryCount += 1;
      recoverVehicleToTrack(state, stats, track, spline, false);
      state.lastCallout = `+20s KARY · SPADEK Z ŻELBETU (ŁĄCZNIE +${state.penaltySec}s)`;
      state.calloutTimer = 2.8;
      events.push('fall');
    }
    return { events, brokenBarriers: brokenBarrierEvents };
  }

  if (state.eliminated || state.finished) {
    state.vx *= Math.exp(-3 * dt);
    state.vz *= Math.exp(-3 * dt);
    state.rpm = stats.idleRpm;
    return { events, brokenBarriers: brokenBarrierEvents };
  }

  if (state.shiftCooldown > 0) {
    state.shiftCooldown = Math.max(0, state.shiftCooldown - dt);
  }

  if (!stats.isElectric && transmissionMode === 'manual') {
    if (inputs.shiftUpPressed && state.shiftCooldown <= 0) {
      if (state.gear < 6) {
        state.gear += 1;
        state.shiftCooldown = inputs.clutch ? 0.08 : 0.24;
        events.push('shift');
      }
    } else if (inputs.shiftDownPressed && state.shiftCooldown <= 0) {
      if (state.gear > -1) {
        state.gear -= 1;
        state.shiftCooldown = inputs.clutch ? 0.08 : 0.24;
        events.push('shift');
      }
    }
  }

  if (countdownActive) {
    const targetRpm = stats.isElectric
      ? Math.round(inputs.throttle * stats.redlineRpm * 0.22)
      : stats.idleRpm + inputs.throttle * (stats.redlineRpm * 0.85 - stats.idleRpm);
    state.rpm += (targetRpm - state.rpm) * Math.min(1, dt * 10);
    state.turboBoostBar = stats.hasTurbo ? Math.max(0, inputs.throttle * 1.1) : 0;
    return { events, brokenBarriers: brokenBarrierEvents };
  }

  const fwdX = Math.cos(state.heading);
  const fwdZ = Math.sin(state.heading);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const forwardSpeed = state.vx * fwdX + state.vz * fwdZ;
  const lateralSpeed = state.vx * rightX + state.vz * rightZ;
  const totalSpeed = Math.hypot(state.vx, state.vz);
  const speedKmh = totalSpeed * 3.6;

  // EV single-speed direct drive vs ICE automatic transmission
  if (stats.isElectric) {
    if (inputs.brake > 0.3 && totalSpeed < 2.4 && forwardSpeed < 1.2) {
      state.gear = -1;
    } else if (state.gear <= 0 && (inputs.throttle > 0.08 || forwardSpeed >= 1.2)) {
      state.gear = 1;
    } else if (state.gear > 1) {
      state.gear = 1;
    }
  } else if (transmissionMode === 'auto') {
    const curGearMaxMs = getGearMaxSpeedMs(stats, state.gear);
    const curSpeedRatio = curGearMaxMs > 0 ? Math.abs(forwardSpeed) / curGearMaxMs : 0;

    if (inputs.brake > 0.3 && totalSpeed < 2.4 && forwardSpeed < 1.2) {
      if (state.gear !== -1) {
        state.gear = -1;
        events.push('shift');
      }
    } else if (state.gear <= 0 && (inputs.throttle > 0.1 || forwardSpeed >= 1.2)) {
      state.gear = 1;
      events.push('shift');
    } else if (state.gear >= 1 && state.shiftCooldown <= 0) {
      if (curSpeedRatio >= 0.91 && state.gear < 6 && !inputs.handbrake) {
        state.gear += 1;
        state.shiftCooldown = 0.06;
        if (stats.hasTurbo && state.rpm > stats.redlineRpm * 0.72) state.backfireTimer = 0.16;
        events.push('shift');
      } else if (curSpeedRatio < 0.44 && state.gear > 1) {
        state.gear -= 1;
        state.shiftCooldown = 0.08;
        if (stats.hasTurbo) state.backfireTimer = 0.12;
        events.push('shift');
      }
    }
  }

  if (stats.hasTurbo && state.prevThrottle > 0.65 && inputs.throttle < 0.12 && state.rpm > stats.redlineRpm * 0.56) {
    state.backfireTimer = 0.18;
  }
  state.prevThrottle = inputs.throttle;

  const gearRatio = stats.isElectric
    ? state.gear === -1
      ? 2.8
      : 3.45
    : state.gear === -1
      ? Math.abs(stats.gearRatios[0])
      : state.gear === 0
        ? 0
        : stats.gearRatios[state.gear] ?? 1;

  const gearMaxMs = stats.isElectric
    ? (stats.maxSpeedKmh / 3.6) * (state.gear === -1 ? 0.25 : 1.05)
    : getGearMaxSpeedMs(stats, state.gear);
  const speedRatioInGear = gearMaxMs > 0 ? Math.abs(forwardSpeed) / gearMaxMs : 0;
  const wheelDrivenRpm = stats.isElectric
    ? Math.min(stats.redlineRpm, speedRatioInGear * stats.redlineRpm)
    : stats.idleRpm + speedRatioInGear * (stats.redlineRpm - stats.idleRpm);

  const safeMass = Math.max(400, stats.massKg);
  const wheelR = Math.max(0.25, stats.wheelRadius);
  const wheelBase = Math.max(1.7, stats.wheelBase);
  const trackWidth = Math.max(1.2, stats.trackWidth);
  const lf = wheelBase * (1 - stats.frontWeightDist);
  const lr = wheelBase * stats.frontWeightDist;
  const iz = Math.max(600, (1 / 11) * safeMass * (wheelBase * wheelBase + trackWidth * trackWidth));

  // Track + 4-Wheel surface detection
  const trackCheckBefore = findClosestOnTrack(spline, state.x, state.z, track.isElevatedZelbet, state.sampleIndex);
  const fourWheelCheck = checkFourWheelTrackBounds(
    track,
    spline,
    state.x,
    state.z,
    state.heading,
    wheelBase,
    trackWidth,
    trackCheckBefore.sampleIndex,
  );
  state.wheelSurfaces = fourWheelCheck.wheelSurfaces;
  state.dominantSurface = fourWheelCheck.dominantSurface;

  const boatInSea =
    stats.isBoat &&
    track.theme === 'coastal_hel' &&
    trackCheckBefore.absLateral > spline.halfWidth + 13.5;
  state.inWater = boatInSea;

  const isOffRoad = fourWheelCheck.allWheelsOffTrack && !track.isElevatedZelbet && !boatInSea;
  state.offTrackPenalty = isOffRoad;

  // Off-track excursion time penalty (+2s after 0.75s completely off-track during active race, 3.2s cooldown)
  if ((state.offTrackPenaltyCooldownSec ?? 0) > 0) {
    state.offTrackPenaltyCooldownSec = Math.max(0, (state.offTrackPenaltyCooldownSec ?? 0) - dt);
  }
  if (isOffRoad && !countdownActive && track.eventType === 'race') {
    const speedKmhNow = Math.hypot(state.vx, state.vz) * 3.6;
    if (speedKmhNow > 12) {
      state.offTrackTimerSec = (state.offTrackTimerSec ?? 0) + dt;
      if (state.offTrackTimerSec >= 0.75 && (state.offTrackPenaltyCooldownSec ?? 0) <= 0) {
        const offPen = 2.0;
        state.penaltySec = Number((state.penaltySec + offPen).toFixed(1));
        state.offTrackPenaltyCooldownSec = 3.2;
        state.offTrackTimerSec = 0;
        state.cutWarning = true;
        state.cutWarningTimer = 2.6;
        state.cutWarningText = `WYJAZD POZA TOR · +${offPen}s KARY (ŁĄCZNIE +${state.penaltySec}s)`;
        state.lastCallout = `WYJAZD POZA TOR (+${offPen}s KARY · ŁĄCZNIE +${state.penaltySec}s)`;
        state.calloutTimer = 2.6;
      }
    }
  } else {
    state.offTrackTimerSec = Math.max(0, (state.offTrackTimerSec ?? 0) - dt * 1.5);
  }

  const slopeAlongHeading =
    (fwdX * trackCheckBefore.sample.tx + fwdZ * trackCheckBefore.sample.tz) * trackCheckBefore.sample.ty;

  // Suspension spring-damper vertical travel + road/curb bump loads per wheel (FL, FR, RL, RR)
  const onCurbBump =
    !fourWheelCheck.allWheelsOffTrack && trackCheckBefore.absLateral > spline.halfWidth * 0.92
      ? Math.sin(trackCheckBefore.sample.distFromStart * 3.1) * 0.032
      : Math.sin(trackCheckBefore.sample.distFromStart * 0.45) * 0.008;
  const springK = 38 * stats.suspensionStiffness;
  const damperC = 9.5 * Math.sqrt(stats.suspensionStiffness);
  const suspAccel = -springK * (state.suspensionOffset - onCurbBump) - damperC * state.suspensionVel;
  state.suspensionVel += suspAccel * dt;
  state.suspensionOffset = Math.max(-0.08, Math.min(0.08, state.suspensionOffset + state.suspensionVel * dt));

  const totalWeightN = safeMass * 9.81;
  const aeroDownforceN = 0.5 * 1.225 * (stats.aeroDownforce * 0.42) * forwardSpeed * Math.abs(forwardSpeed);
  const weightTransferLongN = Math.max(
    -0.24 * totalWeightN,
    Math.min(0.24 * totalWeightN, (safeMass * state.longAccelSmooth * stats.cgHeight) / wheelBase),
  );
  const weightTransferLatN = Math.max(
    -0.26 * totalWeightN,
    Math.min(0.26 * totalWeightN, (safeMass * state.latAccelSmooth * stats.cgHeight) / trackWidth),
  );

  const fzFrontAxle = Math.max(0.14 * totalWeightN, totalWeightN * stats.frontWeightDist - weightTransferLongN + 0.42 * aeroDownforceN);
  const fzRearAxle = Math.max(0.14 * totalWeightN, totalWeightN * (1 - stats.frontWeightDist) + weightTransferLongN + 0.58 * aeroDownforceN);

  const suspLoadScale = Math.max(0.84, Math.min(1.16, 1 - state.suspensionOffset * 1.5));
  const minWheelN = 0.05 * totalWeightN;
  const fzFL = Math.max(minWheelN, (fzFrontAxle * 0.5 - weightTransferLatN * 0.52) * suspLoadScale);
  const fzFR = Math.max(minWheelN, (fzFrontAxle * 0.5 + weightTransferLatN * 0.52) * suspLoadScale);
  const fzRL = Math.max(minWheelN, (fzRearAxle * 0.5 - weightTransferLatN * 0.48) * suspLoadScale);
  const fzRR = Math.max(minWheelN, (fzRearAxle * 0.5 + weightTransferLatN * 0.48) * suspLoadScale);
  state.wheelLoads = [fzFL, fzFR, fzRL, fzRR];

  const fzFront = fzFL + fzFR;
  const fzRear = fzRL + fzRR;

  // Per-wheel surface mu averaged cleanly per axle (with offroad_specialist XP perk boost on wet/off-road)
  const offroadBonus = stats.offroadGripMult ?? 1.0;
  const effMu = (surf: SurfaceType) => {
    const base = SURFACE_MU[surf];
    if (surf === 'dry_asphalt' || surf === 'zelbet') return base;
    return Math.min(0.98, base * offroadBonus);
  };
  const muSurfaceFrontAxle = (effMu(state.wheelSurfaces[0]) + effMu(state.wheelSurfaces[1])) * 0.5;
  const muSurfaceRearAxle = (effMu(state.wheelSurfaces[2]) + effMu(state.wheelSurfaces[3])) * 0.5;

  const modeGripMult = presetType === 'race' ? 1.18 : 1.06;
  const baseMu = stats.grip * modeGripMult;
  const isDriftSetup = presetType === 'drift' && stats.drivetrain !== 'FWD';

  // Engine torque curve + drivetrain + clutch + rev limiter
  const pedalClutch = transmissionMode === 'manual' && inputs.clutch;
  const clutchDisengaged = pedalClutch || state.gear === 0 || state.shiftCooldown > 0;
  const clutchKickPower =
    !clutchDisengaged && state.gear >= 1 && stats.drivetrain !== 'FWD'
      ? smoothstep(0.08, 0.62, state.clutchSlip) * smoothstep(0.22, 0.85, inputs.throttle)
      : 0;
  const clutchKickAny =
    !clutchDisengaged && state.clutchSlip > 0.12 && inputs.throttle > 0.25 && state.gear >= 1;
  const clutchKickActive = clutchKickAny && stats.drivetrain !== 'FWD' && clutchKickPower > 0.04;

  const rpmNorm = Math.max(0.12, Math.min(1.05, state.rpm / stats.redlineRpm));
  const torqueBand = stats.isElectric
    ? Math.max(0.75, 0.98 - Math.max(0, rpmNorm - 0.72) * 0.35)
    : 0.65 + 0.42 * Math.sin(Math.min(1.0, rpmNorm) * Math.PI * 0.82);
  const turboSpool = stats.hasTurbo ? 1 + 0.24 * Math.max(0, (rpmNorm - 0.3) / 0.7) : 1.0;

  let rawEngineForceN = 0;
  let engineBrakeForceN = 0;
  if (!clutchDisengaged && state.gear !== 0) {
    const nitroMult = state.nitroActive ? stats.nitroBoostFactor : 1.0;
    const revLimiterCut =
      speedRatioInGear >= 1.0
        ? Math.max(0, 1 - (speedRatioInGear - 1.0) * 38)
        : 1.0;
    const vMaxCapMs = (stats.maxSpeedKmh / 3.6) * (state.nitroActive ? 1.12 : 1.0);
    const vMaxTaper =
      forwardSpeed > vMaxCapMs * 0.9
        ? Math.max(0, 1 - (forwardSpeed - vMaxCapMs * 0.9) / (vMaxCapMs * 0.12))
        : 1.0;
    const clutchDumpMult = clutchKickAny ? 1 + Math.min(1, state.clutchSlip) * 0.52 * smoothstep(0.2, 0.8, inputs.throttle) : 1.0;
    const wheelForcePeakN =
      (stats.torqueNm * torqueBand * turboSpool * gearRatio * stats.finalDrive * 1.02 * clutchDumpMult) / wheelR;

    if (state.gear === -1) {
      const revInput = transmissionMode === 'auto' ? inputs.brake : inputs.throttle;
      rawEngineForceN = -revInput * wheelForcePeakN * 0.75 * revLimiterCut;
    } else if (inputs.throttle > 0) {
      const lugPenalty =
        !stats.isElectric && transmissionMode === 'manual' && state.gear >= 3 && speedRatioInGear < 0.16
          ? 0.45
          : 1.0;
      rawEngineForceN = inputs.throttle * wheelForcePeakN * nitroMult * revLimiterCut * vMaxTaper * lugPenalty;
      if (isOffRoad) rawEngineForceN *= 0.46;
    } else if (forwardSpeed > 2) {
      engineBrakeForceN = -gearRatio * 1.15 * safeMass;
    }

    if (speedRatioInGear > 1.03 && forwardSpeed > 4) {
      engineBrakeForceN -= Math.min(1.6, speedRatioInGear - 1.03) * 8.5 * safeMass;
    }
  }

  const tireLongMult = stats.tireLongMult ?? 1.0;
  const tireLatMult = stats.tireLateralMult ?? 1.0;

  // Smooth rear tire grip recovery filter (RWD throttle naturally loosens the rear in both race & drift!)
  const preSlipRad = totalSpeed > 2.5 ? Math.atan2(lateralSpeed, Math.abs(forwardSpeed) + 0.35) : 0;
  const rwdThrottleSlip =
    stats.drivetrain === 'RWD'
      ? smoothstep(0.35, 0.95, inputs.throttle) *
        (isDriftSetup ? 0.85 : 0.42) *
        Math.max(0.24, smoothstep(0.05, 0.45, Math.abs(inputs.steer)) + smoothstep(0.1, 0.35, Math.abs(preSlipRad)))
      : 0;
  const slipDemand = inputs.handbrake
    ? 1.0
    : Math.max(
        clutchKickPower * 0.82,
        smoothstep(0.14, 0.42, Math.abs(preSlipRad)) * (isDriftSetup ? 0.92 : stats.drivetrain === 'RWD' ? 0.46 : 0.32),
        rwdThrottleSlip,
      );
  const minRearRecovery = isDriftSetup ? 0.84 : stats.drivetrain === 'RWD' ? 0.89 : 0.93;
  const targetRearRecovery = 1.0 - (1.0 - minRearRecovery) * slipDemand;
  const recRate = targetRearRecovery < state.rearGripRecovery ? 3.8 : 2.8;
  state.rearGripRecovery += (targetRearRecovery - state.rearGripRecovery) * Math.min(1, dt * recRate);

  // Realistic street/race balance:
  // RWD stays lively and rotates naturally under throttle instead of snapping straight like FWD.
  const frontAxleBias = isDriftSetup ? 1.03 : 1.03;
  const rearAxleBias = isDriftSetup ? 0.94 : stats.drivetrain === 'RWD' ? 0.98 : 1.06;
  const muFront = baseMu * frontAxleBias * muSurfaceFrontAxle;
  const muRear = baseMu * rearAxleBias * muSurfaceRearAxle * state.rearGripRecovery;

  let fxFrontCmd =
    stats.drivetrain === 'FWD'
      ? rawEngineForceN + engineBrakeForceN
      : stats.drivetrain === 'AWD'
        ? (rawEngineForceN + engineBrakeForceN) * 0.36
        : 0;
  let fxRearCmd =
    stats.drivetrain === 'RWD'
      ? rawEngineForceN + engineBrakeForceN
      : stats.drivetrain === 'AWD'
        ? (rawEngineForceN + engineBrakeForceN) * 0.64
        : 0;

  // Service brakes with realistic 72/28 EBD + ABS proportioning (panic braking + steering never spins the rear!)
  const isServiceBraking =
    inputs.brake > 0 && !(transmissionMode === 'auto' && state.gear === -1) && Math.abs(forwardSpeed) > 0.35;
  if (isServiceBraking) {
    const absCapF = muFront * fzFront * 0.86;
    const absCapR = muRear * fzRear * (Math.abs(inputs.steer) > 0.2 ? 0.42 : 0.54);
    const totalBrakeN = 10.6 * stats.brakeForce * inputs.brake * safeMass;
    const brakeSign = -Math.sign(forwardSpeed);
    fxFrontCmd += brakeSign * Math.min(absCapF, totalBrakeN * 0.72);
    fxRearCmd += brakeSign * Math.min(absCapR, totalBrakeN * 0.28);
  } else if (inputs.brake > 0 && !(transmissionMode === 'auto' && state.gear === -1) && Math.abs(forwardSpeed) <= 0.35) {
    state.vx *= 0.65;
    state.vz *= 0.65;
  }

  if (inputs.handbrake && Math.abs(forwardSpeed) > 0.3) {
    fxRearCmd += -Math.sign(forwardSpeed) * muRear * fzRear * 0.9;
  }

  // Driven wheelspin RPM flare above road speed when traction saturates
  const drivenTractionCapN =
    stats.drivetrain === 'RWD'
      ? muRear * fzRear
      : stats.drivetrain === 'FWD'
        ? muFront * fzFront
        : muFront * fzFront + muRear * fzRear;
  const rawWheelSpinRatio =
    !clutchDisengaged && inputs.throttle > 0.2 && Math.abs(rawEngineForceN) > drivenTractionCapN
      ? Math.min(0.92, (Math.abs(rawEngineForceN) - drivenTractionCapN) / Math.max(620, drivenTractionCapN))
      : 0;
  const wheelSpinRatio = clutchKickAny
    ? Math.max(rawWheelSpinRatio, Math.min(0.88, 0.28 + state.clutchSlip * 0.54 * inputs.throttle))
    : rawWheelSpinRatio;
  state.wheelSpinRatio = wheelSpinRatio;

  if (pedalClutch || state.gear === 0) {
    const freeRevTarget = stats.idleRpm + inputs.throttle * (stats.redlineRpm - stats.idleRpm);
    state.rpm += (freeRevTarget - state.rpm) * Math.min(1, dt * 14);
    if (inputs.throttle > 0.26 && (inputs.clutch || state.gear === 0)) {
      state.clutchSlip = Math.min(1, state.clutchSlip + dt * 4.4);
    }
  } else if (state.shiftCooldown > 0) {
    const syncTarget = Math.max(stats.idleRpm, wheelDrivenRpm);
    state.rpm += (syncTarget - state.rpm) * Math.min(1, dt * 22);
    state.clutchSlip = Math.max(0, state.clutchSlip - dt * 2.2);
  } else {
    const wheelFlareRpm = wheelDrivenRpm + wheelSpinRatio * 0.58 * (stats.redlineRpm - stats.idleRpm);
    const coupledTarget = Math.max(stats.idleRpm, wheelFlareRpm);
    state.rpm += (coupledTarget - state.rpm) * Math.min(1, dt * 18);
    const slipDecay = clutchKickAny && inputs.throttle > 0.72 ? 2.1 : 2.7;
    state.clutchSlip = Math.max(0, state.clutchSlip - dt * slipDecay);
  }

  if (state.rpm > stats.redlineRpm) {
    state.rpm = stats.redlineRpm - (Math.sin(elapsedRaceSec * 55) > 0 ? 160 : 0);
  }

  if (stats.hasTurbo) {
    const targetBoost = inputs.throttle * Math.min(1, state.rpm / (stats.redlineRpm * 0.62)) * 1.8;
    state.turboBoostBar += (targetBoost - state.turboBoostBar) * Math.min(1, dt * 5);
  } else {
    state.turboBoostBar = 0;
  }

  if (inputs.nitro && stats.nitroCapacity > 0 && state.nitroPct > 1 && !clutchDisengaged && inputs.throttle > 0.2) {
    if (!state.nitroActive) events.push('nitro');
    state.nitroActive = true;
    state.nitroPct = Math.max(0, state.nitroPct - dt * 24);
  } else {
    state.nitroActive = false;
    if (stats.nitroCapacity > 0) {
      state.nitroPct = Math.min(100, state.nitroPct + dt * 4.5);
    }
  }

  // Smooth physical friction circle shared between acceleration, braking, and cornering
  // Tire compound longitudinal multiplier separates drag radials / slicks / street / vintage
  const maxFxF = muFront * fzFront * tireLongMult * (state.nitroActive ? 1.25 : 1.0);
  const maxFxR = muRear * fzRear * tireLongMult * (state.nitroActive ? 1.25 : 1.0);
  const fxFront = Math.max(-maxFxF, Math.min(maxFxF, fxFrontCmd));
  const fxRear = Math.max(-maxFxR, Math.min(maxFxR, fxRearCmd));

  // Real physical utilization ratios (no abrupt step jumps!)
  const rawRatioF = Math.abs(fxFrontCmd) / Math.max(250, maxFxF * 1.12);
  const rawRatioR = Math.abs(fxRearCmd) / Math.max(250, maxFxR * 1.08);
  let fxFrontRatio = Math.min(isServiceBraking ? 0.78 : 0.72, rawRatioF * 0.9);
  let fxRearRatio = Math.min(
    inputs.handbrake || clutchKickActive ? 0.93 : isServiceBraking ? 0.50 : 0.88,
    rawRatioR * 0.92,
  );

  if (stats.drivetrain === 'FWD' && inputs.throttle > 0.05) {
    // Progressive LSD-style power understeer tied to real torque demand without plowing straight at speed
    const fwdLoad = smoothstep(0.25, 1.0, inputs.throttle) * Math.min(1, rawRatioF * 0.85);
    fxFrontRatio = Math.max(fxFrontRatio, Math.min(0.42, 0.34 * fwdLoad));
  }
  if (inputs.handbrake) {
    fxRearRatio = Math.max(fxRearRatio, 0.9);
  } else if (clutchKickActive) {
    const kickCounterRelieve = inputs.steer !== 0 && Math.sign(inputs.steer) === Math.sign(lateralSpeed) ? 0.78 : 1.0;
    const kickRatio = (stats.drivetrain === 'RWD' ? 0.58 + 0.26 * clutchKickPower : 0.44 + 0.16 * clutchKickPower) * kickCounterRelieve;
    fxRearRatio = Math.max(fxRearRatio, kickRatio);
  } else if (stats.drivetrain === 'RWD' && inputs.throttle > 0.14) {
    // Adding gas on RWD consumes rear lateral grip directly — causes authentic power oversteer instead of acting like FWD!
    const steerFactor = smoothstep(0.05, 0.5, Math.abs(inputs.steer));
    const counterRelieve = inputs.steer !== 0 && Math.sign(inputs.steer) === Math.sign(lateralSpeed) ? 0.48 : 1.0;
    if (isDriftSetup) {
      const powerLoad = smoothstep(0.18, 0.9, inputs.throttle) * Math.min(1, rawRatioR * 0.95 + 0.22);
      fxRearRatio = Math.max(fxRearRatio, Math.min(0.74, (0.40 + 0.22 * steerFactor) * powerLoad * counterRelieve));
    } else {
      const powerLoad = smoothstep(0.28, 0.96, inputs.throttle) * Math.min(1, rawRatioR * 0.95 + 0.16);
      fxRearRatio = Math.max(fxRearRatio, Math.min(0.62, (0.28 + 0.22 * steerFactor) * powerLoad * counterRelieve));
    }
  }

  const latHeadroomF = Math.sqrt(Math.max(0.28, 1 - fxFrontRatio * fxFrontRatio));
  const latHeadroomR = Math.sqrt(Math.max(0.18, 1 - fxRearRatio * fxRearRatio));

  // Speed-sensitive steering geometry + smooth countersteer blending (ZERO snap jumps!)
  const maxSteerRad = (stats.steeringLockDeg * Math.PI) / 180;
  const slipAngleRad = totalSpeed > 2.5 ? Math.atan2(lateralSpeed, Math.abs(forwardSpeed) + 0.35) : 0;

  const latAccelCap = Math.max(9.2, Math.min(14.5, 9.81 * Math.min(1.65, baseMu) * (isDriftSetup ? 0.94 : 1.08)));
  const kinematicSteerRad = (wheelBase * latAccelCap) / Math.max(12, totalSpeed * totalSpeed + 12);
  const slipAllowanceRad = isDriftSetup
    ? 0.098 + 0.11 / (1 + totalSpeed / 12)
    : 0.072 + 0.11 / (1 + totalSpeed / 13);
  const turnInCapRad = Math.min(maxSteerRad, Math.max(0.052, kinematicSteerRad + slipAllowanceRad));
  const counterSteerCapRad = maxSteerRad / (1 + totalSpeed * 0.004);

  // Smoothly blend toward full countersteer lock only when genuinely countersteering at speed
  const sameSignAsSlip = inputs.steer !== 0 && Math.sign(inputs.steer) === Math.sign(slipAngleRad);
  const counterBlend = sameSignAsSlip
    ? smoothstep(0.04, 0.22, Math.abs(slipAngleRad)) * smoothstep(3.0, 8.0, totalSpeed)
    : 0;
  const activeSteerCap = turnInCapRad + (counterSteerCapRad - turnInCapRad) * counterBlend;

  let targetWheelSteer = inputs.steer * activeSteerCap;
  if (sameSignAsSlip && isDriftSetup) {
    // Assist front wheels to track velocity angle naturally during countersteer (realistic caster feel)
    const naturalCounter = Math.max(-counterSteerCapRad, Math.min(counterSteerCapRad, slipAngleRad * 0.95));
    targetWheelSteer = targetWheelSteer + (naturalCounter - targetWheelSteer) * counterBlend * 0.55;
  } else if (inputs.steer === 0 && totalSpeed > 4.0) {
    // Gentle rack caster self-aligning torque (smooth, never snaps wheel to full lock!)
    const casterGain = isDriftSetup ? 0.82 : 0.36;
    const alignBlend = smoothstep(0.06, 0.24, Math.abs(slipAngleRad)) * smoothstep(4.0, 10.0, totalSpeed);
    const satAngle = Math.max(-maxSteerRad * 0.72, Math.min(maxSteerRad * 0.72, slipAngleRad * casterGain));
    targetWheelSteer = satAngle * alignBlend;
  }
  const steerLerpRate = inputs.steer !== 0 ? 13.5 : 16.5;
  state.wheelSteerAngle += (targetWheelSteer - state.wheelSteerAngle) * Math.min(1, dt * steerLerpRate);

  // Progressive radial tire Pacejka curve (forgiving plateau, zero knife-edge ice cliff!)
  const pacejkaB = isDriftSetup
    ? 7.8 + Math.min(1.6, stats.suspensionStiffness * 0.6)
    : 9.4 + Math.min(2.0, stats.suspensionStiffness * 0.8);
  const pacejkaC = isDriftSetup ? 1.24 : 1.32;
  const pacejkaE = isDriftSetup ? -0.15 : -0.35;

  const SUBSTEPS = 6;
  const subDt = dt / SUBSTEPS;
  const delta = state.wheelSteerAngle;
  const cosD = Math.cos(delta);
  const sinD = Math.sin(delta);
  const gravitySlopeN = safeMass * 9.81 * slopeAlongHeading;
  const offRoadVMax = (stats.maxSpeedKmh / 3.6) * 0.34; // exact 66% off-track reduction
  const surfaceDragMult = SURFACE_DRAG_MULT[state.dominantSurface];
  let totalFwdAccelSum = 0;
  let totalLatAccelSum = 0;

  // Compute wheel lateral offsets for per-wheel Pacejka evaluation across FL, FR, RL, RR
  const halfTrack = trackWidth * 0.5;
  for (let sub = 0; sub < SUBSTEPS; sub++) {
    const hCos = Math.cos(state.heading);
    const hSin = Math.sin(state.heading);
    const rCos = -hSin;
    const rSin = hCos;

    const vFwd = state.vx * hCos + state.vz * hSin;
    const vLat = state.vx * rCos + state.vz * rSin;

    if (boatInSea) {
      // Boat hydrodynamic Archimedes propulsion & rudder turning in Hel Baltic Sea
      const propThrustN =
        inputs.throttle * (stats.torqueNm * 14 + stats.horsepower * 18) -
        inputs.brake * stats.torqueNm * 9;
      const waterDragN =
        0.5 * 997 * 0.02 * vFwd * Math.abs(vFwd) + vFwd * safeMass * 0.14;
      const keelLatDragN = -vLat * safeMass * 2.8;
      const aFwd = (propThrustN - waterDragN) / safeMass;
      const aLat = keelLatDragN / safeMass;
      totalFwdAccelSum += aFwd;
      totalLatAccelSum += aLat;
      state.vx += (hCos * aFwd + rCos * aLat) * subDt;
      state.vz += (hSin * aFwd + rSin * aLat) * subDt;
      const rudderTorque = inputs.steer * Math.min(1, Math.abs(vFwd) / 6 + 0.2) * 1.35;
      state.angularVel = (state.angularVel + (rudderTorque - state.angularVel * 2.2) * subDt);
      state.heading += state.angularVel * subDt;
      state.x += state.vx * subDt;
      state.z += state.vz * subDt;
      continue;
    }

    // Left (-right) is outside when turning right (omega > 0), so left moves faster!
    const vFwdL = vFwd + state.angularVel * halfTrack;
    const vFwdR = vFwd - state.angularVel * halfTrack;
    const vLatF = vLat + state.angularVel * lf;
    const vLatR = vLat - state.angularVel * lr;

    // 4-wheel slip angles & lateral Pacejka forces using per-wheel Fz & per-wheel Surface mu
    const uDenom = 3.5;
    const uFL = vFwdL * cosD + vLatF * sinD;
    const wFL = -vFwdL * sinD + vLatF * cosD;
    const alphaFL = -Math.atan2(wFL, Math.max(uDenom, Math.abs(uFL)));

    const uFR = vFwdR * cosD + vLatF * sinD;
    const wFR = -vFwdR * sinD + vLatF * cosD;
    const alphaFR = -Math.atan2(wFR, Math.max(uDenom, Math.abs(uFR)));

    const alphaRL = -Math.atan2(vLatR, Math.max(uDenom, Math.abs(vFwdL)));
    const alphaRR = -Math.atan2(vLatR, Math.max(uDenom, Math.abs(vFwdR)));

    const muWFL = Math.min(3.4, baseMu * frontAxleBias * tireLatMult) * SURFACE_MU[state.wheelSurfaces[0]];
    const muWFR = Math.min(3.4, baseMu * frontAxleBias * tireLatMult) * SURFACE_MU[state.wheelSurfaces[1]];
    const muWRL = Math.min(3.4, baseMu * rearAxleBias * tireLatMult) * SURFACE_MU[state.wheelSurfaces[2]] * state.rearGripRecovery;
    const muWRR = Math.min(3.4, baseMu * rearAxleBias * tireLatMult) * SURFACE_MU[state.wheelSurfaces[3]] * state.rearGripRecovery;

    let fyFrontWheel =
      (pacejkaLateralForce(alphaFL, fzFL, muWFL, pacejkaB, pacejkaC, pacejkaE) +
        pacejkaLateralForce(alphaFR, fzFR, muWFR, pacejkaB, pacejkaC, pacejkaE)) *
      latHeadroomF;
    let fyRear =
      (pacejkaLateralForce(alphaRL, fzRL, muWRL, pacejkaB, pacejkaC, pacejkaE) +
        pacejkaLateralForce(alphaRR, fzRR, muWRR, pacejkaB, pacejkaC, pacejkaE)) *
      latHeadroomR;

    // Low-speed stability impulse clamp so ultra-high-grip tires never overshoot explicit Euler
    const speedMagNow = Math.hypot(vFwd, vLat);
    if (speedMagNow < 6.0) {
      const maxStableFy = (safeMass * Math.max(0.8, Math.abs(vLat) + Math.abs(state.angularVel) * wheelBase * 0.5)) / Math.max(0.002, subDt) * 0.45;
      if (Math.abs(fyFrontWheel) > maxStableFy) fyFrontWheel = Math.sign(fyFrontWheel) * maxStableFy;
      if (Math.abs(fyRear) > maxStableFy) fyRear = Math.sign(fyRear) * maxStableFy;
    }

    const fyFrontCarLat = fyFrontWheel * cosD;
    const fyFrontCarFwdDrag = -fyFrontWheel * sinD;

    const aeroDragN = 0.5 * 1.225 * stats.cdA * vFwd * Math.abs(vFwd);
    const rollingDragN =
      Math.abs(vFwd) > 0.15
        ? Math.sign(vFwd) * (0.015 * safeMass * 9.81 * surfaceDragMult)
        : vFwd * safeMass * 2.5;

    let gravelDragN = 0;
    if (isOffRoad) {
      if (speedMagNow > offRoadVMax) {
        gravelDragN = Math.sign(vFwd || 1) * ((speedMagNow - offRoadVMax) * safeMass * 4.5 + 0.18 * safeMass * 9.81);
      } else if (Math.abs(vFwd) > 0.35) {
        gravelDragN = Math.sign(vFwd) * (0.14 * safeMass * 9.81);
      }
    }

    const curSlipRadSub = speedMagNow > 2.5 ? Math.atan2(vLat, Math.abs(vFwd) + 0.35) : 0;
    const absSlipSub = Math.abs(curSlipRadSub);
    const countersteeringSub = inputs.steer !== 0 && Math.sign(inputs.steer) === Math.sign(curSlipRadSub);

    // Smooth over-throttle spinout risk only in drift mode when pinning >90% gas at extreme >48° slip without countersteer
    let extraYawTorque = 0;
    if (
      clutchKickActive &&
      !countersteeringSub &&
      Math.abs(inputs.steer) > 0.1 &&
      absSlipSub < 0.46 &&
      speedMagNow > 2.2
    ) {
      // Natural progressive clutch-kick breakaway nudge (proportional to steer, fades once slide begins, ZERO countersteer whip!)
      const kickPower = stats.drivetrain === 'RWD' ? 0.16 : 0.08;
      const angleFade = 1 - smoothstep(0.24, 0.46, absSlipSub);
      extraYawTorque = inputs.steer * totalWeightN * kickPower * lr * clutchKickPower * angleFade;
    } else if (
      isDriftSetup &&
      stats.drivetrain === 'RWD' &&
      !countersteeringSub &&
      inputs.throttle > 0.9 &&
      absSlipSub > 0.84
    ) {
      const spinRamp = smoothstep(0.84, 1.15, absSlipSub) * smoothstep(0.9, 1.0, inputs.throttle);
      // Correct sign: when turning right (omega > 0, vLat < 0, slip < 0), pushing nose further right is -sign(slip)
      extraYawTorque = -Math.sign(curSlipRadSub) * totalWeightN * 0.14 * lr * spinRamp;
    } else if (
      stats.drivetrain === 'RWD' &&
      !countersteeringSub &&
      inputs.throttle > 0.45 &&
      Math.abs(inputs.steer) > 0.12 &&
      speedMagNow > 4.0 &&
      absSlipSub < (isDriftSetup ? 0.56 : 0.16)
    ) {
      // Natural rear-wheel-drive throttle oversteer torque when pushing gas through a corner
      const throttleBreak = smoothstep(0.45, 1.0, inputs.throttle) * Math.min(1, rawRatioR * 0.85);
      const angleFade = isDriftSetup ? 1 - smoothstep(0.32, 0.52, absSlipSub) : 1 - smoothstep(0.08, 0.16, absSlipSub);
      const gain = isDriftSetup ? 0.085 : 0.048;
      extraYawTorque = inputs.steer * totalWeightN * gain * lr * throttleBreak * angleFade;
    } else if (
      !isDriftSetup &&
      !inputs.handbrake &&
      !clutchKickActive &&
      speedMagNow > 5.0 &&
      absSlipSub > 0.15
    ) {
      // Sport stability control restores high-slip excursions cleanly (especially under panic braking)
      const isRwdThrottle = stats.drivetrain === 'RWD' && inputs.throttle > 0.35 && !isServiceBraking;
      const escStrength = isServiceBraking ? 0.48 : isRwdThrottle ? 0.14 : 0.22;
      const escBlend = smoothstep(isRwdThrottle ? 0.19 : 0.15, isRwdThrottle ? 0.34 : 0.32, absSlipSub);
      extraYawTorque = Math.sign(curSlipRadSub) * totalWeightN * escStrength * lr * escBlend;
    }

    const netFwdN =
      fxFront * cosD +
      fxRear +
      fyFrontCarFwdDrag -
      aeroDragN -
      rollingDragN -
      gravelDragN -
      gravitySlopeN;
    const netLatN = fyFrontCarLat + fyRear + fxFront * sinD;
    const yawTorque = (fyFrontCarLat + fxFront * sinD) * lf - fyRear * lr + extraYawTorque;

    const aFwd = netFwdN / safeMass;
    const aLat = netLatN / safeMass;
    totalFwdAccelSum += aFwd;
    totalLatAccelSum += aLat;

    const axWorld = hCos * aFwd + rCos * aLat;
    const azWorld = hSin * aFwd + rSin * aLat;
    state.vx += axWorld * subDt;
    state.vz += azWorld * subDt;

    // Smooth continuous yaw damping (zero step discontinuities!)
    const lowSpeedYawDamp = speedMagNow < 4.0 ? Math.exp(-(4.0 - speedMagNow) * 2.2 * subDt) : 1.0;
    const baseYawDampRate = isDriftSetup ? 1.72 : isServiceBraking ? 2.6 : 1.98;
    const steerCenterBlend = 1 - Math.min(1, Math.abs(inputs.steer) * 3.0);
    const kickDampScale = 1 - 0.35 * clutchKickPower;
    const slipDampBonus = !inputs.handbrake ? (isDriftSetup ? 2.0 : 2.6) * steerCenterBlend * kickDampScale : 0;
    const yawDampMult = Math.exp(-(baseYawDampRate + slipDampBonus) * subDt);
    const nextAngVel = (state.angularVel + (yawTorque / iz) * subDt) * lowSpeedYawDamp * yawDampMult;
    state.angularVel = Math.max(-3.2, Math.min(3.2, nextAngVel));
    state.heading += state.angularVel * subDt;

    state.x += state.vx * subDt;
    state.z += state.vz * subDt;
  }

  state.longAccelSmooth += (totalFwdAccelSum / SUBSTEPS - state.longAccelSmooth) * Math.min(1, dt * 8);
  state.latAccelSmooth += (totalLatAccelSum / SUBSTEPS - state.latAccelSmooth) * Math.min(1, dt * 8);

  const postFwd = state.vx * Math.cos(state.heading) + state.vz * Math.sin(state.heading);
  const postLat = -state.vx * Math.sin(state.heading) + state.vz * Math.cos(state.heading);
  if (Math.hypot(state.vx, state.vz) < 0.08 && inputs.throttle === 0 && inputs.brake === 0) {
    state.vx = 0;
    state.vz = 0;
    state.angularVel = 0;
  }
  state.wheelSpinAngle += ((postFwd * (1 + wheelSpinRatio * 0.65) + wheelSpinRatio * 9.5) / wheelR) * dt;
  const curFwd = postFwd;
  const curLat = postLat;

  const trackInfo = findClosestOnTrack(spline, state.x, state.z, track.isElevatedZelbet, state.sampleIndex);
  state.sampleIndex = trackInfo.sampleIndex;

  if (boatInSea) {
    const waveY = 0.05 + Math.sin(elapsedRaceSec * 2.8) * 0.06;
    state.y += (waveY - state.y) * Math.min(1, dt * 8);
  } else {
    // Critically damped vertical tracking to eliminate funny hopping over spline transitions
    const dy = trackInfo.groundY - state.y;
    const stepY = Math.abs(dy) < 0.002 ? dy : dy * Math.min(1, dt * 14);
    state.y += stepY;
    state.vy = 0;
  }

  // Training & Dynamic corner callouts
  const turnWarn = getUpcomingTurnWarning(spline, state.sampleIndex, totalSpeed);
  state.trainingTurnHint = turnWarn.hint;
  state.trainingSuggestedSpeedKmh = turnWarn.suggestedSpeedKmh;
  state.upcomingTurnDir = turnWarn.direction;
  state.upcomingTurnUrgency = turnWarn.urgency;

  if (trackInfo.fellOffZelbet) {
    state.fallingOff = true;
    state.vy = -1.5;
    state.angularVel = (Math.random() > 0.5 ? 1 : -1) * 1.6;
    state.currentDriftPoints = 0;
    state.isDrifting = false;
    state.lastCallout = 'SPADEK Z ŻELBETU! (+20s KARY)';
    state.calloutTimer = 2.2;
    return { events, brokenBarriers: brokenBarrierEvents };
  }

  // Continuous segment-exact barriers (zero gaps, anti-tunneling, body half-width clearance, breakable on hard impact)
  if (!track.isElevatedZelbet) {
    const barrierLimit = spline.halfWidth + (track.eventType === 'drift' ? 7.5 : 2.6);
    const carHalfW = Math.max(0.85, Math.min(1.25, trackWidth * 0.52));
    const allowHelBoatSea = stats.isBoat && track.theme === 'coastal_hel' && trackInfo.absLateral > barrierLimit + 1.8;

    if (track.eventType === 'race') {
      if (!allowHelBoatSea && trackInfo.absLateral > spline.halfWidth + 0.5) {
        const sign: -1 | 1 = trackInfo.lateralOffset >= 0 ? 1 : -1;
        const segCheck = resolveContinuousBarrierSegmentCheck(spline, state.x, state.z, trackInfo.sampleIndex, sign);
        const segCount = spline.barrierSegmentCount;
        const segIdx = segCheck.segIdx;
        const key = segIdx * 2 + (sign > 0 ? 1 : 0);

        const relX = state.x - segCheck.closestX;
        const relZ = state.z - segCheck.closestZ;
        const signedOutDist = relX * segCheck.nx + relZ * segCheck.nz;
        const railHalfThick = 0.14;
        const penetration = signedOutDist + carHalfW + railHalfThick;

        if (penetration > 0 && segCheck.railDist < 36 && !state.brokenBarriers.has(key)) {
          const nX = segCheck.nx;
          const nZ = segCheck.nz;
          const vDotN = state.vx * nX + state.vz * nZ;
          const impactScore = vDotN * Math.sqrt(safeMass / 1350);

          if (impactScore >= 16.5) {
            for (const offset of [-1, 0, 1]) {
              const sIdx = (segIdx + offset + segCount) % segCount;
              const sKey = sIdx * 2 + (sign > 0 ? 1 : 0);
              if (!state.brokenBarriers.has(sKey)) {
                state.brokenBarriers.add(sKey);
                const segMeta = spline.barrierSegments[sIdx * 2 + (sign > 0 ? 1 : 0)];
                brokenBarrierEvents.push({
                  segmentIdx: sIdx,
                  side: sign,
                  x: (segMeta.ax + segMeta.bx) * 0.5,
                  y: (segMeta.ay + segMeta.by) * 0.5 + 0.65,
                  z: (segMeta.az + segMeta.bz) * 0.5,
                  tx: segMeta.tx,
                  tz: segMeta.tz,
                  speedMs: totalSpeed,
                });
              }
            }
            state.vx *= 0.62;
            state.vz *= 0.62;
            state.hitFlashTimer = 0.14;
            state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.85);
            state.collisionCooldown = 0.45;
            events.push('crash');
            state.lastCallout = 'PRZEBIŁEŚ BARIERĘ!';
            state.calloutTimer = 2.0;
          } else {
            // Exact face clamp prevents clipping fenders or tunneling past unbroken barriers at any speed
            state.x -= nX * penetration;
            state.z -= nZ * penetration;
            state.vy = 0;
            if (vDotN > 0) {
              state.vx = (state.vx - nX * vDotN * 1.2) * 0.95;
              state.vz = (state.vz - nZ * vDotN * 1.2) * 0.95;
              state.angularVel *= 0.52;
              if (vDotN > 7 && state.collisionCooldown <= 0) {
                state.collisionCooldown = 0.4;
                state.hitFlashTimer = 0.08;
                state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.5);
                events.push('crash');
                if (state.isDrifting && state.currentDriftPoints > 0) {
                  state.currentDriftPoints = 0;
                  state.isDrifting = false;
                  state.baseComboMult = 1;
                  state.lastCallout = 'DZWON! COMBO PRZEPADŁO';
                  state.calloutTimer = 1.6;
                }
              }
            }
          }
        }
      }

      // Outer embankment boundary (expanded cleanly for Barka 6x6 on Hel Lagoon sea)
      const maxOuterLimit = spline.halfWidth + (stats.isBoat && track.theme === 'coastal_hel' ? 92 : 22);
      if (trackInfo.absLateral > maxOuterLimit) {
        const sign = Math.sign(trackInfo.lateralOffset);
        const pushBack = trackInfo.absLateral - maxOuterLimit;
        state.x -= trackInfo.sample.rx * sign * pushBack;
        state.z -= trackInfo.sample.rz * sign * pushBack;
        const vDotN = state.vx * trackInfo.sample.rx * sign + state.vz * trackInfo.sample.rz * sign;
        if (vDotN > 0) {
          state.vx -= trackInfo.sample.rx * sign * vDotN * 1.15;
          state.vz -= trackInfo.sample.rz * sign * vDotN * 1.15;
        }
      }
    } else if (track.id === 'parking_bestia_home') {
      // Huge open asphalt parking lot: zero inner walls so players can freely rip giant donuts (bączki)!
      const pad = carHalfW + 0.5;
      const minX = PARKING_BESTIA_LOT_BOUNDS.minX + pad;
      const maxX = PARKING_BESTIA_LOT_BOUNDS.maxX - pad;
      const minZ = PARKING_BESTIA_LOT_BOUNDS.minZ + pad;
      const maxZ = PARKING_BESTIA_LOT_BOUNDS.maxZ - pad;
      let hitWall = false;
      let hitSpeed = 0;
      if (state.x < minX) {
        state.x = minX;
        if (state.vx < 0) {
          hitSpeed = Math.max(hitSpeed, -state.vx);
          state.vx = -state.vx * 0.35;
          hitWall = true;
        }
      } else if (state.x > maxX) {
        state.x = maxX;
        if (state.vx > 0) {
          hitSpeed = Math.max(hitSpeed, state.vx);
          state.vx = -state.vx * 0.35;
          hitWall = true;
        }
      }
      if (state.z < minZ) {
        state.z = minZ;
        if (state.vz < 0) {
          hitSpeed = Math.max(hitSpeed, -state.vz);
          state.vz = -state.vz * 0.35;
          hitWall = true;
        }
      } else if (state.z > maxZ) {
        state.z = maxZ;
        if (state.vz > 0) {
          hitSpeed = Math.max(hitSpeed, state.vz);
          state.vz = -state.vz * 0.35;
          hitWall = true;
        }
      }
      if (hitWall) {
        state.vy = 0;
        state.angularVel *= 0.6;
        if (hitSpeed > 9 && state.collisionCooldown <= 0) {
          state.collisionCooldown = 0.4;
          state.hitFlashTimer = 0.08;
          state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.5);
          events.push('crash');
        }
      }
    } else if (trackInfo.absLateral > spline.halfWidth + 2.0) {
      // Drift arenas: continuous segment-exact collision against visible concrete Jersey barriers
      const sign: -1 | 1 = trackInfo.lateralOffset >= 0 ? 1 : -1;
      const segCheck = resolveContinuousBarrierSegmentCheck(spline, state.x, state.z, trackInfo.sampleIndex, sign);
      const wallHalfThick = track.theme === 'drift_academy' ? 0.21 : 0.31;
      const relX = state.x - segCheck.closestX;
      const relZ = state.z - segCheck.closestZ;
      const signedOutDist = relX * segCheck.nx + relZ * segCheck.nz;
      const penetration = signedOutDist + carHalfW + wallHalfThick;
      if (penetration > 0 && segCheck.railDist < 36) {
        const nX = segCheck.nx;
        const nZ = segCheck.nz;
        state.x -= nX * penetration;
        state.z -= nZ * penetration;
        state.vy = 0;
        const vDotN = state.vx * nX + state.vz * nZ;
        if (vDotN > 0) {
          state.vx = (state.vx - nX * vDotN * 1.25) * 0.94;
          state.vz = (state.vz - nZ * vDotN * 1.25) * 0.94;
          state.angularVel *= 0.55;
          if (vDotN > 9 && state.collisionCooldown <= 0) {
            state.collisionCooldown = 0.4;
            state.hitFlashTimer = 0.08;
            state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.55);
            events.push('crash');
            if (state.isDrifting && state.currentDriftPoints > 0) {
              state.currentDriftPoints = 0;
              state.isDrifting = false;
              state.baseComboMult = 1;
              state.lastCallout = 'DZWON! COMBO PRZEPADŁO';
              state.calloutTimer = 1.6;
            }
          }
        }
      }
    }
  }

  let nearObsLabel: string | null = null;
  if (track.obstacles.length > 0) {
    const obsCheck = checkObstaclesProximity(state.x, state.z, 1.35, track.obstacles);
    if (obsCheck.collided) {
      state.x += obsCheck.pushX;
      state.z += obsCheck.pushZ;
      state.vx *= 0.45;
      state.vz *= 0.45;
      if (state.collisionCooldown <= 0) {
        state.collisionCooldown = 0.45;
        state.hitFlashTimer = 0.1;
        state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.7);
        events.push('crash');
        if (state.currentDriftPoints > 0) {
          state.currentDriftPoints = 0;
          state.isDrifting = false;
          state.baseComboMult = 1;
          state.lastCallout = 'UDERZENIE! COMBO STRACONE';
          state.calloutTimer = 1.6;
        }
      }
    } else if (obsCheck.nearObstacle) {
      nearObsLabel = obsCheck.nearObstacle.label ?? 'Przeszkoda';
    }
  }

  // Drift Scoring & Multipliers
  const postSlipRad = totalSpeed > 2.0 ? Math.atan2(curLat, Math.abs(curFwd) + 0.1) : 0;
  const postSlipDeg = (postSlipRad * 180) / Math.PI;
  const absSlipDeg = Math.abs(postSlipDeg);
  const activelyDrifting = absSlipDeg >= 13 && speedKmh >= 26;

  if (activelyDrifting) {
    const dir: -1 | 1 = postSlipDeg >= 0 ? 1 : -1;

    if (
      state.lastDriftDirection !== 0 &&
      state.lastDriftDirection !== dir &&
      state.timeSinceDriftEnd <= 0.55 &&
      state.currentDriftPoints > 12
    ) {
      state.transitionCount += 1;
      state.baseComboMult = Math.min(5.0, Number((state.baseComboMult + 0.32).toFixed(2)));
      state.currentDriftPoints += Math.round(110 * state.activeMultiplier);
      state.lastCallout = `PŁYNNA PRZEKŁADKA x${state.transitionCount}!`;
      state.calloutTimer = 1.25;
      events.push('przekladka');
    }

    state.isDrifting = true;
    state.driftDirection = dir;
    state.lastDriftDirection = dir;
    state.timeSinceDriftEnd = 0;
    state.driftDurationSec += dt;
    state.totalDriftTimeSec = (state.totalDriftTimeSec ?? 0) + dt;

    const durationMult = Math.min(5.0, 1.0 + state.driftDurationSec * 0.14 + state.transitionCount * 0.25);
    state.baseComboMult = Math.max(state.baseComboMult, Number(durationMult.toFixed(2)));

    if (nearObsLabel) {
      state.obstacleNearMult = 1.25;
      state.nearObstacleLabel = nearObsLabel;
    } else {
      state.obstacleNearMult = Math.max(0, state.obstacleNearMult - dt * 1.6);
      if (state.obstacleNearMult === 0) state.nearObstacleLabel = null;
    }

    if (trackInfo.nearEdge) {
      state.edgeDangerMult = track.edgeDangerBonus ? 1.8 : 0.85;
      state.nearEdgeActive = true;
    } else {
      state.edgeDangerMult = Math.max(0, state.edgeDangerMult - dt * 1.5);
      if (state.edgeDangerMult === 0) state.nearEdgeActive = false;
    }

    state.activeMultiplier = Number(
      (state.baseComboMult + state.obstacleNearMult + state.edgeDangerMult).toFixed(2),
    );
    state.maxComboMult = Math.max(state.maxComboMult, state.activeMultiplier);

    const ptsRate = (speedKmh * 0.85 + Math.min(60, absSlipDeg) * 1.45) * state.activeMultiplier;
    state.currentDriftPoints += ptsRate * dt;
  } else {
    state.isDrifting = false;
    state.driftDirection = 0;
    state.timeSinceDriftEnd += dt;

    if ((state.timeSinceDriftEnd > 0.55 || speedKmh < 18) && state.currentDriftPoints > 0) {
      const banked = Math.round(state.currentDriftPoints);
      state.totalDriftPoints += banked;
      state.currentDriftPoints = 0;
      state.driftDurationSec = 0;
      state.baseComboMult = 1;
      state.obstacleNearMult = 0;
      state.edgeDangerMult = 0;
      state.activeMultiplier = 1;
      state.nearObstacleLabel = null;
      state.nearEdgeActive = false;
      state.transitionCount = 0;
      state.lastDriftDirection = 0;
      if (banked >= 80) {
        state.lastCallout = `+${banked.toLocaleString('pl-PL')} PKT ZALICZONE!`;
        state.calloutTimer = 1.3;
        events.push('bank');
      }
    }
  }

  // Sequential 8-Sector Checkpoints & Anti-Cut Lap Counting
  state.currentLapSec = Math.max(0, elapsedRaceSec - state.lapStartSec);
  const curT = trackInfo.sample.t;
  const curSector = Math.min(7, Math.floor(curT * 8));
  const lastSector = Math.min(7, Math.floor(state.lastT * 8));

  // Only allow sequential progression along sectors (blocks reversing or huge across-field cuts)
  // Auto-fills a single skipped intermediate sector when moving monotonically forward so fast cars never break a lap!
  if (curSector > 0 && curSector <= lastSector + 2) {
    if (curSector === lastSector + 2 && state.sectorsCleared[lastSector]) {
      state.sectorsCleared[lastSector + 1] = true;
    }
    const prevReq = curSector - 1;
    if (state.sectorsCleared[prevReq] && !state.sectorsCleared[curSector]) {
      state.sectorsCleared[curSector] = true;
      state.lastSafeCheckpointIdx = Math.floor((curSector / 8) * spline.samples.length);
    }
  } else if (curSector === 0 && lastSector === 0) {
    state.sectorsCleared[0] = true;
  }

  const hasPassedMidLap = state.sectorsCleared[3] || state.sectorsCleared[4] || state.sectorsCleared[5];
  const wasPreStartLaunch = state.lap === 1 && !hasPassedMidLap && state.totalProgress < 0;
  const deltaT = curT - state.lastT;
  if (deltaT < -0.5) {
    const clearedCount = state.sectorsCleared.filter(Boolean).length;
    if (clearedCount >= 6) {
      if (state.lap >= 1 && state.currentLapSec > 6) {
        state.bestLapSec =
          state.bestLapSec === null ? state.currentLapSec : Math.min(state.bestLapSec, state.currentLapSec);
      }
      state.lapStartSec = elapsedRaceSec;
      state.currentLapSec = 0;
      state.lap += 1;
      state.sectorsCleared = [true, false, false, false, false, false, false, false];
      state.lastSafeCheckpointIdx = 0;
    } else if (!wasPreStartLaunch && (state.lap > 1 || hasPassedMidLap || state.sectorsCleared[2] || elapsedRaceSec >= 6.0)) {
      // Blocked lap increment due to skipped checkpoints / corner cutting!
      state.cutWarning = true;
      state.cutWarningTimer = 3.0;
      state.cutWarningText = 'POMINIĘTO PUNKTY KONTROLNE — OKRĄŻENIE NIEZALICZONE!';
    }
  } else if (deltaT > 0.5) {
    state.lap = Math.max(1, state.lap - 1);
  }
  state.lastT = curT;
  const stillPreStartLine =
    state.lap === 1 && !state.sectorsCleared[3] && !state.sectorsCleared[4] && !state.sectorsCleared[5] && curT > 0.75;
  state.totalProgress = state.lap - 1 + (stillPreStartLine ? curT - 1 : curT);

  if (track.eventType === 'race' && state.lap > track.laps && !state.finished) {
    state.finished = true;
    state.finishTimeSec = elapsedRaceSec;
    events.push('finish');
  }

  return { events, brokenBarriers: brokenBarrierEvents };
}

export interface DriftDrillMeta {
  id: DriftDrillId;
  title: string;
  goalText: string;
  hintText: string;
}

export const DRIFT_ACADEMY_DRILLS: DriftDrillMeta[] = [
  {
    id: 'slide_init',
    title: '1. Rozpoczęcie poślizgu',
    goalText: 'Rozpędź się do min. 40 km/h, pociągnij ręczny (Spacja) lub kopnij sprzęgło i wprowadź auto w poślizg na 1.2s.',
    hintText: 'Skręć kierownicą + krótko Spacja (ręczny), potem dodaj gazu.',
  },
  {
    id: 'countersteer',
    title: '2. Utrzymanie poślizgu kontrą',
    goalText: 'Utrzymaj kontrolowany drift (kąt >= 18°) przez 2.8s zakładając kontrę kierownicą.',
    hintText: 'Gdy tył ucieka w prawo, skręć kierownicą w prawo (kontra) i nie odpuszczaj całkiem gazu.',
  },
  {
    id: 'throttle_ctrl',
    title: '3. Kontrola driftu gazem',
    goalText: 'Przejedź płynny łuk bocznym poślizgiem przez 3.0s regulując gaz bez obrotu auta (kąt 16°–62°).',
    hintText: 'Moduluj gaz (zamiast trzymać 100% na odcięciu), by nie wykręcić bączka.',
  },
  {
    id: 'corner_link',
    title: '4. Łączenie zakrętów (Przekładka)',
    goalText: 'Wykonaj 2 płynne przekładki Lewo-Prawo w jednym combo bez zatrzymania i kolizji.',
    hintText: 'Przed wyprostowaniem auta odbij kierownicą w drugą stronę i dociśnij gaz.',
  },
];

export function evaluateDriftAcademyDrill(
  state: VehicleSimState,
  inputs: ControlInputs,
  drillId: DriftDrillId,
  dt: number,
): DriftDrillState {
  const meta = DRIFT_ACADEMY_DRILLS.find((d) => d.id === drillId) ?? DRIFT_ACADEMY_DRILLS[0];
  const speedKmh = Math.hypot(state.vx, state.vz) * 3.6;
  const fwd = state.vx * Math.cos(state.heading) + state.vz * Math.sin(state.heading);
  const lat = -state.vx * Math.sin(state.heading) + state.vz * Math.cos(state.heading);
  const slipDeg = speedKmh > 8 ? (Math.atan2(lat, Math.abs(fwd) + 0.1) * 180) / Math.PI : 0;
  const absSlip = Math.abs(slipDeg);

  let targetSec = 1.2;
  if (drillId === 'slide_init') {
    targetSec = 1.2;
    if (!state.drillCompleted) {
      if (speedKmh >= 38 && absSlip >= 16) {
        state.drillProgressSec = Math.min(targetSec, state.drillProgressSec + dt);
        state.drillFeedback = 'Świetnie! Tył wyszedł w kontrolowany poślizg!';
      } else {
        state.drillProgressSec = Math.max(0, state.drillProgressSec - dt * 0.4);
        state.drillFeedback = speedKmh < 38 ? 'Rozpędź się ponad 40 km/h...' : 'Teraz skręć i naciśnij krótko Ręczny!';
      }
      if (state.drillProgressSec >= targetSec) {
        state.drillCompleted = true;
        state.drillFeedback = 'Ćwiczenie 1 zaliczone!';
      }
    }
  } else if (drillId === 'countersteer') {
    targetSec = 2.8;
    const isCounter = inputs.steer !== 0 && Math.sign(inputs.steer) === Math.sign(slipDeg);
    if (!state.drillCompleted) {
      if (speedKmh >= 30 && absSlip >= 18 && absSlip <= 68 && isCounter) {
        state.drillProgressSec = Math.min(targetSec, state.drillProgressSec + dt);
        state.drillFeedback = 'Idealna kontra! Utrzymuj kąt kierownicą!';
      } else if (absSlip > 68) {
        state.drillProgressSec = Math.max(0, state.drillProgressSec - dt * 0.8);
        state.drillFeedback = 'Za głęboki kąt — odejmij gazu i dokręć kontrę!';
      } else {
        state.drillProgressSec = Math.max(0, state.drillProgressSec - dt * 0.3);
        state.drillFeedback = absSlip < 18 ? 'Zainicjuj poślizg (>= 18°).' : 'Załóż kontrę kierownicą w stronę poślizgu!';
      }
      if (state.drillProgressSec >= targetSec) {
        state.drillCompleted = true;
        state.drillFeedback = 'Ćwiczenie 2 zaliczone!';
      }
    }
  } else if (drillId === 'throttle_ctrl') {
    targetSec = 3.0;
    if (!state.drillCompleted) {
      if (speedKmh >= 32 && absSlip >= 16 && absSlip <= 62 && inputs.throttle >= 0.2 && inputs.throttle <= 0.92) {
        state.drillProgressSec = Math.min(targetSec, state.drillProgressSec + dt);
        state.drillFeedback = 'Płynna kontrola gazem — trzymaj tor!';
      } else if (absSlip > 62) {
        state.drillProgressSec = Math.max(0, state.drillProgressSec - dt * 1.1);
        state.drillFeedback = 'Za dużo gazu / spin — odejmij gaz przed obrotem!';
      } else {
        state.drillProgressSec = Math.max(0, state.drillProgressSec - dt * 0.35);
        state.drillFeedback = 'Utrzymuj poślizg 16°–62° modulując gaz.';
      }
      if (state.drillProgressSec >= targetSec) {
        state.drillCompleted = true;
        state.drillFeedback = 'Ćwiczenie 3 zaliczone!';
      }
    }
  } else if (drillId === 'corner_link') {
    targetSec = 2; // 2 smooth przekładka transitions
    if (!state.drillCompleted) {
      state.drillProgressSec = Math.min(2, state.transitionCount);
      state.drillFeedback =
        state.transitionCount === 0
          ? 'Rozpocznij drift i przełóż auto w przeciwną stronę (x1/2).'
          : state.transitionCount === 1
            ? 'Super x1! Teraz płynna druga przekładka w tym samym combo!'
            : 'Ćwiczenie 4 zaliczone!';
      if (state.transitionCount >= 2) {
        state.drillProgressSec = 2;
        state.drillCompleted = true;
      }
    }
  }

  return {
    drillId,
    title: meta.title,
    goalText: meta.goalText,
    progressPct: Math.min(100, Math.round((state.drillProgressSec / targetSec) * 100)),
    completed: state.drillCompleted,
    feedbackText: state.drillFeedback,
  };
}

export function sampleGhostRun(
  ghost: TrackGhostRun | undefined,
  elapsedSec: number,
): GhostFrame | null {
  if (!ghost || ghost.frames.length === 0) return null;
  const frames = ghost.frames;
  if (elapsedSec <= frames[0].t) return frames[0];
  if (elapsedSec >= frames[frames.length - 1].t) return null;

  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= elapsedSec) lo = mid;
    else hi = mid;
  }
  const a = frames[lo];
  const b = frames[hi];
  const span = Math.max(0.001, b.t - a.t);
  const alpha = Math.max(0, Math.min(1, (elapsedSec - a.t) / span));

  let dh = b.h - a.h;
  while (dh > Math.PI) dh -= Math.PI * 2;
  while (dh < -Math.PI) dh += Math.PI * 2;

  return {
    t: elapsedSec,
    x: a.x + (b.x - a.x) * alpha,
    y: a.y + (b.y - a.y) * alpha,
    z: a.z + (b.z - a.z) * alpha,
    h: a.h + dh * alpha,
    p: a.p + (b.p - a.p) * alpha,
    r: a.r + (b.r - a.r) * alpha,
  };
}

/**
 * Evaluates true final standings deciding win/loss after adding +5s recovery penalties!
 */
export function computeAdjustedRaceStandings(
  player: VehicleSimState,
  rivals: AiRivalSim[],
  track: TrackDefinition,
  spline: TrackSpline,
  elapsedRaceSec: number,
): { playerAdjustedTimeSec: number; finalPosition: number; beatBoss: boolean } {
  const baseTime = player.finished ? player.finishTimeSec : elapsedRaceSec;
  const playerAdjustedTimeSec = Number((baseTime + player.penaltySec).toFixed(2));
  const totalDistMeters = track.laps * spline.totalLength;

  let aheadCount = 0;
  let beatBoss = true;

  for (const r of rivals) {
    if (r.eliminated) continue;
    let rivalFinalTime: number;
    if (r.finished) {
      rivalFinalTime = r.finishTimeSec + (r.penaltySec ?? 0);
    } else {
      const remainingFrac = Math.max(0, track.laps - r.totalProgress);
      const remainingMeters = remainingFrac * (totalDistMeters / Math.max(1, track.laps));
      const estPace = Math.max(14, r.speedMs > 5 ? (r.speedMs * 0.4 + r.basePaceMs * 0.6) : r.basePaceMs);
      rivalFinalTime = elapsedRaceSec + remainingMeters / estPace + (r.penaltySec ?? 0);
    }
    if (rivalFinalTime < playerAdjustedTimeSec) {
      aheadCount += 1;
      if (r.id === 'boss_gierek') beatBoss = false;
    }
  }

  return {
    playerAdjustedTimeSec,
    finalPosition: 1 + aheadCount,
    beatBoss: !player.eliminated && beatBoss,
  };
}

/**
 * Computes true live race position (1..N) while the race is in progress,
 * ranking finished racers by penalty-adjusted finish time and active racers by total track progress.
 */
export function computeLiveRacePosition(
  player: VehicleSimState,
  rivals: AiRivalSim[],
): number {
  let aheadCount = 0;
  for (const r of rivals) {
    if (r.eliminated) continue;
    if (player.finished && r.finished) {
      if (r.finishTimeSec + (r.penaltySec ?? 0) < player.finishTimeSec + player.penaltySec) aheadCount += 1;
    } else if (!player.finished && r.finished) {
      aheadCount += 1;
    } else if (!player.finished && !r.finished) {
      if (r.totalProgress > player.totalProgress) aheadCount += 1;
    }
  }
  return 1 + aheadCount;
}

/**
 * Resolves soft car-to-car collision separation and impulse transfer.
 * Returns true if contact occurred.
 */
export function resolveCarToCarCollision(
  player: VehicleSimState,
  otherX: number,
  otherZ: number,
  otherVx: number,
  otherVz: number,
  minDist = 2.55,
  pushOther?: (dx: number, dz: number, dvx: number, dvz: number) => void,
): boolean {
  const dx = player.x - otherX;
  const dz = player.z - otherZ;
  const dist = Math.hypot(dx, dz);
  if (dist >= minDist || dist < 0.001) return false;

  const nx = dx / dist;
  const nz = dz / dist;
  const overlap = minDist - dist;
  const playerShare = pushOther ? 0.55 : 0.9;
  player.x += nx * overlap * playerShare;
  player.z += nz * overlap * playerShare;

  const rvx = player.vx - otherVx;
  const rvz = player.vz - otherVz;
  const velAlongNormal = rvx * nx + rvz * nz;

  let dvx = 0;
  let dvz = 0;
  if (velAlongNormal < 0) {
    const impulse = -velAlongNormal * 0.62;
    player.vx += nx * impulse * playerShare;
    player.vz += nz * impulse * playerShare;
    dvx = -nx * impulse * (1 - playerShare);
    dvz = -nz * impulse * (1 - playerShare);
    if (Math.abs(velAlongNormal) > 5 && player.collisionCooldown <= 0) {
      player.collisionCooldown = 0.28;
      player.cameraTrauma = Math.min(1, player.cameraTrauma + 0.28);
      player.hitFlashTimer = 0.05;
    }
  }

  if (pushOther) {
    pushOther(-nx * overlap * (1 - playerShare), -nz * overlap * (1 - playerShare), dvx, dvz);
  }
  return true;
}

export function createAiRivals(
  spline: TrackSpline,
  difficulty: number,
  rivalNames: string[],
  rivalCars: CarId[],
): AiRivalSim[] {
  const rivals: AiRivalSim[] = [];
  const n = spline.samples.length;
  const d = Math.max(1, Math.min(8, Math.round(difficulty)));
  const [skillMin, skillMax] = getRivalSkillRangeForDifficulty(d);
  const upgFactor = getRivalUpgradeFactorForDifficulty(d);

  // Build mild realistic upgrade levels for higher-difficulty bots so cars feel genuinely prepared
  const buildLevel = d <= 1 ? 0 : d <= 3 ? 1 : d <= 5 ? 2 : d <= 7 ? 3 : 4;

  for (let i = 0; i < 7; i++) {
    const rivalCarId = rivalCars[i % rivalCars.length];
    const baseCar = CAR_CATALOG[rivalCarId];
    const rivalBuild = createEmptyBuild(baseCar.defaultDrivetrain);
    rivalBuild.engineParts = {
      intake: Math.min(3, buildLevel),
      internals: Math.min(3, Math.max(0, buildLevel - 1)),
      forcedInduction: Math.min(3, Math.max(0, buildLevel - 1)),
      ecuFuel: Math.min(3, buildLevel),
    };
    rivalBuild.upgrades = {
      tires: Math.min(5, buildLevel),
      brakes: Math.min(5, buildLevel),
      suspension: Math.min(5, buildLevel),
      dampers: Math.min(5, Math.max(0, buildLevel - 1)),
      weight: Math.min(5, Math.max(0, buildLevel - 1)),
      angleKit: 0,
      nitro: 0,
    };

    const rivalStats = computeCarStats(rivalCarId, rivalBuild, 'campaign', {
      horsepower: baseCar.baseHp * upgFactor,
      torqueNm: baseCar.baseTorqueNm * upgFactor,
      massKg: baseCar.baseMassKg,
      gripMultiplier: 1.0,
      drivetrain: baseCar.defaultDrivetrain,
      steeringLockDeg: baseCar.baseSteeringLockDeg,
      rideHeightOffset: 0,
      aeroDownforce: baseCar.baseAero,
      nitroPower: 1.2,
    });
    const rivalRating = computeCarRating(rivalStats);

    // Individual skill distributed cleanly across the grid within the tier's skill band
    const gridFrac = (6 - i) / 6; // i=0 front/fastest -> 1.0, i=6 back/slowest -> 0.0
    const skillRatio = skillMin + (skillMax - skillMin) * (0.25 + 0.75 * gridFrac);

    const carVMaxMs = Math.max(24, rivalStats.maxSpeedKmh / 3.6);
    const powerToWeight = Math.max(40, rivalStats.horsepower) / Math.max(500, rivalStats.massKg);
    const carAccelMs2 = Math.max(2.6, Math.min(20.0, powerToWeight * 34 * (0.72 + skillRatio * 0.34)));
    const cornerGripFactor = Math.max(0.74, Math.min(1.5, rivalStats.grip));

    const startIdx = ((n - 5 + Math.floor(i * 0.7)) % n + n) % n;
    const sample = spline.samples[startIdx];
    const lateral = (i % 2 === 0 ? 1 : -1) * 3.0;
    const heading = Math.atan2(sample.tz, sample.tx);

    rivals.push({
      id: `rival_${i}`,
      name: rivalNames[i % rivalNames.length],
      carId: rivalCarId,
      x: sample.x + sample.rx * lateral + sample.tx * (i * 2.2),
      y: sample.y,
      z: sample.z + sample.rz * lateral + sample.tz * (i * 2.2),
      heading,
      speedMs: 0,
      lateralTarget: lateral,
      sampleIndex: startIdx,
      lastT: sample.t,
      lap: 1,
      passedMidLap: false,
      totalProgress: sample.t > 0.75 ? sample.t - 1 : sample.t,
      finished: false,
      finishTimeSec: 0,
      eliminated: false,
      basePaceMs: Math.max(15, carVMaxMs * skillRatio),
      skillFactor: 1.0,
      skillPct: Math.round(skillRatio * 100),
      rating: rivalRating,
      wheelSpinAngle: 0,
      maxSpeedMs: carVMaxMs * Math.min(1.06, 0.94 + skillRatio * 0.12),
      accelMs2: carAccelMs2,
      cornerGripFactor,
      difficulty: d,
    });
  }

  return rivals;
}

export function createBossGierekRival(spline: TrackSpline): AiRivalSim {
  const n = spline.samples.length;
  const startIdx = ((n - 3) % n + n) % n;
  const sample = spline.samples[startIdx];
  const lateral = 3.0;
  const heading = Math.atan2(sample.tz, sample.tx);
  const bossBuild = createEmptyBuild(CAR_CATALOG.gierkowoz.defaultDrivetrain);
  const bossStats = computeCarStats('gierkowoz', bossBuild, 'campaign', {
    horsepower: 1850,
    torqueNm: 2600,
    massKg: 1350,
    gripMultiplier: 1.35,
    drivetrain: 'AWD',
    steeringLockDeg: 52,
    rideHeightOffset: -0.04,
    aeroDownforce: 1.4,
    nitroPower: 1.6,
  });
  const bossRating = computeCarRating(bossStats);
  const bossVMaxMs = Math.max(55, bossStats.maxSpeedKmh / 3.6);
  const bossPTW = bossStats.horsepower / Math.max(600, bossStats.massKg);

  return {
    id: 'boss_gierek',
    name: 'BOSS: Edward Gierek',
    carId: 'gierkowoz',
    x: sample.x + sample.rx * lateral + sample.tx * 5.0,
    y: sample.y,
    z: sample.z + sample.rz * lateral + sample.tz * 5.0,
    heading,
    speedMs: 0,
    lateralTarget: lateral,
    sampleIndex: startIdx,
    lastT: sample.t,
    lap: 1,
    passedMidLap: false,
    totalProgress: sample.t > 0.75 ? sample.t - 1 : sample.t,
    finished: false,
    finishTimeSec: 0,
    eliminated: false,
    basePaceMs: Math.min(82, bossVMaxMs * 0.62),
    skillFactor: 1.0,
    skillPct: 92,
    rating: bossRating,
    wheelSpinAngle: 0,
    maxSpeedMs: Math.min(105, bossVMaxMs * 0.78),
    accelMs2: Math.max(9.0, Math.min(18.0, bossPTW * 12)),
    cornerGripFactor: Math.max(1.0, Math.min(1.45, bossStats.grip)),
    difficulty: 6,
  };
}

export function stepAiRival(
  rival: AiRivalSim,
  spline: TrackSpline,
  track: TrackDefinition,
  playerProgress: number,
  dt: number,
  elapsedRaceSec: number,
  countdownActive: boolean,
): void {
  if (countdownActive || rival.finished || rival.eliminated) return;

  const n = spline.samples.length;
  const lookAheadIdx = (rival.sampleIndex + 7) % n;
  const targetSample = spline.samples[lookAheadIdx];
  const furtherSample = spline.samples[(rival.sampleIndex + 16) % n];

  const tx = targetSample.x + targetSample.rx * rival.lateralTarget;
  const tz = targetSample.z + targetSample.rz * rival.lateralTarget;

  const dx = tx - rival.x;
  const dz = tz - rival.z;
  const desiredHeading = Math.atan2(dz, dx);

  let diff = desiredHeading - rival.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  rival.heading += Math.max(-2.6 * dt, Math.min(2.6 * dt, diff * 4.5 * dt));

  const curSample = spline.samples[rival.sampleIndex];
  const dot = curSample.tx * furtherSample.tx + curSample.tz * furtherSample.tz;
  const gripBonus = Math.min(1.12, Math.max(0.86, (rival.cornerGripFactor ?? 1.0) * 0.92));
  const cornerSlowdown = Math.max(0.52, Math.min(1.0, ((dot + 0.35) / 1.2) * gripBonus));

  const gap = playerProgress - rival.totalProgress;
  const d = rival.difficulty ?? 4;
  const minRb = d <= 2 ? 0.78 : d <= 4 ? 0.85 : 0.9;
  const maxRb = d <= 2 ? 0.92 : d <= 4 ? 0.99 : 1.08;
  const rubberBand = Math.max(minRb, Math.min(maxRb, 1 + gap * (d <= 2 ? 0.1 : d <= 4 ? 0.18 : 0.24)));

  // Check current track boundaries for realistic bot off-track slowdown & time penalties
  const preInfo = findClosestOnTrack(spline, rival.x, rival.z, track.isElevatedZelbet, rival.sampleIndex);
  const offTrackMult = preInfo.offTrack && !track.isElevatedZelbet ? 0.66 : 1.0;
  rival.offTrackPenalty = preInfo.offTrack;
  if ((rival.offTrackPenaltyCooldownSec ?? 0) > 0) {
    rival.offTrackPenaltyCooldownSec = Math.max(0, (rival.offTrackPenaltyCooldownSec ?? 0) - dt);
  }
  if (preInfo.offTrack && !track.isElevatedZelbet && !countdownActive && rival.speedMs > 4) {
    rival.offTrackTimerSec = (rival.offTrackTimerSec ?? 0) + dt;
    if (rival.offTrackTimerSec >= 0.75 && (rival.offTrackPenaltyCooldownSec ?? 0) <= 0) {
      rival.penaltySec = Number(((rival.penaltySec ?? 0) + 2).toFixed(1));
      rival.offTrackTimerSec = 0;
      rival.offTrackPenaltyCooldownSec = 3.2;
    }
  } else {
    rival.offTrackTimerSec = Math.max(0, (rival.offTrackTimerSec ?? 0) - dt * 1.5);
  }

  const rawTarget = rival.basePaceMs * cornerSlowdown * rubberBand * rival.skillFactor * offTrackMult;
  const targetSpeed = rival.maxSpeedMs ? Math.min(rival.maxSpeedMs * offTrackMult, rawTarget) : rawTarget;

  const maxAccel = rival.accelMs2 ?? 12.0;
  const maxBrake = Math.max(10.0, maxAccel * 1.45);
  const deltaV = targetSpeed - rival.speedMs;
  if (deltaV >= 0) {
    rival.speedMs += Math.min(deltaV, maxAccel * dt);
  } else {
    rival.speedMs += Math.max(deltaV, -maxBrake * dt);
  }
  rival.x += Math.cos(rival.heading) * rival.speedMs * dt;
  rival.z += Math.sin(rival.heading) * rival.speedMs * dt;
  rival.wheelSpinAngle += (rival.speedMs / 0.34) * dt;

  const info = findClosestOnTrack(spline, rival.x, rival.z, track.isElevatedZelbet, rival.sampleIndex);
  if (info.fellOffZelbet) {
    // Bots also suffer +20s penalty and safe respawn if they fall off elevated Zelbet tracks!
    rival.penaltySec = (rival.penaltySec ?? 0) + 20;
    const safeSample = spline.samples[info.sampleIndex];
    rival.x = safeSample.x;
    rival.z = safeSample.z;
    rival.y = safeSample.y;
    rival.heading = Math.atan2(safeSample.tz, safeSample.tx);
    rival.speedMs = 0;
  } else {
    rival.sampleIndex = info.sampleIndex;
    rival.y += (info.groundY - rival.y) * Math.min(1, dt * 14);
  }

  // Mark mid-lap reached before allowing start/finish line crossing to count as a completed lap
  if (info.sample.t >= 0.35 && info.sample.t <= 0.75) {
    rival.passedMidLap = true;
  }

  const deltaT = info.sample.t - rival.lastT;
  if (deltaT < -0.5 && rival.passedMidLap) {
    rival.lap += 1;
    rival.passedMidLap = false;
  } else if (deltaT > 0.5 && rival.lap > 1 && !rival.passedMidLap) {
    rival.lap = Math.max(1, rival.lap - 1);
  }
  rival.lastT = info.sample.t;
  const normT = !rival.passedMidLap && info.sample.t > 0.75 ? info.sample.t - 1 : info.sample.t;
  rival.totalProgress = rival.lap - 1 + normT;

  if (rival.lap > track.laps) {
    rival.finished = true;
    rival.finishTimeSec = elapsedRaceSec;
  }
}
