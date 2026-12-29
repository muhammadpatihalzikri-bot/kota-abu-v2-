import * as THREE from 'three';
import { clamp, deru3, EARTH_RADIUS, isInBaliVec } from '../world/geo.ts';
import type { TimeLightingPreset } from './glUtils.ts';
import { buildCandiBentar } from './geometries.ts';
import { createOceanMaterial, sampleWaveHeight } from './skyAndWater.ts';
import { makeKutaSignTexture, makeSandTexture } from './textures.ts';
import type { WorldMask } from './worldMask.ts';

interface JukungBoat {
  group: THREE.Group;
  x: number;
  z: number;
  yaw: number;
  bobber: THREE.Mesh;
  lineGeo: THREE.BufferGeometry;
}

export const COAST_SETBACK_METERS = 30;

export class CoastlineSystem {
  readonly group = new THREE.Group();
  private readonly oceanMesh: THREE.Mesh;
  private readonly oceanMat: THREE.ShaderMaterial;
  private readonly oceanPos: Float32Array;
  private readonly oceanDist: Float32Array;
  private readonly oceanRadii: number[];
  private readonly sandMesh: THREE.Mesh;
  private readonly sandPos: Float32Array;
  private readonly sandCol: Float32Array;
  private readonly sandUv: Float32Array;
  private readonly propsGroup = new THREE.Group();
  private readonly boatsGroup = new THREE.Group();
  private boats: JukungBoat[] = [];
  private readonly templates: {
    warung: THREE.Group;
    loungers: THREE.Group;
    swimmers: THREE.Group;
    gate: THREE.Group;
    sign: THREE.Group;
    lifeguard: THREE.Group;
  };
  private readonly distCache = new Map<string, number>();
  private readonly NR = 96;
  private readonly NS = 120;
  private readonly NP = 97;
  private readonly matCache = new Map<number, THREE.MeshStandardMaterial>();
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedTex: THREE.Texture[] = [];

  // Scratch vectors (zero GC)
  private readonly tmpU = new THREE.Vector3();
  private readonly tmpA1 = new THREE.Vector3();
  private readonly tmpA2 = new THREE.Vector3();
  private readonly tmpEast = new THREE.Vector3();

  private refCenter = new THREE.Vector3(0, 1, 0);
  private refEast = new THREE.Vector3(1, 0, 0);
  private refNorth = new THREE.Vector3(0, 0, -1);

