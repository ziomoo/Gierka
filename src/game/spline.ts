import { SurfaceType, TrackDefinition, TrackObstacle, TrackPoint } from './types';

export interface SplineSample {
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x
  ty: number; // unit tangent y
  tz: number; // unit tangent z
  rx: number; // unit right vector x (perpendicular to tangent in XZ)
  rz: number; // unit right vector z
  distFromStart: number;
  t: number; // 0..1 normalized along loop
  curvature: number; // signed turn tightness rad/sample
}

export interface BarrierSegmentGeometry {
  segIdx: number;
  side: -1 | 1;
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  nx: number; // outward normal x (pointing away from track center)
  nz: number; // outward normal z
  tx: number;
  tz: number;
  length: number;
}

export interface TrackSpline {
  samples: SplineSample[];
  totalLength: number;
  roadWidth: number;
  halfWidth: number;
  leftRail: TrackPoint[];
  rightRail: TrackPoint[];
  barrierSegments: BarrierSegmentGeometry[];
  barrierSegmentCount: number;
}

export const BARRIER_SEGMENT_METERS = 7.5;

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function buildOffsetRail(samples: SplineSample[], halfWidth: number, side: -1 | 1, offsetOut: number): TrackPoint[] {
  const n = samples.length;
  const targetOffset = halfWidth + offsetOut;
  const minClearanceFromRoad = halfWidth + 1.35;

  // Initial perpendicular offset points
  const pts: TrackPoint[] = samples.map((s) => ({
    x: s.x + s.rx * side * targetOffset,
    y: s.y,
    z: s.z + s.rz * side * targetOffset,
  }));

  // Enforce safe clearance on tight inside corners so rails never invert or poke into roadway
  for (let pass = 0; pass < 3; pass++) {
    const nextPts: TrackPoint[] = pts.map((p) => ({ ...p }));
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const cur = pts[i];
      const next = pts[(i + 1) % n];
      const s = samples[i];

      // Smooth sharpness while preserving elevation s.y
      const smX = prev.x * 0.22 + cur.x * 0.56 + next.x * 0.22;
      const smZ = prev.z * 0.22 + cur.z * 0.56 + next.z * 0.22;

      // Push outward if too close to any nearby centerline sample (prevents inner-corner protrusion!)
      let pushX = smX;
      let pushZ = smZ;
      for (let off = -14; off <= 14; off++) {
        const sj = samples[(i + off + n) % n];
        const dx = pushX - sj.x;
        const dz = pushZ - sj.z;
        const d = Math.hypot(dx, dz);
        if (d < minClearanceFromRoad) {
          if (d > 0.01) {
            const scale = minClearanceFromRoad / d;
            pushX = sj.x + dx * scale;
            pushZ = sj.z + dz * scale;
          } else {
            pushX = s.x + s.rx * side * targetOffset;
            pushZ = s.z + s.rz * side * targetOffset;
          }
        }
      }
      nextPts[i] = { x: pushX, y: s.y, z: pushZ };
    }
    for (let i = 0; i < n; i++) pts[i] = nextPts[i];
  }

  return pts;
}

