export type GamepadBrand = 'xbox' | 'playstation' | 'generic';

export interface GamepadStatus {
  connected: boolean;
  brand: GamepadBrand;
  name: string;
}

export interface GamepadGlyphs {
  throttle: string;
  brake: string;
  steer: string;
  lookCamera: string;
  handbrake: string;
  nitro: string;
  clutch: string;
  shiftUp: string;
  shiftDown: string;
  camera: string;
  recover: string;
  pause: string;
  transmission: string;
  finishDrift: string;
  confirm: string;
  back: string;
  tabPrev: string;
  tabNext: string;
  dpad: string;
}

export type GamepadMenuDir = 'up' | 'down' | 'left' | 'right' | null;

export interface GamepadSnapshot {
  connected: boolean;
  brand: GamepadBrand;
  name: string;
  throttle: number; // 0..1 analog
  brake: number; // 0..1 analog
  steer: number; // -1..1 analog with deadzone & curve
  rightStickX: number; // -1..1 analog with deadzone (garage orbit / camera look)
  rightStickY: number; // -1..1 analog with deadzone
  handbrake: boolean;
  nitro: boolean;
  clutch: boolean;
  shiftUpPressed: boolean;
  shiftDownPressed: boolean;
  cameraPressed: boolean;
  transmissionPressed: boolean;
  recoverPressed: boolean;
  finishDriftPressed: boolean;
  pausePressed: boolean;
  confirmPressed: boolean;
  backPressed: boolean;
}

export interface SpatialRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const DEFAULT_DEADZONE = 0.14;
const MENU_STICK_THRESHOLD = 0.56;

export function detectGamepadBrand(id: string): GamepadBrand {
  const s = (id || '').toLowerCase();
  if (
    s.includes('xbox') ||
    s.includes('xinput') ||
    s.includes('045e') ||
    s.includes('microsoft') ||
    s.includes('x-box')
  ) {
    return 'xbox';
  }
  if (
    s.includes('playstation') ||
    s.includes('dualshock') ||
    s.includes('dualsense') ||
    s.includes('sony') ||
    s.includes('054c') ||
    s.includes('ps4') ||
    s.includes('ps5') ||
    s.includes('sixaxis') ||
    s.includes('wireless controller')
  ) {
    return 'playstation';
  }
  return 'generic';
}

export function getGamepadBrandLabel(brand: GamepadBrand): string {
  if (brand === 'playstation') return 'PlayStation';
  if (brand === 'xbox') return 'Xbox';
  return 'Pad USB/BT';
}

export function getGamepadGlyphs(brand: GamepadBrand): GamepadGlyphs {
  if (brand === 'playstation') {
    return {
      throttle: 'R2',
      brake: 'L2',
      steer: 'LS',
      lookCamera: 'RS',
      handbrake: '✕',
      nitro: '○',
      clutch: '□',
      shiftUp: 'R1',
      shiftDown: 'L1',
      camera: '△',
      recover: 'Share',
      pause: 'Options',
      transmission: 'D-Pad ↑',
      finishDrift: 'R3',
      confirm: '✕',
      back: '○',
      tabPrev: 'L1',
      tabNext: 'R1',
      dpad: 'D-Pad',
    };
  }
  return {
    throttle: 'RT',
    brake: 'LT',
    steer: 'LS',
    lookCamera: 'RS',
    handbrake: 'A',
    nitro: 'B',
    clutch: 'X',
    shiftUp: 'RB',
    shiftDown: 'LB',
    camera: 'Y',
    recover: 'View',
    pause: 'Menu',
    transmission: 'D-Pad ↑',
    finishDrift: 'R3',
    confirm: 'A',
    back: 'B',
    tabPrev: 'LB',
    tabNext: 'RB',
    dpad: 'D-Pad',
  };
}

export function applyStickDeadzone(raw: number, deadzone = DEFAULT_DEADZONE): number {
  const abs = Math.abs(raw);
  if (abs <= deadzone) return 0;
  const scaled = (abs - deadzone) / (1 - deadzone);
  // Subtle quadratic-linear blend for crisp center precision & full lock
  const curved = scaled * 0.68 + scaled * scaled * 0.32;
  return Math.sign(raw) * Math.min(1, curved);
}

