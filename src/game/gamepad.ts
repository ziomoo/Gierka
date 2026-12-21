export type GamepadBrand = 'xbox' | 'playstation' | 'generic';

export interface GamepadGlyphs {
  throttle: string;
  brake: string;
  handbrake: string;
  nitro: string;
  clutch: string;
  shiftUp: string;
  shiftDown: string;
  camera: string;
  recover: string;
  pause: string;
  transmission: string;
}

export interface GamepadSnapshot {
  connected: boolean;
  brand: GamepadBrand;
  name: string;
  throttle: number; // 0..1 analog
  brake: number; // 0..1 analog
  steer: number; // -1..1 analog with deadzone & curve
  handbrake: boolean;
  nitro: boolean;
  clutch: boolean;
  shiftUpPressed: boolean;
  shiftDownPressed: boolean;
  cameraPressed: boolean;
  transmissionPressed: boolean;
  recoverPressed: boolean;
  pausePressed: boolean;
  confirmPressed: boolean;
}

const DEFAULT_DEADZONE = 0.14;

export function detectGamepadBrand(id: string): GamepadBrand {
  const s = (id || '').toLowerCase();
  if (s.includes('xbox') || s.includes('xinput') || s.includes('045e') || s.includes('microsoft')) {
    return 'xbox';
  }
  if (
    s.includes('playstation') ||
    s.includes('dualshock') ||
    s.includes('dualsense') ||
    s.includes('sony') ||
    s.includes('054c') ||
    s.includes('wireless controller')
  ) {
    return 'playstation';
  }
  return 'generic';
}

export function getGamepadGlyphs(brand: GamepadBrand): GamepadGlyphs {
  if (brand === 'playstation') {
    return {
      throttle: 'R2',
      brake: 'L2',
      handbrake: '✕',
      nitro: '○',
      clutch: '□',
      shiftUp: 'R1',
      shiftDown: 'L1',
      camera: '△',
      recover: 'Share',
      pause: 'Options',
      transmission: '↑',
    };
  }
  return {
    throttle: 'RT',
    brake: 'LT',
    handbrake: 'A',
    nitro: 'B',
    clutch: 'X',
    shiftUp: 'RB',
    shiftDown: 'LB',
    camera: 'Y',
    recover: 'View',
    pause: 'Menu',
    transmission: '↑',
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
        handbrake: false,
        nitro: false,
        clutch: false,
        shiftUpPressed: false,
        shiftDownPressed: false,
        cameraPressed: false,
        transmissionPressed: false,
        recoverPressed: false,
        pausePressed: false,
        confirmPressed: false,
      };
    }

    const brand = detectGamepadBrand(gp.id);
    // Standard XInput / PlayStation mapping (W3C Standard Gamepad)
    const rawStickX = gp.axes[0] ?? 0;
    const dpadLeft = Boolean(gp.buttons[14]?.pressed);
    const dpadRight = Boolean(gp.buttons[15]?.pressed);
    let steer = applyStickDeadzone(rawStickX) * Math.max(0.65, Math.min(1.4, sensitivity));
    if (Math.abs(steer) < 0.05) {
      if (dpadLeft) steer = -1;
      else if (dpadRight) steer = 1;
    }
    steer = Math.max(-1, Math.min(1, steer));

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
    const pausePressed = this.isButtonJustPressed(gp, 9); // Start / Options
    const confirmPressed = this.isButtonJustPressed(gp, 9) || this.isButtonJustPressed(gp, 0);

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
      handbrake,
      nitro,
      clutch,
      shiftUpPressed,
      shiftDownPressed,
      cameraPressed,
      transmissionPressed,
      recoverPressed,
      pausePressed,
      confirmPressed,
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
