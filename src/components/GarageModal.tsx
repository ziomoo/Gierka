import React, { useEffect, useMemo, useState } from 'react';
import {
  Anchor,
  ArrowUpDown,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Gauge,
  Lock,
  Move,
  Palette,
  RefreshCw,
  RotateCw,
  Search,
  Sliders,
  Trash2,
  Wrench,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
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
import { DECAL_COLOR_SWATCHES, DECAL_STYLES, RIM_COLOR_SWATCHES } from '../game/objectives';
import { computeCarStats } from '../game/physics';
import { getDiscountedPrice } from '../game/progress';
import { computeCarRating, getRatingTierInfo, MAX_CAR_RATING } from '../game/rating';
import { GamepadStatus, getGamepadGlyphs } from '../game/gamepad';
import {
  BuildPresetType,
  CarClass,
  CarId,
  CarLiveryConfig,
  DecalStyle,
  Drivetrain,
  EnginePartSlot,
  EngineSwapId,
  GameMode,
  PlayerProgress,
  SandboxGierkowozTuning,
  TireCompoundId,
  UpgradeKey,
} from '../game/types';
import { ControllerGlyph } from './ControllerGlyph';

interface GarageModalProps {
  mode: GameMode;
  progress: PlayerProgress;
  gamepadStatus?: GamepadStatus;
  initialPreset: BuildPresetType;
  onSelectCar: (carId: CarId) => void;
  onPreviewCarChange?: (carId: CarId) => void;
  onCameraZoom?: (delta: number) => void;
  onCameraReset?: () => void;
  onCameraAutoRotate?: () => void;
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
  onChangeCarLivery?: (carId: CarId, livery: CarLiveryConfig) => void;
  onSaveCarLiverySlot?: (carId: CarId, name: string, livery: CarLiveryConfig) => void;
  onDeleteCarLiverySlot?: (carId: CarId, slotId: string) => void;
  onChangeDrivetrain: (carId: CarId, preset: BuildPresetType, drivetrain: Drivetrain) => void;
  onSelectTireCompound: (carId: CarId, preset: BuildPresetType, compound: TireCompoundId, cost: number) => void;
  onUpdateGierkowoz: (patch: Partial<SandboxGierkowozTuning>) => void;
  onClose: () => void;
}

const ENGINE_SLOTS: EnginePartSlot[] = ['intake', 'internals', 'forcedInduction', 'ecuFuel'];

const CLASS_FILTERS: Array<{ id: 'all' | CarClass; label: string }> = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'gruz', label: 'Gruzy' },
  { id: 'mid', label: 'Średnia' },
  { id: 'super', label: 'Super' },
  { id: 'hyper', label: 'Hiper' },
  { id: 'special', label: 'Spec.' },
];

type GarageSortKey = 'default' | 'price_asc' | 'price_desc' | 'pi_desc' | 'pi_asc' | 'hp_desc';
type GarageRightTab = 'livery' | 'swaps' | 'engine' | 'tires' | 'parts';

