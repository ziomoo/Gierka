import { CAR_CATALOG, ENGINE_SWAP_CATALOG } from './catalog';
import { CarId, ComputedCarStats, RatingPayoutInfo } from './types';

export const MAX_CAR_RATING = 9999;

export const RATING_DIFF_FAIR_THRESHOLD = 0.15; // +15% advantage still pays 100%
export const RATING_DIFF_PENALTY_CAP = 0.50; // +50% advantage or more pays 50%
export const RATING_PENALTY_MIN_MULT = 0.50; // Half payout cap for overpowered player car

/**
 * Pure car performance rating (PI) on a 1..9999 scale.
 * Combines engine power, torque, weight-adjusted acceleration proxy, V-max,
 * aerodynamic drag (cdA), downforce, mechanical grip, brakes, and drivetrain launch.
 */
export function computeCarRating(stats: ComputedCarStats): number {
  const hp = Math.max(15, stats.horsepower);
  const torque = Math.max(20, stats.torqueNm);
  const massKg = Math.max(380, stats.massKg);
  const tons = massKg / 1000;
  const pwrToWeight = hp / tons; // KM / ton
  const trqToWeight = torque / tons; // Nm / ton
  const vmax = Math.max(60, stats.maxSpeedKmh);
  const cdA = Math.max(0.35, Math.min(2.6, stats.cdA || 0.72));
  const downforce = Math.max(0, stats.aeroDownforce || 0);
  const grip = Math.max(0.4, stats.grip || 1.0);
  const brakeForce = Math.max(2000, stats.brakeForce || 10000);
  const brakeToWeight = brakeForce / massKg;

  const dtLaunchMult =
    stats.drivetrain === 'AWD' ? 1.08 : stats.drivetrain === 'RWD' ? 1.02 : 0.96;

  // Estimated acceleration score (higher = quicker 0-100 / 0-200)
  const accelIndex = Math.pow(pwrToWeight * 0.65 + trqToWeight * 0.35, 0.76) * dtLaunchMult;
  // Aero efficiency: low cdA rewards clean fast silhouettes; downforce adds corner stability
  const aeroScore = Math.pow(0.75 / cdA, 0.45) * (1 + Math.min(0.28, downforce * 0.08));
  // Chassis handling & stopping score
  const chassisScore = Math.pow(grip, 0.55) * Math.pow(brakeToWeight / 10, 0.25);

  // Power & torque absolute presence + top speed capability
  const engineScore = Math.pow(hp, 0.64) * 1.15 + Math.pow(torque, 0.54) * 0.62;
  const speedScore = Math.pow(vmax, 0.92) * 0.36;
  const weightPenaltyFree = Math.max(0.55, Math.min(1.45, Math.pow(1250 / massKg, 0.22)));

  // Calibrated so:
  // Maluch (~42 HP) ≈ 310–420, Golf 5 GTI (~230 HP) ≈ 1250–1500,
  // Supra/Wilk RS/Żmija ≈ 1750–2900, Veyron/Husar X ≈ 3600–4800,
  // Gierkowóz 2500 HP ≈ 6800–7600, Gierkowóz 10000 HP Sandbox = 9999.
  const raw =
    (engineScore * 7.8 + accelIndex * 11.5 + speedScore * 5.2) *
    (0.40 + 0.35 * chassisScore + 0.25 * aeroScore) *
    weightPenaltyFree;

  const calibrated = Math.pow(Math.max(1, raw), 1.075) * 0.44;
  return Math.max(1, Math.min(MAX_CAR_RATING, Math.round(calibrated)));
}

/**
 * Computes approximate stock/upgraded rating for any car directly from CAR_CATALOG
 * (used for previews in Hub/Garage without instantiating a full physics state).
 */
