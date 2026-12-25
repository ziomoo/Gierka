import { GameSettings, RebindAction } from './types';

export const REBIND_ACTION_ORDER: RebindAction[] = [
  'throttle',
  'brake',
  'steerLeft',
  'steerRight',
  'handbrake',
  'clutch',
  'nitro',
  'shiftUp',
  'shiftDown',
  'recover',
  'camera',
  'transmission',
];

export const REBIND_ACTION_LABELS: Record<RebindAction, string> = {
  throttle: 'Gaz',
  brake: 'Hamulec / Wsteczny',
  steerLeft: 'Skręt w lewo',
  steerRight: 'Skręt w prawo',
  handbrake: 'Hamulec ręczny',
  clutch: 'Sprzęgło (Manual)',
  nitro: 'Nitro (N2O)',
  shiftUp: 'Bieg w górę',
  shiftDown: 'Bieg w dół',
  recover: 'Wróć na tor (+5s)',
  camera: 'Zmiana kamery',
  transmission: 'Skrzynia Auto/Manual',
};

export const DEFAULT_KEY_BINDINGS: Record<RebindAction, string> = {
  throttle: 'KeyW',
  brake: 'KeyS',
  steerLeft: 'KeyA',
  steerRight: 'KeyD',
  handbrake: 'Space',
  clutch: 'ShiftLeft',
  nitro: 'KeyN',
  shiftUp: 'KeyE',
  shiftDown: 'KeyQ',
  recover: 'KeyR',
  camera: 'KeyC',
  transmission: 'KeyM',
};

export const MAX_BLOOM_STRENGTH = 0.5;
export const DEFAULT_BLOOM_STRENGTH = 0.05;

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  masterVolume: 0.75,
  musicVolume: 0.35,
  sfxVolume: 0.85,
  steeringSensitivity: 1.0,
  cameraSensitivity: 1.0,
  cameraMotionIntensity: 1.0,
  graphicsQuality: 'high',
  touchButtonScale: 1.0,
  touchOpacity: 0.88,
  touchSteerStyle: 'buttons',
  autoThrottleOnShift: true,
  forceTouchControlsOnHybrid: false,
  collisionsEnabled: true,
  dynamicRacingLine: true,
  iblEnabled: true,
  toneMappingEnabled: true,
  softShadowsEnabled: true,
  ambientOcclusionEnabled: true,
  bloomEnabled: true,
  bloomStrength: DEFAULT_BLOOM_STRENGTH,
  volumetricLightEnabled: true,
  weatherEnabled: true,
  weatherMode: 'auto',
  keyBindings: { ...DEFAULT_KEY_BINDINGS },
};

export function getGraphicsPresetPatch(quality: GameSettings['graphicsQuality']): Partial<GameSettings> {
  if (quality === 'low') {
    return {
      graphicsQuality: 'low',
      iblEnabled: true,
      toneMappingEnabled: true,
      softShadowsEnabled: false,
      ambientOcclusionEnabled: false,
      bloomEnabled: false,
      volumetricLightEnabled: false,
    };
  }
  if (quality === 'medium') {
    return {
      graphicsQuality: 'medium',
      iblEnabled: true,
      toneMappingEnabled: true,
      softShadowsEnabled: true,
      ambientOcclusionEnabled: false,
      bloomEnabled: true,
      volumetricLightEnabled: true,
    };
  }
  return {
    graphicsQuality: 'high',
    iblEnabled: true,
    toneMappingEnabled: true,
    softShadowsEnabled: true,
    ambientOcclusionEnabled: true,
    bloomEnabled: true,
    volumetricLightEnabled: true,
  };
}