  constructor(aniso: number) {
    // Polar ocean mesh
    this.oceanRadii = [0];
    const rMax = 880;
    for (let i = 1; i <= this.NR; i++) {
      this.oceanRadii.push(
        Math.exp(Math.log(1.8) + ((Math.log(rMax) - Math.log(1.8)) * (i - 1)) / (this.NR - 1)) / EARTH_RADIUS,
      );
    }
    const count = (this.NR + 1) * (this.NS + 1);
    this.oceanPos = new Float32Array(count * 3);
    this.oceanDist = new Float32Array(count);
    const idx: number[] = [];
    for (let i = 0; i < this.NR; i++) {
      for (let j = 0; j < this.NS; j++) {
        const a = i * (this.NS + 1) + j;
        const b = a + this.NS + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const og = new THREE.BufferGeometry();
    og.setIndex(idx);
    og.setAttribute('position', new THREE.BufferAttribute(this.oceanPos, 3));
    og.setAttribute('jarak', new THREE.BufferAttribute(this.oceanDist, 1));
    this.oceanMat = createOceanMaterial();
    this.oceanMesh = new THREE.Mesh(og, this.oceanMat);
    this.oceanMesh.frustumCulled = false;
    this.oceanMesh.renderOrder = 2;
    this.group.add(this.oceanMesh);

    // Smooth blended sandy beach strip
    const sc = this.NP * this.NP;
    this.sandPos = new Float32Array(sc * 3);
    this.sandCol = new Float32Array(sc * 4);
    this.sandUv = new Float32Array(sc * 2);
    const sIdx: number[] = [];
    for (let i = 0; i < this.NP - 1; i++) {
      for (let j = 0; j < this.NP - 1; j++) {
        const a = i * this.NP + j;
        const b = a + this.NP;
        sIdx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setIndex(sIdx);
    sg.setAttribute('position', new THREE.BufferAttribute(this.sandPos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(this.sandCol, 4));
    sg.setAttribute('uv', new THREE.BufferAttribute(this.sandUv, 2));
    const sandTex = makeSandTexture(aniso);
    this.sharedTex.push(sandTex);
    this.sandMesh = new THREE.Mesh(
      sg,
      new THREE.MeshStandardMaterial({
        map: sandTex,
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.sandMesh.frustumCulled = false;
    this.sandMesh.receiveShadow = true;
    this.sandMesh.renderOrder = 1;
    this.group.add(this.sandMesh);

    this.group.add(this.propsGroup);
    this.group.add(this.boatsGroup);

    this.templates = this.createTemplates(aniso);
  }

  private mat(color: number, roughness = 0.84, metalness = 0.04): THREE.MeshStandardMaterial {
    const key = color * 100 + Math.round(roughness * 10);
    let m = this.matCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      this.matCache.set(key, m);
    }
    return m;
  }

  private addBox(
    g: THREE.Group,
    color: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    ry = 0,
    rz = 0,
  ) {
    const m = new THREE.Mesh(this.sharedGeos[0], this.mat(color));
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.set(0, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }

  private addCyl(
    g: THREE.Group,
    color: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rx = 0,
    rz = 0,
  ) {
    const m = new THREE.Mesh(this.sharedGeos[1], this.mat(color));
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.set(rx, 0, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }

  private addCone(g: THREE.Group, color: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) {
    const m = new THREE.Mesh(this.sharedGeos[2], this.mat(color));
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }

  private addSphere(g: THREE.Group, color: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) {
    const m = new THREE.Mesh(this.sharedGeos[3], this.mat(color));
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }

  private addUmbrella(g: THREE.Group, x: number, z: number, color: number) {
    this.addCyl(g, 0x734b2a, x, 1.25, z, 0.08, 2.5, 0.08);
    this.addCone(g, color, x, 2.45, z, 2.9, 0.62, 2.9);
    this.addCone(g, 0xf3ede0, x, 2.56, z, 1.4, 0.42, 1.4);
  }

  private addPerson(
    g: THREE.Group,
    x: number,
    z: number,
    pose: 'stand' | 'sit' | 'lie',
    skin: number,
    outfit: number,
    hair: number,
    yaw = 0,
  ) {
    const o = new THREE.Group();
    o.position.set(x, 0, z);
    o.rotation.y = yaw;
    if (pose === 'lie') {
      this.addCyl(o, skin, 0, 0.52, -0.25, 0.34, 0.48, 0.18, Math.PI / 2);
      this.addCyl(o, outfit, 0, 0.53, -0.02, 0.36, 0.28, 0.2, Math.PI / 2);
      this.addCyl(o, skin, -0.09, 0.5, 0.55, 0.14, 0.8, 0.14, Math.PI / 2);
      this.addCyl(o, skin, 0.09, 0.5, 0.55, 0.14, 0.8, 0.14, Math.PI / 2);
      this.addSphere(o, skin, 0, 0.56, -0.7, 0.26, 0.28, 0.26);
      this.addSphere(o, hair, 0, 0.62, -0.74, 0.28, 0.18, 0.28);
    } else {
      const sit = pose === 'sit';
      const y = sit ? 0.8 : 1.12;
      this.addSphere(o, outfit, 0, y, 0, 0.42, 0.58, 0.25);
      this.addSphere(o, skin, 0, y + 0.46, 0, 0.26, 0.28, 0.26);
      this.addSphere(o, hair, 0, y + 0.53, -0.02, 0.28, 0.19, 0.28);
      for (const s of [-0.11, 0.11]) {
        if (sit) {
          this.addCyl(o, 0x2c3948, s, 0.52, 0.18, 0.15, 0.44, 0.15, Math.PI / 2);
          this.addCyl(o, skin, s, 0.26, 0.38, 0.12, 0.48, 0.12);
        } else {
          this.addCyl(o, 0x2c3948, s, 0.66, 0, 0.16, 0.34, 0.16);
          this.addCyl(o, skin, s, 0.26, 0, 0.12, 0.5, 0.12);
        }
      }
    }
    g.add(o);
  }

  private createTemplates(aniso: number) {
    this.sharedGeos.push(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
      new THREE.ConeGeometry(0.5, 1, 10),
      new THREE.SphereGeometry(0.5, 9, 7),
    );

    const skinA = 0xa9704a;
    const skinB = 0x8a5636;
    const skinC = 0xeab696;
    const hairDark = 0x17120f;
    const hairBlond = 0xd4ae5c;

    // 1. Thatched-roof beach warung
    const warung = new THREE.Group();
    for (const x of [-2.5, 2.5]) {
      for (const z of [-13.5, -10.8]) this.addCyl(warung, 0x6e4727, x, 1.35, z, 0.18, 2.7, 0.18);
    }
    this.addCone(warung, 0xa8864c, 0, 3.35, -12.15, 8.2, 1.65, 5.2);
    this.addBox(warung, 0x7a4e2c, 0, 0.56, -11.4, 4.5, 1.12, 0.62);
    this.addBox(warung, 0x9c2e20, 0, 2.38, -10.7, 3.4, 0.44, 0.08);
    for (let i = 0; i < 5; i++) this.addSphere(warung, i % 2 ? 0x3b7d38 : 0xd49c24, -1.5 + i * 0.75, 1.24, -11.4, 0.28, 0.32, 0.28);
    this.addPerson(warung, 0, -12.4, 'stand', skinA, 0xeae4d6, hairDark);
    this.addUmbrella(warung, -3.4, -6.5, 0xa83226);
    this.addCyl(warung, 0x7a4e2c, -3.4, 0.76, -6.5, 1.2, 0.08, 1.2);
    this.addUmbrella(warung, 3.2, -5.2, 0x1c6e5a);
    this.addCyl(warung, 0x7a4e2c, 3.2, 0.76, -5.2, 1.2, 0.08, 1.2);
    this.addPerson(warung, -4.3, -6.5, 'sit', skinA, 0x2c639c, hairDark, Math.PI / 2);
    this.addPerson(warung, 4.1, -5.2, 'sit', skinB, 0xc88e28, hairDark, -Math.PI / 2);

    // 2. Beach loungers + surfboards
    const loungers = new THREE.Group();
    const specs: [number, number, number, number, number][] = [
      [-4.0, 0x1c5d87, skinC, hairBlond, 0xaa3025],
      [0.0, 0xc98c28, skinA, hairDark, 0x1a5c63],
      [4.0, 0xa83226, skinC, 0x8b4a26, 0x232a34],
    ];
    specs.forEach(([x, umb, sk, hr, suit], i) => {
      const z = -4.6 - (i % 2) * 1.4;
      this.addBox(loungers, 0x784e2c, x, 0.24, z, 0.94, 0.14, 2.05);
      this.addBox(loungers, [0x267c72, 0xf2ede0, 0xc85c42][i], x, 0.37, z, 0.84, 0.13, 1.92);
      this.addPerson(loungers, x, z, 'lie', sk, suit, hr);
      this.addUmbrella(loungers, x + 1.25, z - 1.15, umb);
    });
    // Surfboards planted in sand
    [0xeac452, 0x29a398, 0xd85c42].forEach((c, i) => {
      this.addSphere(loungers, c, 5.2 + i * 0.62, 1.15, -10.8, 0.48, 2.35, 0.11);
    });

    // 3. Swimmers bobbing in surf
    const swimmers = new THREE.Group();
    [
      [-3.8, 6.2, skinA, hairDark],
      [1.8, 5.4, skinC, hairBlond],
      [4.2, 9.6, skinB, hairDark],
    ].forEach(([x, z, sk, hr]) => {
      this.addSphere(swimmers, sk, x, 0.52, z, 0.54, 0.3, 0.32);
      this.addSphere(swimmers, sk, x, 0.82, z, 0.27, 0.28, 0.27);
      this.addSphere(swimmers, hr, x, 0.9, z - 0.02, 0.29, 0.19, 0.29);
      this.addCyl(swimmers, 0xe8f4f6, x, 0.36, z, 1.05, 0.03, 1.05);
    });

    // 4. Kuta candi bentar beachfront split gate
    const gate = buildCandiBentar(this.mat(0xa8553b, 0.88), this.mat(0xc9b896, 0.9));
    gate.scale.setScalar(1.65);

    // 5. KUTA BEACH PARADISE sign
    const sign = new THREE.Group();
    this.addBox(sign, 0x918d84, 0, 0.45, 0.5, 11.8, 0.9, 0.62);
    for (const x of [-4, -1.3, 1.3, 4]) this.addCyl(sign, 0x62676e, x, 1.8, 0, 0.12, 2.4, 0.12);
    const kutaTex = makeKutaSignTexture(aniso);
    this.sharedTex.push(kutaTex);
    const kutaPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 3.125),
      new THREE.MeshBasicMaterial({ map: kutaTex, alphaTest: 0.45, side: THREE.DoubleSide }),
    );
    kutaPlane.position.set(0, 2.6, -0.14);
    kutaPlane.rotation.y = Math.PI;
    sign.add(kutaPlane);

    // 6. Lifeguard station
    const lifeguard = new THREE.Group();
    this.addSphere(lifeguard, 0xebb824, -1, 0.28, 0, 0.78, 0.22, 3.3);
    this.addUmbrella(lifeguard, 1.6, 0, 0xc8241b);
    this.addCyl(lifeguard, 0xd8d8d8, 3.2, 1.25, 1.8, 0.07, 2.5, 0.07);
    this.addBox(lifeguard, 0xc8241b, 3.65, 2.2, 1.8, 0.9, 0.52, 0.04);
    this.addPerson(lifeguard, 0.4, -1.2, 'stand', skinB, 0xebb824, hairDark);

    return { warung, loungers, swimmers, gate, sign, lifeguard };
  }

  private buildJukung(hullColor: number, shirtColor: number): JukungBoat {
    const group = new THREE.Group();
    const shape = new THREE.Shape();
    shape.moveTo(0, 2.9);
    shape.quadraticCurveTo(0.82, 0.75, 0.52, -1.75);
    shape.lineTo(0, -2.6);
    shape.lineTo(-0.52, -1.75);
    shape.quadraticCurveTo(-0.82, 0.75, 0, 2.9);
    const hullGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.46,
      bevelEnabled: true,
      bevelSize: 0.07,
      bevelThickness: 0.09,
    })
      .rotateX(Math.PI / 2)
      .translate(0, 0.46, 0);
    const hull = new THREE.Mesh(hullGeo, this.mat(hullColor, 0.45, 0.1));
    hull.castShadow = true;
    group.add(hull);
    this.addBox(group, 0x764828, 0, 0.56, -0.1, 0.72, 0.06, 3.3);
    // Bamboo outriggers (cadik)
    for (const x of [-1.85, 1.85]) this.addCyl(group, 0xb89a5c, x, 0.18, 0, 0.18, 4.3, 0.18, Math.PI / 2);
    for (const z of [-1.15, 1.2]) this.addCyl(group, 0xb89a5c, 0, 0.42, z, 0.09, 3.7, 0.09, 0, Math.PI / 2);
    // Fisherman with conical caping hat
    this.addCyl(group, shirtColor, 0, 1.05, -0.45, 0.36, 0.62, 0.3);
    this.addSphere(group, 0xa8704a, 0, 1.54, -0.45, 0.28, 0.3, 0.28);
    this.addCone(group, 0xc9a864, 0, 1.72, -0.45, 0.82, 0.24, 0.82);

    const tip = new THREE.Vector3(2.8, 2.2, 0.3);
    const rodStart = new THREE.Vector3(0.35, 0.98, -0.35);
    const rodDir = tip.clone().sub(rodStart);
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.032, rodDir.length(), 5),
      this.mat(0x6e4424),
    );
    rod.position.copy(rodStart).addScaledVector(rodDir, 0.5);
    rod.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, rodDir.normalize());
    group.add(rod);

    const bobber = new THREE.Mesh(this.sharedGeos[3], this.mat(0xd9321c, 0.35));
    bobber.scale.setScalar(0.16);
    bobber.position.set(3.8, 0, 0.55);
    group.add(bobber);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([tip, bobber.position.clone()]);
    group.add(new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xeaeaea })));

