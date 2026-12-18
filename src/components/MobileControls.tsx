import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Flame, Hand, OctagonX, RotateCcw, Zap } from 'lucide-react';
import { GameSettings, TouchControlState, TransmissionMode } from '../game/types';

interface MobileControlsProps {
  touchInputRef: React.MutableRefObject<TouchControlState>;
  transmissionMode: TransmissionMode;
  nitroPct: number;
  nitroActive: boolean;
  settings: GameSettings;
  onRecover: () => void;
}

type HoldControlKey = 'steerLeft' | 'steerRight' | 'throttle' | 'brake' | 'handbrake' | 'clutch' | 'nitro';

export const MobileControls: React.FC<MobileControlsProps> = ({
  touchInputRef,
  transmissionMode,
  nitroPct,
  nitroActive,
  settings,
  onRecover,
}) => {
  const [activeVisual, setActiveVisual] = useState<Record<HoldControlKey, boolean>>({
    steerLeft: false,
    steerRight: false,
    throttle: false,
    brake: false,
    handbrake: false,
    clutch: false,
    nitro: false,
  });
  const [sliderUiVal, setSliderUiVal] = useState(0);

  // Track pointerIds per control so multi-touch thumb presses never collide or stick
  const pointerMapRef = useRef<Map<number, HoldControlKey>>(new Map());
  const sliderPointerRef = useRef<number | null>(null);

  const updateKeyState = (key: HoldControlKey, down: boolean) => {
    touchInputRef.current[key] = down;
    setActiveVisual((prev) => (prev[key] === down ? prev : { ...prev, [key]: down }));
  };

  useEffect(() => {
    const refObj = touchInputRef;
    const pMap = pointerMapRef.current;
    const resetAll = () => {
      pMap.clear();
      sliderPointerRef.current = null;
      setSliderUiVal(0);
      const t = refObj.current;
      t.throttle = false;
      t.brake = false;
      t.steerLeft = false;
      t.steerRight = false;
      t.steerAxis = null;
      t.handbrake = false;
      t.clutch = false;
      t.nitro = false;
    };
    window.addEventListener('blur', resetAll);
    window.addEventListener('visibilitychange', resetAll);
    return () => {
      window.removeEventListener('blur', resetAll);
      window.removeEventListener('visibilitychange', resetAll);
      resetAll();
    };
  }, [touchInputRef]);

  const makeHoldHandlers = (key: HoldControlKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore on synthetic events
      }
      pointerMapRef.current.set(e.pointerId, key);
      updateKeyState(key, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      if (pointerMapRef.current.get(e.pointerId) === key) {
        pointerMapRef.current.delete(e.pointerId);
      }
      const stillHeld = Array.from(pointerMapRef.current.values()).includes(key);
      updateKeyState(key, stillHeld);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (pointerMapRef.current.get(e.pointerId) === key) {
        pointerMapRef.current.delete(e.pointerId);
      }
      const stillHeld = Array.from(pointerMapRef.current.values()).includes(key);
      updateKeyState(key, stillHeld);
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (pointerMapRef.current.get(e.pointerId) === key) {
        pointerMapRef.current.delete(e.pointerId);
      }
      const stillHeld = Array.from(pointerMapRef.current.values()).includes(key);
      updateKeyState(key, stillHeld);
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const handleShiftPress = (dir: 'up' | 'down') => {
    if (dir === 'up') touchInputRef.current.shiftUpQueued = true;
    else touchInputRef.current.shiftDownQueued = true;

    // Optional automatic throttle feathering on touch shift when Manual mode is used
    if (settings.autoThrottleOnShift && transmissionMode === 'manual') {
      touchInputRef.current.clutch = true;
      window.setTimeout(() => {
        if (!Array.from(pointerMapRef.current.values()).includes('clutch')) {
          touchInputRef.current.clutch = false;
        }
      }, 130);
    }
  };

  const updateSliderFromPointer = (el: HTMLDivElement, clientX: number) => {
    const rect = el.getBoundingClientRect();
    const norm = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const clamped = Math.max(-1, Math.min(1, norm));
    touchInputRef.current.steerAxis = clamped;
    setSliderUiVal(clamped);
  };

  const scale = settings.touchButtonScale;
  const opacity = settings.touchOpacity;

  return (
    <div
      data-testid="mobile-touch-controls"
      style={{ opacity }}
      className="fixed inset-x-0 bottom-0 z-30 pointer-events-none select-none flex items-end justify-between px-3 pb-3 sm:px-5 sm:pb-4 gap-3"
    >
      {/* LEFT THUMB ZONE: RECOVER + STEERING LEFT/RIGHT OR ANALOG SLIDER */}
      <div
        style={{ transform: `scale(${scale})`, transformOrigin: 'bottom left' }}
        className="pointer-events-auto flex flex-col items-start gap-2 touch-none"
      >
        <button
          type="button"
          data-testid="touch-recover"
          aria-label="Wróć na tor (+5s kary)"
          onPointerDown={(e) => {
            e.preventDefault();
            onRecover();
          }}
          onContextMenu={(e) => e.preventDefault()}
          className="px-3 h-9 rounded-xl border border-[#f59e0b]/60 bg-[#0b0e14]/92 text-[#fbbf24] active:bg-[#f59e0b] active:text-[#0b0e14] flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider shadow-lg touch-none select-none"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Wróć na tor
        </button>

        {settings.touchSteerStyle === 'slider' ? (
          <div
            data-testid="touch-steer-slider"
            onPointerDown={(e) => {
              e.preventDefault();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              sliderPointerRef.current = e.pointerId;
              updateSliderFromPointer(e.currentTarget, e.clientX);
            }}
            onPointerMove={(e) => {
              if (sliderPointerRef.current === e.pointerId) {
                updateSliderFromPointer(e.currentTarget, e.clientX);
              }
            }}
            onPointerUp={(e) => {
              if (sliderPointerRef.current === e.pointerId) {
                sliderPointerRef.current = null;
                touchInputRef.current.steerAxis = null;
                setSliderUiVal(0);
              }
            }}
            onPointerCancel={() => {
              sliderPointerRef.current = null;
              touchInputRef.current.steerAxis = null;
              setSliderUiVal(0);
            }}
            onLostPointerCapture={() => {
              sliderPointerRef.current = null;
              touchInputRef.current.steerAxis = null;
              setSliderUiVal(0);
            }}
            onContextMenu={(e) => e.preventDefault()}
            className="relative w-44 h-[74px] rounded-2xl bg-[#0b0e14]/92 border-2 border-white/25 flex items-center justify-between px-3 touch-none select-none shadow-[0_10px_24px_rgba(0,0,0,0.65)]"
          >
            <ChevronLeft className="w-5 h-5 text-[#94a3b8]" />
            <div className="h-1.5 flex-1 mx-2 rounded-full bg-white/15 relative">
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-8 h-10 rounded-xl bg-[#f59e0b] border-2 border-white shadow-md"
                style={{ left: `${50 + sliderUiVal * 46}%` }}
              />
            </div>
            <ChevronRight className="w-5 h-5 text-[#94a3b8]" />
          </div>
        ) : (
          <div className="flex items-end gap-2.5 touch-none">
            <button
              type="button"
              data-testid="touch-steer-left"
              aria-label="Skręt w lewo"
              {...makeHoldHandlers('steerLeft')}
              className={`w-[74px] h-[74px] sm:w-20 sm:h-20 rounded-2xl border-2 flex flex-col items-center justify-center gap-0.5 touch-none select-none shadow-[0_10px_24px_rgba(0,0,0,0.65)] transition-transform ${
                activeVisual.steerLeft
                  ? 'bg-[#f59e0b] border-[#fef3c7] text-[#0b0e14] scale-95'
                  : 'bg-[#0b0e14]/90 border-white/25 text-white'
              }`}
            >
              <ChevronLeft className="w-8 h-8 stroke-[2.6]" />
              <span className="font-display text-[10px] font-bold uppercase tracking-wider">LEWO</span>
            </button>

            <button
              type="button"
              data-testid="touch-steer-right"
              aria-label="Skręt w prawo"
              {...makeHoldHandlers('steerRight')}
              className={`w-[74px] h-[74px] sm:w-20 sm:h-20 rounded-2xl border-2 flex flex-col items-center justify-center gap-0.5 touch-none select-none shadow-[0_10px_24px_rgba(0,0,0,0.65)] transition-transform ${
                activeVisual.steerRight
                  ? 'bg-[#f59e0b] border-[#fef3c7] text-[#0b0e14] scale-95'
                  : 'bg-[#0b0e14]/90 border-white/25 text-white'
              }`}
            >
              <ChevronRight className="w-8 h-8 stroke-[2.6]" />
              <span className="font-display text-[10px] font-bold uppercase tracking-wider">PRAWO</span>
            </button>
          </div>
        )}
      </div>

      {/* RIGHT THUMB ZONE: MANUAL GEARBOX + NITRO + HANDBRAKE + BRAKE + GAS */}
      <div
        style={{ transform: `scale(${scale})`, transformOrigin: 'bottom right' }}
        className="pointer-events-auto flex flex-col items-end gap-2 touch-none"
      >
        {transmissionMode === 'manual' && (
          <div className="flex items-center gap-2 touch-none">
            <button
              type="button"
              data-testid="touch-clutch"
              aria-label="Sprzęgło"
              {...makeHoldHandlers('clutch')}
              className={`px-3 h-11 rounded-xl border-2 font-display text-[11px] font-bold uppercase tracking-wider touch-none select-none shadow-lg transition-transform ${
                activeVisual.clutch
                  ? 'bg-[#ef4444] border-white text-white scale-95'
                  : 'bg-[#1a1316]/92 border-[#ef4444]/60 text-[#fca5a5]'
              }`}
            >
              SPRZĘGŁO
            </button>
            <button
              type="button"
              data-testid="touch-shift-down"
              aria-label="Bieg w dół"
              onPointerDown={(e) => {
                e.preventDefault();
                handleShiftPress('down');
              }}
              onContextMenu={(e) => e.preventDefault()}
              className="w-11 h-11 rounded-xl bg-[#0b0e14]/92 border-2 border-white/25 text-white active:bg-[#f59e0b] active:text-[#0b0e14] active:scale-95 flex items-center justify-center touch-none select-none shadow-lg transition-transform"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
            <button
              type="button"
              data-testid="touch-shift-up"
              aria-label="Bieg w górę"
              onPointerDown={(e) => {
                e.preventDefault();
                handleShiftPress('up');
              }}
              onContextMenu={(e) => e.preventDefault()}
              className="w-11 h-11 rounded-xl bg-[#0b0e14]/92 border-2 border-white/25 text-white active:bg-[#f59e0b] active:text-[#0b0e14] active:scale-95 flex items-center justify-center touch-none select-none shadow-lg transition-transform"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
          </div>
        )}

        {/* Secondary Action Row: NITRO + RĘCZNY */}
        <div className="flex items-center gap-2 touch-none">
          <button
            type="button"
            data-testid="touch-nitro"
            aria-label="Nitro N2O"
            {...makeHoldHandlers('nitro')}
            className={`px-3.5 h-12 rounded-xl border-2 flex items-center gap-1.5 touch-none select-none shadow-[0_8px_20px_rgba(0,0,0,0.65)] transition-transform ${
              activeVisual.nitro || nitroActive
                ? 'bg-[#0284c7] border-[#bae6fd] text-white scale-95'
                : 'bg-[#0b1522]/92 border-[#38bdf8]/65 text-[#7dd3fc]'
            }`}
          >
            <Zap className="w-4 h-4 shrink-0" />
            <div className="text-left leading-tight">
              <div className="font-display text-[11px] font-bold uppercase tracking-wider">NITRO</div>
              <div className="font-mono-tech text-[9px] tabular-nums">{nitroPct}%</div>
            </div>
          </button>

          <button
            type="button"
            data-testid="touch-handbrake"
            aria-label="Hamulec ręczny"
            {...makeHoldHandlers('handbrake')}
            className={`px-3.5 h-12 rounded-xl border-2 flex items-center gap-1.5 touch-none select-none shadow-[0_8px_20px_rgba(0,0,0,0.65)] transition-transform ${
              activeVisual.handbrake
                ? 'bg-[#f59e0b] border-[#fef3c7] text-[#0b0e14] scale-95'
                : 'bg-[#1a140b]/92 border-[#f59e0b]/70 text-[#fcd34d]'
            }`}
          >
            <Hand className="w-4 h-4 shrink-0" />
            <span className="font-display text-[11px] font-bold uppercase tracking-wider">RĘCZNY</span>
          </button>
        </div>

        {/* Main Pedals Row: HAMULEC + GAZ */}
        <div className="flex items-end gap-2.5 touch-none">
          <button
            type="button"
            data-testid="touch-brake"
            aria-label="Hamulec i wsteczny"
            {...makeHoldHandlers('brake')}
            className={`w-[70px] h-[68px] sm:w-20 sm:h-[74px] rounded-2xl border-2 flex flex-col items-center justify-center gap-1 touch-none select-none shadow-[0_10px_24px_rgba(0,0,0,0.65)] transition-transform ${
              activeVisual.brake
                ? 'bg-[#dc2626] border-[#fecaca] text-white scale-95'
                : 'bg-[#1b0d10]/92 border-[#ef4444]/70 text-[#fca5a5]'
            }`}
          >
            <OctagonX className="w-5 h-5" />
            <span className="font-display text-[10px] font-bold uppercase tracking-wider">HAMULEC</span>
          </button>

          <button
            type="button"
            data-testid="touch-throttle"
            aria-label="Gaz"
            {...makeHoldHandlers('throttle')}
            className={`w-[80px] h-[84px] sm:w-[88px] sm:h-[90px] rounded-2xl border-2 flex flex-col items-center justify-center gap-1 touch-none select-none shadow-[0_10px_24px_rgba(0,0,0,0.65)] transition-transform ${
              activeVisual.throttle
                ? 'bg-[#16a34a] border-[#dcfce7] text-white scale-95'
                : 'bg-[#0b1b12]/92 border-[#22c55e]/75 text-[#86efac]'
            }`}
          >
            <Flame className="w-6 h-6" />
            <span className="font-display text-xs font-bold uppercase tracking-wider">GAZ</span>
          </button>
        </div>
      </div>
    </div>
  );
};
