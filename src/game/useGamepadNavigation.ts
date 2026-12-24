import { useEffect, useRef, useState } from 'react';
import {
  computeGamepadMenuDirection,
  detectGamepadBrand,
  GamepadMenuDir,
  GamepadStatus,
  pickSpatialCandidate,
} from './gamepad';

interface UseGamepadNavigationOptions {
  /** Whether gamepad buttons should navigate UI focus right now (menus/modals/pause/gameover). */
  menuNavActive: boolean;
  /** Called when user presses B / Circle to go back or close topmost modal. */
  onBack?: () => void;
  /** Called when user presses Start / Menu / Options to trigger primary screen action (e.g. launch run / enter garage). */
  onStart?: () => void;
  /** Called whenever a connected gamepad changes state (hotplug or polling). */
  onStatusChange?: (status: GamepadStatus) => void;
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'select:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  '[tabindex]:not([tabindex="-1"]):not([disabled])',
].join(', ');

const REPEAT_INITIAL_MS = 340;
const REPEAT_INTERVAL_MS = 115;

function getActiveScope(): HTMLElement {
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter(
    (el) => el.getAttribute('aria-hidden') !== 'true' && el.offsetParent !== null,
  );
  if (dialogs.length > 0) return dialogs[dialogs.length - 1];
  return document.body;
}

function isElementUsable(el: HTMLElement): boolean {
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (el.getAttribute('tabindex') === '-1') return false;
  if ((el as HTMLButtonElement).disabled) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return false;
  if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
    // Allow elements inside scrollable containers (they will be scrolled into view when focused)
    const scrollable = el.closest('.overflow-y-auto, .overflow-x-auto, .overflow-auto, .zelbet-scroll');
    if (!scrollable) return false;
  }
  return true;
}

function getFocusableElements(scope: HTMLElement): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isElementUsable);
}

