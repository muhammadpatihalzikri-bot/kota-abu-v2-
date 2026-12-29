import * as THREE from 'three';
import { deru3 } from '../world/geo.ts';
import type { TimeLightingPreset } from './glUtils.ts';

export interface SkySystem {
  dome: THREE.Mesh;
  mountains: THREE.Group;
  update: (camPos: THREE.Vector3, timeSec: number, preset: TimeLightingPreset, showMountains: boolean) => void;
  setMountainProfile: (height: number, farTint: number, nearTint: number) => void;
  dispose: () => void;
}

function makeNoiseDataTex(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.floor(rand() * 256);
    data[i] = v;
    data[i + 1] = Math.floor(rand() * 256);
    data[i + 2] = Math.floor(rand() * 256);
    data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createSkyAndMountains(initialPreset: TimeLightingPreset): SkySystem {
  const noiseTex = makeNoiseDataTex();
  const skyUniforms = {
    uTime: { value: 0 },
    uAlpha: { value: 1 },
    uSunDir: { value: new THREE.Vector3(...initialPreset.sunDir).normalize() },
    uZenith: { value: new THREE.Color(initialPreset.skyZenith) },
    uMid: { value: new THREE.Color(initialPreset.skyMid) },
    uHorizon: { value: new THREE.Color(initialPreset.skyHorizon) },
    uSunGlow: { value: new THREE.Color(initialPreset.sunGlow) },
    uCloudBright: { value: new THREE.Color(initialPreset.cloudBright) },
    uCloudShadow: { value: new THREE.Color(initialPreset.cloudShadow) },
    uStars: { value: initialPreset.starsOpacity },
    uNoise: { value: noiseTex },
  };

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    transparent: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha, uStars;
      uniform vec3 uSunDir, uZenith, uMid, uHorizon, uSunGlow, uCloudBright, uCloudShadow;
      uniform sampler2D uNoise;
      varying vec3 vDir;

      float n(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return texture2D(uNoise, (mod(i, 256.0) + f + 0.5) / 256.0).r;
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float k = 0.5;
        mat2 rot = mat2(1.6, 1.2, -1.2, 1.6);
        for (int i = 0; i < 5; i++) {
          v += k * n(p);
          p = rot * p;
          k *= 0.5;
        }
        return v;
      }

      float cloudRaw(vec2 p) {
        vec2 warp = vec2(fbm(p * 0.65 + 2.7), fbm(p * 0.65 + 8.9));
        return fbm(p + warp * 1.15) + (fbm(p * 0.32 + 15.0) - 0.5) * 0.45;
      }

      void main() {
        vec3 v = normalize(vDir);
        float y = max(v.y, 0.0);
        float sm = max(dot(v, uSunDir), 0.0);

        // Smooth 3-stop Rayleigh/Mie gradient
        vec3 col = mix(uHorizon, uMid, pow(clamp(y * 1.75, 0.0, 1.0), 0.62));
        col = mix(col, uZenith, pow(clamp((y - 0.12) * 1.15, 0.0, 1.0), 0.82));

        // Warm Mie horizon scattering toward the sun
        float horizBand = exp(-y * 5.5);
        col += uSunGlow * pow(sm, 4.0) * horizBand * 0.38;
        col += uSunGlow * (pow(sm, 18.0) * 0.18 + pow(sm, 650.0) * 1.45);

        // Layered drifting cumulus clouds
        float horizonFade = smoothstep(0.015, 0.24, y);
        if (horizonFade > 0.001) {
          vec2 uv = v.xz / (y + 0.16) * 1.55 + vec2(uTime * 0.0085, uTime * 0.003);
          float raw = cloudRaw(uv);
          float d = smoothstep(0.50, 0.84, raw);
          float rawSun = cloudRaw(uv + uSunDir.xz * 0.11);
          float lit = clamp(0.58 + (raw - rawSun) * 2.4 - d * d * 0.28, 0.08, 1.0);
          vec3 cloudCol = mix(uCloudShadow, uCloudBright, lit);
          // Silver lining near sun
          cloudCol += uSunGlow * pow(sm, 8.0) * (1.0 - d * 0.65) * 0.38;

          // Subtle high wispy cirrus
          float cirrus = smoothstep(0.52, 0.86, fbm(vec2(uv.x * 0.45, uv.y * 2.1) + 27.0)) * 0.24;
          col = mix(col, uCloudBright * 0.92, cirrus * (1.0 - d) * horizonFade);
          col = mix(col, cloudCol, d * horizonFade * 0.92);

          // Twinkling stars at night
          if (uStars > 0.01) {
            vec2 sUv = floor((v.xz / (y + 0.22)) * 180.0);
            float h = fract(sin(dot(sUv, vec2(127.1, 311.7))) * 43758.5453);
            float star = step(0.9968, h) * (0.6 + 0.4 * sin(uTime * 2.4 + h * 90.0));
            col += vec3(0.92, 0.95, 1.0) * star * uStars * horizonFade * (1.0 - d * 0.9);
          }
        }

        // Below horizon seamlessly blends into horizon fog color
        if (v.y < 0.0) {
          col = mix(uHorizon, uHorizon * 0.72, clamp(-v.y * 4.0, 0.0, 1.0));
        }

        col = mix(vec3(0.015, 0.025, 0.05), col, uAlpha);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 18), skyMat);
  dome.scale.setScalar(2000);
  dome.renderOrder = -1000;
  dome.frustumCulled = false;

  // 3-layer atmospheric mountain horizon ring (blends seamlessly into fog)
  const mountains = new THREE.Group();
  const mountainMats: THREE.ShaderMaterial[] = [];

  const layerSpecs = [
    { radius: 980, scale: 1.0, fogMix: 0.74, seed: 11, baseTint: 0x7b95ab },
    { radius: 830, scale: 0.68, fogMix: 0.56, seed: 37, baseTint: 0x5c7980 },
    { radius: 700, scale: 0.42, fogMix: 0.38, seed: 73, baseTint: 0x456058 },
  ];

  for (const spec of layerSpecs) {
    const segs = 220;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const heights: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const x = Math.cos(a);
      const z = Math.sin(a);
      const h =
        0.18 +
        deru3(x * 2.1 + spec.seed, z * 2.1, 1.3) * 0.62 +
        deru3(x * 6.5 + spec.seed, z * 6.5, 4.1) * 0.24 +
        deru3(x * 19.0, z * 19.0, spec.seed) * 0.08;
      // Add one dramatic subtle volcanic peak for memorable silhouette
      const peakAngle = Math.cos(a + 1.15 - spec.seed * 0.01);
      const peak = Math.pow(Math.max(0, peakAngle), 14.0) * 0.68;
      heights.push((h + peak) * spec.scale);
    }

    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const x = Math.cos(a) * spec.radius;
      const z = Math.sin(a) * spec.radius;
      const h = heights[i];
      const slope = heights[Math.min(segs, i + 1)] - heights[Math.max(0, i - 1)];
      pos.push(x, -18, z, x, h * 150, z);
      uv.push(slope, 0, slope, 1);
      if (i < segs) {
        const k = i * 2;
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);

    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uColor: { value: new THREE.Color(spec.baseTint) },
        uFogColor: { value: new THREE.Color(initialPreset.fogColor) },
        uSunColor: { value: new THREE.Color(initialPreset.sunColor) },
        uFogMix: { value: spec.fogMix },
        uBright: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor, uFogColor, uSunColor;
        uniform float uFogMix, uBright;
        varying vec2 vUv;
        void main() {
          float slopeLight = clamp(0.5 + vUv.x * 3.8, 0.25, 1.0);
          vec3 rock = mix(uColor * 0.72, uColor * 1.18 + uSunColor * 0.14, slopeLight * vUv.y) * uBright;
          // Heavy mist near the base of the range, clearer crest silhouette
          float mist = mix(0.95, uFogMix, smoothstep(0.05, 0.92, vUv.y));
          vec3 col = mix(rock, uFogColor, mist);
          float alpha = smoothstep(0.0, 0.08, vUv.y);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -500;
    mountains.add(mesh);
    mountainMats.push(mat);
  }

  return {
    dome,
    mountains,
    setMountainProfile(height: number, farTint: number, nearTint: number) {
      const scaleY = Math.max(0.25, height / 150);
      mountains.scale.set(1, scaleY, 1);
      const far = new THREE.Color(farTint);
      const near = new THREE.Color(nearTint);
      mountainMats[0].uniforms.uColor.value.copy(far);
      mountainMats[1].uniforms.uColor.value.copy(far).lerp(near, 0.5);
      mountainMats[2].uniforms.uColor.value.copy(near);
    },
    update(camPos, timeSec, preset, showMountains) {
      dome.position.copy(camPos);
      dome.scale.setScalar(2000);
      const alpha = Math.max(0, 1 - camPos.y / 3800);
      dome.visible = alpha > 0.01;
      skyUniforms.uAlpha.value = alpha;
      skyUniforms.uTime.value = timeSec % 7200;
      skyUniforms.uSunDir.value.set(...preset.sunDir).normalize();
      skyUniforms.uZenith.value.setHex(preset.skyZenith);
      skyUniforms.uMid.value.setHex(preset.skyMid);
      skyUniforms.uHorizon.value.setHex(preset.skyHorizon);
      skyUniforms.uSunGlow.value.setHex(preset.sunGlow);
      skyUniforms.uCloudBright.value.setHex(preset.cloudBright);
      skyUniforms.uCloudShadow.value.setHex(preset.cloudShadow);
      skyUniforms.uStars.value = preset.starsOpacity;

      mountains.visible = showMountains && camPos.y < 380;
      if (mountains.visible) {
        mountains.position.set(camPos.x, 0, camPos.z);
        const bright = preset.id === 'malam' ? 0.32 : preset.id === 'sore' ? 0.92 : 1.0;
        for (const m of mountainMats) {
          m.uniforms.uFogColor.value.setHex(preset.fogColor);
          m.uniforms.uSunColor.value.setHex(preset.sunColor);
          m.uniforms.uBright.value = bright;
        }
      }
    },
    dispose() {
      noiseTex.dispose();
      dome.geometry.dispose();
      skyMat.dispose();
      for (const child of mountains.children) {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          (child.material as THREE.Material).dispose();
        }
      }
    },
  };
}

