import { CAR_CATALOG, TRACK_CATALOG } from './catalog';
import { BonusObjectiveDef, CarId, DecalStyle, TrackId, TrackPoint } from './types';

export const DECAL_STYLES: Array<{ id: DecalStyle; label: string; desc: string }> = [
  { id: 'none', label: 'Brak', desc: 'Czysty lakier' },
  { id: 'racing_stripes', label: 'Pasy Wyścigowe', desc: 'Podwójny pas przez maskę i dach' },
  { id: 'side_band', label: 'Pas Boczny', desc: 'Sportowy pas wzdłuż drzwi' },
  { id: 'number_circle', label: 'Koło Startowe', desc: 'Klasyczne okrągłe pole startowe' },
  { id: 'zelbet_chevron', label: 'Szewron ŻELBET', desc: 'V-kształtny akcent na masce' },
  { id: 'hazard', label: 'Pasy Budowlane', desc: 'Ostrzegawcze paski na zderzakach' },
];

export const RIM_COLOR_SWATCHES = [
  { name: 'Srebro Alloy', hex: '#cbd5e1' },
  { name: 'Czerń Satin', hex: '#1e293b' },
  { name: 'Złoto Rally', hex: '#eab308' },
  { name: 'Brąz TE37', hex: '#92400e' },
  { name: 'Biel Motorsport', hex: '#f8fafc' },
  { name: 'Grafit Gunmetal', hex: '#475569' },
  { name: 'Czerwień Anoda', hex: '#dc2626' },
  { name: 'Błękit Track', hex: '#0284c7' },
];

export const DECAL_COLOR_SWATCHES = [
  { name: 'Biel', hex: '#f8fafc' },
  { name: 'Żółć ŻELBET', hex: '#f59e0b' },
  { name: 'Czerń', hex: '#0f172a' },
  { name: 'Czerwień', hex: '#ef4444' },
  { name: 'Błękit', hex: '#38bdf8' },
  { name: 'Limonka', hex: '#84cc16' },
  { name: 'Magenta', hex: '#e879f9' },
];

const WIN_CAR_BY_TRACK: Partial<Record<TrackId, CarId>> = {
  pierzchaly_ring: 'kret_13',
  hel_lagoon: 'golf_5_gti',
  mazury_rally: 'dacia_duster',
  nowa_huta_loop: 'bmw_e39',
  katowice_spodek: 'toyota_supra_mk4',
  silesia_ring_gp: 'audi_tt',
  autostrada_a4: 'porsche_911_gt3rs',
  bieszczady_switchbacks: 'wilk_rs',
  tatry_morskie: 'ferrari_sf90',
  nurburgring: 'husar_x',
  zelbet_master: 'barka_6x6',
  parking_bestia_home: 'toyota_gt86',
  parking_galeria: 'hyundai_i30n',
  zelbet_track: 'bmw_e39',
};

/**
 * Generates deterministic bonus side objectives for each track.
 */
