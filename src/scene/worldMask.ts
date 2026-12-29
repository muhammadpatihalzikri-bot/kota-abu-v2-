import * as THREE from 'three';
import { DUNIA, type CountryEntry } from '../data/worldPolygons.ts';
import {
  clamp,
  deru3,
  EARTH_RADIUS,
  findCountryAtVec,
  isPolarSeaIce,
  RAD2DEG,
} from '../world/geo.ts';
import type { Vec3Like } from '../world/types.ts';

const MASK_W = 4096;
const MASK_H = 2048;

function traceCountry(ctx: CanvasRenderingContext2D, entry: CountryEntry, w: number, h: number) {
  const rings = entry[4];
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    for (let i = 0; i < ring.length; i += 2) {
      const x = (ring[i] / 36000 + 0.5) * w;
      const y = (0.5 - ring[i + 1] / 18000) * h;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
}

export class WorldMask {
  private readonly mask: Uint8Array;
  private greenlandMask: Uint8Array | null = null;
  private spaceGlobe: THREE.Group | null = null;

  constructor() {
    const c = document.createElement('canvas');
    c.width = MASK_W;
    c.height = MASK_H;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, MASK_W, MASK_H);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < DUNIA.length; i++) {
      ctx.beginPath();
      traceCountry(ctx, DUNIA[i], MASK_W, MASK_H);
      ctx.fill('evenodd');
    }
    const data = ctx.getImageData(0, 0, MASK_W, MASK_H).data;
    const out = new Uint8Array(MASK_W * MASK_H);
    for (let i = 0; i < out.length; i++) out[i] = data[i * 4];
    this.mask = out;
  }

  sampleElevation(u: Vec3Like): number {
    const x = (Math.atan2(-u.z, u.x) / (Math.PI * 2) + 0.5) * MASK_W - 0.5;
    const y = (0.5 - Math.asin(clamp(u.y, -1, 1)) / Math.PI) * MASK_H - 0.5;
    const X = Math.floor(x);
    const Y = Math.floor(y);
    const a = x - X;
    const b = y - Y;
    const at = (i: number, j: number) => {
      const jj = j < 0 ? 0 : j >= MASK_H ? MASK_H - 1 : j;
      const ii = ((i % MASK_W) + MASK_W) % MASK_W;
      return this.mask[jj * MASK_W + ii] / 255;
    };
    const m = (at(X, Y) * (1 - a) + at(X + 1, Y) * a) * (1 - b) + (at(X, Y + 1) * (1 - a) + at(X + 1, Y + 1) * a) * b;
    if (m > 0.5) {
      return (
        0.002 +
        Math.max(
          0,
          deru3(u.x * 40, u.y * 40, u.z * 40) * 0.6 + deru3(u.x * 130, u.y * 130, u.z * 130) * 0.4 - 0.52,
        ) *
          0.35
      );
    }
    return m < 0.01 ? -0.035 - deru3(u.x * 7, u.y * 7, u.z * 7) * 0.06 : -(0.5 - m) * 0.006;
  }

  isIce(u: Vec3Like, elev: number): boolean {
    const lat = Math.asin(clamp(u.y, -1, 1)) * RAD2DEG;
    const lon = Math.atan2(-u.z, u.x) * RAD2DEG;
    if (elev > 0) {
      const jitter = (deru3(u.x * 14, u.y * 14, u.z * 14) - 0.5) * 4;
      if (lat < -60 || lat + jitter > 75) return true;
      if (lat < 59) return false;
      if (!this.greenlandMask) {
        const k = document.createElement('canvas');
        k.width = 512;
        k.height = 256;
        const c = k.getContext('2d')!;
        c.fillStyle = '#fff';
        for (const n of DUNIA) {
          if (n[2] > 60 && n[1] > -60 && n[1] < -20) {
            c.beginPath();
            traceCountry(c, n, 512, 256);
            c.fill('evenodd');
          }
        }
        const raw = c.getImageData(0, 0, 512, 256).data;
        this.greenlandMask = new Uint8Array(512 * 256);
        for (let i = 0; i < this.greenlandMask.length; i++) this.greenlandMask[i] = raw[i * 4 + 3];
      }
      const gy = clamp(Math.floor((0.5 - lat / 180) * 256), 0, 255);
      const gx = ((Math.floor((lon / 360 + 0.5) * 512) % 512) + 512) % 512;
      return this.greenlandMask[gy * 512 + gx] > 128;
    }
    return isPolarSeaIce(lat, lon, u);
  }

  countryAt(u: Vec3Like): string {
    return findCountryAtVec(u, DUNIA, this.sampleElevation(u) < 0);
  }

  getOrCreateSpaceGlobe(aniso: number, isSoftwareGl: boolean): THREE.Group {
    if (this.spaceGlobe) return this.spaceGlobe;
    const g = new THREE.Group();
    const scale = isSoftwareGl ? 0.5 : 1;
    const W = Math.round(1024 * scale);
    const H = Math.round(512 * scale);

    const mix3 = (a: number[], b: number[], t: number) => {
      const k = clamp(t, 0, 1);
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    };

    const u = { x: 0, y: 0, z: 0 };
    const surfCanvas = document.createElement('canvas');
    surfCanvas.width = W;
    surfCanvas.height = H;
    const sc = surfCanvas.getContext('2d')!;
    const img = sc.createImageData(W, H);

    const specCanvas = document.createElement('canvas');
    specCanvas.width = W;
    specCanvas.height = H;
    const spc = specCanvas.getContext('2d')!;
    const spImg = spc.createImageData(W, H);

    for (let y = 0; y < H; y++) {
      const theta = ((y + 0.5) / H) * Math.PI;
      const st = Math.sin(theta);
      const ct = Math.cos(theta);
      let prev = 0;
      for (let x = 0; x < W; x++) {
        const phi = ((x + 0.5) / W) * Math.PI * 2;
        u.x = -Math.cos(phi) * st;
        u.y = ct;
        u.z = Math.sin(phi) * st;
        const v = this.sampleElevation(u);
        const n = deru3(u.x * 40, u.y * 40, u.z * 40);
        const m = deru3(u.x * 5 + 3, u.y * 5, u.z * 5);
        const absLat = Math.abs(u.y);
        let c: number[];
        let spec = 0;
        if (this.isIce(u, v)) {
          c = mix3([205, 218, 230], [248, 251, 255], n);
          spec = 60;
        } else if (v < 0) {
          c = mix3([16, 88, 156], [5, 28, 82], -v * 9);
          c = mix3([42, 168, 182], c, -v * 260);
          spec = 230;
        } else {
          c = mix3([46, 86, 42], [108, 126, 62], m * 2 - 0.5);
          c = mix3(c, [188, 158, 108], (1 - Math.abs(absLat - 0.38) * 6) * (m * 3 - 1));
          c = mix3(c, [118, 98, 78], (v - 0.07) * 12);
          c = mix3(c, [238, 240, 244], (v - 0.17) * 18 + (absLat - 0.82) * 9);
          c = mix3(c, [176, 162, 122], 1 - v * 260);
          const shade = 1 + clamp((v - prev) * 20, -0.28, 0.28) + (n - 0.5) * 0.2;
          c = [c[0] * shade, c[1] * shade, c[2] * shade];
        }
        prev = v;
        const idx = (y * W + x) * 4;
        img.data[idx] = clamp(c[0], 0, 255);
        img.data[idx + 1] = clamp(c[1], 0, 255);
        img.data[idx + 2] = clamp(c[2], 0, 255);
        img.data[idx + 3] = 255;
        spImg.data[idx] = spImg.data[idx + 1] = spImg.data[idx + 2] = spec;
        spImg.data[idx + 3] = 255;
      }
    }
    sc.putImageData(img, 0, 0);
    spc.putImageData(spImg, 0, 0);

    const surfTex = new THREE.CanvasTexture(surfCanvas);
    surfTex.colorSpace = THREE.SRGBColorSpace;
    surfTex.anisotropy = aniso;
    const specTex = new THREE.CanvasTexture(specCanvas);

    // Cloud layer
    const cw = Math.round(512 * scale);
    const ch = Math.round(256 * scale);
    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = cw;
    cloudCanvas.height = ch;
    const cc = cloudCanvas.getContext('2d')!;
    const cImg = cc.createImageData(cw, ch);
    for (let y = 0; y < ch; y++) {
      const theta = ((y + 0.5) / ch) * Math.PI;
      const st = Math.sin(theta);
      const ct = Math.cos(theta);
      for (let x = 0; x < cw; x++) {
        const phi = ((x + 0.5) / cw) * Math.PI * 2;
        const ux = -Math.cos(phi) * st;
        const uz = Math.sin(phi) * st;
        const wx = ux + (deru3(ux * 4, ct * 4, uz * 4) - 0.5) * 0.5;
        const wy = ct * 2.1;
        const wz = uz + (deru3(ux * 4 + 9, ct * 4, uz * 4) - 0.5) * 0.5;
        const a =
          deru3(wx * 5, wy * 5, wz * 5) * 0.55 +
          deru3(wx * 13, wy * 13, wz * 13) * 0.3 +
          deru3(wx * 31, wy * 31, wz * 31) * 0.15;
        const idx = (y * cw + x) * 4;
        cImg.data[idx] = cImg.data[idx + 1] = cImg.data[idx + 2] = 255;
        cImg.data[idx + 3] = clamp((a - 0.54) * 880, 0, 255);
      }
    }
    cc.putImageData(cImg, 0, 0);
    const cloudTex = new THREE.CanvasTexture(cloudCanvas);
    cloudTex.colorSpace = THREE.SRGBColorSpace;

    // Country borders & labels
    const bw = Math.round(2048 * scale);
    const bh = Math.round(1024 * scale);
    const bCanvas = document.createElement('canvas');
    bCanvas.width = bw;
    bCanvas.height = bh;
    const bc = bCanvas.getContext('2d')!;
    bc.strokeStyle = 'rgba(255,255,255,0.62)';
    bc.lineWidth = 1.2 * scale;
    for (const n of DUNIA) {
      bc.beginPath();
      traceCountry(bc, n, bw, bh);
      bc.stroke();
    }
    bc.textAlign = 'center';
    bc.lineJoin = 'round';
    bc.strokeStyle = 'rgba(6,10,18,0.8)';
    bc.fillStyle = '#f6f4ee';
    for (const n of DUNIA) {
      if (n[3] > 5) continue;
      const fs = Math.round((n[0] === 'Indonesia' ? 24 : n[3] < 3 ? 18 : n[3] < 5 ? 12 : 9) * scale);
      bc.font = `700 ${fs}px "Plus Jakarta Sans", sans-serif`;
      bc.lineWidth = Math.max(2, fs * 0.18);
      const px = (n[1] / 360 + 0.5) * bw;
      const py = (0.5 - n[2] / 180) * bh;
      bc.strokeText(n[0], px, py);
      bc.fillText(n[0], px, py);
    }
    const borderTex = new THREE.CanvasTexture(bCanvas);
    borderTex.colorSpace = THREE.SRGBColorSpace;

    const addSphere = (r: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 96, 64), mat);
      m.frustumCulled = false;
      g.add(m);
      return m;
    };

    addSphere(
      EARTH_RADIUS * 1.001,
      new THREE.MeshPhongMaterial({
        map: surfTex,
        specularMap: specTex,
        specular: 0x5c84b0,
        shininess: 26,
        fog: false,
      }),
    );
    const cloudMesh = addSphere(
      EARTH_RADIUS * 1.006,
      new THREE.MeshLambertMaterial({
        map: cloudTex,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
        fog: false,
      }),
    );
    cloudMesh.name = 'clouds';
    addSphere(
      EARTH_RADIUS * 1.009,
      new THREE.MeshBasicMaterial({
        map: borderTex,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    addSphere(
      EARTH_RADIUS * 1.028,
      new THREE.MeshBasicMaterial({
        color: 0x4f9dff,
        transparent: true,
        opacity: 0.24,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );

    g.position.y = -EARTH_RADIUS;
    g.visible = false;
    this.spaceGlobe = g;
    return g;
  }

  dispose() {
    if (!this.spaceGlobe) return;
    this.spaceGlobe.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mat = obj.material as THREE.MeshPhongMaterial;
        mat.map?.dispose();
        mat.specularMap?.dispose();
        mat.dispose();
      }
    });
    this.spaceGlobe = null;
  }
}