export function buildTrackSpline(track: TrackDefinition, subdivisionsPerSegment = 24): TrackSpline {
  const pts = track.controlPoints;
  const n = pts.length;
  const raw: TrackPoint[] = [];

  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];

    for (let s = 0; s < subdivisionsPerSegment; s++) {
      const t = s / subdivisionsPerSegment;
      raw.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
        z: catmullRom(p0.z, p1.z, p2.z, p3.z, t),
      });
    }
  }

  const samples: SplineSample[] = [];
  let totalLength = 0;
  const count = raw.length;

  for (let i = 0; i < count; i++) {
    const cur = raw[i];
    const next = raw[(i + 1) % count];
    const prev = raw[(i - 1 + count) % count];

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dy, dz) || 1;

    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;

    const xzLen = Math.hypot(tx, tz) || 1;
    const rx = -tz / xzLen;
    const rz = tx / xzLen;

    samples.push({
      x: cur.x,
      y: cur.y,
      z: cur.z,
      tx,
      ty,
      tz,
      rx,
      rz,
      distFromStart: totalLength,
      t: i / count,
      curvature: 0,
    });

    totalLength += Math.hypot(next.x - cur.x, next.y - cur.y, next.z - cur.z);
  }

  // Compute signed curvature per sample
  for (let i = 0; i < count; i++) {
    const sA = samples[(i - 3 + count) % count];
    const sB = samples[(i + 3) % count];
    const cross = sA.tx * sB.tz - sA.tz * sB.tx;
    samples[i].curvature = cross;
  }

  const halfWidth = track.roadWidth / 2;
  const offsetOut = track.eventType === 'drift' ? 7.5 : 2.6;
  const leftRail = buildOffsetRail(samples, halfWidth, -1, offsetOut);
  const rightRail = buildOffsetRail(samples, halfWidth, 1, offsetOut);

  const segCount = Math.max(12, Math.round(totalLength / BARRIER_SEGMENT_METERS));
  const barrierSegments: BarrierSegmentGeometry[] = [];
  for (let segIdx = 0; segIdx < segCount; segIdx++) {
    const i0 = Math.floor((segIdx / segCount) * count) % count;
    const i1 = Math.floor(((segIdx + 1) / segCount) * count) % count;
    const sMid = samples[Math.floor(((segIdx + 0.5) / segCount) * count) % count];

    for (const side of [-1, 1] as const) {
      const rail = side < 0 ? leftRail : rightRail;
      const a = rail[i0];
      const b = rail[i1];
      const segDx = b.x - a.x;
      const segDz = b.z - a.z;
      const segLen = Math.hypot(segDx, segDz) || 1;
      const tx = segDx / segLen;
      const tz = segDz / segLen;
      // Right vector of A->B in XZ; align outward normal away from centerline sMid
      let nx = -tz;
      let nz = tx;
      const midX = (a.x + b.x) * 0.5;
      const midZ = (a.z + b.z) * 0.5;
      if (nx * (midX - sMid.x) + nz * (midZ - sMid.z) < 0) {
        nx = -nx;
        nz = -nz;
      }
      barrierSegments.push({
        segIdx,
        side,
        ax: a.x,
        ay: a.y,
        az: a.z,
        bx: b.x,
        by: b.y,
        bz: b.z,
        nx,
        nz,
        tx,
        tz,
        length: Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z),
      });
    }
  }

  return {
    samples,
    totalLength,
    roadWidth: track.roadWidth,
    halfWidth,
    leftRail,
    rightRail,
    barrierSegments,
    barrierSegmentCount: segCount,
  };
}

export interface ClosestTrackResult {
  sampleIndex: number;
  sample: SplineSample;
  lateralOffset: number;
  absLateral: number;
  groundY: number;
  distSq: number;
  nearEdge: boolean;
  offTrack: boolean;
  fellOffZelbet: boolean;
}

