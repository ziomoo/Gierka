export interface ReplayFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  h: number;
  p: number;
  r: number;
  steer: number;
  speedMs: number;
  braking: boolean;
}

export type ReplayCameraMode = 'chase' | 'trackside' | 'orbit';

export const MAX_REPLAY_FRAMES = 900; // ~45s at 20Hz

export function pushReplayFrame(frames: ReplayFrame[], frame: ReplayFrame): void {
  if (frames.length >= MAX_REPLAY_FRAMES) {
    frames.shift();
  }
  frames.push(frame);
}

export function getReplayDurationSec(frames: ReplayFrame[]): number {
  if (frames.length < 2) return 0;
  return Math.max(0, frames[frames.length - 1].t - frames[0].t);
}

function lerpAngle(a: number, b: number, alpha: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * alpha;
}

/**
 * Smoothly interpolates a ReplayFrame at playback offset `offsetSec` (0 .. durationSec).
 */
export function sampleReplayFrame(frames: ReplayFrame[], offsetSec: number): ReplayFrame | null {
  if (frames.length === 0) return null;
  if (frames.length === 1) return frames[0];

  const startT = frames[0].t;
  const endT = frames[frames.length - 1].t;
  const duration = Math.max(0.001, endT - startT);
  const clampedT = startT + ((((offsetSec % duration) + duration) % duration));

  // Binary search for bracketing frames
  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= clampedT) lo = mid;
    else hi = mid;
  }

  const f0 = frames[lo];
  const f1 = frames[hi];
  const span = Math.max(0.0001, f1.t - f0.t);
  const alpha = Math.max(0, Math.min(1, (clampedT - f0.t) / span));

  return {
    t: clampedT,
    x: f0.x + (f1.x - f0.x) * alpha,
    y: f0.y + (f1.y - f0.y) * alpha,
    z: f0.z + (f1.z - f0.z) * alpha,
    h: lerpAngle(f0.h, f1.h, alpha),
    p: f0.p + (f1.p - f0.p) * alpha,
    r: f0.r + (f1.r - f0.r) * alpha,
    steer: f0.steer + (f1.steer - f0.steer) * alpha,
    speedMs: f0.speedMs + (f1.speedMs - f0.speedMs) * alpha,
    braking: alpha < 0.5 ? f0.braking : f1.braking,
  };
}
