import React from 'react';
import {
  AlertTriangle,
  Anchor,
  Camera,
  CheckCircle2,
  Compass,
  Flag,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { GIEREK_BOSS_PORTRAIT, TRACK_CATALOG } from '../game/catalog';
import { CAR_GAUGE_THEMES } from '../game/gaugesConfig';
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
import { MobileControls } from './MobileControls';

interface GaugesHUDProps {
  telemetry: LiveTelemetry;
  trackId: TrackId;
  mode: GameMode;
  muted: boolean;
  transmissionMode: TransmissionMode;
  isMobileDevice: boolean;
  settings: GameSettings;
  touchInputRef: React.MutableRefObject<TouchControlState>;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onCycleCamera: () => void;
  onToggleTransmission: () => void;
  onFinishDrift: () => void;
  onRecover: () => void;
  onResetDrill?: () => void;
  onExitTrainingOrDrill?: () => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  third: '3. Osoba',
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
  touchInputRef,
  onToggleMute,
  onTogglePause,
  onCycleCamera,
  onToggleTransmission,
  onFinishDrift,
  onRecover,
  onResetDrill,
  onExitTrainingOrDrill,
}) => {
  const track = TRACK_CATALOG[trackId];
  const isDriftEvent = track.eventType === 'drift';
  const showTouchControls = isMobileDevice || settings.forceTouchControlsOnHybrid;
  const theme = CAR_GAUGE_THEMES[telemetry.carId] ?? CAR_GAUGE_THEMES.bmw_e39;
  const keys = settings.keyBindings;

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

        <div className={`flex items-end ${mobile ? 'gap-1 sm:gap-1.5' : 'gap-2 sm:gap-3'}`}>
          {theme.featureMode === 'veyron_ps' && !mobile && (
            <div
              className="relative w-28 h-28 rounded-full shadow-2xl flex items-center justify-center border-2"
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

          {/* Tachometer */}
          <div
            className={`relative ${mobile ? 'w-[58px] h-[58px] sm:w-[70px] sm:h-[70px] border-2' : 'w-36 h-36 sm:w-40 sm:h-40 border-[3px]'} rounded-full shadow-2xl flex items-center justify-center`}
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

          {/* Speedometer */}
          <div
            className={`relative ${mobile ? 'w-[58px] h-[58px] sm:w-[70px] sm:h-[70px] border-2' : 'w-36 h-36 sm:w-40 sm:h-40 border-[3px]'} rounded-full shadow-2xl flex items-center justify-center`}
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
              className={`absolute ${mobile ? 'bottom-0.5 px-1.5 py-0' : 'bottom-2.5 px-3 py-0.5'} flex flex-col items-center rounded border border-white/15`}
              style={{ backgroundColor: theme.lcdBg }}
            >
              <div
                className={`font-display ${mobile ? 'text-xs sm:text-sm' : 'text-xl sm:text-2xl'} font-bold leading-none tabular-nums`}
                style={{ color: theme.featureMode === 'gt86_white_tach' ? '#fb923c' : theme.lcdText }}
                data-testid="hud-speed"
              >
                {telemetry.speedKmh}
              </div>
              <div className="text-[7px] uppercase tracking-widest opacity-80" style={{ color: theme.lcdText }}>
                KM/H
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={`fixed inset-0 pointer-events-none select-none z-20 flex flex-col justify-between ${showTouchControls ? 'p-2 sm:p-2.5' : 'p-3.5 sm:p-4'}`}>
      {/* TOP PERIMETER CLUSTER */}
      <div className="flex items-start justify-between gap-1.5 sm:gap-3">
        {/* Top-Left: Minimap + (Mobile Gauges) + Race Telemetry Card */}
        <div className={`flex items-start ${showTouchControls ? 'gap-1.5 sm:gap-2 flex-wrap sm:flex-nowrap' : 'gap-2.5 flex-wrap sm:flex-nowrap'} min-w-0`}>
          <div className={`${showTouchControls ? 'w-[56px] sm:w-[70px]' : 'w-32 sm:w-36'} rounded-xl bg-[#0b0e14]/95 border border-white/14 p-1 sm:p-1.5 shadow-[0_14px_32px_rgba(0,0,0,0.65)] relative flex flex-col gap-1 shrink-0`}>
            <svg viewBox="0 0 112 112" className="w-full aspect-square">
              <defs>
                <pattern id="mm-grid" width="14" height="14" patternUnits="userSpaceOnUse">
                  <path d="M 14 0 L 0 0 0 14" fill="none" stroke="#1b212d" strokeWidth="0.7" />
                </pattern>
              </defs>
              <rect x="0" y="0" width="112" height="112" fill="url(#mm-grid)" rx="5" />
              {mmPath && (
                <>
                  <path d={mmPath} fill="none" stroke="#05070a" strokeWidth="10" strokeLinejoin="round" />
                  <path
                    d={mmPath}
                    fill="none"
                    stroke={track.isElevatedZelbet ? '#d97706' : '#64748b'}
                    strokeWidth="5.6"
                    strokeLinejoin="round"
                  />
                  <path
                    d={mmPath}
                    fill="none"
                    stroke={track.isElevatedZelbet ? '#fde68a' : '#cbd5e1'}
                    strokeWidth="1"
                    strokeDasharray="2 3"
                    strokeLinejoin="round"
                  />
                </>
              )}
              {mmPath && (
                <rect
                  x={startDot.x - 3.2}
                  y={startDot.y - 3.2}
                  width="6.4"
                  height="6.4"
                  fill="#ffffff"
                  stroke="#0f172a"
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
                  stroke="#111316"
                  strokeWidth="0.8"
                />
              ))}
              {rivalDots.map((rd, idx) => (
                <circle
                  key={`riv_${idx}`}
                  cx={rd.x}
                  cy={rd.y}
                  r={rd.isLeader ? '3.6' : '2.8'}
                  fill={rd.isLeader ? '#facc15' : rd.ahead ? '#f87171' : '#38bdf8'}
                  stroke="#0f172a"
                  strokeWidth="0.9"
                />
              ))}
              <g transform={`translate(${playerDot.x}, ${playerDot.y}) rotate(${playerDeg})`}>
                <polygon points="3,0 22,-9 22,9" fill="rgba(245, 158, 11, 0.24)" />
                <polygon
                  points="7,0 -4.5,-4.2 -2.2,0 -4.5,4.2"
                  fill="#f59e0b"
                  stroke="#ffffff"
                  strokeWidth="1.1"
                  strokeLinejoin="round"
                />
              </g>
            </svg>
            {!showTouchControls && (
              <div className="flex items-center justify-between px-1 text-[8.5px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]" /> Ty
                </span>
                {isDriftEvent ? (
                  <span className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rotate-45 bg-[#fb923c]" /> Przeszkody
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#facc15]" /> Lider
                    <span className="w-1.5 h-1.5 rounded-full bg-[#f87171] ml-0.5" /> Rywal
                  </span>
                )}
              </div>
            )}
          </div>

          {showTouchControls && renderGaugeCluster('top-mobile')}

          {/* Primary Telemetry Card */}
          <div className={`bg-[#0b0e14]/94 border border-white/14 rounded-xl overflow-hidden shadow-[0_14px_32px_rgba(0,0,0,0.65)] ${showTouchControls ? 'w-[244px] sm:w-auto sm:min-w-[175px] sm:max-w-[240px]' : 'min-w-[250px]'}`}>
            <div className={`${showTouchControls ? 'px-2.5 py-1' : 'px-4 py-1.5'} bg-[#121620] border-b border-white/8 flex items-center justify-between gap-2`}>
              <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.12em] text-[#e2e8f0] truncate max-w-[160px]">
                {track.name}
              </span>
              <span className="text-[9px] font-display font-bold uppercase tracking-wider text-[#f59e0b] shrink-0">
                {modeBadgeLabel}
              </span>
            </div>
            <div className={showTouchControls ? 'px-2 py-1.5' : 'px-4 py-2.5'}>
              <div className={`${showTouchControls ? 'hidden sm:flex' : 'flex'} items-center justify-between text-[10px] text-[#94a3b8] mb-1.5`}>
                <span className="truncate max-w-[175px]">
                  {telemetry.installedEngineName} · <strong className="text-[#cbd5e1]">{telemetry.horsepower} KM</strong>
                </span>
                {telemetry.brokenBarriersCount > 0 && (
                  <span className="font-mono-tech text-[#fb923c]">Bariery: {telemetry.brokenBarriersCount}</span>
                )}
              </div>
              {isDriftEvent ? (
                <div className="flex items-baseline gap-3 sm:gap-5">
                  <div>
                    <div className="text-[8.5px] uppercase tracking-widest text-[#94a3b8]">PKT DRIFT</div>
                    <div className={`font-display ${showTouchControls ? 'text-lg sm:text-xl' : 'text-2xl'} font-bold text-white tabular-nums leading-tight`} data-testid="hud-drift-total">
                      {telemetry.totalDriftPoints.toLocaleString('pl-PL')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[8.5px] uppercase tracking-widest text-[#94a3b8]">CZAS</div>
                    <div className="font-mono-tech text-xs sm:text-sm font-bold text-[#e2e8f0] tabular-nums" data-testid="hud-timer">
                      {formatTime(telemetry.adjustedTimeSec)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 divide-x divide-white/10 text-left">
                  <div className={showTouchControls ? 'pr-1.5' : 'pr-2.5'}>
                    <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-[#94a3b8]">
                      {showTouchControls ? 'POZ' : 'POZYCJA'}
                    </div>
                    <div className={`font-display ${showTouchControls ? 'text-base sm:text-xl' : 'text-2xl'} font-bold text-[#f59e0b] tabular-nums leading-tight`} data-testid="hud-position">
                      {telemetry.position}
                      <span className="text-[10px] sm:text-xs text-[#64748b]">/{telemetry.totalRacers}</span>
                    </div>
                  </div>
                  <div className={showTouchControls ? 'px-1.5' : 'px-2.5'}>
                    <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-[#94a3b8]">
                      {showTouchControls ? 'OKR' : 'OKRĄŻENIE'}
                    </div>
                    <div className={`font-display ${showTouchControls ? 'text-base sm:text-xl' : 'text-2xl'} font-bold text-white tabular-nums leading-tight`}>
                      {telemetry.lap}
                      <span className="text-[10px] sm:text-xs text-[#64748b]">/{telemetry.totalLaps}</span>
                    </div>
                  </div>
                  <div className={showTouchControls ? 'pl-1.5' : 'pl-2.5'}>
                    <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-[#94a3b8]">
                      CZAS{telemetry.penaltySec > 0 ? ' (Z KARĄ)' : ''}
                    </div>
                    <div className={`font-mono-tech ${showTouchControls ? 'text-[11px] sm:text-xs' : 'text-sm'} font-bold text-[#e2e8f0] tabular-nums leading-tight mt-0.5`} data-testid="hud-timer">
                      {formatTime(telemetry.adjustedTimeSec)}
                    </div>
                    {telemetry.penaltySec > 0 ? (
                      <div className="text-[8.5px] font-mono-tech font-bold text-[#f87171] tabular-nums" data-testid="hud-penalty-badge">
                        KARA +{telemetry.penaltySec}s ({telemetry.recoveryCount}x)
                      </div>
                    ) : telemetry.bestLapSec !== null ? (
                      <div className="text-[8.5px] font-mono-tech text-[#4ade80] tabular-nums">
                        BL {formatTime(telemetry.bestLapSec)}
                      </div>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Top-Right: Command Bar with Recover, Finish Drift / Exit, Camera, Transmission, Mute, Pause */}
        <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 bg-[#0b0e14]/92 border border-white/12 p-1 sm:p-1.5 rounded-xl shadow-[0_14px_32px_rgba(0,0,0,0.6)] shrink-0">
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
              title={`Wróć na tor (${formatKeyCode(keys.recover)}) · +5s kary w wyścigu`}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2a1d11] hover:bg-[#3d2914] border border-[#f59e0b]/45 text-xs font-display font-bold uppercase text-[#fbbf24] cursor-pointer transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Wróć na tor [{formatKeyCode(keys.recover)}]</span>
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
              <span className={showTouchControls ? 'hidden sm:inline' : ''}>
                Odbierz Kasę{!showTouchControls && ' [F]'}
              </span>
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
              className="px-2.5 py-1.5 rounded-lg bg-[#1c2331] hover:bg-[#263042] text-xs font-semibold text-[#e2e8f0] cursor-pointer whitespace-nowrap"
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
            title={`Zmień kamerę [${formatKeyCode(keys.camera)}]`}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#141923] hover:bg-[#1e2533] text-xs font-semibold text-[#e2e8f0] cursor-pointer transition-colors whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5 text-[#f59e0b] shrink-0" />
            <span className={showTouchControls ? 'hidden lg:inline' : 'hidden sm:inline'}>
              {CAMERA_LABELS[telemetry.cameraMode]}{!showTouchControls && ` [${formatKeyCode(keys.camera)}]`}
            </span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleTransmission();
            }}
            aria-label="Przełącz skrzynię biegów"
            title={`Skrzynia biegów [${formatKeyCode(keys.transmission)}]`}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#141923] hover:bg-[#1e2533] text-xs font-semibold text-[#e2e8f0] cursor-pointer transition-colors whitespace-nowrap"
          >
            <Wrench className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
            <span className={showTouchControls ? 'hidden sm:inline' : ''}>
              {showTouchControls
                ? transmissionMode === 'manual' ? 'Manual' : 'Automat'
                : `${transmissionMode === 'manual' ? 'Manual+Sprzęgło' : 'Automat'} [${formatKeyCode(keys.transmission)}]`}
            </span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Włącz dźwięk' : 'Wycisz dźwięk'}
            className="p-1.5 rounded-lg bg-[#141923] hover:bg-[#1e2533] text-[#e2e8f0] cursor-pointer transition-colors"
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
            className="p-1.5 rounded-lg bg-[#141923] hover:bg-[#1e2533] text-[#e2e8f0] cursor-pointer transition-colors"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* CENTER OVERLAYS: Warnings, Training Hints, Drift Academy Drill, Boss, Countdown & Drift Combo */}
      {(telemetry.offTrackPenalty ||
        telemetry.cutWarning ||
        telemetry.inWater ||
        telemetry.trainingTurnHint ||
        telemetry.drillState ||
        (telemetry.isBossDuel && telemetry.bossDialogue) ||
        telemetry.countdownSec > 0 ||
        telemetry.currentDriftPoints > 0 ||
        telemetry.lastCallout) && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 pointer-events-none z-20 flex flex-col items-center gap-1.5 w-[90vw] max-w-md ${
            showTouchControls ? 'top-[76px] sm:top-[88px] md:top-[108px]' : 'top-[104px] sm:top-4'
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

          {/* Training Turn Hint & Ghost Delta */}
          {mode === 'training' && (telemetry.trainingTurnHint || telemetry.ghostDeltaSec !== null) && (
            <div
              data-testid="hud-training-guide"
              className="flex items-center gap-3 bg-[#0f172a]/94 border border-[#38bdf8]/65 px-4 py-1.5 rounded-xl shadow-lg"
            >
              <Compass className="w-4 h-4 text-[#38bdf8] shrink-0" />
              <div className="text-xs font-semibold text-[#e2e8f0]">
                {telemetry.trainingTurnHint || 'Linia wyścigowa'}
                {telemetry.trainingSuggestedSpeedKmh ? (
                  <span className="text-[#f59e0b] font-mono-tech ml-2">
                    ({telemetry.trainingSuggestedSpeedKmh} km/h)
                  </span>
                ) : null}
              </div>
              {telemetry.ghostDeltaSec !== null && (
                <span
                  className={`font-mono-tech text-xs font-bold tabular-nums ${
                    telemetry.ghostDeltaSec <= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'
                  }`}
                >
                  DUCH {telemetry.ghostDeltaSec <= 0 ? '' : '+'}
                  {telemetry.ghostDeltaSec.toFixed(2)}s
                </span>
              )}
            </div>
          )}

          {/* Drift Academy Drill Panel */}
          {mode === 'drift_tutorial' && telemetry.drillState && (
            <div
              data-testid="hud-drift-drill"
              className="pointer-events-auto w-full bg-[#0b0e14]/92 border border-[#38bdf8]/65 rounded-xl px-3 py-1.5 sm:p-3 shadow-xl space-y-1 sm:space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {telemetry.drillState.completed && <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#4ade80] shrink-0" />}
                  <span className="font-display text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#38bdf8] truncate">
                    {telemetry.drillState.title}
                  </span>
                </div>
                {onResetDrill && (
                  <button
                    type="button"
                    onClick={onResetDrill}
                    className="shrink-0 px-2 py-0.5 rounded bg-[#1d2534] hover:bg-[#283348] text-[10px] font-semibold text-white cursor-pointer"
                  >
                    Powtórz ćwiczenie
                  </button>
                )}
              </div>
              <p className="text-[10px] sm:text-[11px] text-[#cbd5e1] leading-snug line-clamp-1 sm:line-clamp-none">
                {telemetry.drillState.goalText}
              </p>
              <div className="h-1.5 sm:h-2 bg-[#1c2330] rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all ${telemetry.drillState.completed ? 'bg-[#4ade80]' : 'bg-[#38bdf8]'}`}
                  style={{ width: `${telemetry.drillState.progressPct}%` }}
                />
              </div>
              <div className="flex justify-between text-[10px] sm:text-[10.5px]">
                <span className={telemetry.drillState.completed ? 'text-[#4ade80] font-bold' : 'text-[#fbbf24]'}>
                  {telemetry.drillState.feedbackText || 'Przygotuj auto na łuk...'}
                </span>
                <span className="font-mono-tech text-white tabular-nums">{telemetry.drillState.progressPct}%</span>
              </div>
            </div>
          )}

          {telemetry.isBossDuel && telemetry.bossDialogue && (
            <div
              data-testid="hud-boss-banner"
              className="flex items-center gap-2.5 bg-[#0f1218]/95 border border-[#dc2626] px-3.5 py-1.5 rounded-xl shadow-lg max-w-md"
            >
              <img
                src={GIEREK_BOSS_PORTRAIT}
                alt="Edward Gierek"
                className="w-9 h-9 rounded object-cover object-top grayscale border border-[#fbbf24]/70 shrink-0"
              />
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-widest text-[#f87171]">
                  BOSS 1v1 · EDWARD GIEREK ({telemetry.position === 1 ? 'PROWADZISZ' : 'GONISZ'})
                </div>
                <div className="text-xs text-[#f1f5f9] truncate">„{telemetry.bossDialogue}”</div>
              </div>
            </div>
          )}

          {telemetry.countdownSec > 0 && (
            <div
              data-testid="hud-countdown"
              className="bg-[#0b0e14]/95 border-2 border-[#f59e0b] px-7 py-2 rounded-xl shadow-2xl text-center"
            >
              <div className="text-[10px] uppercase tracking-[0.2em] text-[#cbd5e1]">PRZYGOTUJ SIĘ</div>
              <div className="font-display text-5xl font-bold text-[#f59e0b] tabular-nums">
                {Math.ceil(telemetry.countdownSec)}
              </div>
            </div>
          )}

          {(telemetry.currentDriftPoints > 0 || telemetry.lastCallout) && (
            <div className="bg-[#0b0e14]/94 border border-[#f59e0b]/65 px-5 py-2 rounded-xl text-center shadow-xl">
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

      {/* BOTTOM PERIMETER CLUSTER */}
      {!showTouchControls && (
        <div className="flex items-end justify-between gap-4">
          <div className="bg-[#0b0e14]/94 border border-white/14 rounded-xl px-4 py-3 shadow-[0_14px_32px_rgba(0,0,0,0.65)] flex items-center gap-4">
            <div className="hidden sm:flex flex-col items-center shrink-0">
              <svg viewBox="0 0 48 48" className="w-12 h-12">
                <circle cx="24" cy="24" r="21" fill="#111620" stroke="#2d3546" strokeWidth="1.5" />
                <circle cx="24" cy="24" r="11" fill="none" stroke="#1e2533" strokeWidth="1" strokeDasharray="2 2" />
                <line x1="24" y1="3" x2="24" y2="45" stroke="#1e2533" strokeWidth="1" />
                <line x1="3" y1="24" x2="45" y2="24" stroke="#1e2533" strokeWidth="1" />
                <circle cx={gDotX} cy={gDotY} r="3.4" fill={theme.accentColor} stroke="#ffffff" strokeWidth="0.9" />
              </svg>
              <div className="text-[8.5px] font-mono-tech text-[#94a3b8] mt-0.5 tabular-nums">
                {Math.abs(telemetry.latG).toFixed(1)}G · {Math.abs(telemetry.slipAngleDeg)}°
              </div>
            </div>

            <div className="space-y-2 min-w-[235px]">
              <div className="flex items-center gap-3">
                <div className="flex items-end gap-1.5 h-8 px-1.5 py-1 bg-[#121620] rounded border border-white/8">
                  <div className="w-2 h-full bg-[#1f2532] rounded-xs overflow-hidden flex items-end" title="Gaz">
                    <div className="w-full bg-[#22c55e] transition-all duration-75" style={{ height: `${telemetry.throttleInput * 100}%` }} />
                  </div>
                  <div className="w-2 h-full bg-[#1f2532] rounded-xs overflow-hidden flex items-end" title="Hamulec">
                    <div className="w-full bg-[#ef4444] transition-all duration-75" style={{ height: `${telemetry.brakeInput * 100}%` }} />
                  </div>
                  <div className="w-2 h-full bg-[#1f2532] rounded-xs overflow-hidden flex items-end" title="Ręczny">
                    <div className="w-full bg-[#f59e0b] transition-all duration-75" style={{ height: telemetry.handbrakeActive ? '100%' : '0%' }} />
                  </div>
                </div>

                <div className="flex-1 min-w-[100px]">
                  <div className="flex justify-between text-[9.5px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                    <span>NITRO [{formatKeyCode(keys.nitro)}]</span>
                    <span className="text-[#38bdf8] tabular-nums">{telemetry.nitroPct}%</span>
                  </div>
                  <div className="h-1.5 bg-[#1b212e] rounded-sm overflow-hidden mt-1">
                    <div className="h-full bg-[#38bdf8] transition-all duration-75" style={{ width: `${telemetry.nitroPct}%` }} />
                  </div>
                </div>

                <div className="w-20">
                  <div className="flex justify-between text-[9.5px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                    <span>TURBO</span>
                    <span className="text-[#f59e0b] tabular-nums">{telemetry.turboBoostBar.toFixed(1)}b</span>
                  </div>
                  <div className="h-1.5 bg-[#1b212e] rounded-sm overflow-hidden mt-1">
                    <div
                      className="h-full bg-[#f59e0b] transition-all duration-75"
                      style={{ width: `${Math.min(100, (telemetry.turboBoostBar / 1.8) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="text-[10.5px] text-[#94a3b8] tracking-wide flex flex-wrap items-center gap-x-2">
                <span><strong className="text-[#e2e8f0]">{formatKeyCode(keys.throttle)}/{formatKeyCode(keys.steerLeft)}/{formatKeyCode(keys.brake)}/{formatKeyCode(keys.steerRight)}</strong> Jazda</span>
                <span>·</span>
                <span><strong className="text-[#e2e8f0]">{formatKeyCode(keys.handbrake)}</strong> Ręczny</span>
                <span>·</span>
                <span><strong className="text-[#e2e8f0]">{formatKeyCode(keys.recover)}</strong> Wróć (+5s)</span>
                {transmissionMode === 'manual' && (
                  <>
                    <span>·</span>
                    <span><strong className="text-[#f59e0b]">{formatKeyCode(keys.shiftUp)}/{formatKeyCode(keys.shiftDown)}</strong> Biegi</span>
                    <span>·</span>
                    <span className={telemetry.clutchPressed ? 'text-[#ef4444] font-bold' : ''}>
                      <strong className="text-[#f59e0b]">{formatKeyCode(keys.clutch)}</strong> Sprzęgło
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {renderGaugeCluster('bottom-desktop')}
        </div>
      )}

      {/* TOUCH CONTROLS */}
      {showTouchControls && (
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