/**
 * Computes discrete menu navigation direction from W3C Standard Gamepad D-Pad & Left Stick.
 */
export function computeGamepadMenuDirection(
  axes: readonly number[],
  buttons: readonly { pressed?: boolean; value?: number }[],
): GamepadMenuDir {
  const btnPressed = (idx: number) => Boolean(buttons[idx]?.pressed || (buttons[idx]?.value ?? 0) > 0.55);
  if (btnPressed(12)) return 'up';
  if (btnPressed(13)) return 'down';
  if (btnPressed(14)) return 'left';
  if (btnPressed(15)) return 'right';

  const lx = axes[0] ?? 0;
  const ly = axes[1] ?? 0;
  const ax = Math.abs(lx);
  const ay = Math.abs(ly);
  if (Math.max(ax, ay) < MENU_STICK_THRESHOLD) return null;
  if (ax > ay) return lx > 0 ? 'right' : 'left';
  return ly > 0 ? 'down' : 'up';
}

/**
 * Picks the best spatial navigation target in a cardinal direction from currentRect.
 * Returns the candidate index or -1 if no candidate exists in that direction.
 */
export function pickSpatialCandidate(
  current: SpatialRect,
  candidates: readonly SpatialRect[],
  dir: Exclude<GamepadMenuDir, null>,
): number {
  const cx = (current.left + current.right) * 0.5;
  const cy = (current.top + current.bottom) * 0.5;

  let bestIdx = -1;
  let bestScore = Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const r = candidates[i];
    const tx = (r.left + r.right) * 0.5;
    const ty = (r.top + r.bottom) * 0.5;
    const dx = tx - cx;
    const dy = ty - cy;

    let primary = 0;
    let secondary = 0;
    let overlap = false;

    if (dir === 'right') {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
      overlap = r.bottom > current.top + 4 && r.top < current.bottom - 4;
    } else if (dir === 'left') {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
      overlap = r.bottom > current.top + 4 && r.top < current.bottom - 4;
    } else if (dir === 'down') {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
      overlap = r.right > current.left + 4 && r.left < current.right - 4;
    } else {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
      overlap = r.right > current.left + 4 && r.left < current.right - 4;
    }

    // Strongly favor aligned candidates sharing a row/column band
    const perpPenalty = overlap ? 0.65 : 2.35;
    const score = primary + secondary * perpPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

export class GamepadManager {
  private prevButtons = new Set<number>();

  private isButtonJustPressed(gp: Gamepad, idx: number): boolean {
    const pressed = Boolean(gp.buttons[idx]?.pressed || (gp.buttons[idx]?.value ?? 0) > 0.55);
    return pressed && !this.prevButtons.has(idx);
  }

  public getActiveGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    const list = navigator.getGamepads();
    for (let i = 0; i < list.length; i++) {
      const gp = list[i];
      if (gp && gp.connected) return gp;
    }
    return null;
  }

  public getStatus(): GamepadStatus {
    const gp = this.getActiveGamepad();
    if (!gp) {
      return { connected: false, brand: 'generic', name: '' };
    }
    return {
      connected: true,
      brand: detectGamepadBrand(gp.id),
      name: gp.id,
    };
  }

  public poll(sensitivity = 1.0): GamepadSnapshot {
    const gp = this.getActiveGamepad();
    if (!gp) {
      this.prevButtons.clear();
      return {
        connected: false,
        brand: 'generic',
        name: '',
        throttle: 0,
        brake: 0,
        steer: 0,
        rightStickX: 0,
        rightStickY: 0,
        handbrake: false,
        nitro: false,
        clutch: false,
        shiftUpPressed: false,
        shiftDownPressed: false,
        cameraPressed: false,
        transmissionPressed: false,
        recoverPressed: false,
        finishDriftPressed: false,
        pausePressed: false,
        confirmPressed: false,
        backPressed: false,
      };
    }

    const brand = detectGamepadBrand(gp.id);
    // Standard XInput / PlayStation mapping (W3C Standard Gamepad)
    const rawStickX = gp.axes[0] ?? 0;
    const rawRightX = gp.axes[2] ?? 0;
    const rawRightY = gp.axes[3] ?? 0;
    const dpadLeft = Boolean(gp.buttons[14]?.pressed);
    const dpadRight = Boolean(gp.buttons[15]?.pressed);
    let steer = applyStickDeadzone(rawStickX) * Math.max(0.65, Math.min(1.4, sensitivity));
    if (Math.abs(steer) < 0.05) {
      if (dpadLeft) steer = -1;
      else if (dpadRight) steer = 1;
    }
    steer = Math.max(-1, Math.min(1, steer));

    const rightStickX = applyStickDeadzone(rawRightX, 0.16);
    const rightStickY = applyStickDeadzone(rawRightY, 0.16);

    const triggerThrottle = gp.buttons[7]?.value ?? 0;
    const triggerBrake = gp.buttons[6]?.value ?? 0;
    const throttle = triggerThrottle > 0.04 ? Math.min(1, triggerThrottle) : 0;
    const brake = triggerBrake > 0.04 ? Math.min(1, triggerBrake) : 0;

    const handbrake = Boolean(gp.buttons[0]?.pressed); // A / Cross
    const nitro = Boolean(gp.buttons[1]?.pressed); // B / Circle
    const clutch = Boolean(gp.buttons[2]?.pressed); // X / Square

    const shiftUpPressed = this.isButtonJustPressed(gp, 5); // RB / R1
    const shiftDownPressed = this.isButtonJustPressed(gp, 4); // LB / L1
    const cameraPressed = this.isButtonJustPressed(gp, 3); // Y / Triangle
    const transmissionPressed = this.isButtonJustPressed(gp, 12); // D-Pad Up
    const recoverPressed = this.isButtonJustPressed(gp, 8) || this.isButtonJustPressed(gp, 13); // Select/Share or D-Pad Down
    const finishDriftPressed = this.isButtonJustPressed(gp, 11); // R3 (Right Stick Click)
    const pausePressed = this.isButtonJustPressed(gp, 9); // Start / Options
    const confirmPressed = this.isButtonJustPressed(gp, 9) || this.isButtonJustPressed(gp, 0);
    const backPressed = this.isButtonJustPressed(gp, 1);

    // Update edge state for next poll
    this.prevButtons.clear();
    for (let i = 0; i < gp.buttons.length; i++) {
      if (gp.buttons[i]?.pressed || (gp.buttons[i]?.value ?? 0) > 0.55) {
        this.prevButtons.add(i);
      }
    }

    return {
      connected: true,
      brand,
      name: gp.id,
      throttle,
      brake,
      steer,
      rightStickX,
      rightStickY,
      handbrake,
      nitro,
      clutch,
      shiftUpPressed,
      shiftDownPressed,
      cameraPressed,
      transmissionPressed,
      recoverPressed,
      finishDriftPressed,
      pausePressed,
      confirmPressed,
      backPressed,
    };
  }

  public rumble(weakMagnitude: number, strongMagnitude: number, durationMs = 140): void {
    const gp = this.getActiveGamepad() as (Gamepad & {
      vibrationActuator?: {
        playEffect?: (
          type: string,
          params: { duration: number; weakMagnitude: number; strongMagnitude: number },
        ) => Promise<string>;
      };
    }) | null;
    if (!gp?.vibrationActuator?.playEffect) return;
    try {
      void gp.vibrationActuator.playEffect('dual-rumble', {
        duration: durationMs,
        weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
        strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
      });
    } catch {
      // Ignore browsers that block or omit haptic feedback
    }
  }
}

export function triggerGamepadRumble(weakMagnitude: number, strongMagnitude: number, durationMs = 120): void {
  const manager = new GamepadManager();
  manager.rumble(weakMagnitude, strongMagnitude, durationMs);
}