    return { group, x: 0, z: 0, yaw: 0, bobber, lineGeo };
  }

  /** Signed approximate meters from shore (+ = water, - = land). */
  shoreDistance(x: number, z: number, mask: WorldMask): number {
    const gx = Math.round(x / 4) * 4;
    const gz = Math.round(z / 4) * 4;
    const key = `${gx},${gz}`;
    const cached = this.distCache.get(key);
    if (cached !== undefined) return cached;

    const evalAt = (a: number, c: number) => {
      this.tmpU
        .copy(this.refCenter)
        .addScaledVector(this.refEast, a / EARTH_RADIUS)
        .addScaledVector(this.refNorth, -c / EARTH_RADIUS)
        .normalize();
      return mask.sampleElevation(this.tmpU);
    };
    const v = evalAt(gx, gz);
    let d: number;
    if (Math.abs(v) > 0.02) {
      d = v < 0 ? 120 : -120;
    } else {
      const gxVal = evalAt(gx + 3, gz) - v;
      const gzVal = evalAt(gx, gz + 3) - v;
      d = (-v * 3) / Math.max(1e-9, Math.hypot(gxVal, gzVal));
    }
    this.distCache.set(key, d);
    return d;
  }

  isTooCloseToCoast(x: number, z: number, mask: WorldMask): boolean {
    if (Math.hypot(x, z) > 580) return false;
    return this.shoreDistance(x, z, mask) > -COAST_SETBACK_METERS;
  }

  rebuild(center: THREE.Vector3, north: THREE.Vector3, mask: WorldMask, isBaliOverride?: boolean): boolean {
    this.refCenter.copy(center);
    this.refNorth.copy(north);
    this.refEast.crossVectors(north, center).normalize();
    this.distCache.clear();

    const step = 3 / EARTH_RADIUS;
    const boatCandidates: [number, number][] = [];
    let hasWaterNear = false;

    for (let i = 0; i <= this.NR; i++) {
      const c = Math.cos(this.oceanRadii[i]);
      const s = Math.sin(this.oceanRadii[i]);
      for (let j = 0; j <= this.NS; j++) {
        const a = (j / this.NS) * Math.PI * 2;
        const x = Math.sin(a) * s;
        const z = -Math.cos(a) * s;
        const k = i * (this.NS + 1) + j;
        this.tmpU.copy(center).multiplyScalar(c).addScaledVector(this.refEast, x).addScaledVector(north, -z);
        const v = mask.sampleElevation(this.tmpU);
        let jr = 999;
        if (Math.abs(v) < 0.02) {
          this.tmpA1.copy(this.tmpU).addScaledVector(this.refEast, step);
          this.tmpA2.copy(this.tmpU).addScaledVector(north, step);
          const gx = mask.sampleElevation(this.tmpA1) - v;
          const gz = mask.sampleElevation(this.tmpA2) - v;
          jr = -v / Math.max(1e-9, Math.hypot(gx, gz) / 3);
        }
        if (v > 0 || mask.isIce(this.tmpU, v)) jr = -4;
        jr = clamp(jr, -999, 999);
        this.oceanPos[k * 3] = x * EARTH_RADIUS;
        this.oceanPos[k * 3 + 1] = (c - 1) * EARTH_RADIUS;
        this.oceanPos[k * 3 + 2] = z * EARTH_RADIUS;
        this.oceanDist[k] = jr;
        if (jr > 0) hasWaterNear = true;
        if (jr > 12 && jr < 62 && c > Math.cos(340 / EARTH_RADIUS)) {
          boatCandidates.push([x * EARTH_RADIUS, z * EARTH_RADIUS]);
        }
      }
    }
    this.oceanMesh.geometry.attributes.position.needsUpdate = true;
    this.oceanMesh.geometry.attributes.jarak.needsUpdate = true;
    this.oceanMat.uniforms.uOffset.value.set((center.x * EARTH_RADIUS) % 1000, (center.z * EARTH_RADIUS) % 1000);

    // Clear old boats & beach props
    this.boatsGroup.clear();
    this.boats = [];
    this.propsGroup.clear();

    if (!hasWaterNear) {
      this.oceanMesh.visible = false;
      this.sandMesh.visible = false;
      return false;
    }

    // Populate smooth blended sand mesh
    let hasSand = false;
    const half = ((this.NP - 1) / 2) * 5;
    for (let i = 0; i < this.NP; i++) {
      for (let j = 0; j < this.NP; j++) {
        const x = -half + i * 5;
        const z = -half + j * 5;
        const k = i * this.NP + j;
        const d = this.shoreDistance(x, z, mask);
        const n = deru3(x * 0.08, z * 0.08, 3);
        const wet = clamp((d + 7) / 6, 0, 1);
        const alpha = clamp((d + 28 + (n - 0.5) * 14) / 9, 0, 1) * clamp((2.5 - d) / 2.5, 0, 1);
        if (alpha > 0.05) hasSand = true;
        this.sandPos[k * 3] = x;
        this.sandPos[k * 3 + 1] = 0.16 - (x * x + z * z) / (2 * EARTH_RADIUS);
        this.sandPos[k * 3 + 2] = z;
        this.sandUv[k * 2] = x / 10;
        this.sandUv[k * 2 + 1] = z / 10;
        this.sandCol[k * 4] = 0.92 - 0.34 * wet;
        this.sandCol[k * 4 + 1] = 0.78 - 0.3 * wet;
        this.sandCol[k * 4 + 2] = 0.54 - 0.22 * wet;
        this.sandCol[k * 4 + 3] = alpha;
      }
    }
    this.sandMesh.geometry.attributes.position.needsUpdate = true;
    this.sandMesh.geometry.attributes.color.needsUpdate = true;
    this.sandMesh.geometry.attributes.uv.needsUpdate = true;
    this.sandMesh.geometry.computeVertexNormals();
    this.sandMesh.visible = hasSand;

    // Place bobbing jukung fishing boats
    boatCandidates.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
    const hullCols = [0x1c6391, 0xb23628, 0xe8e1cf, 0x26754d, 0xc88a28, 0x334d75];
    const shirtCols = [0xe4dfd3, 0x2b6298, 0xc84632];
    for (const [bx, bz] of boatCandidates) {
      if (this.boats.length >= 5) break;
      if (this.boats.some((b) => Math.hypot(b.x - bx, b.z - bz) < 32)) continue;
      const idxB = this.boats.length;
      const boat = this.buildJukung(hullCols[idxB % hullCols.length], shirtCols[idxB % shirtCols.length]);
      boat.x = bx;
      boat.z = bz;
      boat.yaw = idxB * 2.1 + 0.5;
      this.boatsGroup.add(boat.group);
      this.boats.push(boat);
    }

    // Place beach scenes along the shoreline
    if (hasSand) {
      const isBali = isBaliOverride ?? isInBaliVec(center);
      const slots: [number, number, number, number][] = [];
      const evalAt = (x: number, z: number) => {
        this.tmpEast.copy(this.refEast);
        this.tmpU
          .copy(center)
          .addScaledVector(this.tmpEast, x / EARTH_RADIUS)
          .addScaledVector(north, -z / EARTH_RADIUS)
          .normalize();
        return mask.sampleElevation(this.tmpU);
      };
      for (let x = -180; x <= 180; x += 10) {
        for (let z = -180; z <= 180; z += 10) {
          const v = evalAt(x, z);
          if (Math.abs(v) > 0.02) continue;
          const gx = evalAt(x + 3, z) - v;
          const gz = evalAt(x, z + 3) - v;
          const gm = Math.hypot(gx, gz);
          if (gm < 1e-9) continue;
          const jr = (-v * 3) / gm;
          if (Math.abs(jr) > 6) continue;
          const dx = -gx / gm;
          const dz = -gz / gm;
          slots.push([x - dx * jr, z - dz * jr, dx, dz]);
        }
      }
      slots.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
      const chosen: [number, number][] = [];
      for (const [sx, sz, dx, dz] of slots) {
        if (chosen.length >= 12) break;
        if (Math.hypot(sx, sz) < 10 || chosen.some((o) => Math.hypot(o[0] - sx, o[1] - sz) < 18)) continue;
        const n = chosen.length;
        chosen.push([sx, sz]);
        const yaw = Math.atan2(dx, dz);
        const place = (tpl: THREE.Group, fwd: number, side: number) => {
          const clone = tpl.clone();
          const X = sx + dx * fwd + dz * side;
          const Z = sz + dz * fwd - dx * side;
          clone.position.set(X, 0.16 - (X * X + Z * Z) / (2 * EARTH_RADIUS), Z);
          clone.rotation.y = yaw;
          this.propsGroup.add(clone);
        };
        place(n % 2 === 0 ? this.templates.loungers : this.templates.warung, 0, 0);
        if (n % 2 === 0) place(this.templates.swimmers, 0, 0);
        if (isBali) {
          if (n === 1 || n === 6) place(this.templates.gate, -23, 0);
          if (n === 0 || n === 3) place(this.templates.sign, -12, -9);
          if (n === 2 || n === 5) place(this.templates.lifeguard, -2, 6);
        }
      }
    }

    return hasSand;
  }

  update(timeSec: number, offsetX: number, offsetZ: number, altitude: number, preset: TimeLightingPreset) {
    const visible = altitude < 2800;
    this.group.visible = visible;
    if (!visible) return;

    this.group.position.set(offsetX, 0, offsetZ);
    this.oceanMat.uniforms.uTime.value = timeSec;
    this.oceanMat.uniforms.uSkyColor.value.setHex(preset.skyHorizon);
    this.oceanMat.uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    this.oceanMat.uniforms.uSunColor.value.setHex(preset.sunColor);
    this.oceanMat.uniforms.uBright.value = preset.id === 'malam' ? 0.28 : clamp(preset.sunIntensity / 2.2, 0.5, 1.15);

    const uOff = this.oceanMat.uniforms.uOffset.value;
    this.propsGroup.visible = altitude < 580;
    this.sandMesh.visible = altitude < 1600;
    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      const dx = Math.sin(b.yaw) * 2;
      const dz = Math.cos(b.yaw) * 2;
      const y0 = sampleWaveHeight(b.x, b.z, uOff.x, uOff.y, timeSec) * 0.78;
      const yF = sampleWaveHeight(b.x + dx, b.z + dz, uOff.x, uOff.y, timeSec) * 0.78;
      const yB = sampleWaveHeight(b.x - dx, b.z - dz, uOff.x, uOff.y, timeSec) * 0.78;
      const yL = sampleWaveHeight(b.x + dz, b.z - dx, uOff.x, uOff.y, timeSec) * 0.78;
      const yR = sampleWaveHeight(b.x - dz, b.z + dx, uOff.x, uOff.y, timeSec) * 0.78;
      b.group.position.set(b.x, -(b.x * b.x + b.z * b.z) / (2 * EARTH_RADIUS) + 0.18 + y0, b.z);
      b.group.rotation.set(-Math.atan((yF - yB) / 4), b.yaw, Math.atan((yL - yR) / 4), 'YXZ');
      const by = -0.08 + Math.sin(timeSec * 3.0 + b.x) * 0.05;
      b.bobber.position.y = by;
      const posAttr = b.lineGeo.attributes.position as THREE.BufferAttribute;
      posAttr.setXYZ(1, 3.8, by, 0.55);
      posAttr.needsUpdate = true;
    }
  }

  dispose() {
    this.oceanMesh.geometry.dispose();
    this.oceanMat.dispose();
    this.sandMesh.geometry.dispose();
    (this.sandMesh.material as THREE.Material).dispose();
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedTex.forEach((t) => t.dispose());
    this.matCache.forEach((m) => m.dispose());
  }
}
