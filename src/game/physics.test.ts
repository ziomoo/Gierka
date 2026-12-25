import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAR_CATALOG,
  CAR_ORDER,
  createEmptyBuild,
  createInitialProgress,
  DEFAULT_GIERKOWOZ_SANDBOX,
  getCompatibleEngineSwaps,
  getMaxUpgradeLevelForCar,
  getXpPerkUpgradeCost,
  MAX_DIFFICULTY,
  RACE_TRACK_IDS,
  TIRE_COMPOUND_CATALOG,
  TIRE_COMPOUND_ORDER,
  TRACK_CATALOG,
  TRACK_UNLOCK_LEVELS,
  XP_PERKS,
} from './catalog';
import { generateRoomCode, normalizeRoomSlug, normalizeSupabaseUrl } from './multiplayer';
import {
  applyStickDeadzone,
  computeGamepadMenuDirection,
  detectGamepadBrand,
  getGamepadGlyphs,
  pickSpatialCandidate,
} from './gamepad';
import { getLapRewardMultiplier, getTrackUnlockLevel, isTrackUnlockedForMode, RACE_LAP_OPTIONS } from './progress';
import { getReplayDurationSec, MAX_REPLAY_FRAMES, pushReplayFrame, sampleReplayFrame } from './replay';
import { getWeatherAtmosphere, resolveEffectiveWeather } from './weather';
import {
  computeAdjustedRaceStandings,
  computeCarStats,
  computeLiveRacePosition,
  ControlInputs,
  createAiRivals,
  createBossGierekRival,
  createInitialVehicleState,
  DRIFT_ACADEMY_DRILLS,
  evaluateDriftAcademyDrill,
  FIXED_PHYSICS_DT,
  getGearMaxSpeedMs,
  recoverVehicleToTrack,
  resolveCarToCarCollision,
  stepAiRival,
  stepVehiclePhysics,
} from './physics';
import { CAR_GAUGE_THEMES } from './gaugesConfig';
import { detectMobileTouchDevice, getMobilePerformanceProfile } from './mobileDetect';
import { GARAGE_CAR_SLOTS, selectGarageBackgroundCars } from './garageScene';
import { evaluateCompletedObjectives, extractTrackCornerMarkers } from './objectives';
import {
  computeCarRating,
  computeRatingPayoutMultiplier,
  getRatingTierInfo,
  getRivalCarPoolForDifficulty,
  MAX_CAR_RATING,
} from './rating';
import { exportEncryptedSaveCode, importEncryptedSaveCode } from './saveTransfer';
import {
  DEFAULT_GAME_SETTINGS,
  DEFAULT_KEY_BINDINGS,
  detectKeyConflicts,
  getGraphicsPresetPatch,
  normalizeSettings,
} from './settings';
import {
  applyRewardsToProgress,
  computeBossDuelReward,
  computeDriftReward,
  computeRaceReward,
  getAutoPresetForEvent,
  normalizeProgress,
} from './progress';
import {
  buildTrackSpline,
  checkFourWheelTrackBounds,
  findClosestOnTrack,
  getSurfaceForWheel,
  PARKING_BESTIA_LOT_BOUNDS,
  resolveContinuousBarrierSegmentCheck,
} from './spline';

const emptyInputs: ControlInputs = {
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  clutch: false,
  nitro: false,
  shiftUpPressed: false,
  shiftDownPressed: false,
};

test('computeCarStats applies upgrades and auto-handles Gierkowóz 10,000 HP limit in sandbox', () => {
  const progress = createInitialProgress();
  const stockBuild = createEmptyBuild('RWD');
  const stock = computeCarStats('bmw_e39', stockBuild, 'campaign', DEFAULT_GIERKOWOZ_SANDBOX, progress);

  const upgradedBuild = {
    drivetrain: 'RWD' as const,
    engineSwap: 'zelbet_w16_quad' as const,
    engineParts: {
      intake: 5,
      internals: 5,
      forcedInduction: 5,
      ecuFuel: 5,
    },
    upgrades: {
      tires: 3,
      brakes: 3,
      suspension: 3,
      dampers: 3,
      weight: 3,
      angleKit: 5,
      nitro: 5,
    },
  };
  const maxed = computeCarStats('bmw_e39', upgradedBuild, 'campaign', DEFAULT_GIERKOWOZ_SANDBOX, progress);

  assert.ok(maxed.horsepower > stock.horsepower * 3);
  assert.ok(maxed.massKg < stock.massKg);
  assert.ok(maxed.steeringLockDeg >= stock.steeringLockDeg + 20);

  const gierko = computeCarStats(
    'gierkowoz',
    stockBuild,
    'sandbox',
    { ...DEFAULT_GIERKOWOZ_SANDBOX, horsepower: 10000, gripMultiplier: 3.5 },
    progress,
  );
  assert.equal(gierko.horsepower, 10000);
  assert.equal(gierko.grip, 3.5);
});

test('Auto preset selection chooses drift on drift arenas and race on race circuits', () => {
  assert.equal(getAutoPresetForEvent('race'), 'race');
  assert.equal(getAutoPresetForEvent('drift'), 'drift');
});

test('Manual gearbox with clutch allows shifting 1..6 and R, and clutch decouples engine for revving', () => {
  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const state = createInitialVehicleState(spline, stats);

  assert.equal(state.gear, 1);

  // Shift up to 2nd gear
  stepVehiclePhysics(
    state,
    stats,
    { ...emptyInputs, shiftUpPressed: true, clutch: true },
    track,
    spline,
    'manual',
    'race',
    0.016,
    1.0,
    false,
  );
  assert.equal(state.gear, 2);

  // Shift down to 1st
  state.shiftCooldown = 0;
  stepVehiclePhysics(
    state,
    stats,
    { ...emptyInputs, shiftDownPressed: true, clutch: true },
    track,
    spline,
    'manual',
    'race',
    0.016,
    1.1,
    false,
  );
  assert.equal(state.gear, 1);

  // Hold clutch + full throttle -> RPM climbs fast without moving car forward much
  const startX = state.x;
  for (let i = 0; i < 20; i++) {
    stepVehiclePhysics(
      state,
      stats,
      { ...emptyInputs, throttle: 1, clutch: true },
      track,
      spline,
      'manual',
      'race',
      0.03,
      2 + i * 0.03,
      false,
    );
  }
  assert.ok(state.rpm > 4500, `Expected clutch-revved RPM > 4500, got ${state.rpm}`);
  assert.ok(Math.abs(state.x - startX) < 0.5, 'Car should not launch while clutch is pressed');
});

test('Per-gear rev limiter caps 1st gear speed while proper shifting accelerates smoothly to high speeds', () => {
  const track = TRACK_CATALOG.zelbet_master;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);

  // 1) Stuck in 1st gear in manual mode
  const stuck1st = createInitialVehicleState(spline, stats);
  for (let i = 0; i < 200; i++) {
    stepVehiclePhysics(
      stuck1st,
      stats,
      { ...emptyInputs, throttle: 1 },
      track,
      spline,
      'manual',
      'race',
      0.03,
      i * 0.03,
      false,
    );
  }
  const speed1stKmh = Math.hypot(stuck1st.vx, stuck1st.vz) * 3.6;
  const gear1CapKmh = getGearMaxSpeedMs(stats, 1) * 3.6;
  assert.equal(stuck1st.gear, 1);
  assert.ok(
    speed1stKmh <= gear1CapKmh + 6 && speed1stKmh < 85,
    `Expected 1st gear capped near ${gear1CapKmh.toFixed(1)} km/h, got ${speed1stKmh.toFixed(1)} km/h`,
  );

  // 2) Auto shifting through 1 -> 2 -> 3+ accelerates cleanly past 1st gear limit on the straight
  const autoCar = createInitialVehicleState(spline, stats);
  let peakAutoKmh = 0;
  for (let i = 0; i < 240; i++) {
    stepVehiclePhysics(
      autoCar,
      stats,
      { ...emptyInputs, throttle: 1 },
      track,
      spline,
      'auto',
      'race',
      0.03,
      i * 0.03,
      false,
    );
    peakAutoKmh = Math.max(peakAutoKmh, Math.hypot(autoCar.vx, autoCar.vz) * 3.6);
  }
  assert.ok(autoCar.gear >= 3, `Expected auto transmission to upshift >= 3rd gear, got ${autoCar.gear}`);
  assert.ok(
    peakAutoKmh > speed1stKmh * 1.8 && peakAutoKmh > 130,
    `Expected shifted speed >> 1st gear (${speed1stKmh.toFixed(1)}), got ${peakAutoKmh.toFixed(1)} km/h`,
  );
});

