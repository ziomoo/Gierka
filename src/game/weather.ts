import type { TrackDefinition, WeatherMode } from './types';

export type EffectiveWeather = 'clear' | 'rain' | 'fog' | 'sunset' | 'night';

export interface WeatherAtmosphere {
  effective: EffectiveWeather;
  /** 0..1 wetness factor passed into physics & road shader sheen */
  rainWetness: number;
  /** 0..1 falling rain audio/particle intensity */
  rainIntensity: number;
  /** 0..1 headlight multiplier override */
  headlightIntensity: number;
  /** Override values (null means keep track's original sky/fog/lights) */
  overrideAtmosphere: boolean;
  bgColor: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  rimColor: number;
  rimIntensity: number;
  skyZenith: number;
  skyMid: number;
  skyHorizon: number;
  skyGround: number;
  skySun: number;
  cloudLit: number;
  cloudShade: number;
  cloudDensity: number;
  cloudSpeed: number;
  starIntensity: number;
  sunHaloStrength: number;
  wetRoadRoughness: number;
  wetRoadMetalness: number;
  puddleOpacity: number;
  mirrorSkyHex: number;
  mirrorFogHex: number;
}

/**
 * Resolves the effective weather for a track based on user settings.
 * When `weatherEnabled === false`, atmospheric precipitation/fog overrides ('rain', 'fog')
 * fall back cleanly to 'clear' while keeping explicit time-of-day ('sunset', 'night') intact.
 */
export function resolveEffectiveWeather(
  track: Pick<TrackDefinition, 'theme' | 'isElevatedZelbet'>,
  weatherMode: WeatherMode | undefined,
  weatherEnabled: boolean | undefined,
): EffectiveWeather {
  const mode: WeatherMode = weatherMode ?? 'auto';
  const fxEnabled = weatherEnabled !== false;

  if (mode === 'clear') return 'clear';
  if (mode === 'sunset') return 'sunset';
  if (mode === 'night') return 'night';
  if (mode === 'rain') return fxEnabled ? 'rain' : 'clear';
  if (mode === 'fog') return fxEnabled ? 'fog' : 'clear';

  // 'auto': derive natural default from track theme
  if (track.theme === 'katowice_night') return 'night';
  if (track.isElevatedZelbet) return 'sunset';
  return 'clear';
}

