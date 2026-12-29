import * as THREE from 'three';
import { clamp, fbm3 } from '../world/geo.ts';
import type { ClassicHudSnapshot } from '../world/types.ts';
import {
  buildBranchingTrunk,
  buildLeafCrown,
  buildSedanBody,
  buildSedanCabin,
  buildWheelGeo,
} from './geometries.ts';
import type { AudioSfx } from './glUtils.ts';
import { makeBarkTextures, makeCamoTexture, makeFacadePbr, makeLeafSprigTexture } from './textures.ts';

const RP = 60;
const BEST_KEY = 'kota_abu_best_score';

interface Obstacle {
  n: THREE.Vector3;
  angle: number;
}

interface ClassicCar {
  group: THREE.Group;
  n: THREE.Vector3;
  dir: THREE.Vector3;
  speed: number;
}

interface ClassicBarrel {
  mesh: THREE.Mesh;
  n: THREE.Vector3;
  fuse: number;
  respawn: number;
}

interface ClassicEnemy {
  group: THREE.Group;
  ghost: THREE.Mesh | null;
  ghostN: THREE.Vector3;
  n: THREE.Vector3;
  dir: THREE.Vector3;
  hp: number;
  kind: 'chaser' | 'flanker' | 'quantum';
  linked: ClassicEnemy | null;
  flash: number;
  cooldown: number;
  telegraph: number;
  orbitSign: number;
  knock: THREE.Vector3;
}

interface FallingEnemy {
  group: THREE.Group;
  timer: number;
}

interface ClassicGrenade {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  fuse: number;
}

interface FxTracer {
  obj: THREE.Object3D;
  life: number;
}

export const CLASSIC_JOBS = [
  { id: 0, name: 'AbuFood', step0: 'Ambil pesanan di restoran', step1: 'Antar ke pelanggan', pay: 28 },
  { id: 1, name: 'Ojek', step0: 'Jemput penumpang', step1: 'Antar ke tujuan', pay: 25 },
  { id: 2, name: 'Kurir', step0: 'Ambil paket gudang', step1: 'Kirim ke alamat', pay: 32 },
  { id: 3, name: 'Pemadam', step0: 'Menuju titik api', step1: 'Padamkan kebakaran', pay: 48 },
  { id: 4, name: 'Ambulans', step0: 'Jemput pasien', step1: 'Bawa ke klinik', pay: 45 },
  { id: 5, name: 'Sampah', step0: 'Angkut sampah blok', step1: 'Buang ke depo', pay: 30 },
  { id: 6, name: 'Petani', step0: 'Panen hasil kebun', step1: 'Setor ke pasar', pay: 26 },
  { id: 7, name: 'Polisi', step0: 'Patroli titik laporan', step1: 'Amankan lokasi', pay: 42 },
] as const;

export class GlobeGame {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly isSoftwareGl: boolean;
  private readonly sfx: AudioSfx;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly clouds: THREE.Mesh;
  private readonly stars: THREE.Points;
  private readonly facadeMats: THREE.MeshStandardMaterial[] = [];
  private readonly weaponGroup = new THREE.Group();
  private readonly weaponFlash: THREE.Mesh;
  private readonly jobBeacon: THREE.Mesh;

  private readonly continents = [
    [0, 1, 0, 0.72],
    [1, 0.1, 0.2, 0.36],
    [-0.8, 0.2, 0.6, 0.34],
    [-0.3, -0.1, -1, 0.36],
    [0.6, -0.6, -0.6, 0.27],
    [-0.6, -0.7, 0.1, 0.24],
  ].map(([x, y, z, r]) => ({ p: new THREE.Vector3(x, y, z).normalize(), r }));

  private obstacles: Obstacle[] = [];
  private hitMeshes: THREE.Object3D[] = [];
  private cars: ClassicCar[] = [];
  private barrels: ClassicBarrel[] = [];
  private enemies: ClassicEnemy[] = [];
  private falling: FallingEnemy[] = [];
  private grenades: ClassicGrenade[] = [];
  private tracers: FxTracer[] = [];

  private readonly enemyGeoBody: THREE.BufferGeometry;
  private readonly enemyGeoHead: THREE.BufferGeometry;
  private readonly ghostMat: THREE.MeshBasicMaterial;
  private readonly camoMat: THREE.MeshStandardMaterial;

  // Player state
  private n = new THREE.Vector3(0, 1, 0);
  private fwd = new THREE.Vector3(0, 0, -1);
  private pitch = 0;
  private height = 0;
  private vy = 0;
  private walkDist = 0;
  private recoil = 0;
  private trauma = 0;
  private hitstop = 0;
  private flashTimer = 0;

  private hp = 100;
  private ammo = 30;
  private reloadTimer = 0;
  private fireCooldown = 0;
  private grenadesLeft = 3;
  private wave = 0;
  private score = 0;
  private bestScore = 0;
  private cash = 0;
  private peaceful = false;
  private inSpace = false;
  private activeCar: ClassicCar | null = null;
  private activeJob = -1;
  private jobStage = 0;
  private jobTarget: THREE.Vector3 | null = null;
  private statusMsg = '';
  private statusTimer = 0;
  private dayPhase = 0.28; // starts warm daytime
  private waveDelay = 1.0;