export const GarageModal: React.FC<GarageModalProps> = ({
  mode,
  progress,
  gamepadStatus,
  initialPreset,
  onSelectCar,
  onPreviewCarChange,
  onCameraZoom,
  onCameraReset,
  onCameraAutoRotate,
  onBuyCar,
  onUpgradePart,
  onSelectEngineSwap,
  onUpgradeEnginePart,
  onChangeCarColor,
  onChangeCarLivery,
  onSaveCarLiverySlot,
  onDeleteCarLiverySlot,
  onChangeDrivetrain,
  onSelectTireCompound,
  onUpdateGierkowoz,
  onClose,
}) => {
  const [editingPreset, setEditingPreset] = useState<BuildPresetType>(initialPreset);
  const [rightTab, setRightTab] = useState<GarageRightTab>('livery');
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [classFilter, setClassFilter] = useState<'all' | CarClass>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<GarageSortKey>('default');
  // Browsing/previewing cars updates the 3D showroom ONLY — never auto-equips!
  const [previewCarId, setPreviewCarId] = useState<CarId>(progress.selectedCar);
  const [liveryName, setLiveryName] = useState('');

  useEffect(() => {
    onPreviewCarChange?.(previewCarId);
  }, [previewCarId, onPreviewCarChange]);

  const equippedCarId = progress.selectedCar;
  const selectedCar = previewCarId;
  const isEquippedCar = selectedCar === equippedCarId;
  const carDef = CAR_CATALOG[selectedCar];

  const isFreeMode = mode === 'sandbox' || mode === 'training' || mode === 'drift_tutorial';
  const isOwned = isFreeMode || progress.ownedCars.includes(selectedCar);
  const isSandboxOnlyLocked = mode === 'campaign' && !!carDef.sandboxOnly;
  const activeBuild = progress.carBuilds[selectedCar][editingPreset];
  const stats = computeCarStats(selectedCar, activeBuild, mode, progress.sandboxGierkowoz, progress);
  const selectedRating = computeCarRating(stats);
  const selectedRatingTier = getRatingTierInfo(selectedRating);
  const buyPrice = getDiscountedPrice(carDef.price, progress);

  const equippedBuild = progress.carBuilds[equippedCarId][editingPreset];
  const equippedStats = computeCarStats(equippedCarId, equippedBuild, mode, progress.sandboxGierkowoz, progress);
  const equippedRating = computeCarRating(equippedStats);

  const currentSwapId: EngineSwapId = activeBuild.engineSwap || 'stock';
  const currentEngineDef = ENGINE_SWAP_CATALOG[currentSwapId] || ENGINE_SWAP_CATALOG.stock;
  const unlockedSwapsForCar = progress.unlockedEngineSwaps?.[selectedCar] || ['stock'];
  const compatibleSwaps = getCompatibleEngineSwaps(selectedCar);
  const maxUpgradeLvl = getMaxUpgradeLevelForCar(selectedCar);
  const currentCompoundId: TireCompoundId = activeBuild.tireCompound || 'street';
  const currentPaintHex = progress.carColors?.[selectedCar] || '';
  const currentLivery: CarLiveryConfig = progress.carLiveries?.[selectedCar] ?? {
    paintColor: currentPaintHex || carDef.primaryColor,
    rimColor: '#cbd5e1',
    decalStyle: 'none',
    decalColor: '#f8fafc',
  };
  const savedSlots = progress.savedLiveries?.[selectedCar] ?? [];

  const catalogMeta = useMemo(() => {
    const map: Partial<Record<CarId, { rating: number; price: number; hp: number }>> = {};
    for (const id of CAR_ORDER) {
      const c = CAR_CATALOG[id];
      const st = computeCarStats(id, createEmptyBuild(c.defaultDrivetrain), 'campaign', DEFAULT_GIERKOWOZ_SANDBOX);
      map[id] = {
        rating: computeCarRating(st),
        price: getDiscountedPrice(c.price, progress),
        hp: c.baseHp,
      };
    }
    return map;
  }, [progress.xpPerks.tuner_discount]);

  const filteredCars = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = CAR_ORDER.filter((id) => {
      const c = CAR_CATALOG[id];
      if (classFilter !== 'all' && c.carClass !== classFilter) return false;
      if (q) {
        const hay = `${c.name} ${c.shortName} ${c.defaultDrivetrain} ${c.carClass} ${c.tagline}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortBy === 'price_asc') list.sort((a, b) => (catalogMeta[a]?.price ?? 0) - (catalogMeta[b]?.price ?? 0));
    else if (sortBy === 'price_desc') list.sort((a, b) => (catalogMeta[b]?.price ?? 0) - (catalogMeta[a]?.price ?? 0));
    else if (sortBy === 'pi_desc') list.sort((a, b) => (catalogMeta[b]?.rating ?? 0) - (catalogMeta[a]?.rating ?? 0));
    else if (sortBy === 'pi_asc') list.sort((a, b) => (catalogMeta[a]?.rating ?? 0) - (catalogMeta[b]?.rating ?? 0));
    else if (sortBy === 'hp_desc') list.sort((a, b) => (catalogMeta[b]?.hp ?? 0) - (catalogMeta[a]?.hp ?? 0));
    return list;
  }, [classFilter, searchQuery, sortBy, catalogMeta]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="garage-title"
      data-testid="garage-modal"
      className="fixed inset-0 z-40 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4 gap-2.5 overflow-y-auto lg:overflow-hidden"
    >
      {/* Top Floating Showroom Header */}
      <header className="pointer-events-auto anim-enter-down zelbet-panel rounded-xl px-3.5 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Wrench className="w-5 h-5 text-[#f59e0b] shrink-0" />
          <div className="min-w-0">
            <h2 id="garage-title" className="font-display text-base sm:text-lg font-bold text-white uppercase tracking-wide truncate">
              Salon & Garaż ({CAR_ORDER.length} Aut) ·{' '}
              <span className="text-[#fbbf24]">{isFreeMode ? 'Dostęp Wolny' : 'Kampania'}</span>
            </h2>
          </div>
        </div>

        {/* Center Floating Car Nameplate on Wide Screens */}
        <div className="hidden xl:flex items-center gap-2.5 text-xs">
          <span
            className="w-6 h-6 rounded inline-flex items-center justify-center font-display font-bold text-xs text-[#0b0e14]"
            style={{ backgroundColor: selectedRatingTier.color }}
          >
            {selectedRatingTier.code}
          </span>
          <span className="font-display font-bold text-white text-sm">{carDef.name}</span>
          <span className="text-white/25">·</span>
          <span className="font-mono-tech text-[#f59e0b] font-bold tabular-nums">{stats.horsepower} KM</span>
          <span className="text-white/25">·</span>
          <span className="font-mono-tech text-[#38bdf8] font-bold">{stats.drivetrain}</span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {mode === 'campaign' && (
            <div className="font-mono-tech text-xs sm:text-sm font-bold text-[#4ade80] bg-[#13251a] border border-[#22c55e]/40 px-2.5 py-1 rounded-lg tabular-nums">
              {progress.cash.toLocaleString('pl-PL')} PLN
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij garaż"
            className="p-1.5 sm:p-2 rounded-lg bg-[#252a36] hover:bg-[#323949] text-white cursor-pointer zelbet-btn-spring"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>
      </header>

      {/* Main Split: Left Car List Drawer + Open 3D Center Viewport + Right Tuning/Livery Drawer */}
      <div className="relative flex-1 flex flex-col lg:flex-row justify-between items-stretch gap-3 min-h-0">
        {/* LEFT DRAWER: Search, Filter & Vehicle Selector */}
        <aside className="pointer-events-auto anim-enter-left w-full lg:w-[282px] xl:w-[300px] shrink-0 zelbet-panel rounded-2xl overflow-hidden flex flex-col max-h-[38vh] lg:max-h-full min-h-0">
          <div className="zelbet-hazard-bar h-0.5 w-full shrink-0" />
          <div className="p-2.5 border-b border-white/8 space-y-2 bg-[#0e121a]/90 shrink-0">
            <div className="flex gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[#64748b] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="garage-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Szukaj auta..."
                  className="w-full bg-[#151a24] border border-white/10 focus:border-[#f59e0b] rounded-md pl-8 pr-2 py-1 text-[11px] text-white outline-none"
                />
              </div>
              <div className="relative shrink-0">
                <ArrowUpDown className="w-3 h-3 text-[#94a3b8] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  data-testid="garage-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as GarageSortKey)}
                  className="bg-[#151a24] border border-white/10 focus:border-[#f59e0b] rounded-md pl-6 pr-2 py-1 text-[11px] text-white outline-none cursor-pointer"
                >
                  <option value="default">Domyślne</option>
                  <option value="price_asc">Cena ↑</option>
                  <option value="price_desc">Cena ↓</option>
                  <option value="pi_desc">PI ↓</option>
                  <option value="pi_asc">PI ↑</option>
                  <option value="hp_desc">Moc ↓</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {CLASS_FILTERS.map((cf) => (
                <button
                  key={cf.id}
                  type="button"
                  onClick={() => setClassFilter(cf.id)}
                  className={`px-2 py-0.5 rounded-md text-[9.5px] font-display font-bold uppercase tracking-wider cursor-pointer zelbet-btn-spring ${
                    classFilter === cf.id
                      ? 'bg-[#f59e0b] text-[#0b0e14]'
                      : 'bg-[#171d29] text-[#94a3b8] hover:text-white border border-white/6'
                  }`}
                >
                  {cf.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto zelbet-scroll p-2.5 space-y-1.5 min-h-0">
            {filteredCars.length === 0 && (
              <div className="text-center text-xs text-[#64748b] py-8">Brak pojazdów pasujących do wyszukiwania.</div>
            )}
            {filteredCars.map((id) => {
              const c = CAR_CATALOG[id];
              const lockedSandbox = mode === 'campaign' && !!c.sandboxOnly;
              const owned = isFreeMode || progress.ownedCars.includes(id);
              const selected = selectedCar === id;
              const isEquipped = equippedCarId === id;
              const price = getDiscountedPrice(c.price, progress);
              const displayHex = progress.carColors?.[id] || c.primaryColor;
              const meta = catalogMeta[id];
              const rVal = meta?.rating ?? 500;
              const rTier = getRatingTierInfo(rVal);

              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`garage-car-${id}`}
                  onClick={() => setPreviewCarId(id)}
                  className={`w-full text-left p-2 rounded-xl cursor-pointer ${
                    lockedSandbox ? 'opacity-65' : ''
                  } ${selected ? 'zelbet-card-active' : 'zelbet-card'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-sm border border-white/25 shrink-0"
                        style={{ backgroundColor: displayHex }}
                      />
                      <span className="font-display font-bold text-xs text-white truncate">{c.name}</span>
                    </div>
                    {lockedSandbox ? (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#3b1d1d] text-[#f87171] shrink-0">
                        Sandbox
                      </span>
                    ) : isEquipped ? (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#f59e0b]/20 text-[#fbbf24] border border-[#f59e0b]/40 shrink-0">
                        Wypos.
                      </span>
                    ) : owned ? (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#143320] text-[#4ade80] shrink-0">
                        {isFreeMode ? 'Wolny' : 'Masz'}
                      </span>
                    ) : (
                      <span className="font-mono-tech text-[10.5px] font-bold text-[#fbbf24] shrink-0 tabular-nums">
                        {price.toLocaleString('pl-PL')}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-[10px] text-[#94a3b8] flex items-center gap-1.5 flex-wrap">
                    <span
                      className="px-1 py-0.5 rounded font-mono-tech text-[9px] font-bold text-[#0b0e14] leading-none"
                      style={{ backgroundColor: rTier.color }}
                    >
                      {rTier.code} {rVal}
                    </span>
                    <span className="tabular-nums">{c.baseHp} KM</span>
                    <span>·</span>
                    <span>{c.defaultDrivetrain}</span>
                    {c.isBoat && (
                      <span className="inline-flex items-center gap-0.5 text-[#38bdf8] font-bold">
                        <Anchor className="w-2.5 h-2.5" /> 6x6
                      </span>
                    )}
                    {c.isElectric && (
                      <span className="inline-flex items-center gap-0.5 text-[#4ade80] font-bold">
                        <Zap className="w-2.5 h-2.5" /> EV
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* CENTER: Open Transparent 3D Showroom Window (mouse drag orbits camera, wheel zooms) */}
        <div className="hidden lg:flex flex-col items-center justify-end flex-1 min-w-0 pointer-events-none pb-1">
          <div
            data-testid="garage-camera-controls"
            className="pointer-events-auto anim-enter-up zelbet-panel-soft rounded-xl px-2.5 py-1.5 flex items-center gap-2 text-[10.5px] text-[#cbd5e1]"
          >
            <span className="hidden xl:inline-flex items-center gap-1.5 text-[#94a3b8] pr-2.5 border-r border-white/10 whitespace-nowrap shrink-0">
              {gamepadStatus?.connected ? (
                (() => {
                  const padBrand = gamepadStatus.brand === 'playstation' ? 'playstation' : 'xbox';
                  const g = getGamepadGlyphs(padBrand);
                  return (
                    <>
                      <ControllerGlyph label={g.lookCamera} brand={padBrand} /> Obrót
                      <ControllerGlyph label={g.brake} brand={padBrand} />
                      <ControllerGlyph label={g.throttle} brand={padBrand} /> Zoom
                      <ControllerGlyph label={g.tabPrev} brand={padBrand} />
                      <ControllerGlyph label={g.tabNext} brand={padBrand} /> Zakładki
                      <ControllerGlyph label={g.back} brand={padBrand} /> Wróć
                    </>
                  );
                })()
              ) : (
                <>
                  <Move className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
                  Obrót myszą · Auto 10s
                </>
              )}
            </span>
            <button
              type="button"
              data-testid="garage-zoom-out"
              onClick={() => onCameraZoom?.(1.15)}
              title="Oddal kamerę"
              aria-label="Oddal kamerę"
              className="p-1.5 rounded-lg bg-[#161c28] hover:bg-[#232d40] text-[#e2e8f0] cursor-pointer zelbet-btn-spring"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="garage-zoom-in"
              onClick={() => onCameraZoom?.(-1.15)}
              title="Przybliż kamerę"
              aria-label="Przybliż kamerę"
              className="p-1.5 rounded-lg bg-[#161c28] hover:bg-[#232d40] text-[#e2e8f0] cursor-pointer zelbet-btn-spring"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="garage-cam-reset"
              onClick={() => onCameraReset?.()}
              className="px-2.5 py-1 rounded-lg bg-[#161c28] hover:bg-[#232d40] text-[10.5px] font-semibold text-[#e2e8f0] cursor-pointer zelbet-btn-spring whitespace-nowrap"
            >
              Reset
            </button>
            <button
              type="button"
              data-testid="garage-cam-autorotate"
              onClick={() => onCameraAutoRotate?.()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#172133] hover:bg-[#1e2d45] border border-[#38bdf8]/40 text-[10.5px] font-semibold text-[#7dd3fc] cursor-pointer zelbet-btn-spring whitespace-nowrap"
            >
              <RotateCw className="w-3 h-3" />
              Auto-obrót
            </button>
          </div>
        </div>

        {/* Floating Right Reopen Handle (when right drawer is collapsed) */}
        {rightCollapsed && (
          <button
            type="button"
            data-testid="garage-expand-right"
            onClick={() => setRightCollapsed(false)}
            aria-label="Pokaż panel tuningu"
            className="hidden lg:flex pointer-events-auto anim-enter-right fixed right-3 sm:right-4 top-1/2 -translate-y-1/2 z-40 zelbet-panel rounded-xl px-2.5 py-3 flex-col items-center gap-1.5 text-[#fbbf24] hover:text-white cursor-pointer zelbet-btn-spring"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="font-display text-[10px] font-bold uppercase tracking-widest [writing-mode:vertical-rl]">
              Tuning
            </span>
          </button>
        )}

        {/* RIGHT DRAWER: Equip/Buy, Stats Comparison, Tabs (Wygląd / Swapy / Silnik / Opony / Części) */}
        <div
          className={`hidden lg:block shrink-0 transition-[width] duration-300 ease-out ${
            rightCollapsed ? 'lg:w-0' : 'lg:w-[356px] xl:w-[388px]'
          }`}
          aria-hidden="true"
        />
        <aside
          className={`pointer-events-auto w-full lg:w-[356px] xl:w-[388px] lg:absolute lg:right-0 lg:top-0 lg:bottom-0 shrink-0 zelbet-panel rounded-2xl overflow-hidden flex flex-col max-h-[50vh] lg:max-h-full min-h-0 transition-[transform,opacity] duration-300 ease-out ${
            rightCollapsed
              ? 'lg:translate-x-[calc(100%+28px)] lg:opacity-0 lg:pointer-events-none'
              : 'lg:translate-x-0 lg:opacity-100'
          }`}
        >
          <div className="zelbet-hazard-bar h-0.5 w-full shrink-0" />
          <div className="hidden lg:flex items-center justify-between px-3 py-1.5 bg-[#0b0f17] border-b border-white/8 shrink-0">
            <span className="font-display text-[10px] font-bold uppercase tracking-widest text-[#94a3b8]">
              Panel Tuningu
            </span>
            <button
              type="button"
              data-testid="garage-collapse-right"
              onClick={() => setRightCollapsed(true)}
              title="Schowaj panel"
              aria-label="Schowaj panel tuningu"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#161c28] hover:bg-[#232d40] text-[10px] font-display font-bold uppercase tracking-wider text-[#cbd5e1] hover:text-white cursor-pointer zelbet-btn-spring"
            >
              Schowaj
              <ChevronRight className="w-3.5 h-3.5 text-[#f59e0b]" />
            </button>
          </div>

          {/* Selected Car Top Block */}
          <div className="p-3 border-b border-white/10 space-y-2.5 bg-[#10151f]/95 shrink-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[9.5px] uppercase tracking-widest text-[#f59e0b] font-bold truncate">
                  {carDef.sandboxOnly
                    ? 'Prototyp Sandbox'
                    : carDef.isBoat
                      ? 'Amfibia 6x6'
                      : carDef.isElectric
                        ? 'Elektryk EV'
                        : CAR_GAUGE_THEMES[selectedCar].clusterTitle}
                </div>
                <h3 className="font-display text-lg font-bold text-white leading-tight truncate">{carDef.name}</h3>
                <div className="text-[10.5px] text-[#94a3b8] truncate mt-0.5">{stats.engineName}</div>
              </div>
              <div
                data-testid="garage-selected-rating"
                className="flex items-center gap-1.5 bg-[#12161f] border border-white/12 rounded-lg px-2 py-1 shrink-0"
              >
                <span
                  className="w-6 h-6 rounded inline-flex items-center justify-center font-display font-bold text-xs text-[#0b0e14]"
                  style={{
                    backgroundColor: selectedRatingTier.color,
                    boxShadow: selectedRatingTier.code === 'Z' ? '0 0 12px rgba(232,121,249,0.7)' : undefined,
                  }}
                >
                  {selectedRatingTier.code}
                </span>
                <div className="font-mono-tech text-xs font-bold text-white leading-none tabular-nums">
                  {selectedRating}
                  <span className="block text-[8.5px] text-[#64748b] font-normal">/{MAX_CAR_RATING}</span>
                </div>
              </div>
            </div>

            {/* Action Button: Buy / Equipped / Equip */}
            <div className="flex items-center gap-2">
              {isSandboxOnlyLocked ? (
                <span className="w-full text-center px-4 py-2 rounded-lg bg-[#3b1d1d] border border-[#ef4444]/50 text-[#fca5a5] font-display font-bold text-xs uppercase tracking-wider">
                  Tylko w trybie Sandbox
                </span>
              ) : !isOwned ? (
                <button
                  type="button"
                  data-testid="garage-buy-btn"
                  disabled={progress.cash < buyPrice}
                  onClick={() => onBuyCar(selectedCar)}
                  className="w-full py-2 px-4 rounded-lg bg-[#22c55e] hover:bg-[#4ade80] disabled:bg-[#2a303d] disabled:text-[#64748b] text-[#0f172a] font-display font-bold text-xs uppercase tracking-wider cursor-pointer disabled:cursor-not-allowed zelbet-btn-spring"
                >
                  Kup Auto · {buyPrice.toLocaleString('pl-PL')} PLN
                </button>
              ) : isEquippedCar ? (
                <span
                  data-testid="garage-equipped-badge"
                  className="w-full py-2 px-4 rounded-lg bg-[#143320] border border-[#22c55e]/50 text-[#4ade80] font-display font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" /> Wyposażone
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="garage-equip-btn"
                  onClick={() => onSelectCar(selectedCar)}
                  className="w-full py-2 px-4 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#0f172a] font-display font-bold text-xs uppercase tracking-wider cursor-pointer zelbet-btn-spring"
                >
                  Wyposaż
                </button>
              )}
            </div>

            {/* Compact 6-stat Comparison Strip */}
            <div className="grid grid-cols-3 gap-1.5 text-[10px]">
              {[
                { label: 'Moc', val: `${stats.horsepower} KM`, d: stats.horsepower - equippedStats.horsepower, u: '', goodPos: true, col: 'text-[#f59e0b]' },
                { label: 'Moment', val: `${stats.torqueNm} Nm`, d: stats.torqueNm - equippedStats.torqueNm, u: '', goodPos: true, col: 'text-[#fb923c]' },
                { label: 'Masa', val: `${stats.massKg} kg`, d: stats.massKg - equippedStats.massKg, u: '', goodPos: false, col: 'text-white' },
                { label: 'Grip', val: `${stats.grip.toFixed(2)}x`, d: Number((stats.grip - equippedStats.grip).toFixed(2)), u: '', goodPos: true, col: 'text-[#4ade80]' },
                { label: 'Skręt', val: `${stats.steeringLockDeg}°`, d: stats.steeringLockDeg - equippedStats.steeringLockDeg, u: '°', goodPos: true, col: 'text-[#38bdf8]' },
                { label: 'V-Max', val: `${Math.round(stats.maxSpeedKmh)}`, d: Math.round(stats.maxSpeedKmh) - Math.round(equippedStats.maxSpeedKmh), u: '', goodPos: true, col: 'text-white' },
              ].map((st) => {
                const showD = !isEquippedCar && st.d !== 0;
                const isGood = st.goodPos ? st.d > 0 : st.d < 0;
                return (
                  <div key={st.label} className="bg-[#0c1018] border border-white/8 rounded-lg px-2 py-1">
                    <div className="flex items-center justify-between gap-1 text-[8.5px] uppercase text-[#94a3b8]">
                      <span>{st.label}</span>
                      {showD && (
                        <span className={`font-mono-tech font-bold ${isGood ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>
                          {st.d > 0 ? `+${st.d}` : st.d}
                          {st.u}
                        </span>
                      )}
                    </div>
                    <div className={`font-mono-tech text-[11px] font-bold tabular-nums ${st.col}`}>{st.val}</div>
                  </div>
                );
              })}
            </div>
            {!isEquippedCar && (
              <div className="text-[9.5px] text-[#fbbf24] text-center">
                Porównanie z: <strong>{CAR_CATALOG[equippedCarId].shortName}</strong> ({selectedRating - equippedRating >= 0 ? '+' : ''}
                {selectedRating - equippedRating} PI)
              </div>
            )}
          </div>

          {/* Preset + 4 Section Tabs */}
          {selectedCar !== 'gierkowoz' || mode !== 'sandbox' ? (
            <div className="px-3 pt-2.5 pb-2 border-b border-white/8 space-y-2 shrink-0 bg-[#0d121b]">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditingPreset('race')}
                  className={`py-1.5 rounded-lg font-display font-bold text-[11px] uppercase tracking-wider cursor-pointer zelbet-btn-spring ${
                    editingPreset === 'race' ? 'bg-[#f59e0b] text-[#0b0e14]' : 'bg-[#171d29] text-[#cbd5e1] hover:bg-[#222a3a]'
                  }`}
                >
                  Build: Wyścig
                </button>
                <button
                  type="button"
                  onClick={() => setEditingPreset('drift')}
                  className={`py-1.5 rounded-lg font-display font-bold text-[11px] uppercase tracking-wider cursor-pointer zelbet-btn-spring ${
                    editingPreset === 'drift' ? 'bg-[#38bdf8] text-[#0b0e14]' : 'bg-[#171d29] text-[#cbd5e1] hover:bg-[#222a3a]'
                  }`}
                >
                  Build: Drift
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1 bg-[#090d14] p-1 rounded-lg border border-white/8">
                {[
                  { id: 'livery' as GarageRightTab, label: 'Wygląd', Icon: Palette },
                  { id: 'swaps' as GarageRightTab, label: 'Swapy', Icon: RefreshCw },
                  { id: 'engine' as GarageRightTab, label: 'Silnik', Icon: Cpu },
                  { id: 'tires' as GarageRightTab, label: 'Opony', Icon: Gauge },
                  { id: 'parts' as GarageRightTab, label: 'Części', Icon: Wrench },
                ].map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`garage-tab-${id}`}
                    data-gp-tab="true"
                    data-gp-tab-active={rightTab === id ? 'true' : 'false'}
                    onClick={() => setRightTab(id)}
                    className={`flex items-center justify-center gap-0.5 py-1.5 px-0.5 rounded-md font-display font-bold text-[9px] sm:text-[9.5px] uppercase tracking-tight whitespace-nowrap cursor-pointer zelbet-btn-spring ${
                      rightTab === id ? 'bg-[#1f293b] text-[#fbbf24] border border-[#f59e0b]/45' : 'text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    <Icon className="w-2.5 h-2.5 shrink-0" />
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Scrollable Tab Content */}
          <div className="flex-1 overflow-y-auto zelbet-scroll p-3 space-y-3 min-h-0">
            {selectedCar === 'gierkowoz' && mode === 'sandbox' ? (
              <div className="bg-[#1f181a] border border-[#f59e0b]/60 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center gap-2 text-[#f59e0b] font-display font-bold text-xs uppercase">
                  <Sliders className="w-4 h-4" />
                  Gierkowóz Sandbox (10 000 KM!)
                </div>
                <div className="space-y-2.5 text-[11px]">
                  <label className="block">
                    <span className="flex justify-between text-[#e2e8f0] mb-0.5">
                      Moc silnika <strong className="font-mono-tech text-[#f59e0b]">{progress.sandboxGierkowoz.horsepower} KM</strong>
                    </span>
                    <input
                      type="range"
                      min={200}
                      max={10000}
                      step={50}
                      value={progress.sandboxGierkowoz.horsepower}
                      onChange={(e) => onUpdateGierkowoz({ horsepower: Number(e.target.value) })}
                      className="w-full accent-[#f59e0b]"
                    />
                  </label>
                  <label className="block">
                    <span className="flex justify-between text-[#e2e8f0] mb-0.5">
                      Moment <strong className="font-mono-tech text-[#f59e0b]">{progress.sandboxGierkowoz.torqueNm} Nm</strong>
                    </span>
                    <input
                      type="range"
                      min={200}
                      max={15000}
                      step={50}
                      value={progress.sandboxGierkowoz.torqueNm}
                      onChange={(e) => onUpdateGierkowoz({ torqueNm: Number(e.target.value) })}
                      className="w-full accent-[#f59e0b]"
                    />
                  </label>
                  <label className="block">
                    <span className="flex justify-between text-[#e2e8f0] mb-0.5">
                      Przyczepność <strong className="font-mono-tech text-[#4ade80]">{progress.sandboxGierkowoz.gripMultiplier.toFixed(2)}x</strong>
                    </span>
                    <input
                      type="range"
                      min={0.3}
                      max={4.0}
                      step={0.05}
                      value={progress.sandboxGierkowoz.gripMultiplier}
                      onChange={(e) => onUpdateGierkowoz({ gripMultiplier: Number(e.target.value) })}
                      className="w-full accent-[#4ade80]"
                    />
                  </label>
                  <label className="block">
                    <span className="flex justify-between text-[#e2e8f0] mb-0.5">
                      Masa <strong className="font-mono-tech text-white">{progress.sandboxGierkowoz.massKg} kg</strong>
                    </span>
                    <input
                      type="range"
                      min={400}
                      max={4500}
                      step={25}
                      value={progress.sandboxGierkowoz.massKg}
                      onChange={(e) => onUpdateGierkowoz({ massKg: Number(e.target.value) })}
                      className="w-full accent-[#38bdf8]"
                    />
                  </label>
                  <label className="block">
                    <span className="flex justify-between text-[#e2e8f0] mb-0.5">
                      Skręt kół <strong className="font-mono-tech text-[#38bdf8]">{progress.sandboxGierkowoz.steeringLockDeg}°</strong>
                    </span>
                    <input
                      type="range"
                      min={30}
                      max={80}
                      step={1}
                      value={progress.sandboxGierkowoz.steeringLockDeg}
                      onChange={(e) => onUpdateGierkowoz({ steeringLockDeg: Number(e.target.value) })}
                      className="w-full accent-[#38bdf8]"
                    />
                  </label>
                  <div className="flex gap-1.5 pt-1">
                    {(['FWD', 'RWD', 'AWD'] as Drivetrain[]).map((dt) => (
                      <button
                        key={dt}
                        type="button"
                        onClick={() => onUpdateGierkowoz({ drivetrain: dt })}
                        className={`flex-1 py-1.5 rounded-lg font-display font-bold text-xs cursor-pointer zelbet-btn-spring ${
                          progress.sandboxGierkowoz.drivetrain === dt ? 'bg-[#f59e0b] text-[#0b0e14]' : 'bg-[#252a36] text-[#cbd5e1]'
                        }`}
                      >
                        {dt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : !isOwned ? (
              <div className="p-5 rounded-xl bg-[#131722] border border-white/10 text-center text-xs text-[#94a3b8] space-y-2">
                <Lock className="w-6 h-6 mx-auto text-[#f59e0b]" />
                <p>Kup ten samochód powyżej, aby zmieniać lakier, swapy silników, opony i części.</p>
                <p className="text-[11px] text-[#7dd3fc]">Możesz go już obracać i oglądać na środku ekranu!</p>
              </div>
            ) : rightTab === 'livery' ? (
              <div className="space-y-3" data-testid="garage-livery-panel">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#94a3b8] font-bold mb-1.5">Lakier nadwozia (Gratis)</div>
                  <div className="flex flex-wrap gap-1.5">
                    {PAINT_SWATCHES.map((sw) => {
                      const active = currentPaintHex === sw.hex;
                      const bg = sw.hex || carDef.primaryColor;
                      return (
                        <button
                          key={sw.name}
                          type="button"
                          title={sw.name}
                          onClick={() => {
                            onChangeCarColor(selectedCar, sw.hex);
                            onChangeCarLivery?.(selectedCar, { ...currentLivery, paintColor: bg });
                          }}
                          className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border cursor-pointer zelbet-btn-spring ${
                            active
                              ? 'border-[#f59e0b] bg-[#262c38] text-white'
                              : 'border-[#2f3644] bg-[#14171d] text-[#94a3b8] hover:text-white'
                          }`}
                        >
                          <span className="w-3 h-3 rounded-full border border-white/30" style={{ backgroundColor: bg }} />
                          {sw.hex === '' && <span>Seria</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#94a3b8] font-bold mb-1.5">Kolor felg</div>
                  <div className="flex flex-wrap gap-1.5">
                    {RIM_COLOR_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        title={sw.name}
                        onClick={() => onChangeCarLivery?.(selectedCar, { ...currentLivery, rimColor: sw.hex })}
                        className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform hover:scale-110 ${
                          currentLivery.rimColor === sw.hex ? 'border-[#f59e0b] scale-110' : 'border-white/25'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#94a3b8] font-bold mb-1.5">Naklejki</div>
                  <div className="flex flex-wrap gap-1">
                    {DECAL_STYLES.map((ds) => (
                      <button
                        key={ds.id}
                        type="button"
                        title={ds.desc}
                        onClick={() =>
                          onChangeCarLivery?.(selectedCar, { ...currentLivery, decalStyle: ds.id as DecalStyle })
                        }
                        className={`px-2 py-1 rounded text-[10px] font-bold border cursor-pointer zelbet-btn-spring ${
                          currentLivery.decalStyle === ds.id
                            ? 'border-[#38bdf8] bg-[#132231] text-[#7dd3fc]'
                            : 'border-white/10 bg-[#12161e] text-[#94a3b8] hover:text-white'
                        }`}
                      >
                        {ds.label}
                      </button>
                    ))}
                  </div>
                  {currentLivery.decalStyle !== 'none' && (
                    <div className="flex flex-wrap gap-1.5 pt-2">
                      {DECAL_COLOR_SWATCHES.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          title={sw.name}
                          onClick={() => onChangeCarLivery?.(selectedCar, { ...currentLivery, decalColor: sw.hex })}
                          className={`w-5 h-5 rounded border-2 cursor-pointer transition-transform hover:scale-110 ${
                            currentLivery.decalColor === sw.hex ? 'border-[#f59e0b]' : 'border-white/25'
                          }`}
                          style={{ backgroundColor: sw.hex }}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {onSaveCarLiverySlot && (
                  <div className="pt-2 border-t border-white/8 space-y-2">
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        maxLength={20}
                        value={liveryName}
                        onChange={(e) => setLiveryName(e.target.value)}
                        placeholder="Nazwa wyglądu..."
                        className="flex-1 min-w-0 bg-[#12161e] border border-white/10 focus:border-[#f59e0b] rounded px-2.5 py-1 text-[11px] text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onSaveCarLiverySlot(selectedCar, liveryName || `Wygląd ${savedSlots.length + 1}`, currentLivery);
                          setLiveryName('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#222936] hover:bg-[#2d3647] border border-white/10 text-[10.5px] font-bold text-white cursor-pointer zelbet-btn-spring shrink-0"
                      >
                        <Bookmark className="w-3 h-3 text-[#f59e0b]" /> Zapisz
                      </button>
                    </div>
                    {savedSlots.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {savedSlots.map((slot) => (
                          <div
                            key={slot.id}
                            className="inline-flex items-center gap-1 rounded bg-[#12161e] border border-white/10 px-2 py-0.5 text-[10px]"
                          >
                            <span className="w-2.5 h-2.5 rounded-full border border-white/30" style={{ backgroundColor: slot.paintColor }} />
                            <span className="w-2.5 h-2.5 rounded-full border border-white/30" style={{ backgroundColor: slot.rimColor }} />
                            <button
                              type="button"
                              onClick={() =>
                                onChangeCarLivery?.(selectedCar, {
                                  paintColor: slot.paintColor,
                                  rimColor: slot.rimColor,
                                  decalStyle: slot.decalStyle,
                                  decalColor: slot.decalColor,
                                })
                              }
                              className="font-bold text-[#e2e8f0] hover:text-[#f59e0b] cursor-pointer"
                            >
                              {slot.name}
                            </button>
                            {onDeleteCarLiverySlot && (
                              <button
                                type="button"
                                aria-label={`Usuń wygląd ${slot.name}`}
                                onClick={() => onDeleteCarLiverySlot(selectedCar, slot.id)}
                                className="text-[#64748b] hover:text-[#f87171] cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Drivetrain quick swap */}
                <div className="pt-2 border-t border-white/8">
                  <div className="text-[10px] uppercase tracking-wider text-[#94a3b8] font-bold mb-1.5">
                    Napęd ({editingPreset === 'drift' ? 'Drift' : 'Wyścig'})
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['FWD', 'RWD', 'AWD'] as Drivetrain[]).map((dt) => {
                      const swapCost = isFreeMode ? 0 : getDiscountedPrice(3000, progress);
                      const isCur = activeBuild.drivetrain === dt;
                      return (
                        <button
                          key={dt}
                          type="button"
                          disabled={isCur || (!isFreeMode && progress.cash < swapCost)}
                          onClick={() => onChangeDrivetrain(selectedCar, editingPreset, dt)}
                          className={`py-1.5 rounded-lg font-display font-bold text-[10.5px] cursor-pointer disabled:cursor-not-allowed zelbet-btn-spring ${
                            isCur
                              ? 'bg-[#22c55e] text-[#0b0e14]'
                              : 'bg-[#1a202d] hover:bg-[#252e40] text-white disabled:opacity-45'
                          }`}
                        >
                          {dt} {!isCur && !isFreeMode ? `(${Math.round(swapCost / 1000)}k)` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : rightTab === 'swaps' ? (
              <div className="space-y-2.5" data-testid="garage-swaps-panel">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-bold">
                  <span className="text-[#f59e0b]">Swapy Silnika</span>
                  <span className="font-mono-tech text-[#94a3b8]">{compatibleSwaps.length} opcji</span>
                </div>
                {compatibleSwaps.map((swapId) => {
                  const eng = ENGINE_SWAP_CATALOG[swapId];
                  const isEquipped = currentSwapId === swapId;
                  const isUnlocked = isFreeMode || swapId === 'stock' || unlockedSwapsForCar.includes(swapId);
                  const swapPrice = isFreeMode ? 0 : getDiscountedPrice(eng.price, progress);
                  const canAfford = isUnlocked || progress.cash >= swapPrice;
                  const nextSim = !isEquipped
                    ? computeCarStats(
                        selectedCar,
                        {
                          ...activeBuild,
                          engineSwap: swapId,
                          engineParts: { intake: 0, internals: 0, forcedInduction: 0, ecuFuel: 0 },
                        },
                        mode,
                        progress.sandboxGierkowoz,
                        progress,
                      )
                    : null;
                  const dPi = nextSim ? computeCarRating(nextSim) - selectedRating : 0;

                  return (
                    <div
                      key={swapId}
                      data-testid={`engine-swap-${swapId}`}
                      className={`rounded-xl border p-2.5 space-y-1.5 ${
                        isEquipped ? 'bg-[#222836] border-[#f59e0b]' : 'bg-[#12161f] border-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="text-[9px] font-mono-tech font-bold uppercase px-1.5 py-0.5 rounded text-[#0b0e14]"
                          style={{ backgroundColor: eng.badgeColor }}
                        >
                          T{eng.tier} · MAX {eng.maxPartLevel}
                        </span>
                        {isEquipped && <span className="text-[9.5px] font-bold uppercase text-[#4ade80]">Aktywny</span>}
                      </div>
                      <div className="font-display font-bold text-xs text-white">{eng.name}</div>
                      {nextSim && (
                        <div className="text-[10px] font-mono-tech text-[#7dd3fc]">
                          {stats.horsepower} → <strong className="text-white">{nextSim.horsepower} KM</strong> · PI{' '}
                          <strong className={dPi >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}>
                            {dPi >= 0 ? `+${dPi}` : dPi}
                          </strong>
                        </div>
                      )}
                      {!isEquipped && (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => onSelectEngineSwap(selectedCar, editingPreset, swapId, swapPrice, eng.maxPartLevel)}
                          className="w-full py-1.5 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] disabled:bg-[#2a303d] disabled:text-[#64748b] text-[#0b0e14] font-display font-bold text-[10.5px] uppercase cursor-pointer disabled:cursor-not-allowed zelbet-btn-spring"
                        >
                          {isUnlocked ? 'Zamontuj Silnik' : `Kup · ${swapPrice.toLocaleString('pl-PL')} PLN`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : rightTab === 'engine' ? (
              <div className="space-y-2.5" data-testid="garage-engine-panel">
                <div className="rounded-xl bg-[#101622] border border-[#f59e0b]/35 p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[9px] uppercase tracking-wider text-[#f59e0b] font-bold">Zamontowany silnik</div>
                    <div className="font-display text-xs font-bold text-white truncate">{currentEngineDef.name}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRightTab('swaps')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1f293b] hover:bg-[#2a374f] border border-[#f59e0b]/45 text-[9.5px] font-display font-bold uppercase text-[#fbbf24] shrink-0 cursor-pointer zelbet-btn-spring"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    Zmień swap
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between text-[10px] uppercase tracking-wider text-[#cbd5e1] font-bold">
                    <span>Części Silnika</span>
                    <span className="text-[#f59e0b] font-mono-tech">Max Poz. {currentEngineDef.maxPartLevel}/5</span>
                  </div>
                  {ENGINE_SLOTS.map((slot) => {
                    const tree = currentEngineDef.partTrees[slot];
                    const curLevel = Math.min(currentEngineDef.maxPartLevel, activeBuild.engineParts?.[slot] ?? 0);
                    const nextTier = curLevel < currentEngineDef.maxPartLevel ? tree[curLevel + 1] : undefined;
                    const nextCost = nextTier ? (isFreeMode ? 0 : getDiscountedPrice(nextTier.cost, progress)) : 0;
                    const nextStats = nextTier
                      ? computeCarStats(
                          selectedCar,
                          { ...activeBuild, engineParts: { ...activeBuild.engineParts, [slot]: curLevel + 1 } },
                          mode,
                          progress.sandboxGierkowoz,
                          progress,
                        )
                      : null;

                    return (
                      <div key={slot} className="rounded-xl bg-[#131823] border border-[#f59e0b]/25 p-2.5 space-y-1">
                        <div className="flex justify-between items-center text-xs">
                          <span className="font-display font-bold text-white">{ENGINE_SLOT_LABELS[slot]}</span>
                          <span className="font-mono-tech text-[10px] text-[#f59e0b]">
                            {curLevel}/{currentEngineDef.maxPartLevel}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#4ade80]">{tree[curLevel]?.name}</div>
                        {nextStats && (
                          <div className="text-[10px] font-mono-tech text-[#fbbf24]">
                            {stats.horsepower} → <strong className="text-white">{nextStats.horsepower} KM</strong> ·{' '}
                            {stats.torqueNm} → <strong className="text-white">{nextStats.torqueNm} Nm</strong>
                          </div>
                        )}
                        {nextTier ? (
                          <button
                            type="button"
                            disabled={!isFreeMode && progress.cash < nextCost}
                            onClick={() => onUpgradeEnginePart(selectedCar, editingPreset, slot, curLevel + 1, nextCost)}
                            className="w-full mt-1 py-1.5 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] disabled:bg-[#2a303d] disabled:text-[#64748b] text-[#0b0e14] font-display font-bold text-[10.5px] uppercase cursor-pointer disabled:cursor-not-allowed zelbet-btn-spring"
                          >
                            {isFreeMode ? 'Załóż (0 PLN)' : `Ulepsz · ${nextCost.toLocaleString('pl-PL')} PLN`}
                          </button>
                        ) : (
                          <div className="text-[10px] font-bold text-[#4ade80] flex items-center gap-1 pt-0.5">
                            <Check className="w-3 h-3" /> Maks dla tego silnika
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : rightTab === 'tires' ? (
              <div className="space-y-2.5" data-testid="garage-tire-compounds">
                <div className="text-[10px] uppercase tracking-wider text-[#38bdf8] font-bold">Mieszanki Opon</div>
                <div className="grid grid-cols-1 gap-2">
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
                        className={`text-left p-2.5 rounded-xl border cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed zelbet-btn-spring ${
                          equipped ? 'bg-[#132231] border-[#38bdf8]' : 'bg-[#12161e] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-[9px] font-mono-tech font-bold uppercase px-1.5 py-0.5 rounded text-[#0b0e14]"
                            style={{ backgroundColor: comp.badgeColor }}
                          >
                            {comp.shortName}
                          </span>
                          <span className={`text-[10px] font-mono-tech font-bold ${equipped ? 'text-[#4ade80]' : 'text-[#fbbf24]'}`}>
                            {equipped ? 'Założone' : price === 0 ? 'Gratis' : `${price.toLocaleString('pl-PL')} PLN`}
                          </span>
                        </div>
                        <div className="font-display text-xs font-bold text-white mt-1">{comp.name}</div>
                        <div className="text-[10px] font-mono-tech text-[#94a3b8]">
                          Lat ×{comp.lateralMult.toFixed(2)} · Long ×{comp.longMult.toFixed(2)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex justify-between text-[10px] uppercase tracking-wider text-[#38bdf8] font-bold">
                  <span>Podwozie, Grip i Nitro</span>
                  <span className="font-mono-tech">Max Poz. {maxUpgradeLvl}/5</span>
                </div>
                {UPGRADE_CATALOG.map((cat) => {
                  const curLevel = Math.min(maxUpgradeLvl, activeBuild.upgrades[cat.key] ?? 0);
                  const nextTier = curLevel < maxUpgradeLvl ? cat.tiers[curLevel + 1] : undefined;
                  const nextCost = nextTier ? (isFreeMode ? 0 : getDiscountedPrice(nextTier.cost, progress)) : 0;
                  const nextStats = nextTier
                    ? computeCarStats(
                        selectedCar,
                        { ...activeBuild, upgrades: { ...activeBuild.upgrades, [cat.key]: curLevel + 1 } },
                        mode,
                        progress.sandboxGierkowoz,
                        progress,
                      )
                    : null;
                  let preview = '';
                  if (nextStats) {
                    if (cat.key === 'tires') preview = `${stats.grip.toFixed(2)}x → ${nextStats.grip.toFixed(2)}x grip`;
                    else if (cat.key === 'weight') preview = `${stats.massKg} → ${nextStats.massKg} kg`;
                    else if (cat.key === 'angleKit') preview = `${stats.steeringLockDeg}° → ${nextStats.steeringLockDeg}°`;
                    else if (cat.key === 'brakes') preview = `${stats.brakeForce.toFixed(2)} → ${nextStats.brakeForce.toFixed(2)} ham.`;
                    else if (cat.key === 'suspension') preview = `Docisk ${stats.aeroDownforce.toFixed(2)} → ${nextStats.aeroDownforce.toFixed(2)}`;
                    else if (cat.key === 'dampers') preview = `Sztywn. ${stats.suspensionStiffness.toFixed(2)} → ${nextStats.suspensionStiffness.toFixed(2)}`;
                    else if (cat.key === 'nitro') preview = `N2O ×${stats.nitroBoostFactor.toFixed(2)} → ×${nextStats.nitroBoostFactor.toFixed(2)}`;
                  }
                  const dPi = nextStats ? computeCarRating(nextStats) - selectedRating : 0;

                  return (
                    <div key={cat.key} className="rounded-xl bg-[#131823] border border-white/10 p-2.5 space-y-1">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-display font-bold text-white">{cat.label}</span>
                        <span className="font-mono-tech text-[10px] text-[#38bdf8]">
                          {curLevel}/{maxUpgradeLvl}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#4ade80]">{cat.tiers[curLevel]?.name}</div>
                      {preview && (
                        <div className="text-[10px] font-mono-tech text-[#7dd3fc]">
                          {preview}
                          {dPi !== 0 && (
                            <span className={dPi > 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}>
                              {' '}· {dPi > 0 ? `+${dPi}` : dPi} PI
                            </span>
                          )}
                        </div>
                      )}
                      {nextTier ? (
                        <button
                          type="button"
                          data-testid={`upgrade-${cat.key}-btn`}
                          disabled={!isFreeMode && progress.cash < nextCost}
                          onClick={() => onUpgradePart(selectedCar, editingPreset, cat.key, curLevel + 1, nextCost)}
                          className="w-full mt-1 py-1.5 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] disabled:bg-[#2a303d] disabled:text-[#64748b] text-[#0b0e14] font-display font-bold text-[10.5px] uppercase cursor-pointer disabled:cursor-not-allowed zelbet-btn-spring"
                        >
                          {isFreeMode ? 'Załóż (0 PLN)' : `Ulepsz · ${nextCost.toLocaleString('pl-PL')} PLN`}
                        </button>
                      ) : (
                        <div className="text-[10px] font-bold text-[#4ade80] flex items-center gap-1 pt-0.5">
                          <Check className="w-3 h-3" /> Maks dla tego auta
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