function adjustRangeInput(input: HTMLInputElement, deltaSign: -1 | 1): void {
  const min = input.min === '' ? 0 : Number(input.min);
  const max = input.max === '' ? 100 : Number(input.max);
  const step = input.step === '' || input.step === 'any' ? Math.max(0.01, (max - min) / 20) : Number(input.step);
  const current = Number(input.value);
  const next = Math.max(min, Math.min(max, Number((current + step * deltaSign).toFixed(4))));
  if (next === current) return;

  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (nativeSetter) nativeSetter.call(input, String(next));
  else input.value = String(next);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function cycleTabsInScope(scope: HTMLElement, step: -1 | 1): boolean {
  const tabs = Array.from(scope.querySelectorAll<HTMLElement>('[data-gp-tab="true"]:not([disabled])')).filter(
    isElementUsable,
  );
  if (tabs.length < 2) return false;
  let activeIdx = tabs.findIndex(
    (t) =>
      t.getAttribute('aria-selected') === 'true' ||
      t.getAttribute('data-gp-tab-active') === 'true' ||
      t.getAttribute('data-active') === 'true',
  );
  if (activeIdx < 0) {
    activeIdx = tabs.findIndex((t) => t === document.activeElement);
  }
  const nextIdx = (activeIdx + step + tabs.length) % tabs.length;
  const target = tabs[nextIdx];
  target.click();
  setGamepadFocus(target);
  return true;
}

let currentFocusedEl: HTMLElement | null = null;

function clearGamepadFocus(): void {
  if (currentFocusedEl) {
    currentFocusedEl.removeAttribute('data-gp-focus');
    currentFocusedEl = null;
  }
  document.body.classList.remove('gp-nav-active');
}

function setGamepadFocus(el: HTMLElement | null): void {
  if (currentFocusedEl && currentFocusedEl !== el) {
    currentFocusedEl.removeAttribute('data-gp-focus');
  }
  currentFocusedEl = el;
  if (!el) {
    document.body.classList.remove('gp-nav-active');
    return;
  }
  document.body.classList.add('gp-nav-active');
  el.setAttribute('data-gp-focus', 'true');
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function useGamepadNavigation({
  menuNavActive,
  onBack,
  onStart,
  onStatusChange,
}: UseGamepadNavigationOptions): { isNavigatingWithPad: boolean } {
  const [isNavigatingWithPad, setIsNavigatingWithPad] = useState(false);

  const menuNavActiveRef = useRef(menuNavActive);
  const onBackRef = useRef(onBack);
  const onStartRef = useRef(onStart);
  const onStatusChangeRef = useRef(onStatusChange);

  menuNavActiveRef.current = menuNavActive;
  onBackRef.current = onBack;
  onStartRef.current = onStart;
  onStatusChangeRef.current = onStatusChange;

  useEffect(() => {
    const syncStatusFromNavigator = () => {
      if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
      const list = navigator.getGamepads();
      for (let i = 0; i < list.length; i++) {
        const gp = list[i];
        if (gp && gp.connected) {
          onStatusChangeRef.current?.({
            connected: true,
            brand: detectGamepadBrand(gp.id),
            name: gp.id,
          });
          return;
        }
      }
      onStatusChangeRef.current?.({ connected: false, brand: 'generic', name: '' });
    };

    const handleConnected = (ev: GamepadEvent) => {
      const gp = ev.gamepad;
      if (!gp) {
        syncStatusFromNavigator();
        return;
      }
      onStatusChangeRef.current?.({
        connected: true,
        brand: detectGamepadBrand(gp.id),
        name: gp.id,
      });
    };
    const handleDisconnected = () => {
      clearGamepadFocus();
      setIsNavigatingWithPad(false);
      syncStatusFromNavigator();
    };
    const handlePointerMove = () => {
      if (currentFocusedEl) {
        clearGamepadFocus();
        setIsNavigatingWithPad(false);
      }
    };

    window.addEventListener('gamepadconnected', handleConnected);
    window.addEventListener('gamepaddisconnected', handleDisconnected);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    syncStatusFromNavigator();

    let rafId = 0;
    const prevPressed = new Set<number>();
    let lastDir: GamepadMenuDir = null;
    let dirStartMs = 0;
    let lastRepeatMs = 0;
    let lastStatusKey = '';
    let lastScope: HTMLElement | null = null;

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;

      let gp: Gamepad | null = null;
      const list = navigator.getGamepads();
      for (let i = 0; i < list.length; i++) {
        if (list[i] && list[i]!.connected) {
          gp = list[i];
          break;
        }
      }

      const statusKey = gp ? `1|${detectGamepadBrand(gp.id)}|${gp.id}` : '0||';
      if (statusKey !== lastStatusKey) {
        lastStatusKey = statusKey;
        onStatusChangeRef.current?.(
          gp
            ? { connected: true, brand: detectGamepadBrand(gp.id), name: gp.id }
            : { connected: false, brand: 'generic', name: '' },
        );
      }

      if (!gp) {
        prevPressed.clear();
        lastDir = null;
        return;
      }

      if (!menuNavActiveRef.current) {
        if (currentFocusedEl) clearGamepadFocus();
        // Keep edge state synced so buttons held when closing a menu don't double-fire
        prevPressed.clear();
        for (let i = 0; i < gp.buttons.length; i++) {
          if (gp.buttons[i]?.pressed || (gp.buttons[i]?.value ?? 0) > 0.55) prevPressed.add(i);
        }
        lastDir = null;
        lastScope = null;
        return;
      }

      const justPressed = (idx: number) => {
        const isDown = Boolean(gp!.buttons[idx]?.pressed || (gp!.buttons[idx]?.value ?? 0) > 0.55);
        return isDown && !prevPressed.has(idx);
      };

      const scope = getActiveScope();
      if (scope !== lastScope) {
        lastScope = scope;
        // If user already started navigating with gamepad, move initial focus into the new modal/screen
        if (document.body.classList.contains('gp-nav-active')) {
          const focusables = getFocusableElements(scope);
          const preferred =
            focusables.find((el) => el.getAttribute('data-start') === 'true') ||
            focusables.find((el) => el.getAttribute('data-gp-default') === 'true') ||
            focusables[0] ||
            null;
          setGamepadFocus(preferred);
        }
      }

      // Direction navigation (D-Pad or Left Stick) with hold auto-repeat
      const dir = computeGamepadMenuDirection(gp.axes, gp.buttons);
      let triggerDir: GamepadMenuDir = null;
      if (dir !== lastDir) {
        lastDir = dir;
        dirStartMs = nowMs;
        lastRepeatMs = nowMs;
        triggerDir = dir;
      } else if (dir && nowMs - dirStartMs >= REPEAT_INITIAL_MS && nowMs - lastRepeatMs >= REPEAT_INTERVAL_MS) {
        lastRepeatMs = nowMs;
        triggerDir = dir;
      }

      if (triggerDir) {
        setIsNavigatingWithPad(true);
        const focused =
          currentFocusedEl && scope.contains(currentFocusedEl) && isElementUsable(currentFocusedEl)
            ? currentFocusedEl
            : null;

        // Left/Right on range slider adjusts value instead of jumping focus
        if (
          focused &&
          focused instanceof HTMLInputElement &&
          focused.type === 'range' &&
          (triggerDir === 'left' || triggerDir === 'right')
        ) {
          adjustRangeInput(focused, triggerDir === 'right' ? 1 : -1);
          setGamepadFocus(focused);
        } else {
          const focusables = getFocusableElements(scope);
          if (focusables.length > 0) {
            if (!focused) {
              const preferred =
                focusables.find((el) => el.getAttribute('data-start') === 'true') ||
                focusables.find((el) => el.getAttribute('data-gp-default') === 'true') ||
                focusables[0];
              setGamepadFocus(preferred);
            } else {
              const currentRect = focused.getBoundingClientRect();
              const others = focusables.filter((el) => el !== focused);
              const rects = others.map((el) => el.getBoundingClientRect());
              const spatialIdx = pickSpatialCandidate(currentRect, rects, triggerDir);
              if (spatialIdx >= 0) {
                setGamepadFocus(others[spatialIdx]);
              } else {
                // Smooth fallback to DOM order wrap so user never gets stuck at an edge
                const curIdx = focusables.indexOf(focused);
                const step = triggerDir === 'right' || triggerDir === 'down' ? 1 : -1;
                const nextIdx = (curIdx + step + focusables.length) % focusables.length;
                setGamepadFocus(focusables[nextIdx]);
              }
            }
          }
        }
      }

      // A / Cross: activate focused element (or focus first primary button)
      if (justPressed(0)) {
        setIsNavigatingWithPad(true);
        const active =
          currentFocusedEl && scope.contains(currentFocusedEl) && isElementUsable(currentFocusedEl)
            ? currentFocusedEl
            : document.activeElement instanceof HTMLElement &&
                scope.contains(document.activeElement) &&
                isElementUsable(document.activeElement)
              ? document.activeElement
              : null;
        if (active) {
          if (active instanceof HTMLInputElement && active.type === 'text') {
            active.focus();
          } else {
            active.click();
          }
        } else {
          const focusables = getFocusableElements(scope);
          const preferred =
            focusables.find((el) => el.getAttribute('data-start') === 'true') ||
            focusables.find((el) => el.getAttribute('data-gp-default') === 'true') ||
            focusables[0] ||
            null;
          if (preferred) setGamepadFocus(preferred);
        }
      }

      // B / Circle: back / close modal / resume pause
      if (justPressed(1)) {
        setIsNavigatingWithPad(true);
        onBackRef.current?.();
      }

      // LB / L1 and RB / R1: cycle tabs
      if (justPressed(4)) {
        setIsNavigatingWithPad(true);
        cycleTabsInScope(scope, -1);
      } else if (justPressed(5)) {
        setIsNavigatingWithPad(true);
        cycleTabsInScope(scope, 1);
      }

      // Start / Menu / Options: launch run / confirm primary
      if (justPressed(9)) {
        setIsNavigatingWithPad(true);
        onStartRef.current?.();
      }

      prevPressed.clear();
      for (let i = 0; i < gp.buttons.length; i++) {
        if (gp.buttons[i]?.pressed || (gp.buttons[i]?.value ?? 0) > 0.55) prevPressed.add(i);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('gamepadconnected', handleConnected);
      window.removeEventListener('gamepaddisconnected', handleDisconnected);
      window.removeEventListener('pointermove', handlePointerMove);
      clearGamepadFocus();
    };
  }, []);

  return { isNavigatingWithPad };
}