test('All 46 cars compute valid realistic stats and Veyron outperforms Fabia HTP significantly', () => {
  assert.equal(CAR_ORDER.length, 46);
  const track = TRACK_CATALOG.autostrada_a4;
  const spline = buildTrackSpline(track);

  for (const id of CAR_ORDER) {
    const def = CAR_CATALOG[id];
    const stats = computeCarStats(id, createEmptyBuild(def.defaultDrivetrain), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
    assert.ok(stats.horsepower > 0, `${id} hp > 0`);
    assert.ok(stats.maxSpeedKmh >= 20, `${id} vmax >= 20`);
    if (!stats.isElectric) {
      assert.ok(getGearMaxSpeedMs(stats, 4) > getGearMaxSpeedMs(stats, 1) * 1.8, `${id} gears scale`);
    }
  }

  const veyronStats = computeCarStats('bugatti_veyron', createEmptyBuild('AWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const fabiaStats = computeCarStats('skoda_fabia_htp', createEmptyBuild('FWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  assert.ok(veyronStats.maxSpeedKmh > 380 && veyronStats.maxSpeedKmh < 440, `Veyron V-max: ${veyronStats.maxSpeedKmh}`);
  assert.ok(fabiaStats.maxSpeedKmh > 140 && fabiaStats.maxSpeedKmh < 185, `Fabia V-max: ${fabiaStats.maxSpeedKmh}`);

  const veyron = createInitialVehicleState(spline, veyronStats);
  const fabia = createInitialVehicleState(spline, fabiaStats);
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(veyron, veyronStats, { ...emptyInputs, throttle: 1 }, track, spline, 'auto', 'race', 0.03, i * 0.03, false);
    stepVehiclePhysics(fabia, fabiaStats, { ...emptyInputs, throttle: 1 }, track, spline, 'auto', 'race', 0.03, i * 0.03, false);
  }
  const veyronKmh = Math.hypot(veyron.vx, veyron.vz) * 3.6;
  const fabiaKmh = Math.hypot(fabia.vx, fabia.vz) * 3.6;
  assert.ok(veyronKmh > fabiaKmh * 2.1, `Expected Veyron (${veyronKmh.toFixed(0)}) >> Fabia (${fabiaKmh.toFixed(0)}) at 3.6s`);
});

test('Żelbet Master detects driving off the concrete edge and adds +20s penalty instead of eliminating', () => {
  const track = TRACK_CATALOG.zelbet_master;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('betoniarka_w16', createEmptyBuild('AWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const state = createInitialVehicleState(spline, stats);

  // Move car beyond halfWidth + 2m laterally
  const s = spline.samples[0];
  state.x = s.x + s.rx * (spline.halfWidth + 4);
  state.z = s.z + s.rz * (spline.halfWidth + 4);

  const info = findClosestOnTrack(spline, state.x, state.z, track.isElevatedZelbet, state.sampleIndex);
  assert.equal(info.fellOffZelbet, true);

  // Step physics until fall drops below threshold and triggers +20s recovery (NO elimination!)
  let sawFalling = false;
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(state, stats, emptyInputs, track, spline, 'auto', 'race', 0.03, i * 0.03, false);
    if (state.fallingOff) sawFalling = true;
  }
  assert.equal(sawFalling, true, 'Car should begin falling off elevated Żelbet deck');
  assert.equal(state.eliminated, false, 'Falling off Żelbet must NOT eliminate the player');
  assert.equal(state.penaltySec, 20, 'Falling off Żelbet must add exactly +20 penalty seconds');
  assert.equal(state.recoveryCount, 1, 'Recovery count should increment once on Żelbet fall');
});

test('Drift scoring builds duration multiplier, edge multiplier, and przekładka transition bonus', () => {
  const track = TRACK_CATALOG.zelbet_track;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const state = createInitialVehicleState(spline, stats);

  // Place car near the outer edge moving fast at a slip angle
  const s = spline.samples[0];
  state.x = s.x + s.rx * (spline.halfWidth - 1.2);
  state.z = s.z + s.rz * (spline.halfWidth - 1.2);
  state.heading = Math.atan2(s.tz, s.tx) + 0.52; // ~30 deg drift angle
  state.vx = s.tx * 22;
  state.vz = s.tz * 22;

  for (let i = 0; i < 3; i++) {
    stepVehiclePhysics(
      state,
      stats,
      { ...emptyInputs, throttle: 1, steer: -0.6 },
      track,
      spline,
      'auto',
      'drift',
      0.03,
      1.0 + i * 0.03,
      false,
    );
  }

  assert.equal(state.isDrifting, true);
  assert.ok(state.currentDriftPoints > 12);
  assert.equal(state.nearEdgeActive, true);
  assert.ok(state.edgeDangerMult > 1.5, 'Edge danger multiplier should activate near Żelbet edge');

  // Switch drift angle to opposite side -> Przekładka!
  const prevDir = state.lastDriftDirection;
  const velAngle = Math.atan2(state.vz, state.vx);
  state.heading = velAngle + (prevDir < 0 ? -0.58 : 0.58);
  stepVehiclePhysics(
    state,
    stats,
    { ...emptyInputs, throttle: 1, steer: 0.6 },
    track,
    spline,
    'auto',
    'drift',
    0.03,
    1.1,
    false,
  );
  assert.equal(state.transitionCount, 1);
});

test('XP & cash reward calculations scale with level, perks, and track multiplier', () => {
  const baseProgress = createInitialProgress();
  const boostedProgress = {
    ...baseProgress,
    level: 5,
    xpPerks: {
      ...baseProgress.xpPerks,
      cash_mastery: 3,
      drift_king: 2,
      xp_accelerator: 2,
    },
  };

  const r1 = computeRaceReward('pierzchaly_ring', 1, 1, false, baseProgress);
  const r2 = computeRaceReward('zelbet_master', 5, 1, false, boostedProgress);
  assert.ok(r2.cash > r1.cash * 4);
  assert.ok(r2.xp > r1.xp * 4);

  const d1 = computeDriftReward('parking_bestia_home', 10000, false, baseProgress);
  const d2 = computeDriftReward('zelbet_track', 10000, false, boostedProgress);
  assert.ok(d1.cash >= 1000 && d1.cash <= 1300, `Expected balanced base drift payout ~1100 PLN, got ${d1.cash}`);
  assert.ok(d2.cash > d1.cash * 2.5);

  const { next, leveledUp } = applyRewardsToProgress(baseProgress, 5000, 1000);
  assert.equal(leveledUp, true);
  assert.ok(next.level >= 2);
  assert.ok(next.skillPoints > baseProgress.skillPoints);
  assert.equal(CAR_CATALOG.betoniarka_w16.baseHp, 2500);
  assert.equal(CAR_CATALOG.betoniarka_w16.baseTorqueNm, 4000);
});

test('Pure clutch-kicking in RWD initiates drift without handbrake and strict 0.55s przekladka drops late combos', () => {
  const track = TRACK_CATALOG.parking_galeria;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('toyota_gt86', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const state = createInitialVehicleState(spline, stats);

  // Get rolling straight at ~48 km/h
  const s = spline.samples[0];
  state.heading = Math.atan2(s.tz, s.tx);
  state.vx = s.tx * 13.5;
  state.vz = s.tz * 13.5;
  state.gear = 2;

  // Hold clutch + full throttle to spike RPM & clutchSlip, then dump clutch with slight steer (no handbrake!)
  for (let i = 0; i < 14; i++) {
    stepVehiclePhysics(
      state,
      stats,
      { ...emptyInputs, throttle: 1, clutch: true, steer: 0.35 },
      track,
      spline,
      'manual',
      'drift',
      0.025,
      1.0 + i * 0.025,
      false,
    );
  }
  assert.ok(state.clutchSlip > 0.35, `Expected clutchSlip built up during clutch rev, got ${state.clutchSlip}`);

  for (let i = 0; i < 18; i++) {
    stepVehiclePhysics(
      state,
      stats,
      { ...emptyInputs, throttle: 1, clutch: false, steer: 0.65 },
      track,
      spline,
      'manual',
      'drift',
      0.025,
      1.4 + i * 0.025,
      false,
    );
  }
  assert.equal(state.isDrifting, true, 'Clutch-kick + throttle & steer should initiate RWD drift without handbrake');

  // Straightening out for > 0.65s must bank & reset active drift combo (tight 0.55s przekladka window)
  const velAngle = Math.atan2(state.vz, state.vx);
  state.heading = velAngle;
  for (let i = 0; i < 24; i++) {
    state.heading = Math.atan2(state.vz, state.vx);
    stepVehiclePhysics(
      state,
      stats,
      { ...emptyInputs, throttle: 0.4, steer: 0 },
      track,
      spline,
      'manual',
      'drift',
      0.03,
      2.0 + i * 0.03,
      false,
    );
  }
  assert.equal(state.currentDriftPoints, 0, 'Combo should bank & reset after straightening beyond 0.55s');
  assert.ok(state.totalDriftPoints > 0, 'Banked drift points should be saved in totalDriftPoints');
});

test('All 15 tracks (11 race circuits + 3 drift arenas + Drift Academy) build valid closed splines', () => {
  const tracks = Object.values(TRACK_CATALOG);
  assert.equal(tracks.length, 15);
  for (const t of tracks) {
    const sp = buildTrackSpline(t, 12);
    assert.ok(sp.samples.length > 50, `${t.id} should have sufficient spline samples`);
    assert.ok(Number.isFinite(sp.totalLength) && sp.totalLength > 300, `${t.id} length should be valid`);
  }
});

test('Selectable engine swaps clamp part levels per engine tier and scale power accurately', () => {
  const stockBuild = createEmptyBuild('RWD');
  const stockClamped = computeCarStats(
    'polonez',
    {
      ...stockBuild,
      engineSwap: 'stock',
      engineParts: { intake: 5, internals: 5, forcedInduction: 5, ecuFuel: 5 },
    },
    'campaign',
    DEFAULT_GIERKOWOZ_SANDBOX,
  );
  // Stock engine caps part level at 2 even if 5 is passed
  const stockAt2 = computeCarStats(
    'polonez',
    {
      ...stockBuild,
      engineSwap: 'stock',
      engineParts: { intake: 2, internals: 2, forcedInduction: 2, ecuFuel: 2 },
    },
    'campaign',
    DEFAULT_GIERKOWOZ_SANDBOX,
  );
  assert.equal(stockClamped.horsepower, stockAt2.horsepower);

  const jzStats = computeCarStats(
    'polonez',
    {
      ...stockBuild,
      engineSwap: 'toyota_2jz_gte',
      engineParts: { intake: 4, internals: 4, forcedInduction: 4, ecuFuel: 4 },
    },
    'campaign',
    DEFAULT_GIERKOWOZ_SANDBOX,
  );
  assert.ok(jzStats.horsepower > stockAt2.horsepower * 3, '2JZ-GTE at Lv4 should dramatically outperform Stock');
});

test('Boss Edward Gierek 1v1 rival spawns Gierkowóz and duel rewards scale cleanly', () => {
  const spline = buildTrackSpline(TRACK_CATALOG.nowa_huta_loop, 12);
  const boss = createBossGierekRival(spline);
  assert.equal(boss.carId, 'gierkowoz');
  assert.match(boss.name, /Edward Gierek/);
  assert.ok(boss.basePaceMs >= 50);

  const progress = createInitialProgress();
  const firstWin = computeBossDuelReward(true, true, progress);
  const repeatWin = computeBossDuelReward(true, false, progress);
  const loss = computeBossDuelReward(false, false, progress);
  assert.ok(firstWin.cash > repeatWin.cash);
  assert.ok(repeatWin.cash > loss.cash * 5);
});

test('Pacejka combined-slip friction circle causes RWD power-oversteer vs FWD cornering balance', () => {
  const track = TRACK_CATALOG.parking_galeria;
  const spline = buildTrackSpline(track);
  const rwdStats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const fwdStats = computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);

  const s = spline.samples[0];
  const rwd = createInitialVehicleState(spline, rwdStats);
  const fwd = createInitialVehicleState(spline, fwdStats);
  for (const car of [rwd, fwd]) {
    car.heading = Math.atan2(s.tz, s.tx);
    car.vx = s.tx * 15.5;
    car.vz = s.tz * 15.5;
    car.gear = 2;
  }

  for (let i = 0; i < 28; i++) {
    stepVehiclePhysics(rwd, rwdStats, { ...emptyInputs, throttle: 1, steer: 0.72 }, track, spline, 'auto', 'drift', 0.025, 1 + i * 0.025, false);
    stepVehiclePhysics(fwd, fwdStats, { ...emptyInputs, throttle: 1, steer: 0.72 }, track, spline, 'auto', 'drift', 0.025, 1 + i * 0.025, false);
  }

  const slipAngleDeg = (st: typeof rwd) => {
    const f = st.vx * Math.cos(st.heading) + st.vz * Math.sin(st.heading);
    const l = -st.vx * Math.sin(st.heading) + st.vz * Math.cos(st.heading);
    return Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI);
  };

  const rwdSlip = slipAngleDeg(rwd);
  const fwdSlip = slipAngleDeg(fwd);
  assert.ok(rwdSlip > 12, `Expected RWD throttle turn-in to induce drift slip >= 12°, got ${rwdSlip.toFixed(1)}°`);
  assert.ok(rwdSlip > fwdSlip * 1.6, `Expected RWD slip (${rwdSlip.toFixed(1)}°) >> FWD slip (${fwdSlip.toFixed(1)}°)`);
});

test('Dynamic longitudinal weight transfer on trail-braking sharpens front turn-in yaw rate', () => {
  const track = TRACK_CATALOG.nurburgring;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('toyota_gt86', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const s = spline.samples[0];

  const coast = createInitialVehicleState(spline, stats);
  const trailBrake = createInitialVehicleState(spline, stats);
  for (const car of [coast, trailBrake]) {
    car.heading = Math.atan2(s.tz, s.tx);
    car.vx = s.tx * 21;
    car.vz = s.tz * 21;
    car.gear = 3;
  }

  for (let i = 0; i < 16; i++) {
    stepVehiclePhysics(coast, stats, { ...emptyInputs, throttle: 0, brake: 0, steer: 0.65 }, track, spline, 'auto', 'race', 0.025, 1 + i * 0.025, false);
    stepVehiclePhysics(trailBrake, stats, { ...emptyInputs, throttle: 0, brake: 0.35, steer: 0.65 }, track, spline, 'auto', 'race', 0.025, 1 + i * 0.025, false);
  }

  assert.ok(
    trailBrake.longAccelSmooth < -2.5,
    `Expected negative deceleration under trail-braking, got ${trailBrake.longAccelSmooth.toFixed(2)} m/s²`,
  );
  const slipDeg = (st: typeof coast) => {
    const f = st.vx * Math.cos(st.heading) + st.vz * Math.sin(st.heading);
    const l = -st.vx * Math.sin(st.heading) + st.vz * Math.cos(st.heading);
    return Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI);
  };
  assert.ok(
    slipDeg(trailBrake) > slipDeg(coast),
    `Expected trail-braking slip rotation (${slipDeg(trailBrake).toFixed(2)}°) > coasting (${slipDeg(coast).toFixed(2)}°)`,
  );
});

test('Dry asphalt race grip holds planted cornering without ice spinouts and dampens straightaway yaw', () => {
  const track = TRACK_CATALOG.nurburgring;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const s = spline.samples[0];
  const car = createInitialVehicleState(spline, stats);
  car.heading = Math.atan2(s.tz, s.tx);
  car.vx = s.tx * 25;
  car.vz = s.tz * 25;
  car.gear = 3;

  for (let i = 0; i < 30; i++) {
    stepVehiclePhysics(
      car,
      stats,
      { ...emptyInputs, throttle: 0.7, steer: 0.35 },
      track,
      spline,
      'auto',
      'race',
      0.025,
      1 + i * 0.025,
      false,
    );
  }

  const f = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading);
  const l = -car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading);
  const slipDeg = Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI);
  assert.ok(slipDeg < 14, `Expected dry-asphalt race cornering to remain planted (< 14° slip), got ${slipDeg.toFixed(1)}°`);

  // Release steering and confirm straightaway damping settles lateral drift cleanly
  for (let i = 0; i < 20; i++) {
    stepVehiclePhysics(
      car,
      stats,
      { ...emptyInputs, throttle: 0.6, steer: 0 },
      track,
      spline,
      'auto',
      'race',
      0.025,
      2 + i * 0.025,
      false,
    );
  }
  assert.ok(Math.abs(car.angularVel) < 0.25, `Expected straightaway yaw rate to settle < 0.25 rad/s, got ${car.angularVel.toFixed(2)}`);
});

test('Off-track driving triggers 66% speed penalty on ground tracks', () => {
  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const s = spline.samples[0];
  const car = createInitialVehicleState(spline, stats);
  const halfWidth = track.roadWidth / 2;

  // Drive with all 4 wheels beyond the curb (+1.5m+) on the off-track shoulder inside the guardrail (+2.6m)
  car.heading = Math.atan2(s.tz, s.tx);
  car.x = s.x + s.rx * (halfWidth + 2.05);
  car.z = s.z + s.rz * (halfWidth + 2.05);
  car.vx = s.tx * (stats.maxSpeedKmh / 3.6) * 0.9;
  car.vz = s.tz * (stats.maxSpeedKmh / 3.6) * 0.9;
  car.gear = 4;

  let sawPenalty = false;
  for (let i = 0; i < 160; i++) {
    stepVehiclePhysics(
      car,
      stats,
      { ...emptyInputs, throttle: 1, steer: 0 },
      track,
      spline,
      'auto',
      'race',
      0.025,
      1 + i * 0.025,
      false,
    );
    if (car.offTrackPenalty) sawPenalty = true;
  }

  assert.equal(sawPenalty, true, 'Driving off road should activate offTrackPenalty');
  const speedKmh = Math.hypot(car.vx, car.vz) * 3.6;
  const expectedMaxAllowedKmh = stats.maxSpeedKmh * 0.38;
  assert.ok(
    speedKmh <= expectedMaxAllowedKmh,
    `Expected off-track speed <= ${expectedMaxAllowedKmh.toFixed(1)} km/h (~66% slowdown), got ${speedKmh.toFixed(1)} km/h`,
  );
});

test('Trackside barriers hold gentle scrapes and shatter under heavy perpendicular impacts', () => {
  const track = TRACK_CATALOG.katowice_spodek;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const s = spline.samples[20];
  const halfWidth = track.roadWidth / 2;

  // Gentle outward scrape should be blocked by barrier without shattering
  const gentleCar = createInitialVehicleState(spline, stats);
  gentleCar.x = s.x + s.rx * (halfWidth + 2.55);
  gentleCar.z = s.z + s.rz * (halfWidth + 2.55);
  gentleCar.heading = Math.atan2(s.tz, s.tx);
  gentleCar.vx = s.rx * 7 + s.tx * 10;
  gentleCar.vz = s.rz * 7 + s.tz * 10;

  const gentleStep = stepVehiclePhysics(
    gentleCar,
    stats,
    { ...emptyInputs, throttle: 0.2 },
    track,
    spline,
    'auto',
    'race',
    0.025,
    1,
    false,
  );
  assert.equal(gentleStep.brokenBarriers.length, 0);
  assert.equal(gentleCar.brokenBarriers.size, 0);

  // Heavy perpendicular impact should break barriers open
  const crashCar = createInitialVehicleState(spline, stats);
  crashCar.x = s.x + s.rx * (halfWidth + 2.75);
  crashCar.z = s.z + s.rz * (halfWidth + 2.75);
  crashCar.heading = Math.atan2(s.rz, s.rx);
  crashCar.vx = s.rx * 30;
  crashCar.vz = s.rz * 30;

  const crashStep = stepVehiclePhysics(
    crashCar,
    stats,
    { ...emptyInputs, throttle: 1 },
    track,
    spline,
    'auto',
    'race',
    0.025,
    2,
    false,
  );
  assert.ok(crashStep.brokenBarriers.length >= 1, 'Heavy barrier impact should shatter barrier segments');
  assert.ok(crashCar.brokenBarriers.size >= 1, 'Broken barrier state should persist in vehicle simulation');
});

test('All race tracks support 8 difficulty levels and all 46 vehicles have bespoke gauge themes', () => {
  assert.equal(MAX_DIFFICULTY, 8);
  const raceTracks = Object.values(TRACK_CATALOG).filter((t) => t.eventType === 'race');
  assert.equal(raceTracks.length, 11);
  for (const t of raceTracks) {
    assert.equal(t.difficultyLabels.length, 8, `${t.id} should define 8 difficulty labels`);
  }

  const sp = buildTrackSpline(TRACK_CATALOG.nurburgring, 12);
  const rivalsLv1 = createAiRivals(sp, 1, ['Janusz', 'Seba', 'Mati'], ['bmw_e39', 'passat_b5', 'golf_5_gti']);
  const rivalsLv8 = createAiRivals(sp, 8, ['Janusz', 'Seba', 'Mati'], ['bmw_e39', 'passat_b5', 'golf_5_gti']);
  assert.equal(rivalsLv8.length, 7);
  assert.ok(rivalsLv8[0].basePaceMs > rivalsLv1[0].basePaceMs + 25);

  assert.equal(CAR_ORDER.length, 46);
  const seenBrands = new Set<string>();
  for (const carId of CAR_ORDER) {
    const theme = CAR_GAUGE_THEMES[carId];
    assert.ok(theme, `Missing gauge theme for ${carId}`);
    assert.ok(theme.clusterTitle.length > 3);
    assert.ok(theme.baseSpeedScale >= 35, `${carId} speed scale should be valid (incl. tractors)`);
    assert.ok(theme.maxTachThousands >= 2.5, `${carId} tach scale should be valid (incl. tractors/EV)`);
    seenBrands.add(theme.clusterTitle);
  }
  assert.equal(seenBrands.size, 46, 'Every car should have a unique OEM cluster theme');
});

test('detectMobileTouchDevice returns false on desktop PCs and true on phones/tablets', () => {
  // Desktop Chrome / Firefox / Windows laptop with mouse
  assert.equal(
    detectMobileTouchDevice({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
      hasOntouchstart: false,
      hasCoarsePointer: false,
      hasAnyCoarsePointer: false,
      hasHoverNone: false,
    }),
    false,
  );

  // Desktop Windows touchscreen laptop using mouse (pointer: fine, has any-pointer: coarse)
  assert.equal(
    detectMobileTouchDevice({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      maxTouchPoints: 10,
      hasOntouchstart: true,
      hasCoarsePointer: false,
      hasAnyCoarsePointer: true,
      hasHoverNone: false,
    }),
    false,
  );

  // Android smartphone
  assert.equal(
    detectMobileTouchDevice({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
      hasOntouchstart: true,
      hasCoarsePointer: true,
      hasAnyCoarsePointer: true,
      hasHoverNone: true,
    }),
    true,
  );

  // iPhone / iOS Safari
  assert.equal(
    detectMobileTouchDevice({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      hasOntouchstart: true,
      hasCoarsePointer: true,
      hasAnyCoarsePointer: true,
      hasHoverNone: true,
    }),
    true,
  );

  // iPadOS Safari (reports Macintosh UA but coarse pointer + touch)
  assert.equal(
    detectMobileTouchDevice({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15',
      maxTouchPoints: 5,
      hasOntouchstart: true,
      hasCoarsePointer: true,
      hasAnyCoarsePointer: true,
      hasHoverNone: true,
    }),
    true,
  );
});