export function getBonusObjectivesForTrack(trackId: TrackId): BonusObjectiveDef[] {
  const track = TRACK_CATALOG[trackId];
  if (!track || trackId === 'drift_academy') return [];
  const mult = track.rewardMultiplier;

  if (track.eventType === 'drift') {
    return [
      {
        id: `${trackId}:drift_12s`,
        trackId,
        kind: 'drift_seconds',
        title: 'Długi ślizg',
        description: 'Utrzymaj kontrolowany drift łącznie przez 8 sek.',
        targetSec: 8,
        rewardCash: Math.round(4500 * mult),
        rewardXp: Math.round(220 * mult),
      },
      {
        id: `${trackId}:no_penalty`,
        trackId,
        kind: 'no_penalty',
        title: 'Czysty przejazd',
        description: 'Ukończ sesję bez resetu na tor i bez kary.',
        rewardCash: Math.round(3500 * mult),
        rewardXp: Math.round(180 * mult),
      },
    ];
  }

  const targetCarId = WIN_CAR_BY_TRACK[trackId] ?? 'fiat_126p';
  const carName = CAR_CATALOG[targetCarId]?.shortName ?? targetCarId;

  return [
    {
      id: `${trackId}:no_penalty`,
      trackId,
      kind: 'no_penalty',
      title: 'Zero kar',
      description: 'Ukończ wyścig bez kar czasowych (bez wypadnięcia / resetu).',
      rewardCash: Math.round(5000 * mult),
      rewardXp: Math.round(250 * mult),
    },
    {
      id: `${trackId}:win_${targetCarId}`,
      trackId,
      kind: 'win_with_car',
      title: `Wygrana: ${carName}`,
      description: `Zajmij 1. miejsce jadąc autem ${carName}.`,
      targetCarId,
      rewardCash: Math.round(8500 * mult),
      rewardXp: Math.round(400 * mult),
    },
    {
      id: `${trackId}:drift_5s`,
      trackId,
      kind: 'drift_seconds',
      title: 'Królewski poślizg',
      description: 'Jedź bokiem (drift) łącznie przez co najmniej 5 sek.',
      targetSec: 5,
      rewardCash: Math.round(4000 * mult),
      rewardXp: Math.round(200 * mult),
    },
  ];
}

export function evaluateCompletedObjectives(params: {
  trackId: TrackId;
  carId: CarId;
  position: number;
  penaltySec: number;
  recoveryCount: number;
  eliminated: boolean;
  totalDriftTimeSec: number;
  alreadyCompleted: string[];
}): { newlyCompleted: BonusObjectiveDef[]; bonusCash: number; bonusXp: number } {
  if (params.eliminated) return { newlyCompleted: [], bonusCash: 0, bonusXp: 0 };
  const doneSet = new Set(params.alreadyCompleted);
  const defs = getBonusObjectivesForTrack(params.trackId);
  const newlyCompleted: BonusObjectiveDef[] = [];

  for (const obj of defs) {
    if (doneSet.has(obj.id)) continue;
    let passed = false;
    if (obj.kind === 'no_penalty') {
      passed = params.penaltySec <= 0.01 && params.recoveryCount === 0;
    } else if (obj.kind === 'win_with_car') {
      passed = params.position === 1 && params.carId === obj.targetCarId;
    } else if (obj.kind === 'drift_seconds') {
      passed = params.totalDriftTimeSec >= (obj.targetSec ?? 5);
    } else if (obj.kind === 'clean_laps') {
      passed = params.recoveryCount === 0 && params.penaltySec === 0;
    }
    if (passed) newlyCompleted.push(obj);
  }

  return {
    newlyCompleted,
    bonusCash: newlyCompleted.reduce((acc, o) => acc + o.rewardCash, 0),
    bonusXp: newlyCompleted.reduce((acc, o) => acc + o.rewardXp, 0),
  };
}

export interface TrackCornerMarker {
  index: number;
  x: number;
  z: number;
  severity: 'medium' | 'hard';
  suggestedKmh: number;
  direction: 'left' | 'right';
}

/**
 * Detects difficult corners directly from track control points for pre-race SVG previews.
 */
export function extractTrackCornerMarkers(points: TrackPoint[]): TrackCornerMarker[] {
  const n = points.length;
  if (n < 5) return [];
  const markers: TrackCornerMarker[] = [];

  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    const ax = curr.x - prev.x;
    const az = curr.z - prev.z;
    const bx = next.x - curr.x;
    const bz = next.z - curr.z;
    const la = Math.hypot(ax, az);
    const lb = Math.hypot(bx, bz);
    if (la < 2 || lb < 2) continue;

    const dot = Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb)));
    const angleDeg = (Math.acos(dot) * 180) / Math.PI;
    const cross = ax * bz - az * bx;

    if (angleDeg >= 48) {
      markers.push({
        index: i,
        x: curr.x,
        z: curr.z,
        severity: angleDeg >= 72 ? 'hard' : 'medium',
        suggestedKmh: angleDeg >= 85 ? 70 : angleDeg >= 72 ? 95 : 125,
        direction: cross > 0 ? 'right' : 'left',
      });
    }
  }
  return markers;
}