export function getWeatherAtmosphere(
  track: Pick<TrackDefinition, 'theme' | 'isElevatedZelbet' | 'skyColor' | 'fogColor'>,
  weatherMode: WeatherMode | undefined,
  weatherEnabled: boolean | undefined,
  fogScale = 1.0,
): WeatherAtmosphere {
  const effective = resolveEffectiveWeather(track, weatherMode, weatherEnabled);
  const mode = weatherMode ?? 'auto';
  const isNativeNight = track.theme === 'katowice_night';
  const isNativeDim =
    isNativeNight ||
    track.isElevatedZelbet ||
    track.theme === 'parking_bestia' ||
    track.theme === 'parking_galeria' ||
    track.theme === 'drift_academy';

  const baseHeadlights = isNativeNight ? 2.4 : isNativeDim ? 1.5 : 0.3;
  const fScale = Math.max(0.45, Math.min(1.0, fogScale));

  // If user chose 'auto' or 'clear' on a naturally matching track, preserve the bespoke track palette.
  const keepNative =
    mode === 'auto' ||
    (effective === 'clear' && !isNativeNight && !track.isElevatedZelbet);

  if (effective === 'rain') {
    return {
      effective,
      rainWetness: 1.0,
      rainIntensity: 1.0,
      headlightIntensity: 2.35,
      overrideAtmosphere: true,
      bgColor: 0x4b5c70,
      fogColor: 0x5e6f82,
      fogNear: 60 * fScale,
      fogFar: 280 * fScale,
      hemiSky: 0x8ea0b5,
      hemiGround: 0x2c3645,
      hemiIntensity: 0.82,
      keyColor: 0xc2d0e0,
      keyIntensity: 0.96,
      rimColor: 0x93c5fd,
      rimIntensity: 0.65,
      skyZenith: 0x3b4d63,
      skyMid: 0x52657c,
      skyHorizon: 0x6c7d91,
      skyGround: 0x2f3b4a,
      skySun: 0xc2d0e0,
      cloudLit: 0x9aaab8,
      cloudShade: 0x46566a,
      cloudDensity: 0.82,
      cloudSpeed: 0.048,
      starIntensity: 0.0,
      sunHaloStrength: 0.16,
      wetRoadRoughness: 0.22,
      wetRoadMetalness: 0.44,
      puddleOpacity: 0.72,
      mirrorSkyHex: 0x5e6f82,
      mirrorFogHex: 0x4b5c70,
    };
  }

  if (effective === 'fog') {
    return {
      effective,
      rainWetness: 0.25,
      rainIntensity: 0.0,
      headlightIntensity: 2.0,
      overrideAtmosphere: true,
      bgColor: 0x94a3b8,
      fogColor: 0x9eaab8,
      fogNear: 28 * fScale,
      fogFar: 175 * fScale,
      hemiSky: 0xcbd5e1,
      hemiGround: 0x475569,
      hemiIntensity: 0.78,
      keyColor: 0xe2e8f0,
      keyIntensity: 0.96,
      rimColor: 0x94a3b8,
      rimIntensity: 0.42,
      skyZenith: 0x64748b,
      skyMid: 0x94a3b8,
      skyHorizon: 0xcbd5e1,
      skyGround: 0x475569,
      skySun: 0xf1f5f9,
      cloudLit: 0xcbd5e1,
      cloudShade: 0x64748b,
      cloudDensity: 0.78,
      cloudSpeed: 0.012,
      starIntensity: 0.0,
      sunHaloStrength: 0.35,
      wetRoadRoughness: 0.56,
      wetRoadMetalness: 0.18,
      puddleOpacity: 0.42,
      mirrorSkyHex: 0x94a3b8,
      mirrorFogHex: 0xcbd5e1,
    };
  }

  if (effective === 'sunset' && !keepNative) {
    return {
      effective,
      rainWetness: 0.0,
      rainIntensity: 0.0,
      headlightIntensity: 1.55,
      overrideAtmosphere: true,
      bgColor: 0xb45309,
      fogColor: 0xc26c3a,
      fogNear: 115 * fScale,
      fogFar: 490 * fScale,
      hemiSky: 0xfdba74,
      hemiGround: 0x3b2620,
      hemiIntensity: 0.78,
      keyColor: 0xffb766,
      keyIntensity: 1.95,
      rimColor: 0x818cf8,
      rimIntensity: 0.72,
      skyZenith: 0x1e295a,
      skyMid: 0x8a3c4e,
      skyHorizon: 0xf59e56,
      skyGround: 0x3b2318,
      skySun: 0xffd08a,
      cloudLit: 0xffcfa0,
      cloudShade: 0x4c2848,
      cloudDensity: 0.58,
      cloudSpeed: 0.018,
      starIntensity: 0.16,
      sunHaloStrength: 1.35,
      wetRoadRoughness: 0.78,
      wetRoadMetalness: 0.09,
      puddleOpacity: 0.42,
      mirrorSkyHex: 0xea580c,
      mirrorFogHex: 0xc26c3a,
    };
  }

  if (effective === 'night' && !keepNative) {
    return {
      effective,
      rainWetness: 0.0,
      rainIntensity: 0.0,
      headlightIntensity: 2.65,
      overrideAtmosphere: true,
      bgColor: 0x0b1022,
      fogColor: 0x11172d,
      fogNear: 80 * fScale,
      fogFar: 360 * fScale,
      hemiSky: 0x4f46e5,
      hemiGround: 0x1e1b2e,
      hemiIntensity: 0.72,
      keyColor: 0xbcd4ff,
      keyIntensity: 1.05,
      rimColor: 0xf59e0b,
      rimIntensity: 0.68,
      skyZenith: 0x050814,
      skyMid: 0x0d1530,
      skyHorizon: 0x1f2847,
      skyGround: 0x090d1a,
      skySun: 0xe2ecff,
      cloudLit: 0x2a3554,
      cloudShade: 0x090e1c,
      cloudDensity: 0.42,
      cloudSpeed: 0.014,
      starIntensity: 1.0,
      sunHaloStrength: 0.35,
      wetRoadRoughness: 0.78,
      wetRoadMetalness: 0.09,
      puddleOpacity: 0.45,
      mirrorSkyHex: 0x11172d,
      mirrorFogHex: 0x1e293b,
    };
  }

  if (effective === 'clear' && !keepNative) {
    // Explicit sunny daytime override even on night/sunset tracks
    return {
      effective,
      rainWetness: 0.0,
      rainIntensity: 0.0,
      headlightIntensity: 0.28,
      overrideAtmosphere: true,
      bgColor: 0x67b8e8,
      fogColor: 0xb9e0f5,
      fogNear: 145 * fScale,
      fogFar: 530 * fScale,
      hemiSky: 0x93c5fd,
      hemiGround: 0x3f4730,
      hemiIntensity: 0.88,
      keyColor: 0xfff5d6,
      keyIntensity: 2.02,
      rimColor: 0x7dd3fc,
      rimIntensity: 0.58,
      skyZenith: 0x0369a1,
      skyMid: 0x38a5e8,
      skyHorizon: 0xd0edfd,
      skyGround: 0x3a6e7c,
      skySun: 0xfff6d9,
      cloudLit: 0xffffff,
      cloudShade: 0x78a4c2,
      cloudDensity: 0.46,
      cloudSpeed: 0.015,
      starIntensity: 0.0,
      sunHaloStrength: 1.0,
      wetRoadRoughness: 0.78,
      wetRoadMetalness: 0.09,
      puddleOpacity: 0.25,
      mirrorSkyHex: 0x38a5e8,
      mirrorFogHex: 0xb9e0f5,
    };
  }

  return {
    effective,
    rainWetness: 0.0,
    rainIntensity: 0.0,
    headlightIntensity: baseHeadlights,
    overrideAtmosphere: false,
    bgColor: 0,
    fogColor: 0,
    fogNear: 130 * fScale,
    fogFar: 490 * fScale,
    hemiSky: 0,
    hemiGround: 0,
    hemiIntensity: 0.8,
    keyColor: 0,
    keyIntensity: 1.9,
    rimColor: 0,
    rimIntensity: 0.6,
    skyZenith: 0,
    skyMid: 0,
    skyHorizon: 0,
    skyGround: 0,
    skySun: 0,
    cloudLit: 0,
    cloudShade: 0,
    cloudDensity: 0.5,
    cloudSpeed: 0.015,
    starIntensity: 0,
    sunHaloStrength: 1,
    wetRoadRoughness: 0.78,
    wetRoadMetalness: 0.09,
    puddleOpacity: 0.5,
    mirrorSkyHex: parseInt(track.skyColor.replace('#', ''), 16) || 0x38a5e8,
    mirrorFogHex: parseInt(track.fogColor.replace('#', ''), 16) || 0xb9e0f5,
  };
}