test('Four-wheel curb legality, 4-wheel off-track trigger, and continuous non-protruding barrier segments across all 12 tracks', () => {
  for (const track of Object.values(TRACK_CATALOG)) {
    const spline = buildTrackSpline(track, 12);
    const minBarrierLateral = spline.halfWidth + 0.85;
    // Every rail vertex stays strictly outside the road surface (never protrudes onto the asphalt)
    for (let i = 0; i < spline.samples.length; i++) {
      const s = spline.samples[i];
      for (const railPt of [spline.leftRail[i], spline.rightRail[i]]) {
        const dx = railPt.x - s.x;
        const dz = railPt.z - s.z;
        const absLat = Math.abs(dx * s.rx + dz * s.rz);
        assert.ok(
          absLat >= minBarrierLateral,
          `${track.id} barrier sample ${i} protrudes inside road corridor (${absLat.toFixed(2)} < ${minBarrierLateral.toFixed(2)})`,
        );
      }
    }
    // Adjacent barrier segments join continuously with zero gaps (end of seg i === start of seg i+1)
    for (const side of [-1, 1] as const) {
      for (let segIdx = 0; segIdx < spline.barrierSegmentCount; segIdx++) {
        const nextIdx = (segIdx + 1) % spline.barrierSegmentCount;
        const a = spline.barrierSegments[segIdx * 2 + (side > 0 ? 1 : 0)];
        const b = spline.barrierSegments[nextIdx * 2 + (side > 0 ? 1 : 0)];
        const jointGap = Math.hypot(a.bx - b.ax, a.bz - b.az);
        assert.ok(jointGap < 0.05, `${track.id} side=${side} barrier gap at seg ${segIdx}: ${jointGap}`);
      }
    }
    // Verify resolveContinuousBarrierSegmentCheck returns finite outward normal & closest point
    const s0 = spline.samples[0];
    const railOffset = track.eventType === 'drift' ? 7.5 : 2.6;
    const check = resolveContinuousBarrierSegmentCheck(
      spline,
      s0.x + s0.rx * (spline.halfWidth + railOffset - 0.1),
      s0.z + s0.rz * (spline.halfWidth + railOffset - 0.1),
      0,
      1,
    );
    assert.ok(Number.isFinite(check.railDist) && check.railDist < 1.5);
  }

  // Verify straddling curb is legal (allWheelsOffTrack=false), while all 4 wheels past curb is off-track
  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track);
  const s = spline.samples[0];
  const heading = Math.atan2(s.tz, s.tx);
  const legalCurb = checkFourWheelTrackBounds(
    track,
    spline,
    s.x + s.rx * spline.halfWidth,
    s.z + s.rz * spline.halfWidth,
    heading,
    2.8,
    1.85,
    0,
  );
  assert.equal(legalCurb.allWheelsOffTrack, false, 'Straddling the curb with 2 wheels inside should not trigger off-track');

  const outsideAll4 = checkFourWheelTrackBounds(
    track,
    spline,
    s.x + s.rx * (spline.halfWidth + 2.1),
    s.z + s.rz * (spline.halfWidth + 2.1),
    heading,
    2.8,
    1.85,
    0,
  );
  assert.equal(outsideAll4.allWheelsOffTrack, true, 'All 4 wheels outside curb should detect off-track');
});

test('Sequential 8-sector anti-cut checkpoints block skipped-checkpoint lap increment', () => {
  const track = TRACK_CATALOG.katowice_spodek;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const state = createInitialVehicleState(spline, stats);

  // Player jumps straight from start (t ~ 0.02) backward across start/finish to t ~ 0.96 -> curT wraps or cuts back
  const startSample = spline.samples[Math.floor(spline.samples.length * 0.96)];
  state.lastT = 0.96;
  state.sectorsCleared = [true, false, false, false, false, false, false, false];
  state.x = spline.samples[2].x;
  state.z = spline.samples[2].z;
  state.vx = startSample.tx * 15;
  state.vz = startSample.tz * 15;

  stepVehiclePhysics(state, stats, emptyInputs, track, spline, 'auto', 'race', 0.025, 12.0, false);
  assert.equal(state.lap, 1, 'Crossing start/finish without clearing >= 6 sequential sectors must NOT increment lap');
  assert.equal(state.cutWarning, true, 'Cut warning must activate when checkpoints are bypassed');
});

test('Wróć na tor resets safely to checkpoint with +5s penalty and decides penalty-adjusted standings against Boss Gierek', () => {
  const track = TRACK_CATALOG.nowa_huta_loop;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const state = createInitialVehicleState(spline, stats);
  const cpIdx = Math.floor(spline.samples.length * 0.5);
  state.lastSafeCheckpointIdx = cpIdx;
  state.vx = 35;
  state.vz = -18;
  state.angularVel = 4.2;

  recoverVehicleToTrack(state, stats, track, spline, true);
  assert.equal(state.vx, 0);
  assert.equal(state.vz, 0);
  assert.equal(state.angularVel, 0);
  assert.equal(state.recoveryCount, 1);
  assert.equal(state.penaltySec, 5);
  assert.equal(state.sampleIndex, cpIdx);

  // Even if player crossed the physical finish line 2s before Boss Gierek, a +5s penalty flips final standings!
  state.finished = true;
  state.finishTimeSec = 100.0;
  const boss = createBossGierekRival(spline);
  boss.finished = true;
  boss.finishTimeSec = 102.0;

  const standings = computeAdjustedRaceStandings(state, [boss], track, spline, 102.0);
  assert.equal(standings.playerAdjustedTimeSec, 105.0);
  assert.equal(standings.finalPosition, 2);
  assert.equal(standings.beatBoss, false, 'Boss crossing at 102s beats player at 100s + 5s penalty = 105s');
});

test('Barka 6x6 amphibious vehicle floats and accelerates on Hel sea water without drowning', () => {
  const barkaDef = CAR_CATALOG.barka_6x6;
  assert.equal(barkaDef.wheelCount, 6);
  assert.equal(barkaDef.isBoat, true);

  const track = TRACK_CATALOG.hel_lagoon;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('barka_6x6', createEmptyBuild('AWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const barka = createInitialVehicleState(spline, stats);

  // Place Barka deep into Baltic sea water off the Hel causeway (absLateral > halfWidth + 13.5)
  const s = spline.samples[20];
  barka.x = s.x + s.rx * (spline.halfWidth + 18);
  barka.z = s.z + s.rz * (spline.halfWidth + 18);
  barka.heading = Math.atan2(s.tz, s.tx);

  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(barka, stats, { ...emptyInputs, throttle: 1 }, track, spline, 'auto', 'race', 0.03, 1 + i * 0.03, false);
  }
  assert.equal(barka.inWater, true);
  assert.equal(barka.eliminated, false);
  const boatSpeedKmh = Math.hypot(barka.vx, barka.vz) * 3.6;
  assert.ok(boatSpeedKmh > 30, `Expected Barka 6x6 to propel smoothly on water (> 30 km/h), got ${boatSpeedKmh.toFixed(1)} km/h`);
});

test('Fixed-timestep 1/120 Hz vs 1/60 Hz produces consistent FPS-independent acceleration', () => {
  assert.equal(FIXED_PHYSICS_DT, 1 / 120);
  const track = TRACK_CATALOG.autostrada_a4;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('toyota_gt86', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);

  const car120 = createInitialVehicleState(spline, stats);
  const car60 = createInitialVehicleState(spline, stats);

  for (let i = 0; i < 240; i++) {
    stepVehiclePhysics(car120, stats, { ...emptyInputs, throttle: 1 }, track, spline, 'auto', 'race', 1 / 120, i / 120, false);
  }
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(car60, stats, { ...emptyInputs, throttle: 1 }, track, spline, 'auto', 'race', 1 / 60, i / 60, false);
  }

  const speed120 = Math.hypot(car120.vx, car120.vz) * 3.6;
  const speed60 = Math.hypot(car60.vx, car60.vz) * 3.6;
  assert.ok(
    Math.abs(speed120 - speed60) < 4.5,
    `Expected timestep-independent acceleration within 4.5 km/h (120Hz=${speed120.toFixed(2)}, 60Hz=${speed60.toFixed(2)})`,
  );
});

test('Drift Academy exposes 4 drills and completes slide initiation drill under controlled drift', () => {
  assert.equal(DRIFT_ACADEMY_DRILLS.length, 4);
  const track = TRACK_CATALOG.drift_academy;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const state = createInitialVehicleState(spline, stats);
  const s = spline.samples[0];

  state.heading = Math.atan2(s.tz, s.tx) + 0.45;
  state.vx = s.tx * 15; // ~54 km/h
  state.vz = s.tz * 15;

  let drillRes = evaluateDriftAcademyDrill(state, emptyInputs, 'slide_init', 0.016);
  for (let i = 0; i < 60; i++) {
    drillRes = evaluateDriftAcademyDrill(state, { ...emptyInputs, throttle: 0.7, steer: 0.4 }, 'slide_init', 0.025);
  }
  assert.equal(drillRes.completed, true);
  assert.equal(drillRes.progressPct, 100);
});

test('Settings key conflict detection & AES-GCM save transfer round-trip + wrong-password guard', async () => {
  const noConflict = detectKeyConflicts(DEFAULT_KEY_BINDINGS);
  assert.equal(noConflict.hasConflicts, false);

  const conflictResult = detectKeyConflicts({
    ...DEFAULT_KEY_BINDINGS,
    recover: DEFAULT_KEY_BINDINGS.throttle,
  });
  assert.equal(conflictResult.hasConflicts, true);
  assert.ok(conflictResult.conflictingActions.has('recover'));
  assert.ok(conflictResult.conflictingActions.has('throttle'));

  const initial = createInitialProgress();
  const customProgress = normalizeProgress({
    ...initial,
    cash: 98765,
    xp: 4321,
    ownedCars: [...initial.ownedCars, 'barka_6x6', 'husar_x'],
  });

  const code = await exportEncryptedSaveCode(customProgress, 'Zelbet1234');
  assert.ok(code.startsWith('ZR2:'));
  assert.ok(code.length >= 250, `Expected encrypted save code >= 250 chars, got ${code.length}`);

  // Wrong password must fail safely without mutating fallback save
  const badAttempt = await importEncryptedSaveCode(code, 'ZleHaslo99', initial, normalizeProgress);
  assert.equal(badAttempt.ok, false);

  // Correct password must restore exact progress
  const okAttempt = await importEncryptedSaveCode(code, 'Zelbet1234', initial, normalizeProgress);
  assert.equal(okAttempt.ok, true);
  if (okAttempt.ok) {
    assert.equal(okAttempt.progress.cash, 98765);
    assert.equal(okAttempt.progress.xp, 4321);
    assert.ok(okAttempt.progress.ownedCars.includes('barka_6x6'));
    assert.ok(okAttempt.progress.ownedCars.includes('husar_x'));
  }
});

test('Full-throttle steering on race preset stays planted and turns accurately both left and right', () => {
  const flatTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 200,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 400, y: 0, z: 0 },
      { x: 800, y: 0, z: 0 },
      { x: 800, y: 0, z: 400 },
      { x: 400, y: 0, z: 400 },
      { x: 0, y: 0, z: 400 },
    ],
  };
  const spline = buildTrackSpline(flatTrack);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);

  for (const speedKmh of [100, 160]) {
    for (const steerDir of [-1, 1] as const) {
      const car = createInitialVehicleState(spline, stats);
      const startHeading = car.heading;
      const vMs = speedKmh / 3.6;
      car.vx = Math.cos(car.heading) * vMs;
      car.vz = Math.sin(car.heading) * vMs;
      car.gear = speedKmh >= 140 ? 4 : 3;

      let peakSlipDeg = 0;
      for (let i = 0; i < Math.round(2.0 / FIXED_PHYSICS_DT); i++) {
        stepVehiclePhysics(
          car,
          stats,
          { ...emptyInputs, throttle: 1, steer: steerDir },
          flatTrack,
          spline,
          'auto',
          'race',
          FIXED_PHYSICS_DT,
          i * FIXED_PHYSICS_DT,
          false,
        );
        const f = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading);
        const l = -car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading);
        peakSlipDeg = Math.max(peakSlipDeg, Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI));
      }

      const dH = car.heading - startHeading;
      assert.ok(steerDir > 0 ? dH > 0.25 : dH < -0.25, `steer=${steerDir} at ${speedKmh} km/h should turn clearly, dH=${dH.toFixed(3)}`);
      assert.ok(peakSlipDeg < 12, `Race cornering at ${speedKmh} km/h must stay planted (<12° slip), got ${peakSlipDeg.toFixed(1)}°`);
    }
  }
});

test('Panic braking while steering stays stable without auto-reverse, and standstill reverse shifts cleanly', () => {
  const flatTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 200,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 400, y: 0, z: 0 },
      { x: 800, y: 0, z: 0 },
      { x: 800, y: 0, z: 400 },
      { x: 400, y: 0, z: 400 },
      { x: 0, y: 0, z: 400 },
    ],
  };
  const spline = buildTrackSpline(flatTrack);
  const gtiStats = computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const car = createInitialVehicleState(spline, gtiStats);
  const vMs = 150 / 3.6;
  car.vx = Math.cos(car.heading) * vMs;
  car.vz = Math.sin(car.heading) * vMs;
  car.gear = 4;

  let peakSlipDeg = 0;
  let everReversedAtSpeed = false;
  for (let i = 0; i < Math.round(2.0 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(
      car,
      gtiStats,
      { ...emptyInputs, brake: 1, steer: 0.7 },
      flatTrack,
      spline,
      'auto',
      'race',
      FIXED_PHYSICS_DT,
      i * FIXED_PHYSICS_DT,
      false,
    );
    const spd = Math.hypot(car.vx, car.vz) * 3.6;
    if (spd > 20 && car.gear === -1) everReversedAtSpeed = true;
    const f = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading);
    const l = -car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading);
    peakSlipDeg = Math.max(peakSlipDeg, Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI));
  }
  assert.equal(everReversedAtSpeed, false, 'Auto gearbox must never engage reverse while braking at speed');
  assert.ok(peakSlipDeg < 26, `Panic braking + steer must not spin out (<26°), got ${peakSlipDeg.toFixed(1)}°`);

  // From standstill, holding brake engages reverse and throttle returns to 1st
  const revCar = createInitialVehicleState(spline, gtiStats);
  for (let i = 0; i < Math.round(1.0 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(revCar, gtiStats, { ...emptyInputs, brake: 1 }, flatTrack, spline, 'auto', 'race', FIXED_PHYSICS_DT, i * FIXED_PHYSICS_DT, false);
  }
  assert.equal(revCar.gear, -1);
  assert.ok(Math.hypot(revCar.vx, revCar.vz) * 3.6 > 10, 'Holding brake from standstill should reverse smoothly');
  for (let i = 0; i < Math.round(1.5 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(revCar, gtiStats, { ...emptyInputs, throttle: 1 }, flatTrack, spline, 'auto', 'race', FIXED_PHYSICS_DT, 1 + i * FIXED_PHYSICS_DT, false);
  }
  assert.ok(revCar.gear >= 1, 'Pressing throttle from reverse should shift back to forward gear');
});

test('Sandbox Gierkowóz 10,000 HP with 3.5x grip stays numerically stable during high-speed cornering', () => {
  const flatTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 260,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 500, y: 0, z: 0 },
      { x: 1000, y: 0, z: 0 },
      { x: 1000, y: 0, z: 500 },
      { x: 500, y: 0, z: 500 },
      { x: 0, y: 0, z: 500 },
    ],
  };
  const spline = buildTrackSpline(flatTrack);
  const stats = computeCarStats('gierkowoz', createEmptyBuild('RWD'), 'sandbox', {
    ...DEFAULT_GIERKOWOZ_SANDBOX,
    horsepower: 10000,
    torqueNm: 15000,
    gripMultiplier: 3.5,
  });
  const car = createInitialVehicleState(spline, stats);
  car.vx = Math.cos(car.heading) * (200 / 3.6);
  car.vz = Math.sin(car.heading) * (200 / 3.6);
  car.gear = 3;

  for (let i = 0; i < Math.round(2.0 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(car, stats, { ...emptyInputs, throttle: 0.6, steer: 1 }, flatTrack, spline, 'auto', 'race', FIXED_PHYSICS_DT, i * FIXED_PHYSICS_DT, false);
    assert.ok(Number.isFinite(car.vx) && Number.isFinite(car.vz) && Number.isFinite(car.angularVel));
  }
  const f = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading);
  const l = -car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading);
  const slipDeg = Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI);
  assert.ok(slipDeg < 12, `High-grip 10k HP Gierkowóz should stay planted (<12° slip), got ${slipDeg.toFixed(1)}°`);
});

