import React, { useState } from 'react';
import { GIEREK_BOSS_PORTRAIT } from '../game/catalog';

interface BossAvatarProps {
  className?: string;
  alt?: string;
}

/**
 * Renders the Boss Edward Gierek portrait with an inline SVG industrial emblem fallback
 * whenever the external image fails to load.
 */
export const BossAvatar: React.FC<BossAvatarProps> = ({
  className = 'w-12 h-12 rounded-lg object-cover border border-[#fbbf24]/70 shrink-0',
  alt = 'Boss Edward Gierek',
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`${className} flex items-center justify-center bg-gradient-to-br from-[#7f1d1d] via-[#3b0f13] to-[#11141c] overflow-hidden select-none`}
      >
        <svg viewBox="0 0 64 64" className="w-full h-full">
          <defs>
            <linearGradient id="eg-gold" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fde68a" />
              <stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
          </defs>
          {/* Subtle industrial chevron backdrop */}
          <path d="M0 44 L32 22 L64 44 L64 64 L0 64 Z" fill="rgba(245,158,11,0.16)" />
          <path d="M0 54 L32 34 L64 54" stroke="#f59e0b" strokeWidth="2" fill="none" opacity="0.45" />
          {/* Stylized bust silhouette */}
          <circle cx="32" cy="23" r="10.5" fill="#e5e7eb" opacity="0.92" />
          <path d="M21 19 C22 10, 42 10, 43 19 C38 15, 26 15, 21 19 Z" fill="#cbd5e1" />
          <path d="M13 56 C14 39, 22 35, 32 35 C42 35, 50 39, 51 56 Z" fill="#1e293b" stroke="url(#eg-gold)" strokeWidth="1.5" />
          <path d="M29 35 L32 45 L35 35" fill="#dc2626" />
          <rect x="4" y="4" width="56" height="56" rx="6" fill="none" stroke="url(#eg-gold)" strokeWidth="2" opacity="0.65" />
        </svg>
      </div>
    );
  }

  return (
    <img
      src={GIEREK_BOSS_PORTRAIT}
      alt={alt}
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