export function computeCatalogCarRating(carId: CarId, upgradeFactor = 1.0): number {
  const c = CAR_CATALOG[carId];
  const engineName = ENGINE_SWAP_CATALOG.stock.name;
  const hp = Math.round(c.baseHp * upgradeFactor);
  const torqueNm = Math.round(c.baseTorqueNm * upgradeFactor);
  const massKg = Math.round(c.baseMassKg * (upgradeFactor > 1.05 ? 0.96 : 1.0));
  const grip = c.baseGrip * (1 + (upgradeFactor - 1) * 0.3);
  const cdA = c.isBoat ? 1.45 : c.carClass === 'hyper' ? 0.56 : c.carClass === 'super' ? 0.64 : c.carClass === 'mid' ? 0.72 : 0.80;
  const aeroDownforce = c.baseAero * (1 + (upgradeFactor - 1) * 0.25);
  const maxSpeedKmh = Math.min(
    620,
    Math.round(Math.pow((hp * 735.5) / (0.5 * 1.225 * cdA * 0.92), 1 / 3) * 3.6),
  );
  const stats: ComputedCarStats = {
    horsepower: hp,
    torqueNm,
    massKg,
    grip,
    driftSlipFactor: 1.0,
    brakeForce: c.baseBrakeForce * (1 + (upgradeFactor - 1) * 0.3),
    steeringLockDeg: c.baseSteeringLockDeg,
    aeroDownforce,
    suspensionStiffness: 1.0,
    rideHeightDrop: 0.02,
    nitroCapacity: 100,
    nitroBoostFactor: 1.25,
    drivetrain: c.defaultDrivetrain,
    maxSpeedKmh,
    redlineRpm: c.redlineRpm,
    idleRpm: c.idleRpm,
    gearRatios: c.gearRatios,
    finalDrive: c.finalDrive,
    hasTurbo: c.carClass === 'hyper' || c.carClass === 'super',
    cdA,
    wheelRadius: c.dimensions.wheelRadius,
    wheelBase: c.dimensions.wheelBase,
    trackWidth: c.dimensions.width * 0.86,
    frontWeightDist: 0.52,
    cgHeight: c.dimensions.height * 0.38,
    engineName,
    soundProfile: c.engineSoundProfile,
    wheelCount: c.wheelCount ?? 4,
    isBoat: !!c.isBoat,
    isElectric: !!c.isElectric,
  };
  return computeCarRating(stats);
}

export function getRatingTierInfo(rating: number): { code: string; label: string; color: string } {
  if (rating >= 9900) return { code: 'Z', label: 'LEGENDA', color: '#e879f9' };
  if (rating >= 4500) return { code: 'X', label: 'PROTOTYP', color: '#ef4444' };
  if (rating >= 2300) return { code: 'S', label: 'HIPER', color: '#f97316' };
  if (rating >= 1700) return { code: 'A', label: 'SUPER', color: '#f59e0b' };
  if (rating >= 1100) return { code: 'B', label: 'SPORT', color: '#eab308' };
  if (rating >= 850) return { code: 'C', label: 'STREET', color: '#22c55e' };
  if (rating >= 650) return { code: 'D', label: 'ULICA', color: '#06b6d4' };
  if (rating >= 500) return { code: 'E', label: 'KLASYK', color: '#60a5fa' };
  return { code: 'F', label: 'GRUZ', color: '#94a3b8' };
}

/**
 * Payout multiplier based on player rating vs average rival rating:
 * - 0% .. +15% advantage: fair zone -> 1.00x (no penalty)
 * - +15% .. +50% advantage: linear drop from 1.00x down to 0.50x
 * - >= +50% advantage: 0.50x (half payout)
 * - < 0% (weaker player car): every 1% weaker adds +1% cash bonus (1.0 + |diffPct|)
 */
export function computeRatingPayoutMultiplier(
  playerRating: number,
  avgRivalRating: number,
): RatingPayoutInfo {
  const safeRival = Math.max(1, avgRivalRating);
  const safePlayer = Math.max(1, playerRating);
  const diffPct = (safePlayer - safeRival) / safeRival;

  let multiplier = 1.0;
  let tier: RatingPayoutInfo['tier'] = 'fair';
  let label = 'FAIR (100% PLN)';

  if (diffPct > RATING_DIFF_FAIR_THRESHOLD) {
    if (diffPct >= RATING_DIFF_PENALTY_CAP) {
      multiplier = RATING_PENALTY_MIN_MULT;
    } else {
      const t = (diffPct - RATING_DIFF_FAIR_THRESHOLD) / (RATING_DIFF_PENALTY_CAP - RATING_DIFF_FAIR_THRESHOLD);
      multiplier = 1.0 - t * (1.0 - RATING_PENALTY_MIN_MULT);
    }
    const penPct = Math.round((1 - multiplier) * 100);
    tier = 'penalty';
    label = `-${penPct}% PLN (Przewaga)`;
  } else if (diffPct < 0) {
    multiplier = 1.0 + Math.abs(diffPct);
    const bonusPct = Math.round((multiplier - 1.0) * 100);
    tier = 'bonus';
    label = bonusPct > 0 ? `+${bonusPct}% PLN (Bonus)` : 'FAIR (100% PLN)';
  }

  return {
    playerRating: Math.round(safePlayer),
    avgRivalRating: Math.round(safeRival),
    diffPct: Number(diffPct.toFixed(4)),
    multiplier: Number(multiplier.toFixed(3)),
    tier,
    label,
  };
}