test('RWD drift initiates with handbrake, holds cleanly on countersteer, and straightens on release', () => {
  const flatTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 200,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 400, y: 0, z: 0 },
      { x: 800, y: 0, z: 0 },
      { x: 800, y: 0, z: 400 },
      { x: 400, y: 0, z: 400 },
      { x: 0, y: 0, z: 400 },
    ],
  };
  const spline = buildTrackSpline(flatTrack);
  const stats = computeCarStats('toyota_gt86', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const car = createInitialVehicleState(spline, stats);
  car.vx = Math.cos(car.heading) * (68 / 3.6);
  car.vz = Math.sin(car.heading) * (68 / 3.6);
  car.gear = 2;

  // 1) Initiate + hold with countersteer
  let maxHeldSlip = 0;
  for (let i = 0; i < Math.round(2.4 / FIXED_PHYSICS_DT); i++) {
    const t = i * FIXED_PHYSICS_DT;
    stepVehiclePhysics(
      car,
      stats,
      { ...emptyInputs, throttle: 0.85, steer: t < 0.9 ? 0.85 : -0.5 },
      flatTrack,
      spline,
      'auto',
      'drift',
      FIXED_PHYSICS_DT,
      t,
      false,
    );
    if (t >= 1.1 && t <= 2.3) {
      const f = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading);
      const l = -car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading);
      maxHeldSlip = Math.max(maxHeldSlip, Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI));
    }
  }
  assert.ok(maxHeldSlip >= 22 && maxHeldSlip <= 68, `Expected controllable held drift angle 22°-68°, got ${maxHeldSlip.toFixed(1)}°`);

  // 2) Release steering + gentle throttle must straighten out cleanly
  for (let i = 0; i < Math.round(1.8 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(
      car,
      stats,
      { ...emptyInputs, throttle: 0.5, steer: 0 },
      flatTrack,
      spline,
      'auto',
      'drift',
      FIXED_PHYSICS_DT,
      2.4 + i * FIXED_PHYSICS_DT,
      false,
    );
  }
  const f = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading);
  const l = -car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading);
  const endSlipDeg = Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI);
  assert.ok(endSlipDeg < 6, `Expected drift exit to straighten (<6°), got ${endSlipDeg.toFixed(1)}°`);
  assert.ok(Math.abs(car.angularVel) < 0.2, `Expected angularVel settled (<0.2), got ${car.angularVel.toFixed(2)}`);
});

test('Unbroken race barrier prevents tunneling and fender clipping past the visible rail face', () => {
  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track, 16);
  const stats = computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'campaign', DEFAULT_GIERKOWOZ_SANDBOX);
  const car = createInitialVehicleState(spline, stats, 10, 0);
  const s = spline.samples[10];

  // Place car past the old +2.4m tunnel hole while sliding gently outward (below shatter threshold)
  const farOutOffset = spline.halfWidth + 5.8;
  car.x = s.x + s.rx * farOutOffset;
  car.z = s.z + s.rz * farOutOffset;
  car.vx = s.rx * 6.0;
  car.vz = s.rz * 6.0;

  stepVehiclePhysics(car, stats, emptyInputs, track, spline, 'auto', 'race', FIXED_PHYSICS_DT, 0.5, false);

  const infoAfter = findClosestOnTrack(spline, car.x, car.z, false, car.sampleIndex);
  const seg = resolveContinuousBarrierSegmentCheck(spline, car.x, car.z, infoAfter.sampleIndex, 1);
  const signedOutDist = (car.x - seg.closestX) * seg.nx + (car.z - seg.closestZ) * seg.nz;
  assert.ok(
    signedOutDist < -0.9,
    `Expected unbroken barrier to clamp car body inside visible rail face, got signedOutDist=${signedOutDist.toFixed(2)}m`,
  );
  assert.equal(car.brokenBarriers.size, 0, 'Gentle push must not shatter the barrier');
});

test('Drift arena enforces continuous segment-exact collision against visible concrete Jersey barriers', () => {
  const track = TRACK_CATALOG.parking_bestia_home;
  const spline = buildTrackSpline(track, 16);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const car = createInitialVehicleState(spline, stats, 10, 0);
  const s = spline.samples[10];

  car.x = s.x + s.rx * (spline.halfWidth + 10.5);
  car.z = s.z + s.rz * (spline.halfWidth + 10.5);
  car.vx = s.rx * 12.0;
  car.vz = s.rz * 12.0;

  stepVehiclePhysics(car, stats, emptyInputs, track, spline, 'auto', 'drift', FIXED_PHYSICS_DT, 0.5, false);

  const infoAfter = findClosestOnTrack(spline, car.x, car.z, false, car.sampleIndex);
  const seg = resolveContinuousBarrierSegmentCheck(spline, car.x, car.z, infoAfter.sampleIndex, 1);
  const signedOutDist = (car.x - seg.closestX) * seg.nx + (car.z - seg.closestZ) * seg.nz;
  assert.ok(
    signedOutDist < -1.0,
    `Expected drift concrete barrier to hold car cleanly inside wall face, got signedOutDist=${signedOutDist.toFixed(2)}m`,
  );
});

test('FWD Golf 5 GTI carves sharply and stays planted at 140 and 180 km/h under full throttle', () => {
  const wideTrack = {
    ...TRACK_CATALOG.pierzchaly_ring,
    roadWidth: 160,
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 600, y: 0, z: 0 },
      { x: 1200, y: 0, z: 0 },
      { x: 1200, y: 0, z: 600 },
      { x: 0, y: 0, z: 600 },
    ],
  };
  const spline = buildTrackSpline(wideTrack, 16);
  const stats = computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'campaign', DEFAULT_GIERKOWOZ_SANDBOX);

  for (const kmh of [140, 180]) {
    const car = createInitialVehicleState(spline, stats, 2, 0);
    const vMs = kmh / 3.6;
    car.vx = Math.cos(car.heading) * vMs;
    car.vz = Math.sin(car.heading) * vMs;
    car.gear = kmh === 140 ? 3 : 4;
    const startH = car.heading;
    let maxSlipDeg = 0;

    for (let i = 0; i < Math.round(1.5 / FIXED_PHYSICS_DT); i++) {
      stepVehiclePhysics(
        car,
        stats,
        { ...emptyInputs, throttle: 1, steer: 1 },
        wideTrack,
        spline,
        'auto',
        'race',
        FIXED_PHYSICS_DT,
        i * FIXED_PHYSICS_DT,
        false,
      );
      const f = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading);
      const l = -car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading);
      maxSlipDeg = Math.max(maxSlipDeg, Math.abs((Math.atan2(l, Math.abs(f) + 0.35) * 180) / Math.PI));
    }

    const turnedDeg = ((car.heading - startH) * 180) / Math.PI;
    assert.ok(turnedDeg >= 24, `FWD @ ${kmh}km/h should turn >=24° in 1.5s, got ${turnedDeg.toFixed(1)}°`);
    assert.ok(maxSlipDeg < 16, `FWD @ ${kmh}km/h should stay planted (<16° slip), got ${maxSlipDeg.toFixed(1)}°`);
  }
});

test('AI rivals use real difficulty-tier vehicles with independent stats and skill scaling', () => {
  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track, 16);

  const lv1Pool = getRivalCarPoolForDifficulty(1, 'bugatti_veyron');
  const lv4Pool = getRivalCarPoolForDifficulty(4, 'fiat_126p');
  const lv8Pool = getRivalCarPoolForDifficulty(8, 'fiat_126p');

  // Even if player drives a Veyron on Lv 1, rivals must still be weak "gruz" cars!
  assert.ok(lv1Pool.every((id) => CAR_CATALOG[id].carClass === 'gruz'));
  assert.ok(lv8Pool.some((id) => CAR_CATALOG[id].carClass === 'hyper'));

  const lv1Rivals = createAiRivals(spline, 1, ['Marek', 'Kasia', 'Piotr'], lv1Pool);
  const lv4Rivals = createAiRivals(spline, 4, ['Marek', 'Kasia', 'Piotr'], lv4Pool);
  const lv8Rivals = createAiRivals(spline, 8, ['Marek', 'Kasia', 'Piotr'], lv8Pool);

  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
  const lv1AvgKmh = avg(lv1Rivals.map((r) => r.basePaceMs)) * 3.6;
  const lv4AvgKmh = avg(lv4Rivals.map((r) => r.basePaceMs)) * 3.6;
  const lv8AvgKmh = avg(lv8Rivals.map((r) => r.basePaceMs)) * 3.6;
  const lv1AvgRating = avg(lv1Rivals.map((r) => r.rating ?? 0));
  const lv8AvgRating = avg(lv8Rivals.map((r) => r.rating ?? 0));

  assert.ok(lv1AvgKmh < 145, `Lv 1 gruz bots should stay slow (<145 km/h), got ${lv1AvgKmh.toFixed(1)} km/h`);
  assert.ok(lv4AvgKmh > lv1AvgKmh + 50 && lv8AvgKmh > lv4AvgKmh + 90, `Tier pace ladder must climb sharply: Lv1=${lv1AvgKmh.toFixed(0)}, Lv4=${lv4AvgKmh.toFixed(0)}, Lv8=${lv8AvgKmh.toFixed(0)}`);
  assert.ok(lv8AvgRating > lv1AvgRating * 3, `Lv 8 rating must crush Lv 1 rating: Lv1=${lv1AvgRating.toFixed(0)}, Lv8=${lv8AvgRating.toFixed(0)}`);

  const testBot = { ...lv1Rivals[0] };
  for (let i = 0; i < 600; i++) {
    stepAiRival(testBot, spline, track, 2.0, 1 / 60, i / 60, false);
  }
  assert.ok(
    testBot.speedMs <= testBot.basePaceMs * testBot.skillFactor + 0.25,
    `Lv 1 bot must not rubberband past its base pace, got ${(testBot.speedMs * 3.6).toFixed(1)} km/h`,
  );
});

