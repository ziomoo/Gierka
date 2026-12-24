import React from 'react';
import { GamepadBrand } from '../game/gamepad';

interface ControllerGlyphProps {
  label: string;
  brand: GamepadBrand;
  active?: boolean;
  size?: 'xs' | 'sm';
  className?: string;
}

function resolveColorStyle(label: string, brand: GamepadBrand): string {
  const l = label.trim().toUpperCase();
  if (brand === 'playstation') {
    if (label === '✕') return 'bg-[#1d4ed8]/30 border-[#60a5fa]/80 text-[#bfdbfe] rounded-full';
    if (label === '○') return 'bg-[#be123c]/30 border-[#fb7185]/80 text-[#fecdd3] rounded-full';
    if (label === '□') return 'bg-[#9d174d]/30 border-[#f472b6]/80 text-[#fbcfe8] rounded-full';
    if (label === '△') return 'bg-[#0f766e]/30 border-[#2dd4bf]/80 text-[#99f6e4] rounded-full';
    if (l === 'R2' || l === 'L2' || l === 'R1' || l === 'L1') {
      return 'bg-[#1e293b]/95 border-[#94a3b8]/55 text-[#f8fafc] rounded-sm';
    }
    return 'bg-[#1e293b]/90 border-[#64748b]/50 text-[#e2e8f0] rounded-sm';
  }
  // Xbox / Generic
  if (l === 'A') return 'bg-[#15803d]/35 border-[#4ade80]/85 text-[#bbf7d0] rounded-full';
  if (l === 'B') return 'bg-[#b91c1c]/35 border-[#f87171]/85 text-[#fecaca] rounded-full';
  if (l === 'X') return 'bg-[#1d4ed8]/35 border-[#60a5fa]/85 text-[#bfdbfe] rounded-full';
  if (l === 'Y') return 'bg-[#a16207]/35 border-[#facc15]/85 text-[#fef08a] rounded-full';
  if (l === 'RT' || l === 'LT' || l === 'RB' || l === 'LB') {
    return 'bg-[#1e293b]/95 border-[#94a3b8]/55 text-[#f8fafc] rounded-sm';
  }
  return 'bg-[#1e293b]/90 border-[#64748b]/50 text-[#e2e8f0] rounded-sm';
}

export const ControllerGlyph: React.FC<ControllerGlyphProps> = ({
  label,
  brand,
  active = false,
  size = 'xs',
  className = '',
}) => {
  const palette = resolveColorStyle(label, brand);
  const sizing =
    size === 'sm'
      ? 'min-w-[20px] h-[18px] px-1.5 text-[10px]'
      : 'min-w-[17px] h-[16px] px-1 text-[9px]';
  const activeRing = active
    ? 'ring-2 ring-white/80 brightness-125 scale-105'
    : '';

  return (
    <kbd
      className={`inline-flex items-center justify-center font-mono-tech font-bold leading-none border shadow-[inset_0_-1px_0_rgba(0,0,0,0.45)] transition-transform ${palette} ${sizing} ${activeRing} ${className}`}
    >
      {label}
    </kbd>
  );
};
