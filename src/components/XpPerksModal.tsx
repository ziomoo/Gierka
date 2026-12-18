import React from 'react';
import { Award, X } from 'lucide-react';
import { XP_PERKS } from '../game/catalog';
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
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4"
    >
      <div className="w-full max-w-3xl bg-[#15181e] border border-[#323846] rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 bg-[#1b1f28] border-b border-[#2d3342]">
          <div className="flex items-center gap-3">
            <Award className="w-5 h-5 text-[#f59e0b]" />
            <div>
              <h2 id="xp-title" className="font-display text-xl font-bold text-white uppercase">
                System Doświadczenia i Ulepszenia XP
              </h2>
              <p className="text-xs text-[#94a3b8]">
                Wyższy poziom XP automatycznie podnosi wypłaty gotówki (obecnie +{passiveCashBonusPct}% PLN) i daje Punkty Rozwoju.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij ulepszenia XP"
            className="p-2 rounded-lg bg-[#252a36] hover:bg-[#323949] text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Level bar */}
          <div className="bg-[#1b2029] border border-[#2d3342] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1 min-w-[220px]">
              <div className="flex justify-between text-xs font-semibold text-[#e2e8f0] mb-1.5">
                <span className="font-display text-base font-bold text-[#f59e0b]">POZIOM {progress.level}</span>
                <span className="font-mono-tech text-[#94a3b8]">
                  {progress.xp} / {reqXp} XP
                </span>
              </div>
              <div className="h-3 bg-[#111419] rounded-full overflow-hidden border border-[#2d3342]">
                <div className="h-full bg-[#f59e0b]" style={{ width: `${xpPct}%` }} />
              </div>
            </div>

            <div className="bg-[#232833] border border-[#f59e0b]/40 px-4 py-2 rounded-lg text-center">
              <div className="text-[10px] uppercase tracking-wider text-[#94a3b8]">PUNKTY XP DO WYDANIA</div>
              <div className="font-display text-2xl font-bold text-[#f59e0b] tabular-nums">{progress.skillPoints}</div>
            </div>
          </div>

          {/* Perks grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {XP_PERKS.map((perk) => {
              const lvl = progress.xpPerks[perk.id] || 0;
              const isMax = lvl >= perk.maxLevel;
              return (
                <div key={perk.id} className="bg-[#1b1f28] border border-[#2d3342] rounded-xl p-4 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-bold text-base text-white">{perk.name}</span>
                      <span className="font-mono-tech text-xs font-bold text-[#f59e0b]">
                        {lvl} / {perk.maxLevel}
                      </span>
                    </div>
                    <p className="text-xs text-[#94a3b8] mt-1">{perk.description}</p>
                    <div className="text-[11px] font-semibold text-[#4ade80] mt-2">{perk.bonusPerLevelLabel}</div>
                  </div>

                  <button
                    type="button"
                    disabled={isMax || progress.skillPoints < 1}
                    onClick={() => onUpgradePerk(perk.id)}
                    className="mt-3 w-full py-2 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] disabled:bg-[#252a36] disabled:text-[#64748b] text-[#111316] font-display font-bold text-xs uppercase tracking-wider cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isMax ? 'Maksymalny Poziom' : 'Ulepsz (1 Punkt XP)'}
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