test('Car rating system (1..9999) ranks vehicles accurately and caps 10,000 HP Gierkowóz at 9999', () => {
  const maluch = computeCarRating(computeCarStats('fiat_126p', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX));
  const gti = computeCarRating(computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX));
  const supra = computeCarRating(computeCarStats('toyota_supra_mk4', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX));
  const veyron = computeCarRating(computeCarStats('bugatti_veyron', createEmptyBuild('AWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX));
  const husar = computeCarRating(computeCarStats('husar_x', createEmptyBuild('AWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX));
  const gierk10k = computeCarRating(
    computeCarStats('gierkowoz', createEmptyBuild('RWD'), 'sandbox', {
      ...DEFAULT_GIERKOWOZ_SANDBOX,
      horsepower: 10000,
      torqueNm: 15000,
      massKg: 800,
      gripMultiplier: 2.5,
      aeroDownforce: 3.0,
    }),
  );

  assert.ok(maluch >= 1 && maluch < gti, `Expected 1 <= Maluch (${maluch}) < GTI (${gti})`);
  assert.ok(gti < supra && supra < veyron && veyron < husar, `Expected GTI (${gti}) < Supra (${supra}) < Veyron (${veyron}) < Husar (${husar})`);
  assert.equal(gierk10k, MAX_CAR_RATING, `Expected 10,000 HP Gierkowóz rating to hit cap ${MAX_CAR_RATING}, got ${gierk10k}`);

  // All 23 vehicles stay strictly inside [1, 9999]
  for (const id of CAR_ORDER) {
    const r = computeCarRating(computeCarStats(id, createEmptyBuild(CAR_CATALOG[id].defaultDrivetrain), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX));
    assert.ok(r >= 1 && r <= MAX_CAR_RATING, `${id} rating out of bounds: ${r}`);
  }
});

test('Rating payout multiplier enforces +15% fair threshold, 0.5x penalty at +50%, and +1% bonus per 1% weaker', () => {
  // Equal & within +15% fair zone -> exact 1.0x
  assert.equal(computeRatingPayoutMultiplier(1000, 1000).multiplier, 1.0);
  assert.equal(computeRatingPayoutMultiplier(1150, 1000).multiplier, 1.0);
  assert.equal(computeRatingPayoutMultiplier(1150, 1000).tier, 'fair');

  // +50% and +300% overpowered -> exact 0.5x half payout
  assert.equal(computeRatingPayoutMultiplier(1500, 1000).multiplier, 0.5);
  assert.equal(computeRatingPayoutMultiplier(4000, 1000).multiplier, 0.5);
  assert.equal(computeRatingPayoutMultiplier(4000, 1000).tier, 'penalty');

  // Midpoint (+32.5%) between +15% and +50% -> ~0.75x
  const mid = computeRatingPayoutMultiplier(1325, 1000);
  assert.ok(Math.abs(mid.multiplier - 0.75) < 0.01, `Expected midpoint ~0.75, got ${mid.multiplier}`);

  // Weaker car: -30% => +30% bonus (1.30x), -80% => +80% bonus (1.80x)
  const w30 = computeRatingPayoutMultiplier(700, 1000);
  assert.equal(w30.multiplier, 1.3);
  assert.equal(w30.tier, 'bonus');
  const w80 = computeRatingPayoutMultiplier(200, 1000);
  assert.equal(w80.multiplier, 1.8);
  assert.equal(w80.tier, 'bonus');

  // Verify computeRaceReward multiplies cash correctly while leaving XP unchanged
  const prog = createInitialProgress();
  const baseR = computeRaceReward('pierzchaly_ring', 1, 1, false, prog, 1.0);
  const halfR = computeRaceReward('pierzchaly_ring', 1, 1, false, prog, 0.5);
  const bonusR = computeRaceReward('pierzchaly_ring', 1, 1, false, prog, 1.5);
  assert.equal(halfR.cash, Math.round(baseR.cash * 0.5));
  assert.equal(bonusR.cash, Math.round(baseR.cash * 1.5));
  assert.equal(halfR.xp, baseR.xp);
});

test('AI rivals and Boss Gierek count full laps accurately and never finish early after crossing the start line', () => {
  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track, 16);
  const rivals = createAiRivals(spline, 4, ['Marek', 'Kasia', 'Piotr'], getRivalCarPoolForDifficulty(4, 'golf_5_gti'));
  const boss = createBossGierekRival(spline);

  for (const r of [...rivals, boss]) {
    assert.equal(r.lap, 1, `${r.name} must start on lap 1`);
    assert.equal(r.passedMidLap, false, `${r.name} must start with passedMidLap=false`);
    assert.ok(r.totalProgress < 0, `${r.name} starts just behind the start line so totalProgress < 0, got ${r.totalProgress}`);
  }

  // Step a fast rival around the entire race track and record lap transitions
  const bot = { ...rivals[0] };
  const lapTransitions: Array<{ time: number; lap: number; t: number; totalProgress: number }> = [];
  let lastLap = bot.lap;
  let lastProgress = bot.totalProgress;

  for (let i = 0; i < 60 * 180 && !bot.finished; i++) {
    const simTime = 1.0 + i * (1 / 60);
    stepAiRival(bot, spline, track, 2.0, 1 / 60, simTime, false);
    if (simTime > 1.5 && bot.lap === lastLap) {
      assert.ok(
        bot.totalProgress >= lastProgress - 0.06,
        `totalProgress must stay monotonic (prev=${lastProgress.toFixed(3)}, cur=${bot.totalProgress.toFixed(3)})`,
      );
    }
    if (bot.lap !== lastLap) {
      lapTransitions.push({ time: simTime, lap: bot.lap, t: bot.lastT, totalProgress: bot.totalProgress });
      lastLap = bot.lap;
    }
    lastProgress = bot.totalProgress;
  }

  assert.equal(bot.finished, true, 'Bot should finish the race within 180s simulation');
  assert.ok(
    lapTransitions.length === track.laps,
    `Expected exactly ${track.laps} lap transitions (1->2->3->finish), got ${lapTransitions.length}: ${JSON.stringify(lapTransitions)}`,
  );
  // First lap transition cannot occur in the first 5 seconds crossing start line
  assert.ok(lapTransitions[0].time > 5.0, `Bot jumped from lap 1 to lap 2 too early at t=${lapTransitions[0].time.toFixed(2)}s`);
  // Every lap must take at least 10 seconds
  for (let i = 1; i < lapTransitions.length; i++) {
    const lapDur = lapTransitions[i].time - lapTransitions[i - 1].time;
    assert.ok(lapDur > 10.0, `Lap ${i + 1} duration too short: ${lapDur.toFixed(2)}s`);
  }
  assert.ok(bot.lap > track.laps, `Finished bot lap counter should exceed ${track.laps}, got ${bot.lap}`);
});

test('Rating letter classes map cleanly to F, E, D, C, B, A, S, X and Z for >= 9900', () => {
  const cases: Array<[number, string]> = [
    [1, 'F'],
    [350, 'F'],
    [499, 'F'],
    [500, 'E'],
    [649, 'E'],
    [650, 'D'],
    [849, 'D'],
    [850, 'C'],
    [1099, 'C'],
    [1100, 'B'],
    [1699, 'B'],
    [1700, 'A'],
    [2299, 'A'],
    [2300, 'S'],
    [4499, 'S'],
    [4500, 'X'],
    [9899, 'X'],
    [9900, 'Z'],
    [9999, 'Z'],
  ];

  for (const [rating, expected] of cases) {
    const tier = getRatingTierInfo(rating);
    assert.equal(tier.code, expected, `Rating ${rating} should be class ${expected}, got ${tier.code}`);
  }
});

test('Manual clutch-kick produces burnout wheelspin from standstill and initiates RWD drift without handbrake', () => {
  const wideTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 220,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 500, y: 0, z: 0 },
      { x: 1000, y: 0, z: 0 },
      { x: 1000, y: 0, z: 500 },
      { x: 500, y: 0, z: 500 },
      { x: 0, y: 0, z: 500 },
    ],
  };
  const spline = buildTrackSpline(wideTrack);
  const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);

  // 1) Standstill clutch-kick burnout in manual mode
  const launchCar = createInitialVehicleState(spline, stats);
  launchCar.gear = 1;
  launchCar.rpm = stats.idleRpm;
  const startWheelAngle = launchCar.wheelSpinAngle;

  // Hold clutch + full gas to build revs & clutchSlip
  for (let i = 0; i < Math.round(0.45 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(
      launchCar,
      stats,
      { ...emptyInputs, throttle: 1, clutch: true },
      wideTrack,
      spline,
      'manual',
      'drift',
      FIXED_PHYSICS_DT,
      i * FIXED_PHYSICS_DT,
      false,
    );
  }
  assert.ok(launchCar.rpm > stats.redlineRpm * 0.7, `Expected revs to build with clutch held, got ${launchCar.rpm.toFixed(0)} RPM`);
  assert.ok(launchCar.clutchSlip > 0.5, `Expected clutchSlip > 0.5 after revving on clutch, got ${launchCar.clutchSlip.toFixed(2)}`);

  // Dump clutch with full gas -> immediate wheelspin
  let peakWheelSpin = 0;
  for (let i = 0; i < Math.round(0.35 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(
      launchCar,
      stats,
      { ...emptyInputs, throttle: 1, clutch: false },
      wideTrack,
      spline,
      'manual',
      'drift',
      FIXED_PHYSICS_DT,
      0.45 + i * FIXED_PHYSICS_DT,
      false,
    );
    peakWheelSpin = Math.max(peakWheelSpin, launchCar.wheelSpinRatio);
  }
  assert.ok(peakWheelSpin > 0.35, `Expected strong wheelspin on manual clutch dump (>0.35), got ${peakWheelSpin.toFixed(2)}`);
  assert.ok(launchCar.wheelSpinAngle - startWheelAngle > 8, `Expected driven wheels to spin noticeably during burnout`);

  // 2) Rolling clutch-kick drift initiation in RWD manual mode (NO handbrake!)
  const driftCar = createInitialVehicleState(spline, stats);
  driftCar.gear = 2;
  driftCar.vx = Math.cos(driftCar.heading) * (58 / 3.6);
  driftCar.vz = Math.sin(driftCar.heading) * (58 / 3.6);
  driftCar.rpm = 3800;

  // Brief clutch press with gas + steering in
  for (let i = 0; i < Math.round(0.28 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(
      driftCar,
      stats,
      { ...emptyInputs, throttle: 1, clutch: true, steer: 0.7 },
      wideTrack,
      spline,
      'manual',
      'drift',
      FIXED_PHYSICS_DT,
      i * FIXED_PHYSICS_DT,
      false,
    );
  }

  // Dump clutch while steering (handbrake stays false!)
  let peakSlipDeg = 0;
  for (let i = 0; i < Math.round(0.85 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(
      driftCar,
      stats,
      { ...emptyInputs, throttle: 1, clutch: false, steer: 0.7, handbrake: false },
      wideTrack,
      spline,
      'manual',
      'drift',
      FIXED_PHYSICS_DT,
      0.28 + i * FIXED_PHYSICS_DT,
      false,
    );
    const f = driftCar.vx * Math.cos(driftCar.heading) + driftCar.vz * Math.sin(driftCar.heading);
    const l = -driftCar.vx * Math.sin(driftCar.heading) + driftCar.vz * Math.cos(driftCar.heading);
    peakSlipDeg = Math.max(peakSlipDeg, Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI));
  }
  assert.ok(peakSlipDeg >= 18, `Expected manual RWD clutch-kick to kick rear out into drift (>=18°), got ${peakSlipDeg.toFixed(1)}°`);
});

test('Gentle clutch-kick stays smooth and controllable on countersteer with zero violent fishtailing', () => {
  const wideTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 220,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 400, y: 0, z: 0 },
      { x: 800, y: 0, z: 0 },
      { x: 800, y: 0, z: 400 },
      { x: 400, y: 0, z: 400 },
      { x: 0, y: 0, z: 400 },
    ],
  };
  const spline = buildTrackSpline(wideTrack);
  const stats = computeCarStats('toyota_gt86', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const car = createInitialVehicleState(spline, stats);
  car.gear = 2;
  car.vx = Math.cos(car.heading) * (62 / 3.6);
  car.vz = Math.sin(car.heading) * (62 / 3.6);
  car.rpm = 3600;

  // Quick gentle clutch tap (0.12s) with moderate throttle and turn-in
  for (let i = 0; i < Math.round(0.12 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(
      car,
      stats,
      { ...emptyInputs, throttle: 0.65, clutch: true, steer: 0.45 },
      wideTrack,
      spline,
      'manual',
      'drift',
      FIXED_PHYSICS_DT,
      i * FIXED_PHYSICS_DT,
      false,
    );
  }

  // Release clutch, gently countersteer while holding partial gas — must NOT snap violently left/right!
  let peakAbsYaw = 0;
  let yawSignFlips = 0;
  let lastYawSign = 0;
  for (let i = 0; i < Math.round(1.1 / FIXED_PHYSICS_DT); i++) {
    const t = i * FIXED_PHYSICS_DT;
    stepVehiclePhysics(
      car,
      stats,
      { ...emptyInputs, throttle: 0.6, clutch: false, steer: t < 0.25 ? 0.45 : -0.35 },
      wideTrack,
      spline,
      'manual',
      'drift',
      FIXED_PHYSICS_DT,
      0.12 + t,
      false,
    );
    peakAbsYaw = Math.max(peakAbsYaw, Math.abs(car.angularVel));
    if (Math.abs(car.angularVel) > 0.35) {
      const sgn = Math.sign(car.angularVel);
      if (lastYawSign !== 0 && sgn !== lastYawSign) yawSignFlips++;
      lastYawSign = sgn;
    }
  }
  assert.ok(peakAbsYaw < 2.2, `Gentle clutch-kick must not snap violently (|omega| < 2.2 rad/s), got ${peakAbsYaw.toFixed(2)}`);
  assert.ok(yawSignFlips <= 1, `Gentle clutch-kick countersteer must not fishtail repeatedly (<=1 sign flip), got ${yawSignFlips}`);
});

test('computeLiveRacePosition reflects true live track order including behind rivals and overtaking', () => {
  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('fiat_126p', createEmptyBuild('RWD'), 'campaign', DEFAULT_GIERKOWOZ_SANDBOX);
  const player = createInitialVehicleState(spline, stats, spline.samples.length - 6, -2.8);
  const rivals = createAiRivals(spline, 1, ['Jan', 'Anna', 'Piotr', 'Ewa', 'Marek', 'Zofia', 'Tomasz'], ['fiat_126p']);

  // Put player clearly behind all 7 rivals
  player.totalProgress = 0.1;
  rivals.forEach((r, i) => {
    r.totalProgress = 0.2 + i * 0.05;
  });
  assert.equal(computeLiveRacePosition(player, rivals), 8);

  // Player overtakes 4 rivals -> 4th place
  player.totalProgress = 0.37;
  assert.equal(computeLiveRacePosition(player, rivals), 4);

  // Player leads everyone -> 1st place
  player.totalProgress = 1.5;
  assert.equal(computeLiveRacePosition(player, rivals), 1);

  // If 1 rival already finished while player hasn't -> 2nd place
  rivals[0].finished = true;
  rivals[0].finishTimeSec = 50;
  assert.equal(computeLiveRacePosition(player, rivals), 2);
});

test('XP perks catalog has 12 perks with tiered SP costs [1, 1, 2, 2, 3] and gameplay effects', () => {
  assert.equal(XP_PERKS.length, 12);
  assert.equal(getXpPerkUpgradeCost(0), 1);
  assert.equal(getXpPerkUpgradeCost(1), 1);
  assert.equal(getXpPerkUpgradeCost(2), 2);
  assert.equal(getXpPerkUpgradeCost(3), 2);
  assert.equal(getXpPerkUpgradeCost(4), 3);

  const baseProg = createInitialProgress();
  const baseStats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'campaign', DEFAULT_GIERKOWOZ_SANDBOX, baseProg);
  const maxedProg = {
    ...baseProg,
    xpPerks: {
      ...baseProg.xpPerks,
      engine_builder: 5,
      feather_chassis: 5,
      carbon_brakes: 5,
      aero_master: 5,
      offroad_specialist: 5,
      clean_escape: 5,
    },
  };
  const maxedStats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'campaign', DEFAULT_GIERKOWOZ_SANDBOX, maxedProg);

  assert.ok(maxedStats.horsepower > baseStats.horsepower, 'engine_builder must increase HP');
  assert.ok(maxedStats.torqueNm > baseStats.torqueNm, 'engine_builder must increase torque');
  assert.ok(maxedStats.massKg < baseStats.massKg, 'feather_chassis must reduce mass');
  assert.ok(maxedStats.brakeForce > baseStats.brakeForce, 'carbon_brakes must boost brake force');
  assert.ok(maxedStats.aeroDownforce > baseStats.aeroDownforce, 'aero_master must boost aero downforce');
  assert.ok((maxedStats.offroadGripMult ?? 1) > 1.4, 'offroad_specialist must boost offroad/wet grip');
  assert.ok((maxedStats.recoveryPenaltySec ?? 5) < 3, 'clean_escape must lower recovery time penalty');

  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track);
  const car = createInitialVehicleState(spline, maxedStats);
  recoverVehicleToTrack(car, maxedStats, track, spline, true);
  assert.equal(car.penaltySec, maxedStats.recoveryPenaltySec);
});

test('Tracks unlock every 5 XP levels in Campaign and stay unlocked in Sandbox/Training', () => {
  const expectedRaceLevels: Array<[keyof typeof TRACK_UNLOCK_LEVELS, number]> = [
    ['pierzchaly_ring', 1],
    ['hel_lagoon', 5],
    ['mazury_rally', 10],
    ['nowa_huta_loop', 15],
    ['katowice_spodek', 20],
    ['silesia_ring_gp', 25],
    ['autostrada_a4', 30],
    ['bieszczady_switchbacks', 35],
    ['tatry_morskie', 40],
    ['nurburgring', 45],
    ['zelbet_master', 50],
  ];
  for (const [id, lvl] of expectedRaceLevels) {
    assert.equal(getTrackUnlockLevel(id), lvl, `${id} should unlock at level ${lvl}`);
    assert.equal(isTrackUnlockedForMode(id, lvl, 'campaign'), true);
    if (lvl > 1) {
      assert.equal(isTrackUnlockedForMode(id, lvl - 1, 'campaign'), false);
    }
    assert.equal(isTrackUnlockedForMode(id, 1, 'sandbox'), true);
    assert.equal(isTrackUnlockedForMode(id, 1, 'training'), true);
  }
  assert.equal(getTrackUnlockLevel('parking_bestia_home'), 1);
  assert.equal(getTrackUnlockLevel('parking_galeria'), 5);
  assert.equal(getTrackUnlockLevel('zelbet_track'), 10);
  assert.equal(getTrackUnlockLevel('drift_academy'), 1);
});

test('Checkpoint fast-skip auto-fills intermediate sector and slow launch avoids false cut warning', () => {
  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'campaign', DEFAULT_GIERKOWOZ_SANDBOX);

  // 1) Slow launch (>6s) across start line on lap 1 must NOT trigger cut warning
  const slowCar = createInitialVehicleState(spline, stats, spline.samples.length - 6, -2.8);
  slowCar.totalProgress = slowCar.lastT - 1;
  slowCar.lap = 1;
  slowCar.sectorsCleared = [true, false, false, false, false, false, false, false];
  slowCar.x = spline.samples[2].x;
  slowCar.z = spline.samples[2].z;
  stepVehiclePhysics(slowCar, stats, { ...emptyInputs, throttle: 1 }, track, spline, 'auto', 'race', 0.025, 9.0, false);
  assert.equal(slowCar.cutWarning, false, 'Slow launch crossing start line must not trigger cut warning');

  // 2) Skipping 1 sector forward at high speed auto-fills the skipped sector
  const fastCar = createInitialVehicleState(spline, stats, 10, 0);
  fastCar.sectorsCleared = [true, false, false, false, false, false, false, false];
  const s2Sample = spline.samples[Math.floor(spline.samples.length * 0.27)];
  fastCar.x = s2Sample.x;
  fastCar.z = s2Sample.z;
  fastCar.vx = s2Sample.tx * 45;
  fastCar.vz = s2Sample.tz * 45;
  stepVehiclePhysics(fastCar, stats, { ...emptyInputs, throttle: 1 }, track, spline, 'auto', 'race', 0.025, 10.0, false);
  assert.equal(fastCar.sectorsCleared[1], true, 'Intermediate sector 1 should be auto-filled on fast transition 0 -> 2');
  assert.equal(fastCar.sectorsCleared[2], true, 'Target sector 2 should be marked cleared');
});