/**
 * Real rival vehicle pools by difficulty tier (1..8).
 * Deliberately independent from the player's car so players can pit a hypercar
 * against slow "piździki" (and earn half cash) or bring a Maluch vs hypercars (for big bonus).
 */
const DIFFICULTY_RIVAL_POOLS: Record<number, CarId[]> = {
  1: ['fiat_126p', 'kret_13', 'skoda_fabia_htp', 'polonez', 'suzuki_swift'],
  2: ['fiat_126p', 'kret_13', 'skoda_fabia_htp', 'polonez', 'suzuki_swift', 'opel_astra_h'],
  3: ['polonez', 'buda_20', 'suzuki_swift', 'opel_astra_h', 'passat_b5', 'toyota_gt86'],
  4: ['opel_astra_h', 'passat_b5', 'toyota_gt86', 'golf_5_gti', 'wisla_coupe', 'sokol_gt'],
  5: ['golf_5_gti', 'wisla_coupe', 'sokol_gt', 'bmw_e39', 'toyota_supra_mk4', 'audi_a8'],
  6: ['bmw_e39', 'toyota_supra_mk4', 'audi_a8', 'wilk_rs', 'zmija_track'],
  7: ['toyota_supra_mk4', 'audi_a8', 'wilk_rs', 'zmija_track', 'bugatti_veyron', 'blysk_1000'],
  8: ['wilk_rs', 'zmija_track', 'bugatti_veyron', 'blysk_1000', 'husar_x'],
};

const DIFFICULTY_SKILL_RANGES: Record<number, [number, number]> = {
  1: [0.60, 0.69],
  2: [0.68, 0.77],
  3: [0.75, 0.83],
  4: [0.81, 0.89],
  5: [0.86, 0.94],
  6: [0.91, 0.98],
  7: [0.95, 1.02],
  8: [1.00, 1.06],
};

const DIFFICULTY_UPGRADE_FACTOR: Record<number, number> = {
  1: 1.0,
  2: 1.04,
  3: 1.06,
  4: 1.08,
  5: 1.12,
  6: 1.16,
  7: 1.20,
  8: 1.26,
};

export function getRivalCarPoolForDifficulty(difficulty: number, excludeCarId?: CarId): CarId[] {
  const d = Math.max(1, Math.min(8, Math.round(difficulty)));
  const pool = DIFFICULTY_RIVAL_POOLS[d] ?? DIFFICULTY_RIVAL_POOLS[4];
  const filtered = excludeCarId ? pool.filter((id) => id !== excludeCarId) : pool;
  return filtered.length >= 3 ? filtered : pool;
}

export function getRivalSkillRangeForDifficulty(difficulty: number): [number, number] {
  const d = Math.max(1, Math.min(8, Math.round(difficulty)));
  return DIFFICULTY_SKILL_RANGES[d] ?? [0.8, 0.9];
}

export function getRivalUpgradeFactorForDifficulty(difficulty: number): number {
  const d = Math.max(1, Math.min(8, Math.round(difficulty)));
  return DIFFICULTY_UPGRADE_FACTOR[d] ?? 1.0;
}

/**
 * Estimate average rival rating for a difficulty tier (used in MainHub payout preview).
 */
export function estimateAverageRivalRatingForDifficulty(difficulty: number): number {
  const pool = getRivalCarPoolForDifficulty(difficulty);
  const upg = getRivalUpgradeFactorForDifficulty(difficulty);
  let sum = 0;
  for (const id of pool) {
    sum += computeCatalogCarRating(id, upg);
  }
  return Math.round(sum / Math.max(1, pool.length));
}
