import { useEffect, useState } from 'react';

export interface MobileEnvironmentProbe {
  userAgent: string;
  maxTouchPoints: number;
  hasOntouchstart: boolean;
  hasCoarsePointer: boolean;
  hasAnyCoarsePointer: boolean;
  hasHoverNone: boolean;
}

const MOBILE_UA_REGEX = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i;

/**
 * Pure detector that distinguishes genuine mobile/tablet touch devices from desktop PCs.
 * Desktop browsers (mouse + keyboard, even narrow windows) strictly return false.
 */
export function detectMobileTouchDevice(env: MobileEnvironmentProbe): boolean {
  const isTouchCapable =
    env.maxTouchPoints > 0 || env.hasOntouchstart || env.hasCoarsePointer || env.hasAnyCoarsePointer;
  if (!isTouchCapable) return false;

  if (MOBILE_UA_REGEX.test(env.userAgent)) {
    return true;
  }

  // Handle iPadOS / Android tablets reporting desktop UA while using primary touch/coarse pointer
  if (env.hasCoarsePointer || (env.hasHoverNone && env.maxTouchPoints > 0)) {
    return true;
  }

  return false;
}

export function readBrowserMobileEnv(): MobileEnvironmentProbe {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      userAgent: '',
      maxTouchPoints: 0,
      hasOntouchstart: false,
      hasCoarsePointer: false,
      hasAnyCoarsePointer: false,
      hasHoverNone: false,
    };
  }
  const mm = typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null;
  return {
    userAgent: navigator.userAgent || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
    hasOntouchstart: 'ontouchstart' in window,
    hasCoarsePointer: mm ? mm('(pointer: coarse)').matches : false,
    hasAnyCoarsePointer: mm ? mm('(any-pointer: coarse)').matches : false,
    hasHoverNone: mm ? mm('(hover: none)').matches : false,
  };
}

export interface MobilePerformanceProfile {
  isMobile: boolean;
  pixelRatioCap: number;
  usePostProcessing: boolean;
  shadowsEnabled: boolean;
  volumetricEnabled: boolean;
  antialias: boolean;
  lod1SwitchDistM: number;
  lod1RecoverDistM: number;
  smokePoolActive: number;
  smokeBurstScale: number;
  skidEmitIntervalSec: number;
  ambientParticlesEnabled: boolean;
  maxGarageBgCars: number;
  garageMoteCount: number;
  garageExtraLights: boolean;
  preferLod1ForRivals: boolean;
  cameraFar: number;
  fogScale: number;
  environmentIntensity: number;
  waterAnimEnabled: boolean;
}

/**
 * Pure performance profile builder that aggressively trims GPU/CPU cost on genuine
 * mobile touch devices while keeping full visual fidelity on desktop PCs.
 */
export function getMobilePerformanceProfile(isMobile: boolean): MobilePerformanceProfile {
  if (isMobile) {
    return {
      isMobile: true,
      pixelRatioCap: 1.0,
      usePostProcessing: false,
      shadowsEnabled: false,
      volumetricEnabled: false,
      antialias: false,
      lod1SwitchDistM: 18,
      lod1RecoverDistM: 13,
      smokePoolActive: 48,
      smokeBurstScale: 0.5,
      skidEmitIntervalSec: 0.13,
      ambientParticlesEnabled: false,
      maxGarageBgCars: 2,
      garageMoteCount: 0,
      garageExtraLights: false,
      preferLod1ForRivals: true,
      cameraFar: 380,
      fogScale: 0.72,
      environmentIntensity: 0.85,
      waterAnimEnabled: false,
    };
  }
  return {
    isMobile: false,
    pixelRatioCap: 2.0,
    usePostProcessing: true,
    shadowsEnabled: true,
    volumetricEnabled: true,
    antialias: true,
    lod1SwitchDistM: 46,
    lod1RecoverDistM: 38,
    smokePoolActive: 220,
    smokeBurstScale: 1.0,
    skidEmitIntervalSec: 0.045,
    ambientParticlesEnabled: true,
    maxGarageBgCars: 4,
    garageMoteCount: 56,
    garageExtraLights: true,
    preferLod1ForRivals: false,
    cameraFar: 3800,
    fogScale: 1.0,
    environmentIntensity: 1.05,
    waterAnimEnabled: true,
  };
}

export function useIsMobileDevice(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => detectMobileTouchDevice(readBrowserMobileEnv()));

  useEffect(() => {
    const evaluate = () => {
      setIsMobile(detectMobileTouchDevice(readBrowserMobileEnv()));
    };
    evaluate();

    const mmCoarse = typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    mmCoarse?.addEventListener?.('change', evaluate);
    window.addEventListener('resize', evaluate);

    // If a genuine touch gesture happens with no fine mouse pointer, enable touch controls automatically
    const onFirstTouch = () => {
      const env = readBrowserMobileEnv();
      if (detectMobileTouchDevice({ ...env, hasOntouchstart: true, hasCoarsePointer: env.hasCoarsePointer || !window.matchMedia?.('(pointer: fine)').matches })) {
        setIsMobile(true);
      }
    };
    window.addEventListener('touchstart', onFirstTouch, { passive: true, once: true });

    return () => {
      mmCoarse?.removeEventListener?.('change', evaluate);
      window.removeEventListener('resize', evaluate);
      window.removeEventListener('touchstart', onFirstTouch);
    };
  }, []);

  return isMobile;
}