test('Gamepad helpers detect Xbox and PlayStation controllers, return glyphs, and apply deadzone curve', () => {
  assert.equal(detectGamepadBrand('Xbox 360 Controller (XInput STANDARD GAMEPAD)'), 'xbox');
  assert.equal(detectGamepadBrand('Xbox Series X Controller (Vendor: 045e Product: 0b12)'), 'xbox');
  assert.equal(detectGamepadBrand('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)'), 'playstation');
  assert.equal(detectGamepadBrand('Sony Interactive Entertainment Wireless Controller'), 'playstation');
  assert.equal(detectGamepadBrand('DUALSHOCK 4 Wireless Controller (PS4)'), 'playstation');
  assert.equal(detectGamepadBrand('Generic USB Gamepad'), 'generic');

  assert.equal(getGamepadGlyphs('xbox').throttle, 'RT');
  assert.equal(getGamepadGlyphs('xbox').handbrake, 'A');
  assert.equal(getGamepadGlyphs('xbox').back, 'B');
  assert.equal(getGamepadGlyphs('xbox').tabNext, 'RB');
  assert.equal(getGamepadGlyphs('xbox').lookCamera, 'RS');
  assert.equal(getGamepadGlyphs('xbox').finishDrift, 'R3');
  assert.equal(getGamepadGlyphs('playstation').throttle, 'R2');
  assert.equal(getGamepadGlyphs('playstation').handbrake, '✕');
  assert.equal(getGamepadGlyphs('playstation').back, '○');
  assert.equal(getGamepadGlyphs('playstation').tabPrev, 'L1');
  assert.equal(getGamepadGlyphs('playstation').tabNext, 'R1');

  assert.equal(applyStickDeadzone(0.05), 0);
  assert.equal(applyStickDeadzone(-0.12), 0);
  assert.equal(applyStickDeadzone(1.0), 1);
  assert.equal(applyStickDeadzone(-1.0), -1);
  assert.equal(applyStickDeadzone(0.55) > 0.3 && applyStickDeadzone(0.55) < 0.6, true);

  // Menu direction from D-Pad & Left Stick
  const neutralBtns = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  assert.equal(computeGamepadMenuDirection([0, 0], neutralBtns), null);
  assert.equal(computeGamepadMenuDirection([0.85, 0.1], neutralBtns), 'right');
  assert.equal(computeGamepadMenuDirection([-0.8, 0.1], neutralBtns), 'left');
  assert.equal(computeGamepadMenuDirection([0, -0.9], neutralBtns), 'up');
  assert.equal(computeGamepadMenuDirection([0, 0.9], neutralBtns), 'down');
  const dpadUp = neutralBtns.map((b, i) => (i === 12 ? { pressed: true, value: 1 } : b));
  assert.equal(computeGamepadMenuDirection([0, 0], dpadUp), 'up');

  // Spatial candidate selection favors row/column-aligned neighbor
  const cur = { left: 100, right: 200, top: 100, bottom: 140 };
  const cands = [
    { left: 260, right: 360, top: 200, bottom: 240 }, // diagonal right-down
    { left: 280, right: 380, top: 100, bottom: 140 }, // aligned right
    { left: 100, right: 200, top: 180, bottom: 220 }, // aligned down
  ];
  assert.equal(pickSpatialCandidate(cur, cands, 'right'), 1);
  assert.equal(pickSpatialCandidate(cur, cands, 'down'), 2);
  assert.equal(pickSpatialCandidate(cur, cands, 'left'), -1);
});

test('Tire compounds (6 options) + separate grip upgrade scale up to +67% grip over base 1.33x multiplier', () => {
  assert.equal(TIRE_COMPOUND_ORDER.length, 6);
  const carId = 'porsche_911_gt3rs';
  assert.equal(getMaxUpgradeLevelForCar(carId), 5);

  const stockStreet = computeCarStats(
    carId,
    { ...createEmptyBuild('RWD'), tireCompound: 'street', upgrades: { ...createEmptyBuild('RWD').upgrades, tires: 0 } },
    'campaign',
    DEFAULT_GIERKOWOZ_SANDBOX,
  );
  const upgradedStreet = computeCarStats(
    carId,
    { ...createEmptyBuild('RWD'), tireCompound: 'street', upgrades: { ...createEmptyBuild('RWD').upgrades, tires: 5 } },
    'campaign',
    DEFAULT_GIERKOWOZ_SANDBOX,
  );
  const ratio = upgradedStreet.grip / stockStreet.grip;
  assert.ok(Math.abs(ratio - 1.67) < 0.03, `Expected Lv5 tire upgrade = +67% grip, got ratio ${ratio.toFixed(3)}`);

  const vintage = computeCarStats(
    carId,
    { ...createEmptyBuild('RWD'), tireCompound: 'vintage_allseason' },
    'campaign',
    DEFAULT_GIERKOWOZ_SANDBOX,
  );
  const slick = computeCarStats(
    carId,
    { ...createEmptyBuild('RWD'), tireCompound: 'slick' },
    'campaign',
    DEFAULT_GIERKOWOZ_SANDBOX,
  );
  assert.ok(slick.grip > stockStreet.grip && stockStreet.grip > vintage.grip);
  assert.ok(TIRE_COMPOUND_CATALOG.drag.longMult > TIRE_COMPOUND_CATALOG.drift.longMult);
});

test('Renamed vehicles, 12 new vehicles, EV single-speed drive, compatible swaps, and progressive upgrade depth', () => {
  assert.match(CAR_CATALOG.buda_20.name, /Seat Ibiza/i);
  assert.match(CAR_CATALOG.wisla_coupe.name, /RAV4/i);
  assert.match(CAR_CATALOG.sokol_gt.name, /F82/i);
  assert.match(CAR_CATALOG.wilk_rs.name, /RS3/i);
  assert.match(CAR_CATALOG.zmija_track.name, /S63/i);
  assert.match(CAR_CATALOG.barka_6x6.name, /6x6/i);
  assert.match(CAR_CATALOG.blysk_1000.name, /Rimac Nevera/i);
  assert.match(CAR_CATALOG.husar_x.name, /Jesko/i);

  // Starter cars have shallower upgrade cap than hypercars
  assert.ok(getMaxUpgradeLevelForCar('fiat_126p') < getMaxUpgradeLevelForCar('ferrari_sf90'));
  assert.equal(getMaxUpgradeLevelForCar('ferrari_sf90'), 5);

  // Car-specific engine swap compatibility filtering
  const ursusSwaps = getCompatibleEngineSwaps('ursus_c330');
  const ferrariSwaps = getCompatibleEngineSwaps('ferrari_sf90');
  assert.ok(ursusSwaps.length > 0 && ferrariSwaps.length > 0);
  assert.notDeepEqual(ursusSwaps, ferrariSwaps, 'Different cars must offer tailored compatible engine swaps');

  // Rimac Nevera EV single-speed drive: stays in gear 1 forward, reports isElectric & maxPowerKw
  const rimacStats = computeCarStats('blysk_1000', createEmptyBuild('AWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  assert.equal(rimacStats.isElectric, true);
  assert.ok((rimacStats.maxPowerKw ?? 0) > 1000);

  const track = TRACK_CATALOG.autostrada_a4;
  const spline = buildTrackSpline(track);
  const rimac = createInitialVehicleState(spline, rimacStats);
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(
      rimac,
      rimacStats,
      { ...emptyInputs, throttle: 1, shiftUpPressed: i === 20 },
      track,
      spline,
      'manual',
      'race',
      0.03,
      i * 0.03,
      false,
    );
  }
  assert.equal(rimac.gear, 1, 'EV single-speed drive must stay in gear 1 forward even with shiftUpPressed');
  assert.ok(Math.hypot(rimac.vx, rimac.vz) * 3.6 > 120, 'Rimac Nevera should accelerate rapidly on single-speed EV drive');
});

test('Toyota Yaris rename, gameplay settings defaults, and smooth groundY interpolation', () => {
  assert.equal(CAR_CATALOG.kret_13.name, 'Toyota Yaris');
  assert.equal(DEFAULT_GAME_SETTINGS.collisionsEnabled, true);
  assert.equal(DEFAULT_GAME_SETTINGS.dynamicRacingLine, true);

  // Check smooth linear groundY interpolation on elevated mountain track (Tatry)
  const tatry = TRACK_CATALOG.tatry_morskie;
  const spline = buildTrackSpline(tatry, 12);
  let foundSlope = false;
  for (let i = 0; i < spline.samples.length; i++) {
    const a = spline.samples[i];
    const b = spline.samples[(i + 1) % spline.samples.length];
    if (Math.abs(b.y - a.y) > 0.08) {
      const midX = (a.x + b.x) * 0.5;
      const midZ = (a.z + b.z) * 0.5;
      const info = findClosestOnTrack(spline, midX, midZ, false, i);
      const midY = (a.y + b.y) * 0.5;
      assert.ok(
        Math.abs(info.groundY - midY) < Math.abs(b.y - a.y) * 0.45,
        `Expected interpolated groundY (${info.groundY.toFixed(3)}) near midpoint (${midY.toFixed(3)})`,
      );
      foundSlope = true;
      break;
    }
  }
  assert.equal(foundSlope, true, 'Tatry track should contain a sloped spline segment');
});

test('resolveCarToCarCollision separates overlapping vehicles and transfers impulse', () => {
  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track);
  const stats = computeCarStats('kret_13', createEmptyBuild('FWD'), 'campaign', DEFAULT_GIERKOWOZ_SANDBOX);
  const car = createInitialVehicleState(spline, stats);
  car.x = 10;
  car.z = 0;
  car.vx = 12;
  car.vz = 0;

  let pushedDx = 0;
  const hit = resolveCarToCarCollision(car, 11.4, 0, 0, 0, 2.6, (dx) => {
    pushedDx = dx;
  });
  assert.equal(hit, true);
  assert.ok(car.x < 10, `Player should be pushed back left on X, got ${car.x}`);
  assert.ok(pushedDx > 0, `Other car should be pushed right on X, got ${pushedDx}`);
  assert.ok(car.vx < 12, `Player forward speed should drop after rear-end impact, got ${car.vx}`);
});

test('AI rivals receive off-track slowdown and +20s Żelbet fall penalty', () => {
  const groundTrack = TRACK_CATALOG.pierzchaly_ring;
  const gSpline = buildTrackSpline(groundTrack, 12);
  const gBot = createAiRivals(gSpline, 1, ['Bot'], ['fiat_126p'])[0];
  gBot.lateralTarget = gSpline.halfWidth + 4.5;
  const s0 = gSpline.samples[gBot.sampleIndex];
  gBot.x = s0.x + s0.rx * gBot.lateralTarget;
  gBot.z = s0.z + s0.rz * gBot.lateralTarget;
  gBot.speedMs = gBot.basePaceMs * 0.95;

  for (let i = 0; i < 40; i++) {
    stepAiRival(gBot, gSpline, groundTrack, gBot.totalProgress, 0.03, 2 + i * 0.03, false);
  }
  assert.equal(gBot.offTrackPenalty, true, 'Bot far off-track should flag offTrackPenalty');
  assert.ok(gBot.speedMs <= gBot.basePaceMs * 0.72, `Bot off-track should slow down significantly, got ${gBot.speedMs.toFixed(2)}`);

  const zelbet = TRACK_CATALOG.zelbet_master;
  const zSpline = buildTrackSpline(zelbet, 12);
  const zBot = createAiRivals(zSpline, 5, ['ZelbetBot'], ['bmw_e39'])[0];
  const offOffset = zSpline.halfWidth + 5;
  zBot.lateralTarget = offOffset;
  const zs = zSpline.samples[zBot.sampleIndex];
  zBot.x = zs.x + zs.rx * offOffset;
  zBot.z = zs.z + zs.rz * offOffset;
  stepAiRival(zBot, zSpline, zelbet, zBot.totalProgress, 0.03, 5, false);
  assert.equal(zBot.penaltySec, 20, 'Bot falling off elevated Żelbet deck must receive +20s penalty');
  assert.equal(zBot.speedMs, 0, 'Bot falling off Żelbet should respawn stopped safely');
  const distFromCenter = Math.hypot(zBot.x - zs.x, zBot.z - zs.z);
  assert.ok(distFromCenter < 2.0, `Bot should respawn near track center, got ${distFromCenter.toFixed(2)}m away`);
});

test('Bonus objectives evaluation and pre-race track corner marker extraction work cleanly', () => {
  const evalRes = evaluateCompletedObjectives({
    trackId: 'pierzchaly_ring',
    carId: 'kret_13',
    position: 1,
    penaltySec: 0,
    recoveryCount: 0,
    eliminated: false,
    totalDriftTimeSec: 6.2,
    alreadyCompleted: [],
  });
  assert.equal(evalRes.newlyCompleted.length, 3, 'Winning Pierzchaly with Yaris, zero penalties, and 6.2s drift completes all 3 objectives');
  assert.ok(evalRes.bonusCash > 10000 && evalRes.bonusXp > 500);

  // Re-running with alreadyCompleted skips them
  const repeat = evaluateCompletedObjectives({
    trackId: 'pierzchaly_ring',
    carId: 'kret_13',
    position: 1,
    penaltySec: 0,
    recoveryCount: 0,
    eliminated: false,
    totalDriftTimeSec: 6.2,
    alreadyCompleted: evalRes.newlyCompleted.map((o) => o.id),
  });
  assert.equal(repeat.newlyCompleted.length, 0);

  const markers = extractTrackCornerMarkers(TRACK_CATALOG.nurburgring.controlPoints);
  assert.ok(markers.length > 0, 'Nurburgring should expose corner markers for pre-race map preview');
  assert.ok(markers.every((m) => m.suggestedKmh >= 60 && m.suggestedKmh <= 140));
});

test('Race lap options (1, 3, 5, 10) scale rewards progressively favoring longer races', () => {
  assert.deepEqual([...RACE_LAP_OPTIONS], [1, 3, 5, 10]);
  const prog = createInitialProgress();
  const r1 = computeRaceReward('pierzchaly_ring', 1, 1, false, prog, 1, 1);
  const r3 = computeRaceReward('pierzchaly_ring', 1, 1, false, prog, 1, 3);
  const r5 = computeRaceReward('pierzchaly_ring', 1, 1, false, prog, 1, 5);
  const r10 = computeRaceReward('pierzchaly_ring', 1, 1, false, prog, 1, 10);

  // Total payout grows steeply with lap count
  assert.ok(r1.cash < r3.cash && r3.cash < r5.cash && r5.cash < r10.cash);
  assert.ok(r1.xp < r3.xp && r3.xp < r5.xp && r5.xp < r10.xp);

  // Per-lap cash payout strictly increases for longer races (1 < 3 < 5 < 10)
  assert.ok(r1.cash / 1 < r3.cash / 3, `Expected 1-lap per-lap cash (${r1.cash}) < 3-lap (${(r3.cash / 3).toFixed(1)})`);
  assert.ok(r3.cash / 3 < r5.cash / 5, `Expected 3-lap per-lap cash < 5-lap`);
  assert.ok(r5.cash / 5 < r10.cash / 10, `Expected 5-lap per-lap cash < 10-lap`);

  assert.equal(getLapRewardMultiplier(1).cashMult, 0.3);
  assert.equal(getLapRewardMultiplier(3).cashMult, 1.0);
  assert.equal(getLapRewardMultiplier(5).cashMult, 1.95);
  assert.equal(getLapRewardMultiplier(10).cashMult, 4.8);
});

