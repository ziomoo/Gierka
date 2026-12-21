import React from 'react';
import { Award, X } from 'lucide-react';
import { getXpPerkUpgradeCost, XP_PERKS } from '../game/catalog';
import { xpRequiredForLevel } from '../game/progress';
import { PlayerProgress, XpPerkId } from '../game/types';

interface XpPerksModalProps {
  progress: PlayerProgress;
  onUpgradePerk: (perkId: XpPerkId) => void;
  onClose: () => void;
}

export const XpPerksModal: React.FC<XpPerksModalProps> = ({ progress, onUpgradePerk, onClose }) => {
  const reqXp = xpRequiredForLevel(progress.level);
  const xpPct = Math.min(100, Math.round((progress.xp / reqXp) * 100));
  const passiveCashBonusPct = Math.min(75, (progress.level - 1) * 4);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="xp-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-3 sm:p-5"
    >
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col zelbet-panel rounded-2xl overflow-hidden">
        <div className="zelbet-hazard-bar h-1 w-full shrink-0" />
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0f131c] border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3">
            <Award className="w-5 h-5 text-[#f59e0b] shrink-0" />
            <div>
              <h2 id="xp-title" className="font-display text-lg sm:text-xl font-bold text-white uppercase tracking-wide">
                Ulepszenia XP ({XP_PERKS.length} ulepszeń)
              </h2>
              <p className="text-[11px] sm:text-xs text-[#94a3b8]">
                Wyższy poziom daje +{passiveCashBonusPct}% PLN i odblokowuje tory co 5 poz. · Koszt poziomów: Poz. 1–2: 1 pkt · Poz. 3–4: 2 pkt · Poz. 5: 3 pkt
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij ulepszenia XP"
            className="zelbet-btn-ghost p-2 rounded-lg text-white cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto zelbet-scroll flex-1">
          {/* Level bar */}
          <div className="zelbet-surface-inset rounded-xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1 min-w-[220px]">
              <div className="flex justify-between text-xs font-semibold text-[#e2e8f0] mb-1.5">
                <span className="font-display text-base font-bold text-[#f59e0b]">POZIOM {progress.level}</span>
                <span className="font-mono-tech text-[#94a3b8]">
                  {progress.xp} / {reqXp} XP
                </span>
              </div>
              <div className="h-2.5 bg-[#080b10] rounded-full overflow-hidden border border-white/8">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${xpPct}%`, background: 'linear-gradient(90deg, #f59e0b 0%, #fbbf24 100%)' }}
                />
              </div>
            </div>

            <div className="bg-[#181e2a] border border-[#f59e0b]/45 px-4 py-2 rounded-lg text-center">
              <div className="text-[10px] uppercase tracking-wider text-[#94a3b8]">PUNKTY XP DO WYDANIA</div>
              <div className="font-display text-2xl font-bold text-[#f59e0b] tabular-nums">{progress.skillPoints}</div>
            </div>
          </div>

          {/* 12 Perks grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {XP_PERKS.map((perk) => {
              const lvl = progress.xpPerks[perk.id] || 0;
              const isMax = lvl >= perk.maxLevel;
              const cost = getXpPerkUpgradeCost(lvl);
              const canAfford = !isMax && progress.skillPoints >= cost;
              return (
                <div
                  key={perk.id}
                  data-testid={`xp-perk-${perk.id}`}
                  className="zelbet-card rounded-xl p-3.5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-bold text-sm sm:text-[15px] text-white leading-tight">
                        {perk.name}
                      </span>
                      <span className="font-mono-tech text-xs font-bold text-[#f59e0b] shrink-0">
                        {lvl}/{perk.maxLevel}
                      </span>
                    </div>

                    {/* 5 level pips */}
                    <div className="flex items-center gap-1 mt-2">
                      {Array.from({ length: perk.maxLevel }, (_, idx) => {
                        const filled = idx < lvl;
                        const tierCol =
                          idx < 2 ? 'bg-[#4ade80]' : idx < 4 ? 'bg-[#38bdf8]' : 'bg-[#f59e0b]';
                        return (
                          <span
                            key={idx}
                            className={`h-1.5 flex-1 rounded-full transition-colors ${
                              filled ? tierCol : 'bg-white/10'
                            }`}
                          />
                        );
                      })}
                    </div>

                    <p className="text-[11px] text-[#94a3b8] mt-2 leading-snug">{perk.description}</p>
                    <div className="text-[11px] font-semibold text-[#4ade80] mt-1.5">{perk.bonusPerLevelLabel}</div>
                  </div>

                  <button
                    type="button"
                    data-testid={`xp-perk-btn-${perk.id}`}
                    disabled={!canAfford}
                    onClick={() => onUpgradePerk(perk.id)}
                    className="mt-3 w-full py-2 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] disabled:bg-[#252a36] disabled:text-[#64748b] text-[#111316] font-display font-bold text-[11px] uppercase tracking-wider cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    {isMax ? 'Maksymalny Poziom' : `Ulepsz (${cost} pkt XP)`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
