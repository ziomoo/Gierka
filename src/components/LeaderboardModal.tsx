import React, { useState } from 'react';
import { Flame, Trophy, X } from 'lucide-react';
import { DRIFT_TRACK_IDS, RACE_TRACK_IDS, TRACK_CATALOG } from '../game/catalog';
import { PlayerProgress, TrackId } from '../game/types';

interface LeaderboardModalProps {
  progress: PlayerProgress;
  initialTrackId: TrackId;
  onClose: () => void;
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  progress,
  initialTrackId,
  onClose,
}) => {
  const [selectedTrack, setSelectedTrack] = useState<TrackId>(
    TRACK_CATALOG[initialTrackId]?.eventType === 'race' ? initialTrackId : RACE_TRACK_IDS[0],
  );
  const [tab, setTab] = useState<'race' | 'drift'>('race');

  const entries = progress.leaderboards[selectedTrack] ?? [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="leaderboard-modal-title"
      data-testid="leaderboard-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-3 sm:p-5"
    >
      <div className="w-full max-w-4xl max-h-[88vh] zelbet-panel rounded-2xl flex flex-col overflow-hidden">
        <div className="zelbet-hazard-bar h-1 w-full shrink-0" />
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0f131c] border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-[#f59e0b]" />
            <div>
              <h2 id="leaderboard-modal-title" className="font-display text-xl font-bold text-white uppercase tracking-wide">
                Rekordy Torów i Klasyfikacja (z Karami)
              </h2>
              <p className="text-xs text-[#94a3b8]">
                Czas końcowy w tabeli uwzględnia wszystkie kary +5s za użycie „Wróć na tor”.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij tabelę rekordów"
            className="p-2 rounded-lg bg-[#212735] hover:bg-[#2d3548] text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 flex-1 overflow-y-auto zelbet-scroll space-y-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('race')}
              className={`px-4 py-1.5 rounded-lg font-display font-bold text-xs uppercase cursor-pointer ${
                tab === 'race' ? 'bg-[#f59e0b] text-[#0b0e14]' : 'bg-[#171c26] text-[#94a3b8]'
              }`}
            >
              Czasy Wyścigowe (8 Tras)
            </button>
            <button
              type="button"
              onClick={() => setTab('drift')}
              className={`px-4 py-1.5 rounded-lg font-display font-bold text-xs uppercase cursor-pointer ${
                tab === 'drift' ? 'bg-[#38bdf8] text-[#0b0e14]' : 'bg-[#171c26] text-[#94a3b8]'
              }`}
            >
              Rekordy Aren Driftowych
            </button>
          </div>

          {tab === 'race' ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {RACE_TRACK_IDS.map((tId) => (
                  <button
                    key={tId}
                    type="button"
                    onClick={() => setSelectedTrack(tId)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border ${
                      selectedTrack === tId
                        ? 'bg-[#222836] border-[#f59e0b] text-white'
                        : 'bg-[#131720] border-white/8 text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {TRACK_CATALOG[tId].name}
                  </button>
                ))}
              </div>

              <div className="bg-[#131720] border border-white/10 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#191f2b] text-[#94a3b8] uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Kierowca</th>
                      <th className="py-2.5 px-3">Samochód</th>
                      <th className="py-2.5 px-3 text-right">Czas Jazdy</th>
                      <th className="py-2.5 px-3 text-right">Kary (+5s)</th>
                      <th className="py-2.5 px-3 text-right">Czas Końcowy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {entries.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-[#94a3b8]">
                          Brak ukończonych przejazdów na tym torze. Przejedź wyścig lub Trening, aby zapisać pierwszy rekord!
                        </td>
                      </tr>
                    ) : (
                      entries.map((e, i) => (
                        <tr key={`${e.dateIso}_${i}`} className="hover:bg-white/4">
                          <td className="py-2.5 px-3 font-mono-tech font-bold text-[#f59e0b]">{i + 1}.</td>
                          <td className="py-2.5 px-3 font-semibold text-white">{e.nickname}</td>
                          <td className="py-2.5 px-3 text-[#cbd5e1]">{e.carName}</td>
                          <td className="py-2.5 px-3 text-right font-mono-tech tabular-nums text-[#94a3b8]">
                            {e.baseTimeSec.toFixed(2)}s
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-tech tabular-nums text-[#f87171]">
                            {e.penaltySec > 0 ? `+${e.penaltySec}s (${e.recoveryCount}x)` : '0s'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-tech font-bold tabular-nums text-[#4ade80]">
                            {e.adjustedTimeSec.toFixed(2)}s
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {DRIFT_TRACK_IDS.map((tId) => {
                const track = TRACK_CATALOG[tId];
                const best = progress.bestDriftScores[tId] || 0;
                return (
                  <div key={tId} className="bg-[#131720] border border-white/10 rounded-xl p-4 space-y-2">
                    <div className="flex items-center gap-2 text-[#38bdf8] font-display font-bold text-sm">
                      <Flame className="w-4 h-4" />
                      {track.name}
                    </div>
                    <p className="text-[11px] text-[#94a3b8]">{track.subtitle}</p>
                    <div className="pt-2 border-t border-white/8 flex items-baseline justify-between">
                      <span className="text-[10px] uppercase tracking-wider text-[#94a3b8]">Rekord Areny</span>
                      <span className="font-mono-tech text-lg font-bold text-[#fbbf24] tabular-nums">
                        {best.toLocaleString('pl-PL')} pkt
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