test('Graphics effect toggles default on, normalize safely, and map to quality presets', () => {
  assert.equal(DEFAULT_GAME_SETTINGS.iblEnabled, true);
  assert.equal(DEFAULT_GAME_SETTINGS.toneMappingEnabled, true);
  assert.equal(DEFAULT_GAME_SETTINGS.softShadowsEnabled, true);
  assert.equal(DEFAULT_GAME_SETTINGS.ambientOcclusionEnabled, true);
  assert.equal(DEFAULT_GAME_SETTINGS.bloomEnabled, true);
  assert.equal(DEFAULT_GAME_SETTINGS.volumetricLightEnabled, true);

  const normalizedMissing = normalizeSettings(undefined);
  assert.equal(normalizedMissing.iblEnabled, true);
  assert.equal(normalizedMissing.ambientOcclusionEnabled, true);
  assert.equal(normalizedMissing.bloomEnabled, true);
  assert.equal(normalizedMissing.volumetricLightEnabled, true);

  const normalizedCustom = normalizeSettings({
    iblEnabled: false,
    toneMappingEnabled: false,
    softShadowsEnabled: true,
    ambientOcclusionEnabled: false,
    bloomEnabled: true,
    volumetricLightEnabled: false,
  });
  assert.equal(normalizedCustom.iblEnabled, false);
  assert.equal(normalizedCustom.toneMappingEnabled, false);
  assert.equal(normalizedCustom.softShadowsEnabled, true);
  assert.equal(normalizedCustom.ambientOcclusionEnabled, false);
  assert.equal(normalizedCustom.bloomEnabled, true);
  assert.equal(normalizedCustom.volumetricLightEnabled, false);

  const low = getGraphicsPresetPatch('low');
  assert.equal(low.softShadowsEnabled, false);
  assert.equal(low.ambientOcclusionEnabled, false);
  assert.equal(low.bloomEnabled, false);
  assert.equal(low.volumetricLightEnabled, false);

  const medium = getGraphicsPresetPatch('medium');
  assert.equal(medium.softShadowsEnabled, true);
  assert.equal(medium.ambientOcclusionEnabled, false);
  assert.equal(medium.bloomEnabled, true);
  assert.equal(medium.volumetricLightEnabled, true);

  const high = getGraphicsPresetPatch('high');
  assert.equal(high.iblEnabled, true);
  assert.equal(high.toneMappingEnabled, true);
  assert.equal(high.softShadowsEnabled, true);
  assert.equal(high.ambientOcclusionEnabled, true);
  assert.equal(high.bloomEnabled, true);
  assert.equal(high.volumetricLightEnabled, true);

  assert.equal(DEFAULT_GAME_SETTINGS.bloomStrength, 0.05);
  assert.ok(DEFAULT_GAME_SETTINGS.bloomStrength <= 0.05, 'Default menu/garage bloom must match 0.05 (10%) level everywhere');
  assert.equal(normalizedMissing.bloomStrength, 0.05);
  assert.equal(normalizeSettings({ bloomStrength: -0.5 }).bloomStrength, 0);
  assert.equal(normalizeSettings({ bloomStrength: 2.0 }).bloomStrength, 0.5);
  assert.equal(normalizeSettings({ bloomStrength: 0.08 }).bloomStrength, 0.08);
});

test('All 11 race tracks including 3 new tracks build valid distinct splines and zero NaN', () => {
  assert.equal(RACE_TRACK_IDS.length, 11);
  assert.ok(RACE_TRACK_IDS.includes('mazury_rally'));
  assert.ok(RACE_TRACK_IDS.includes('silesia_ring_gp'));
  assert.ok(RACE_TRACK_IDS.includes('bieszczady_switchbacks'));

  const signatures = new Set<string>();
  for (const tid of RACE_TRACK_IDS) {
    const track = TRACK_CATALOG[tid];
    assert.ok(track, `Track ${tid} missing`);
    const spline = buildTrackSpline(track);
    assert.ok(Number.isFinite(spline.totalLength) && spline.totalLength > 600, `${tid} length invalid`);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of spline.samples) {
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z));
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }
    const aspect = ((maxX - minX) / Math.max(1, maxZ - minZ)).toFixed(2);
    const lenBucket = Math.round(spline.totalLength / 80);
    signatures.add(`${aspect}:${lenBucket}`);
  }
  assert.ok(signatures.size >= 9, `Race tracks should have diverse layouts, got ${signatures.size} signatures`);
});

test('parking_bestia_home is a huge open asphalt lot with zero interior obstacles for donuts', () => {
  const track = TRACK_CATALOG.parking_bestia_home;
  assert.equal(track.obstacles.length, 0);
  const spline = buildTrackSpline(track);
  const lotCX = (PARKING_BESTIA_LOT_BOUNDS.minX + PARKING_BESTIA_LOT_BOUNDS.maxX) * 0.5;
  const lotCZ = (PARKING_BESTIA_LOT_BOUNDS.minZ + PARKING_BESTIA_LOT_BOUNDS.maxZ) * 0.5;
  const centerSurf = getSurfaceForWheel(track, spline, lotCX, lotCZ, 0);
  assert.equal(centerSurf.surface, 'dry_asphalt');
  assert.equal(centerSurf.offTrackWheel, false);
});

test('Supabase Realtime URL, room slug, and room code helpers behave cleanly', () => {
  assert.equal(
    normalizeSupabaseUrl('https://jbqvmbeysjcbywhzcsof.supabase.co/rest/v1/'),
    'https://jbqvmbeysjcbywhzcsof.supabase.co',
  );
  assert.equal(normalizeSupabaseUrl('https://example.supabase.co///'), 'https://example.supabase.co');
  assert.equal(normalizeRoomSlug('Wieczór Drift 2026!'), 'wieczor-drift-2026');
  assert.equal(normalizeRoomSlug('  AB7K9M2Q  '), 'ab7k9m2q');
  const code = generateRoomCode();
  assert.equal(code.length, 6);
  assert.match(code, /^[A-Z0-9]{6}$/);
});

test('Going off-track during a race adds +2s time penalty after 0.75s with cooldown, and drift arenas are exempt', () => {
  const raceTrack = TRACK_CATALOG.pierzchaly_ring;
  const rSpline = buildTrackSpline(raceTrack);
  const stats = computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const s = rSpline.samples[0];
  const car = createInitialVehicleState(rSpline, stats);

  car.heading = Math.atan2(s.tz, s.tx);
  car.x = s.x + s.rx * (rSpline.halfWidth + 2.2);
  car.z = s.z + s.rz * (rSpline.halfWidth + 2.2);
  car.vx = s.tx * 16;
  car.vz = s.tz * 16;
  car.gear = 2;

  for (let i = 0; i < 45; i++) {
    car.x = s.x + s.rx * (rSpline.halfWidth + 2.2);
    car.z = s.z + s.rz * (rSpline.halfWidth + 2.2);
    car.vx = s.tx * 16;
    car.vz = s.tz * 16;
    stepVehiclePhysics(car, stats, { ...emptyInputs, throttle: 1 }, raceTrack, rSpline, 'auto', 'race', 0.025, 2 + i * 0.025, false);
  }
  assert.equal(car.penaltySec, 2, 'Staying off-track >= 0.75s at speed during a race must add +2s penalty');
  assert.equal(car.cutWarning, true);
  assert.match(car.cutWarningText ?? '', /\+2s/);

  // Cooldown prevents stacking another penalty immediately during next 0.75s
  for (let i = 0; i < 35; i++) {
    car.x = s.x + s.rx * (rSpline.halfWidth + 2.2);
    car.z = s.z + s.rz * (rSpline.halfWidth + 2.2);
    car.vx = s.tx * 16;
    car.vz = s.tz * 16;
    stepVehiclePhysics(car, stats, { ...emptyInputs, throttle: 1 }, raceTrack, rSpline, 'auto', 'race', 0.025, 3.2 + i * 0.025, false);
  }
  assert.equal(car.penaltySec, 2, 'Cooldown must prevent spamming off-track time penalties immediately');

  // Drift arenas (parking_bestia_home) do NOT issue off-track excursion time penalties
  const driftTrack = TRACK_CATALOG.parking_bestia_home;
  const dSpline = buildTrackSpline(driftTrack);
  const dCar = createInitialVehicleState(dSpline, stats);
  const ds = dSpline.samples[0];
  dCar.x = ds.x + ds.rx * (dSpline.halfWidth + 14);
  dCar.z = ds.z + ds.rz * (dSpline.halfWidth + 14);
  dCar.vx = ds.tx * 16;
  dCar.vz = ds.tz * 16;
  for (let i = 0; i < 50; i++) {
    stepVehiclePhysics(dCar, stats, { ...emptyInputs, throttle: 1 }, driftTrack, dSpline, 'auto', 'drift', 0.025, 2 + i * 0.025, false);
  }
  assert.equal(dCar.penaltySec, 0, 'Drift arenas must not issue off-track excursion time penalties');
});

test('Realistic lateral weight transfer loads the outside wheels during a right-hand turn', () => {
  const flatTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 200,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 400, y: 0, z: 0 },
      { x: 800, y: 0, z: 0 },
      { x: 800, y: 0, z: 400 },
      { x: 400, y: 0, z: 400 },
      { x: 0, y: 0, z: 400 },
    ],
  };
  const spline = buildTrackSpline(flatTrack);
  const stats = computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const car = createInitialVehicleState(spline, stats);
  car.vx = Math.cos(car.heading) * 20;
  car.vz = Math.sin(car.heading) * 20;
  car.gear = 2;

  for (let i = 0; i < Math.round(0.7 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(car, stats, { ...emptyInputs, throttle: 0.5, steer: 0.85 }, flatTrack, spline, 'auto', 'race', FIXED_PHYSICS_DT, i * FIXED_PHYSICS_DT, false);
  }
  const [fzFL, fzFR, fzRL, fzRR] = car.wheelLoads;
  assert.ok(fzFL > fzFR * 1.4, `Right turn must load outside FL (${Math.round(fzFL)}N) > inside FR (${Math.round(fzFR)}N)`);
  assert.ok(fzRL > fzRR * 1.4, `Right turn must load outside RL (${Math.round(fzRL)}N) > inside RR (${Math.round(fzRR)}N)`);
});

test('FWD exhibits power understeer, crisp lift-off oversteer, handbrake drift pull-through, and no RWD gas donut', () => {
  const flatTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 220,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 400, y: 0, z: 0 },
      { x: 800, y: 0, z: 0 },
      { x: 800, y: 0, z: 400 },
      { x: 400, y: 0, z: 400 },
      { x: 0, y: 0, z: 400 },
    ],
  };
  const spline = buildTrackSpline(flatTrack);
  const stats = computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const slipDegOf = (c: typeof carGas) => {
    const f = c.vx * Math.cos(c.heading) + c.vz * Math.sin(c.heading);
    const l = -c.vx * Math.sin(c.heading) + c.vz * Math.cos(c.heading);
    return Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI);
  };

  // 1) Full throttle understeer vs lift-off oversteer rotation
  const carGas = createInitialVehicleState(spline, stats);
  const carLift = createInitialVehicleState(spline, stats);
  for (const c of [carGas, carLift]) {
    c.vx = Math.cos(c.heading) * 18;
    c.vz = Math.sin(c.heading) * 18;
    c.gear = 2;
  }
  const h0 = carGas.heading;
  for (let i = 0; i < Math.round(1.0 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(carGas, stats, { ...emptyInputs, throttle: 1, steer: 0.8 }, flatTrack, spline, 'auto', 'drift', FIXED_PHYSICS_DT, i * FIXED_PHYSICS_DT, false);
    stepVehiclePhysics(carLift, stats, { ...emptyInputs, throttle: 0, steer: 0.8 }, flatTrack, spline, 'auto', 'drift', FIXED_PHYSICS_DT, i * FIXED_PHYSICS_DT, false);
  }
  const gasTurn = (carGas.heading - h0) * (180 / Math.PI);
  const liftTurn = (carLift.heading - h0) * (180 / Math.PI);
  assert.ok(liftTurn > gasTurn + 8, `FWD lift-off oversteer (${liftTurn.toFixed(1)}°) must rotate sharper than full-throttle (${gasTurn.toFixed(1)}°)`);

  // 2) Handbrake initiates real FWD drift, then countersteer + throttle pulls straight out cleanly
  const carHb = createInitialVehicleState(spline, stats);
  carHb.vx = Math.cos(carHb.heading) * 18;
  carHb.vz = Math.sin(carHb.heading) * 18;
  carHb.gear = 2;
  let peakHbSlip = 0;
  for (let i = 0; i < Math.round(1.5 / FIXED_PHYSICS_DT); i++) {
    const t = i * FIXED_PHYSICS_DT;
    stepVehiclePhysics(
      carHb,
      stats,
      t < 0.45
        ? { ...emptyInputs, throttle: 0, steer: 0.85, handbrake: true }
        : { ...emptyInputs, throttle: 0.85, steer: -0.45, handbrake: false },
      flatTrack,
      spline,
      'auto',
      'drift',
      FIXED_PHYSICS_DT,
      t,
      false,
    );
    peakHbSlip = Math.max(peakHbSlip, slipDegOf(carHb));
  }
  assert.ok(peakHbSlip >= 22, `FWD handbrake must kick out rear (>=22°), got ${peakHbSlip.toFixed(1)}°`);
  assert.ok(slipDegOf(carHb) < 10, `FWD countersteer + gas must pull car straight out (<10°), got ${slipDegOf(carHb).toFixed(1)}°`);
  assert.ok(Math.hypot(carHb.vx, carHb.vz) * 3.6 > 45, 'FWD pull-through must retain exit speed (>45 km/h)');

  // 3) Standstill gas + steer on FWD pulls forward cleanly (no sustained RWD burnout donut!)
  const carStart = createInitialVehicleState(spline, stats);
  for (let i = 0; i < Math.round(2.0 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(carStart, stats, { ...emptyInputs, throttle: 1, steer: 1 }, flatTrack, spline, 'auto', 'drift', FIXED_PHYSICS_DT, i * FIXED_PHYSICS_DT, false);
  }
  assert.ok(slipDegOf(carStart) < 10, `FWD standstill gas+steer must stay composed (<10° slip), got ${slipDegOf(carStart).toFixed(1)}°`);
});

test('AWD beats FWD and RWD on launch traction and decouples center diff on handbrake for fast 4-wheel drift exits', () => {
  const flatTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 220,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 400, y: 0, z: 0 },
      { x: 800, y: 0, z: 0 },
      { x: 800, y: 0, z: 400 },
      { x: 400, y: 0, z: 400 },
      { x: 0, y: 0, z: 400 },
    ],
  };
  const spline = buildTrackSpline(flatTrack);
  const common = { ...DEFAULT_GIERKOWOZ_SANDBOX, horsepower: 420, torqueNm: 540 };
  const speedAfterLaunch = (dt: 'FWD' | 'RWD' | 'AWD') => {
    const st = computeCarStats('golf_5_gti', createEmptyBuild(dt), 'sandbox', common);
    const c = createInitialVehicleState(spline, st);
    for (let i = 0; i < Math.round(1.5 / FIXED_PHYSICS_DT); i++) {
      stepVehiclePhysics(c, st, { ...emptyInputs, throttle: 1 }, flatTrack, spline, 'auto', 'race', FIXED_PHYSICS_DT, i * FIXED_PHYSICS_DT, false);
    }
    return Math.hypot(c.vx, c.vz) * 3.6;
  };
  const fwdSpd = speedAfterLaunch('FWD');
  const rwdSpd = speedAfterLaunch('RWD');
  const awdSpd = speedAfterLaunch('AWD');
  assert.ok(rwdSpd > fwdSpd, `RWD launch (${rwdSpd.toFixed(1)}) should out-accelerate FWD (${fwdSpd.toFixed(1)}) under weight transfer`);
  assert.ok(awdSpd > rwdSpd, `AWD launch (${awdSpd.toFixed(1)}) should beat RWD (${rwdSpd.toFixed(1)}) with 4-wheel traction`);

  // Handbrake decoupling initiates a clean 4-wheel drift, then exits faster than RWD
  const driftHb = (dt: 'AWD' | 'RWD', counterSteer: number) => {
    const st = computeCarStats('golf_5_gti', createEmptyBuild(dt), 'sandbox', common);
    const c = createInitialVehicleState(spline, st);
    c.vx = Math.cos(c.heading) * 18;
    c.vz = Math.sin(c.heading) * 18;
    c.gear = 2;
    let peakSlip = 0;
    for (let i = 0; i < Math.round(1.4 / FIXED_PHYSICS_DT); i++) {
      const t = i * FIXED_PHYSICS_DT;
      stepVehiclePhysics(
        c,
        st,
        t < 0.45
          ? { ...emptyInputs, throttle: 0, steer: 0.85, handbrake: true }
          : { ...emptyInputs, throttle: 0.9, steer: counterSteer, handbrake: false },
        flatTrack,
        spline,
        'auto',
        'drift',
        FIXED_PHYSICS_DT,
        t,
        false,
      );
      const f = c.vx * Math.cos(c.heading) + c.vz * Math.sin(c.heading);
      const l = -c.vx * Math.sin(c.heading) + c.vz * Math.cos(c.heading);
      peakSlip = Math.max(peakSlip, Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI));
    }
    return { peakSlip, exitSpd: Math.hypot(c.vx, c.vz) * 3.6 };
  };
  const awdDrift = driftHb('AWD', -0.35);
  const rwdDrift = driftHb('RWD', -0.45);
  assert.ok(awdDrift.peakSlip >= 28, `AWD handbrake decouple must initiate drift (>=28°), got ${awdDrift.peakSlip.toFixed(1)}°`);
  assert.ok(awdDrift.exitSpd > rwdDrift.exitSpd, `AWD drift exit (${awdDrift.exitSpd.toFixed(1)} km/h) should be faster than RWD (${rwdDrift.exitSpd.toFixed(1)} km/h)`);
});

