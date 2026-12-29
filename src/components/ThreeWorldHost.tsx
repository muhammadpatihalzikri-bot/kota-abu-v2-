import { useCallback, useEffect, useRef, useState } from 'react';
import { Hud } from './Hud.tsx';
import { WorldController } from '../scene/worldController.ts';
import { CITY_PRESETS } from '../world/geo.ts';
import type {
  AppMode,
  ClassicHudSnapshot,
  EarthHudSnapshot,
  EngineCallbacks,
  ShellState,
  TimeOfDay,
} from '../world/types.ts';

const INITIAL_EARTH: EarthHudSnapshot = {
  cityId: CITY_PRESETS[0].id,
  cityName: CITY_PRESETS[0].name,
  regionName: CITY_PRESETS[0].countryLabel,
  lat: CITY_PRESETS[0].lat,
  lon: CITY_PRESETS[0].lon,
  altitude: 2,
  speedKmh: 0,
  headingDeg: 0,
  driving: false,
  timeOfDay: 'sore',
  nearBeach: false,
  inSpace: false,
  statusMessage: '',
};

const INITIAL_CLASSIC: ClassicHudSnapshot = {
  hp: 100,
  maxHp: 100,
  ammo: 30,
  maxAmmo: 30,
  reloading: false,
  grenades: 4,
  wave: 1,
  enemiesLeft: 0,
  score: 0,
  bestScore: 0,
  cash: 0,
  peaceful: false,
  inCar: false,
  inSpace: false,
  activeJobName: '',
  jobStep: '',
  statusMessage: '',
  timeLabel: 'Siang',
};

export interface ThreeWorldHostProps {
  initialMode: AppMode;
  onOpenStreetView: () => void;
}

export function ThreeWorldHost({ initialMode, onOpenStreetView }: ThreeWorldHostProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<WorldController | null>(null);
  const minimapsRef = useRef<{ globe: HTMLCanvasElement | null; radar: HTMLCanvasElement | null }>({
    globe: null,
    radar: null,
  });

  const [mode, setMode] = useState<AppMode>(initialMode);
  const [shellState, setShellState] = useState<ShellState>('playing');
  const [earth, setEarth] = useState<EarthHudSnapshot>(INITIAL_EARTH);
  const [classic, setClassic] = useState<ClassicHudSnapshot>(INITIAL_CLASSIC);
  const [muted, setMuted] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const callbacksRef = useRef<EngineCallbacks>({
    onEarthHud: setEarth,
    onClassicHud: setClassic,
    onShellStateChange: setShellState,
    onModeChange: setMode,
    onContextLost: setContextLost,
  });

  useEffect(() => {
    callbacksRef.current = {
      onEarthHud: setEarth,
      onClassicHud: setClassic,
      onShellStateChange: setShellState,
      onModeChange: setMode,
      onContextLost: setContextLost,
    };
    controllerRef.current?.updateCallbacks(callbacksRef.current);
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const controller = new WorldController(mount, callbacksRef.current, true);
    if (initialMode === 'classic') {
      controller.setMode('classic');
    }
    controller.setMinimapCanvases(minimapsRef.current.globe, minimapsRef.current.radar);
    controllerRef.current = controller;

    return () => {
      controllerRef.current = null;
      controller.dispose();
    };
  }, [initialMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'KeyH' && !e.repeat && shellState === 'playing' && mode === 'earth') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shellState, mode]);

  const handleBindMinimaps = useCallback(
    (globe: HTMLCanvasElement | null, radar: HTMLCanvasElement | null) => {
      minimapsRef.current = { globe, radar };
      controllerRef.current?.setMinimapCanvases(globe, radar);
    },
    [],
  );

  const handleStartEarth = useCallback(() => controllerRef.current?.startPlaying('earth'), []);
  const handleStartClassic = useCallback(() => controllerRef.current?.startPlaying('classic'), []);
  const handleTogglePause = useCallback(() => controllerRef.current?.togglePause(), []);
  const handleToggleMute = useCallback(() => {
    if (controllerRef.current) setMuted(controllerRef.current.toggleMute());
  }, []);
  const handleToggleDock = useCallback(() => setDockCollapsed((prev) => !prev), []);
  const handleSelectCity = useCallback((idx: number) => controllerRef.current?.selectCity(idx), []);
  const handleNextCity = useCallback(() => controllerRef.current?.nextCity(), []);
  const handleGoToBeach = useCallback(() => controllerRef.current?.goToBeach(), []);
  const handleToggleDriving = useCallback(() => controllerRef.current?.toggleDriving(), []);
  const handleSetTimeOfDay = useCallback(
    (tod: TimeOfDay) => controllerRef.current?.setTimeOfDay(tod),
    [],
  );
  const handleSwitchMode = useCallback(
    (next: AppMode) => controllerRef.current?.setMode(next),
    [],
  );
  const handleEarthHold = useCallback((key: 'forward' | 'up' | 'down', active: boolean) => {
    controllerRef.current?.setEarthHold(key, active);
  }, []);

  const handleClassicRestart = useCallback(() => controllerRef.current?.classicRestart(), []);
  const handleClassicTogglePeaceful = useCallback(
    () => controllerRef.current?.classicTogglePeaceful(),
    [],
  );
  const handleClassicCycleJob = useCallback(() => controllerRef.current?.classicCycleJob(), []);
  const handleClassicToggleCar = useCallback(() => controllerRef.current?.classicToggleCar(), []);
  const handleClassicToggleSpace = useCallback(
    () => controllerRef.current?.classicToggleSpace(),
    [],
  );
  const handleClassicFire = useCallback(
    (active: boolean) => controllerRef.current?.classicFire(active),
    [],
  );
  const handleClassicGrenade = useCallback(() => controllerRef.current?.classicGrenade(), []);
  const handleClassicJump = useCallback(() => controllerRef.current?.classicJump(), []);
  const handleClassicHoldForward = useCallback((active: boolean) => {
    controllerRef.current?.setClassicHold('forward', active);
  }, []);

  return (
    <>
      <div ref={mountRef} className="fixed inset-0 h-full w-full" />
      <Hud
        mode={mode}
        shellState={shellState}
        earth={earth}
        classic={classic}
        muted={muted}
        dockCollapsed={dockCollapsed}
        contextLost={contextLost}
        onBindMinimaps={handleBindMinimaps}
        onStartEarth={handleStartEarth}
        onStartClassic={handleStartClassic}
        onTogglePause={handleTogglePause}
        onReturnToTitle={onOpenStreetView}
        onToggleMute={handleToggleMute}
        onToggleDock={handleToggleDock}
        onSelectCity={handleSelectCity}
        onNextCity={handleNextCity}
        onGoToBeach={handleGoToBeach}
        onToggleDriving={handleToggleDriving}
        onSetTimeOfDay={handleSetTimeOfDay}
        onSwitchMode={handleSwitchMode}
        onEarthHold={handleEarthHold}
        onClassicRestart={handleClassicRestart}
        onClassicTogglePeaceful={handleClassicTogglePeaceful}
        onClassicCycleJob={handleClassicCycleJob}
        onClassicToggleCar={handleClassicToggleCar}
        onClassicToggleSpace={handleClassicToggleSpace}
        onClassicFire={handleClassicFire}
        onClassicGrenade={handleClassicGrenade}
        onClassicJump={handleClassicJump}
        onClassicHoldForward={handleClassicHoldForward}
        onOpenStreetView={onOpenStreetView}
      />
    </>
  );
}
