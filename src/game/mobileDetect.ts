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
