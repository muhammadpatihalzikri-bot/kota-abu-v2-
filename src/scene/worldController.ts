import * as THREE from 'three';
import type { AppMode, EngineCallbacks, ShellState, TimeOfDay } from '../world/types.ts';
import { EarthExplorer } from './earthExplorer.ts';
import { GlobeGame } from './globeGame.ts';
import {
  createAudioSfx,
  createPacedLoop,
  createSkyEnvMap,
  createWebGLRenderer,
  TIME_ORDER,
  type AudioSfx,
  type PacedLoop,
} from './glUtils.ts';

export class WorldController {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly isSoftwareGl: boolean;
  private readonly maxAniso: number;
  private readonly envMap: THREE.Texture;
  private readonly sfx: AudioSfx;
  private readonly loop: PacedLoop;
  private readonly resizeObserver: ResizeObserver;
  private readonly earth: EarthExplorer;
  private classic: GlobeGame | null = null;
  private callbacks: EngineCallbacks;

  private mode: AppMode = 'earth';
  private shellState: ShellState = 'title';
  private lastFrameMs = 0;
  private lastHudMs = 0;
  private dragPointerId: number | null = null;
  private dragX = 0;
  private dragY = 0;
  private globeCanvas: HTMLCanvasElement | null = null;
  private radarCanvas: HTMLCanvasElement | null = null;
  private disposed = false;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, autostart: boolean) {
    this.container = container;
    this.callbacks = callbacks;

    const bundle = createWebGLRenderer(container);
    this.renderer = bundle.renderer;
    this.isSoftwareGl = bundle.isSoftwareGl;
    this.maxAniso = bundle.maxAnisotropy;
    this.envMap = createSkyEnvMap(this.renderer);
    this.sfx = createAudioSfx();

    this.earth = new EarthExplorer(this.renderer, this.isSoftwareGl, this.maxAniso, this.envMap);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.earth.scene, this.earth.camera);
    }

    this.shellState = autostart ? 'playing' : 'title';
    document.body.dataset.state = this.shellState;
    document.body.dataset.mode = this.mode;

    this.bindEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.loop = createPacedLoop(this.renderer, this.isSoftwareGl, (now) => this.tick(now));
    this.lastFrameMs = performance.now();
    this.pushHud(this.lastFrameMs);
    this.callbacks.onShellStateChange(this.shellState);
    this.callbacks.onModeChange(this.mode);
    this.loop.start();
  }

  updateCallbacks(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
  }

  setMinimapCanvases(globe: HTMLCanvasElement | null, radar: HTMLCanvasElement | null) {
    this.globeCanvas = globe;
    this.radarCanvas = radar;
  }

  getMode(): AppMode {
    return this.mode;
  }

  getShellState(): ShellState {
    return this.shellState;
  }

  private setShellState(next: ShellState) {
    this.shellState = next;
    document.body.dataset.state = next;
    if (next !== 'playing') {
      this.clearAllInputs();
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    }
    this.callbacks.onShellStateChange(next);
  }

  startPlaying(targetMode?: AppMode) {
    this.sfx.unlock();
    if (targetMode && targetMode !== this.mode) {
      this.setMode(targetMode);
    }
    if (this.mode === 'classic' && this.shellState === 'gameover') {
      this.classic?.resetRun();
    }
    this.clearAllInputs();
    this.setShellState('playing');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.pushHud(performance.now());
  }

  togglePause() {
    if (this.shellState === 'playing') this.setShellState('paused');
    else if (this.shellState === 'paused') this.setShellState('playing');
  }

  returnToTitle() {
    this.setMode('earth');
    this.earth.setDriving(false);
    this.earth.goToCity(0, false);
    this.setShellState('title');
    this.pushHud(performance.now());
  }

  setMode(next: AppMode) {
    if (next === this.mode) return;
    this.clearAllInputs();
    this.mode = next;
    document.body.dataset.mode = next;
    if (next === 'classic') {
      if (!this.classic) {
        this.classic = new GlobeGame(this.renderer, this.isSoftwareGl, this.maxAniso, this.envMap, this.sfx);
        if (!this.isSoftwareGl) {
          this.renderer.compile(this.classic.scene, this.classic.camera);
        }
      }
      this.classic.resize(this.container.clientWidth, this.container.clientHeight);
    } else {
      this.earth.resize(this.container.clientWidth, this.container.clientHeight);
    }
    if (this.shellState === 'gameover') this.setShellState('playing');
    this.callbacks.onModeChange(next);
    this.pushHud(performance.now());
  }

  // Earth controls
  selectCity(index: number) {
    this.sfx.unlock();
    this.earth.goToCity(index, true);
    this.pushHud(performance.now());
  }

  nextCity() {
    this.sfx.unlock();
    this.earth.nextCity();
    this.pushHud(performance.now());
  }

  goToBeach() {
    this.sfx.unlock();
    this.earth.goToNearestBeach();
    this.pushHud(performance.now());
  }

  toggleDriving() {
    this.sfx.unlock();
    this.earth.setDriving(!this.earth.isDriving());
    this.pushHud(performance.now());
  }

  setTimeOfDay(tod: TimeOfDay) {
    this.sfx.unlock();
    this.earth.setTimeOfDay(tod);
    this.pushHud(performance.now());
  }

  cycleTimeOfDay() {
    const idx = TIME_ORDER.indexOf(this.earth.getTimeOfDay());
    this.setTimeOfDay(TIME_ORDER[(idx + 1) % TIME_ORDER.length]);
  }

  setEarthHold(key: keyof EarthExplorer['held'], active: boolean) {
    this.earth.held[key] = active;
  }

  // Classic controls
  classicRestart() {
    this.sfx.unlock();
    this.classic?.resetRun();
    this.setShellState('playing');
    this.pushHud(performance.now());
  }

  classicTogglePeaceful() {
    this.sfx.unlock();
    this.classic?.togglePeaceful();
    this.pushHud(performance.now());
  }

  classicToggleSpace() {
    this.sfx.unlock();
    this.classic?.toggleSpaceView();
    this.pushHud(performance.now());
  }

  classicToggleCar() {
    this.sfx.unlock();
    this.classic?.toggleCar();
    this.pushHud(performance.now());
  }

  classicCycleJob() {
    this.sfx.unlock();
    this.classic?.cycleJob();
    this.pushHud(performance.now());
  }

  classicFire(active: boolean) {
    this.sfx.unlock();
    if (this.classic) this.classic.held.fire = active;
  }

  classicGrenade() {
    this.sfx.unlock();
    this.classic?.throwGrenade();
  }

  classicReload() {
    this.sfx.unlock();
    this.classic?.reload();
  }

  classicJump() {
    this.sfx.unlock();
    this.classic?.jump();
  }

  setClassicHold(key: keyof GlobeGame['held'], active: boolean) {
    if (this.classic) this.classic.held[key] = active;
  }

  toggleMute(): boolean {
    const next = !this.sfx.isMuted();
    this.sfx.setMuted(next);
    return next;
  }

  private clearAllInputs() {
    this.dragPointerId = null;
    this.earth.clearInputs();
    this.classic?.clearInputs();
  }

  private handleResize() {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.earth.resize(w, h);
    this.classic?.resize(w, h);
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
      return;
    }

    if (this.shellState === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.startPlaying();
      }
      return;
    }

    if (e.code === 'Escape') {
      e.preventDefault();
      this.togglePause();
      return;
    }

    if (this.shellState !== 'playing') return;

    if (this.mode === 'earth') {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.earth.held.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.earth.held.backward = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.earth.held.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.earth.held.right = true;
          break;
        case 'Space':
          e.preventDefault();
          this.earth.held.up = true;
          break;
        case 'KeyC':
          this.earth.held.down = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.earth.held.boost = true;
          break;
        case 'KeyE':
          if (!e.repeat) this.toggleDriving();
          break;
        case 'KeyT':
          if (!e.repeat) this.cycleTimeOfDay();
          break;
      }
    } else if (this.classic) {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.classic.held.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.classic.held.backward = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.classic.held.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.classic.held.right = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.classic.held.sprint = true;
          break;
        case 'Space':
          e.preventDefault();
          if (!e.repeat) this.classic.jump();
          break;
        case 'KeyR':
          if (!e.repeat) this.classic.reload();
          break;
        case 'KeyG':
          if (!e.repeat) this.classic.throwGrenade();
          break;
        case 'KeyE':
          if (!e.repeat) this.classicToggleCar();
          break;
        case 'KeyM':
          if (!e.repeat) this.classicToggleSpace();
          break;
        case 'KeyP':
          if (!e.repeat) this.classicTogglePeaceful();
          break;
        case 'KeyJ':
          if (!e.repeat) this.classicCycleJob();
          break;
      }
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.earth.held.forward = false;
        if (this.classic) this.classic.held.forward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.earth.held.backward = false;
        if (this.classic) this.classic.held.backward = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.earth.held.left = false;
        if (this.classic) this.classic.held.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.earth.held.right = false;
        if (this.classic) this.classic.held.right = false;
        break;
      case 'Space':
        this.earth.held.up = false;
        break;
      case 'KeyC':
        this.earth.held.down = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.earth.held.boost = false;
        if (this.classic) this.classic.held.sprint = false;
        break;
    }
  };

  private readonly onPointerDown = (e: PointerEvent) => {
    if (this.shellState !== 'playing') return;
    this.sfx.unlock();
    this.dragPointerId = e.pointerId;
    this.dragX = e.clientX;
    this.dragY = e.clientY;
    if (this.mode === 'classic' && e.pointerType === 'mouse' && e.button === 0) {
      this.classic?.fireShot();
    }
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.shellState !== 'playing') return;
    if (document.pointerLockElement === this.renderer.domElement) {
      if (this.mode === 'earth') this.earth.rotateLook(e.movementX, -e.movementY);
      else this.classic?.rotateLook(e.movementX, e.movementY);
      return;
    }
    if (this.dragPointerId !== e.pointerId) return;
    const dx = e.clientX - this.dragX;
    const dy = e.clientY - this.dragY;
    this.dragX = e.clientX;
    this.dragY = e.clientY;
    if (this.mode === 'earth') this.earth.rotateLook(dx, dy);
    else this.classic?.rotateLook(dx, dy);
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    if (this.dragPointerId === e.pointerId) this.dragPointerId = null;
  };

  private readonly onBlur = () => {
    this.clearAllInputs();
  };

  private readonly onVisibility = () => {
    if (document.hidden) this.clearAllInputs();
  };

  private readonly onContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private readonly onContextRestored = () => {
    this.callbacks.onContextLost(false);
  };

  private bindEvents() {
    const dom = this.renderer.domElement;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private pushHud(nowMs: number) {
    this.lastHudMs = nowMs;
    if (this.mode === 'earth') {
      this.callbacks.onEarthHud(this.earth.getHudSnapshot());
    } else if (this.classic) {
      this.callbacks.onClassicHud(this.classic.getHudSnapshot());
    }
  }

  private tick(nowMs: number) {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    const interactive = this.shellState === 'playing';
    const isTitle = this.shellState === 'title';

    if (this.mode === 'earth') {
      this.earth.update(dt, nowMs, interactive, isTitle);
      if (interactive) {
        this.earth.drawMinimaps(this.globeCanvas, this.radarCanvas, nowMs);
      }
    } else if (this.classic) {
      const dead = this.classic.update(dt, nowMs, interactive);
      if (dead && this.shellState === 'playing') {
        this.setShellState('gameover');
        this.pushHud(nowMs);
      }
    }

    if (nowMs - this.lastHudMs >= 110) {
      this.pushHud(nowMs);
    }
  }

  dispose() {
    this.disposed = true;
    this.loop.stop();
    this.resizeObserver.disconnect();
    const dom = this.renderer.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.earth.dispose();
    this.classic?.dispose();
    this.envMap.dispose();
    this.renderer.dispose();
    dom.remove();
  }
}