test('RWD performs authentic tight parking-lot donuts (bączki) on drift preset without handbrake', () => {
  const flatTrack = {
    ...TRACK_CATALOG.parking_bestia_home,
    obstacles: [],
  };
  const spline = buildTrackSpline(flatTrack);
  const rwdStats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const car = createInitialVehicleState(spline, rwdStats);
  const h0 = car.heading;
  let peakSlip = 0;
  for (let i = 0; i < Math.round(2.4 / FIXED_PHYSICS_DT); i++) {
    stepVehiclePhysics(
      car,
      rwdStats,
      { ...emptyInputs, throttle: 1, steer: 1 },
      flatTrack,
      spline,
      'auto',
      'drift',
      FIXED_PHYSICS_DT,
      i * FIXED_PHYSICS_DT,
      false,
    );
    const f = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading);
    const l = -car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading);
    peakSlip = Math.max(peakSlip, Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI));
  }
  const totalRotationDeg = Math.abs((car.heading - h0) * (180 / Math.PI));
  assert.ok(totalRotationDeg >= 120, `RWD donut should rotate freely (>=120° in 2.4s), got ${totalRotationDeg.toFixed(1)}°`);
  assert.ok(peakSlip >= 22, `RWD donut should kick out rear (>=22° slip), got ${peakSlip.toFixed(1)}°`);
});

test('Holding steering and hitting full throttle never snaps front wheels straight across FWD, RWD, and AWD', () => {
  const flatTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 220,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 400, y: 0, z: 0 },
      { x: 800, y: 0, z: 0 },
      { x: 800, y: 0, z: 400 },
      { x: 400, y: 0, z: 400 },
      { x: 0, y: 0, z: 400 },
    ],
  };
  const spline = buildTrackSpline(flatTrack);

  for (const [id, dt, preset] of [
    ['golf_5_gti', 'FWD', 'race'],
    ['bmw_e39', 'RWD', 'drift'],
    ['golf_5_gti', 'AWD', 'drift'],
  ] as const) {
    const stats = computeCarStats(id, createEmptyBuild(dt), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
    const car = createInitialVehicleState(spline, stats);
    car.vx = Math.cos(car.heading) * 18;
    car.vz = Math.sin(car.heading) * 18;
    car.gear = 2;

    let maxDeg = 0;
    let minDegAfterRamp = Infinity;
    for (let i = 0; i < Math.round(2.4 / FIXED_PHYSICS_DT); i++) {
      const t = i * FIXED_PHYSICS_DT;
      const throttle = t < 0.7 ? 0 : 1;
      stepVehiclePhysics(car, stats, { ...emptyInputs, throttle, steer: 1 }, flatTrack, spline, 'auto', preset, FIXED_PHYSICS_DT, t, false);
      const deg = (car.wheelSteerAngle * 180) / Math.PI;
      if (t >= 0.3) {
        maxDeg = Math.max(maxDeg, deg);
        minDegAfterRamp = Math.min(minDegAfterRamp, deg);
      }
    }
    assert.ok(minDegAfterRamp >= 28, `${id} ${dt} (${preset}) front wheels must stay visibly turned (>=28°), dropped to ${minDegAfterRamp.toFixed(1)}°`);
    assert.ok(maxDeg - minDegAfterRamp <= 8, `${id} ${dt} (${preset}) front wheels must not snap straight on gas (range ${minDegAfterRamp.toFixed(1)}°..${maxDeg.toFixed(1)}°)`);
  }
});

test('RWD full throttle sustains a deeper drift angle on countersteer instead of straightening out', () => {
  const flatTrack = {
    ...TRACK_CATALOG.parking_galeria,
    roadWidth: 220,
    obstacles: [],
    controlPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 400, y: 0, z: 0 },
      { x: 800, y: 0, z: 0 },
      { x: 800, y: 0, z: 400 },
      { x: 400, y: 0, z: 400 },
      { x: 0, y: 0, z: 400 },
    ],
  };
  const spline = buildTrackSpline(flatTrack);
  const runDrift = (throttleAfterInit: number) => {
    const stats = computeCarStats('bmw_e39', createEmptyBuild('RWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
    const car = createInitialVehicleState(spline, stats);
    car.vx = Math.cos(car.heading) * (65 / 3.6);
    car.vz = Math.sin(car.heading) * (65 / 3.6);
    car.gear = 2;
    for (let i = 0; i < Math.round(2.05 / FIXED_PHYSICS_DT); i++) {
      const t = i * FIXED_PHYSICS_DT;
      const inp =
        t < 0.45
          ? { ...emptyInputs, throttle: 0.3, steer: 0.85, handbrake: true }
          : { ...emptyInputs, throttle: throttleAfterInit, steer: -0.5, handbrake: false };
      stepVehiclePhysics(car, stats, inp, flatTrack, spline, 'auto', 'drift', FIXED_PHYSICS_DT, t, false);
    }
    const f = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading);
    const l = -car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading);
    return Math.abs((Math.atan2(l, Math.abs(f) + 0.1) * 180) / Math.PI);
  };

  const endSlipHalfGas = runDrift(0.5);
  const endSlipFullGas = runDrift(1.0);
  const endSlipOffGas = runDrift(0);
  assert.ok(endSlipFullGas >= 28 && endSlipFullGas <= 68, `RWD full throttle should sustain 28°-68° drift, got ${endSlipFullGas.toFixed(1)}°`);
  assert.ok(endSlipFullGas > endSlipHalfGas + 15, `Full gas (${endSlipFullGas.toFixed(1)}°) should stay significantly more sideways than half gas (${endSlipHalfGas.toFixed(1)}°)`);
  assert.ok(endSlipOffGas < 15, `Off gas should recover grip and straighten (<15°), got ${endSlipOffGas.toFixed(1)}°`);
});

test('Mobile performance profile aggressively disables heavy GPU features compared to desktop', () => {
  const mobile = getMobilePerformanceProfile(true);
  const desktop = getMobilePerformanceProfile(false);

  assert.equal(mobile.isMobile, true);
  assert.equal(mobile.pixelRatioCap, 1.0);
  assert.equal(mobile.usePostProcessing, false);
  assert.equal(mobile.shadowsEnabled, false);
  assert.equal(mobile.volumetricEnabled, false);
  assert.equal(mobile.antialias, false);
  assert.equal(mobile.ambientParticlesEnabled, false);
  assert.equal(mobile.garageMoteCount, 0);
  assert.equal(mobile.garageExtraLights, false);
  assert.equal(mobile.preferLod1ForRivals, true);
  assert.ok(mobile.lod1SwitchDistM < desktop.lod1SwitchDistM);
  assert.ok(mobile.smokePoolActive < desktop.smokePoolActive);
  assert.ok(mobile.maxGarageBgCars <= 2);
  assert.ok(mobile.cameraFar < desktop.cameraFar);

  assert.equal(desktop.isMobile, false);
  assert.equal(desktop.usePostProcessing, true);
  assert.equal(desktop.shadowsEnabled, true);
  assert.equal(desktop.maxGarageBgCars, 4);
});

test('Garage background car selector respects owned cars in campaign, fills showcase in sandbox, and uses lift + pit slots', () => {
  // Campaign with only 1 owned car shows empty bays (never fakes unowned cars)
  assert.deepEqual(selectGarageBackgroundCars(['fiat_126p'], 'fiat_126p', false, 4), []);

  // Campaign with multiple owned cars strictly excludes hero car and orders newest purchases first
  const campPick = selectGarageBackgroundCars(['fiat_126p', 'polonez', 'bmw_e39', 'golf_5_gti'], 'bmw_e39', false, 4);
  assert.deepEqual(campPick, ['golf_5_gti', 'polonez', 'fiat_126p']);

  // Campaign capped for mobile (2 slots: lift + pit)
  const campMobile = selectGarageBackgroundCars(['fiat_126p', 'polonez', 'bmw_e39'], 'fiat_126p', false, 2);
  assert.deepEqual(campMobile, ['bmw_e39', 'polonez']);

  // Sandbox fills remaining slots with iconic cars without duplicating hero
  const sandboxPick = selectGarageBackgroundCars(['fiat_126p'], 'bmw_e39', true, 4);
  assert.equal(sandboxPick.length, 4);
  assert.ok(!sandboxPick.includes('bmw_e39'));
  assert.equal(sandboxPick[0], 'fiat_126p');
  assert.equal(new Set(sandboxPick).size, 4);

  // Lift slot sits elevated on runways; service pit slot sits grounded on floor
  const liftSlot = GARAGE_CAR_SLOTS.find((s) => s.id === 'lift');
  const pitSlot = GARAGE_CAR_SLOTS.find((s) => s.id === 'pit');
  assert.ok(liftSlot && liftSlot.y > 1.2, 'Lift car must be elevated above the floor on lift runways');
  assert.ok(pitSlot && pitSlot.y === 0, 'Service pit car must sit grounded at y = 0 straddling the channel');
});

test('Weather resolution, rain braking distance, honest AI pace cap, and settings normalization', () => {
  const hel = TRACK_CATALOG.hel_lagoon;
  const kato = TRACK_CATALOG.katowice_spodek;
  const zelbet = TRACK_CATALOG.zelbet_master;

  // Auto mode tracks native moods
  assert.equal(resolveEffectiveWeather(hel, 'auto', true), 'clear');
  assert.equal(resolveEffectiveWeather(kato, 'auto', true), 'night');
  assert.equal(resolveEffectiveWeather(zelbet, 'auto', true), 'sunset');

  // Disabling weather FX suppresses rain & fog back to clear while preserving explicit time-of-day
  assert.equal(resolveEffectiveWeather(hel, 'rain', true), 'rain');
  assert.equal(resolveEffectiveWeather(hel, 'rain', false), 'clear');
  assert.equal(resolveEffectiveWeather(hel, 'fog', false), 'clear');
  assert.equal(resolveEffectiveWeather(hel, 'night', false), 'night');

  // Rain atmosphere enables headlights, wet asphalt sheen, and wetness factor
  const rainAtmo = getWeatherAtmosphere(hel, 'rain', true, 1.0);
  assert.equal(rainAtmo.rainWetness, 1.0);
  assert.ok(rainAtmo.wetRoadRoughness < 0.35);
  assert.ok(rainAtmo.wetRoadMetalness > 0.3);
  assert.ok(rainAtmo.headlightIntensity >= 2.0);

  // Braking distance on dry vs raining asphalt: rain must take longer to stop
  const straightTrack = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(straightTrack, 16);
  const stats = computeCarStats('golf_5_gti', createEmptyBuild('FWD'), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
  const runBrake = (wetness: number) => {
    const car = createInitialVehicleState(spline, stats, 10, 0);
    const s = spline.samples[10];
    car.x = s.x;
    car.y = s.y;
    car.z = s.z;
    car.heading = Math.atan2(s.tz, s.tx);
    car.vx = Math.cos(car.heading) * 30;
    car.vz = Math.sin(car.heading) * 30;
    car.gear = 3;
    for (let i = 0; i < 120; i++) {
      stepVehiclePhysics(
        car,
        stats,
        { ...emptyInputs, brake: 1 },
        straightTrack,
        spline,
        'auto',
        'race',
        FIXED_PHYSICS_DT,
        1 + i * FIXED_PHYSICS_DT,
        false,
        wetness,
      );
    }
    return Math.hypot(car.vx, car.vz);
  };
  const dryEndSpeed = runBrake(0);
  const rainEndSpeed = runBrake(1);
  assert.ok(rainEndSpeed > dryEndSpeed + 0.5, `Expected slower braking in rain (rain=${rainEndSpeed.toFixed(2)} m/s > dry=${dryEndSpeed.toFixed(2)} m/s)`);

  // Honest AI: even on max difficulty and far behind player, rival never rubberbands faster than basePace * skillFactor
  const rivals = createAiRivals(spline, 6, ['T1'], getRivalCarPoolForDifficulty(6, 'golf_5_gti'));
  const fastBot = { ...rivals[0], speedMs: 0 };
  for (let i = 0; i < 600; i++) {
    stepAiRival(fastBot, spline, straightTrack, 3.0, FIXED_PHYSICS_DT, i * FIXED_PHYSICS_DT, false);
  }
  assert.ok(
    fastBot.speedMs <= fastBot.basePaceMs * fastBot.skillFactor + 0.25,
    `Trailing AI bot must never rubberband past base pace (got ${fastBot.speedMs.toFixed(2)} > ${(fastBot.basePaceMs * fastBot.skillFactor).toFixed(2)})`,
  );

  // Settings normalization clamps cameraMotionIntensity & sanitizes weatherMode
  const normA = normalizeSettings({
    ...createInitialProgress().settings,
    cameraMotionIntensity: 5.0,
    weatherMode: 'invalid_mode' as unknown as 'auto',
    weatherEnabled: false,
  });
  assert.equal(normA.cameraMotionIntensity, 1.5);
  assert.equal(normA.weatherMode, 'auto');
  assert.equal(normA.weatherEnabled, false);
});

test('Race replay buffer caps frames, computes duration, and smoothly interpolates pose', () => {
  const frames: Array<{ t: number; x: number; y: number; z: number; h: number; p: number; r: number; steer: number; speedMs: number; braking: boolean }> = [];
  for (let i = 0; i < MAX_REPLAY_FRAMES + 25; i++) {
    pushReplayFrame(frames, {
      t: i * 0.05,
      x: i,
      y: 0,
      z: 0,
      h: i * 0.01,
      p: 0,
      r: 0,
      steer: 0.1,
      speedMs: 20,
      braking: i % 10 === 0,
    });
  }
  assert.equal(frames.length, MAX_REPLAY_FRAMES);
  assert.ok(Math.abs(getReplayDurationSec(frames) - (MAX_REPLAY_FRAMES - 1) * 0.05) < 0.001);

  const mid = sampleReplayFrame(frames, 0.025);
  assert.ok(mid !== null);
  assert.ok(Math.abs(mid.x - (frames[0].x + 0.5)) < 0.01);
});

test('AI rivals receive distinct driving styles and shift laterally to avoid blocking cars ahead', () => {
  const track = TRACK_CATALOG.pierzchaly_ring;
  const spline = buildTrackSpline(track, 16);
  const rivals = createAiRivals(spline, 4, ['A', 'B', 'C', 'D', 'E', 'F', 'G'], getRivalCarPoolForDifficulty(4, 'golf_5_gti'));
  const styles = new Set(rivals.map((r) => r.drivingStyle));
  assert.equal(styles.size, 3, 'Expected all 3 AI styles (smooth, late_braker, aggressive) assigned across grid');

  const bot = { ...rivals[0], lateralTarget: 0, overtakeOffset: 0, speedMs: 18 };
  const s = spline.samples[bot.sampleIndex];
  const blocker = {
    x: s.x + s.tx * 8 + s.rx * 0.4,
    z: s.z + s.tz * 8 + s.rz * 0.4,
    speedMs: 8,
  };
  for (let i = 0; i < 40; i++) {
    stepAiRival(bot, spline, track, 0.5, FIXED_PHYSICS_DT, 1 + i * FIXED_PHYSICS_DT, false, 0, [blocker]);
  }
  assert.ok(
    Math.abs(bot.overtakeOffset ?? 0) > 0.4,
    `Expected AI rival to shift laterally to overtake/avoid blocker (offset=${(bot.overtakeOffset ?? 0).toFixed(2)})`,
  );
});

