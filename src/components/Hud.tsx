import React, { useEffect, useRef } from 'react';
import {
  Briefcase,
  Car,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Compass,
  Eye,
  Globe,
  Pause,
  RotateCcw,
  Shield,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { CITY_PRESETS, formatAltitude, formatCoord } from '../world/geo.ts';
import type {
  AppMode,
  ClassicHudSnapshot,
  EarthHudSnapshot,
  ShellState,
  TimeOfDay,
} from '../world/types.ts';

const TIME_OPTIONS: ReadonlyArray<{ id: TimeOfDay; label: string }> = [
  { id: 'pagi', label: 'Pagi' },
  { id: 'siang', label: 'Siang' },
  { id: 'sore', label: 'Sore' },
  { id: 'malam', label: 'Malam' },
];

const HP_PIPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export interface HudProps {
  mode: AppMode;
  shellState: ShellState;
  earth: EarthHudSnapshot;
  classic: ClassicHudSnapshot;
  muted: boolean;
  dockCollapsed: boolean;
  contextLost: boolean;
  onBindMinimaps: (globe: HTMLCanvasElement | null, radar: HTMLCanvasElement | null) => void;
  onStartEarth: () => void;
  onStartClassic: () => void;
  onTogglePause: () => void;
  onReturnToTitle: () => void;
  onToggleMute: () => void;
  onToggleDock: () => void;
  onSelectCity: (index: number) => void;
  onNextCity: () => void;
  onGoToBeach: () => void;
  onToggleDriving: () => void;
  onSetTimeOfDay: (tod: TimeOfDay) => void;
  onSwitchMode: (next: AppMode) => void;
  onEarthHold: (key: 'forward' | 'up' | 'down', active: boolean) => void;
  onClassicRestart: () => void;
  onClassicTogglePeaceful: () => void;
  onClassicCycleJob: () => void;
  onClassicToggleCar: () => void;
  onClassicToggleSpace: () => void;
  onClassicFire: (active: boolean) => void;
  onClassicGrenade: () => void;
  onClassicJump: () => void;
  onClassicHoldForward: (active: boolean) => void;
  onOpenStreetView?: () => void;
}

function blurClick(handler: () => void) {
  return (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    handler();
  };
}

function CrestMark() {
  return (
    <svg
      viewBox="0 0 48 48"
      className="h-11 w-11 shrink-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
      aria-hidden="true"
    >
      <circle cx="24" cy="24" r="21" fill="#141921" fillOpacity="0.82" stroke="#e89b4c" strokeWidth="1.6" />
      <path d="M9 31.5 C16 28.5, 32 28.5, 39 31.5" fill="none" stroke="#e89b4c" strokeWidth="1.3" strokeOpacity="0.65" />
      <path d="M13 30 L13 22 L19 17 L25 22 L25 30 Z" fill="#d97236" />
      <path d="M11.5 22.8 L19 15.8 L26.5 22.8" fill="none" stroke="#f7e7cf" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="27" y="13.5" width="7.5" height="16.5" rx="0.8" fill="#f3efe6" />
      <rect x="29" y="16" width="1.6" height="1.8" fill="#141921" />
      <rect x="31.5" y="16" width="1.6" height="1.8" fill="#141921" />
      <rect x="29" y="19.5" width="1.6" height="1.8" fill="#141921" />
      <rect x="31.5" y="19.5" width="1.6" height="1.8" fill="#141921" />
      <rect x="29" y="23" width="1.6" height="1.8" fill="#141921" />
      <rect x="31.5" y="23" width="1.6" height="1.8" fill="#141921" />
      <rect x="17.4" y="24.6" width="3.2" height="5.4" fill="#141921" />
    </svg>
  );
}

function Crosshair() {
  return (
    <div className="pointer-events-none fixed left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2">
      <svg viewBox="0 0 24 24" className="h-6 w-6 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]" aria-hidden="true">
        <line x1="12" y1="3" x2="12" y2="8.5" stroke="#f7f3ea" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="12" y1="15.5" x2="12" y2="21" stroke="#f7f3ea" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="3" y1="12" x2="8.5" y2="12" stroke="#f7f3ea" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="15.5" y1="12" x2="21" y2="12" stroke="#f7f3ea" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="12" cy="12" r="1.2" fill="#e89b4c" />
      </svg>
    </div>
  );
}

export function Hud({
  mode,
  shellState,
  earth,
  classic,
  muted,
  dockCollapsed,
  contextLost,
  onBindMinimaps,
  onStartEarth,
  onStartClassic,
  onTogglePause,
  onReturnToTitle,
  onToggleMute,
  onToggleDock,
  onSelectCity,
  onNextCity,
  onGoToBeach,
  onToggleDriving,
  onSetTimeOfDay,
  onSwitchMode,
  onEarthHold,
  onClassicRestart,
  onClassicTogglePeaceful,
  onClassicCycleJob,
  onClassicToggleCar,
  onClassicToggleSpace,
  onClassicFire,
  onClassicGrenade,
  onClassicJump,
  onClassicHoldForward,
  onOpenStreetView,
}: HudProps) {
  const globeRef = useRef<HTMLCanvasElement | null>(null);
  const radarRef = useRef<HTMLCanvasElement | null>(null);

  const showEarthPlaying = mode === 'earth' && shellState === 'playing';
  const showClassicPlaying = mode === 'classic' && shellState === 'playing';

  useEffect(() => {
    if (showEarthPlaying) {
      onBindMinimaps(globeRef.current, radarRef.current);
    } else {
      onBindMinimaps(null, null);
    }
  }, [showEarthPlaying, onBindMinimaps]);

  const activeCityIndex = Math.max(
    0,
    CITY_PRESETS.findIndex((c) => c.id === earth.cityId),
  );

  const hpRatio = classic.maxHp > 0 ? classic.hp / classic.maxHp : 0;
  const filledPips = Math.ceil(hpRatio * HP_PIPS.length);
  const hpColorClass =
    hpRatio > 0.55 ? 'bg-[#63c178]' : hpRatio > 0.28 ? 'bg-[#e8a44c]' : 'bg-[#e0564a]';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden text-[#f3efe6]">
      {/* TITLE SCREEN — asymmetric lower-left lockup keeping center live 3D city clear */}
      {shellState === 'title' && (
        <>
          <div className="title-scrim pointer-events-none absolute inset-0" />
          <div className="pointer-events-auto absolute bottom-14 left-5 right-5 max-w-md sm:bottom-16 sm:left-10 sm:right-auto">
            <div className="flex items-center gap-3.5">
              <CrestMark />
              <div>
                <p className="hud-text-shadow text-[11px] font-semibold uppercase tracking-[0.22em] text-[#e8b474]">
                  Bumi Ukuran Asli
                </p>
                <h1 className="hud-title-shadow text-4xl font-extrabold leading-none tracking-tight text-[#faf6ee] sm:text-6xl">
                  Kota Abu
                </h1>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                data-start="true"
                onClick={blurClick(onStartEarth)}
                className="rounded-md bg-[#e89b4c] px-5 py-2.5 text-sm font-bold tracking-wide text-[#17110b] shadow-[0_6px_18px_rgba(0,0,0,0.45)] transition-colors hover:bg-[#f1aa60] active:bg-[#d6883a]"
              >
                Mulai Jelajah
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onStartClassic)}
                className="hud-surface rounded-md px-4 py-2.5 text-sm font-semibold text-[#f3efe6] transition-colors hover:bg-[#232a35]"
              >
                Game Lama
              </button>
            </div>
          </div>

          <p className="hud-text-shadow pointer-events-none absolute bottom-4 left-5 right-5 text-[11px] font-medium tracking-wide text-[#e8e1d5]/85 sm:left-10 sm:right-auto">
            WASD Gerak · Seret Lihat · Spasi/C Naik/Turun · E Mobil · T Waktu · H Menu
          </p>
        </>
      )}

      {/* EARTH EXPLORER PLAYING HUD */}
      {showEarthPlaying && (
        <>
          {/* Top-left unboxed location & telemetry */}
          <div className="hud-safe-top pointer-events-none absolute left-4 max-w-[58vw] sm:left-5 sm:max-w-sm">
            <div className="hud-text-shadow truncate text-lg font-bold leading-tight text-[#faf6ee] sm:text-xl">
              {earth.cityName}
            </div>
            <div className="hud-text-shadow truncate text-xs font-medium text-[#e6dfd2]/88">
              {earth.regionName}
            </div>
            <div className="hud-text-shadow mt-1 font-mono text-[11px] tabular-nums text-[#f3ede2]/92 sm:text-xs">
              <span>{formatAltitude(earth.altitude)}</span>
              <span className="mx-1.5 text-[#e89b4c]">·</span>
              <span>
                {formatCoord(earth.lat, 'U', 'S')} {formatCoord(earth.lon, 'T', 'B')}
              </span>
              {earth.driving && (
                <>
                  <span className="mx-1.5 text-[#e89b4c]">·</span>
                  <span>{Math.round(earth.speedKmh)} km/j</span>
                </>
              )}
            </div>
          </div>

          {/* Top-right minimaps & compact utility icons */}
          <div className="hud-safe-top pointer-events-none absolute right-4 flex items-start gap-2 sm:right-5 sm:gap-2.5">
            <div className="flex items-center gap-2">
              <canvas
                ref={globeRef}
                width={96}
                height={96}
                aria-label="Peta bola dunia"
                className="h-[64px] w-[64px] rounded-full border border-[#f3efe6]/22 bg-[#0b121b]/85 shadow-[0_6px_18px_rgba(0,0,0,0.45)] sm:h-[84px] sm:w-[84px]"
              />
              <canvas
                ref={radarRef}
                width={96}
                height={96}
                aria-label="Radar sekitar"
                className="hidden h-[84px] w-[84px] rounded-full border border-[#f3efe6]/22 bg-[#0d141c]/85 shadow-[0_6px_18px_rgba(0,0,0,0.45)] sm:block"
              />
            </div>
            <div className="pointer-events-auto flex flex-col gap-1.5">
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onToggleMute)}
                aria-label={muted ? 'Aktifkan suara' : 'Bisukan suara'}
                title={muted ? 'Aktifkan suara' : 'Bisukan suara'}
                className="hud-surface flex h-8 w-8 items-center justify-center rounded-md text-[#f3efe6] transition-colors hover:bg-[#232a35]"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onTogglePause)}
                aria-label="Jeda"
                title="Jeda (Esc)"
                className="hud-surface flex h-8 w-8 items-center justify-center rounded-md text-[#f3efe6] transition-colors hover:bg-[#232a35]"
              >
                <Pause className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Floating status toast */}
          {earth.statusMessage && (
            <div className="hud-surface pointer-events-none absolute left-1/2 top-24 max-w-[86vw] -translate-x-1/2 truncate rounded-md px-3 py-1.5 text-xs font-medium text-[#faf6ee] sm:top-5">
              {earth.statusMessage}
            </div>
          )}

          {/* Touch hold controls on coarse pointers */}
          <div className="touch-only pointer-events-none absolute bottom-32 left-4 right-4 items-end justify-between">
            <button
              type="button"
              tabIndex={-1}
              onPointerDown={() => onEarthHold('forward', true)}
              onPointerUp={() => onEarthHold('forward', false)}
              onPointerCancel={() => onEarthHold('forward', false)}
              onPointerLeave={() => onEarthHold('forward', false)}
              className="hud-surface pointer-events-auto flex h-12 w-16 items-center justify-center rounded-lg text-xs font-bold uppercase tracking-wide text-[#faf6ee] active:bg-[#e89b4c] active:text-[#17110b]"
            >
              Maju
            </button>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                tabIndex={-1}
                onPointerDown={() => onEarthHold('up', true)}
                onPointerUp={() => onEarthHold('up', false)}
                onPointerCancel={() => onEarthHold('up', false)}
                onPointerLeave={() => onEarthHold('up', false)}
                className="hud-surface pointer-events-auto flex h-10 w-16 items-center justify-center rounded-lg text-xs font-bold uppercase tracking-wide text-[#faf6ee] active:bg-[#e89b4c] active:text-[#17110b]"
              >
                Naik
              </button>
              <button
                type="button"
                tabIndex={-1}
                onPointerDown={() => onEarthHold('down', true)}
                onPointerUp={() => onEarthHold('down', false)}
                onPointerCancel={() => onEarthHold('down', false)}
                onPointerLeave={() => onEarthHold('down', false)}
                className="hud-surface pointer-events-auto flex h-10 w-16 items-center justify-center rounded-lg text-xs font-bold uppercase tracking-wide text-[#faf6ee] active:bg-[#e89b4c] active:text-[#17110b]"
              >
                Turun
              </button>
            </div>
          </div>

          {/* Bottom-center collapsible dock */}
          <div className="hud-safe-bottom pointer-events-none absolute left-3 right-3 flex justify-center sm:left-4 sm:right-4">
            {dockCollapsed ? (
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onToggleDock)}
                title="Tampilkan menu (H)"
                className="hud-surface pointer-events-auto flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-[#f3efe6] transition-colors hover:bg-[#232a35]"
              >
                <ChevronUp className="h-3.5 w-3.5" />
                <span>Menu</span>
              </button>
            ) : (
              <div className="hud-surface pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-lg p-1.5 sm:flex-nowrap">
                <div className="flex items-center">
                  <select
                    aria-label="Pilih kota"
                    value={activeCityIndex}
                    onChange={(e) => {
                      const idx = Number(e.target.value);
                      e.currentTarget.blur();
                      onSelectCity(idx);
                    }}
                    className="hud-select h-8 rounded-l-md border border-[#f3efe6]/14 bg-[#1d232c] px-2 text-xs font-semibold text-[#f7f3ea] focus:outline-none focus:ring-1 focus:ring-[#e89b4c]"
                  >
                    {CITY_PRESETS.map((city, idx) => (
                      <option key={city.id} value={idx}>
                        {city.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={blurClick(onNextCity)}
                    aria-label="Kota berikutnya"
                    title="Kota berikutnya"
                    className="flex h-8 w-7 items-center justify-center rounded-r-md border border-l-0 border-[#f3efe6]/14 bg-[#1d232c] text-[#f3efe6] transition-colors hover:bg-[#28303d]"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={blurClick(onGoToBeach)}
                  className="flex h-8 items-center gap-1.5 rounded-md bg-[#1d232c] px-2.5 text-xs font-semibold text-[#f3efe6] transition-colors hover:bg-[#28303d]"
                >
                  <Waves className="h-3.5 w-3.5 text-[#7cc6e8]" />
                  <span>Ke pantai</span>
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={blurClick(onToggleDriving)}
                  className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                    earth.driving
                      ? 'bg-[#e89b4c] text-[#17110b] hover:bg-[#f0a85e]'
                      : 'bg-[#1d232c] text-[#f3efe6] hover:bg-[#28303d]'
                  }`}
                >
                  <Car className="h-3.5 w-3.5" />
                  <span>{earth.driving ? 'Turun mobil' : 'Naik mobil'}</span>
                </button>

                <div
                  className="flex items-center rounded-md bg-[#12161d] p-0.5"
                  role="group"
                  aria-label="Waktu hari"
                >
                  {TIME_OPTIONS.map((opt) => {
                    const active = earth.timeOfDay === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        tabIndex={-1}
                        onClick={blurClick(() => onSetTimeOfDay(opt.id))}
                        className={`h-7 rounded px-2 text-[11px] font-semibold transition-colors ${
                          active
                            ? 'bg-[#e89b4c] text-[#17110b]'
                            : 'text-[#d8d1c5] hover:bg-[#212731] hover:text-[#faf6ee]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {onOpenStreetView && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={blurClick(onOpenStreetView)}
                    className="flex h-8 items-center gap-1.5 rounded-md bg-[#1d232c] px-2.5 text-xs font-semibold text-[#f3efe6] transition-colors hover:bg-[#28303d]"
                  >
                    <Eye className="h-3.5 w-3.5 text-[#7cc6e8]" />
                    <span>Google Maps</span>
                  </button>
                )}

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={blurClick(() => onSwitchMode('classic'))}
                  className="flex h-8 items-center gap-1.5 rounded-md bg-[#1d232c] px-2.5 text-xs font-semibold text-[#f3efe6] transition-colors hover:bg-[#28303d]"
                >
                  <Globe className="h-3.5 w-3.5 text-[#e8b474]" />
                  <span>Game lama</span>
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={blurClick(onToggleDock)}
                  aria-label="Sembunyikan menu"
                  title="Sembunyikan menu (H)"
                  className="flex h-8 w-7 items-center justify-center rounded-md text-[#c8c0b2] transition-colors hover:bg-[#232a35] hover:text-[#faf6ee]"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* CLASSIC GLOBE GAME PLAYING HUD */}
      {showClassicPlaying && (
        <>
          {!classic.inSpace && <Crosshair />}

          {/* Top-left HP, score, job */}
          <div className="hud-safe-top pointer-events-none absolute left-4 max-w-[58vw] sm:left-5">
            <div className="flex items-center gap-1" aria-label={`Nyawa ${Math.ceil(classic.hp)}`}>
              {HP_PIPS.map((pip) => (
                <span
                  key={pip}
                  className={`h-2.5 w-3 rounded-[2px] border border-[#0b0e13]/80 ${
                    pip < filledPips ? hpColorClass : 'bg-[#1a2028]/80'
                  }`}
                />
              ))}
              <span className="hud-text-shadow ml-1.5 font-mono text-xs font-bold tabular-nums text-[#faf6ee]">
                {Math.max(0, Math.ceil(classic.hp))}
              </span>
            </div>

            <div className="hud-text-shadow mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-xs tabular-nums text-[#f3ede2]">
              <span>Skor {classic.score}</span>
              <span className="text-[#e89b4c]">·</span>
              <span>Gel {classic.wave}</span>
              {!classic.peaceful && (
                <>
                  <span className="text-[#e89b4c]">·</span>
                  <span>Musuh {classic.enemiesLeft}</span>
                </>
              )}
              <span className="text-[#e89b4c]">·</span>
              <span>Rp {classic.cash.toLocaleString('id-ID')}</span>
            </div>

            {classic.activeJobName && (
              <div className="hud-text-shadow mt-1 text-xs font-medium text-[#f0d6b2]">
                <span className="font-bold">{classic.activeJobName}:</span> {classic.jobStep}
              </div>
            )}
          </div>

          {/* Top-right ammo & utility buttons */}
          <div className="hud-safe-top pointer-events-none absolute right-4 flex items-start gap-2.5 sm:right-5">
            <div className="hud-text-shadow text-right font-mono tabular-nums">
              <div className="text-base font-bold leading-tight text-[#faf6ee]">
                {classic.reloading ? 'Isi ulang...' : `${classic.ammo}/${classic.maxAmmo}`}
              </div>
              <div className="text-[11px] text-[#e6dfd2]/90">
                Granat {classic.grenades} · {classic.timeLabel}
              </div>
            </div>
            <div className="pointer-events-auto flex flex-col gap-1.5">
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onToggleMute)}
                aria-label={muted ? 'Aktifkan suara' : 'Bisukan suara'}
                className="hud-surface flex h-8 w-8 items-center justify-center rounded-md text-[#f3efe6] hover:bg-[#232a35]"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onTogglePause)}
                aria-label="Jeda"
                className="hud-surface flex h-8 w-8 items-center justify-center rounded-md text-[#f3efe6] hover:bg-[#232a35]"
              >
                <Pause className="h-4 w-4" />
              </button>
            </div>
          </div>

          {classic.statusMessage && (
            <div className="hud-surface pointer-events-none absolute left-1/2 top-24 max-w-[86vw] -translate-x-1/2 truncate rounded-md px-3 py-1.5 text-xs font-medium text-[#faf6ee] sm:top-5">
              {classic.statusMessage}
            </div>
          )}

          {/* Touch controls for classic mode */}
          <div className="touch-only pointer-events-none absolute bottom-24 left-4 right-4 items-end justify-between">
            <button
              type="button"
              tabIndex={-1}
              onPointerDown={() => onClassicHoldForward(true)}
              onPointerUp={() => onClassicHoldForward(false)}
              onPointerCancel={() => onClassicHoldForward(false)}
              onPointerLeave={() => onClassicHoldForward(false)}
              className="hud-surface pointer-events-auto flex h-12 w-16 items-center justify-center rounded-lg text-xs font-bold uppercase text-[#faf6ee] active:bg-[#e89b4c] active:text-[#17110b]"
            >
              Maju
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onClassicJump)}
                className="hud-surface pointer-events-auto flex h-11 w-14 items-center justify-center rounded-lg text-[11px] font-bold uppercase text-[#faf6ee]"
              >
                Lompat
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onClassicGrenade)}
                className="hud-surface pointer-events-auto flex h-11 w-14 items-center justify-center rounded-lg text-[11px] font-bold uppercase text-[#faf6ee]"
              >
                Granat
              </button>
              <button
                type="button"
                tabIndex={-1}
                onPointerDown={() => onClassicFire(true)}
                onPointerUp={() => onClassicFire(false)}
                onPointerCancel={() => onClassicFire(false)}
                onPointerLeave={() => onClassicFire(false)}
                className="pointer-events-auto flex h-12 w-16 items-center justify-center rounded-lg bg-[#d96236] text-xs font-bold uppercase text-[#fffaf2] active:bg-[#e8794e]"
              >
                Tembak
              </button>
            </div>
          </div>

          {/* Bottom-center classic dock */}
          <div className="hud-safe-bottom pointer-events-none absolute left-3 right-3 flex justify-center">
            <div className="hud-surface pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-lg p-1.5">
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onClassicTogglePeaceful)}
                className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                  classic.peaceful
                    ? 'bg-[#63c178] text-[#0d1c11]'
                    : 'bg-[#1d232c] text-[#f3efe6] hover:bg-[#28303d]'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Damai</span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onClassicCycleJob)}
                className="flex h-8 items-center gap-1.5 rounded-md bg-[#1d232c] px-2.5 text-xs font-semibold text-[#f3efe6] hover:bg-[#28303d]"
              >
                <Briefcase className="h-3.5 w-3.5" />
                <span>Kerja</span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onClassicToggleCar)}
                className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                  classic.inCar
                    ? 'bg-[#e89b4c] text-[#17110b]'
                    : 'bg-[#1d232c] text-[#f3efe6] hover:bg-[#28303d]'
                }`}
              >
                <Car className="h-3.5 w-3.5" />
                <span>{classic.inCar ? 'Turun' : 'Mobil'}</span>
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(onClassicToggleSpace)}
                className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                  classic.inSpace
                    ? 'bg-[#e89b4c] text-[#17110b]'
                    : 'bg-[#1d232c] text-[#f3efe6] hover:bg-[#28303d]'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Angkasa</span>
              </button>
              {onOpenStreetView && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={blurClick(onOpenStreetView)}
                  className="flex h-8 items-center gap-1.5 rounded-md bg-[#1d232c] px-2.5 text-xs font-semibold text-[#f3efe6] hover:bg-[#28303d]"
                >
                  <Eye className="h-3.5 w-3.5 text-[#7cc6e8]" />
                  <span>Google Maps</span>
                </button>
              )}
              <button
                type="button"
                tabIndex={-1}
                onClick={blurClick(() => onSwitchMode('earth'))}
                className="flex h-8 items-center gap-1.5 rounded-md bg-[#1d232c] px-2.5 text-xs font-semibold text-[#f3efe6] hover:bg-[#28303d]"
              >
                <Compass className="h-3.5 w-3.5 text-[#e8b474]" />
                <span>Bumi Asli</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* PAUSE MODAL */}
      {shellState === 'paused' && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#070a0f]/60 p-4">
          <div className="hud-surface-strong w-full max-w-xs rounded-xl p-6 text-center">
            <h2 className="text-2xl font-bold tracking-tight text-[#faf6ee]">Jeda</h2>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={blurClick(onTogglePause)}
                className="w-full rounded-md bg-[#e89b4c] px-4 py-2.5 text-sm font-bold text-[#17110b] transition-colors hover:bg-[#f0a85e]"
              >
                Lanjutkan
              </button>
              {mode === 'classic' && (
                <button
                  type="button"
                  onClick={blurClick(onClassicRestart)}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-[#1d232c] px-4 py-2.5 text-sm font-semibold text-[#f3efe6] hover:bg-[#28303d]"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Ulangi</span>
                </button>
              )}
              <button
                type="button"
                onClick={blurClick(onReturnToTitle)}
                className="w-full rounded-md bg-[#1d232c] px-4 py-2.5 text-sm font-semibold text-[#f3efe6] hover:bg-[#28303d]"
              >
                {onOpenStreetView ? 'Kembali ke Google Maps' : 'Kembali ke Awal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER MODAL */}
      {shellState === 'gameover' && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#070a0f]/65 p-4">
          <div className="hud-surface-strong w-full max-w-sm rounded-xl p-6 text-center">
            <h2 className="text-2xl font-bold tracking-tight text-[#faf6ee]">Permainan Selesai</h2>
            <div className="mt-5 grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-[#1a2029] p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#b8b0a2]">
                  Skor
                </div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#faf6ee]">
                  {classic.score}
                </div>
              </div>
              <div className="rounded-lg bg-[#1a2029] p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#b8b0a2]">
                  Rekor
                </div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#e8b474]">
                  {classic.bestScore}
                </div>
              </div>
              <div className="rounded-lg bg-[#1a2029] p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#b8b0a2]">
                  Gelombang
                </div>
                <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#faf6ee]">
                  {classic.wave}
                </div>
              </div>
            </div>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                data-start="true"
                onClick={blurClick(onClassicRestart)}
                className="w-full rounded-md bg-[#e89b4c] px-4 py-2.5 text-sm font-bold text-[#17110b] transition-colors hover:bg-[#f0a85e]"
              >
                Main Lagi
              </button>
              <button
                type="button"
                onClick={blurClick(() => onSwitchMode('earth'))}
                className="w-full rounded-md bg-[#1d232c] px-4 py-2.5 text-sm font-semibold text-[#f3efe6] hover:bg-[#28303d]"
              >
                Kembali ke Bumi Asli
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WEBGL CONTEXT LOST BANNER */}
      {contextLost && (
        <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-[#090c11]/88 p-4">
          <div className="hud-surface-strong max-w-sm rounded-xl p-6 text-center">
            <h2 className="text-lg font-bold text-[#faf6ee]">Tampilan 3D Terputus</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#d4cdc0]">
              Konteks grafis terhenti sementara. Muat ulang halaman untuk melanjutkan penjelajahan.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-md bg-[#e89b4c] px-4 py-2 text-xs font-bold text-[#17110b]"
            >
              Muat Ulang
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
