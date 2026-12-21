import React, { useState } from 'react';
import { Anchor, Check, Cpu, Lock, Palette, Sliders, Wrench, X, Zap } from 'lucide-react';
import {
  CAR_CATALOG,
  CAR_ORDER,
  createEmptyBuild,
  DEFAULT_GIERKOWOZ_SANDBOX,
  ENGINE_SLOT_LABELS,
  ENGINE_SWAP_CATALOG,
  PAINT_SWATCHES,
  TIRE_COMPOUND_CATALOG,
  TIRE_COMPOUND_ORDER,
  UPGRADE_CATALOG,
  getCompatibleEngineSwaps,
  getMaxUpgradeLevelForCar,
} from '../game/catalog';
import { CAR_GAUGE_THEMES } from '../game/gaugesConfig';
import { computeCarStats } from '../game/physics';
import { getDiscountedPrice } from '../game/progress';
import {
  computeCarRating,
  getRatingTierInfo,
  MAX_CAR_RATING,
} from '../game/rating';
import {
  BuildPresetType,
  CarClass,
  CarId,
  Drivetrain,
  EnginePartSlot,
  EngineSwapId,
  GameMode,
  PlayerProgress,
  SandboxGierkowozTuning,
  TireCompoundId,
  UpgradeKey,
} from '../game/types';

interface GarageModalProps {
  mode: GameMode;
  progress: PlayerProgress;
  initialPreset: BuildPresetType;
  onSelectCar: (carId: CarId) => void;
  onBuyCar: (carId: CarId) => void;
  onUpgradePart: (carId: CarId, preset: BuildPresetType, key: UpgradeKey, nextLevel: number, cost: number) => void;
  onSelectEngineSwap: (
    carId: CarId,
    preset: BuildPresetType,
    swapId: EngineSwapId,
    cost: number,
    maxPartLevel: number,
  ) => void;
  onUpgradeEnginePart: (
    carId: CarId,
    preset: BuildPresetType,
    slot: EnginePartSlot,
    nextLevel: number,
    cost: number,
  ) => void;
  onChangeCarColor: (carId: CarId, hex: string) => void;
  onChangeDrivetrain: (carId: CarId, preset: BuildPresetType, drivetrain: Drivetrain) => void;
  onSelectTireCompound: (carId: CarId, preset: BuildPresetType, compound: TireCompoundId, cost: number) => void;
  onUpdateGierkowoz: (patch: Partial<SandboxGierkowozTuning>) => void;
  onClose: () => void;
}

const ENGINE_SLOTS: EnginePartSlot[] = ['intake', 'internals', 'forcedInduction', 'ecuFuel'];

const CLASS_FILTERS: Array<{ id: 'all' | CarClass; label: string }> = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'gruz', label: 'Gruzy/Klasyki' },
  { id: 'mid', label: 'Średnia' },
  { id: 'super', label: 'Super' },
  { id: 'hyper', label: 'Hiper' },
  { id: 'special', label: 'Specjalne' },
];

