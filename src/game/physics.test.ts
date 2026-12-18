import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAR_CATALOG,
  CAR_ORDER,
  createEmptyBuild,
  createInitialProgress,
  DEFAULT_GIERKOWOZ_SANDBOX,
  MAX_DIFFICULTY,
  TRACK_CATALOG,
} from './catalog';
import {
  computeAdjustedRaceStandings,
  computeCarStats,
  ControlInputs,
  createAiRivals,
  createBossGierekRival,
  createInitialVehicleState,
  DRIFT_ACADEMY_DRILLS,
  evaluateDriftAcademyDrill,
  FIXED_PHYSICS_DT,
  getGearMaxSpeedMs,
  recoverVehicleToTrack,
  stepVehiclePhysics,
} from './physics';
import { CAR_GAUGE_THEMES } from './gaugesConfig';
import { detectMobileTouchDevice } from './mobileDetect';
import { exportEncryptedSaveCode, importEncryptedSaveCode } from './saveTransfer';
import { DEFAULT_KEY_BINDINGS, detectKeyConflicts } from './settings';
import {
  applyRewardsToProgress,
  computeBossDuelReward,
  computeDriftReward,
  computeRaceReward,
  getAutoPresetForEvent,
  normalizeProgress,
} from './progress';
import { buildTrackSpline, checkFourWheelTrackBounds, findClosestOnTrack, resolveContinuousBarrierSegmentCheck } from './spline';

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
      angleKit: 3,
      nitro: 3,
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

test('All 23 cars compute valid realistic stats and Veyron outperforms Fabia HTP significantly', () => {
  assert.equal(CAR_ORDER.length, 23);
  const track = TRACK_CATALOG.autostrada_a4;
  const spline = buildTrackSpline(track);

  for (const id of CAR_ORDER) {
    const def = CAR_CATALOG[id];
    const stats = computeCarStats(id, createEmptyBuild(def.defaultDrivetrain), 'sandbox', DEFAULT_GIERKOWOZ_SANDBOX);
    assert.ok(stats.horsepower > 0);
    assert.ok(stats.maxSpeedKmh >= 120);
    assert.ok(getGearMaxSpeedMs(stats, 4) > getGearMaxSpeedMs(stats, 1) * 2);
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

test('Żelbet Master detects driving off the concrete edge and eliminates the racer', () => {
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

  // Step physics until fall drops below threshold and triggers elimination
  for (let i = 0; i < 90; i++) {
    stepVehiclePhysics(state, stats, emptyInputs, track, spline, 'auto', 'race', 0.03, i * 0.03, false);
  }
  assert.equal(state.fallingOff, true);
  assert.equal(state.eliminated, true);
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

test('All 12 tracks (8 race circuits + 3 drift arenas + Drift Academy) build valid closed splines', () => {
  const tracks = Object.values(TRACK_CATALOG);
  assert.equal(tracks.length, 12);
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

test('All race tracks support 8 difficulty levels and all 23 vehicles have bespoke gauge themes', () => {
  assert.equal(MAX_DIFFICULTY, 8);
  const raceTracks = Object.values(TRACK_CATALOG).filter((t) => t.eventType === 'race');
  assert.equal(raceTracks.length, 8);
  for (const t of raceTracks) {
    assert.equal(t.difficultyLabels.length, 8, `${t.id} should define 8 difficulty labels`);
  }

  const sp = buildTrackSpline(TRACK_CATALOG.nurburgring, 12);
  const rivalsLv1 = createAiRivals(sp, 1, ['Janusz', 'Seba', 'Mati'], ['bmw_e39', 'passat_b5', 'golf_5_gti']);
  const rivalsLv8 = createAiRivals(sp, 8, ['Janusz', 'Seba', 'Mati'], ['bmw_e39', 'passat_b5', 'golf_5_gti']);
  assert.equal(rivalsLv8.length, 7);
  assert.ok(rivalsLv8[0].basePaceMs > rivalsLv1[0].basePaceMs + 25);

  assert.equal(CAR_ORDER.length, 23);
  const seenBrands = new Set<string>();
  for (const carId of CAR_ORDER) {
    const theme = CAR_GAUGE_THEMES[carId];
    assert.ok(theme, `Missing gauge theme for ${carId}`);
    assert.ok(theme.clusterTitle.length > 3);
    assert.ok(theme.baseSpeedScale >= 160);
    assert.ok(theme.maxTachThousands >= 6);
    seenBrands.add(theme.clusterTitle);
  }
  assert.equal(seenBrands.size, 23, 'Every car should have a unique OEM cluster theme');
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




