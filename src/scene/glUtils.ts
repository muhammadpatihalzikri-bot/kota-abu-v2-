import * as THREE from 'three';
import type { TimeOfDay } from '../world/types.ts';

export interface RendererBundle {
  renderer: THREE.WebGLRenderer;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
}

export function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : String(gl.getParameter(gl.RENDERER) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(name);
  } catch {
    return false;
  }
}

export function createWebGLRenderer(container: HTMLElement): RendererBundle {
  // Probe a lightweight context first to decide antialias cleanly
  let isSoftware = false;
  const probeCanvas = document.createElement('canvas');
  const probeGl =
    (probeCanvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
    (probeCanvas.getContext('webgl') as WebGLRenderingContext | null);
  if (probeGl) {
    isSoftware = detectSoftwareGl(probeGl);
    probeGl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftware,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });

  const gl = renderer.getContext();
  if (detectSoftwareGl(gl)) isSoftware = true;

  renderer.setPixelRatio(isSoftware ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = !isSoftware;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = 'block w-full h-full outline-none';
  renderer.domElement.setAttribute('data-testid', 'world-canvas');
  renderer.domElement.setAttribute('aria-label', 'Tampilan 3D Kota Abu');
  container.appendChild(renderer.domElement);

  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  return { renderer, isSoftwareGl: isSoftware, maxAnisotropy };
}

export interface PacedLoop {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
}

/**
 * Continuous render loop that uses requestAnimationFrame on GPUs and
 * WebGL2 fenceSync + 80 ms pause on software WebGL so headless screenshots never stall.
 */
export function createPacedLoop(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  onFrame: (nowMs: number) => void,
): PacedLoop {
  let active = false;
  let rafId = 0;
  let timerId = 0;
  let pendingSync: WebGLSync | null = null;
  const gl = renderer.getContext();
  const isGl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;

  const clearTimers = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (timerId) {
      window.clearTimeout(timerId);
      timerId = 0;
    }
    if (pendingSync && isGl2) {
      gl.deleteSync(pendingSync);
      pendingSync = null;
    }
  };

  const scheduleNext = () => {
    if (!active) return;
    if (!isSoftwareGl) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    if (isGl2) {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (sync) {
        pendingSync = sync;
        gl.flush();
        const poll = () => {
          if (!active) return;
          if (!pendingSync) return;
          const status = gl.clientWaitSync(pendingSync, 0, 0);
          if (status === gl.WAIT_FAILED || status === gl.CONDITION_SATISFIED || status === gl.ALREADY_SIGNALED) {
            gl.deleteSync(pendingSync);
            pendingSync = null;
            timerId = window.setTimeout(() => {
              timerId = 0;
              if (active) rafId = requestAnimationFrame(tick);
            }, 80);
          } else {
            timerId = window.setTimeout(poll, 16);
          }
        };
        timerId = window.setTimeout(poll, 8);
        return;
      }
    }
    timerId = window.setTimeout(() => {
      timerId = 0;
      if (active) rafId = requestAnimationFrame(tick);
    }, 80);
  };

  const tick = (nowMs: number) => {
    rafId = 0;
    if (!active) return;
    onFrame(nowMs);
    scheduleNext();
  };

  return {
    start() {
      if (active) return;
      active = true;
      rafId = requestAnimationFrame(tick);
    },
    stop() {
      active = false;
      clearTimers();
    },
    isRunning: () => active,
  };
}

export function createSkyEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;

  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#3263a8');
  grad.addColorStop(0.28, '#6fa0d4');
  grad.addColorStop(0.46, '#e6e4de');
  grad.addColorStop(0.5, '#f2d9b6');
  grad.addColorStop(0.53, '#7b746a');
  grad.addColorStop(0.75, '#4b4741');
  grad.addColorStop(1.0, '#2a2824');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);

  // Soft sunlit cloud streaks for natural window & car reflections
  g.fillStyle = 'rgba(255, 252, 244, 0.55)';
  for (let i = 0; i < 24; i++) {
    const x = ((i * 53) % 240) + 8;
    const y = 18 + ((i * 19) % 34);
    const w = 18 + (i % 5) * 10;
    const h = 3 + (i % 3) * 2;
    g.beginPath();
    g.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Warm sun hotspot in sky hemisphere
  const sunGrad = g.createRadialGradient(178, 44, 1, 178, 44, 28);
  sunGrad.addColorStop(0, 'rgba(255, 248, 224, 0.95)');
  sunGrad.addColorStop(0.35, 'rgba(255, 218, 164, 0.45)');
  sunGrad.addColorStop(1, 'rgba(255, 218, 164, 0)');
  g.fillStyle = sunGrad;
  g.fillRect(140, 10, 76, 68);

  // Subtle silhouette building band right on horizon for authentic urban glass reflections
  g.fillStyle = 'rgba(54, 58, 64, 0.6)';
  for (let x = 0; x < 256; x += 6) {
    const bh = 3 + ((x * 37) % 10);
    g.fillRect(x, 65 - bh, 5, bh);
  }

  const eq = new THREE.CanvasTexture(c);
  eq.mapping = THREE.EquirectangularReflectionMapping;
  eq.colorSpace = THREE.SRGBColorSpace;
  eq.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromEquirectangular(eq);
  eq.dispose();
  pmrem.dispose();
  return rt.texture;
}

export interface TimeLightingPreset {
  id: TimeOfDay;
  label: string;
  sunDir: [number, number, number];
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  skyZenith: number;
  skyMid: number;
  skyHorizon: number;
  sunGlow: number;
  cloudBright: number;
  cloudShadow: number;
  fogColor: number;
  envIntensity: number;
  windowEmissive: number;
  shopEmissive: number;
  lampEmissive: number;
  lampGlowOpacity: number;
  starsOpacity: number;
  exposure: number;
}