  readonly held = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    fire: false,
  };

  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly raycaster = new THREE.Raycaster();
  private readonly planetSphere = new THREE.Sphere(new THREE.Vector3(), RP);
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpC = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly skyDay = new THREE.Color(0x6e9bc9);
  private readonly skyDusk = new THREE.Color(0xc98b5b);
  private readonly skyNight = new THREE.Color(0x060a14);

  constructor(
    renderer: THREE.WebGLRenderer,
    isSoftwareGl: boolean,
    maxAniso: number,
    envMap: THREE.Texture,
    sfx: AudioSfx,
  ) {
    this.renderer = renderer;
    this.isSoftwareGl = isSoftwareGl;
    this.sfx = sfx;

    try {
      this.bestScore = Number(window.localStorage.getItem(BEST_KEY) || '0') || 0;
    } catch {
      this.bestScore = 0;
    }

    this.scene = new THREE.Scene();
    this.scene.background = this.skyDay.clone();
    this.scene.environment = envMap;
    this.scene.environmentIntensity = 0.72;

    const w = Math.max(1, renderer.domElement.clientWidth || window.innerWidth);
    const h = Math.max(1, renderer.domElement.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(70, w / h, 0.12, 650);

    this.hemiLight = new THREE.HemisphereLight(0xbcd8ff, 0x4f4538, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe4bc, 2.2);
    this.sunLight.position.set(100, 120, 60);
    if (!isSoftwareGl) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      Object.assign(this.sunLight.shadow.camera, { left: -65, right: 65, top: 65, bottom: -65, near: 10, far: 300 });
      this.sunLight.shadow.bias = -0.0005;
    }
    this.scene.add(this.sunLight);

    // Procedural planet mesh
    const { map, rough } = this.buildPlanetTextures();
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(RP, 112, 84),
      new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 1, metalness: 0.04, color: 0xffffff }),
    );
    planet.receiveShadow = true;
    this.scene.add(planet);

    // Soft atmosphere & cloud ring
    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = 512;
    cloudCanvas.height = 256;
    const cg = cloudCanvas.getContext('2d')!;
    cg.fillStyle = 'rgba(255,255,255,0)';
    cg.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 160; i++) {
      cg.fillStyle = `rgba(255,255,255,${(0.18 + Math.random() * 0.36).toFixed(2)})`;
      cg.beginPath();
      cg.ellipse(Math.random() * 512, Math.random() * 256, 12 + Math.random() * 34, 4 + Math.random() * 12, 0, 0, Math.PI * 2);
      cg.fill();
    }
    const cloudTex = new THREE.CanvasTexture(cloudCanvas);
    cloudTex.colorSpace = THREE.SRGBColorSpace;
    this.clouds = new THREE.Mesh(
      new THREE.SphereGeometry(RP + 18, 48, 32),
      new THREE.MeshLambertMaterial({ map: cloudTex, transparent: true, opacity: 0.65, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.scene.add(this.clouds);

    // Starfield
    const starPos = new Float32Array(700 * 3);
    for (let i = 0; i < 700; i++) {
      this.tmpA.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize().multiplyScalar(280 + Math.random() * 180);
      starPos[i * 3] = this.tmpA.x;
      starPos[i * 3 + 1] = this.tmpA.y;
      starPos[i * 3 + 2] = this.tmpA.z;
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(sGeo, new THREE.PointsMaterial({ color: 0xf4f7ff, size: 1.4, transparent: true, opacity: 0.1 }));
    this.scene.add(this.stars);

    // Upgraded PBR city buildings on planet surface
    const styles = ['stucco_warm', 'brick_terracotta', 'glass_curtain', 'limestone_paris'] as const;
    for (const st of styles) {
      const pbr = makeFacadePbr(st, maxAniso);
      this.facadeMats.push(
        new THREE.MeshStandardMaterial({
          map: pbr.map,
          roughnessMap: pbr.ormMap,
          metalnessMap: pbr.ormMap,
          bumpMap: pbr.bumpMap,
          bumpScale: 0.04,
          emissiveMap: pbr.emissiveMap,
          emissive: new THREE.Color(0xffdfa8),
          emissiveIntensity: 0,
          roughness: 1,
          metalness: 1,
          color: 0xffffff,
        }),
      );
    }

    const roofMat = new THREE.MeshStandardMaterial({ color: 0x5c5852, roughness: 0.88 });
    const terraRoof = new THREE.MeshStandardMaterial({ color: 0x9b4832, roughness: 0.85 });
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const hip = new THREE.CylinderGeometry(0.24, 0.72, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0);

    for (let i = 0; i < 210; i++) {
      const c = this.continents[i < 130 ? 0 : (i % this.continents.length)];
      const u = this.randomNear(c.p, c.r * 0.88);
      if (!this.isLand(u) || u.angleTo(this.up) < 0.16) continue;
      const w = 2.4 + Math.random() * 2.4;
      const d = 2.4 + Math.random() * 2.4;
      const rad = Math.max(w, d) * 0.65;
      if (this.obstacles.some((o) => u.angleTo(o.n) < o.angle + rad / RP)) continue;
      const nearCenter = u.angleTo(this.up) < 0.34;
      const floors = nearCenter ? 2 + Math.floor(Math.random() * 6) : 1 + Math.floor(Math.random() * 3);
      const h = floors * 1.65;

      const g = new THREE.Group();
      const body = new THREE.Mesh(box, this.facadeMats[i % this.facadeMats.length]);
      body.scale.set(w, h, d);
      body.castShadow = !isSoftwareGl;
      body.receiveShadow = true;
      g.add(body);

      if (floors <= 3 && i % 2 === 0) {
        const rf = new THREE.Mesh(hip, terraRoof);
        rf.position.y = h;
        rf.scale.set(w + 0.5, 1.4, d + 0.5);
        g.add(rf);
      } else {
        const rf = new THREE.Mesh(box, roofMat);
        rf.position.y = h;
        rf.scale.set(w + 0.28, 0.3, d + 0.28);
        g.add(rf);
      }
      this.plant(u, g, rad, true);
    }

    // Realistic branching trees on continents
    const trunkGeo = buildBranchingTrunk();
    const crownGeo = buildLeafCrown(false);
    const bark = makeBarkTextures(maxAniso);
    const trunkMat = new THREE.MeshStandardMaterial({ map: bark.map, color: 0xffffff, roughness: 0.94 });
    const leafTex = makeLeafSprigTexture(maxAniso);
    const leafMat = new THREE.MeshStandardMaterial({
      map: leafTex,
      color: 0xffffff,
      alphaTest: 0.42,
      vertexColors: true,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 160; i++) {
      const c = this.continents[i % this.continents.length];
      const u = this.randomNear(c.p, c.r * 0.96);
      if (!this.isLand(u) || u.y < -0.9 || u.angleTo(this.up) < 0.14) continue;
      if (this.obstacles.some((o) => u.angleTo(o.n) < o.angle + 1.0 / RP)) continue;
      const g = new THREE.Group();
      const s = 1.6 + Math.random() * 1.4;
      const tr = new THREE.Mesh(trunkGeo, trunkMat);
      tr.scale.set(s * 0.2, s * 0.58, s * 0.2);
      const cr = new THREE.Mesh(crownGeo, leafMat);
      cr.position.y = s * 0.28;
      cr.scale.setScalar(s * 0.78);
      g.add(tr, cr);
      this.plant(u, g, 0.65, false);
    }

    // Drivable sleek cars
    const carBodyGeo = buildSedanBody().rotateY(-Math.PI / 2).scale(0.75, 0.75, 0.75);
    const carCabGeo = buildSedanCabin().rotateY(-Math.PI / 2).scale(0.75, 0.75, 0.75);
    const wheelGeo = buildWheelGeo(0.26, 0.18).rotateY(Math.PI / 2);
    const carCols = [0xc94230, 0x2b6296, 0xe8e4d8, 0xd49c24, 0x2a7a56, 0x3b4048];
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x16222c, roughness: 0.08, metalness: 0.85 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.9 });
    for (let i = 0; i < 6; i++) {
      const u = this.findFreeSpot(this.up, i < 2 ? 0.12 : 0.45, 2.0);
      if (!u) continue;
      const g = new THREE.Group();
      const b = new THREE.Mesh(carBodyGeo, new THREE.MeshStandardMaterial({ color: carCols[i], roughness: 0.24, metalness: 0.5 }));
      const cb = new THREE.Mesh(carCabGeo, glassMat);
      g.add(b, cb);
      for (const x of [-0.66, 0.66]) {
        for (const z of [-0.98, 0.98]) {
          const wh = new THREE.Mesh(wheelGeo, tireMat);
          wh.position.set(x, 0.26, z);
          g.add(wh);
        }
      }
      const dir = new THREE.Vector3(0, 0, -1).projectOnPlane(u).normalize();
      this.placeOnSurface(g, u, dir);
      this.scene.add(g);
      this.cars.push({ group: g, n: u, dir, speed: 0 });
    }

    // Explosive barrels
    const barrelGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.15, 10).translate(0, 0.575, 0);
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0xc22b1e, roughness: 0.45, metalness: 0.35 });
    for (let i = 0; i < 18; i++) {
      const u = this.findFreeSpot(this.up, 0.45, 1.2);
      if (!u) continue;
      const m = new THREE.Mesh(barrelGeo, barrelMat);
      m.position.copy(u).multiplyScalar(RP);
      m.quaternion.setFromUnitVectors(this.up, u);
      m.userData.barrelIndex = this.barrels.length;
      this.scene.add(m);
      this.barrels.push({ mesh: m, n: u, fuse: 0, respawn: 0 });
    }

    // Job beacon marker
    this.jobBeacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.85, 22, 12, 1, true).translate(0, 11, 0),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.jobBeacon.visible = false;
    this.scene.add(this.jobBeacon);

    // First-person rifle model attached to camera
    const gunMetal = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.38, metalness: 0.72 });
    const gunWood = new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.72 });
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.48), gunMetal);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.42, 8).rotateX(Math.PI / 2), gunMetal);
    barrel.position.set(0, 0.02, -0.38);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.24), gunWood);
    stock.position.set(0, -0.02, 0.3);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.09), gunMetal);
    mag.position.set(0, -0.13, -0.06);
    mag.rotation.x = 0.2;
    this.weaponFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 6, 5),
      new THREE.MeshBasicMaterial({ color: 0xffcc66 }),
    );
    this.weaponFlash.position.set(0, 0.02, -0.62);
    this.weaponFlash.visible = false;
    this.weaponGroup.add(receiver, barrel, stock, mag, this.weaponFlash);
    this.weaponGroup.position.set(0.24, -0.22, -0.45);
    this.camera.add(this.weaponGroup);
    this.scene.add(this.camera);

    // Shared enemy meshes
    this.enemyGeoBody = new THREE.CapsuleGeometry(0.28, 0.85, 4, 8).translate(0, 0.88, 0);
    this.enemyGeoHead = new THREE.SphereGeometry(0.2, 10, 8).translate(0, 1.68, 0);
    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0x55d8ff, transparent: true, opacity: 0.42, wireframe: true });
    this.camoMat = new THREE.MeshStandardMaterial({ map: makeCamoTexture(), color: 0xffffff, roughness: 0.85 });

    this.resetRun();
  }

  private ripple(u: THREE.Vector3): number {
    return (Math.sin(u.x * 11) + Math.sin(u.y * 13 + u.x * 5) + Math.sin(u.z * 9 + u.y * 7)) * 0.035;
  }

  private isLand(u: THREE.Vector3): boolean {
    if (u.y < -0.92 || u.y > 0.975) return true;
    const rp = this.ripple(u);
    return this.continents.some((c) => u.angleTo(c.p) < c.r + rp);
  }

  private buildPlanetTextures() {
    const W = 512;
    const H = 256;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    const img = g.createImageData(W, H);

    const cr = document.createElement('canvas');
    cr.width = W;
    cr.height = H;
    const gr = cr.getContext('2d')!;
    const rImg = gr.createImageData(W, H);

    const u = new THREE.Vector3();
    const mix = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);

    for (let y = 0; y < H; y++) {
      const theta = ((y + 0.5) / H) * Math.PI;
      for (let x = 0; x < W; x++) {
        const phi = ((x + 0.5) / W) * Math.PI * 2;
        u.set(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta));
        const ice = u.y < -0.92;
        const land = this.isLand(u);
        const a = fbm3(u, 6);
        const k = (fbm3(u, 28) - 0.5) * 34;
        let r = 0;
        let gg = 0;
        let b = 0;
        let rough = 235;
        if (ice) {
          r = 224;
          gg = 232;
          b = 238;
          rough = 180;
        } else if (!land) {
          r = mix(18, 38, a);
          gg = mix(54, 96, a);
          b = mix(86, 126, a);
          rough = 72;
        } else if (u.angleTo(this.up) < 0.36) {
          // Subtle urban road-and-earth base on main city continent
          r = mix(106, 122, a);
          gg = mix(104, 114, a);
          b = mix(94, 102, a);
          rough = 230;
        } else {
          r = mix(64, 118, (a - 0.32) * 3);
          gg = mix(90, 120, (a - 0.32) * 3);
          b = mix(46, 68, (a - 0.32) * 3);
          rough = 240;
        }
        const m = land ? k : k * 0.2;
        const i = (y * W + x) * 4;
        img.data[i] = clamp(r + m, 0, 255);
        img.data[i + 1] = clamp(gg + m, 0, 255);
        img.data[i + 2] = clamp(b + m, 0, 255);
        img.data[i + 3] = 255;
        rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = rough;
        rImg.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    gr.putImageData(rImg, 0, 0);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const rough = new THREE.CanvasTexture(cr);
    return { map, rough };
  }

  private randomNear(center: THREE.Vector3, radius: number): THREE.Vector3 {
    return center
      .clone()
      .add(new THREE.Vector3((Math.random() - 0.5) * 2 * radius, (Math.random() - 0.5) * 2 * radius, (Math.random() - 0.5) * 2 * radius))
      .normalize();
  }

  private findFreeSpot(center: THREE.Vector3, radius: number, pad: number): THREE.Vector3 | null {
    for (let i = 0; i < 60; i++) {
      const u = this.randomNear(center, radius);
      if (this.isLand(u) && u.angleTo(this.up) > 0.08 && !this.obstacles.some((o) => u.angleTo(o.n) < o.angle + pad / RP)) {
        return u;
      }
    }
    return null;
  }

  private plant(n: THREE.Vector3, obj: THREE.Object3D, rad: number, isCollider: boolean) {
    obj.position.copy(n).multiplyScalar(RP);
    obj.quaternion.setFromUnitVectors(this.up, n);
    this.scene.add(obj);
    if (isCollider) {
      this.hitMeshes.push(obj);
      this.obstacles.push({ n: n.clone(), angle: (rad + 0.4) / RP });
    }
  }

  private placeOnSurface(obj: THREE.Object3D, n: THREE.Vector3, dir: THREE.Vector3, lift = 0) {
    const right = this.tmpA.crossVectors(n, dir).normalize();
    obj.position.copy(n).multiplyScalar(RP + lift);
    obj.quaternion.setFromRotationMatrix(this.tmpMat.makeBasis(right, n, dir));
  }

  private clearEntities() {
    for (const e of this.enemies) {
      this.scene.remove(e.group);
      if (e.ghost) this.scene.remove(e.ghost);
    }
    for (const f of this.falling) this.scene.remove(f.group);
    for (const gr of this.grenades) this.scene.remove(gr.mesh);
    for (const t of this.tracers) this.scene.remove(t.obj);
    this.enemies = [];
    this.falling = [];
    this.grenades = [];
    this.tracers = [];
  }

  resetRun() {
    this.clearEntities();
    this.n.set(0, 1, 0);
    this.fwd.set(0, 0, -1);
    this.pitch = 0;
    this.height = 0;
    this.vy = 0;
    this.hp = 100;
    this.ammo = 30;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.grenadesLeft = 3;
    this.wave = 0;
    this.score = 0;
    this.inSpace = false;
    this.activeCar = null;
    this.waveDelay = 0.8;
    for (const b of this.barrels) {
      b.mesh.visible = true;
      b.fuse = 0;
      b.respawn = 0;
    }
    for (const c of this.cars) c.speed = 0;
    this.showStatus('Mode Globe Klasik — bertahan atau ambil pekerjaan!');
  }

  clearInputs() {
    this.held.forward = false;
    this.held.backward = false;
    this.held.left = false;
    this.held.right = false;
    this.held.sprint = false;
    this.held.fire = false;
  }

  showStatus(msg: string, dur = 2.8) {
    this.statusMsg = msg;
    this.statusTimer = dur;
  }

  togglePeaceful() {
    this.peaceful = !this.peaceful;
    if (this.peaceful) {
      for (const e of this.enemies) {
        this.scene.remove(e.group);
        if (e.ghost) this.scene.remove(e.ghost);
      }
      this.enemies = [];
      this.showStatus('Mode damai aktif — musuh dinonaktifkan');
    } else {
      this.waveDelay = 0.6;
      this.showStatus('Mode tempur aktif — bersiap!');
    }
  }

  toggleSpaceView() {
    this.inSpace = !this.inSpace;
    this.held.fire = false;
  }

  toggleCar() {
    if (this.activeCar) {
      this.n.copy(this.activeCar.n);
      this.activeCar.speed = 0;
      this.activeCar = null;
      this.showStatus('Keluar dari mobil');
      return;
    }
    let best: ClassicCar | null = null;
    let bestDist = 4.8;
    for (const c of this.cars) {
      const d = c.n.angleTo(this.n) * RP;
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (best) {
      this.activeCar = best;
      this.showStatus('Naik mobil — WASD untuk mengemudi');
    } else {
      this.showStatus('Dekati mobil untuk naik');
    }
  }

  cycleJob() {
    this.activeJob = (this.activeJob + 1) % (CLASSIC_JOBS.length + 1);
    if (this.activeJob >= CLASSIC_JOBS.length) {
      this.activeJob = -1;
      this.jobTarget = null;
      this.jobBeacon.visible = false;
      this.showStatus('Pekerjaan dibatalkan');
      return;
    }
    this.jobStage = 0;
    this.pickJobTarget();
    this.showStatus(`Mulai kerja ${CLASSIC_JOBS[this.activeJob].name}`);
  }

  private pickJobTarget() {
    const spot = this.findFreeSpot(this.n, 0.35, 1.5) || this.findFreeSpot(this.up, 0.5, 1.5);
    if (!spot) return;
    this.jobTarget = spot;
    this.jobBeacon.visible = true;
    this.jobBeacon.position.copy(spot).multiplyScalar(RP);
    this.jobBeacon.quaternion.setFromUnitVectors(this.up, spot);
  }

  rotateLook(dx: number, dy: number) {
    const yawDelta = -dx * 0.003;
    this.fwd.applyAxisAngle(this.n, yawDelta).normalize();
    this.pitch = clamp(this.pitch - dy * 0.0028, -1.2, 1.2);
  }

  jump() {
    if (!this.activeCar && this.height <= 0.01) {
      this.vy = 6.2;
      this.sfx.tone(240, 0.09, 0.05);
    }
  }

  reload() {
    if (this.reloadTimer <= 0 && this.ammo < 30) {
      this.reloadTimer = 1.15;
      this.sfx.tone(360, 0.12, 0.04, 'square');
    }
  }

  throwGrenade() {
    if (this.grenadesLeft <= 0 || this.inSpace) return;
    this.grenadesLeft--;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0x3b442d, roughness: 0.65 }),
    );
    mesh.position.copy(this.camera.position);
    this.scene.add(mesh);
    const vel = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).multiplyScalar(17).addScaledVector(this.n, 4.5);
    this.grenades.push({ mesh, vel, fuse: 2.0 });
    this.sfx.tone(180, 0.12, 0.06);
  }

  fireShot() {
    if (this.inSpace || this.activeCar || this.fireCooldown > 0 || this.reloadTimer > 0) return;
    if (this.ammo <= 0) {
      this.reload();
      return;
    }
    this.ammo--;
    this.fireCooldown = 0.13;
    this.recoil = 0.09;
    this.flashTimer = 0.04;
    this.pitch = clamp(this.pitch + 0.008, -1.2, 1.2);
    this.sfx.noise(0.24, 1750, 0.12);

    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    this.raycaster.set(origin, dir);
    this.raycaster.far = 95;

    let hitDist = 95;
    const wallHits = this.raycaster.intersectObjects(this.hitMeshes, true);
    if (wallHits.length > 0) hitDist = wallHits[0].distance;

    // Check barrels
    const activeBarrels = this.barrels.filter((b) => b.mesh.visible).map((b) => b.mesh);
    const bHits = this.raycaster.intersectObjects(activeBarrels, false);
    if (bHits.length > 0 && bHits[0].distance < hitDist) {
      hitDist = bHits[0].distance;
      const idx = bHits[0].object.userData.barrelIndex as number;
      if (this.barrels[idx]) this.explode(this.barrels[idx].mesh.position.clone().addScaledVector(this.barrels[idx].n, 0.6));
      this.barrels[idx].mesh.visible = false;
      this.barrels[idx].respawn = 24;
    }

    // Check enemies (including quantum ghost collapse!)
    const enemyTargets = this.enemies.map((e) => e.group);
    const eHits = this.raycaster.intersectObjects(enemyTargets, true);
    if (eHits.length > 0 && eHits[0].distance < hitDist) {
      hitDist = eHits[0].distance;
      let root: THREE.Object3D | null = eHits[0].object;
      while (root && root.parent && root.parent !== this.scene) root = root.parent;
      const enemy = this.enemies.find((e) => e.group === root);
      if (enemy) {
        if (enemy.ghost && Math.random() < 0.45) {
          // Quantum superposition collapse to ghost!
          enemy.n.copy(enemy.ghostN);
          this.scene.remove(enemy.ghost);
          enemy.ghost = null;
          this.showStatus('Superposisi runtuh — musuh berpindah!');
        } else {
          const isHead = eHits[0].point.distanceTo(enemy.n.clone().multiplyScalar(RP + 1.68)) < 0.34;
          this.damageEnemy(enemy, isHead ? 75 : 38, dir);
        }
      }
    }

    const end = origin.clone().addScaledVector(dir, hitDist);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([origin.clone().addScaledVector(dir, 0.9), end]),
      new THREE.LineBasicMaterial({ color: 0xffe29a, transparent: true, opacity: 0.85 }),
    );
    this.scene.add(line);
    this.tracers.push({ obj: line, life: 0.06 });
  }

  private damageEnemy(enemy: ClassicEnemy, dmg: number, dir: THREE.Vector3) {
    if (!this.enemies.includes(enemy)) return;
    enemy.hp -= dmg;
    enemy.flash = 0.06;
    enemy.knock.copy(dir).projectOnPlane(enemy.n).normalize().multiplyScalar(4.2);

    if (enemy.linked && this.enemies.includes(enemy.linked)) {
      const partner = enemy.linked;
      enemy.linked = null;
      partner.linked = null;
      this.damageEnemy(partner, dmg * 0.55, dir);
      this.showStatus('Keterbelitan kuantum: pasangan ikut terluka!');
      if (this.enemies.includes(partner)) {
        enemy.linked = partner;
        partner.linked = enemy;
      }
    }

    if (enemy.hp <= 0) {
      const idx = this.enemies.indexOf(enemy);
      if (idx >= 0) this.enemies.splice(idx, 1);
      if (enemy.ghost) this.scene.remove(enemy.ghost);
      this.falling.push({ group: enemy.group, timer: 0.45 });
      this.score += enemy.kind === 'quantum' ? 160 : 100;
      this.hitstop = 0.035;
      this.trauma = Math.min(1, this.trauma + 0.18);
      if (this.score > this.bestScore) {
        this.bestScore = this.score;
        try {
          window.localStorage.setItem(BEST_KEY, String(this.bestScore));
        } catch {
          // ignore storage quota errors
        }
      }
      this.sfx.tone(520, 0.08, 0.05);
    }
  }

  private explode(pos: THREE.Vector3) {
    this.sfx.noise(0.55, 320, 0.65);
    this.trauma = Math.min(1, this.trauma + 0.55);
    this.hitstop = 0.05;
    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.8 }),
    );
    flash.position.copy(pos);
    this.scene.add(flash);
    this.tracers.push({ obj: flash, life: 0.18 });

    for (const b of this.barrels) {
      if (b.mesh.visible && b.fuse <= 0 && b.mesh.position.distanceTo(pos) < 5.5) b.fuse = 0.16;
    }
    for (const e of [...this.enemies]) {
      const ep = e.group.position.clone().addScaledVector(e.n, 1);
      const d = ep.distanceTo(pos);
      if (d < 8.5) this.damageEnemy(e, Math.min(160, 750 / (1 + d * d)), ep.sub(pos).normalize());
    }
  }

  private spawnWave() {
    this.wave++;
    this.grenadesLeft = Math.min(5, this.grenadesLeft + 1);
    this.hp = Math.min(100, this.hp + 25);
    const count = Math.min(12, 3 + this.wave * 2);
    const spawned: ClassicEnemy[] = [];

    for (let i = 0; i < count; i++) {
      const spot = this.findFreeSpot(this.n, 0.42, 1.0);
      if (!spot || spot.angleTo(this.n) * RP < 14) continue;
      const kind: ClassicEnemy['kind'] = i === 0 ? 'quantum' : i % 3 === 1 ? 'flanker' : 'chaser';
      const g = new THREE.Group();
      const tint = kind === 'quantum' ? 0x7be0ff : kind === 'flanker' ? 0xd9a066 : 0xffffff;
      const bodyMat = this.camoMat.clone();
      bodyMat.color.setHex(tint);
      const body = new THREE.Mesh(this.enemyGeoBody, bodyMat);
      const head = new THREE.Mesh(this.enemyGeoHead, new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.5 }));
      const visor = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.08, 0.1),
        new THREE.MeshBasicMaterial({ color: kind === 'quantum' ? 0x55d8ff : 0xff5a36 }),
      );
      visor.position.set(0, 1.7, 0.16);
      g.add(body, head, visor);

      if (kind === 'quantum') {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.28, 0.03, 6, 16).rotateX(Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x55d8ff }),
        );
        ring.position.y = 2.18;
        g.add(ring);
      }

      const dir = this.n.clone().sub(spot).projectOnPlane(spot).normalize();
      this.placeOnSurface(g, spot, dir);
      this.scene.add(g);

      let ghost: THREE.Mesh | null = null;
      const ghostN = spot.clone();
      if (kind === 'quantum') {
        ghost = new THREE.Mesh(this.enemyGeoBody, this.ghostMat);
        const right = new THREE.Vector3().crossVectors(spot, dir).normalize();
        ghostN.addScaledVector(right, 3.2 / RP).normalize();
        ghost.position.copy(ghostN).multiplyScalar(RP);
        ghost.quaternion.setFromUnitVectors(this.up, ghostN);
        this.scene.add(ghost);
      }

      const e: ClassicEnemy = {
        group: g,
        ghost,
        ghostN,
        n: spot,
        dir,
        hp: 65 + this.wave * 10,
        kind,
        linked: null,
        flash: 0,
        cooldown: 1.2 + Math.random() * 1.4,
        telegraph: 0,
        orbitSign: i % 2 === 0 ? 1 : -1,
        knock: new THREE.Vector3(),
      };
      this.enemies.push(e);
      spawned.push(e);
    }

    // Entangle a pair of enemies from wave 2 onward
    if (spawned.length >= 2 && this.wave >= 2) {
      spawned[spawned.length - 1].linked = spawned[spawned.length - 2];
      spawned[spawned.length - 2].linked = spawned[spawned.length - 1];
    }
    this.showStatus(`Gelombang ${this.wave} dimulai!`);
  }

  private stepSurface(u: THREE.Vector3, dir: THREE.Vector3, dist: number, carry?: THREE.Vector3): boolean {
    if (Math.abs(dist) < 1e-5) return true;
    const axis = this.tmpB.crossVectors(u, dir).normalize();
    const ang = dist / RP;
    const next = u.clone().applyAxisAngle(axis, ang).normalize();
    if (!this.isLand(next) || this.obstacles.some((o) => next.angleTo(o.n) < o.angle)) return false;
    u.copy(next);
    if (carry) carry.applyAxisAngle(axis, ang).normalize();
    return true;
  }

  update(rawDt: number, nowMs: number, interactive: boolean): boolean {
    const dt = Math.min(rawDt, 0.05);
    if (this.statusTimer > 0) {
      this.statusTimer = Math.max(0, this.statusTimer - dt);
      if (this.statusTimer === 0) this.statusMsg = '';
    }
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    this.recoil = Math.max(0, this.recoil - dt * 0.55);
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.weaponFlash.visible = this.flashTimer > 0;
    }

    // Day/night progression
    this.dayPhase = (this.dayPhase + dt * 0.008) % 1;
    const sunAngle = this.dayPhase * Math.PI * 2;
    const sunY = Math.sin(sunAngle);
    this.sunLight.position.set(Math.cos(sunAngle) * 140, sunY * 140, 55);
    const dayFactor = clamp(sunY * 1.8 + 0.25, 0, 1);
    const duskFactor = clamp(1 - Math.abs(sunY) * 4.0, 0, 1);
    this.sunLight.intensity = 0.35 + dayFactor * 2.1;
    this.hemiLight.intensity = 0.45 + dayFactor * 0.65;
    (this.scene.background as THREE.Color)
      .copy(this.inSpace ? this.skyNight : this.skyNight)
      .lerp(this.skyDay, this.inSpace ? 0 : dayFactor)
      .lerp(this.skyDusk, this.inSpace ? 0 : duskFactor * 0.65);
    (this.stars.material as THREE.PointsMaterial).opacity = this.inSpace ? 0.95 : clamp(1 - dayFactor * 1.6, 0, 0.9);
    const em = clamp(1 - dayFactor * 1.4, 0, 1) * 1.25;
    for (const m of this.facadeMats) m.emissiveIntensity = em;
    this.clouds.rotation.y = nowMs * 0.00004;

    if (interactive && this.hitstop > 0) {
      this.hitstop -= dt;
    } else if (interactive && !this.inSpace) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
      if (this.reloadTimer > 0) {
        this.reloadTimer -= dt;
        if (this.reloadTimer <= 0) this.ammo = 30;
      }
      if (this.held.fire) this.fireShot();

      // Player or car movement
      const f = (this.held.forward ? 1 : 0) - (this.held.backward ? 1 : 0);
      const s = (this.held.right ? 1 : 0) - (this.held.left ? 1 : 0);

      if (this.activeCar) {
        const car = this.activeCar;
        car.speed += (f * (this.held.sprint ? 26 : 16) - car.speed) * (1 - Math.exp(-5 * dt));
        if (Math.abs(car.speed) > 0.3) {
          car.dir.applyAxisAngle(car.n, -s * dt * 2.1 * Math.sign(car.speed)).normalize();
        }
        if (!this.stepSurface(car.n, car.dir, car.speed * dt, car.dir)) car.speed *= -0.3;
        this.placeOnSurface(car.group, car.n, car.dir);
        this.n.copy(car.n);
        this.fwd.copy(car.dir);
      } else {
        const right = this.tmpA.crossVectors(this.fwd, this.n).normalize();
        const move = this.tmpC.set(0, 0, 0).addScaledVector(this.fwd, f).addScaledVector(right, s);
        if (move.lengthSq() > 0.01) {
          move.normalize();
          const spd = this.held.sprint ? 11.5 : 7.0;
          if (!this.stepSurface(this.n, move, spd * dt, this.fwd)) {
            this.stepSurface(this.n, this.fwd, f * spd * dt, this.fwd);
            this.stepSurface(this.n, right, s * spd * dt, this.fwd);
          }
          this.walkDist += spd * dt;
        }
        this.vy -= 15 * dt;
        this.height = Math.max(0, this.height + this.vy * dt);
        if (this.height === 0) this.vy = 0;
      }

      // Check job objective
      if (this.activeJob >= 0 && this.jobTarget && this.n.angleTo(this.jobTarget) * RP < 4.5) {
        const job = CLASSIC_JOBS[this.activeJob];
        if (this.jobStage === 0) {
          this.jobStage = 1;
          this.pickJobTarget();
          this.showStatus(`${job.name}: ${job.step1}`);
          this.sfx.tone(640, 0.14, 0.06);
        } else {
          this.cash += job.pay * 1000;
          this.score += 120;
          this.jobStage = 0;
          this.pickJobTarget();
          this.showStatus(`${job.name} selesai! +Rp ${job.pay}.000`);
          this.sfx.tone(860, 0.2, 0.07);
        }
      }

      // Barrels
      for (const b of this.barrels) {
        if (b.fuse > 0) {
          b.fuse -= dt;
          if (b.fuse <= 0) {
            b.mesh.visible = false;
            b.respawn = 24;
            this.explode(b.mesh.position.clone().addScaledVector(b.n, 0.6));
          }
        } else if (!b.mesh.visible) {
          b.respawn -= dt;
          if (b.respawn <= 0) b.mesh.visible = true;
        }
      }

      // Grenades
      for (let i = this.grenades.length - 1; i >= 0; i--) {
        const gr = this.grenades[i];
        const up = gr.mesh.position.clone().normalize();
        gr.vel.addScaledVector(up, -14 * dt);
        gr.mesh.position.addScaledVector(gr.vel, dt);
        if (gr.mesh.position.length() < RP + 0.15) {
          gr.mesh.position.setLength(RP + 0.15);
          gr.vel.multiplyScalar(0.45);
        }
        gr.fuse -= dt;
        if (gr.fuse <= 0) {
          this.explode(gr.mesh.position.clone());
          this.scene.remove(gr.mesh);
          this.grenades.splice(i, 1);
        }
      }

      // Enemies & wave progression
      if (!this.peaceful) {
        if (this.enemies.length === 0) {
          this.waveDelay -= dt;
          if (this.waveDelay <= 0) {
            this.spawnWave();
            this.waveDelay = 1.6;
          }
        }
        for (const e of this.enemies) {
          if (e.flash > 0) e.flash -= dt;
          const dist = e.n.angleTo(this.n) * RP;
          const toPlayer = this.n.clone().sub(e.n).projectOnPlane(e.n).normalize();
          e.dir.copy(toPlayer);

          if (e.knock.lengthSq() > 0.05) {
            this.stepSurface(e.n, e.knock.clone().normalize(), e.knock.length() * dt);
            e.knock.multiplyScalar(Math.exp(-8 * dt));
          } else {
            const moveDir = toPlayer.clone();
            if (e.kind === 'flanker' && dist < 16) {
              const tangent = new THREE.Vector3().crossVectors(e.n, toPlayer).multiplyScalar(e.orbitSign * 0.85);
              moveDir.add(tangent).normalize();
            }
            const spd = (e.kind === 'flanker' ? 3.8 : 3.0) + this.wave * 0.14;
            if (dist > 4.2) this.stepSurface(e.n, moveDir, spd * dt);
          }

          // Check roadkill when driving
          if (this.activeCar && Math.abs(this.activeCar.speed) > 9 && dist < 2.2) {
            this.damageEnemy(e, 120, this.activeCar.dir);
            continue;
          }

          // Telegraphed ranged shot
          e.cooldown -= dt;
          if (dist < 26 && e.cooldown <= 0) {
            if (e.telegraph <= 0) {
              e.telegraph = 0.4;
            } else {
              e.telegraph -= dt;
              if (e.telegraph <= 0) {
                e.cooldown = Math.max(0.85, 2.0 - this.wave * 0.08);
                if (this.hp > 0) {
                  this.hp = Math.max(0, this.hp - (8 + Math.min(8, this.wave)));
                  this.trauma = Math.min(1, this.trauma + 0.25);
                  this.sfx.noise(0.18, 900, 0.1);
                }
              }
            }
          }

          this.placeOnSurface(e.group, e.n, e.dir);
          if (e.ghost) {
            const right = new THREE.Vector3().crossVectors(e.n, e.dir).normalize();
            e.ghostN.copy(e.n).addScaledVector(right, (Math.sin(nowMs * 0.002) * 3.4) / RP).normalize();
            e.ghost.position.copy(e.ghostN).multiplyScalar(RP);
            e.ghost.quaternion.setFromUnitVectors(this.up, e.ghostN);
          }
        }
      }
    }

    // Falling KO enemies & tracers
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.timer -= dt;
      f.group.scale.setScalar(Math.max(0.01, f.timer / 0.45));
      if (f.timer <= 0) {
        this.scene.remove(f.group);
        this.falling.splice(i, 1);
      }
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      this.tracers[i].life -= dt;
      if (this.tracers[i].life <= 0) {
        this.scene.remove(this.tracers[i].obj);
        this.tracers.splice(i, 1);
      }
    }

    // Camera positioning
    this.weaponGroup.visible = !this.inSpace && !this.activeCar;
    this.weaponGroup.position.set(0.24, -0.22 - Math.abs(Math.sin(this.walkDist * 2.2)) * 0.015, -0.45 + this.recoil);
    this.weaponGroup.rotation.x = this.reloadTimer > 0 ? -0.65 : this.recoil * 1.4;

    if (this.inSpace) {
      const a = nowMs * 0.00018;
      this.camera.position.set(Math.cos(a) * 145, 72, Math.sin(a) * 145);
      this.camera.lookAt(0, 0, 0);
    } else if (this.activeCar) {
      const back = this.activeCar.dir.clone().negate();
      this.camera.position.copy(this.activeCar.n).multiplyScalar(RP + 3.8).addScaledVector(back, 6.2);
      this.camera.up.copy(this.activeCar.n);
      this.camera.lookAt(this.activeCar.n.clone().multiplyScalar(RP + 1.4).addScaledVector(this.activeCar.dir, 10));
    } else {
      const bob = Math.sin(this.walkDist * 2.2) * 0.05;
      const eye = RP + 1.65 + this.height + bob;
      this.camera.position.copy(this.n).multiplyScalar(eye);
      const right = this.tmpA.crossVectors(this.fwd, this.n).normalize();
      const shake = this.trauma * this.trauma * 0.035;
      const lookDir = this.fwd
        .clone()
        .applyAxisAngle(right, this.pitch + (Math.random() - 0.5) * shake)
        .addScaledVector(right, (Math.random() - 0.5) * shake);
      this.camera.up.copy(this.n);
      this.camera.lookAt(this.camera.position.clone().add(lookDir));
    }

    this.renderer.toneMappingExposure = 1.12;
    this.renderer.render(this.scene, this.camera);
    return !this.peaceful && this.hp <= 0;
  }

  resize(width: number, height: number) {
    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  getHudSnapshot(): ClassicHudSnapshot {
    const job = this.activeJob >= 0 ? CLASSIC_JOBS[this.activeJob] : null;
    const sunY = Math.sin(this.dayPhase * Math.PI * 2);
    const timeLabel = sunY > 0.35 ? 'Siang' : sunY > -0.15 ? 'Senja' : 'Malam';
    return {
      hp: Math.round(this.hp),
      maxHp: 100,
      ammo: this.ammo,
      maxAmmo: 30,
      reloading: this.reloadTimer > 0,
      grenades: this.grenadesLeft,
      wave: this.wave,
      enemiesLeft: this.enemies.length,
      score: this.score,
      bestScore: this.bestScore,
      cash: this.cash,
      peaceful: this.peaceful,
      inCar: Boolean(this.activeCar),
      inSpace: this.inSpace,
      activeJobName: job ? job.name : 'Bebas',
      jobStep: job ? (this.jobStage === 0 ? job.step0 : job.step1) : 'Tekan J untuk ambil pekerjaan',
      statusMessage: this.statusMsg,
      timeLabel,
    };
  }

  dispose() {
    this.clearEntities();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }
}