export function findClosestOnTrack(
  spline: TrackSpline,
  x: number,
  z: number,
  isElevatedZelbet: boolean,
  hintIndex?: number,
): ClosestTrackResult {
  const { samples, halfWidth } = spline;
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < n) {
    // Tight continuity window prevents jumping across close loops/switchbacks
    const window = 26;
    for (let offset = -window; offset <= window; offset++) {
      const idx = (hintIndex + offset + n) % n;
      const s = samples[idx];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }
    if (bestDistSq > (halfWidth + 28) * (halfWidth + 28)) {
      bestDistSq = Infinity;
      for (let i = 0; i < n; i++) {
        const s = samples[i];
        const dx = x - s.x;
        const dz = z - s.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  const sample = samples[bestIdx];
  const prevS = samples[(bestIdx - 1 + n) % n];
  const nextS = samples[(bestIdx + 1) % n];

  // Smooth linear height interpolation along the spline segment to eliminate stair-step hopping/bouncing
  const relX = x - sample.x;
  const relZ = z - sample.z;
  const along = relX * sample.tx + relZ * sample.tz;
  let interpY = sample.y;
  if (along >= 0) {
    const segDx = nextS.x - sample.x;
    const segDz = nextS.z - sample.z;
    const segLen = Math.hypot(segDx, segDz);
    if (segLen > 0.05) {
      const frac = Math.max(0, Math.min(1, along / segLen));
      interpY = sample.y + (nextS.y - sample.y) * frac;
    }
  } else {
    const segDx = sample.x - prevS.x;
    const segDz = sample.z - prevS.z;
    const segLen = Math.hypot(segDx, segDz);
    if (segLen > 0.05) {
      const frac = Math.max(0, Math.min(1, -along / segLen));
      interpY = sample.y + (prevS.y - sample.y) * frac;
    }
  }

  const lateralOffset = relX * sample.rx + relZ * sample.rz;
  const absLateral = Math.abs(lateralOffset);

  const edgeThreshold = halfWidth - 2.6;
  const nearEdge = absLateral >= edgeThreshold && absLateral <= halfWidth + 0.6;
  const offTrack = absLateral > halfWidth + 0.5;
  const fellOffZelbet = isElevatedZelbet && absLateral > halfWidth + 1.1;

  return {
    sampleIndex: bestIdx,
    sample,
    lateralOffset,
    absLateral,
    groundY: interpY,
    distSq: bestDistSq,
    nearEdge,
    offTrack,
    fellOffZelbet,
  };
}

export const PARKING_BESTIA_LOT_BOUNDS = {
  minX: -168,
  maxX: 188,
  minZ: -204,
  maxZ: 26,
} as const;

export function isWetAsphaltZone(track: TrackDefinition, sampleT: number): boolean {
  if (track.eventType !== 'race') return false;
  if (track.theme === 'nurburgring') {
    return (sampleT > 0.34 && sampleT < 0.43) || (sampleT > 0.66 && sampleT < 0.74);
  }
  if (track.theme === 'coastal_hel') {
    return (sampleT > 0.48 && sampleT < 0.56);
  }
  if (track.theme === 'mazury_lake') {
    return (sampleT > 0.18 && sampleT < 0.27) || (sampleT > 0.62 && sampleT < 0.70);
  }
  if (track.theme === 'bieszczady') {
    return sampleT > 0.44 && sampleT < 0.53;
  }
  if (track.theme === 'katowice_night') {
    return (sampleT > 0.22 && sampleT < 0.29) || (sampleT > 0.78 && sampleT < 0.84);
  }
  return false;
}

export function getSurfaceForWheel(
  track: TrackDefinition,
  spline: TrackSpline,
  wx: number,
  wz: number,
  hintIndex: number,
): { surface: SurfaceType; offTrackWheel: boolean; absLateral: number; lateralOffset: number } {
  const info = findClosestOnTrack(spline, wx, wz, track.isElevatedZelbet, hintIndex);
  if (track.id === 'parking_bestia_home') {
    const insideLot =
      wx >= PARKING_BESTIA_LOT_BOUNDS.minX &&
      wx <= PARKING_BESTIA_LOT_BOUNDS.maxX &&
      wz >= PARKING_BESTIA_LOT_BOUNDS.minZ &&
      wz <= PARKING_BESTIA_LOT_BOUNDS.maxZ;
    return {
      surface: 'dry_asphalt',
      offTrackWheel: !insideLot,
      absLateral: info.absLateral,
      lateralOffset: info.lateralOffset,
    };
  }
  const curbTolerance = spline.halfWidth + 0.55;
  if (info.absLateral <= curbTolerance) {
    if (track.isElevatedZelbet) {
      return { surface: 'zelbet', offTrackWheel: false, absLateral: info.absLateral, lateralOffset: info.lateralOffset };
    }
    const wet = info.absLateral <= spline.halfWidth && isWetAsphaltZone(track, info.sample.t);
    return {
      surface: wet ? 'wet_asphalt' : 'dry_asphalt',
      offTrackWheel: false,
      absLateral: info.absLateral,
      lateralOffset: info.lateralOffset,
    };
  }

  if (track.theme === 'coastal_hel') {
    if (info.absLateral > spline.halfWidth + 13.5) {
      return { surface: 'water', offTrackWheel: true, absLateral: info.absLateral, lateralOffset: info.lateralOffset };
    }
    return { surface: 'sand', offTrackWheel: true, absLateral: info.absLateral, lateralOffset: info.lateralOffset };
  }

  if (
    track.theme === 'highway_a4' ||
    track.theme === 'katowice_night' ||
    track.theme === 'nowa_huta'
  ) {
    return { surface: 'gravel', offTrackWheel: true, absLateral: info.absLateral, lateralOffset: info.lateralOffset };
  }

  if (track.isElevatedZelbet) {
    return { surface: 'zelbet', offTrackWheel: true, absLateral: info.absLateral, lateralOffset: info.lateralOffset };
  }

  return { surface: 'grass', offTrackWheel: true, absLateral: info.absLateral, lateralOffset: info.lateralOffset };
}

export interface FourWheelBoundsResult {
  wheelSurfaces: [SurfaceType, SurfaceType, SurfaceType, SurfaceType]; // FL, FR, RL, RR
  allWheelsOffTrack: boolean;
  offTrackWheelCount: number;
  dominantSurface: SurfaceType;
}

export function checkFourWheelTrackBounds(
  track: TrackDefinition,
  spline: TrackSpline,
  x: number,
  z: number,
  heading: number,
  wheelBase: number,
  trackWidth: number,
  hintIndex: number,
): FourWheelBoundsResult {
  const fwdX = Math.cos(heading);
  const fwdZ = Math.sin(heading);
  const rightX = -fwdZ;
  const rightZ = fwdX;
  const hx = wheelBase * 0.48;
  const hz = trackWidth * 0.48;

  const corners: Array<[number, number]> = [
    [x + fwdX * hx - rightX * hz, z + fwdZ * hx - rightZ * hz], // FL
    [x + fwdX * hx + rightX * hz, z + fwdZ * hx + rightZ * hz], // FR
    [x - fwdX * hx - rightX * hz, z - fwdZ * hx - rightZ * hz], // RL
    [x - fwdX * hx + rightX * hz, z - fwdZ * hx + rightZ * hz], // RR
  ];

  const surfaces: SurfaceType[] = [];
  let offCount = 0;
  for (const [wx, wz] of corners) {
    const res = getSurfaceForWheel(track, spline, wx, wz, hintIndex);
    surfaces.push(res.surface);
    if (res.offTrackWheel) offCount += 1;
  }

  const centerInfo = getSurfaceForWheel(track, spline, x, z, hintIndex);
  return {
    wheelSurfaces: surfaces as [SurfaceType, SurfaceType, SurfaceType, SurfaceType],
    allWheelsOffTrack: offCount === 4,
    offTrackWheelCount: offCount,
    dominantSurface: offCount >= 3 ? surfaces.find((s) => s !== 'dry_asphalt' && s !== 'zelbet') ?? centerInfo.surface : centerInfo.surface,
  };
}

export function resolveContinuousBarrierSegmentCheck(
  spline: TrackSpline,
  x: number,
  z: number,
  sampleIndex: number,
  side: -1 | 1,
): { segIdx: number; railDist: number; closestX: number; closestZ: number; nx: number; nz: number; tx: number; tz: number } {
  const segCount = spline.barrierSegmentCount;
  const approxSeg = Math.floor((sampleIndex / Math.max(1, spline.samples.length)) * segCount) % segCount;

  let bestDist = Infinity;
  let bestHit = spline.barrierSegments[approxSeg * 2 + (side > 0 ? 1 : 0)];
  let bestQx = bestHit.ax;
  let bestQz = bestHit.az;

  for (let off = -2; off <= 2; off++) {
    const sIdx = (approxSeg + off + segCount) % segCount;
    const seg = spline.barrierSegments[sIdx * 2 + (side > 0 ? 1 : 0)];
    const abx = seg.bx - seg.ax;
    const abz = seg.bz - seg.az;
    const abLenSq = abx * abx + abz * abz || 1;
    const tProj = Math.max(0, Math.min(1, ((x - seg.ax) * abx + (z - seg.az) * abz) / abLenSq));
    const qx = seg.ax + abx * tProj;
    const qz = seg.az + abz * tProj;
    const dist = Math.hypot(x - qx, z - qz);
    if (dist < bestDist) {
      bestDist = dist;
      bestHit = seg;
      bestQx = qx;
      bestQz = qz;
    }
  }

  return {
    segIdx: bestHit.segIdx,
    railDist: bestDist,
    closestX: bestQx,
    closestZ: bestQz,
    nx: bestHit.nx,
    nz: bestHit.nz,
    tx: bestHit.tx,
    tz: bestHit.tz,
  };
}

export function getUpcomingTurnWarning(
  spline: TrackSpline,
  sampleIndex: number,
  carSpeedMs: number,
): { hint: string | null; suggestedSpeedKmh: number | null; direction: 'left' | 'right' | null; urgency: number } {
  const n = spline.samples.length;
  const lookDistSamples = Math.max(10, Math.min(28, Math.round((carSpeedMs * 1.65) / 3)));
  let peakCurv = 0;
  let peakOffset = 0;
  for (let i = 3; i <= lookDistSamples; i++) {
    const s = spline.samples[(sampleIndex + i) % n];
    if (Math.abs(s.curvature) > Math.abs(peakCurv)) {
      peakCurv = s.curvature;
      peakOffset = i;
    }
  }

  const absC = Math.abs(peakCurv);
  if (absC < 0.08) {
    return { hint: null, suggestedSpeedKmh: null, direction: null, urgency: 0 };
  }
  const direction: 'left' | 'right' = peakCurv > 0 ? 'right' : 'left';
  const dirLabel = direction === 'right' ? 'W PRAWO' : 'W LEWO';
  const speedKmh = carSpeedMs * 3.6;

  let suggested = 165;
  let hint = `SZYBKI ŁUK ${dirLabel}`;
  if (absC >= 0.24) {
    suggested = 75;
    hint = `NAWRÓT ${dirLabel} — HAMUJ!`;
  } else if (absC >= 0.14) {
    suggested = 115;
    hint = `OSTRY ZAKRĘT ${dirLabel}`;
  }

  const overspeed = (speedKmh - suggested) / Math.max(25, suggested * 0.42);
  const proxBoost = 1 - Math.min(1, peakOffset / Math.max(1, lookDistSamples));
  const urgency = Math.max(0, Math.min(1, overspeed * 0.72 + (overspeed > 0 ? proxBoost * 0.38 : 0)));

  return { hint, suggestedSpeedKmh: suggested, direction, urgency };
}

export function checkObstaclesProximity(
  x: number,
  z: number,
  carRadius: number,
  obstacles: TrackObstacle[],
): {
  collided: TrackObstacle | null;
  pushX: number;
  pushZ: number;
  nearObstacle: TrackObstacle | null;
  nearDistance: number;
} {
  let collided: TrackObstacle | null = null;
  let pushX = 0;
  let pushZ = 0;
  let nearObstacle: TrackObstacle | null = null;
  let nearDistance = Infinity;

  for (const obs of obstacles) {
    const dx = x - obs.x;
    const dz = z - obs.z;
    const dist = Math.hypot(dx, dz);
    const minDist = obs.radius + carRadius;

    if (dist < minDist) {
      collided = obs;
      const nx = dist > 0.001 ? dx / dist : 1;
      const nz = dist > 0.001 ? dz / dist : 0;
      const overlap = minDist - dist;
      pushX += nx * overlap;
      pushZ += nz * overlap;
    } else {
      const clearance = dist - minDist;
      if (clearance < 3.6 && clearance < nearDistance) {
        nearDistance = clearance;
        nearObstacle = obs;
      }
    }
  }

  return { collided, pushX, pushZ, nearObstacle, nearDistance };
}
