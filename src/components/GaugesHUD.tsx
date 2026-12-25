import React from 'react';
import {
  AlertTriangle,
  Anchor,
  Camera,
  CheckCircle2,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { TRACK_CATALOG } from '../game/catalog';
import { GamepadStatus, getGamepadGlyphs } from '../game/gamepad';
import { CAR_GAUGE_THEMES } from '../game/gaugesConfig';
import { getRatingTierInfo, MAX_CAR_RATING } from '../game/rating';
import { formatKeyCode } from '../game/settings';
import {
  CameraMode,
  GameMode,
  GameSettings,
  LiveTelemetry,
  TouchControlState,
  TrackId,
  TransmissionMode,
} from '../game/types';
import { BossAvatar } from './BossAvatar';
import { ControllerGlyph } from './ControllerGlyph';
import { MobileControls } from './MobileControls';

interface GaugesHUDProps {
  telemetry: LiveTelemetry;
  trackId: TrackId;
  mode: GameMode;
  muted: boolean;
  transmissionMode: TransmissionMode;
  isMobileDevice: boolean;
  settings: GameSettings;
  gamepadStatus?: GamepadStatus;
  touchInputRef: React.MutableRefObject<TouchControlState>;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onCycleCamera: () => void;
  onToggleTransmission: () => void;
  onFinishDrift: () => void;
  onRecover: () => void;
  onResetDrill?: () => void;
  onSkipIntro?: () => void;
  onExitTrainingOrDrill?: () => void;
  hasSavedGhost?: boolean;
  ghostVisible?: boolean;
  onToggleGhost?: () => void;
  onEnterPhotoMode?: () => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  third: '3. Osoba',
  hood: 'Maska',
  first: '1. Osoba (Kokpit)',
  top: 'Z góry',
  far: 'Z daleka z tyłu',
};

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 10);
  return `${m}:${String(s).padStart(2, '0')}.${ms}`;
}