export const GarageModal: React.FC<GarageModalProps> = ({
  mode,
  progress,
  initialPreset,
  onSelectCar,
  onBuyCar,
  onUpgradePart,
  onSelectEngineSwap,
  onUpgradeEnginePart,
  onChangeCarColor,
  onChangeDrivetrain,
  onSelectTireCompound,
  onUpdateGierkowoz,
  onClose,
}) => {
  const [editingPreset, setEditingPreset] = useState<BuildPresetType>(initialPreset);
  const [classFilter, setClassFilter] = useState<'all' | CarClass>('all');
  const selectedCar = progress.selectedCar;
  const carDef = CAR_CATALOG[selectedCar];

  const isFreeMode = mode === 'sandbox' || mode === 'training' || mode === 'drift_tutorial';
  const isOwned = isFreeMode || progress.ownedCars.includes(selectedCar);
  const isSandboxOnlyLocked = mode === 'campaign' && !!carDef.sandboxOnly;
  const activeBuild = progress.carBuilds[selectedCar][editingPreset];
  const stats = computeCarStats(selectedCar, activeBuild, mode, progress.sandboxGierkowoz, progress);
  const selectedRating = computeCarRating(stats);
  const selectedRatingTier = getRatingTierInfo(selectedRating);
  const buyPrice = getDiscountedPrice(carDef.price, progress);

  const currentSwapId: EngineSwapId = activeBuild.engineSwap || 'stock';
  const currentEngineDef = ENGINE_SWAP_CATALOG[currentSwapId] || ENGINE_SWAP_CATALOG.stock;
  const unlockedSwapsForCar = progress.unlockedEngineSwaps?.[selectedCar] || ['stock'];
  const compatibleSwaps = getCompatibleEngineSwaps(selectedCar);
  const maxUpgradeLvl = getMaxUpgradeLevelForCar(selectedCar);
  const currentCompoundId: TireCompoundId = activeBuild.tireCompound || 'street';
  const currentPaintHex = progress.carColors?.[selectedCar] || '';

  const filteredCars = CAR_ORDER.filter((id) => classFilter === 'all' || CAR_CATALOG[id].carClass === classFilter);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="garage-title"
      data-testid="garage-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/82 p-3 sm:p-5"
    >
      <div className="w-full max-w-6xl h-[90vh] zelbet-panel rounded-2xl flex flex-col overflow-hidden">
        <div className="zelbet-hazard-bar h-1 w-full shrink-0" />
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-[#10141d] border-b border-white/10">
          <div className="flex items-center gap-3">
            <Wrench className="w-5 h-5 text-[#f59e0b]" />
            <div>
              <h2 id="garage-title" className="font-display text-xl font-bold text-white uppercase tracking-wide">
                Garaż i Warsztat ({CAR_ORDER.length} Pojazdów) ·{' '}
                {isFreeMode ? 'DOSTĘP WOLNY (0 PLN)' : 'KAMPANIA'}
              </h2>
              <p className="text-xs text-[#94a3b8]">
                Osobne Buildy Wyścig/Drift, mieszanki opon, swapy dedykowane do auta i {CAR_ORDER.length} realistycznych pojazdów.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            {mode === 'campaign' && (
              <div className="font-mono-tech text-base font-bold text-[#4ade80] bg-[#13251a] border border-[#22c55e]/40 px-3 py-1 rounded-lg">
                {progress.cash.toLocaleString('pl-PL')} PLN
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Zamknij garaż"
              className="p-2 rounded-lg bg-[#252a36] hover:bg-[#323949] text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body 2-column */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* Left: Class Filter + Car List */}
          <div className="lg:col-span-4 border-r border-white/10 flex flex-col min-h-0 bg-[#0b0e15]">
            <div className="p-2.5 border-b border-white/8 flex flex-wrap gap-1 bg-[#0e121a]">
              {CLASS_FILTERS.map((cf) => (
                <button
                  key={cf.id}
                  type="button"
                  onClick={() => setClassFilter(cf.id)}
                  className={`px-2.5 py-1 rounded-md text-[10px] font-display font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                    classFilter === cf.id
                      ? 'bg-[#f59e0b] text-[#0b0e14]'
                      : 'bg-[#171d29] text-[#94a3b8] hover:text-white border border-white/6'
                  }`}
                >
                  {cf.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto zelbet-scroll p-3 space-y-1.5">
              {filteredCars.map((id) => {
                const c = CAR_CATALOG[id];
                const lockedSandbox = mode === 'campaign' && !!c.sandboxOnly;
                const owned = isFreeMode || progress.ownedCars.includes(id);
                const selected = selectedCar === id;
                const price = getDiscountedPrice(c.price, progress);
                const displayHex = progress.carColors?.[id] || c.primaryColor;

                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`garage-car-${id}`}
                    disabled={lockedSandbox}
                    onClick={() => onSelectCar(id)}
                    className={`w-full text-left p-2.5 rounded-xl cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      selected ? 'zelbet-card-active' : 'zelbet-card'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3.5 h-3.5 rounded-sm border border-white/25 shrink-0"
                          style={{ backgroundColor: displayHex }}
                        />
                        <span className="font-display font-bold text-sm text-white truncate">{c.name}</span>
                      </div>
                      {lockedSandbox ? (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#3b1d1d] text-[#f87171] shrink-0">
                          Tylko Sandbox
                        </span>
                      ) : owned ? (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#143320] text-[#4ade80] shrink-0">
                          {isFreeMode ? 'Wolny' : 'Posiadany'}
                        </span>
                      ) : (
                        <span className="font-mono-tech text-xs font-bold text-[#fbbf24] shrink-0">
                          {price.toLocaleString('pl-PL')} PLN
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] text-[#94a3b8] flex items-center gap-2 flex-wrap">
                      {(() => {
                        const rVal = computeCarRating(
                          computeCarStats(
                            id,
                            createEmptyBuild(c.defaultDrivetrain),
                            'campaign',
                            DEFAULT_GIERKOWOZ_SANDBOX,
                          ),
                        );
                        const rTier = getRatingTierInfo(rVal);
                        return (
                          <span
                            className="px-1.5 py-0.5 rounded font-mono-tech text-[10px] font-bold text-[#0b0e14]"
                            style={{
                              backgroundColor: rTier.color,
                              boxShadow: rTier.code === 'Z' ? '0 0 10px rgba(232,121,249,0.65)' : undefined,
                            }}
                          >
                            {rTier.code} {rVal}
                          </span>
                        );
                      })()}
                      <span>{c.baseHp} KM</span>
                      <span>{c.baseTorqueNm} Nm</span>
                      <span>{c.defaultDrivetrain}</span>
                      <span>{c.baseMassKg} kg</span>
                      {c.isBoat && (
                        <span className="inline-flex items-center gap-1 text-[#38bdf8] font-bold">
                          <Anchor className="w-3 h-3" /> 6x6 Woda
                        </span>
                      )}
                      {c.isElectric && (
                        <span className="inline-flex items-center gap-1 text-[#4ade80] font-bold">
                          <Zap className="w-3 h-3" /> EV
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Selected Car Specs, Paint, Engine Swap & Upgrades */}
          <div className="lg:col-span-8 overflow-y-auto zelbet-scroll p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 bg-[#1b2029] p-4 rounded-xl border border-[#2d3342]">
              <div>
                <div className="text-[11px] uppercase tracking-widest text-[#f59e0b] font-bold">
                  {carDef.sandboxOnly
                    ? 'PROTOTYP SANDBOX (DO 10 000 KM)'
                    : carDef.isBoat
                      ? 'AMFIBIA 6x6 (TOR + WODA)'
                      : carDef.isElectric
                        ? 'HIPERSAMOCHÓD ELEKTRYCZNY'
                        : 'POJAZD'}{' '}
                  · {stats.engineName}
                </div>
                <h3 className="font-display text-2xl font-bold text-white">{carDef.name}</h3>
                <p className="text-xs text-[#cbd5e1] mt-1">{carDef.tagline}</p>
              </div>
              <div className="flex items-center gap-3">
                <div
                  data-testid="garage-selected-rating"
                  className="flex items-center gap-2 bg-[#12161f] border border-white/12 rounded-xl px-3 py-2"
                >
                  <span
                    className="w-7 h-7 rounded inline-flex items-center justify-center font-display font-bold text-sm text-[#0b0e14]"
                    style={{
                      backgroundColor: selectedRatingTier.color,
                      boxShadow: selectedRatingTier.code === 'Z' ? '0 0 14px rgba(232,121,249,0.7)' : undefined,
                    }}
                  >
                    {selectedRatingTier.code}
                  </span>
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-[#94a3b8]">Ocena</div>
                    <div className="font-mono-tech text-base font-bold text-white leading-none tabular-nums">
                      {selectedRating}
                      <span className="text-[10px] text-[#64748b] font-normal">/{MAX_CAR_RATING}</span>
                    </div>
                  </div>
                </div>
                {!isOwned && !isSandboxOnlyLocked && (
                  <button
                    type="button"
                    disabled={progress.cash < buyPrice}
                    onClick={() => onBuyCar(selectedCar)}
                    className="px-5 py-2.5 rounded-lg bg-[#22c55e] hover:bg-[#4ade80] disabled:bg-[#2a303d] disabled:text-[#64748b] text-[#0f172a] font-display font-bold text-sm uppercase tracking-wider cursor-pointer disabled:cursor-not-allowed"
                  >
                    Kup Auto · {buyPrice.toLocaleString('pl-PL')} PLN
                  </button>
                )}
              </div>
            </div>

            {isOwned && (
              <div className="bg-[#1b1f28] border border-[#2d3342] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#cbd5e1]">
                  <Palette className="w-4 h-4 text-[#f59e0b]" />
                  Lakier Nadwozia (Gratis)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {PAINT_SWATCHES.map((sw) => {
                    const active = currentPaintHex === sw.hex;
                    const bg = sw.hex || carDef.primaryColor;
                    return (
                      <button
                        key={sw.name}
                        type="button"
                        title={sw.name}
                        onClick={() => onChangeCarColor(selectedCar, sw.hex)}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                          active
                            ? 'border-[#f59e0b] bg-[#262c38] text-white'
                            : 'border-[#2f3644] bg-[#14171d] text-[#94a3b8] hover:text-white'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-white/30"
                          style={{ backgroundColor: bg }}
                        />
                        {sw.hex === '' && <span>Seria</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="bg-[#181c24] border border-[#2d3342] rounded-xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-white/8 pb-2">
                <span className="text-[#94a3b8]">
                  Zestaw Wskaźników:{' '}
                  <strong style={{ color: CAR_GAUGE_THEMES[selectedCar].accentColor }}>
                    {CAR_GAUGE_THEMES[selectedCar].clusterTitle}
                  </strong>{' '}
                  <span className="text-[#64748b]">({CAR_GAUGE_THEMES[selectedCar].eraTag})</span>
                </span>
                <span className="font-mono-tech text-[#cbd5e1]">
                  {stats.isElectric ? (
                    <>Moc EV: <strong className="text-[#22d3ee]">{stats.maxPowerKw ?? Math.round(stats.horsepower * 0.7457)} kW</strong></>
                  ) : (
                    <>Redline: <strong className="text-[#f59e0b]">{stats.redlineRpm} RPM</strong></>
                  )}{' '}
                  · Koła: {stats.wheelCount}x · Opony: <strong className="text-[#38bdf8]">{stats.tireCompoundName ?? 'Drogowe'}</strong>
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                {[
                  { label: 'Moc', val: `${stats.horsepower} KM`, pct: Math.min(100, (stats.horsepower / 1500) * 100), bar: '#f59e0b', accent: 'text-[#f59e0b]' },
                  { label: 'Moment', val: `${stats.torqueNm} Nm`, pct: Math.min(100, (stats.torqueNm / 2000) * 100), bar: '#fb923c', accent: 'text-[#fb923c]' },
                  { label: 'Masa', val: `${stats.massKg} kg`, pct: Math.min(100, Math.max(15, 100 - ((stats.massKg - 600) / 2200) * 85)), bar: '#e2e8f0', accent: 'text-white' },
                  { label: 'Przyczepność', val: `${stats.grip.toFixed(2)}x`, pct: Math.min(100, (stats.grip / 2.2) * 100), bar: '#4ade80', accent: 'text-[#4ade80]' },
                  { label: 'Skręt kół', val: `${stats.steeringLockDeg}°`, pct: Math.min(100, (stats.steeringLockDeg / 75) * 100), bar: '#38bdf8', accent: 'text-[#38bdf8]' },
                  { label: 'V-Max', val: `${Math.round(stats.maxSpeedKmh)} km/h`, pct: Math.min(100, (stats.maxSpeedKmh / 440) * 100), bar: '#a78bfa', accent: 'text-white' },
                ].map((st) => (
                  <div key={st.label} className="bg-[#12151b] border border-white/8 rounded-lg p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-[#94a3b8]">{st.label}</div>
                    <div className={`font-mono-tech text-sm font-bold mt-0.5 tabular-nums ${st.accent}`}>{st.val}</div>
                    <div className="h-1 bg-[#1f242f] rounded-full overflow-hidden mt-1.5">
                      <div className="h-full transition-all" style={{ width: `${st.pct}%`, backgroundColor: st.bar }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {selectedCar === 'gierkowoz' && mode === 'sandbox' ? (
              <div className="bg-[#1f181a] border-2 border-[#f59e0b]/70 rounded-xl p-4 space-y-4">
                <div className="flex items-center gap-2 text-[#f59e0b] font-display font-bold text-base uppercase">
                  <Sliders className="w-4 h-4" />
                  Pełna Edycja Gierkowozu (Limity Sandbox 10 000 KM!)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="flex justify-between text-xs text-[#e2e8f0] mb-1">
                      <span>Moc silnika (KM)</span>
                      <span className="font-mono-tech font-bold text-[#f59e0b]">{progress.sandboxGierkowoz.horsepower} KM</span>
                    </label>
                    <input
                      type="range"
                      min={200}
                      max={10000}
                      step={50}
                      value={progress.sandboxGierkowoz.horsepower}
                      onChange={(e) => onUpdateGierkowoz({ horsepower: Number(e.target.value) })}
                      className="w-full accent-[#f59e0b]"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-xs text-[#e2e8f0] mb-1">
                      <span>Moment obrotowy (Nm)</span>
                      <span className="font-mono-tech font-bold text-[#f59e0b]">{progress.sandboxGierkowoz.torqueNm} Nm</span>
                    </label>
                    <input
                      type="range"
                      min={200}
                      max={15000}
                      step={50}
                      value={progress.sandboxGierkowoz.torqueNm}
                      onChange={(e) => onUpdateGierkowoz({ torqueNm: Number(e.target.value) })}
                      className="w-full accent-[#f59e0b]"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-xs text-[#e2e8f0] mb-1">
                      <span>Przyczepność (Grip)</span>
                      <span className="font-mono-tech font-bold text-[#4ade80]">{progress.sandboxGierkowoz.gripMultiplier.toFixed(2)}x</span>
                    </label>
                    <input
                      type="range"
                      min={0.3}
                      max={4.0}
                      step={0.05}
                      value={progress.sandboxGierkowoz.gripMultiplier}
                      onChange={(e) => onUpdateGierkowoz({ gripMultiplier: Number(e.target.value) })}
                      className="w-full accent-[#4ade80]"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-xs text-[#e2e8f0] mb-1">
                      <span>Masa auta (kg)</span>
                      <span className="font-mono-tech font-bold text-white">{progress.sandboxGierkowoz.massKg} kg</span>
                    </label>
                    <input
                      type="range"
                      min={400}
                      max={4500}
                      step={25}
                      value={progress.sandboxGierkowoz.massKg}
                      onChange={(e) => onUpdateGierkowoz({ massKg: Number(e.target.value) })}
                      className="w-full accent-[#38bdf8]"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-xs text-[#e2e8f0] mb-1">
                      <span>Skręt kół (Angle Kit)</span>
                      <span className="font-mono-tech font-bold text-[#38bdf8]">{progress.sandboxGierkowoz.steeringLockDeg}°</span>
                    </label>
                    <input
                      type="range"
                      min={30}
                      max={80}
                      step={1}
                      value={progress.sandboxGierkowoz.steeringLockDeg}
                      onChange={(e) => onUpdateGierkowoz({ steeringLockDeg: Number(e.target.value) })}
                      className="w-full accent-[#38bdf8]"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-xs text-[#e2e8f0] mb-1">
                      <span>Docisk Aero & Nitro</span>
                      <span className="font-mono-tech font-bold text-[#38bdf8]">{progress.sandboxGierkowoz.aeroDownforce.toFixed(1)}x</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={3.0}
                      step={0.1}
                      value={progress.sandboxGierkowoz.aeroDownforce}
                      onChange={(e) =>
                        onUpdateGierkowoz({
                          aeroDownforce: Number(e.target.value),
                          nitroPower: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#38bdf8]"
                    />
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#cbd5e1] mb-1.5">Napęd Gierkowozu</div>
                  <div className="flex gap-2">
                    {(['FWD', 'RWD', 'AWD'] as Drivetrain[]).map((dt) => (
                      <button
                        key={dt}
                        type="button"
                        onClick={() => onUpdateGierkowoz({ drivetrain: dt })}
                        className={`px-4 py-1.5 rounded-lg font-display font-bold text-sm cursor-pointer ${
                          progress.sandboxGierkowoz.drivetrain === dt
                            ? 'bg-[#f59e0b] text-[#111316]'
                            : 'bg-[#252a36] text-[#cbd5e1]'
                        }`}
                      >
                        {dt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 bg-[#1b1f28] p-3 rounded-xl border border-[#2d3342]">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingPreset('race')}
                      className={`px-4 py-2 rounded-lg font-display font-bold text-sm uppercase tracking-wider cursor-pointer ${
                        editingPreset === 'race'
                          ? 'bg-[#f59e0b] text-[#111316]'
                          : 'bg-[#252a36] text-[#cbd5e1] hover:bg-[#2f3646]'
                      }`}
                    >
                      Build 1: WYŚCIG
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingPreset('drift')}
                      className={`px-4 py-2 rounded-lg font-display font-bold text-sm uppercase tracking-wider cursor-pointer ${
                        editingPreset === 'drift'
                          ? 'bg-[#38bdf8] text-[#111316]'
                          : 'bg-[#252a36] text-[#cbd5e1] hover:bg-[#2f3646]'
                      }`}
                    >
                      Build 2: DRIFT
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#94a3b8]">Napęd ({editingPreset === 'drift' ? 'Drift' : 'Wyścig'}):</span>
                    {(['FWD', 'RWD', 'AWD'] as Drivetrain[]).map((dt) => {
                      const swapCost = isFreeMode ? 0 : getDiscountedPrice(3000, progress);
                      const isCur = activeBuild.drivetrain === dt;
                      return (
                        <button
                          key={dt}
                          type="button"
                          disabled={!isOwned || isCur || (!isFreeMode && progress.cash < swapCost)}
                          onClick={() => onChangeDrivetrain(selectedCar, editingPreset, dt)}
                          className={`px-3 py-1.5 rounded-md font-display font-bold text-xs cursor-pointer disabled:cursor-not-allowed ${
                            isCur
                              ? 'bg-[#22c55e] text-[#0f172a]'
                              : 'bg-[#252a36] hover:bg-[#323949] text-white disabled:opacity-45'
                          }`}
                        >
                          {dt} {!isCur && !isFreeMode ? `(${swapCost.toLocaleString('pl-PL')})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!isOwned ? (
                  <div className="p-6 rounded-xl bg-[#1a1d24] border border-[#2d3342] text-center text-sm text-[#94a3b8]">
                    <Lock className="w-6 h-6 mx-auto mb-2 text-[#f59e0b]" />
                    Kup ten samochód powyżej, aby odblokować swapy silników i modyfikacje w Kampanii.
                  </div>
                ) : (
                  <>
                    <div className="bg-[#181c24] border border-[#2f3646] rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Cpu className="w-4 h-4 text-[#f59e0b]" />
                          <h4 className="font-display font-bold text-sm uppercase tracking-wider text-white">
                            Wybór Silnika do Swapa (Im wyższy Tier, tym lepsze części!)
                          </h4>
                        </div>
                        <span className="text-[11px] font-mono-tech text-[#f59e0b]">
                          Aktywny: {currentEngineDef.shortName} (Max części: Poz. {currentEngineDef.maxPartLevel})
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {compatibleSwaps.map((swapId) => {
                          const eng = ENGINE_SWAP_CATALOG[swapId];
                          const isEquipped = currentSwapId === swapId;
                          const isUnlocked =
                            isFreeMode || swapId === 'stock' || unlockedSwapsForCar.includes(swapId);
                          const swapPrice = isFreeMode ? 0 : getDiscountedPrice(eng.price, progress);
                          const canAfford = isUnlocked || progress.cash >= swapPrice;
                          const hpLabel = swapId === 'stock' ? `${carDef.baseHp} KM` : `${eng.baseHp} KM`;
                          const tqLabel = swapId === 'stock' ? `${carDef.baseTorqueNm} Nm` : `${eng.baseTorqueNm} Nm`;

                          return (
                            <div
                              key={swapId}
                              className={`rounded-lg border p-3 flex flex-col justify-between ${
                                isEquipped
                                  ? 'bg-[#222836] border-[#f59e0b]'
                                  : 'bg-[#14171d] border-[#29303d]'
                              }`}
                            >
                              <div>
                                <div className="flex items-center justify-between gap-1.5">
                                  <span
                                    className="text-[10px] font-mono-tech font-bold uppercase px-1.5 py-0.5 rounded text-[#0f172a] whitespace-nowrap shrink-0"
                                    style={{ backgroundColor: eng.badgeColor }}
                                  >
                                    TIER {eng.tier} · MAX POZ.{eng.maxPartLevel}
                                  </span>
                                  {isEquipped && (
                                    <span className="text-[10px] font-bold uppercase text-[#4ade80] shrink-0">Zamontowany</span>
                                  )}
                                </div>
                                <div className="font-display font-bold text-sm text-white mt-1.5">{eng.name}</div>
                                <div className="text-[11px] font-mono-tech text-[#f59e0b] mt-0.5">
                                  Baza: {hpLabel} · {tqLabel}
                                </div>
                                <p className="text-[10.5px] text-[#94a3b8] mt-1 leading-snug">{eng.description}</p>
                              </div>

                              <div className="mt-2.5 pt-2 border-t border-[#262c38]">
                                {isEquipped ? (
                                  <div className="text-[11px] font-bold text-[#4ade80] flex items-center gap-1">
                                    <Check className="w-3.5 h-3.5" /> Aktywny w tym presęcie
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!canAfford}
                                    onClick={() =>
                                      onSelectEngineSwap(selectedCar, editingPreset, swapId, swapPrice, eng.maxPartLevel)
                                    }
                                    className="w-full py-1.5 px-2.5 rounded bg-[#f59e0b] hover:bg-[#fbbf24] disabled:bg-[#2a303d] disabled:text-[#64748b] text-[#111316] font-display font-bold text-xs uppercase cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    {isUnlocked
                                      ? 'Zamontuj Silnik'
                                      : `Kup Swap · ${swapPrice.toLocaleString('pl-PL')} PLN`}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-display font-bold text-sm uppercase tracking-wider text-white">
                          Części Dedykowane pod Silnik: <span className="text-[#f59e0b]">{currentEngineDef.name}</span>
                        </h4>
                        <span className="text-[11px] text-[#94a3b8]">
                          Limit dla tego bloku: <strong className="text-white">Poziom {currentEngineDef.maxPartLevel} / 5</strong>
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {ENGINE_SLOTS.map((slot) => {
                          const tree = currentEngineDef.partTrees[slot];
                          const rawLevel = activeBuild.engineParts?.[slot] ?? 0;
                          const curLevel = Math.min(currentEngineDef.maxPartLevel, rawLevel);
                          const currentTier = tree[curLevel];
                          const nextTier = curLevel < currentEngineDef.maxPartLevel ? tree[curLevel + 1] : undefined;
                          const nextCost = nextTier
                            ? isFreeMode
                              ? 0
                              : getDiscountedPrice(nextTier.cost, progress)
                            : 0;

                          return (
                            <div
                              key={slot}
                              className="bg-[#1b1f28] border border-[#f59e0b]/35 rounded-xl p-3.5 flex flex-col justify-between"
                            >
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-display font-bold text-sm text-white">
                                    {ENGINE_SLOT_LABELS[slot]}
                                  </span>
                                  <span className="text-[11px] font-mono-tech font-bold text-[#f59e0b]">
                                    Poz. {curLevel} / {currentEngineDef.maxPartLevel}
                                  </span>
                                </div>
                                <div className="text-xs text-[#4ade80] mt-1 font-medium">{currentTier?.name}</div>
                                <div className="text-[11px] text-[#94a3b8] mt-0.5">{currentTier?.summary}</div>
                              </div>

                              <div className="mt-3 pt-2.5 border-t border-[#2a303d] flex items-center justify-between gap-2">
                                {nextTier ? (
                                  <>
                                    <div className="text-[11px] text-[#cbd5e1] truncate" title={nextTier.summary}>
                                      Następna: <span className="font-semibold text-white">{nextTier.name}</span>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={!isFreeMode && progress.cash < nextCost}
                                      onClick={() =>
                                        onUpgradeEnginePart(selectedCar, editingPreset, slot, curLevel + 1, nextCost)
                                      }
                                      className="shrink-0 px-3 py-1.5 rounded-md bg-[#f59e0b] hover:bg-[#fbbf24] disabled:bg-[#2a303d] disabled:text-[#64748b] text-[#111316] font-display font-bold text-xs uppercase cursor-pointer disabled:cursor-not-allowed"
                                    >
                                      {isFreeMode ? 'Załóż (0 PLN)' : `${nextCost.toLocaleString('pl-PL')} PLN`}
                                    </button>
                                  </>
                                ) : (
                                  <div className="flex items-center justify-between w-full gap-2 text-[11px] font-semibold">
                                    <span className="flex items-center gap-1 text-[#4ade80]">
                                      <Check className="w-3.5 h-3.5" /> Maks dla tego silnika
                                    </span>
                                    {currentEngineDef.maxPartLevel < 5 && (
                                      <span className="text-[#f59e0b]">Lepszy swap odblokuje Poz. {currentEngineDef.maxPartLevel + 1}+</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Tire Compound Selector */}
                    <div className="bg-[#181c24] border border-[#38bdf8]/40 rounded-xl p-4 space-y-3" data-testid="garage-tire-compounds">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-display font-bold text-sm uppercase tracking-wider text-white">
                          Mieszanka Opon (Oddzielnie od Ulepszeń Przyczepności!)
                        </h4>
                        <span className="text-[11px] font-mono-tech text-[#38bdf8]">
                          Założone: {TIRE_COMPOUND_CATALOG[currentCompoundId].name}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {TIRE_COMPOUND_ORDER.map((compId) => {
                          const comp = TIRE_COMPOUND_CATALOG[compId];
                          const equipped = currentCompoundId === compId;
                          const price = isFreeMode ? 0 : getDiscountedPrice(comp.price, progress);
                          const canAfford = equipped || progress.cash >= price;
                          return (
                            <button
                              key={compId}
                              type="button"
                              data-testid={`tire-compound-${compId}`}
                              disabled={!equipped && !canAfford}
                              onClick={() => !equipped && onSelectTireCompound(selectedCar, editingPreset, compId, price)}
                              className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                equipped
                                  ? 'bg-[#132231] border-[#38bdf8]'
                                  : 'bg-[#12161e] border-white/10 hover:border-white/25'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span
                                  className="text-[9.5px] font-mono-tech font-bold uppercase px-1.5 py-0.5 rounded text-[#0b0e14]"
                                  style={{ backgroundColor: comp.badgeColor }}
                                >
                                  {comp.shortName}
                                </span>
                                <span className={`text-[10px] font-mono-tech font-bold ${equipped ? 'text-[#4ade80]' : 'text-[#fbbf24]'}`}>
                                  {equipped ? 'Założone' : price === 0 ? 'Gratis' : `${price.toLocaleString('pl-PL')} PLN`}
                                </span>
                              </div>
                              <div className="font-display text-xs font-bold text-white mt-1.5">{comp.name}</div>
                              <div className="text-[10px] font-mono-tech text-[#94a3b8] mt-0.5">
                                Lat x{comp.lateralMult.toFixed(2)} · Long x{comp.longMult.toFixed(2)}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-display font-bold text-sm uppercase tracking-wider text-white">
                          Podwozie, Opony (do +67%), Aerodynamika i Nitro
                        </h4>
                        <span className="text-[11px] font-mono-tech text-[#38bdf8]">
                          Limit dla tego auta: <strong className="text-white">Poz. {maxUpgradeLvl} / 5</strong>
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {UPGRADE_CATALOG.map((cat) => {
                          const rawLevel = activeBuild.upgrades[cat.key] ?? 0;
                          const curLevel = Math.min(maxUpgradeLvl, rawLevel);
                          const currentTier = cat.tiers[curLevel];
                          const nextTier = curLevel < maxUpgradeLvl ? cat.tiers[curLevel + 1] : undefined;
                          const nextCost = nextTier
                            ? isFreeMode
                              ? 0
                              : getDiscountedPrice(nextTier.cost, progress)
                            : 0;

                          return (
                            <div
                              key={cat.key}
                              className="bg-[#1b1f28] border border-[#2d3342] rounded-xl p-3.5 flex flex-col justify-between"
                            >
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-display font-bold text-sm text-white">{cat.label}</span>
                                  <span className="text-[11px] font-mono-tech font-bold text-[#38bdf8] whitespace-nowrap shrink-0">
                                    Poz. {curLevel} / {maxUpgradeLvl}
                                  </span>
                                </div>
                                <div className="text-xs text-[#4ade80] mt-1 font-medium">{currentTier?.name}</div>
                                <div className="text-[11px] text-[#94a3b8] mt-0.5">{currentTier?.summary}</div>
                              </div>

                              <div className="mt-3 pt-2.5 border-t border-[#2a303d] flex items-center justify-between gap-2">
                                {nextTier ? (
                                  <>
                                    <div className="text-[11px] text-[#cbd5e1] truncate" title={nextTier.summary}>
                                      Następny: <span className="font-semibold text-white">{nextTier.name}</span>
                                    </div>
                                    <button
                                      type="button"
                                      data-testid={`upgrade-${cat.key}-btn`}
                                      disabled={!isFreeMode && progress.cash < nextCost}
                                      onClick={() =>
                                        onUpgradePart(selectedCar, editingPreset, cat.key, curLevel + 1, nextCost)
                                      }
                                      className="shrink-0 px-3 py-1.5 rounded-md bg-[#38bdf8] hover:bg-[#7dd3fc] disabled:bg-[#2a303d] disabled:text-[#64748b] text-[#111316] font-display font-bold text-xs uppercase cursor-pointer disabled:cursor-not-allowed"
                                    >
                                      {isFreeMode ? 'Załóż (0 PLN)' : `${nextCost.toLocaleString('pl-PL')} PLN`}
                                    </button>
                                  </>
                                ) : (
                                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#4ade80]">
                                    <Check className="w-4 h-4" />
                                    {maxUpgradeLvl < 5 ? `Max dla tego auta (${maxUpgradeLvl}/5)` : 'Maksymalny poziom'}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