export const TIME_PRESETS: Record<TimeOfDay, TimeLightingPreset> = {
  pagi: {
    id: 'pagi',
    label: 'Pagi',
    sunDir: [0.78, 0.42, 0.45],
    sunColor: 0xffe4c2,
    sunIntensity: 2.35,
    hemiSky: 0xb7d7f7,
    hemiGround: 0x6f685c,
    hemiIntensity: 1.05,
    rimColor: 0x9ec5f0,
    rimIntensity: 0.45,
    skyZenith: 0x2c64a8,
    skyMid: 0x73a8dc,
    skyHorizon: 0xdce4ea,
    sunGlow: 0xffe0b2,
    cloudBright: 0xfffaf0,
    cloudShadow: 0x8ea0b5,
    fogColor: 0xcbd8e3,
    envIntensity: 0.85,
    windowEmissive: 0.05,
    shopEmissive: 0.25,
    lampEmissive: 0.1,
    lampGlowOpacity: 0.0,
    starsOpacity: 0.0,
    exposure: 1.04,
  },
  siang: {
    id: 'siang',
    label: 'Siang',
    sunDir: [0.46, 0.84, 0.28],
    sunColor: 0xfff6e6,
    sunIntensity: 2.85,
    hemiSky: 0xbad9fa,
    hemiGround: 0x7a7368,
    hemiIntensity: 1.18,
    rimColor: 0xaad0f5,
    rimIntensity: 0.4,
    skyZenith: 0x1f5ca8,
    skyMid: 0x5c9ad6,
    skyHorizon: 0xcadceb,
    sunGlow: 0xfff2d6,
    cloudBright: 0xffffff,
    cloudShadow: 0x8fa3b8,
    fogColor: 0xbfd3e3,
    envIntensity: 0.95,
    windowEmissive: 0.0,
    shopEmissive: 0.18,
    lampEmissive: 0.04,
    lampGlowOpacity: 0.0,
    starsOpacity: 0.0,
    exposure: 1.0,
  },
  sore: {
    id: 'sore',
    label: 'Sore',
    sunDir: [-0.76, 0.36, 0.54],
    sunColor: 0xffcf94,
    sunIntensity: 2.75,
    hemiSky: 0x9ec0e6,
    hemiGround: 0x7b6048,
    hemiIntensity: 1.08,
    rimColor: 0x8cb8e8,
    rimIntensity: 0.5,
    skyZenith: 0x2e5e9c,
    skyMid: 0x7599c2,
    skyHorizon: 0xebc6a2,
    sunGlow: 0xffb86c,
    cloudBright: 0xffe9cc,
    cloudShadow: 0x76788e,
    fogColor: 0xd6bca6,
    envIntensity: 0.88,
    windowEmissive: 0.48,
    shopEmissive: 0.76,
    lampEmissive: 0.85,
    lampGlowOpacity: 0.14,
    starsOpacity: 0.04,
    exposure: 1.14,
  },
  malam: {
    id: 'malam',
    label: 'Malam',
    sunDir: [-0.5, 0.62, 0.6],
    sunColor: 0x7ea4d8,
    sunIntensity: 0.58,
    hemiSky: 0x253859,
    hemiGround: 0x211b17,
    hemiIntensity: 0.72,
    rimColor: 0x456796,
    rimIntensity: 0.34,
    skyZenith: 0x070e1c,
    skyMid: 0x101f38,
    skyHorizon: 0x233552,
    sunGlow: 0x8cb2e6,
    cloudBright: 0x2d3c54,
    cloudShadow: 0x0d1421,
    fogColor: 0x19253a,
    envIntensity: 0.36,
    windowEmissive: 1.44,
    shopEmissive: 1.55,
    lampEmissive: 2.1,
    lampGlowOpacity: 0.42,
    starsOpacity: 1.0,
    exposure: 1.18,
  },
};

export const TIME_ORDER: readonly TimeOfDay[] = ['pagi', 'siang', 'sore', 'malam'];

export function createAudioSfx() {
  let ctx: AudioContext | null = null;
  let noiseBuf: AudioBuffer | null = null;
  let muted = false;

  const ensure = () => {
    if (muted) return null;
    try {
      if (!ctx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      return ctx;
    } catch {
      return null;
    }
  };

  return {
    unlock: () => {
      ensure();
    },
    setMuted: (m: boolean) => {
      muted = m;
    },
    isMuted: () => muted,
    noise(volume: number, cutoffHz: number, durationSec: number) {
      const c = ensure();
      if (!c || !noiseBuf) return;
      const t = c.currentTime;
      const src = c.createBufferSource();
      const filter = c.createBiquadFilter();
      const gain = c.createGain();
      src.buffer = noiseBuf;
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoffHz * (0.92 + Math.random() * 0.16), t);
      gain.gain.setValueAtTime(Math.max(0.001, volume), t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + durationSec);
      src.connect(filter).connect(gain).connect(c.destination);
      src.start(t);
      src.stop(t + durationSec);
    },
    tone(freqHz: number, durationSec: number, volume = 0.08, type: OscillatorType = 'triangle') {
      const c = ensure();
      if (!c) return;
      const t = c.currentTime;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqHz, t);
      gain.gain.setValueAtTime(volume, t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + durationSec);
      osc.connect(gain).connect(c.destination);
      osc.start(t);
      osc.stop(t + durationSec);
    },
  };
}

export type AudioSfx = ReturnType<typeof createAudioSfx>;