export const GaugesHUD: React.FC<GaugesHUDProps> = ({
  telemetry,
  trackId,
  mode,
  muted,
  transmissionMode,
  isMobileDevice,
  settings,
  gamepadStatus,
  touchInputRef,
  onToggleMute,
  onTogglePause,
  onCycleCamera,
  onToggleTransmission,
  onFinishDrift,
  onRecover,
  onResetDrill,
  onSkipIntro,
  onExitTrainingOrDrill,
  hasSavedGhost = false,
  ghostVisible = true,
  onToggleGhost,
  onEnterPhotoMode,
}) => {
  const track = TRACK_CATALOG[trackId];
  const isDriftEvent = track.eventType === 'drift';
  const showTouchControls = isMobileDevice || settings.forceTouchControlsOnHybrid;
  const theme = CAR_GAUGE_THEMES[telemetry.carId] ?? CAR_GAUGE_THEMES.bmw_e39;
  const keys = settings.keyBindings;
  const usePad = Boolean(gamepadStatus?.connected) && !showTouchControls;
  const padBrand = gamepadStatus?.brand === 'playstation' ? 'playstation' : 'xbox';
  const gp = getGamepadGlyphs(padBrand);

  // Dynamic RPM scale tailored to car/engine swap redline
  const tachMaxThousands = Math.max(
    theme.maxTachThousands,
    Math.ceil(telemetry.redlineRpm / 1000),
  );
  const rpmMax = tachMaxThousands * 1000;
  const rpmRatio = Math.min(1.03, Math.max(0, telemetry.rpm / rpmMax));
  const rpmAngleDeg = -135 + rpmRatio * 270;
  const redlineStartRatio = Math.max(0.72, Math.min(0.92, (telemetry.redlineRpm - 900) / rpmMax));

  const speedScale = Math.max(
    theme.baseSpeedScale,
    Math.ceil((telemetry.speedKmh + 40) / 60) * 60,
  );
  const speedRatio = Math.min(1, telemetry.speedKmh / speedScale);
  const speedAngleDeg = -135 + speedRatio * 270;

  const livePowerPs = Math.round(
    telemetry.horsepower *
      Math.max(0.02, telemetry.throttleInput * (0.28 + 0.72 * (telemetry.rpm / Math.max(1000, telemetry.redlineRpm)))),
  );
  const powerAngleDeg = -125 + Math.min(1, livePowerPs / Math.max(100, telemetry.horsepower)) * 250;

  const gearLabel = telemetry.gear === -1 ? 'R' : telemetry.gear === 0 ? 'N' : String(telemetry.gear);

  const gClamp = (g: number) => Math.max(-1, Math.min(1, g / 1.6));
  const gDotX = 24 + gClamp(telemetry.latG) * 18;
  const gDotY = 24 - gClamp(telemetry.longG) * 18;

  // Minimap SVG normalization
  let mmPath = '';
  let startDot = { x: 56, y: 56 };
  let playerDot = { x: 56, y: 56 };
  let rivalDots: Array<{ x: number; y: number; ahead: boolean; isLeader: boolean }> = [];
  let obstacleDots: Array<{ x: number; y: number }> = [];
  const playerDeg = (telemetry.playerMinimapPos.heading * 180) / Math.PI;

  if (telemetry.minimapPoints.length > 2) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const pt of telemetry.minimapPoints) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
    }
    const widthX = Math.max(1, maxX - minX);
    const heightZ = Math.max(1, maxZ - minZ);
    const span = Math.max(widthX, heightZ);
    const padX = (span - widthX) * 0.5;
    const padZ = (span - heightZ) * 0.5;

    const mapPt = (px: number, pz: number) => ({
      x: 12 + ((px - minX + padX) / span) * 88,
      y: 12 + ((pz - minZ + padZ) / span) * 88,
    });
    mmPath =
      telemetry.minimapPoints
        .map((pt, idx) => {
          const p = mapPt(pt.x, pt.z);
          return `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' ') + ' Z';
    startDot = mapPt(telemetry.minimapPoints[0].x, telemetry.minimapPoints[0].z);
    playerDot = mapPt(telemetry.playerMinimapPos.x, telemetry.playerMinimapPos.z);
    rivalDots = telemetry.rivalsMinimapPos.map((r) => ({
      ...mapPt(r.x, r.z),
      ahead: r.ahead,
      isLeader: r.isLeader,
    }));
    obstacleDots = telemetry.minimapObstacles.map((o) => mapPt(o.x, o.z));
  }

  const modeBadgeLabel = telemetry.isBossDuel
    ? '1v1 BOSS'
    : mode === 'drift_tutorial'
      ? 'AKADEMIA'
      : mode === 'training'
        ? 'TRENING'
        : telemetry.activePreset === 'drift'
          ? 'DRIFT'
          : 'WYŚCIG';

  const renderGaugeCluster = (placement: 'top-mobile' | 'bottom-desktop') => {
    const mobile = placement === 'top-mobile';
    return (
      <div
        className={`flex flex-col ${mobile ? 'items-start gap-0.5 shrink-0' : 'items-end gap-1.5'}`}
        data-testid="hud-cluster"
        data-car-cluster={telemetry.carId}
        data-cluster-placement={placement}
      >
        {!mobile && (
          <div className="flex bg-[#0b0e14]/92 border border-white/12 px-2.5 py-0.5 rounded-md items-center gap-1.5 text-[9.5px] tracking-wider uppercase">
            <span className="font-bold" style={{ color: theme.accentColor }}>
              {theme.clusterTitle}
            </span>
            <span className="text-white/25">·</span>
            <span className="text-[#94a3b8]">{theme.eraTag}</span>
          </div>
        )}

        <div className={`flex items-end ${mobile ? 'gap-1 sm:gap-1.5' : 'gap-1.5 md:gap-2.5 xl:gap-3'}`}>
          {theme.featureMode === 'veyron_ps' && !mobile && (
            <div
              className="relative hidden lg:flex w-24 h-24 xl:w-28 xl:h-28 rounded-full shadow-2xl items-center justify-center border-2"
              style={{ backgroundColor: theme.dialBg, borderColor: theme.bezelColor }}
            >
              <svg viewBox="0 0 110 110" className="w-full h-full">
                <circle cx="55" cy="55" r="47" fill={theme.dialInnerBg} stroke={theme.bezelRimAccent} strokeWidth="1.5" />
                {Array.from({ length: 6 }, (_, i) => {
                  const deg = -125 + (i / 5) * 250;
                  const rad = ((deg - 90) * Math.PI) / 180;
                  const x1 = 55 + Math.cos(rad) * 38;
                  const y1 = 55 + Math.sin(rad) * 38;
                  const x2 = 55 + Math.cos(rad) * 44;
                  const y2 = 55 + Math.sin(rad) * 44;
                  const tx = 55 + Math.cos(rad) * 29;
                  const ty = 55 + Math.sin(rad) * 29 + 3;
                  return (
                    <g key={i}>
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={theme.tickColor} strokeWidth="1.4" />
                      <text x={tx} y={ty} textAnchor="middle" fontSize="6.5" fill={theme.numeralColor} fontWeight="700">
                        {Math.round((i / 5) * telemetry.horsepower)}
                      </text>
                    </g>
                  );
                })}
                <g transform={`rotate(${powerAngleDeg} 55 55)`}>
                  <polygon points="53.8,57 55,14 56.2,57" fill={theme.needleColor} />
                  <circle cx="55" cy="55" r="5" fill={theme.needleHubColor} stroke={theme.needleColor} strokeWidth="1.2" />
                </g>
              </svg>
              <div className="absolute bottom-2 flex flex-col items-center">
                <span className="font-mono-tech text-[11px] font-bold text-white tabular-nums">{livePowerPs}</span>
                <span className="text-[7.5px] uppercase tracking-widest text-[#7dd3fc]">MOC PS</span>
              </div>
            </div>
          )}

          {/* Left Dial: EV Power Output (kW / %) OR ICE Tachometer + Gear */}
          {telemetry.isElectric ? (
            <div
              className={`relative ${mobile ? 'w-[58px] h-[58px] sm:w-[70px] sm:h-[70px] border-2' : 'w-24 h-24 md:w-32 md:h-32 xl:w-36 xl:h-36 border-2 md:border-[3px]'} rounded-full shadow-2xl flex items-center justify-center shrink-0`}
              style={{ backgroundColor: theme.dialBg, borderColor: '#06b6d4' }}
              data-testid="hud-ev-power-dial"
            >
              {(() => {
                const maxKw = Math.max(100, telemetry.maxPowerKw ?? Math.round(telemetry.horsepower * 0.7457));
                const liveKw = Math.max(0, Math.round(telemetry.powerKw ?? livePowerPs * 0.7457));
                const regenPct = Math.max(0, Math.min(100, telemetry.regenPct ?? Math.round(telemetry.brakeInput * 100)));
                const powerPct = Math.min(100, Math.round((liveKw / maxKw) * 100));
                const arcSweepDeg = (powerPct / 100) * 240;
                const arcStartDeg = -120;
                const polar = (deg: number, r: number) => {
                  const rad = ((deg - 90) * Math.PI) / 180;
                  return { x: 60 + Math.cos(rad) * r, y: 60 + Math.sin(rad) * r };
                };
                const bgS = polar(-120, 46);
                const bgE = polar(120, 46);
                const fgS = polar(arcStartDeg, 46);
                const fgE = polar(arcStartDeg + arcSweepDeg, 46);
                const largeArc = arcSweepDeg > 180 ? 1 : 0;
                const regenSweep = (regenPct / 100) * 60;
                const rgS = polar(120, 39);
                const rgE = polar(120 - regenSweep, 39);
                return (
                  <svg viewBox="0 0 120 120" className="w-full h-full">
                    <circle cx="60" cy="60" r="52" fill={theme.dialInnerBg} stroke="rgba(6,182,212,0.3)" strokeWidth="1.5" />
                    <path
                      d={`M ${bgS.x.toFixed(1)} ${bgS.y.toFixed(1)} A 46 46 0 1 1 ${bgE.x.toFixed(1)} ${bgE.y.toFixed(1)}`}
                      fill="none"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="7"
                      strokeLinecap="round"
                    />
                    {powerPct > 1 && (
                      <path
                        d={`M ${fgS.x.toFixed(1)} ${fgS.y.toFixed(1)} A 46 46 0 ${largeArc} 1 ${fgE.x.toFixed(1)} ${fgE.y.toFixed(1)}`}
                        fill="none"
                        stroke={powerPct > 85 ? '#38bdf8' : '#22d3ee'}
                        strokeWidth="7"
                        strokeLinecap="round"
                      />
                    )}
                    {regenPct > 3 && (
                      <path
                        d={`M ${rgS.x.toFixed(1)} ${rgS.y.toFixed(1)} A 39 39 0 0 0 ${rgE.x.toFixed(1)} ${rgE.y.toFixed(1)}`}
                        fill="none"
                        stroke="#4ade80"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                      />
                    )}
                    <text x="60" y="34" textAnchor="middle" fontSize="8" fill="#67e8f9" fontWeight="700" letterSpacing="1.2">
                      MOC EV
                    </text>
                    <text x="60" y="64" textAnchor="middle" fontSize="20" fill="#ffffff" fontWeight="700" fontFamily="Chakra Petch, sans-serif">
                      {liveKw}
                    </text>
                    <text x="60" y="76" textAnchor="middle" fontSize="7.5" fill="#94a3b8" fontWeight="700">
                      kW / {maxKw}
                    </text>
                    <text x="60" y="92" textAnchor="middle" fontSize="8.5" fill={regenPct > 10 ? '#4ade80' : '#38bdf8'} fontWeight="700">
                      {regenPct > 10 ? `REKUPERACJA ${regenPct}%` : `${powerPct}%`}
                    </text>
                  </svg>
                );
              })()}
            </div>
          ) : (
          <div
            className={`relative ${mobile ? 'w-[58px] h-[58px] sm:w-[70px] sm:h-[70px] border-2' : 'w-24 h-24 md:w-32 md:h-32 xl:w-36 xl:h-36 border-2 md:border-[3px]'} rounded-full shadow-2xl flex items-center justify-center shrink-0`}
            style={{ backgroundColor: theme.dialBg, borderColor: theme.bezelColor }}
          >
            <svg viewBox="0 0 120 120" className="w-full h-full">
              <circle cx="60" cy="60" r="52" fill={theme.dialInnerBg} stroke={theme.minorTickColor} strokeWidth="1.5" />
              <circle
                cx="60"
                cy="60"
                r="48.5"
                fill="none"
                stroke={theme.bezelRimAccent}
                strokeWidth={theme.featureMode === 'gti_300' || theme.featureMode === 'bmw_warmup' ? '2.2' : '1.1'}
                opacity="0.75"
              />
              {(() => {
                const startDeg = -135 + redlineStartRatio * 270;
                const endDeg = 135;
                const r = 47.5;
                const sRad = ((startDeg - 90) * Math.PI) / 180;
                const eRad = ((endDeg - 90) * Math.PI) / 180;
                const sx = 60 + Math.cos(sRad) * r;
                const sy = 60 + Math.sin(sRad) * r;
                const ex = 60 + Math.cos(eRad) * r;
                const ey = 60 + Math.sin(eRad) * r;
                return (
                  <path
                    d={`M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 0 1 ${ex.toFixed(1)} ${ey.toFixed(1)}`}
                    fill="none"
                    stroke={theme.redlineColor}
                    strokeWidth="4.2"
                    strokeLinecap="round"
                  />
                );
              })()}
              {Array.from({ length: tachMaxThousands * 2 + 1 }, (_, i) => {
                const deg = -135 + (i / (tachMaxThousands * 2)) * 270;
                const rad = ((deg - 90) * Math.PI) / 180;
                return (
                  <line
                    key={`m_${i}`}
                    x1={60 + Math.cos(rad) * 45}
                    y1={60 + Math.sin(rad) * 45}
                    x2={60 + Math.cos(rad) * 49}
                    y2={60 + Math.sin(rad) * 49}
                    stroke={theme.minorTickColor}
                    strokeWidth="1"
                  />
                );
              })}
              {Array.from({ length: tachMaxThousands + 1 }, (_, i) => {
                const ratio = i / tachMaxThousands;
                const deg = -135 + ratio * 270;
                const rad = ((deg - 90) * Math.PI) / 180;
                const isRed = ratio >= redlineStartRatio;
                return (
                  <g key={i}>
                    <line
                      x1={60 + Math.cos(rad) * 42}
                      y1={60 + Math.sin(rad) * 42}
                      x2={60 + Math.cos(rad) * 50}
                      y2={60 + Math.sin(rad) * 50}
                      stroke={isRed ? theme.redlineColor : theme.tickColor}
                      strokeWidth={isRed ? '2.2' : '1.6'}
                    />
                    <text
                      x={60 + Math.cos(rad) * 33}
                      y={60 + Math.sin(rad) * 33 + 3}
                      textAnchor="middle"
                      fontSize="7.8"
                      fill={isRed ? theme.redlineColor : theme.numeralColor}
                      fontWeight="700"
                    >
                      {i}
                    </text>
                  </g>
                );
              })}
              {theme.featureMode === 'bmw_warmup' && (
                <path d="M 90 92 A 42 42 0 0 1 102 68" fill="none" stroke="#ff6b00" strokeWidth="2.6" strokeDasharray="3 2" />
              )}
              <g transform={`rotate(${rpmAngleDeg} 60 60)`}>
                <polygon points="58.4,63 60,13 61.6,63" fill={theme.needleColor} />
                <circle cx="60" cy="60" r="6" fill={theme.needleHubColor} stroke={theme.bezelRimAccent} strokeWidth="1.4" />
              </g>
            </svg>

            <div className={`absolute ${mobile ? 'top-1 gap-0.5' : 'top-2.5 gap-1'} flex items-center`} aria-label="Wskaźnik zmiany biegu">
              {[0.72, 0.78, 0.84, 0.9, 0.95].map((thresh, idx) => {
                const lit = telemetry.rpm >= telemetry.redlineRpm * thresh;
                const color = idx < 2 ? '#22c55e' : idx < 4 ? '#f59e0b' : '#ef4444';
                return (
                  <span
                    key={idx}
                    className={`${mobile ? 'w-1 h-1 sm:w-1.5 sm:h-1.5' : 'w-2 h-2'} rounded-full border border-black/60`}
                    style={{ backgroundColor: lit ? color : '#1e2430' }}
                  />
                );
              })}
            </div>

            <div
              className={`absolute ${mobile ? 'bottom-0.5 px-1.5 py-0' : 'bottom-2.5 px-2.5 py-0.5'} flex flex-col items-center rounded border border-white/15`}
              style={{ backgroundColor: theme.lcdBg }}
            >
              <div
                className={`font-display ${mobile ? 'text-[11px] sm:text-xs' : 'text-lg sm:text-xl'} font-bold leading-none`}
                style={{ color: telemetry.gear === -1 ? '#ef4444' : theme.lcdText }}
                data-testid="hud-gear"
              >
                {gearLabel}
              </div>
              <div className={`${mobile ? 'text-[6.5px] sm:text-[7px]' : 'text-[8.5px]'} font-mono-tech mt-0.5 tabular-nums`} style={{ color: theme.lcdText }}>
                {telemetry.rpm}
              </div>
            </div>
          </div>
          )}

          {/* Speedometer */}
          <div
            className={`relative ${mobile ? 'w-[58px] h-[58px] sm:w-[70px] sm:h-[70px] border-2' : 'w-24 h-24 md:w-32 md:h-32 xl:w-36 xl:h-36 border-2 md:border-[3px]'} rounded-full shadow-2xl flex items-center justify-center shrink-0`}
            style={{ backgroundColor: theme.dialBg, borderColor: theme.bezelColor }}
          >
            <svg viewBox="0 0 120 120" className="w-full h-full">
              <circle cx="60" cy="60" r="52" fill={theme.dialInnerBg} stroke={theme.minorTickColor} strokeWidth="1.5" />
              <circle cx="60" cy="60" r="48.5" fill="none" stroke={theme.bezelRimAccent} strokeWidth="1.2" opacity="0.7" />
              {Array.from({ length: 17 }, (_, i) => {
                const deg = -135 + (i / 16) * 270;
                const rad = ((deg - 90) * Math.PI) / 180;
                const isMajor = i % 2 === 0;
                const val = Math.round((i / 16) * speedScale);
                return (
                  <g key={i}>
                    <line
                      x1={60 + Math.cos(rad) * (isMajor ? 42 : 45.5)}
                      y1={60 + Math.sin(rad) * (isMajor ? 42 : 45.5)}
                      x2={60 + Math.cos(rad) * 50}
                      y2={60 + Math.sin(rad) * 50}
                      stroke={isMajor ? theme.tickColor : theme.minorTickColor}
                      strokeWidth={isMajor ? '1.6' : '0.9'}
                    />
                    {isMajor && (
                      <text
                        x={60 + Math.cos(rad) * 32}
                        y={60 + Math.sin(rad) * 32 + 2.8}
                        textAnchor="middle"
                        fontSize="6.9"
                        fill={theme.numeralColor}
                        fontWeight="700"
                      >
                        {val}
                      </text>
                    )}
                  </g>
                );
              })}
              {(theme.featureMode === 'retro_lamps' || theme.featureMode === 'prl_econ') && (
                <g>
                  <circle cx="48" cy="36" r="2.2" fill={telemetry.speedKmh < 5 ? '#ef4444' : '#3f1d1d'} />
                  <circle cx="60" cy="34" r="2.2" fill={telemetry.nitroActive ? '#38bdf8' : '#172536'} />
                  <circle cx="72" cy="36" r="2.2" fill={telemetry.rpm > telemetry.redlineRpm * 0.85 ? '#f59e0b' : '#3a2a12'} />
                </g>
              )}
              <g transform={`rotate(${speedAngleDeg} 60 60)`}>
                <polygon points="58.4,63 60,14 61.6,63" fill={theme.needleColor} />
                <circle cx="60" cy="60" r="6" fill={theme.needleHubColor} stroke={theme.bezelRimAccent} strokeWidth="1.4" />
              </g>
            </svg>

            <div
              className={`absolute ${mobile ? 'bottom-0.5 px-1.5 py-0' : 'bottom-1.5 px-2 py-0.5'} flex flex-col items-center rounded border border-white/15`}
              style={{ backgroundColor: theme.lcdBg }}
            >
              <div
                className={`font-display ${mobile ? 'text-xs sm:text-sm' : 'text-base sm:text-lg'} font-bold leading-none tabular-nums`}
                style={{ color: theme.featureMode === 'gt86_white_tach' ? '#fb923c' : theme.lcdText }}
                data-testid="hud-speed"
              >
                {telemetry.speedKmh}
              </div>
              <div className="text-[6.5px] uppercase tracking-widest opacity-80" style={{ color: theme.lcdText }}>
                KM/H
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderMinimap = (compactDesktop: boolean) => (
    <div
      data-testid="hud-minimap"
      className={`${
        showTouchControls
          ? 'w-[76px] sm:w-[92px] p-1'
          : compactDesktop
            ? 'w-[104px] md:w-[128px] xl:w-[144px] p-1.5'
            : 'w-36 md:w-44 p-2'
      } rounded-xl zelbet-panel-soft relative flex flex-col gap-1 shrink-0`}
    >
      <svg viewBox="0 0 112 112" className="w-full aspect-square">
        <defs>
          <pattern id="mm-grid" width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M 16 0 L 0 0 0 16" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="0.7" />
          </pattern>
        </defs>
        <rect x="0" y="0" width="112" height="112" fill="url(#mm-grid)" rx="6" />
        {mmPath && (
          <>
            <path d={mmPath} fill="none" stroke="#05070b" strokeWidth="10.5" strokeLinejoin="round" />
            <path
              d={mmPath}
              fill="none"
              stroke={track.isElevatedZelbet ? '#d97706' : '#64748b'}
              strokeWidth="5.4"
              strokeLinejoin="round"
            />
            <path
              d={mmPath}
              fill="none"
              stroke={track.isElevatedZelbet ? '#fde68a' : '#e2e8f0'}
              strokeWidth="0.9"
              strokeDasharray="2.5 3.5"
              strokeLinejoin="round"
            />
          </>
        )}
        {mmPath && (
          <rect
            x={startDot.x - 3}
            y={startDot.y - 3}
            width="6"
            height="6"
            fill="#ffffff"
            stroke="#0b0e14"
            strokeWidth="1"
            rx="1"
          />
        )}
        {obstacleDots.map((od, idx) => (
          <rect
            key={`obs_${idx}`}
            x={od.x - 2.2}
            y={od.y - 2.2}
            width="4.4"
            height="4.4"
            transform={`rotate(45 ${od.x} ${od.y})`}
            fill="#fb923c"
            stroke="#0b0e14"
            strokeWidth="0.8"
          />
        ))}
        {rivalDots.map((rd, idx) => (
          <circle
            key={`riv_${idx}`}
            cx={rd.x}
            cy={rd.y}
            r={rd.isLeader ? '3.5' : '2.7'}
            fill={rd.isLeader ? '#facc15' : rd.ahead ? '#f87171' : '#38bdf8'}
            stroke="#0b0e14"
            strokeWidth="0.85"
          />
        ))}
        <g transform={`translate(${playerDot.x}, ${playerDot.y}) rotate(${playerDeg})`}>
          <polygon points="3,0 20,-8 20,8" fill="rgba(245, 158, 11, 0.22)" />
          <polygon
            points="7.2,0 -4.5,-4.2 -2,0 -4.5,4.2"
            fill="#f59e0b"
            stroke="#ffffff"
            strokeWidth="1.05"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </div>
  );

  const renderInputsTelemetry = () => (
    <div
      data-testid="hud-inputs"
      className="zelbet-panel-soft rounded-xl px-2 md:px-2.5 py-1.5 md:py-2 flex flex-col gap-1 md:gap-1.5 w-[205px] md:w-[242px] xl:w-[262px] shrink-0"
    >
      <div className="flex items-center gap-2.5">
        {/* Compact G-Force Radar */}
        <div className="relative flex flex-col items-center shrink-0">
          <svg viewBox="0 0 48 48" className="w-10 h-10">
            <circle cx="24" cy="24" r="21" fill="rgba(8,11,17,0.9)" stroke="rgba(255,255,255,0.14)" strokeWidth="1.2" />
            <circle cx="24" cy="24" r="10.5" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="0.9" strokeDasharray="2 2" />
            <line x1="24" y1="3" x2="24" y2="45" stroke="rgba(255,255,255,0.08)" strokeWidth="0.9" />
            <line x1="3" y1="24" x2="45" y2="24" stroke="rgba(255,255,255,0.08)" strokeWidth="0.9" />
            <circle cx={gDotX} cy={gDotY} r="3.2" fill={theme.accentColor} stroke="#ffffff" strokeWidth="0.8" />
          </svg>
          <span className="text-[8px] font-mono-tech text-[#94a3b8] tabular-nums leading-none mt-0.5">
            {Math.abs(telemetry.latG).toFixed(1)}G · {Math.abs(telemetry.slipAngleDeg)}°
          </span>
        </div>

        {/* Vertical Pedal Bars */}
        <div className="flex items-end gap-1 h-10 px-1.5 py-1 bg-[#0b0e14]/85 rounded-lg border border-white/8 shrink-0">
          <div className="flex flex-col items-center gap-0.5 h-full" title="Gaz">
            <div className="w-1.5 flex-1 bg-white/10 rounded-xs overflow-hidden flex items-end">
              <div className="w-full bg-[#22c55e]" style={{ height: `${telemetry.throttleInput * 100}%` }} />
            </div>
            <span className="text-[6.5px] font-mono-tech text-[#94a3b8] leading-none">{usePad ? gp.throttle : 'G'}</span>
          </div>
          <div className="flex flex-col items-center gap-0.5 h-full" title="Hamulec">
            <div className="w-1.5 flex-1 bg-white/10 rounded-xs overflow-hidden flex items-end">
              <div className="w-full bg-[#ef4444]" style={{ height: `${telemetry.brakeInput * 100}%` }} />
            </div>
            <span className="text-[6.5px] font-mono-tech text-[#94a3b8] leading-none">{usePad ? gp.brake : 'H'}</span>
          </div>
          <div className="flex flex-col items-center gap-0.5 h-full" title="Ręczny">
            <div className="w-1.5 flex-1 bg-white/10 rounded-xs overflow-hidden flex items-end">
              <div className="w-full bg-[#f59e0b]" style={{ height: telemetry.handbrakeActive ? '100%' : '0%' }} />
            </div>
            <span className="text-[6.5px] font-mono-tech text-[#94a3b8] leading-none">{usePad ? gp.handbrake : 'R'}</span>
          </div>
          {transmissionMode === 'manual' && (
            <div className="flex flex-col items-center gap-0.5 h-full" title="Sprzęgło">
              <div className="w-1.5 flex-1 bg-white/10 rounded-xs overflow-hidden flex items-end">
                <div className="w-full bg-[#a78bfa]" style={{ height: telemetry.clutchPressed ? '100%' : '0%' }} />
              </div>
              <span className="text-[6.5px] font-mono-tech text-[#c4b5fd] leading-none">{usePad ? gp.clutch : 'S'}</span>
            </div>
          )}
        </div>

        {/* Nitro & Turbo Bars */}
        <div className="flex-1 min-w-0 space-y-1.5">
          <div>
            <div className="flex justify-between text-[8.5px] font-bold uppercase tracking-wider text-[#94a3b8] leading-none mb-1">
              <span>N2O</span>
              <span className="font-mono-tech text-[#38bdf8] tabular-nums">{telemetry.nitroPct}%</span>
            </div>
            <div className="h-1.5 bg-white/8 rounded-full overflow-hidden">
              <div className="h-full bg-[#38bdf8] transition-all duration-75" style={{ width: `${telemetry.nitroPct}%` }} />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-[8.5px] font-bold uppercase tracking-wider text-[#94a3b8] leading-none mb-1">
              <span>{telemetry.isElectric ? 'MOC EV' : 'TURBO'}</span>
              <span className={`font-mono-tech tabular-nums ${telemetry.isElectric ? 'text-[#22d3ee]' : 'text-[#f59e0b]'}`}>
                {telemetry.isElectric
                  ? `${Math.round(telemetry.powerKw ?? 0)} kW`
                  : `${telemetry.turboBoostBar.toFixed(1)}b`}
              </span>
            </div>
            <div className="h-1.5 bg-white/8 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${telemetry.isElectric ? 'bg-[#22d3ee]' : 'bg-[#f59e0b]'}`}
                style={{
                  width: `${
                    telemetry.isElectric
                      ? Math.min(100, ((telemetry.powerKw ?? 0) / Math.max(100, telemetry.maxPowerKw ?? 1000)) * 100)
                      : Math.min(100, (telemetry.turboBoostBar / 1.8) * 100)
                  }%`,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Minimal Keycap / Gamepad Glyph Strip */}
      <div className="pt-1.5 border-t border-white/8 flex flex-wrap items-center gap-x-2 gap-y-1 text-[9px] text-[#94a3b8]" data-testid="hud-control-strip">
        {usePad ? (
          <>
            <span className="inline-flex items-center gap-0.5">
              <ControllerGlyph label={gp.throttle} brand={padBrand} active={telemetry.throttleInput > 0.12} />
              <ControllerGlyph label={gp.brake} brand={padBrand} active={telemetry.brakeInput > 0.12} />
              <ControllerGlyph label={gp.steer} brand={padBrand} active={Math.abs(telemetry.steeringAngleDeg) > 3} />
            </span>
            <span className="inline-flex items-center gap-1">
              <ControllerGlyph label={gp.handbrake} brand={padBrand} active={telemetry.handbrakeActive} /> Ręczny
            </span>
            <span className="inline-flex items-center gap-1 text-[#7dd3fc]">
              <ControllerGlyph label={gp.nitro} brand={padBrand} active={telemetry.nitroActive} /> N2O
            </span>
            {!telemetry.isElectric && transmissionMode === 'manual' && (
              <>
                <span className="inline-flex items-center gap-1 text-[#fbbf24]">
                  <ControllerGlyph label={gp.shiftDown} brand={padBrand} />
                  <ControllerGlyph label={gp.shiftUp} brand={padBrand} /> Biegi
                </span>
                <span className={`inline-flex items-center gap-1 ${telemetry.clutchPressed ? 'text-[#f87171] font-bold' : 'text-[#c4b5fd]'}`}>
                  <ControllerGlyph label={gp.clutch} brand={padBrand} active={telemetry.clutchPressed} /> Sprzęgło
                </span>
              </>
            )}
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-0.5">
              <kbd className="zelbet-keycap">{formatKeyCode(keys.throttle)}</kbd>
              <kbd className="zelbet-keycap">{formatKeyCode(keys.steerLeft)}</kbd>
              <kbd className="zelbet-keycap">{formatKeyCode(keys.brake)}</kbd>
              <kbd className="zelbet-keycap">{formatKeyCode(keys.steerRight)}</kbd>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="zelbet-keycap">{formatKeyCode(keys.handbrake)}</kbd> Ręczny
            </span>
            {!telemetry.isElectric && transmissionMode === 'manual' && (
              <>
                <span className="inline-flex items-center gap-1 text-[#fbbf24]">
                  <kbd className="zelbet-keycap">{formatKeyCode(keys.shiftDown)}</kbd>
                  <kbd className="zelbet-keycap">{formatKeyCode(keys.shiftUp)}</kbd> Biegi
                </span>
                <span className={`inline-flex items-center gap-1 ${telemetry.clutchPressed ? 'text-[#f87171] font-bold' : 'text-[#c4b5fd]'}`}>
                  <kbd className="zelbet-keycap">{formatKeyCode(keys.clutch)}</kbd> Sprzęgło
                </span>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );

  const renderDesktopRaceStrip = () => (
    <div
      data-testid="hud-race-strip"
      className="zelbet-panel-soft rounded-xl px-2.5 md:px-3 py-1.5 md:py-2 flex flex-col justify-between gap-1 md:gap-1.5 min-w-[164px] md:min-w-[196px] xl:min-w-[208px]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-white/8 pb-1">
        <span className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#cbd5e1] truncate max-w-[140px]">
          {track.name}
        </span>
        <span className="text-[8.5px] font-display font-bold uppercase tracking-widest text-[#f59e0b] shrink-0">
          {modeBadgeLabel}
        </span>
      </div>

      {isDriftEvent ? (
        <div className="flex items-baseline gap-4">
          <div>
            <div className="text-[8px] uppercase tracking-widest text-[#64748b]">DRIFT</div>
            <div className="font-display text-xl font-bold text-white tabular-nums leading-none" data-testid="hud-drift-total">
              {telemetry.totalDriftPoints.toLocaleString('pl-PL')}
            </div>
          </div>
          <div>
            <div className="text-[8px] uppercase tracking-widest text-[#64748b]">CZAS</div>
            <div className="font-mono-tech text-sm font-bold text-[#e2e8f0] tabular-nums leading-none" data-testid="hud-timer">
              {formatTime(telemetry.adjustedTimeSec)}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-baseline gap-3.5">
          <div>
            <div className="text-[8px] uppercase tracking-widest text-[#64748b]">POZ</div>
            <div className="font-display text-xl font-bold text-[#f59e0b] tabular-nums leading-none" data-testid="hud-position">
              {telemetry.position}
              <span className="text-[11px] text-[#64748b] font-semibold">/{telemetry.totalRacers}</span>
            </div>
          </div>
          <div className="h-5 w-px bg-white/10 self-center" />
          <div>
            <div className="text-[8px] uppercase tracking-widest text-[#64748b]">OKR</div>
            <div className="font-display text-xl font-bold text-white tabular-nums leading-none" data-testid="hud-lap">
              {telemetry.lap}
              <span className="text-[11px] text-[#64748b] font-semibold">/{telemetry.totalLaps}</span>
            </div>
          </div>
          <div className="h-5 w-px bg-white/10 self-center" />
          <div>
            <div className="text-[8px] uppercase tracking-widest text-[#64748b]">
              CZAS{telemetry.penaltySec > 0 ? ' +KARA' : ''}
            </div>
            <div className="font-mono-tech text-sm font-bold text-[#e2e8f0] tabular-nums leading-none mt-0.5" data-testid="hud-timer">
              {formatTime(telemetry.adjustedTimeSec)}
            </div>
          </div>
        </div>
      )}

      {(telemetry.penaltySec > 0 || telemetry.bestLapSec !== null || telemetry.brokenBarriersCount > 0) && (
        <div className="flex items-center justify-between gap-2 text-[8.5px] font-mono-tech leading-none pt-0.5 border-t border-white/6">
          {telemetry.penaltySec > 0 ? (
            <span className="font-bold text-[#f87171] tabular-nums" data-testid="hud-penalty-badge">
              KARA +{telemetry.penaltySec}s ({telemetry.recoveryCount}x)
            </span>
          ) : telemetry.bestLapSec !== null ? (
            <span className="text-[#4ade80] tabular-nums">BL {formatTime(telemetry.bestLapSec)}</span>
          ) : (
            <span />
          )}
          {telemetry.brokenBarriersCount > 0 && (
            <span className="text-[#fb923c]">Bariery {telemetry.brokenBarriersCount}</span>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className={`fixed inset-0 pointer-events-none select-none z-20 flex flex-col justify-between ${showTouchControls ? 'p-2 sm:p-2.5' : 'p-3 sm:p-4'}`}>
      {/* TOP PERIMETER CLUSTER */}
      <div className="flex items-start justify-between gap-1.5 sm:gap-3">
        {/* Top-Left: Inputs/Telemetry on Desktop | Minimap + Gauges + Race Card on Mobile */}
        {showTouchControls ? (
          <div className="flex items-start gap-1.5 sm:gap-2 flex-wrap sm:flex-nowrap min-w-0">
            {renderMinimap(false)}
            {renderGaugeCluster('top-mobile')}
            <div className="zelbet-panel-soft rounded-xl overflow-hidden w-[244px] sm:w-auto sm:min-w-[175px] sm:max-w-[240px]">
              <div className="px-2.5 py-1 bg-[#121620] border-b border-white/8 flex items-center justify-between gap-2">
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.12em] text-[#e2e8f0] truncate max-w-[140px]">
                  {track.name}
                </span>
                <span className="text-[9px] font-display font-bold uppercase tracking-wider text-[#f59e0b] shrink-0">
                  {modeBadgeLabel}
                </span>
              </div>
              <div className="px-2 py-1.5">
                {isDriftEvent ? (
                  <div className="flex items-baseline gap-3">
                    <div>
                      <div className="text-[8px] uppercase tracking-widest text-[#94a3b8]">PKT DRIFT</div>
                      <div className="font-display text-lg font-bold text-white tabular-nums leading-tight" data-testid="hud-drift-total">
                        {telemetry.totalDriftPoints.toLocaleString('pl-PL')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[8px] uppercase tracking-widest text-[#94a3b8]">CZAS</div>
                      <div className="font-mono-tech text-xs font-bold text-[#e2e8f0] tabular-nums" data-testid="hud-timer">
                        {formatTime(telemetry.adjustedTimeSec)}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 divide-x divide-white/10 text-left">
                    <div className="pr-1.5">
                      <div className="text-[8px] uppercase tracking-wider text-[#94a3b8]">POZ</div>
                      <div className="font-display text-base sm:text-xl font-bold text-[#f59e0b] tabular-nums leading-tight" data-testid="hud-position">
                        {telemetry.position}
                        <span className="text-[10px] text-[#64748b]">/{telemetry.totalRacers}</span>
                      </div>
                    </div>
                    <div className="px-1.5">
                      <div className="text-[8px] uppercase tracking-wider text-[#94a3b8]">OKR</div>
                      <div className="font-display text-base sm:text-xl font-bold text-white tabular-nums leading-tight" data-testid="hud-lap">
                        {telemetry.lap}
                        <span className="text-[10px] text-[#64748b]">/{telemetry.totalLaps}</span>
                      </div>
                    </div>
                    <div className="pl-1.5">
                      <div className="text-[8px] uppercase tracking-wider text-[#94a3b8]">CZAS</div>
                      <div className="font-mono-tech text-[11px] sm:text-xs font-bold text-[#e2e8f0] tabular-nums leading-tight mt-0.5" data-testid="hud-timer">
                        {formatTime(telemetry.adjustedTimeSec)}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          renderInputsTelemetry()
        )}

        {/* Top-Right: Compact Minimal Command Bar */}
        <div className="pointer-events-auto flex items-center gap-1 zelbet-panel-soft p-1 rounded-xl shrink-0 max-w-full">
          {!showTouchControls && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-recover-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                onRecover();
              }}
              aria-label="Wróć na tor"
              title={`Wróć na tor (${usePad ? gp.recover : formatKeyCode(keys.recover)}) · +5s kary w wyścigu`}
              className="flex items-center gap-1.5 px-2 md:px-2.5 py-1.5 rounded-lg bg-[#2a1d11] hover:bg-[#3d2914] border border-[#f59e0b]/45 text-[10.5px] md:text-[11px] font-display font-bold uppercase text-[#fbbf24] cursor-pointer transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline-flex items-center gap-1">
                <span>Wróć<span className="hidden 2xl:inline"> na tor</span></span>
                {usePad ? (
                  <span className="hidden 2xl:inline-flex"><ControllerGlyph label={gp.recover} brand={padBrand} /></span>
                ) : (
                  <span className="hidden 2xl:inline">[{formatKeyCode(keys.recover)}]</span>
                )}
              </span>
            </button>
          )}

          {isDriftEvent && mode !== 'drift_tutorial' && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onFinishDrift();
              }}
              aria-label="Zakończ i odbierz kasę za drift"
              className="flex items-center gap-1 px-2 sm:px-3 py-1.5 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#0b0e14] font-display font-bold text-[10px] sm:text-xs uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap"
            >
              <Flag className="w-3.5 h-3.5 shrink-0" />
              <span className={showTouchControls ? 'hidden sm:inline' : 'inline-flex items-center gap-1'}>
                Odbierz Kasę
                {!showTouchControls && (
                  usePad ? (
                    <span className="hidden xl:inline-flex"><ControllerGlyph label={gp.finishDrift} brand={padBrand} /></span>
                  ) : (
                    <span className="hidden xl:inline"> [F]</span>
                  )
                )}
              </span>
            </button>
          )}

          {mode === 'training' && hasSavedGhost && onToggleGhost && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-ghost-toggle"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleGhost();
              }}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                ghostVisible
                  ? 'bg-[#122620] hover:bg-[#19332b] border border-[#22c55e]/45 text-[#86efac]'
                  : 'bg-[#161c27] hover:bg-[#222b3b] text-[#94a3b8]'
              }`}
              title="Pokaż lub ukryj Ducha najlepszego przejazdu"
            >
              Duch: {ghostVisible ? 'WŁ.' : 'WYŁ.'}
            </button>
          )}

          {onEnterPhotoMode && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-photo-mode-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                onEnterPhotoMode();
              }}
              className="px-2 py-1.5 rounded-lg bg-[#121721] hover:bg-[#1c2332] text-[11px] font-semibold text-[#e2e8f0] cursor-pointer whitespace-nowrap transition-colors"
              title="Tryb fotograficzny [O]"
            >
              Foto<span className="hidden 2xl:inline"> [O]</span>
            </button>
          )}

          {(mode === 'training' || mode === 'drift_tutorial') && onExitTrainingOrDrill && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onExitTrainingOrDrill();
              }}
              className="px-2 md:px-2.5 py-1.5 rounded-lg bg-[#161c27] hover:bg-[#222b3b] text-[11px] md:text-xs font-semibold text-[#e2e8f0] cursor-pointer whitespace-nowrap"
            >
              Menu
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            aria-label="Zmień kamerę"
            title={`Zmień kamerę [${usePad ? gp.camera : formatKeyCode(keys.camera)}]`}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#121721] hover:bg-[#1c2332] text-[11px] font-semibold text-[#e2e8f0] cursor-pointer transition-colors whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5 text-[#f59e0b] shrink-0" />
            <span className={showTouchControls ? 'hidden lg:inline' : 'hidden xl:inline-flex items-center gap-1'}>
              {CAMERA_LABELS[telemetry.cameraMode]}
              {!showTouchControls && (
                usePad ? (
                  <ControllerGlyph label={gp.camera} brand={padBrand} />
                ) : (
                  ` [${formatKeyCode(keys.camera)}]`
                )
              )}
            </span>
          </button>

          {!telemetry.isElectric && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleTransmission();
              }}
              aria-label="Przełącz skrzynię biegów"
              title={`Skrzynia biegów [${usePad ? gp.transmission : formatKeyCode(keys.transmission)}]`}
              className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#121721] hover:bg-[#1c2332] text-[11px] font-semibold text-[#e2e8f0] cursor-pointer transition-colors whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
              <span className={showTouchControls ? 'hidden sm:inline' : 'hidden lg:inline-flex items-center gap-1'}>
                {transmissionMode === 'manual' ? 'Manual' : 'Automat'}
                {!showTouchControls && (
                  usePad ? (
                    <span className="hidden xl:inline-flex"><ControllerGlyph label={gp.transmission} brand={padBrand} /></span>
                  ) : (
                    <span className="hidden xl:inline"> [{formatKeyCode(keys.transmission)}]</span>
                  )
                )}
              </span>
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Włącz dźwięk' : 'Wycisz dźwięk'}
            className="p-1.5 rounded-lg bg-[#121721] hover:bg-[#1c2332] text-[#e2e8f0] cursor-pointer transition-colors"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#ef4444]" /> : <Volume2 className="w-4 h-4 text-[#f59e0b]" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTogglePause();
            }}
            aria-label="Pauza"
            className="p-1.5 rounded-lg bg-[#121721] hover:bg-[#1c2332] text-[#e2e8f0] cursor-pointer transition-colors"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* PRE-RACE AERIAL CUTSCENE SCOREBOARD */}
      {(telemetry.introCutsceneSec ?? 0) > 0 && (telemetry.introGridEntries?.length ?? 0) > 0 && (
        <div
          data-testid="prerace-grid-scoreboard"
          className="fixed inset-x-0 bottom-5 sm:bottom-8 z-30 flex justify-center px-3 pointer-events-auto"
        >
          <div className="w-full max-w-2xl zelbet-panel border-[#f59e0b]/55 rounded-2xl overflow-hidden">
            <div className="zelbet-hazard-bar h-1 w-full" />
            <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/10">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#f59e0b]">
                  {telemetry.isBossDuel ? 'POJEDYNEK 1v1 · LISTA STARTOWA' : 'LISTA STARTOWA · STAWKA WYŚCIGU'}
                </div>
                <div className="font-display text-lg font-bold text-white leading-tight">
                  {track.name}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {typeof telemetry.ratingPayoutMult === 'number' && mode === 'campaign' && (
                  <span
                    className={`px-2.5 py-1 rounded-lg font-mono-tech text-[11px] font-bold border ${
                      telemetry.ratingPayoutMult < 0.99
                        ? 'bg-[#3b1d1d] border-[#ef4444]/60 text-[#fca5a5]'
                        : telemetry.ratingPayoutMult > 1.01
                          ? 'bg-[#122a1c] border-[#22c55e]/60 text-[#86efac]'
                          : 'bg-[#1a202c] border-white/15 text-[#e2e8f0]'
                    }`}
                  >
                    {telemetry.ratingPayoutMult < 0.99
                      ? `-${Math.round((1 - telemetry.ratingPayoutMult) * 100)}% PLN (Przewaga)`
                      : telemetry.ratingPayoutMult > 1.01
                        ? `+${Math.round((telemetry.ratingPayoutMult - 1) * 100)}% BONUS PLN`
                        : 'FAIR · 100% PLN'}
                  </span>
                )}
                <button
                  type="button"
                  data-testid="skip-intro-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSkipIntro?.();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#0b0e14] font-display font-bold text-xs uppercase tracking-wider cursor-pointer zelbet-cta inline-flex items-center gap-1.5"
                >
                  <span>Pomiń</span>
                  {usePad ? (
                    <ControllerGlyph label={gp.confirm} brand={padBrand} />
                  ) : (
                    <span>[{formatKeyCode(keys.handbrake)}]</span>
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-3">
              {telemetry.introGridEntries!.map((entry, idx) => {
                const tier = getRatingTierInfo(entry.rating);
                return (
                  <div
                    key={entry.id}
                    className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border ${
                      entry.isPlayer
                        ? 'bg-[#2a1f10] border-[#f59e0b]'
                        : 'bg-[#12161f]/90 border-white/8'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono-tech text-[10px] font-bold text-[#64748b] w-4 shrink-0">
                        {idx + 1}.
                      </span>
                      <div className="min-w-0">
                        <div className={`text-xs font-bold truncate ${entry.isPlayer ? 'text-[#fbbf24]' : 'text-white'}`}>
                          {entry.name}
                          {entry.isPlayer ? ' (TY)' : ''}
                        </div>
                        <div className="text-[10.5px] text-[#94a3b8] truncate">
                          {entry.carName}
                          {!entry.isPlayer && typeof entry.skillPct === 'number' ? ` · Skill ${entry.skillPct}%` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 flex items-center gap-1.5">
                      <span
                        className="w-5 h-5 rounded inline-flex items-center justify-center text-[10px] font-display font-bold text-[#0b0e14]"
                        style={{
                          backgroundColor: tier.color,
                          boxShadow: tier.code === 'Z' ? '0 0 12px rgba(232,121,249,0.65)' : undefined,
                        }}
                      >
                        {tier.code}
                      </span>
                      <span className="font-mono-tech text-xs font-bold text-white tabular-nums">
                        {entry.rating}
                        <span className="text-[9px] text-[#64748b]">/{MAX_CAR_RATING}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* CENTER OVERLAYS: Warnings, Training Hints, Drift Academy Drill, Boss, Countdown & Drift Combo */}
      {(telemetry.offTrackPenalty ||
        telemetry.cutWarning ||
        telemetry.inWater ||
        telemetry.trainingTurnHint ||
        telemetry.drillState ||
        (telemetry.isBossDuel && telemetry.bossDialogue) ||
        (telemetry.countdownSec > 0 && (telemetry.introCutsceneSec ?? 0) <= 0) ||
        telemetry.currentDriftPoints > 0 ||
        telemetry.lastCallout) && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 pointer-events-none z-20 flex flex-col items-center gap-1.5 w-[90vw] max-w-md ${
            showTouchControls ? 'top-[76px] sm:top-[88px] md:top-[108px]' : 'top-4'
          }`}
        >
          {telemetry.inWater && (
            <div
              data-testid="hud-water-badge"
              className="flex items-center gap-2 bg-[#0c2d48]/95 border border-[#38bdf8] px-4 py-1.5 rounded-lg shadow-lg"
            >
              <Anchor className="w-4 h-4 text-[#7dd3fc] shrink-0" />
              <span className="font-display font-bold text-xs uppercase tracking-wider text-[#bae6fd]">
                NA WODZIE · NAPĘD ŚRUBOWY BARKI 6x6
              </span>
            </div>
          )}

          {telemetry.offTrackPenalty && !telemetry.inWater && (
            <div
              data-testid="hud-offtrack-warning"
              className="flex items-center gap-2 bg-[#451414]/95 border border-[#ef4444] px-4 py-1.5 rounded-lg shadow-lg"
            >
              <AlertTriangle className="w-4 h-4 text-[#f87171] shrink-0" />
              <span className="font-display font-bold text-xs uppercase tracking-wider text-[#fecaca]">
                POZA TOREM · 4 KOŁA POZA LIMITEM
              </span>
            </div>
          )}

          {telemetry.cutWarning && telemetry.cutWarningText && (
            <div
              data-testid="hud-cut-warning"
              className="flex items-center gap-2 bg-[#451d0c]/95 border border-[#fb923c] px-4 py-1.5 rounded-lg shadow-lg"
            >
              <AlertTriangle className="w-4 h-4 text-[#fb923c] shrink-0" />
              <span className="font-display font-bold text-[11px] uppercase tracking-wider text-[#fed7aa]">
                {telemetry.cutWarningText}
              </span>
            </div>
          )}

          {/* Dynamic Upcoming Turn Banner + Suggested Speed */}
          {(mode === 'training' || (telemetry.trainingTurnHint && !isDriftEvent)) &&
            (telemetry.trainingTurnHint || telemetry.ghostDeltaSec !== null || telemetry.sectorSplits) && (
              <div
                data-testid="hud-training-guide"
                className={`flex flex-col items-center gap-1 zelbet-panel-soft px-4 py-2 rounded-xl border-2 ${
                  (telemetry.upcomingTurnUrgency ?? 0) >= 0.72
                    ? 'border-[#ef4444]/90 bg-[#2a1014]/94'
                    : (telemetry.upcomingTurnUrgency ?? 0) >= 0.35
                      ? 'border-[#f59e0b]/85 bg-[#261a0c]/94'
                      : 'border-[#38bdf8]/75'
                }`}
              >
                <div className="flex items-center gap-3">
                  {telemetry.upcomingTurnDir === 'left' ? (
                    <CornerUpLeft
                      className={`w-6 h-6 shrink-0 ${
                        (telemetry.upcomingTurnUrgency ?? 0) >= 0.72
                          ? 'text-[#f87171]'
                          : (telemetry.upcomingTurnUrgency ?? 0) >= 0.35
                            ? 'text-[#fbbf24]'
                            : 'text-[#38bdf8]'
                      }`}
                    />
                  ) : telemetry.upcomingTurnDir === 'right' ? (
                    <CornerUpRight
                      className={`w-6 h-6 shrink-0 ${
                        (telemetry.upcomingTurnUrgency ?? 0) >= 0.72
                          ? 'text-[#f87171]'
                          : (telemetry.upcomingTurnUrgency ?? 0) >= 0.35
                            ? 'text-[#fbbf24]'
                            : 'text-[#38bdf8]'
                      }`}
                    />
                  ) : (
                    <Compass className="w-5 h-5 text-[#38bdf8] shrink-0" />
                  )}
                  <div className="text-xs sm:text-sm font-bold text-[#f1f5f9]">
                    {telemetry.trainingTurnHint || 'Linia wyścigowa'}
                    {telemetry.trainingSuggestedSpeedKmh ? (
                      <span
                        className={`font-mono-tech font-bold ml-1.5 ${
                          (telemetry.upcomingTurnUrgency ?? 0) >= 0.72
                            ? 'text-[#f87171]'
                            : (telemetry.upcomingTurnUrgency ?? 0) >= 0.35
                              ? 'text-[#fbbf24]'
                              : 'text-[#7dd3fc]'
                        }`}
                      >
                        ({telemetry.trainingSuggestedSpeedKmh} km/h)
                      </span>
                    ) : null}
                  </div>
                  {telemetry.ghostDeltaSec !== null && (
                    <span
                      className={`font-mono-tech text-[11px] font-bold tabular-nums ${
                        telemetry.ghostDeltaSec <= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'
                      }`}
                    >
                      DUCH {telemetry.ghostDeltaSec <= 0 ? '' : '+'}
                      {telemetry.ghostDeltaSec.toFixed(2)}s
                    </span>
                  )}
                </div>

                {mode === 'training' && telemetry.sectorSplits && telemetry.sectorSplits.length > 0 && (
                  <div className="flex items-center gap-1.5 text-[9.5px] font-mono-tech" data-testid="hud-sector-splits">
                    {[0, 1, 2, 3].map((sIdx) => {
                      const val = telemetry.sectorSplits?.[sIdx];
                      const gVal = telemetry.ghostSectorSplits?.[sIdx];
                      const delta = val !== null && val !== undefined && gVal !== null && gVal !== undefined ? val - gVal : null;
                      return (
                        <span
                          key={sIdx}
                          className={`px-1.5 py-0.5 rounded bg-[#0c111a]/90 border ${
                            delta === null
                              ? 'border-white/10 text-[#94a3b8]'
                              : delta <= 0
                                ? 'border-[#22c55e]/60 text-[#4ade80]'
                                : 'border-[#ef4444]/60 text-[#f87171]'
                          }`}
                        >
                          S{sIdx + 1}: {val !== null && val !== undefined ? `${val.toFixed(1)}s` : '—'}
                          {delta !== null ? ` (${delta <= 0 ? '' : '+'}${delta.toFixed(1)})` : ''}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

          {telemetry.isBossDuel && telemetry.bossDialogue && (
            <div
              data-testid="hud-boss-banner"
              className="flex items-center gap-2.5 bg-[#0f1218]/95 border border-[#dc2626] px-3.5 py-1.5 rounded-xl shadow-lg max-w-md"
            >
              <BossAvatar
                alt="Edward Gierek"
                className="w-9 h-9 rounded object-cover border border-[#fbbf24]/70 shrink-0"
              />
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-widest text-[#f87171]">
                  BOSS 1v1 · EDWARD GIEREK ({telemetry.position === 1 ? 'PROWADZISZ' : 'GONISZ'})
                </div>
                <div className="text-xs text-[#f1f5f9] truncate">„{telemetry.bossDialogue}”</div>
              </div>
            </div>
          )}

          {telemetry.countdownSec > 0 && (telemetry.introCutsceneSec ?? 0) <= 0 && (
            <div
              data-testid="hud-countdown"
              className="zelbet-panel border-2 border-[#f59e0b] px-7 py-2 rounded-xl text-center"
            >
              <div className="text-[10px] uppercase tracking-[0.2em] text-[#cbd5e1]">PRZYGOTUJ SIĘ</div>
              <div className="font-display text-5xl font-bold text-[#f59e0b] tabular-nums">
                {Math.ceil(telemetry.countdownSec)}
              </div>
            </div>
          )}

          {(telemetry.currentDriftPoints > 0 || telemetry.lastCallout) && (
            <div className="zelbet-panel border-[#f59e0b]/60 px-5 py-2 rounded-xl text-center">
              {telemetry.currentDriftPoints > 0 && (
                <div className="flex items-center justify-center gap-3">
                  <span className="font-display text-3xl font-bold text-[#fbbf24] tabular-nums">
                    +{telemetry.currentDriftPoints.toLocaleString('pl-PL')}
                  </span>
                  <span className="bg-[#f59e0b] text-[#0b0e14] font-display font-bold px-2 py-0.5 rounded text-lg tabular-nums">
                    x{telemetry.activeMultiplier.toFixed(1)}
                  </span>
                  <span className="text-xs font-mono-tech font-bold text-[#4ade80] tabular-nums">
                    ≈ +{Math.round(telemetry.currentDriftPoints * 0.11 * track.rewardMultiplier).toLocaleString('pl-PL')} PLN
                  </span>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 mt-1 text-[11px] font-semibold uppercase tracking-wider">
                {telemetry.driftDurationSec > 0.5 && (
                  <span className="text-[#cbd5e1]">CZAS {telemetry.driftDurationSec.toFixed(1)}s · KĄT {Math.abs(telemetry.slipAngleDeg)}°</span>
                )}
                {telemetry.nearEdgeActive && (
                  <span className="text-[#fb923c]">KRAWĘDŹ +{telemetry.edgeDangerMult.toFixed(1)}x</span>
                )}
                {telemetry.nearObstacleLabel && (
                  <span className="text-[#38bdf8]">BLISKO: {telemetry.nearObstacleLabel} +1.5x</span>
                )}
                {telemetry.lastCallout && (
                  <span className="text-[#4ade80] font-bold">{telemetry.lastCallout}</span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Drift Academy Drill Panel anchored on the left below top inputs so it NEVER overlaps "Wróć na tor" */}
      {mode === 'drift_tutorial' && telemetry.drillState && (
        <div
          data-testid="hud-drift-drill"
          className={`fixed pointer-events-auto z-20 zelbet-panel-soft border-[#38bdf8]/60 rounded-xl px-3 py-2 space-y-1.5 ${
            showTouchControls
              ? 'left-2 top-[154px] w-[min(92vw,300px)]'
              : 'left-3 sm:left-4 top-[132px] md:top-[146px] w-[260px] md:w-[295px]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {telemetry.drillState.completed && <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />}
              <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[#38bdf8] truncate">
                {telemetry.drillState.title}
              </span>
            </div>
            {onResetDrill && (
              <button
                type="button"
                onClick={onResetDrill}
                className="shrink-0 px-2 py-0.5 rounded bg-[#1d2534] hover:bg-[#283348] text-[10px] font-semibold text-white cursor-pointer"
              >
                Powtórz
              </button>
            )}
          </div>
          <p className="text-[10.5px] text-[#cbd5e1] leading-snug">
            {usePad
              ? telemetry.drillState.goalText.replace(/Spacja/g, `${gp.handbrake} (${padBrand === 'playstation' ? 'PS' : 'Xbox'})`)
              : telemetry.drillState.goalText}
          </p>
          <div className="h-1.5 bg-[#1c2330] rounded-full overflow-hidden">
            <div
              className={`h-full transition-all ${telemetry.drillState.completed ? 'bg-[#4ade80]' : 'bg-[#38bdf8]'}`}
              style={{ width: `${telemetry.drillState.progressPct}%` }}
            />
          </div>
          <div className="flex justify-between gap-2 text-[10px]">
            <span className={telemetry.drillState.completed ? 'text-[#4ade80] font-bold truncate' : 'text-[#fbbf24] truncate'}>
              {telemetry.drillState.feedbackText || 'Przygotuj auto na łuk...'}
            </span>
            <span className="font-mono-tech text-white tabular-nums shrink-0">{telemetry.drillState.progressPct}%</span>
          </div>
        </div>
      )}

      {/* BOTTOM PERIMETER CLUSTER: Minimap + Pos/Lap/Time Strip (Bottom-Left) | Gauges (Bottom-Right) */}
      {!showTouchControls && (telemetry.introCutsceneSec ?? 0) <= 0 && (
        <div className="flex items-end justify-between gap-2 md:gap-4 min-w-0">
          <div className="flex items-end gap-2">
            {renderMinimap(true)}
            {renderDesktopRaceStrip()}
          </div>

          {renderGaugeCluster('bottom-desktop')}
        </div>
      )}

      {/* TOUCH CONTROLS */}
      {showTouchControls && (telemetry.introCutsceneSec ?? 0) <= 0 && (
        <MobileControls
          touchInputRef={touchInputRef}
          transmissionMode={transmissionMode}
          nitroPct={telemetry.nitroPct}
          nitroActive={telemetry.nitroActive}
          settings={settings}
          onRecover={onRecover}
        />
      )}
    </div>
  );
};
