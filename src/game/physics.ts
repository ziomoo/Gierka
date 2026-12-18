import { CAR_CATALOG, ENGINE_SWAP_CATALOG, getEnginePartTier } from './catalog';
import {
  BARRIER_SEGMENT_METERS,
  checkFourWheelTrackBounds,
  checkObstaclesProximity,
  findClosestOnTrack,
  getUpcomingTurnWarning,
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
  totalProgress: number;
  finished: boolean;
  finishTimeSec: number;
  eliminated: boolean;
  basePaceMs: number;
  skillFactor: number;
  wheelSpinAngle: number;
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

  const engineBaseHp = swap.id === 'stock' ? base.baseHp : swap.baseHp;
  const engineBaseTorque = swap.id === 'stock' ? base.baseTorqueNm : swap.baseTorqueNm;
  const engineBaseRedline = swap.id === 'stock' ? base.redlineRpm : swap.redlineRpm;
  const engineIdleRpm = swap.id === 'stock' ? base.idleRpm : swap.idleRpm;

  const u = build.upgrades;
  const tireGripMult = [1.0, 1.1, 1.2, 1.32][u.tires] ?? 1;
  const brakeMult = [1.0, 1.18, 1.36, 1.55][u.brakes] ?? 1;
  const aeroMult = [1.0, 1.08, 1.18, 1.32][u.suspension] ?? 1;
  const rideDrop = [0, 0.025, 0.045, 0.06][u.suspension] ?? 0;
  const damperMult = [1.0, 1.12, 1.24, 1.36][u.dampers] ?? 1;
  const weightMult = [1.0, 0.92, 0.84, 0.76][u.weight] ?? 1;
  const angleBonus = [0, 8, 16, 24][u.angleKit] ?? 0;
  const nitroBonus = [0, 0.22, 0.4, 0.65][u.nitro] ?? 0;

  const perkGrip = 1 + ((progress?.xpPerks.tire_whisperer ?? 0) * 0.04);
  const perkNitro = 1 + ((progress?.xpPerks.nitro_chemist ?? 0) * 0.15);

  const intakeMult = 1 + ((getEnginePartTier(swap.id, 'intake', parts.intake)?.hpBonusPct ?? 0) / 100);
  const internalsMult = 1 + ((getEnginePartTier(swap.id, 'internals', parts.internals)?.hpBonusPct ?? 0) / 100);
  const fiMult = 1 + ((getEnginePartTier(swap.id, 'forcedInduction', parts.forcedInduction)?.hpBonusPct ?? 0) / 100);
  const ecuMult = 1 + ((getEnginePartTier(swap.id, 'ecuFuel', parts.ecuFuel)?.hpBonusPct ?? 0) / 100);

  const combinedHpMult = Math.max(1 + hpPctSum / 100, intakeMult * internalsMult * fiMult * ecuMult * 0.92);
  const hp = Math.round(engineBaseHp * combinedHpMult);
  const torqueNm = Math.round(engineBaseTorque * (1 + torquePctSum / 100) * (1 + (fiMult - 1) * 0.35));
  const massKg = Math.max(480, Math.round((base.baseMassKg + swap.massDeltaKg) * weightMult));
  const grip = Number((base.baseGrip * tireGripMult * perkGrip * (1 + (aeroMult - 1) * 0.25)).toFixed(2));

  const baseCdA =
    carId === 'betoniarka_w16'
      ? 1.95
      : carId === 'barka_6x6'
        ? 2.25
        : carId === 'bugatti_veyron' || carId === 'husar_x' || carId === 'blysk_1000'
          ? 0.68
          : carId === 'zmija_track' || carId === 'wilk_rs'
            ? 0.65
            : carId === 'toyota_supra_mk4' || carId === 'toyota_gt86' || carId === 'wisla_coupe'
              ? 0.64
              : carId === 'fiat_126p'
                ? 0.84
                : carId === 'skoda_fabia_htp' || carId === 'kret_13'
                  ? 0.74
                  : 0.71;
  const effectiveCdA = baseCdA * (1 - (aeroMult - 1) * 0.08);
  const powerWatts = hp * 745.7;
  const aeroTopMs = Math.pow((2 * powerWatts * 0.88) / (1.225 * effectiveCdA), 1 / 3);
  const maxSpeedKmh = Math.min(580, Math.round(aeroTopMs * 3.6));

  const frontWeightDist =
    carId === 'fiat_126p'
      ? 0.41
      : carId === 'wilk_rs'
        ? 0.45
        : carId === 'betoniarka_w16' || carId === 'bugatti_veyron' || carId === 'barka_6x6'
          ? 0.47
          : base.defaultDrivetrain === 'FWD'
            ? 0.58
            : 0.52;
  const cgHeight =
    carId === 'betoniarka_w16'
      ? 0.94
      : carId === 'barka_6x6'
        ? 0.84
        : Math.max(0.35, (carId === 'bugatti_veyron' || carId === 'toyota_supra_mk4' || carId === 'husar_x' ? 0.43 : 0.51) - rideDrop);

  return {
    horsepower: hp,
    torqueNm,
    massKg,
    grip,
    driftSlipFactor: build.drivetrain === 'RWD' ? 1.22 : build.drivetrain === 'AWD' ? 0.96 : 0.78,
    brakeForce: base.baseBrakeForce * brakeMult,
    steeringLockDeg: base.baseSteeringLockDeg + angleBonus,
    aeroDownforce: base.baseAero * aeroMult,
    suspensionStiffness: damperMult,
    rideHeightDrop: rideDrop,
    nitroCapacity: u.nitro > 0 ? Math.round(100 * perkNitro) : 0,
    nitroBoostFactor: 1 + nitroBonus,
    drivetrain: build.drivetrain,
    maxSpeedKmh,
    redlineRpm: engineBaseRedline + redlineBonusSum,
    idleRpm: engineIdleRpm,
    gearRatios: base.gearRatios,
    finalDrive: base.finalDrive,
    hasTurbo:
      !base.isElectric &&
      (swap.hasTurbo ||
        parts.forcedInduction > 0 ||
        carId === 'betoniarka_w16' ||
        carId === 'bugatti_veyron' ||
        carId === 'toyota_supra_mk4' ||
        carId === 'sokol_gt' ||
        carId === 'husar_x'),
    cdA: effectiveCdA,
    wheelRadius: base.dimensions.wheelRadius,
    wheelBase: base.dimensions.wheelBase,
    trackWidth: base.dimensions.width * 0.9,
    frontWeightDist,
    cgHeight,
    engineName: swap.id === 'stock' ? (base.isElectric ? 'Quad-Motor EV' : 'Seryjny Silnik') : swap.shortName,
    soundProfile: swap.id === 'stock' ? base.engineSoundProfile : swap.soundProfile,
    wheelCount: base.wheelCount ?? 4,
    isBoat: Boolean(base.isBoat),
    isElectric: Boolean(base.isElectric) && swap.id === 'stock',
  };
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
  state.fallingOff = false;
  state.offTrackPenalty = false;
  state.inWater = false;
  state.rearGripRecovery = 1.0;
  state.currentDriftPoints = 0;
  state.isDrifting = false;
  state.baseComboMult = 1;
  state.activeMultiplier = 1;
  state.cutWarning = false;
  state.cutWarningTimer = 0;

  if (applyPenalty && track.eventType === 'race' && !state.finished && !state.eliminated) {
    state.recoveryCount += 1;
    state.penaltySec += RECOVERY_PENALTY_SECONDS;
    state.lastCallout = `POWRÓT NA TOR (+${RECOVERY_PENALTY_SECONDS}s KARY · ŁĄCZNIE +${state.penaltySec}s)`;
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
    if (state.y < 12 && !state.eliminated) {
      state.eliminated = true;
      state.eliminationReason = 'Spadłeś z bloku Żelbetu!';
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

  if (transmissionMode === 'manual') {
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
    const targetRpm = stats.idleRpm + inputs.throttle * (stats.redlineRpm * 0.85 - stats.idleRpm);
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

  // Auto transmission
  if (transmissionMode === 'auto') {
    const curGearMaxMs = getGearMaxSpeedMs(stats, state.gear);
    const curSpeedRatio = curGearMaxMs > 0 ? Math.abs(forwardSpeed) / curGearMaxMs : 0;

    if (inputs.brake > 0.3 && forwardSpeed < 1.5) {
      if (state.gear !== -1) {
        state.gear = -1;
        events.push('shift');
      }
    } else if (state.gear <= 0 && (inputs.throttle > 0.1 || forwardSpeed >= 1.0)) {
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

  const gearRatio =
    state.gear === -1
      ? Math.abs(stats.gearRatios[0])
      : state.gear === 0
        ? 0
        : stats.gearRatios[state.gear] ?? 1;

  const gearMaxMs = getGearMaxSpeedMs(stats, state.gear);
  const speedRatioInGear = gearMaxMs > 0 ? Math.abs(forwardSpeed) / gearMaxMs : 0;
  const wheelDrivenRpm = stats.idleRpm + speedRatioInGear * (stats.redlineRpm - stats.idleRpm);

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
    -0.38 * totalWeightN,
    Math.min(0.38 * totalWeightN, (safeMass * state.longAccelSmooth * stats.cgHeight) / wheelBase),
  );
  const weightTransferLatN = Math.max(
    -0.34 * totalWeightN,
    Math.min(0.34 * totalWeightN, (safeMass * state.latAccelSmooth * stats.cgHeight) / trackWidth),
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

  // Per-wheel surface mu averaged cleanly per axle (front uses FL/FR, rear uses RL/RR)
  const muSurfaceFrontAxle =
    (SURFACE_MU[state.wheelSurfaces[0]] + SURFACE_MU[state.wheelSurfaces[1]]) * 0.5;
  const muSurfaceRearAxle =
    (SURFACE_MU[state.wheelSurfaces[2]] + SURFACE_MU[state.wheelSurfaces[3]]) * 0.5;

  const modeGripMult = presetType === 'race' ? 1.18 : 1.06;
  const baseMu = stats.grip * modeGripMult;
  const isDriftSetup = presetType === 'drift' && stats.drivetrain !== 'FWD';

  // Engine torque curve + drivetrain + clutch + rev limiter
  const pedalClutch = transmissionMode === 'manual' && inputs.clutch;
  const clutchDisengaged = pedalClutch || state.gear === 0 || state.shiftCooldown > 0;
  const clutchKickActive =
    !clutchDisengaged && state.clutchSlip > 0.16 && inputs.throttle > 0.35 && stats.drivetrain !== 'FWD';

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
    const clutchDumpMult = clutchKickActive ? 1 + state.clutchSlip * 0.6 : 1.0;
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
      engineBrakeForceN -= (speedRatioInGear - 1.03) * 26 * safeMass;
    }
  }

  // Gradual rear tire grip recovery filter (prevents abrupt rail snaps or ice-like forever slides!)
  const slipTriggerRear =
    inputs.handbrake ||
    clutchKickActive ||
    (stats.drivetrain === 'RWD' && inputs.throttle > 0.75 && Math.abs(inputs.steer) > 0.35);
  if (slipTriggerRear) {
    state.rearGripRecovery = Math.max(0.78, state.rearGripRecovery - dt * 2.6);
  } else {
    state.rearGripRecovery = Math.min(1.0, state.rearGripRecovery + dt * 2.2);
  }

  const muFront = (isDriftSetup ? baseMu * 1.08 : baseMu * 1.02) * muSurfaceFrontAxle;
  const muRear =
    (isDriftSetup ? baseMu * 0.86 : baseMu * 1.05) * muSurfaceRearAxle * state.rearGripRecovery;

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

  // Service brakes share tire grip envelope cleanly (62% Front / 38% Rear)
  if (inputs.brake > 0 && !(transmissionMode === 'auto' && state.gear === -1) && Math.abs(forwardSpeed) > 0.35) {
    const totalBrakeN = 11.2 * stats.brakeForce * inputs.brake * safeMass;
    const brakeSign = -Math.sign(forwardSpeed);
    fxFrontCmd += brakeSign * totalBrakeN * 0.62;
    fxRearCmd += brakeSign * totalBrakeN * 0.38;
  } else if (inputs.brake > 0 && !(transmissionMode === 'auto' && state.gear === -1) && Math.abs(forwardSpeed) <= 0.35) {
    state.vx *= 0.65;
    state.vz *= 0.65;
  }

  if (inputs.handbrake && Math.abs(forwardSpeed) > 0.3) {
    fxRearCmd += -Math.sign(forwardSpeed) * muRear * fzRear * 0.94;
  }

  // Driven wheelspin RPM flare above road speed when traction saturates
  const drivenTractionCapN =
    stats.drivetrain === 'RWD'
      ? muRear * fzRear
      : stats.drivetrain === 'FWD'
        ? muFront * fzFront
        : muFront * fzFront + muRear * fzRear;
  const wheelSpinRatio =
    !clutchDisengaged && inputs.throttle > 0.2 && Math.abs(rawEngineForceN) > drivenTractionCapN
      ? Math.min(0.55, (Math.abs(rawEngineForceN) - drivenTractionCapN) / Math.max(700, drivenTractionCapN))
      : 0;

  if (pedalClutch || state.gear === 0) {
    const freeRevTarget = stats.idleRpm + inputs.throttle * (stats.redlineRpm - stats.idleRpm);
    state.rpm += (freeRevTarget - state.rpm) * Math.min(1, dt * 12);
    if (inputs.throttle > 0.35 && inputs.clutch) {
      state.clutchSlip = Math.min(1, state.clutchSlip + dt * 7.5);
    }
  } else if (state.shiftCooldown > 0) {
    const syncTarget = Math.max(stats.idleRpm, wheelDrivenRpm);
    state.rpm += (syncTarget - state.rpm) * Math.min(1, dt * 22);
    state.clutchSlip = Math.max(0, state.clutchSlip - dt * 1.8);
  } else {
    const wheelFlareRpm = wheelDrivenRpm + wheelSpinRatio * 0.45 * (stats.redlineRpm - stats.idleRpm);
    const coupledTarget = Math.max(stats.idleRpm, wheelFlareRpm);
    state.rpm += (coupledTarget - state.rpm) * Math.min(1, dt * 18);
    state.clutchSlip = Math.max(0, state.clutchSlip - dt * 1.8);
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

  // Friction circle shared between braking/accel and cornering!
  const maxFxF = muFront * fzFront * (state.nitroActive ? 1.25 : 1.0);
  const maxFxR = muRear * fzRear * (state.nitroActive ? 1.25 : 1.0);
  const fxFront = Math.max(-maxFxF, Math.min(maxFxF, fxFrontCmd));
  const fxRear = Math.max(-maxFxR, Math.min(maxFxR, fxRearCmd));

  let fxFrontRatio = Math.min(0.86, Math.abs(fxFrontCmd) / Math.max(200, maxFxF * 1.18));
  let fxRearRatio = Math.min(0.95, Math.abs(fxRearCmd) / Math.max(200, maxFxR * 1.08));
  if (stats.drivetrain === 'FWD' && inputs.throttle > 0.5) {
    fxFrontRatio = Math.max(fxFrontRatio, 0.70);
  }
  if (inputs.handbrake) fxRearRatio = Math.max(fxRearRatio, 0.95);
  if (clutchKickActive) fxRearRatio = Math.max(fxRearRatio, 0.94);
  else if (stats.drivetrain === 'RWD' && inputs.throttle > 0.7 && Math.abs(inputs.steer) > 0.25) {
    fxRearRatio = Math.max(fxRearRatio, presetType === 'drift' ? 0.88 : 0.62);
  }

  const latHeadroomF = Math.sqrt(Math.max(0.15, 1 - fxFrontRatio * fxFrontRatio));
  const latHeadroomR = Math.sqrt(Math.max(0.07, 1 - fxRearRatio * fxRearRatio));

  const maxSteerRad = (stats.steeringLockDeg * Math.PI) / 180;
  const slipAngleRad = totalSpeed > 2.5 ? Math.atan2(lateralSpeed, Math.abs(forwardSpeed) + 0.25) : 0;
  const isCountersteering = inputs.steer !== 0 && Math.sign(inputs.steer) === Math.sign(slipAngleRad);
  const turnInCapRad = Math.min(
    maxSteerRad,
    (presetType === 'drift' ? 0.105 : 0.085) + 0.64 / (1 + Math.pow(totalSpeed / 9.5, 1.35)),
  );
  const counterSteerCapRad = maxSteerRad / (1 + totalSpeed * 0.004);
  const activeSteerCap = isCountersteering ? counterSteerCapRad : turnInCapRad;

  let targetWheelSteer = inputs.steer * activeSteerCap;
  if (inputs.steer === 0 && totalSpeed > 4.5 && Math.abs(slipAngleRad) > 0.08) {
    const satAngle = Math.max(-maxSteerRad * 0.85, Math.min(maxSteerRad * 0.85, slipAngleRad * 0.62));
    targetWheelSteer = satAngle;
  }
  state.wheelSteerAngle += (targetWheelSteer - state.wheelSteerAngle) * Math.min(1, dt * 13);

  const pacejkaB = 14.5 + stats.suspensionStiffness * 1.8;
  const pacejkaC = presetType === 'drift' ? 1.26 : 1.48;
  const pacejkaE = presetType === 'drift' ? 0.62 : 0.22;

  const SUBSTEPS = 4;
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

    const vFwdL = vFwd - state.angularVel * halfTrack;
    const vFwdR = vFwd + state.angularVel * halfTrack;
    const vLatF = vLat + state.angularVel * lf;
    const vLatR = vLat - state.angularVel * lr;

    // 4-wheel slip angles & lateral Pacejka forces using per-wheel Fz & per-wheel Surface mu
    const uFL = vFwdL * cosD + vLatF * sinD;
    const wFL = -vFwdL * sinD + vLatF * cosD;
    const alphaFL = -Math.atan2(wFL, Math.max(2.2, Math.abs(uFL)));

    const uFR = vFwdR * cosD + vLatF * sinD;
    const wFR = -vFwdR * sinD + vLatF * cosD;
    const alphaFR = -Math.atan2(wFR, Math.max(2.2, Math.abs(uFR)));

    const alphaRL = -Math.atan2(vLatR, Math.max(2.2, Math.abs(vFwdL)));
    const alphaRR = -Math.atan2(vLatR, Math.max(2.2, Math.abs(vFwdR)));

    const muWFL = (isDriftSetup ? baseMu * 1.08 : baseMu * 1.02) * SURFACE_MU[state.wheelSurfaces[0]];
    const muWFR = (isDriftSetup ? baseMu * 1.08 : baseMu * 1.02) * SURFACE_MU[state.wheelSurfaces[1]];
    const muWRL = (isDriftSetup ? baseMu * 0.86 : baseMu * 1.05) * SURFACE_MU[state.wheelSurfaces[2]] * state.rearGripRecovery;
    const muWRR = (isDriftSetup ? baseMu * 0.86 : baseMu * 1.05) * SURFACE_MU[state.wheelSurfaces[3]] * state.rearGripRecovery;

    const fyFrontWheel =
      (pacejkaLateralForce(alphaFL, fzFL, muWFL, pacejkaB, pacejkaC, pacejkaE) +
        pacejkaLateralForce(alphaFR, fzFR, muWFR, pacejkaB, pacejkaC, pacejkaE)) *
      latHeadroomF;
    const fyRear =
      (pacejkaLateralForce(alphaRL, fzRL, muWRL, pacejkaB, pacejkaC, pacejkaE) +
        pacejkaLateralForce(alphaRR, fzRR, muWRR, pacejkaB, pacejkaC, pacejkaE)) *
      latHeadroomR;

    const fyFrontCarLat = fyFrontWheel * cosD;
    const fyFrontCarFwdDrag = -fyFrontWheel * sinD;

    const aeroDragN = 0.5 * 1.225 * stats.cdA * vFwd * Math.abs(vFwd);
    const rollingDragN =
      Math.abs(vFwd) > 0.15
        ? Math.sign(vFwd) * (0.015 * safeMass * 9.81 * surfaceDragMult)
        : vFwd * safeMass * 2.5;

    const speedMagNow = Math.hypot(vFwd, vLat);
    let gravelDragN = 0;
    if (isOffRoad) {
      if (speedMagNow > offRoadVMax) {
        gravelDragN = Math.sign(vFwd || 1) * ((speedMagNow - offRoadVMax) * safeMass * 4.5 + 0.18 * safeMass * 9.81);
      } else if (Math.abs(vFwd) > 0.35) {
        gravelDragN = Math.sign(vFwd) * (0.14 * safeMass * 9.81);
      }
    }

    // Over-throttle spinout risk when RWD sustains near-100% power at > 36° slip without catching countersteer
    let overThrottleYaw = 0;
    if (
      stats.drivetrain === 'RWD' &&
      inputs.throttle > 0.9 &&
      Math.abs(slipAngleRad) > 0.64 &&
      !isCountersteering
    ) {
      overThrottleYaw = Math.sign(slipAngleRad) * totalWeightN * 0.18 * lr;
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
    const yawTorque = (fyFrontCarLat + fxFront * sinD) * lf - fyRear * lr + overThrottleYaw;

    const aFwd = netFwdN / safeMass;
    const aLat = netLatN / safeMass;
    totalFwdAccelSum += aFwd;
    totalLatAccelSum += aLat;

    const axWorld = hCos * aFwd + rCos * aLat;
    const azWorld = hSin * aFwd + rSin * aLat;
    state.vx += axWorld * subDt;
    state.vz += azWorld * subDt;

    const lowSpeedYawDamp = speedMagNow < 3.5 ? Math.exp(-(3.5 - speedMagNow) * 2.4 * subDt) : 1.0;
    const straightTrackDamp =
      Math.abs(inputs.steer) < 0.05 && !inputs.handbrake && !clutchKickActive && Math.abs(slipAngleRad) < 0.14
        ? Math.exp(-3.8 * subDt)
        : Math.exp(-0.55 * subDt);
    state.angularVel = (state.angularVel + (yawTorque / iz) * subDt) * lowSpeedYawDamp * straightTrackDamp;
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
  state.wheelSpinAngle += ((postFwd * (1 + wheelSpinRatio * 0.45)) / wheelR) * dt;
  const curFwd = postFwd;
  const curLat = postLat;

  const trackInfo = findClosestOnTrack(spline, state.x, state.z, track.isElevatedZelbet, state.sampleIndex);
  state.sampleIndex = trackInfo.sampleIndex;

  if (boatInSea) {
    const waveY = 0.05 + Math.sin(elapsedRaceSec * 2.8) * 0.08;
    state.y += (waveY - state.y) * Math.min(1, dt * 8);
  } else {
    state.y += (trackInfo.groundY - state.y) * Math.min(1, dt * 18);
  }

  // Training corner callouts
  const turnWarn = getUpcomingTurnWarning(spline, state.sampleIndex, totalSpeed);
  state.trainingTurnHint = turnWarn.hint;
  state.trainingSuggestedSpeedKmh = turnWarn.suggestedSpeedKmh;

  if (trackInfo.fellOffZelbet) {
    state.fallingOff = true;
    state.vy = -1.5;
    state.angularVel = (Math.random() > 0.5 ? 1 : -1) * 1.6;
    state.currentDriftPoints = 0;
    state.isDrifting = false;
    state.lastCallout = 'SPADEK Z BLOKU!';
    state.calloutTimer = 2.0;
    return { events, brokenBarriers: brokenBarrierEvents };
  }

  // Continuous segment-exact barriers (zero gaps, zero protruding corners, smooth deflection, breakable on hard impact)
  if (!track.isElevatedZelbet) {
    const barrierLimit = spline.halfWidth + (track.eventType === 'drift' ? 7.5 : 2.6);
    if (track.eventType === 'race') {
      if (trackInfo.absLateral > barrierLimit && trackInfo.absLateral <= barrierLimit + 2.4) {
        const sign: -1 | 1 = trackInfo.lateralOffset >= 0 ? 1 : -1;
        const segCheck = resolveContinuousBarrierSegmentCheck(spline, state.x, state.z, trackInfo.sampleIndex, sign);
        const segCount = spline.barrierSegmentCount;
        const segIdx = segCheck.segIdx;
        const key = segIdx * 2 + (sign > 0 ? 1 : 0);

        if (!state.brokenBarriers.has(key)) {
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
            // Smooth bounce back inside exact barrier plane without snagging or vertical launch!
            const pushBack = Math.max(0.05, trackInfo.absLateral - barrierLimit);
            state.x -= nX * pushBack;
            state.z -= nZ * pushBack;
            state.vy = 0;
            if (vDotN > 0) {
              state.vx = (state.vx - nX * vDotN * 1.25) * 0.94;
              state.vz = (state.vz - nZ * vDotN * 1.25) * 0.94;
              // Gently realign nose slightly toward barrier tangent so scrapes slide along the rail smoothly
              state.angularVel *= 0.55;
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
    } else if (trackInfo.absLateral > barrierLimit) {
      const sign = Math.sign(trackInfo.lateralOffset);
      const pushBack = trackInfo.absLateral - barrierLimit;
      state.x -= trackInfo.sample.rx * sign * pushBack;
      state.z -= trackInfo.sample.rz * sign * pushBack;
      const vDotN = state.vx * trackInfo.sample.rx * sign + state.vz * trackInfo.sample.rz * sign;
      if (vDotN > 0) {
        state.vx -= trackInfo.sample.rx * sign * vDotN * 1.35;
        state.vz -= trackInfo.sample.rz * sign * vDotN * 1.35;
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
  if (curSector > 0 && curSector <= lastSector + 2) {
    const prevReq = curSector - 1;
    if (state.sectorsCleared[prevReq] && !state.sectorsCleared[curSector]) {
      state.sectorsCleared[curSector] = true;
      state.lastSafeCheckpointIdx = Math.floor((curSector / 8) * spline.samples.length);
    }
  } else if (curSector === 0 && lastSector === 0) {
    state.sectorsCleared[0] = true;
  }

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
    } else {
      // Blocked lap increment due to skipped checkpoints / corner cutting!
      state.cutWarning = true;
      state.cutWarningTimer = 3.0;
      state.cutWarningText = 'POMINIĘTO PUNKTY KONTROLNE — OKRĄŻENIE NIEZALICZONE!';
    }
  } else if (deltaT > 0.5) {
    state.lap = Math.max(1, state.lap - 1);
  }
  state.lastT = curT;
  state.totalProgress = state.lap - 1 + curT;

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
      rivalFinalTime = r.finishTimeSec;
    } else {
      const remainingFrac = Math.max(0, track.laps - r.totalProgress);
      const remainingMeters = remainingFrac * (totalDistMeters / Math.max(1, track.laps));
      const estPace = Math.max(14, r.speedMs > 5 ? (r.speedMs * 0.4 + r.basePaceMs * 0.6) : r.basePaceMs);
      rivalFinalTime = elapsedRaceSec + remainingMeters / estPace;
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

export function createAiRivals(
  spline: TrackSpline,
  difficulty: number,
  rivalNames: string[],
  rivalCars: CarId[],
): AiRivalSim[] {
  const rivals: AiRivalSim[] = [];
  const n = spline.samples.length;

  for (let i = 0; i < 7; i++) {
    const startIdx = ((n - 5 + Math.floor(i * 0.7)) % n + n) % n;
    const sample = spline.samples[startIdx];
    const lateral = (i % 2 === 0 ? 1 : -1) * 3.0;
    const heading = Math.atan2(sample.tz, sample.tx);
    const basePaceMs = 30 + difficulty * 5.2 + (6 - i) * 1.0;

    rivals.push({
      id: `rival_${i}`,
      name: rivalNames[i % rivalNames.length],
      carId: rivalCars[i % rivalCars.length],
      x: sample.x + sample.rx * lateral + sample.tx * (i * 2.2),
      y: sample.y,
      z: sample.z + sample.rz * lateral + sample.tz * (i * 2.2),
      heading,
      speedMs: 0,
      lateralTarget: lateral,
      sampleIndex: startIdx,
      lastT: sample.t,
      lap: 1,
      totalProgress: sample.t - 1,
      finished: false,
      finishTimeSec: 0,
      eliminated: false,
      basePaceMs,
      skillFactor: 0.92 + (i % 3) * 0.05,
      wheelSpinAngle: 0,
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
    totalProgress: sample.t - 1,
    finished: false,
    finishTimeSec: 0,
    eliminated: false,
    basePaceMs: 58,
    skillFactor: 1.04,
    wheelSpinAngle: 0,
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
  const cornerSlowdown = Math.max(0.58, Math.min(1.0, (dot + 0.35) / 1.2));

  const gap = playerProgress - rival.totalProgress;
  const rubberBand = Math.max(0.86, Math.min(1.16, 1 + gap * 0.35));
  const targetSpeed = rival.basePaceMs * cornerSlowdown * rubberBand * rival.skillFactor;

  rival.speedMs += (targetSpeed - rival.speedMs) * Math.min(1, dt * 1.4);
  rival.x += Math.cos(rival.heading) * rival.speedMs * dt;
  rival.z += Math.sin(rival.heading) * rival.speedMs * dt;
  rival.wheelSpinAngle += (rival.speedMs / 0.34) * dt;

  const info = findClosestOnTrack(spline, rival.x, rival.z, track.isElevatedZelbet, rival.sampleIndex);
  rival.sampleIndex = info.sampleIndex;
  rival.y += (info.groundY - rival.y) * Math.min(1, dt * 16);

  const deltaT = info.sample.t - rival.lastT;
  if (deltaT < -0.5) rival.lap += 1;
  else if (deltaT > 0.5) rival.lap = Math.max(1, rival.lap - 1);
  rival.lastT = info.sample.t;
  rival.totalProgress = rival.lap - 1 + info.sample.t;

  if (rival.lap > track.laps) {
    rival.finished = true;
    rival.finishTimeSec = elapsedRaceSec;
  }
}