export function normalizeSettings(input?: Partial<GameSettings> | null): GameSettings {
  const s = input ?? {};
  const clamp = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;

  const quality =
    s.graphicsQuality === 'low' || s.graphicsQuality === 'medium' || s.graphicsQuality === 'high'
      ? s.graphicsQuality
      : DEFAULT_GAME_SETTINGS.graphicsQuality;

  const steerStyle =
    s.touchSteerStyle === 'buttons' || s.touchSteerStyle === 'slider'
      ? s.touchSteerStyle
      : DEFAULT_GAME_SETTINGS.touchSteerStyle;

  const weatherMode =
    s.weatherMode === 'auto' ||
    s.weatherMode === 'clear' ||
    s.weatherMode === 'rain' ||
    s.weatherMode === 'fog' ||
    s.weatherMode === 'sunset' ||
    s.weatherMode === 'night'
      ? s.weatherMode
      : 'auto';

  const mergedBindings = { ...DEFAULT_KEY_BINDINGS };
  if (s.keyBindings && typeof s.keyBindings === 'object') {
    for (const action of REBIND_ACTION_ORDER) {
      const code = s.keyBindings[action];
      if (typeof code === 'string' && code.length > 0 && code.length <= 24) {
        mergedBindings[action] = code;
      }
    }
  }

  return {
    masterVolume: clamp(s.masterVolume, 0, 1, DEFAULT_GAME_SETTINGS.masterVolume),
    musicVolume: clamp(s.musicVolume, 0, 1, DEFAULT_GAME_SETTINGS.musicVolume),
    sfxVolume: clamp(s.sfxVolume, 0, 1, DEFAULT_GAME_SETTINGS.sfxVolume),
    steeringSensitivity: clamp(s.steeringSensitivity, 0.5, 1.8, DEFAULT_GAME_SETTINGS.steeringSensitivity),
    cameraSensitivity: clamp(s.cameraSensitivity, 0.5, 1.8, DEFAULT_GAME_SETTINGS.cameraSensitivity),
    cameraMotionIntensity: clamp(s.cameraMotionIntensity, 0, 1.5, DEFAULT_GAME_SETTINGS.cameraMotionIntensity ?? 1.0),
    graphicsQuality: quality,
    touchButtonScale: clamp(s.touchButtonScale, 0.75, 1.35, DEFAULT_GAME_SETTINGS.touchButtonScale),
    touchOpacity: clamp(s.touchOpacity, 0.4, 1.0, DEFAULT_GAME_SETTINGS.touchOpacity),
    touchSteerStyle: steerStyle,
    autoThrottleOnShift:
      typeof s.autoThrottleOnShift === 'boolean'
        ? s.autoThrottleOnShift
        : DEFAULT_GAME_SETTINGS.autoThrottleOnShift,
    forceTouchControlsOnHybrid:
      typeof s.forceTouchControlsOnHybrid === 'boolean'
        ? s.forceTouchControlsOnHybrid
        : DEFAULT_GAME_SETTINGS.forceTouchControlsOnHybrid,
    collisionsEnabled:
      typeof s.collisionsEnabled === 'boolean'
        ? s.collisionsEnabled
        : DEFAULT_GAME_SETTINGS.collisionsEnabled,
    dynamicRacingLine:
      typeof s.dynamicRacingLine === 'boolean'
        ? s.dynamicRacingLine
        : DEFAULT_GAME_SETTINGS.dynamicRacingLine,
    iblEnabled:
      typeof s.iblEnabled === 'boolean'
        ? s.iblEnabled
        : DEFAULT_GAME_SETTINGS.iblEnabled,
    toneMappingEnabled:
      typeof s.toneMappingEnabled === 'boolean'
        ? s.toneMappingEnabled
        : DEFAULT_GAME_SETTINGS.toneMappingEnabled,
    softShadowsEnabled:
      typeof s.softShadowsEnabled === 'boolean'
        ? s.softShadowsEnabled
        : DEFAULT_GAME_SETTINGS.softShadowsEnabled,
    ambientOcclusionEnabled:
      typeof s.ambientOcclusionEnabled === 'boolean'
        ? s.ambientOcclusionEnabled
        : DEFAULT_GAME_SETTINGS.ambientOcclusionEnabled,
    bloomEnabled:
      typeof s.bloomEnabled === 'boolean'
        ? s.bloomEnabled
        : DEFAULT_GAME_SETTINGS.bloomEnabled,
    bloomStrength: clamp(s.bloomStrength, 0, MAX_BLOOM_STRENGTH, DEFAULT_GAME_SETTINGS.bloomStrength),
    volumetricLightEnabled:
      typeof s.volumetricLightEnabled === 'boolean'
        ? s.volumetricLightEnabled
        : DEFAULT_GAME_SETTINGS.volumetricLightEnabled,
    weatherEnabled: typeof s.weatherEnabled === 'boolean' ? s.weatherEnabled : true,
    weatherMode,
    keyBindings: mergedBindings,
  };
}

export interface KeyConflictEntry {
  code: string;
  actions: RebindAction[];
}

export function detectKeyConflicts(
  bindings: Record<RebindAction, string>,
): { hasConflicts: boolean; conflicts: KeyConflictEntry[]; conflictingActions: Set<RebindAction> } {
  const byCode = new Map<string, RebindAction[]>();
  for (const action of REBIND_ACTION_ORDER) {
    const code = bindings[action];
    if (!code) continue;
    const list = byCode.get(code) ?? [];
    list.push(action);
    byCode.set(code, list);
  }
  const conflicts: KeyConflictEntry[] = [];
  const conflictingActions = new Set<RebindAction>();
  for (const [code, actions] of byCode.entries()) {
    if (actions.length > 1) {
      conflicts.push({ code, actions });
      for (const a of actions) conflictingActions.add(a);
    }
  }
  return {
    hasConflicts: conflicts.length > 0,
    conflicts,
    conflictingActions,
  };
}

export function formatKeyCode(code: string): string {
  if (!code) return '---';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  switch (code) {
    case 'Space':
      return 'Spacja';
    case 'ShiftLeft':
      return 'L-Shift';
    case 'ShiftRight':
      return 'P-Shift';
    case 'ControlLeft':
      return 'L-Ctrl';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'Backspace':
      return 'Backspace';
    case 'Enter':
      return 'Enter';
    default:
      return code;
  }
}
