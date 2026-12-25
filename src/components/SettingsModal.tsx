import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Gamepad2,
  Keyboard,
  Lock,
  Monitor,
  RotateCcw,
  Settings,
  Smartphone,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  GamepadBrand,
  getGamepadBrandLabel,
  getGamepadGlyphs,
  triggerGamepadRumble,
} from '../game/gamepad';
import { ControllerGlyph } from './ControllerGlyph';
import { normalizeProgress } from '../game/progress';
import { exportEncryptedSaveCode, importEncryptedSaveCode } from '../game/saveTransfer';
import {
  DEFAULT_GAME_SETTINGS,
  DEFAULT_BLOOM_STRENGTH,
  DEFAULT_KEY_BINDINGS,
  detectKeyConflicts,
  formatKeyCode,
  getGraphicsPresetPatch,
  MAX_BLOOM_STRENGTH,
  REBIND_ACTION_LABELS,
  REBIND_ACTION_ORDER,
} from '../game/settings';
import { GameSettings, GraphicsQuality, PlayerProgress, RebindAction, TouchSteerStyle } from '../game/types';

interface SettingsModalProps {
  progress: PlayerProgress;
  gamepadStatus?: { connected: boolean; brand: GamepadBrand; name: string };
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onImportProgress: (imported: PlayerProgress) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  progress,
  gamepadStatus,
  onUpdateSettings,
  onImportProgress,
  onClose,
}) => {
  const settings = progress.settings;
  const gpGlyphs = getGamepadGlyphs(gamepadStatus?.brand === 'playstation' ? 'playstation' : 'xbox');
  const [listeningAction, setListeningAction] = useState<RebindAction | null>(null);

  // Encrypted Save Transfer states
  const [exportPassword, setExportPassword] = useState('');
  const [exportedCode, setExportedCode] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [importPassword, setImportPassword] = useState('');
  const [importCode, setImportCode] = useState('');
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busyTransfer, setBusyTransfer] = useState(false);

  const { hasConflicts, conflictingActions } = detectKeyConflicts(settings.keyBindings);

  useEffect(() => {
    if (!listeningAction) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setListeningAction(null);
        return;
      }
      onUpdateSettings({
        keyBindings: {
          ...settings.keyBindings,
          [listeningAction]: e.code,
        },
      });
      setListeningAction(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listeningAction, settings.keyBindings, onUpdateSettings]);

  const handleGenerateCode = async () => {
    setExportError(null);
    setCopiedCode(false);
    setBusyTransfer(true);
    try {
      const code = await exportEncryptedSaveCode(progress, exportPassword);
      setExportedCode(code);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Nie udało się wygenerować kodu zapisu.');
    } finally {
      setBusyTransfer(false);
    }
  };

  const handleCopyCode = async () => {
    if (!exportedCode) return;
    try {
      await navigator.clipboard.writeText(exportedCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setExportError('Zaznacz kod ręcznie i skopiuj (Ctrl+C).');
    }
  };

  const handleImportCode = async () => {
    setImportFeedback(null);
    setBusyTransfer(true);
    try {
      const res = await importEncryptedSaveCode(
        importCode,
        importPassword,
        progress,
        (raw) => normalizeProgress(raw),
      );
      if (res.ok) {
        onImportProgress(res.progress);
        setImportFeedback({
          ok: true,
          msg: `Zapis został pomyślnie wczytany (${res.progress.nickname}, ${res.progress.cash.toLocaleString('pl-PL')} PLN).`,
        });
      } else {
        setImportFeedback({ ok: false, msg: res.error });
      }
    } finally {
      setBusyTransfer(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      data-testid="settings-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-3 sm:p-5"
    >
      <div className="w-full max-w-4xl max-h-[92vh] zelbet-panel rounded-2xl flex flex-col overflow-hidden">
        <div className="zelbet-hazard-bar h-1 w-full shrink-0" />
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0f131c] border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-[#f59e0b]" />
            <div>
              <h2 id="settings-modal-title" className="font-display text-xl font-bold text-white uppercase tracking-wide">
                Ustawienia Gry i Przenoszenie Zapisu
              </h2>
              <p className="text-xs text-[#94a3b8]">
                Audio, sterowanie klawiaturą i ekranem dotykowym, grafika oraz szyfrowany kod przenoszenia postępu.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij ustawienia"
            className="p-2 rounded-lg bg-[#212735] hover:bg-[#2d3548] text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto zelbet-scroll p-5 space-y-6">
          {/* 1. Audio & Driving / Graphics */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Audio */}
            <section className="bg-[#141821] border border-white/10 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#f59e0b]">
                <Volume2 className="w-4 h-4" /> Dźwięk i Muzyka
              </div>

              {[
                { key: 'masterVolume' as const, label: 'Głośność główna' },
                { key: 'musicVolume' as const, label: 'Muzyka i tło padoku' },
                { key: 'sfxVolume' as const, label: 'Silnik i pisk opon (SFX)' },
              ].map((item) => (
                <div key={item.key}>
                  <div className="flex justify-between text-xs text-[#cbd5e1] mb-1">
                    <span>{item.label}</span>
                    <span className="font-mono-tech text-[#f59e0b] tabular-nums">
                      {Math.round(settings[item.key] * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(settings[item.key] * 100)}
                    onChange={(e) => onUpdateSettings({ [item.key]: Number(e.target.value) / 100 })}
                    className="w-full accent-[#f59e0b]"
                  />
                </div>
              ))}
            </section>

            {/* Steering, Camera & Graphics */}
            <section className="bg-[#141821] border border-white/10 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#38bdf8]">
                <Monitor className="w-4 h-4" /> Czułość i Grafika 3D
              </div>

              <div>
                <div className="flex justify-between text-xs text-[#cbd5e1] mb-1">
                  <span>Czułość skrętu kierownicy</span>
                  <span className="font-mono-tech text-[#38bdf8] tabular-nums">
                    {settings.steeringSensitivity.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={180}
                  step={5}
                  value={Math.round(settings.steeringSensitivity * 100)}
                  onChange={(e) => onUpdateSettings({ steeringSensitivity: Number(e.target.value) / 100 })}
                  className="w-full accent-[#38bdf8]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-[#cbd5e1] mb-1">
                  <span>Szybkość podążania kamery</span>
                  <span className="font-mono-tech text-[#38bdf8] tabular-nums">
                    {settings.cameraSensitivity.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={180}
                  step={5}
                  value={Math.round(settings.cameraSensitivity * 100)}
                  onChange={(e) => onUpdateSettings({ cameraSensitivity: Number(e.target.value) / 100 })}
                  className="w-full accent-[#38bdf8]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-[#cbd5e1] mb-1">
                  <span>Intensywność ruchu kamery (G-force)</span>
                  <span className="font-mono-tech text-[#38bdf8] tabular-nums">
                    {Math.round((settings.cameraMotionIntensity ?? 1.0) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={150}
                  step={5}
                  value={Math.round((settings.cameraMotionIntensity ?? 1.0) * 100)}
                  onChange={(e) => onUpdateSettings({ cameraMotionIntensity: Number(e.target.value) / 100 })}
                  className="w-full accent-[#38bdf8]"
                />
              </div>

              <div className="pt-1 space-y-2 border-t border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[#cbd5e1]">Efekty pogodowe (deszcz / mgła)</span>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ weatherEnabled: settings.weatherEnabled === false })}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase cursor-pointer border ${
                      settings.weatherEnabled !== false
                        ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc]'
                        : 'bg-[#1f2633] border-white/10 text-[#94a3b8]'
                    }`}
                  >
                    {settings.weatherEnabled !== false ? 'WŁ.' : 'WYŁ.'}
                  </button>
                </div>
                {settings.weatherEnabled !== false && (
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'clear', label: 'Słońce' },
                        { id: 'rain', label: 'Deszcz' },
                        { id: 'fog', label: 'Mgła' },
                        { id: 'sunset', label: 'Zachód' },
                        { id: 'night', label: 'Noc' },
                      ] as const
                    ).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => onUpdateSettings({ weatherMode: w.id })}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer border transition-colors ${
                          (settings.weatherMode ?? 'auto') === w.id
                            ? 'bg-[#f59e0b]/25 border-[#f59e0b] text-[#fde68a]'
                            : 'bg-[#1b212d] border-white/10 text-[#cbd5e1] hover:border-white/25'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="text-xs text-[#cbd5e1] mb-1.5">Jakość grafiki i cieni</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'low', label: 'Niska (Szybka)' },
                      { id: 'medium', label: 'Średnia' },
                      { id: 'high', label: 'Wysoka (Pełna)' },
                    ] as Array<{ id: GraphicsQuality; label: string }>
                  ).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onUpdateSettings(getGraphicsPresetPatch(q.id))}
                      className={`py-1.5 px-2 rounded-lg text-xs font-display font-bold cursor-pointer ${
                        settings.graphicsQuality === q.id
                          ? 'bg-[#38bdf8] text-[#0b0e14]'
                          : 'bg-[#1c222e] text-[#cbd5e1] hover:bg-[#262e3e]'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* 1a. Advanced Lighting & Post-Processing Effects */}
          <section className="bg-[#141821] border border-white/10 rounded-xl p-4 space-y-3" data-testid="settings-gfx-effects-section">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#38bdf8]">
                <Monitor className="w-4 h-4" /> Efekty Graficzne i Światło
              </div>
              <span className="text-[10.5px] text-[#94a3b8]">Włączaj i wyłączaj każdy efekt osobno</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    key: 'iblEnabled' as const,
                    testId: 'settings-ibl-toggle',
                    label: 'Image-Based Lighting (IBL)',
                    desc: 'Odbicia środowiska na lakierze i chromie.',
                  },
                  {
                    key: 'toneMappingEnabled' as const,
                    testId: 'settings-tonemapping-toggle',
                    label: 'Tone Mapping (ACES)',
                    desc: 'Filmowy zakres tonalny i naturalny kontrast.',
                  },
                  {
                    key: 'softShadowsEnabled' as const,
                    testId: 'settings-shadows-toggle',
                    label: 'Soft Shadows (Miękkie cienie)',
                    desc: 'Wygładzone cienie PCF Soft pod autami i torami.',
                  },
                  {
                    key: 'ambientOcclusionEnabled' as const,
                    testId: 'settings-ao-toggle',
                    label: 'Ambient Occlusion (SSAO)',
                    desc: 'Głębsze cieniowanie w zakamarkach i przy ziemi.',
                  },
                  {
                    key: 'bloomEnabled' as const,
                    testId: 'settings-bloom-toggle',
                    label: 'Bloom (Poświata)',
                    desc: 'Poświata reflektorów, lamp stopu, neonów i nitro.',
                  },
                  {
                    key: 'volumetricLightEnabled' as const,
                    testId: 'settings-volumetric-toggle',
                    label: 'Volumetric Light (Snopy)',
                    desc: 'Smugi światła w salonie i nad trasami wyścigowymi.',
                  },
                ]
              ).map((fx) => {
                const enabled = settings[fx.key] ?? true;
                return (
                  <div
                    key={fx.key}
                    className="flex items-center justify-between gap-2.5 bg-[#10141c] border border-white/8 rounded-lg px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-bold text-white truncate">{fx.label}</div>
                      <div className="text-[10px] text-[#94a3b8] leading-snug">{fx.desc}</div>
                    </div>
                    <button
                      type="button"
                      data-testid={fx.testId}
                      onClick={() => onUpdateSettings({ [fx.key]: !enabled })}
                      className={`px-2.5 py-1 rounded-md text-[10px] font-display font-bold uppercase cursor-pointer shrink-0 border transition-colors ${
                        enabled
                          ? 'bg-[#0f2436] border-[#38bdf8]/65 text-[#7dd3fc]'
                          : 'bg-[#232733] border-white/15 text-[#94a3b8]'
                      }`}
                    >
                      {enabled ? 'WŁ.' : 'WYŁ.'}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Bloom intensity slider */}
            {(() => {
              const bloomOn = settings.bloomEnabled ?? true;
              const bloomVal = typeof settings.bloomStrength === 'number' ? settings.bloomStrength : DEFAULT_BLOOM_STRENGTH;
              const bloomPct = Math.round((bloomVal / MAX_BLOOM_STRENGTH) * 100);
              const defaultPct = Math.round((DEFAULT_BLOOM_STRENGTH / MAX_BLOOM_STRENGTH) * 100);
              return (
                <div
                  className={`bg-[#10141c] border border-white/8 rounded-lg px-3.5 py-2.5 space-y-1.5 transition-opacity ${
                    bloomOn ? 'opacity-100' : 'opacity-55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-[#cbd5e1]">
                    <div className="min-w-0">
                      <span className="font-bold text-white">Siła Blooma (Poświaty)</span>
                      <span className="hidden sm:inline text-[10.5px] text-[#94a3b8] ml-2">
                        Niższa wartość ogranicza oślepianie na niebie i reflektorach.
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {Math.abs(bloomVal - DEFAULT_BLOOM_STRENGTH) > 0.005 && (
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ bloomStrength: DEFAULT_BLOOM_STRENGTH })}
                          className="text-[10px] font-display font-bold uppercase px-1.5 py-0.5 rounded bg-[#1b2230] hover:bg-[#273146] text-[#94a3b8] hover:text-white cursor-pointer"
                        >
                          Domyślne ({defaultPct}%)
                        </button>
                      )}
                      <span
                        data-testid="settings-bloom-strength-value"
                        className="font-mono-tech text-[#38bdf8] font-bold tabular-nums min-w-[3.2ch] text-right"
                      >
                        {bloomPct}%
                      </span>
                    </div>
                  </div>
                  <input
                    type="range"
                    data-testid="settings-bloom-strength-slider"
                    aria-label="Siła Blooma"
                    min={0}
                    max={100}
                    step={1}
                    disabled={!bloomOn}
                    value={bloomPct}
                    onChange={(e) => {
                      const nextPct = Number(e.target.value);
                      onUpdateSettings({
                        bloomStrength: Number(((nextPct / 100) * MAX_BLOOM_STRENGTH).toFixed(3)),
                      });
                    }}
                    className="w-full accent-[#38bdf8] disabled:cursor-not-allowed"
                  />
                </div>
              );
            })()}
          </section>

          {/* 1b. Gameplay: Collisions & Dynamic Racing Line */}
          <section className="bg-[#141821] border border-white/10 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#f59e0b]">
              <Gamepad2 className="w-4 h-4" /> Rozgrywka i Pomocnicy Jazdy
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex items-center justify-between gap-3 bg-[#10141c] border border-white/8 rounded-lg px-3.5 py-2.5">
                <div>
                  <div className="text-xs font-bold text-white">Kolizje między pojazdami</div>
                  <div className="text-[11px] text-[#94a3b8]">
                    Włącz kontakt z botami/graczami albo jedź w trybie duchów.
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="settings-collisions-toggle"
                  onClick={() => onUpdateSettings({ collisionsEnabled: !(settings.collisionsEnabled ?? true) })}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-display font-bold uppercase cursor-pointer shrink-0 border transition-colors ${
                    (settings.collisionsEnabled ?? true)
                      ? 'bg-[#122a1c] border-[#22c55e]/60 text-[#4ade80]'
                      : 'bg-[#2a1418] border-[#ef4444]/50 text-[#f87171]'
                  }`}
                >
                  {(settings.collisionsEnabled ?? true) ? 'WŁĄCZONE' : 'WYŁĄCZONE'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 bg-[#10141c] border border-white/8 rounded-lg px-3.5 py-2.5">
                <div>
                  <div className="text-xs font-bold text-white">Dynamiczna linia toru i hamowania</div>
                  <div className="text-[11px] text-[#94a3b8]">
                    Niebieska linia jazdy zmieniająca się w pomarańczową i czerwoną przed zakrętem.
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="settings-racing-line-toggle"
                  onClick={() => onUpdateSettings({ dynamicRacingLine: !(settings.dynamicRacingLine ?? true) })}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-display font-bold uppercase cursor-pointer shrink-0 border transition-colors ${
                    (settings.dynamicRacingLine ?? true)
                      ? 'bg-[#0f2436] border-[#38bdf8]/60 text-[#7dd3fc]'
                      : 'bg-[#232733] border-white/15 text-[#94a3b8]'
                  }`}
                >
                  {(settings.dynamicRacingLine ?? true) ? 'WŁĄCZONA' : 'WYŁĄCZONA'}
                </button>
              </div>
            </div>
          </section>

          {/* 2. Touch Controls */}
          <section className="bg-[#141821] border border-white/10 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#4ade80]">
                <Smartphone className="w-4 h-4" /> Sterowanie Dotykowe (Telefon / Tablet)
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <div className="flex justify-between text-xs text-[#cbd5e1] mb-1">
                  <span>Rozmiar przycisków</span>
                  <span className="font-mono-tech text-[#4ade80] tabular-nums">
                    {Math.round(settings.touchButtonScale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={75}
                  max={135}
                  step={5}
                  value={Math.round(settings.touchButtonScale * 100)}
                  onChange={(e) => onUpdateSettings({ touchButtonScale: Number(e.target.value) / 100 })}
                  className="w-full accent-[#4ade80]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-[#cbd5e1] mb-1">
                  <span>Przezroczystość padów</span>
                  <span className="font-mono-tech text-[#4ade80] tabular-nums">
                    {Math.round(settings.touchOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={100}
                  step={5}
                  value={Math.round(settings.touchOpacity * 100)}
                  onChange={(e) => onUpdateSettings({ touchOpacity: Number(e.target.value) / 100 })}
                  className="w-full accent-[#4ade80]"
                />
              </div>

              <div>
                <div className="text-xs text-[#cbd5e1] mb-1.5">Tryb skrętu po lewej</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'buttons', label: 'Lewo / Prawo' },
                      { id: 'slider', label: 'Suwak analog.' },
                    ] as Array<{ id: TouchSteerStyle; label: string }>
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => onUpdateSettings({ touchSteerStyle: st.id })}
                      className={`py-1.5 px-2 rounded-lg text-xs font-display font-bold cursor-pointer ${
                        settings.touchSteerStyle === st.id
                          ? 'bg-[#4ade80] text-[#0b0e14]'
                          : 'bg-[#1c222e] text-[#cbd5e1]'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-center gap-2.5 bg-[#191f2a] border border-white/8 rounded-lg px-3 py-2 cursor-pointer text-xs text-[#e2e8f0]">
                <input
                  type="checkbox"
                  checked={settings.autoThrottleOnShift}
                  onChange={(e) => onUpdateSettings({ autoThrottleOnShift: e.target.checked })}
                  className="accent-[#4ade80] w-4 h-4"
                />
                <span>Automatyczne międzygazowanie przy zmianie biegu dotykiem</span>
              </label>
              <label className="flex items-center gap-2.5 bg-[#191f2a] border border-white/8 rounded-lg px-3 py-2 cursor-pointer text-xs text-[#e2e8f0]">
                <input
                  type="checkbox"
                  checked={settings.forceTouchControlsOnHybrid}
                  onChange={(e) => onUpdateSettings({ forceTouchControlsOnHybrid: e.target.checked })}
                  className="accent-[#4ade80] w-4 h-4"
                />
                <span>Wymuś ekranowy pad dotykowy (np. tablet hybrydowy)</span>
              </label>
            </div>
          </section>

          {/* 3. Key Rebinding */}
          <section className="bg-[#141821] border border-white/10 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#f59e0b]">
                <Keyboard className="w-4 h-4" /> Przypisanie Klawiszy (Kliknij i naciśnij klawisz)
              </div>
              <button
                type="button"
                onClick={() => onUpdateSettings({ keyBindings: { ...DEFAULT_KEY_BINDINGS } })}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#1d2330] hover:bg-[#272f40] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Przywróć domyślne
              </button>
            </div>

            {hasConflicts && (
              <div
                data-testid="keybind-conflict-warning"
                className="flex items-center gap-2 bg-[#451414]/90 border border-[#ef4444] px-3.5 py-2 rounded-lg text-xs text-[#fecaca]"
              >
                <AlertTriangle className="w-4 h-4 text-[#f87171] shrink-0" />
                <span>
                  Wykryto powielony klawisz! Zmień podświetlone akcje na czerwono, aby uniknąć kolizji w jeździe.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {REBIND_ACTION_ORDER.map((action) => {
                const isListening = listeningAction === action;
                const isConflicting = conflictingActions.has(action);
                return (
                  <div
                    key={action}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border ${
                      isConflicting
                        ? 'bg-[#2a1316] border-[#ef4444]'
                        : 'bg-[#191e28] border-white/8'
                    }`}
                  >
                    <span className="text-xs font-medium text-[#e2e8f0] truncate">{REBIND_ACTION_LABELS[action]}</span>
                    <button
                      type="button"
                      data-testid={`rebind-${action}`}
                      onClick={() => setListeningAction(isListening ? null : action)}
                      className={`px-2.5 py-1 rounded font-mono-tech text-xs font-bold min-w-[74px] text-center cursor-pointer ${
                        isListening
                          ? 'bg-[#f59e0b] text-[#0b0e14]'
                          : isConflicting
                            ? 'bg-[#ef4444] text-white'
                            : 'bg-[#11151d] text-[#f59e0b] border border-white/12 hover:border-[#f59e0b]'
                      }`}
                    >
                      {isListening ? 'Naciśnij...' : formatKeyCode(settings.keyBindings[action])}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3b. Gamepad Support (Xbox & PlayStation) */}
          <section className="bg-[#141821] border border-white/10 rounded-xl p-4 space-y-3" data-testid="settings-gamepad-section">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#38bdf8]">
                <Gamepad2 className="w-4 h-4" /> Kontroler (Xbox / PlayStation)
              </div>
              <div className="flex items-center gap-2">
                {gamepadStatus?.connected && (
                  <button
                    type="button"
                    data-testid="gamepad-test-rumble-btn"
                    onClick={() => triggerGamepadRumble(0.55, 0.45, 220)}
                    className="px-2.5 py-1 rounded-lg bg-[#182636] hover:bg-[#22344a] border border-[#38bdf8]/45 text-[10.5px] font-semibold text-[#7dd3fc] cursor-pointer transition-colors"
                  >
                    Test wibracji
                  </button>
                )}
                <span
                  className={`text-[11px] font-mono-tech font-bold ${
                    gamepadStatus?.connected ? 'text-[#4ade80]' : 'text-[#94a3b8]'
                  }`}
                >
                  {gamepadStatus?.connected
                    ? `Wykryto: ${getGamepadBrandLabel(gamepadStatus.brand)}`
                    : 'Podłącz pad i naciśnij przycisk'}
                </span>
              </div>
            </div>

            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#94a3b8]">Jazda</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-xs">
              {[
                { label: 'Gaz (analog.)', glyph: gpGlyphs.throttle },
                { label: 'Hamulec / Wsteczny', glyph: gpGlyphs.brake },
                { label: 'Skręt', glyph: gpGlyphs.steer },
                { label: 'Ręczny', glyph: gpGlyphs.handbrake },
                { label: 'Nitro', glyph: gpGlyphs.nitro },
                { label: 'Sprzęgło', glyph: gpGlyphs.clutch },
                { label: 'Bieg wyżej / niżej', glyphs: [gpGlyphs.shiftUp, gpGlyphs.shiftDown] },
                { label: 'Kamera', glyph: gpGlyphs.camera },
                { label: 'Skrzynia (Auto/Man)', glyph: gpGlyphs.transmission },
                { label: 'Wróć na tor (+5s)', glyph: gpGlyphs.recover },
                { label: 'Odbierz kasę (Drift)', glyph: gpGlyphs.finishDrift },
                { label: 'Pauza / Start', glyph: gpGlyphs.pause },
              ].map((item) => (
                <div
                  key={item.label}
                  className="bg-[#191e28] border border-white/8 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                >
                  <span className="text-[#cbd5e1] truncate">{item.label}</span>
                  <span className="inline-flex items-center gap-1 shrink-0">
                    {'glyphs' in item && item.glyphs ? (
                      item.glyphs.map((g) => (
                        <ControllerGlyph
                          key={g}
                          label={g}
                          brand={gamepadStatus?.brand === 'playstation' ? 'playstation' : 'xbox'}
                          size="sm"
                        />
                      ))
                    ) : (
                      <ControllerGlyph
                        label={item.glyph}
                        brand={gamepadStatus?.brand === 'playstation' ? 'playstation' : 'xbox'}
                        size="sm"
                      />
                    )}
                  </span>
                </div>
              ))}
            </div>

            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#94a3b8] pt-1">
              Nawigacja po Menu i Garażu
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-xs">
              {[
                { label: 'Ruch / Wybór', glyphs: [gpGlyphs.dpad, gpGlyphs.steer] },
                { label: 'Zatwierdź', glyph: gpGlyphs.confirm },
                { label: 'Wróć / Zamknij', glyph: gpGlyphs.back },
                { label: 'Zakładki', glyphs: [gpGlyphs.tabPrev, gpGlyphs.tabNext] },
                { label: 'Obrót auta (Garaż)', glyph: gpGlyphs.lookCamera },
              ].map((item) => (
                <div
                  key={item.label}
                  className="bg-[#191e28] border border-white/8 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                >
                  <span className="text-[#cbd5e1] truncate">{item.label}</span>
                  <span className="inline-flex items-center gap-1 shrink-0">
                    {'glyphs' in item && item.glyphs ? (
                      item.glyphs.map((g) => (
                        <ControllerGlyph
                          key={g}
                          label={g}
                          brand={gamepadStatus?.brand === 'playstation' ? 'playstation' : 'xbox'}
                          size="sm"
                        />
                      ))
                    ) : (
                      <ControllerGlyph
                        label={item.glyph}
                        brand={gamepadStatus?.brand === 'playstation' ? 'playstation' : 'xbox'}
                        size="sm"
                      />
                    )}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* 4. Encrypted Save Transfer (BOTTOM OF SETTINGS) */}
          <section
            data-testid="save-transfer-section"
            className="bg-[#12161f] border border-[#f59e0b]/45 rounded-xl p-4 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-[#f59e0b]">
                  <Lock className="w-4 h-4" /> Przenoszenie Zapisu (Szyfrowany Kod AES-GCM)
                </div>
                <p className="text-xs text-[#94a3b8] mt-1">
                  Wygeneruj bezpieczny kod zabezpieczony hasłem, aby przenieść kasę, auta, tuning i rekordy na inne urządzenie.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...DEFAULT_GAME_SETTINGS, keyBindings: { ...DEFAULT_KEY_BINDINGS } })
                }
                className="text-[11px] text-[#94a3b8] hover:text-white underline cursor-pointer shrink-0"
              >
                Resetuj ustawienia UI
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Export Card */}
              <div className="bg-[#171c26] border border-white/10 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-display font-bold uppercase text-white">
                  <Upload className="w-3.5 h-3.5 text-[#4ade80]" /> Eksport Zapisu
                </div>
                <input
                  type="password"
                  data-testid="save-export-password"
                  value={exportPassword}
                  onChange={(e) => setExportPassword(e.target.value)}
                  placeholder="Hasło do szyfrowania (min. 4 znaki)"
                  className="w-full bg-[#10141c] border border-white/12 focus:border-[#4ade80] rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    data-testid="save-generate-btn"
                    disabled={busyTransfer}
                    onClick={handleGenerateCode}
                    className="flex-1 py-2 px-3 rounded-lg bg-[#22c55e] hover:bg-[#4ade80] disabled:opacity-50 text-[#0b0e14] font-display font-bold text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Wygeneruj kod
                  </button>
                  {exportedCode && (
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="px-3 py-2 rounded-lg bg-[#232a38] hover:bg-[#2d3647] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5 text-[#4ade80]" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedCode ? 'Skopiowano' : 'Kopiuj kod'}
                    </button>
                  )}
                </div>
                {exportError && <div className="text-xs text-[#f87171]">{exportError}</div>}
                {exportedCode && (
                  <div>
                    <div className="flex justify-between text-[10px] text-[#94a3b8] mb-1">
                      <span>Twój szyfrowany kod przenoszenia:</span>
                      <span className="font-mono-tech text-[#4ade80]">{exportedCode.length} znaków</span>
                    </div>
                    <textarea
                      readOnly
                      data-testid="save-export-output"
                      rows={3}
                      value={exportedCode}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-full bg-[#0c0f15] border border-white/12 rounded-lg p-2 font-mono-tech text-[10px] text-[#cbd5e1] resize-none"
                    />
                  </div>
                )}
              </div>

              {/* Import Card */}
              <div className="bg-[#171c26] border border-white/10 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-display font-bold uppercase text-white">
                  <Download className="w-3.5 h-3.5 text-[#38bdf8]" /> Wczytanie Zapisu (Import)
                </div>
                <textarea
                  rows={3}
                  data-testid="save-import-input"
                  value={importCode}
                  onChange={(e) => setImportCode(e.target.value)}
                  placeholder="Wklej kod zapisu (ZR2:...)"
                  className="w-full bg-[#10141c] border border-white/12 focus:border-[#38bdf8] rounded-lg p-2 font-mono-tech text-[10px] text-white resize-none outline-none"
                />
                <input
                  type="password"
                  data-testid="save-import-password"
                  value={importPassword}
                  onChange={(e) => setImportPassword(e.target.value)}
                  placeholder="Hasło użyte przy eksporcie"
                  className="w-full bg-[#10141c] border border-white/12 focus:border-[#38bdf8] rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                />
                <button
                  type="button"
                  data-testid="save-import-btn"
                  disabled={busyTransfer}
                  onClick={handleImportCode}
                  className="w-full py-2 px-3 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] disabled:opacity-50 text-[#0b0e14] font-display font-bold text-xs uppercase tracking-wider cursor-pointer"
                >
                  Wczytaj zapis
                </button>
                {importFeedback && (
                  <div
                    data-testid="save-import-feedback"
                    className={`text-xs px-2.5 py-1.5 rounded-lg ${
                      importFeedback.ok
                        ? 'bg-[#12301f] border border-[#22c55e]/50 text-[#86efac]'
                        : 'bg-[#3b1518] border border-[#ef4444]/60 text-[#fca5a5]'
                    }`}
                  >
                    {importFeedback.msg}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