export interface OceanWave {
  x: number;
  z: number;
  k: number;
  a: number;
  w: number;
}

export const OCEAN_WAVES: OceanWave[] = [
  [1, 0.3, 24, 0.22],
  [0.6, -0.8, 13, 0.12],
  [-0.2, 1, 7.5, 0.06],
  [0.9, 0.7, 4.3, 0.03],
].map(([x, z, L, a]) => {
  const d = Math.hypot(x, z);
  const k = (Math.PI * 2) / L;
  return { x: x / d, z: z / d, k, a, w: Math.sqrt(9.8 * k) };
});

export function sampleWaveHeight(x: number, z: number, offsetX: number, offsetZ: number, timeSec: number): number {
  let y = 0;
  for (let i = 0; i < OCEAN_WAVES.length; i++) {
    const w = OCEAN_WAVES[i];
    y += Math.sin((w.x * (x + offsetX) + w.z * (z + offsetZ)) * w.k + timeSec * w.w) * w.a;
  }
  return y;
}

export function createOceanMaterial(): THREE.ShaderMaterial {
  const f = (v: number) => v.toFixed(4);
  const sumGlsl = OCEAN_WAVES.map(
    (w) =>
      `{vec2 d=vec2(${f(w.x)},${f(w.z)});float a=dot(d,q)*${f(w.k)}+uTime*${f(w.w)};y+=sin(a)*${f(w.a)};s+=d*cos(a)*${f(w.a * w.k)};}`,
  ).join('');

  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uOffset: { value: new THREE.Vector2() },
      uSkyColor: { value: new THREE.Color(0xcfd8e3) },
      uSunDir: { value: new THREE.Vector3(-0.7, 0.4, -0.5).normalize() },
      uSunColor: { value: new THREE.Color(0xffd29d) },
      uBright: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute float jarak;
      uniform float uTime;
      uniform vec2 uOffset;
      varying vec3 vWorld;
      varying vec2 vQ;
      varying float vDist;
      void main() {
        vec3 p = position;
        vec2 q = p.xz + uOffset;
        vQ = q;
        vDist = jarak;
        float y = 0.0;
        vec2 s = vec2(0.0);
        ${sumGlsl}
        p.y += 0.28 + y * smoothstep(0.0, 24.0, jarak) * (1.0 - smoothstep(120.0, 360.0, length(p.xz)));
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uBright;
      uniform vec3 uSkyColor, uSunDir, uSunColor;
      varying vec3 vWorld;
      varying vec2 vQ;
      varying float vDist;

      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float nz(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y);
      }

      void main() {
        if (vDist < 0.0) discard;
        vec2 q = vQ;
        float y = 0.0;
        vec2 s = vec2(0.0);
        ${sumGlsl}
        float camDist = length(vWorld - cameraPosition);
        s += (vec2(nz(q * 1.4 + uTime * 0.85), nz(q * 1.4 - uTime * 0.75 + 9.0)) - 0.5) * 0.52 * (1.0 - smoothstep(45.0, 260.0, camDist));
        s += (vec2(nz(q * 3.8 - uTime * 1.2 + 3.1), nz(q * 3.8 + uTime * 1.05)) - 0.5) * 0.24 * (1.0 - smoothstep(20.0, 120.0, camDist));
        s *= 1.0 - 0.72 * smoothstep(140.0, 620.0, camDist);

        vec3 N = normalize(vec3(-s.x, 1.0, -s.y));
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 R = reflect(-V, N);

        float fresnel = 0.05 + 0.90 * pow(1.0 - max(dot(N, V), 0.0), 4.2);
        vec3 shallow = vec3(0.035, 0.34, 0.38);
        vec3 deep = vec3(0.008, 0.075, 0.19);
        vec3 water = mix(shallow, deep, smoothstep(5.0, 120.0, vDist)) * uBright;
        // Subtle wave-slope shadow and sunlit crest contrast
        float crest = clamp(0.88 + s.x * 0.55 - s.y * 0.45, 0.65, 1.22);
        water *= crest;
        vec3 col = mix(water, uSkyColor * 0.86, fresnel * 0.78);

        // Crisp sun glitter & soft sky shimmer on waves
        col += uSunColor * pow(max(dot(R, uSunDir), 0.0), 160.0) * 1.85 * uBright;
        col += uSkyColor * pow(max(dot(N, normalize(vec3(0.2, 1.0, 0.1))), 0.0), 28.0) * 0.08 * uBright;

        // Breaking shore foam & wet sand transition
        float foamNoise = nz(q * 0.9 + uTime * 0.3) * 0.6 + nz(q * 3.1 - uTime * 0.5) * 0.4;
        float surf1 = pow(0.5 + 0.5 * sin(vDist * 0.48 + uTime * 1.75 + nz(q * 0.07) * 4.5), 5.0) * (1.0 - smoothstep(6.0, 46.0, vDist));
        float surf2 = pow(0.5 + 0.5 * sin(vDist * 0.85 - uTime * 1.15 + nz(q * 0.12) * 3.0), 7.0) * (1.0 - smoothstep(4.0, 26.0, vDist)) * 0.75;
        float edge = 1.0 - smoothstep(0.6, 5.2 + 2.0 * sin(uTime * 1.2), vDist);
        float foam = clamp(max(max(surf1, surf2), edge) * smoothstep(0.24, 0.72, foamNoise) * 1.65, 0.0, 1.0);
        float wetSand = 1.0 - smoothstep(3.2, 6.2, vDist + 1.4 * sin(uTime * 0.85 + q.x * 0.07));

        col = mix(col, vec3(0.58, 0.48, 0.33) * (0.85 + 0.24 * nz(q * 5.0)) * uBright, wetSand);
        col = mix(col, vec3(0.95, 0.97, 0.99) * (0.3 + 0.7 * uBright), foam);
        col = mix(col, uSkyColor, smoothstep(260.0, 780.0, camDist));
        gl_FragColor = vec4(col, clamp(mix(0.78, 1.0, smoothstep(0.0, 10.0, vDist)) + foam + wetSand, 0.0, 1.0));
      }
    `,
  });
}
