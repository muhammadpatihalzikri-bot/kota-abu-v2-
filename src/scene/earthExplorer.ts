import * as THREE from 'three';
import {
  classifyBlock,
  FLOOR_BUCKETS,
  FLOOR_HEIGHT,
  generateBlockParcels,
  getTrafficLanes,
  GROUND_FLOOR_HEIGHT,
  type Aabb2D,
  type FloorBucket,
  type TrafficLane,
  wrapCorridorPos,
} from '../world/cityRules.ts';
import {
  acak3,
  BLOCK_SIZE,
  blockCenterToVec,
  CITY_PRESETS,
  CITY_VECS,
  clamp,
  deru3,
  EARTH_RADIUS,
  getBlockIndices,
  getCityIndexForVec,
  isInBaliVec,
  isNearAnyCity,
  ROAD_CENTER_OFFSET,
  ROAD_WIDTH,
  SIDEWALK_SIZE,
  snapToBlockRoad,
  urbanDensity,
  vecToLatLon,
} from '../world/geo.ts';
import type {
  CityProfile,
  EarthHudSnapshot,
  FacadeStyleId,
  TimeOfDay,
} from '../world/types.ts';
import { CoastlineSystem } from './coastline.ts';
import {
  buildBranchingTrunk,
  buildCatenaryCable,
  buildLeafCrown,
  buildPalmCrown,
  buildPalmTrunk,
  buildPedestrianHair,
  buildPedestrianHead,
  buildPedestrianLimb,
  buildPedestrianTorso,
  buildPenjorJanur,
  buildPenjorPole,
  buildScooterBody,
  buildSedanBody,
  buildSedanCabin,
  buildStreetLampPole,
  buildSuvBody,
  buildSuvCabin,
  buildWheelGeo,
  doublePlane,
  facadeBox,
  hipRoofGeometry,
  unitBox,
} from './geometries.ts';
import { TIME_PRESETS, type TimeLightingPreset } from './glUtils.ts';
import { createSkyAndMountains, type SkySystem } from './skyAndWater.ts';
import {
  makeBarkTextures,
  makeContactShadowTexture,
  makeFacadePbr,
  makeFlatRoofTexture,
  makeLampGlowTexture,
  makeLeafSprigTexture,
  makePalmBarkTexture,
  makePalmFrondTexture,
  makeRectAoTexture,
  makeRoadTextures,
  makeRoofTileTextures,
  makeSatelliteTerrainTexture,
  makeSidewalkTextures,
  makeSignTexture,
  makeStorefrontPbr,
} from './textures.ts';
import { WorldMask } from './worldMask.ts';

interface VehicleAgent {
  corridorOffset: number; // multiples of BLOCK_SIZE relative to grid center
  lane: TrafficLane;
  kind: 'sedan' | 'suv' | 'scooter';
  phase: number;
  speed: number;
  color: THREE.Color;
  jacketColor: THREE.Color;
}

interface PedAgent {
  corridorOffset: number;
  axis: 'ew' | 'ns';
  sideOffset: number;
  phase: number;
  speed: number;
  direction: 1 | -1;
  skin: THREE.Color;
  shirt: THREE.Color;
  pants: THREE.Color;
  hair: THREE.Color;
}

interface MinimapMarker {
  x: number;
  z: number;
  color: string;
}

const FACADE_IDS: readonly FacadeStyleId[] = [
  'stucco_warm',
  'brick_terracotta',
  'glass_curtain',
  'limestone_paris',
  'sandstone_cairo',
  'concrete_tokyo',
];

const TRAFFIC_SPAN = BLOCK_SIZE * 14; // 672 m smooth continuous corridor (wraps deep behind fog)

export class EarthExplorer {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly isSoftwareGl: boolean;
  private readonly maxAniso: number;
  private readonly mask: WorldMask;
  private readonly sky: SkySystem;
  private readonly coast: CoastlineSystem;

  // Lighting
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private timeOfDay: TimeOfDay = 'sore';
  private preset: TimeLightingPreset = TIME_PRESETS.sore;
  private readonly spaceBlack = new THREE.Color(0x04070e);
  private readonly fogBase = new THREE.Color(TIME_PRESETS.sore.fogColor);

  // Polar Earth terrain
  private readonly terrain: THREE.Mesh;
  private readonly terrainPos: Float32Array;
  private readonly terrainNor: Float32Array;
  private readonly terrainCol: Float32Array;
  private readonly terrainUv: Float32Array;
  private readonly terrainRadii: number[];
  private readonly NR = 110;
  private readonly NS = 128;
  private readonly distantCityDisc: THREE.Mesh;

  // Instanced city group
  private readonly cityGroup = new THREE.Group();
  private readonly facadeMaterials: Record<FacadeStyleId, THREE.MeshStandardMaterial>;
  private readonly facadeMeshes: Record<FacadeStyleId, Record<FloorBucket, THREE.InstancedMesh>>;
  private readonly storefrontMat: THREE.MeshStandardMaterial;
  private readonly storefrontMesh: THREE.InstancedMesh;
  private readonly signMeshes: THREE.InstancedMesh[] = [];
  private readonly signMats: THREE.MeshStandardMaterial[] = [];
  private currentSignCityId = '';

  // Static city InstancedMeshes
  private readonly roadSegEW: THREE.InstancedMesh;
  private readonly roadSegNS: THREE.InstancedMesh;
  private readonly roadInter: THREE.InstancedMesh;
  private readonly zebraMesh: THREE.InstancedMesh;
  private readonly sidewalkMesh: THREE.InstancedMesh;
  private readonly curbDark: THREE.InstancedMesh;
  private readonly curbLight: THREE.InstancedMesh;
  private readonly curbGranite: THREE.InstancedMesh;
  private readonly curbSandstone: THREE.InstancedMesh;
  private readonly flatRoofMesh: THREE.InstancedMesh;
  private readonly hipRoofTerra: THREE.InstancedMesh;
  private readonly hipRoofSlate: THREE.InstancedMesh;
  private readonly fasciaMesh: THREE.InstancedMesh;
  private readonly trimMesh: THREE.InstancedMesh;
  private readonly ironMesh: THREE.InstancedMesh;
  private readonly awningMesh: THREE.InstancedMesh;
  private readonly acUnitMesh: THREE.InstancedMesh;
  private readonly waterTankMesh: THREE.InstancedMesh;
  private readonly beaconMesh: THREE.InstancedMesh;
  private readonly pillarMesh: THREE.InstancedMesh;
  private readonly rectAoMesh: THREE.InstancedMesh;
  private readonly grassMesh: THREE.InstancedMesh;
  private readonly waterPoolMesh: THREE.InstancedMesh;
  private readonly riceMesh: THREE.InstancedMesh;
  private readonly domeMesh: THREE.InstancedMesh;
  private readonly goldMesh: THREE.InstancedMesh;
  private readonly whitePlaster: THREE.InstancedMesh;
  private readonly baliBrick: THREE.InstancedMesh;
  private readonly baliStone: THREE.InstancedMesh;
  private readonly penjorPole: THREE.InstancedMesh;
  private readonly penjorJanur: THREE.InstancedMesh;
  private readonly trunkMesh: THREE.InstancedMesh;
  private readonly crownNear: THREE.InstancedMesh;
  private readonly crownFar: THREE.InstancedMesh;
  private readonly palmTrunk: THREE.InstancedMesh;
  private readonly palmCrown: THREE.InstancedMesh;
  private readonly planterMesh: THREE.InstancedMesh;
  private readonly shrubMesh: THREE.InstancedMesh;
  private readonly flowerMesh: THREE.InstancedMesh;
  private readonly lampPole: THREE.InstancedMesh;
  private readonly lampBulb: THREE.InstancedMesh;
  private readonly lampBulbMat: THREE.MeshBasicMaterial;
  private readonly lampGlow: THREE.InstancedMesh;
  private readonly lampGlowMat: THREE.MeshBasicMaterial;
  private readonly trafficRed: THREE.InstancedMesh;
  private readonly trafficRedMat: THREE.MeshBasicMaterial;
  private readonly trafficGreen: THREE.InstancedMesh;
  private readonly trafficGreenMat: THREE.MeshBasicMaterial;
  private readonly cableMesh: THREE.InstancedMesh;
  private readonly benchWood: THREE.InstancedMesh;
  private readonly binMesh: THREE.InstancedMesh;
  private readonly umbrellaMesh: THREE.InstancedMesh;
  private readonly cartBody: THREE.InstancedMesh;
  private readonly cartTarp: THREE.InstancedMesh;
  private readonly distantHouse: THREE.InstancedMesh;
  private readonly distantRoof: THREE.InstancedMesh;
  private readonly distantRoad: THREE.InstancedMesh;

  // Dynamic traffic & pedestrians
  private readonly sedanBody: THREE.InstancedMesh;
  private readonly sedanCabin: THREE.InstancedMesh;
  private readonly suvBody: THREE.InstancedMesh;
  private readonly suvCabin: THREE.InstancedMesh;
  private readonly scooterBody: THREE.InstancedMesh;
  private readonly wheelTire: THREE.InstancedMesh;
  private readonly wheelRim: THREE.InstancedMesh;
  private readonly headlightMesh: THREE.InstancedMesh;
  private readonly taillightMesh: THREE.InstancedMesh;
  private readonly contactShadow: THREE.InstancedMesh;
  private readonly pedTorso: THREE.InstancedMesh;
  private readonly pedLimb: THREE.InstancedMesh;
  private readonly pedHead: THREE.InstancedMesh;
  private readonly pedHair: THREE.InstancedMesh;
  private readonly helmetMesh: THREE.InstancedMesh;

  // Player / camera state on unit sphere
  private pos = new THREE.Vector3();
  private north = new THREE.Vector3(0, 1, 0);
  private center = new THREE.Vector3();
  private centerEast = new THREE.Vector3(1, 0, 0);
  private centerNorth = new THREE.Vector3(0, 0, -1);
  private cityOrigin = new THREE.Vector3();
  private centralBlockMatrix = new THREE.Matrix4();
  private centralBlockInv = new THREE.Matrix4();
  private lastBuildAlt = 1.8;
  private altitude = 2.0;
  private yaw = -0.18;
  private pitch = 0.04;
  private smoothYaw = -0.18;
  private smoothPitch = 0.04;
  private smoothAlt = 2.0;
  private currentSpeed = 0;
  private driving = false;
  private cityIndex = 0;
  private nearBeach = false;
  private statusMsg = '';
  private statusTimer = 0;
  private lastGlobeDraw = -9999;

  // Subtle player car hood/dash overlay in driving mode
  private readonly carHoodGroup = new THREE.Group();

  // Collision & live agent arrays
  private colliders: Aabb2D[] = [];
  private markers: MinimapMarker[] = [];
  private vehicles: VehicleAgent[] = [];
  private peds: PedAgent[] = [];
  private lastBuiltDrivingSide: 'left' | 'right' = 'left';

  // Held inputs
  readonly held = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    up: false,
    down: false,
    boost: false,
  };

  // Scratch math objects (zero GC in loop)
  private readonly dummy = new THREE.Object3D();
  private readonly blockObj = new THREE.Object3D();
  private readonly mat4 = new THREE.Matrix4();
  private readonly rotMat = new THREE.Matrix4();
  private readonly tmpV1 = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private readonly tmpV3 = new THREE.Vector3();
  private readonly tmpV4 = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpPos2 = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly oneVec = new THREE.Vector3(1, 1, 1);

  private readonly trackColor = (hex: number) => new THREE.Color(hex);
  private readonly fleetColors = [
    0xf2f1ec, 0xc7ccd1, 0x3b4048, 0x1e2c40, 0x6f2422, 0x6b6052, 0x455a6e, 0xdad5c9, 0x2a2d32, 0x294b42,
  ].map(this.trackColor);
  private readonly shirtColors = [
    0x2c5d8f, 0x7b3b75, 0x296e4b, 0xb88b2a, 0x99332b, 0xe2ddd2, 0x31363d, 0x4e6e85, 0xc96b38,
  ].map(this.trackColor);
  private readonly pantsColors = [0x1f2530, 0x344359, 0x4f473e, 0x191a1d, 0x5c574d].map(this.trackColor);
  private readonly skinColors = [0xc28a62, 0xa26c47, 0xd8a882, 0x865638, 0xe4bca0].map(this.trackColor);
  private readonly hairColors = [0x14100c, 0x2c1f16, 0x4d3422, 0x694e32].map(this.trackColor);
  private readonly flowerColors = [0xc83264, 0xf4eee0, 0xe26a48, 0xd9487b, 0xf2c94c].map(this.trackColor);
  private readonly foliageVariants = [0xffffff, 0xeff4e4, 0xe4ecd8, 0xf6f2e2, 0xdce6d2].map(this.trackColor);

  constructor(renderer: THREE.WebGLRenderer, isSoftwareGl: boolean, maxAniso: number, envMap: THREE.Texture) {
    this.renderer = renderer;
    this.isSoftwareGl = isSoftwareGl;
    this.maxAniso = maxAniso;
    this.mask = new WorldMask();

    this.scene = new THREE.Scene();
    this.scene.environment = envMap;
    this.scene.environmentIntensity = this.preset.envIntensity;
    this.scene.background = this.fogBase.clone();
    this.scene.fog = new THREE.Fog(this.preset.fogColor, 175, 580);

    const w = Math.max(1, renderer.domElement.clientWidth || window.innerWidth);
    const h = Math.max(1, renderer.domElement.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.35, 4e7);

    // 3-light calibrated PBR rig
    this.hemiLight = new THREE.HemisphereLight(
      this.preset.hemiSky,
      this.preset.hemiGround,
      this.preset.hemiIntensity,
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(this.preset.sunColor, this.preset.sunIntensity);
    this.sunLight.position.set(...this.preset.sunDir).multiplyScalar(140);
    this.scene.add(this.sunLight.target);
    this.scene.add(this.sunLight);
    if (!isSoftwareGl) {
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.setScalar(coarse ? 1024 : 2048);
      Object.assign(this.sunLight.shadow.camera, {
        left: -105,
        right: 105,
        top: 105,
        bottom: -105,
        near: 10,
        far: 380,
      });
      this.sunLight.shadow.bias = -0.0004;
      this.sunLight.shadow.normalBias = 0.22;
    }

    this.rimLight = new THREE.DirectionalLight(this.preset.rimColor, this.preset.rimIntensity);
    this.rimLight.position.set(-this.preset.sunDir[0], 0.5, -this.preset.sunDir[2]).multiplyScalar(120);
    this.scene.add(this.rimLight);

    // Sky dome + layered atmospheric mountain horizon
    this.sky = createSkyAndMountains(this.preset);
    this.scene.add(this.sky.dome);
    this.scene.add(this.sky.mountains);

    // Polar terrain mesh
    this.terrainRadii = [0];
    for (let i = 1; i <= this.NR; i++) {
      this.terrainRadii.push(
        Math.exp(Math.log(3 / EARTH_RADIUS) + ((Math.log(Math.PI) - Math.log(3 / EARTH_RADIUS)) * (i - 1)) / (this.NR - 1)),
      );
    }
    const vertCount = (this.NR + 1) * (this.NS + 1);
    this.terrainPos = new Float32Array(vertCount * 3);
    this.terrainNor = new Float32Array(vertCount * 3);
    this.terrainCol = new Float32Array(vertCount * 3);
    this.terrainUv = new Float32Array(vertCount * 2);
    const tIdx: number[] = [];
    for (let i = 0; i < this.NR; i++) {
      for (let j = 0; j < this.NS; j++) {
        const a = i * (this.NS + 1) + j;
        const b = a + this.NS + 1;
        tIdx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const tGeo = new THREE.BufferGeometry();
    tGeo.setIndex(tIdx);
    tGeo.setAttribute('position', new THREE.BufferAttribute(this.terrainPos, 3));
    tGeo.setAttribute('normal', new THREE.BufferAttribute(this.terrainNor, 3));
    tGeo.setAttribute('color', new THREE.BufferAttribute(this.terrainCol, 3));
    tGeo.setAttribute('uv', new THREE.BufferAttribute(this.terrainUv, 2));
    const satTex = makeSatelliteTerrainTexture(maxAniso);
    this.terrain = new THREE.Mesh(
      tGeo,
      new THREE.MeshStandardMaterial({
        map: satTex,
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.0,
      }),
    );
    this.terrain.receiveShadow = true;
    this.terrain.frustumCulled = false;
    this.scene.add(this.terrain);

    // High-altitude city footprint patch
    const discCanvas = document.createElement('canvas');
    discCanvas.width = discCanvas.height = 256;
    const dc = discCanvas.getContext('2d')!;
    const dg = dc.createRadialGradient(128, 128, 12, 128, 128, 124);
    dg.addColorStop(0, 'rgba(130, 122, 110, 0.95)');
    dg.addColorStop(0.6, 'rgba(118, 108, 96, 0.72)');
    dg.addColorStop(1, 'rgba(118, 108, 96, 0)');
    dc.fillStyle = dg;
    dc.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 650; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 112;
      dc.fillStyle = i % 3 === 0 ? 'rgba(154,92,68,0.6)' : 'rgba(176,172,164,0.55)';
      dc.fillRect(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 3, 2);
    }
    const discTex = new THREE.CanvasTexture(discCanvas);
    discTex.colorSpace = THREE.SRGBColorSpace;
    this.distantCityDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1400, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: discTex, transparent: true, depthWrite: false }),
    );
    this.distantCityDisc.position.y = 2.5;
    this.distantCityDisc.visible = false;
    this.scene.add(this.distantCityDisc);

    // Coastline & animated ocean
    this.coast = new CoastlineSystem(maxAniso);
    this.scene.add(this.coast.group);

    // City group
    this.scene.add(this.cityGroup);
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, max: number, cast = true, recv = true) => {
      const m = new THREE.InstancedMesh(geo, mat, max);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = cast;
      m.receiveShadow = recv;
      m.userData.max = max;
      this.cityGroup.add(m);
      return m;
    };

    const box = unitBox();
    const planeXZ = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

    // Build 6 PBR facade materials (roughness: 1, metalness: 1 so ORM map controls glazing vs masonry!)
    this.facadeMaterials = {} as Record<FacadeStyleId, THREE.MeshStandardMaterial>;
    this.facadeMeshes = {} as Record<FacadeStyleId, Record<FloorBucket, THREE.InstancedMesh>>;
    for (const fid of FACADE_IDS) {
      const pbr = makeFacadePbr(fid, maxAniso);
      const mat = new THREE.MeshStandardMaterial({
        map: pbr.map,
        roughnessMap: pbr.ormMap,
        metalnessMap: pbr.ormMap,
        bumpMap: pbr.bumpMap,
        bumpScale: 0.045,
        emissiveMap: pbr.emissiveMap,
        emissive: new THREE.Color(0xffe1b0),
        emissiveIntensity: this.preset.windowEmissive,
        color: 0xffffff,
        roughness: 1.0,
        metalness: 1.0,
        envMapIntensity: fid === 'glass_curtain' ? 1.25 : 0.72,
      });
      this.facadeMaterials[fid] = mat;
      this.facadeMeshes[fid] = {} as Record<FloorBucket, THREE.InstancedMesh>;
      for (const fl of FLOOR_BUCKETS) {
        // 4x4 window texture tile: upper floors = fl - 1, width ~3-4 bays per facade
        const upper = Math.max(1, fl - 1);
        const geo = facadeBox(1.0, upper / 4);
        const mesh = inst(geo, mat, 950, true, true);
        mesh.setColorAt(0, new THREE.Color(0xffffff));
        this.facadeMeshes[fid][fl] = mesh;
      }
    }

    // Storefront ground-floor bay
    const sf = makeStorefrontPbr(maxAniso);
    this.storefrontMat = new THREE.MeshStandardMaterial({
      map: sf.map,
      roughnessMap: sf.ormMap,
      metalnessMap: sf.ormMap,
      emissiveMap: sf.emissiveMap,
      emissive: new THREE.Color(0xffdfa6),
      emissiveIntensity: this.preset.shopEmissive,
      color: 0xffffff,
      roughness: 1.0,
      metalness: 1.0,
      envMapIntensity: 0.9,
    });
    this.storefrontMesh = inst(facadeBox(1.0, 1.0), this.storefrontMat, 2200, true, true);

    // 6 reusable localized signboard InstancedMeshes (textures swapped per city)
    const signGeo = doublePlane();
    for (let i = 0; i < 6; i++) {
      const sm = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.42,
        metalness: 0.08,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: this.preset.shopEmissive * 0.65,
      });
      this.signMats.push(sm);
      this.signMeshes.push(inst(signGeo, sm, 320, false, false));
    }

    // Roads (disjoint segment + intersection pad => zero Z-fighting!)
    const roadTex = makeRoadTextures(maxAniso);
    const roadSegMat = new THREE.MeshStandardMaterial({
      map: roadTex.segmentMap,
      bumpMap: roadTex.bumpMap,
      bumpScale: 0.025,
      roughnessMap: roadTex.roughMap,
      roughness: 0.96,
      metalness: 0.02,
      color: 0xffffff,
    });
    const roadIntMat = new THREE.MeshStandardMaterial({
      map: roadTex.intersectionMap,
      bumpMap: roadTex.bumpMap,
      bumpScale: 0.025,
      roughness: 0.92,
      metalness: 0.02,
      color: 0xffffff,
    });
    this.roadSegEW = inst(planeXZ, roadSegMat, 300, false, true);
    this.roadSegNS = inst(planeXZ.clone().rotateY(Math.PI / 2), roadSegMat, 300, false, true);
    this.roadInter = inst(planeXZ, roadIntMat, 300, false, true);
    this.zebraMesh = inst(
      planeXZ,
      new THREE.MeshStandardMaterial({ color: 0xd8d4ca, roughness: 0.88, metalness: 0 }),
      5000,
      false,
      true,
    );

    // Sidewalks & curbs
    const swTex = makeSidewalkTextures(maxAniso);
    this.sidewalkMesh = inst(
      box,
      new THREE.MeshStandardMaterial({
        map: swTex.map,
        bumpMap: swTex.bumpMap,
        bumpScale: 0.03,
        roughness: 0.9,
        metalness: 0.0,
        color: 0xffffff,
      }),
      300,
      false,
      true,
    );
    this.curbDark = inst(box, new THREE.MeshStandardMaterial({ color: 0x232528, roughness: 0.9 }), 9000, false, true);
    this.curbLight = inst(box, new THREE.MeshStandardMaterial({ color: 0xdedbd2, roughness: 0.88 }), 9000, false, true);
    this.curbGranite = inst(box, new THREE.MeshStandardMaterial({ color: 0x868a8e, roughness: 0.84 }), 1400, false, true);
    this.curbSandstone = inst(box, new THREE.MeshStandardMaterial({ color: 0xc5b293, roughness: 0.9 }), 1400, false, true);

    // Roofs & architectural trims
    const terraTex = makeRoofTileTextures(maxAniso, 'terracotta');
    const slateTex = makeRoofTileTextures(maxAniso, 'slate');
    const flatTex = makeFlatRoofTexture(maxAniso);
    this.flatRoofMesh = inst(
      box,
      new THREE.MeshStandardMaterial({ map: flatTex, color: 0xffffff, roughness: 0.92 }),
      3600,
      true,
      true,
    );
    this.hipRoofTerra = inst(
      hipRoofGeometry(0.28),
      new THREE.MeshStandardMaterial({
        map: terraTex.map,
        bumpMap: terraTex.bumpMap,
        bumpScale: 0.06,
        color: 0xffffff,
        roughness: 0.86,
      }),
      1600,
      true,
      true,
    );
    this.hipRoofSlate = inst(
      hipRoofGeometry(0.68),
      new THREE.MeshStandardMaterial({
        map: slateTex.map,
        bumpMap: slateTex.bumpMap,
        bumpScale: 0.04,
        color: 0xffffff,
        roughness: 0.78,
      }),
      1600,
      true,
      true,
    );
    this.fasciaMesh = inst(box, new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.85 }), 2400, true, true);
    this.trimMesh = inst(box, new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.86 }), 14000, true, true);
    this.ironMesh = inst(
      box,
      new THREE.MeshStandardMaterial({ color: 0x262a2e, roughness: 0.48, metalness: 0.65 }),
      14000,
      true,
      true,
    );
    this.awningMesh = inst(box, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }), 3600, true, true);
    this.awningMesh.setColorAt(0, new THREE.Color(0xffffff));
    this.acUnitMesh = inst(box, new THREE.MeshStandardMaterial({ color: 0xdadbd6, roughness: 0.62, metalness: 0.2 }), 2400, true, true);
    this.waterTankMesh = inst(
      new THREE.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.48, metalness: 0.1 }),
      700,
      true,
      true,
    );
    this.waterTankMesh.setColorAt(0, new THREE.Color(0xd96e26));
    this.beaconMesh = inst(
      new THREE.SphereGeometry(0.28, 7, 6),
      new THREE.MeshBasicMaterial({ color: 0xff3b2f }),
      300,
      false,
      false,
    );
    this.pillarMesh = inst(box, new THREE.MeshStandardMaterial({ color: 0xe6dfd2, roughness: 0.84 }), 12000, true, true);
    this.rectAoMesh = inst(
      planeXZ,
      new THREE.MeshBasicMaterial({
        map: makeRectAoTexture(),
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      }),
      2200,
      false,
      false,
    );

    // Special block accents (parks, sawah, mosques, monument, Bali)
    this.grassMesh = inst(box, new THREE.MeshStandardMaterial({ color: 0x526e38, roughness: 0.96 }), 800, false, true);
    this.waterPoolMesh = inst(
      box,
      new THREE.MeshStandardMaterial({ color: 0x3f6e6a, roughness: 0.14, metalness: 0.45 }),
      200,
      false,
      true,
    );
    this.riceMesh = inst(box, new THREE.MeshStandardMaterial({ color: 0x769f38, roughness: 0.92 }), 1400, false, true);
    this.domeMesh = inst(
      new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: 0x1c7a62, roughness: 0.4, metalness: 0.3 }),
      120,
      true,
      true,
    );
    this.goldMesh = inst(
      new THREE.ConeGeometry(0.55, 1, 6).translate(0, 0.5, 0),
      new THREE.MeshStandardMaterial({ color: 0xe8b43c, roughness: 0.25, metalness: 0.85 }),
      240,
      true,
      true,
    );
    this.whitePlaster = inst(box, new THREE.MeshStandardMaterial({ color: 0xedeae0, roughness: 0.84 }), 800, true, true);
    this.baliBrick = inst(box, new THREE.MeshStandardMaterial({ color: 0xa24d34, roughness: 0.9 }), 1800, true, true);
    this.baliStone = inst(box, new THREE.MeshStandardMaterial({ color: 0xc2b398, roughness: 0.92 }), 1800, true, true);
    this.penjorPole = inst(
      buildPenjorPole(),
      new THREE.MeshStandardMaterial({ color: 0xc6a252, roughness: 0.82 }),
      360,
      true,
      true,
    );
    this.penjorJanur = inst(
      buildPenjorJanur(),
      new THREE.MeshStandardMaterial({ color: 0xe8d872, roughness: 0.78 }),
      360,
      false,
      true,
    );

    // Realistic foliage (alpha-tested botanical leaf cards & curved feathered palms — never icosahedrons!)
    const barkTex = makeBarkTextures(maxAniso);
    const leafTex = makeLeafSprigTexture(maxAniso);
    const palmTex = makePalmFrondTexture(maxAniso);
    const leafMat = new THREE.MeshStandardMaterial({
      map: leafTex,
      color: 0xffffff,
      alphaTest: 0.42,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const leafDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: leafTex,
      alphaTest: 0.42,
    });
    this.trunkMesh = inst(
      buildBranchingTrunk(),
      new THREE.MeshStandardMaterial({
        map: barkTex.map,
        bumpMap: barkTex.bumpMap,
        bumpScale: 0.05,
        color: 0xffffff,
        roughness: 0.95,
      }),
      3400,
      true,
      true,
    );
    this.crownNear = inst(buildLeafCrown(true), leafMat, 1200, true, true);
    this.crownNear.customDepthMaterial = leafDepthMat;
    this.crownNear.setColorAt(0, new THREE.Color(0xffffff));
    this.crownFar = inst(buildLeafCrown(false), leafMat, 2800, false, false);
    this.crownFar.setColorAt(0, new THREE.Color(0xffffff));

    this.palmTrunk = inst(
      buildPalmTrunk(),
      new THREE.MeshStandardMaterial({ map: makePalmBarkTexture(maxAniso), color: 0xffffff, roughness: 0.92 }),
      900,
      true,
      true,
    );
    const palmMat = new THREE.MeshStandardMaterial({
      map: palmTex,
      color: 0xffffff,
      alphaTest: 0.36,
      roughness: 0.76,
      side: THREE.DoubleSide,
    });
    this.palmCrown = inst(buildPalmCrown(), palmMat, 900, true, true);
    this.palmCrown.customDepthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: palmTex,
      alphaTest: 0.36,
    });
    this.palmCrown.setColorAt(0, new THREE.Color(0xffffff));

    this.planterMesh = inst(box, new THREE.MeshStandardMaterial({ color: 0x826c58, roughness: 0.9 }), 1200, true, true);
    this.shrubMesh = inst(buildLeafCrown(false), leafMat, 1600, false, true);
    this.shrubMesh.setColorAt(0, new THREE.Color(0xffffff));
    this.flowerMesh = inst(
      new THREE.IcosahedronGeometry(0.18, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }),
      1400,
      false,
      false,
    );
    this.flowerMesh.setColorAt(0, new THREE.Color(0xc83264));

    // Streetlamps, traffic lights, cables & street furniture
    this.lampPole = inst(
      buildStreetLampPole(),
      new THREE.MeshStandardMaterial({ color: 0x2d3238, roughness: 0.45, metalness: 0.65 }),
      1200,
      true,
      true,
    );
    this.lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4ad });
    this.lampBulb = inst(box, this.lampBulbMat, 1200, false, false);
    this.lampGlowMat = new THREE.MeshBasicMaterial({
      map: makeLampGlowTexture(),
      color: 0xffc978,
      transparent: true,
      opacity: this.preset.lampGlowOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.lampGlow = inst(new THREE.PlaneGeometry(2.1, 2.1), this.lampGlowMat, 800, false, false);
    this.trafficRedMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
    this.trafficGreenMat = new THREE.MeshBasicMaterial({ color: 0x2ecc71 });
    this.trafficRed = inst(new THREE.SphereGeometry(0.1, 6, 5), this.trafficRedMat, 500, false, false);
    this.trafficGreen = inst(new THREE.SphereGeometry(0.1, 6, 5), this.trafficGreenMat, 500, false, false);
    this.cableMesh = inst(
      buildCatenaryCable(0.65),
      new THREE.MeshBasicMaterial({ color: 0x16181c }),
      650,
      false,
      false,
    );
    this.benchWood = inst(box, new THREE.MeshStandardMaterial({ color: 0x7b512f, roughness: 0.85 }), 900, true, true);
    this.binMesh = inst(
      new THREE.CylinderGeometry(0.24, 0.2, 0.78, 8).translate(0, 0.39, 0),
      new THREE.MeshStandardMaterial({ color: 0x2d6b48, roughness: 0.72 }),
      700,
      true,
      true,
    );
    this.umbrellaMesh = inst(
      new THREE.ConeGeometry(1.45, 0.56, 10).translate(0, 0.28, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }),
      360,
      true,
      true,
    );
    this.umbrellaMesh.setColorAt(0, new THREE.Color(0xa83226));
    this.cartBody = inst(box, new THREE.MeshStandardMaterial({ color: 0x1e5d84, roughness: 0.65 }), 220, true, true);
    this.cartTarp = inst(box, new THREE.MeshStandardMaterial({ color: 0xb83c28, roughness: 0.85 }), 220, true, true);

    // Distant horizon suburban fill (outside detailed radius, keeps skyline dense)
    this.distantRoad = inst(
      planeXZ,
      new THREE.MeshStandardMaterial({ color: 0x45484c, roughness: 0.96 }),
      1400,
      false,
      false,
    );
    this.distantHouse = inst(
      box,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 }),
      3200,
      false,
      false,
    );
    this.distantHouse.setColorAt(0, new THREE.Color(0xd8d0c2));
    this.distantRoof = inst(
      box,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }),
      3200,
      false,
      false,
    );
    this.distantRoof.setColorAt(0, new THREE.Color(0x8e4b36));

    // Vehicles (sleek metallic clearcoat-like paint & dark reflective cabin glass)
    const carPaintMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.52,
      envMapIntensity: 1.25,
    });
    const carGlassMat = new THREE.MeshStandardMaterial({
      color: 0x15202b,
      roughness: 0.06,
      metalness: 0.88,
      envMapIntensity: 1.4,
    });
    this.sedanBody = inst(buildSedanBody(), carPaintMat, 260, true, true);
    this.sedanBody.setColorAt(0, new THREE.Color(0xffffff));
    this.sedanCabin = inst(buildSedanCabin(), carGlassMat, 260, false, false);
    this.suvBody = inst(buildSuvBody(), carPaintMat, 260, true, true);
    this.suvBody.setColorAt(0, new THREE.Color(0xffffff));
    this.suvCabin = inst(buildSuvCabin(), carGlassMat, 260, false, false);
    this.scooterBody = inst(buildScooterBody(), carPaintMat, 300, true, true);
    this.scooterBody.setColorAt(0, new THREE.Color(0xffffff));
    this.wheelTire = inst(
      buildWheelGeo(0.35, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x161719, roughness: 0.9 }),
      2400,
      false,
      false,
    );
    this.wheelRim = inst(
      buildWheelGeo(0.21, 0.24),
      new THREE.MeshStandardMaterial({ color: 0xc2c6cb, roughness: 0.28, metalness: 0.85 }),
      2400,
      false,
      false,
    );
    this.headlightMesh = inst(box, new THREE.MeshBasicMaterial({ color: 0xfff3cc }), 1100, false, false);
    this.taillightMesh = inst(box, new THREE.MeshBasicMaterial({ color: 0xe6261f }), 1100, false, false);

    // Contact shadow discs under vehicles & pedestrians
    this.contactShadow = inst(
      planeXZ,
      new THREE.MeshBasicMaterial({
        map: makeContactShadowTexture(),
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      }),
      1100,
      false,
      false,
    );

    // Articulated pedestrians (properly oriented along heading, never moonwalking)
    const pedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84 });
    this.pedTorso = inst(buildPedestrianTorso(), pedMat, 420, true, true);
    this.pedTorso.setColorAt(0, new THREE.Color(0xffffff));
    this.pedLimb = inst(buildPedestrianLimb(), pedMat, 1600, false, false);
    this.pedLimb.setColorAt(0, new THREE.Color(0xffffff));
    this.pedHead = inst(buildPedestrianHead(), pedMat, 260, false, false);
    this.pedHead.setColorAt(0, new THREE.Color(0xffffff));
    this.pedHair = inst(buildPedestrianHair(), pedMat, 260, false, false);
    this.pedHair.setColorAt(0, new THREE.Color(0x14100c));
    this.helmetMesh = inst(
      new THREE.SphereGeometry(0.18, 9, 7),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.22, metalness: 0.35 }),
      300,
      false,
      false,
    );
    this.helmetMesh.setColorAt(0, new THREE.Color(0xeae6dc));

    // Subtle driving hood attached to camera when driving
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x263445, roughness: 0.24, metalness: 0.55 });
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.12, 1.35), hoodMat);
    hood.position.set(0, -0.78, -1.65);
    hood.rotation.x = 0.08;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.22, 0.45), new THREE.MeshStandardMaterial({ color: 0x171a1f, roughness: 0.85 }));
    dash.position.set(0, -0.68, -0.95);
    this.carHoodGroup.add(hood, dash);
    this.carHoodGroup.visible = false;
    this.camera.add(this.carHoodGroup);
    this.scene.add(this.camera);

    // Boot directly into Denpasar, Bali on a clean sunlit avenue vista
    this.goToCity(0, false);
  }

  private addInst(
    mesh: THREE.InstancedMesh,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    ry = 0,
    color?: THREE.Color,
  ) {
    const max = mesh.userData.max as number;
    if (mesh.count >= max) return;
    this.dummy.position.set(x, y, z);
    this.dummy.scale.set(sx, sy, sz);
    this.dummy.rotation.set(0, ry, 0);
    this.dummy.updateMatrix();
    this.mat4.multiplyMatrices(this.blockObj.matrix, this.dummy.matrix);
    const idx = mesh.count++;
    mesh.setMatrixAt(idx, this.mat4);
    if (color) {
      mesh.setColorAt(idx, color);
    }
  }

  private addInstRotXYZ(
    mesh: THREE.InstancedMesh,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rx: number,
    ry: number,
    rz: number,
    color?: THREE.Color,
  ) {
    const max = mesh.userData.max as number;
    if (mesh.count >= max) return;
    this.dummy.position.set(x, y, z);
    this.dummy.scale.set(sx, sy, sz);
    this.dummy.rotation.set(rx, ry, rz, 'YXZ');
    this.dummy.updateMatrix();
    this.mat4.multiplyMatrices(this.blockObj.matrix, this.dummy.matrix);
    const idx = mesh.count++;
    mesh.setMatrixAt(idx, this.mat4);
    if (color) mesh.setColorAt(idx, color);
  }

  private updateCitySigns(city: CityProfile) {
    if (this.currentSignCityId === city.id) return;
    this.currentSignCityId = city.id;
    for (let i = 0; i < 6; i++) {
      const spec = city.signs[i % city.signs.length];
      const tex = makeSignTexture(spec, this.maxAniso);
      const mat = this.signMats[i];
      mat.map?.dispose();
      mat.emissiveMap?.dispose();
      mat.map = tex.map;
      mat.emissiveMap = tex.emissiveMap;
      mat.needsUpdate = true;
    }
  }

  setTimeOfDay(tod: TimeOfDay) {
    this.timeOfDay = tod;
    this.preset = TIME_PRESETS[tod];
    this.applyLighting();
  }

  getTimeOfDay(): TimeOfDay {
    return this.timeOfDay;
  }

  private applyLighting() {
    const p = this.preset;
    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.sunLight.position.set(...p.sunDir).normalize().multiplyScalar(140);
    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;
    this.rimLight.color.setHex(p.rimColor);
    this.rimLight.intensity = p.rimIntensity;
    this.rimLight.position.set(-p.sunDir[0], 0.5, -p.sunDir[2]).normalize().multiplyScalar(120);
    this.scene.environmentIntensity = p.envIntensity;
    this.fogBase.setHex(p.fogColor);

    for (const fid of FACADE_IDS) {
      this.facadeMaterials[fid].emissiveIntensity = p.windowEmissive;
    }
    this.storefrontMat.emissiveIntensity = p.shopEmissive;
    for (const sm of this.signMats) {
      sm.emissiveIntensity = p.shopEmissive * 0.72;
    }
    this.lampGlowMat.opacity = p.lampGlowOpacity;
    this.lampGlow.visible = p.lampGlowOpacity > 0.02;
    const bulbBright = p.id === 'malam' ? 0xffe09c : p.id === 'sore' ? 0xffe8b8 : 0xbcbab2;
    this.lampBulbMat.color.setHex(bulbBright);
  }

  setDriving(active: boolean) {
    this.driving = active;
    this.carHoodGroup.visible = active;
    if (active) {
      this.altitude = 1.95;
      this.pitch = clamp(this.pitch, -0.18, 0.22);
      this.showStatus('Mode mengemudi aktif — WASD setir, Shift ngebut');
    } else {
      this.altitude = Math.max(1.9, this.altitude);
      this.showStatus('Turun ke jalan kaki');
    }
  }

  isDriving(): boolean {
    return this.driving;
  }

  showStatus(msg: string, duration = 2.6) {
    this.statusMsg = msg;
    this.statusTimer = duration;
  }

  getCityIndex(): number {
    return this.cityIndex;
  }

  goToCity(index: number, notify = true) {
    this.cityIndex = ((index % CITY_PRESETS.length) + CITY_PRESETS.length) % CITY_PRESETS.length;
    const city = CITY_PRESETS[this.cityIndex];
    const snapped = snapToBlockRoad(CITY_VECS[this.cityIndex]);
    this.pos.set(snapped.x, snapped.y, snapped.z);
    this.north.set(0, 1, 0).projectOnPlane(this.pos).normalize();
    // Advance slightly past the intersection crosswalk so no traffic post crowds the foreground title
    this.pos.addScaledVector(this.north, 13.5 / EARTH_RADIUS).normalize();
    this.north.set(0, 1, 0).projectOnPlane(this.pos).normalize();

    // Frame straight down the N-S avenue slightly angled toward the sunlit right-hand storefronts & penjor
    this.yaw = 0.06;
    this.pitch = city.maxFloors >= 9 ? 0.09 : 0.035;
    this.smoothYaw = this.yaw;
    this.smoothPitch = this.pitch;
    this.altitude = this.driving ? 1.95 : 2.1;
    this.smoothAlt = this.altitude;
    this.currentSpeed = 0;

    this.sky.setMountainProfile(city.mountainHeight, city.mountainTintFar, city.mountainTintNear);
    this.updateCitySigns(city);
    this.rebuildTerrainAndCity(true);
    if (notify) this.showStatus(`Berpindah ke ${city.name}`);
  }

  nextCity() {
    this.goToCity(this.cityIndex + 1, true);
  }

  goToNearestBeach() {
    const east = new THREE.Vector3().crossVectors(this.north, this.pos).normalize();
    const origin = this.pos.clone();
    const dir = new THREE.Vector3();
    const probe = new THREE.Vector3();
    const isWet = (d: THREE.Vector3, m: number) => {
      probe.copy(origin).addScaledVector(d, m / EARTH_RADIUS).normalize();
      const v = this.mask.sampleElevation(probe);
      return v < 0 && !this.mask.isIce(probe, v);
    };

    for (let m = 60; m < 3e6; m *= 1.12) {
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        dir.copy(this.north).multiplyScalar(Math.cos(a)).addScaledVector(east, Math.sin(a));
        if (!isWet(dir, m)) continue;
        let lo = 0;
        let hi = m;
        for (let k = 0; k < 28; k++) {
          const mid = (lo + hi) * 0.5;
          if (isWet(dir, mid)) hi = mid;
          else lo = mid;
        }
        this.pos.copy(origin).addScaledVector(dir, (lo - 15) / EARTH_RADIUS).normalize();
        this.north.set(0, 1, 0).projectOnPlane(this.pos).normalize();
        const newEast = new THREE.Vector3().crossVectors(this.north, this.pos).normalize();
        this.yaw = Math.atan2(dir.dot(newEast), dir.dot(this.north)) + 0.24;
        this.pitch = -0.06;
        this.smoothYaw = this.yaw;
        this.smoothPitch = this.pitch;
        this.driving = false;
        this.carHoodGroup.visible = false;
        this.altitude = 3.8;
        this.smoothAlt = 3.8;
        this.currentSpeed = 0;
        this.rebuildTerrainAndCity(true);
        this.showStatus(isInBaliVec(this.pos) ? 'Tiba di Pantai Kuta, Bali' : 'Tiba di pesisir pantai terdekat');
        return;
      }
    }
    this.showStatus('Pantai terdekat tidak ditemukan');
  }

  rotateLook(dx: number, dy: number) {
    this.yaw -= dx * 0.004;
    this.pitch = clamp(this.pitch + dy * 0.0028, -0.78, 0.55);
  }

  clearInputs() {
    this.held.forward = false;
    this.held.backward = false;
    this.held.left = false;
    this.held.right = false;
    this.held.up = false;
    this.held.down = false;
    this.held.boost = false;
  }

  private resetAllInstances() {
    for (const child of this.cityGroup.children) {
      if (child instanceof THREE.InstancedMesh) {
        child.count = 0;
      }
    }
  }

  private flushAllInstances() {
    for (const child of this.cityGroup.children) {
      if (child instanceof THREE.InstancedMesh) {
        child.instanceMatrix.needsUpdate = true;
        if (child.instanceColor) child.instanceColor.needsUpdate = true;
      }
    }
  }

  private rebuildTerrainAndCity(forceCity = false) {
    this.center.copy(this.pos);
    this.centerNorth.copy(this.north);
    this.centerEast.crossVectors(this.north, this.pos).normalize();
    this.lastBuildAlt = this.altitude;

    const u = this.tmpV1;
    for (let i = 0; i <= this.NR; i++) {
      const c = Math.cos(this.terrainRadii[i]);
      const s = Math.sin(this.terrainRadii[i]);
      for (let j = 0; j <= this.NS; j++) {
        const a = (j / this.NS) * Math.PI * 2;
        const x = Math.sin(a) * s;
        const z = -Math.cos(a) * s;
        const k = (i * (this.NS + 1) + j) * 3;
        const ku = (i * (this.NS + 1) + j) * 2;
        u.copy(this.center).multiplyScalar(c).addScaledVector(this.centerEast, x).addScaledVector(this.centerNorth, -z);
        const px = x * EARTH_RADIUS;
        const pz = z * EARTH_RADIUS;
        this.terrainPos[k] = px;
        this.terrainPos[k + 1] = (c - 1) * EARTH_RADIUS;
        this.terrainPos[k + 2] = pz;
        this.terrainNor[k] = x;
        this.terrainNor[k + 1] = c;
        this.terrainNor[k + 2] = z;

        const v = this.mask.sampleElevation(u);
        const n = deru3(u.x * 750, u.y * 750, u.z * 750) * 0.06;
        const ice = this.mask.isIce(u, v);
        if (ice) {
          this.terrainCol[k] = 0.84;
          this.terrainCol[k + 1] = 0.88;
          this.terrainCol[k + 2] = 0.92;
          this.terrainUv[ku] = 0.008;
          this.terrainUv[ku + 1] = 0.008;
        } else if (v < 0) {
          this.terrainCol[k] = 0.06;
          this.terrainCol[k + 1] = 0.19 + Math.max(0, 0.12 + v * 2);
          this.terrainCol[k + 2] = 0.34 + Math.max(0, 0.12 + v);
          this.terrainUv[ku] = 0.008;
          this.terrainUv[ku + 1] = 0.008;
        } else if (v < 0.0005) {
          this.terrainCol[k] = 0.62;
          this.terrainCol[k + 1] = 0.56;
          this.terrainCol[k + 2] = 0.42;
          this.terrainUv[ku] = 0.008;
          this.terrainUv[ku + 1] = 0.008;
        } else {
          this.terrainCol[k] = 0.72 + Math.min(v, 0.14) * 0.7 + n;
          this.terrainCol[k + 1] = 0.78 + n - Math.min(v, 0.14) * 0.3;
          this.terrainCol[k + 2] = 0.62 + n;
          this.terrainUv[ku] = px / 2200;
          this.terrainUv[ku + 1] = pz / 2200;
        }
      }
    }
    this.terrain.geometry.attributes.position.needsUpdate = true;
    this.terrain.geometry.attributes.normal.needsUpdate = true;
    this.terrain.geometry.attributes.color.needsUpdate = true;
    this.terrain.geometry.attributes.uv.needsUpdate = true;
    this.terrain.position.set(0, 0, 0);

    // Rebuild coastline & ocean before city so shoreline buildings pull back cleanly
    this.nearBeach = this.coast.rebuild(this.center, this.centerNorth, this.mask, isInBaliVec(this.pos));

    const showCity = this.altitude < 2200;
    this.cityGroup.visible = showCity;
    this.cityGroup.position.set(0, 0, 0);
    if (showCity && (forceCity || this.pos.distanceTo(this.cityOrigin) * EARTH_RADIUS > 48)) {
      this.rebuildCity();
    }
    this.distantCityDisc.visible = !showCity && this.altitude < 2.8e5 && this.mask.sampleElevation(this.pos) > 0;
  }

  private rebuildCity() {
    this.cityOrigin.copy(this.pos);
    this.resetAllInstances();
    this.colliders = [];
    this.markers = [];

    const activeIdx = getCityIndexForVec(this.pos);
    const city = CITY_PRESETS[activeIdx];
    this.updateCitySigns(city);

    const { br, kc, kel } = getBlockIndices(this.pos);
    const detailRadius = this.isSoftwareGl ? 6 : 7;
    const farRadius = 12;

    const wVec = this.tmpV2;
    const diff = this.tmpV3;
    const eVec = this.tmpV4;

    const placeTree = (x: number, z: number, height: number, seed: number, isNear: boolean) => {
      const usePalm = acak3(seed * 31, x, z) < city.palmRatio;
      const yaw = acak3(seed * 17, z, x) * Math.PI * 2;
      if (usePalm) {
        const h = height * 1.45;
        this.addInst(this.palmTrunk, x, 0.28, z, h, h, h, yaw);
        // Tip of curved palm trunk sits at local (0.18, 1.0, -0.04) * h
        const tx = x + (Math.cos(yaw) * 0.18 + Math.sin(yaw) * 0.04) * h;
        const tz = z + (-Math.sin(yaw) * 0.18 + Math.cos(yaw) * 0.04) * h;
        const tint = this.foliageVariants[Math.floor(seed * this.foliageVariants.length) % this.foliageVariants.length];
        this.addInst(this.palmCrown, tx, 0.28 + h, tz, h * 0.42, h * 0.42, h * 0.42, yaw, tint);
        return;
      }
      const trunkH = height * 0.56;
      const trunkW = height * 0.19;
      this.addInst(this.trunkMesh, x, 0.28, z, trunkW, trunkH, trunkW, yaw);
      const crownS = height * 0.78;
      const tint = this.foliageVariants[Math.floor(seed * 13) % this.foliageVariants.length];
      this.addInst(isNear ? this.crownNear : this.crownFar, x, 0.28 + height * 0.28, z, crownS, crownS * 0.92, crownS, yaw, tint);
    };

    const addWorldCollider = (lx: number, lz: number, hw: number, hd: number) => {
      // Transform block-local corners to center tangent frame (blocks align within tiny angle near center)
      this.tmpPos2.set(lx, 0, lz).applyMatrix4(this.blockObj.matrix);
      const rPad = 0.75;
      this.colliders.push({
        minX: this.tmpPos2.x - hw - rPad,
        maxX: this.tmpPos2.x + hw + rPad,
        minZ: this.tmpPos2.z - hd - rPad,
        maxZ: this.tmpPos2.z + hd + rPad,
      });
    };

    for (let db = -farRadius; db <= farRadius; db++) {
      for (let dk = -farRadius; dk <= farRadius; dk++) {
        const bi = br + db;
        const ki = kc + dk;
        const l = (bi * BLOCK_SIZE) / EARTH_RADIUS;
        const bj = (ki * BLOCK_SIZE) / kel;
        const cl = Math.cos(l);
        wVec.set(cl * Math.cos(bj), Math.sin(l), cl * Math.sin(bj));
        const bv = blockCenterToVec(bi, ki, kel);
        void bv;
        if (this.mask.sampleElevation(wVec) < 0.001) continue;

        diff.copy(wVec).sub(this.center).multiplyScalar(EARTH_RADIUS);
        const bx = diff.dot(this.centerEast);
        const bz = -diff.dot(this.centerNorth);
        if (
          this.nearBeach &&
          (this.coast.isTooCloseToCoast(bx, bz, this.mask) ||
            this.coast.isTooCloseToCoast(bx - 28, bz - 28, this.mask) ||
            this.coast.isTooCloseToCoast(bx + 28, bz - 28, this.mask) ||
            this.coast.isTooCloseToCoast(bx - 28, bz + 28, this.mask) ||
            this.coast.isTooCloseToCoast(bx + 28, bz + 28, this.mask))
        ) {
          continue;
        }

        eVec.set(-Math.sin(bj), 0, Math.cos(bj));
        this.blockObj.position.set(bx, -(bx * bx + bz * bz) / (2 * EARTH_RADIUS), bz);
        this.blockObj.rotation.set(0, Math.atan2(eVec.dot(this.centerNorth), eVec.dot(this.centerEast)), 0);
        this.blockObj.updateMatrix();

        if (db === 0 && dk === 0) {
          this.centralBlockMatrix.copy(this.blockObj.matrix);
          this.centralBlockInv.copy(this.blockObj.matrix).invert();
        }

        const r = (salt: number) => acak3(((bi % 997) + 997) % 997, ((ki % 991) + 991) % 991, salt);
        const distBlocks = Math.max(Math.abs(db), Math.abs(dk));
        const density = urbanDensity(wVec);
        const isSpawnCorridor = distBlocks <= 1 && (dk === 0 || dk === -1);
        const isLandmarkSlot = db === 2 && dk === 0;

        // Distant ring (lightweight massing for seamless horizon skyline)
        if (distBlocks > detailRadius) {
          if (density < 0.36) continue;
          this.addInst(this.distantRoad, 0, 0.06, ROAD_CENTER_OFFSET, BLOCK_SIZE - ROAD_WIDTH, 1, ROAD_WIDTH);
          this.addInst(this.distantRoad, -ROAD_CENTER_OFFSET, 0.06, 0, ROAD_WIDTH, 1, BLOCK_SIZE - ROAD_WIDTH);
          for (let i = 0; i < 4; i++) {
            const px = i % 2 ? 10 : -10;
            const pz = i < 2 ? -10 : 10;
            if (r(40 + i) < 0.78) {
              const lw = 10 + r(50 + i) * 5;
              const ld = 10 + r(55 + i) * 5;
              const maxH = city.maxFloors * FLOOR_HEIGHT;
              const minH = city.minFloors * FLOOR_HEIGHT;
              const h = minH + r(60 + i) * (maxH - minH) * 0.78;
              this.tmpColor.setHex(city.wallTints[i % city.wallTints.length]);
              this.addInst(this.distantHouse, px, 0, pz, lw, h, ld, 0, this.tmpColor);
              this.tmpColor.setHex(city.roofColor);
              this.addInst(this.distantRoof, px, h, pz, lw + 0.6, 1.1, ld + 0.6, 0, this.tmpColor);
            } else {
              placeTree(px, pz, 6 + r(70 + i) * 4, r(75 + i), false);
            }
          }
          continue;
        }

        const isNearDetail = distBlocks <= 3;
        const kind = classifyBlock(bi, ki, density, city, isSpawnCorridor, isLandmarkSlot);

        if (kind === 'forest') {
          for (let i = 0; i < 6; i++) {
            placeTree(r(i) * 40 - 20, r(i + 9) * 40 - 20, 4.8 + r(i + 18) * 4.2, r(i + 27), isNearDetail);
          }
          continue;
        }

        // === Disjoint 3-part road surface (ZERO Z-fighting!) ===
        const segLen = BLOCK_SIZE - ROAD_WIDTH; // 38 m
        this.addInst(this.roadSegEW, 0, 0.08, ROAD_CENTER_OFFSET, segLen, 1, ROAD_WIDTH);
        this.addInst(this.roadSegNS, -ROAD_CENTER_OFFSET, 0.08, 0, ROAD_WIDTH, 1, segLen);
        this.addInst(this.roadInter, -ROAD_CENTER_OFFSET, 0.08, ROAD_CENTER_OFFSET, ROAD_WIDTH, 1, ROAD_WIDTH);

        // Crosswalks & crisp stop bars at intersection edges
        for (let j = -3; j <= 3; j++) {
          this.addInst(this.zebraMesh, -16.2, 0.11, ROAD_CENTER_OFFSET + j * 1.18, 2.8, 1, 0.56);
          this.addInst(this.zebraMesh, -ROAD_CENTER_OFFSET + j * 1.18, 0.11, 16.2, 0.56, 1, 2.8);
        }
        // Stop lines slightly behind crosswalks
        this.addInst(this.zebraMesh, -13.6, 0.11, ROAD_CENTER_OFFSET, 0.36, 1, ROAD_WIDTH - 1.2);
        this.addInst(this.zebraMesh, -ROAD_CENTER_OFFSET, 0.11, 13.6, ROAD_WIDTH - 1.2, 1, 0.36);

        // Raised sidewalk slab (37.4 x 37.4 m, top at y = 0.28)
        this.addInst(this.sidewalkMesh, 0, 0, 0, SIDEWALK_SIZE, 0.28, SIDEWALK_SIZE);

        // Regional perimeter curbs (top at y = 0.30)
        const curbEdge = SIDEWALK_SIZE / 2 + 0.16; // 18.86
        if (city.curbStyle === 'striped') {
          if (distBlocks <= 4) {
            for (let i = -18, n = 0; i <= 18; i += 1.6, n++) {
              const cm = n % 2 === 0 ? this.curbDark : this.curbLight;
              this.addInst(cm, i, 0.02, curbEdge, 1.58, 0.29, 0.28);
              this.addInst(cm, i, 0.02, -curbEdge, 1.58, 0.29, 0.28);
              this.addInst(cm, -curbEdge, 0.02, i, 0.28, 0.29, 1.58);
              this.addInst(cm, curbEdge, 0.02, i, 0.28, 0.29, 1.58);
            }
          }
        } else {
          const cm = city.curbStyle === 'sandstone' ? this.curbSandstone : this.curbGranite;
          this.addInst(cm, 0, 0.02, curbEdge, SIDEWALK_SIZE + 0.5, 0.29, 0.28);
          this.addInst(cm, 0, 0.02, -curbEdge, SIDEWALK_SIZE + 0.5, 0.29, 0.28);
          this.addInst(cm, -curbEdge, 0.02, 0, 0.28, 0.29, SIDEWALK_SIZE + 0.5);
          this.addInst(cm, curbEdge, 0.02, 0, 0.28, 0.29, SIDEWALK_SIZE + 0.5);
        }

        // Curved cobra-head streetlamps facing the road
        if (distBlocks <= 5) {
          for (const lx of [-11, 11]) {
            this.addInst(this.lampPole, lx, 0.28, 18.1, 1, 1, 1, 0);
            this.addInst(this.lampBulb, lx, 6.54, 20.25, 0.26, 0.06, 0.44);
            if (isNearDetail) this.addInst(this.lampGlow, lx, 6.2, 20.25, 1, 1, 1);
          }
          for (const lz of [-11, 11]) {
            this.addInst(this.lampPole, -18.1, 0.28, lz, 1, 1, 1, -Math.PI / 2);
            this.addInst(this.lampBulb, -20.25, 6.54, lz, 0.44, 0.06, 0.26);
            if (isNearDetail) this.addInst(this.lampGlow, -20.25, 6.2, lz, 1, 1, 1);
          }
          // Traffic light pole at intersection corner (-18.1, +18.1) with flush-mounted signal lenses
          this.addInst(this.ironMesh, -18.1, 0.28, 18.1, 0.19, 4.8, 0.19);
          this.addInst(this.ironMesh, -18.1, 4.5, 18.1, 0.42, 1.15, 0.42);
          this.addInst(this.trafficRed, -18.1, 5.32, 18.23, 1, 1, 1);
          this.addInst(this.trafficGreen, -18.23, 4.82, 18.1, 1, 1, 1);
        }

        // Subtle sagging catenary overhead utility cables (Indonesian / Tokyo flavor, near blocks only)
        if (distBlocks <= 2 && (city.curbStyle === 'striped' || city.id === 'tokyo')) {
          this.addInst(this.ironMesh, 17.9, 0.28, 17.9, 0.22, 8.6, 0.22);
          this.addInst(this.ironMesh, 17.9, 8.2, 17.9, 1.4, 0.1, 0.1);
          for (const cy of [8.1, 7.65]) {
            this.addInst(this.cableMesh, -6.1, cy, 17.9, BLOCK_SIZE, 1, 1, 0);
            this.addInst(this.cableMesh, 17.9, cy - 0.15, -6.1, BLOCK_SIZE, 1, 1, Math.PI / 2);
          }
        }

        // Street trees lining the boulevard
        if (kind !== 'sawah') {
          for (const offset of [-13, 0, 13]) {
            if (r(210 + offset) < 0.78) placeTree(offset, -17.6, 4.4 + r(220 + offset) * 2.2, r(230 + offset), isNearDetail);
            if (r(240 + offset) < 0.78) placeTree(17.6, offset, 4.4 + r(250 + offset) * 2.2, r(260 + offset), isNearDetail);
          }
        }

        // Near-block sidewalk micro-vignettes (planters, flowers, benches, bins, umbrellas, gerobak)
        if (isNearDetail && (kind === 'urban' || kind === 'plaza_cafe')) {
          for (const px of [-7.5, 4.5, 13.5]) {
            this.addInst(this.planterMesh, px, 0.28, 17.3, 1.5, 0.52, 0.78);
            this.addInst(this.shrubMesh, px, 0.45, 17.3, 1.35, 0.95, 0.95, r(px));
            if (r(300 + px) < 0.65) {
              const fc = this.flowerColors[Math.floor(r(310 + px) * this.flowerColors.length)];
              this.addInst(this.flowerMesh, px - 0.3, 1.05, 17.3, 1, 1, 1, 0, fc);
              this.addInst(this.flowerMesh, px + 0.32, 0.98, 17.25, 0.85, 0.85, 0.85, 0.5, fc);
            }
          }
          // Wooden bench & bin on north sidewalk edge
          this.addInst(this.benchWood, -6, 0.72, -17.1, 1.9, 0.08, 0.56);
          this.addInst(this.benchWood, -6, 0.98, -17.38, 1.9, 0.42, 0.07);
          this.addInst(this.ironMesh, -6.75, 0.28, -17.1, 0.08, 0.46, 0.5);
          this.addInst(this.ironMesh, -5.25, 0.28, -17.1, 0.08, 0.46, 0.5);
          this.addInst(this.binMesh, -9.2, 0.28, -17.1, 1, 1, 1);

          // Indonesian gerobak food cart
          if (city.hasGerobak && r(340) < 0.42) {
            this.addInst(this.cartBody, -17.2, 0.58, 8.5, 1.15, 1.0, 2.2);
            this.addInst(this.cartTarp, -17.2, 2.65, 8.5, 1.65, 0.14, 2.65);
            for (const dz of [-1.0, 1.0]) {
              this.addInst(this.ironMesh, -17.2, 1.58, 8.5 + dz, 0.06, 1.1, 0.06);
              this.addInst(this.wheelTire, -17.7, 0.56, 8.5 + dz, 0.85, 0.85, 0.6, Math.PI / 2);
            }
          }

          // Sidewalk cafe umbrella on select corners
          if (r(350) < 0.35) {
            const uc = this.tmpColor.setHex(city.awningColors[Math.floor(r(351) * city.awningColors.length)]);
            this.addInst(this.ironMesh, 12.5, 0.28, -15.4, 0.07, 2.35, 0.07);
            this.addInst(this.umbrellaMesh, 12.5, 2.55, -15.4, 1, 1, 1, r(352) * 3, uc);
            this.addInst(this.whitePlaster, 12.5, 0.96, -15.4, 1.1, 0.06, 1.1);
          }

          // Balinese candi bentar split gates & curved penjor poles
          if (city.hasBaliOrnament) {
            if (r(360) < 0.72) {
              // Candi bentar facing the N-S avenue (-X)
              const tiers: [number, number, number, number][] = [
                [1.1, 0, 0.85, 0.82],
                [0.88, 0.85, 0.75, 0.7],
                [0.64, 1.6, 0.65, 0.58],
                [0.42, 2.25, 0.55, 0.48],
              ];
              for (const side of [-1, 1]) {
                for (const [w, y, h, d] of tiers) {
                  const cz = side * (1.1 + w / 2);
                  this.addInst(this.baliBrick, -17.2, 0.28 + y, cz, d, h, w);
                  this.addInst(this.baliStone, -17.2, 0.28 + y + h, cz, d + 0.14, 0.13, w + 0.14);
                }
              }
            }
            // Graceful arching penjor bamboo poles along avenue
            if (r(370) < 0.82) {
              for (const pz of [-5.5, 5.5]) {
                this.addInst(this.penjorPole, -18.2, 0.28, pz, 1, 1, 1, -Math.PI / 2);
                this.addInst(this.penjorJanur, -18.2, 0.28, pz, 1, 1, 1, -Math.PI / 2);
              }
            }
            if (r(371) < 0.65) {
              this.addInst(this.penjorPole, -3.5, 0.28, 18.2, 1, 1, 1, 0);
              this.addInst(this.penjorJanur, -3.5, 0.28, 18.2, 1, 1, 1, 0);
            }
          }
        }

        // === Special block types ===
        if (kind === 'park') {
          this.addInst(this.grassMesh, 0, 0.28, 0, 32, 0.08, 32);
          this.addInst(this.waterPoolMesh, 0, 0.34, 0, 9, 0.08, 9);
          this.addInst(this.trimMesh, 0, 0.34, 4.7, 9.8, 0.32, 0.4);
          this.addInst(this.trimMesh, 0, 0.34, -4.7, 9.8, 0.32, 0.4);
          this.addInst(this.trimMesh, 4.7, 0.34, 0, 0.4, 0.32, 9.8);
          this.addInst(this.trimMesh, -4.7, 0.34, 0, 0.4, 0.32, 9.8);
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + 0.3;
            const rad = 10.5 + (i % 2) * 2.5;
            placeTree(Math.cos(a) * rad, Math.sin(a) * rad, 5.2 + r(i + 400) * 3.2, r(i + 410), isNearDetail);
          }
          this.markers.push({ x: bx, z: bz, color: '#58a862' });
          continue;
        }

        if (kind === 'sawah') {
          this.addInst(this.grassMesh, 0, 0.28, 0, 34, 0.06, 34);
          for (let sx = -11; sx <= 11; sx += 11) {
            this.addInst(this.waterPoolMesh, sx, 0.32, 0, 9.6, 0.08, 30);
            for (let sz = -13; sz <= 13; sz += 2.4) {
              this.addInst(this.riceMesh, sx, 0.36, sz, 9.0, 0.48, 0.72);
            }
          }
          placeTree(15.5, -14.5, 6.2, r(420), isNearDetail);
          placeTree(-15.5, 14.5, 5.8, r(421), isNearDetail);
          this.markers.push({ x: bx, z: bz, color: '#8cc446' });
          continue;
        }

        if (kind === 'mosque') {
          this.addInst(this.grassMesh, 0, 0.28, 0, 33, 0.06, 33);
          this.addInst(this.whitePlaster, 0, 0.34, 0, 17, 7.2, 17);
          this.addInst(this.trimMesh, 0, 7.54, 0, 17.8, 0.5, 17.8);
          this.addInst(this.domeMesh, 0, 7.9, 0, 6.2, 6.0, 6.2);
          this.addInst(this.goldMesh, 0, 13.7, 0, 0.65, 2.2, 0.65);
          for (const mx of [-10.5, 10.5]) {
            this.addInst(this.whitePlaster, mx, 0.34, 10.5, 2.0, 19, 2.0);
            this.addInst(this.domeMesh, mx, 19.3, 10.5, 1.35, 1.8, 1.35);
            this.addInst(this.goldMesh, mx, 21.0, 10.5, 0.35, 1.2, 0.35);
          }
          addWorldCollider(0, 0, 9.0, 9.0);
          this.markers.push({ x: bx, z: bz, color: '#2ec49c' });
          continue;
        }

        if (kind === 'monument') {
          this.addInst(this.grassMesh, 0, 0.28, 0, 34, 0.06, 34);
          this.addInst(this.whitePlaster, 0, 0.34, 0, 16, 1.6, 16);
          this.addInst(this.whitePlaster, 0, 1.94, 0, 10.5, 1.8, 10.5);
          this.addInst(this.whitePlaster, 0, 3.74, 0, 3.1, 29, 3.1);
          this.addInst(this.trimMesh, 0, 32.7, 0, 4.8, 1.1, 4.8);
          this.addInst(this.goldMesh, 0, 33.8, 0, 2.2, 4.4, 2.2);
          for (const sx of [-13.5, 13.5]) {
            for (const sz of [-13.5, 13.5]) placeTree(sx, sz, 5.5, r(sx + sz), isNearDetail);
          }
          addWorldCollider(0, 0, 8.2, 8.2);
          this.markers.push({ x: bx, z: bz, color: '#f0c442' });
          continue;
        }

        if (kind === 'plaza_cafe') {
          this.addInst(this.grassMesh, -10, 0.28, -9, 12, 0.08, 14);
          placeTree(-12, -12, 5.6, r(440), isNearDetail);
          placeTree(-8, -6, 4.8, r(441), isNearDetail);
          // Cozy cafe pavilion
          this.addInst(this.storefrontMesh, 6, 0.28, -5, 12, GROUND_FLOOR_HEIGHT, 9);
          this.addInst(this.fasciaMesh, 6, 0.28 + GROUND_FLOOR_HEIGHT, -5, 13.4, 0.32, 10.4);
          this.addInst(
            city.defaultRoof === 'mansard' ? this.hipRoofSlate : this.hipRoofTerra,
            6,
            0.28 + GROUND_FLOOR_HEIGHT + 0.32,
            -5,
            13.6,
            2.6,
            10.6,
          );
          this.addInst(this.signMeshes[Math.floor(r(442) * 6)], 6, 0.28 + GROUND_FLOOR_HEIGHT + 0.12, 0.28, 5.2, 0.96, 1);
          for (const ux of [-5, 1, 7]) {
            const uc = this.tmpColor.setHex(city.awningColors[Math.abs(ux) % city.awningColors.length]);
            this.addInst(this.ironMesh, ux, 0.28, 7.5, 0.07, 2.35, 0.07);
            this.addInst(this.umbrellaMesh, ux, 2.55, 7.5, 1, 1, 1, ux, uc);
            this.addInst(this.whitePlaster, ux, 0.96, 7.5, 1.15, 0.06, 1.15);
          }
          addWorldCollider(6, -5, 6.2, 4.7);
          this.markers.push({ x: bx, z: bz, color: '#e2843a' });
          continue;
        }

        // === Standard Urban / Suburban block with varied rectangular parcels ===
        const parcels = generateBlockParcels(bi, ki, density, city);
        for (let pi = 0; pi < parcels.length; pi++) {
          const p = parcels[pi];
          const baseY = 0.28;
          const totalUpperH = Math.max(1, p.floors - 1) * FLOOR_HEIGHT;
          const groundH = p.archetype === 1 ? 0 : GROUND_FLOOR_HEIGHT;
          const shaftH = p.archetype === 1 ? 3.5 : totalUpperH;
          const shaftY = baseY + groundH;
          const topY = shaftY + shaftH;

          // Soft AO skirt beneath building
          this.addInst(this.rectAoMesh, p.x, baseY + 0.015, p.z, p.w * 1.48, 1, p.d * 1.48);

          // Ground-floor illuminated arcaded storefront + 3D projecting structural columns
          if (groundH > 0) {
            this.addInst(this.storefrontMesh, p.x, baseY, p.z, p.w - 0.16, groundH, p.d - 0.16);
            // Corner & mid-bay structural pillars
            const colStepsX = p.w > 12 ? [-0.5, -0.17, 0.17, 0.5] : [-0.5, 0, 0.5];
            const colStepsZ = p.d > 12 ? [-0.5, -0.17, 0.17, 0.5] : [-0.5, 0, 0.5];
            for (const fx of colStepsX) {
              this.addInst(this.pillarMesh, p.x + fx * p.w, baseY, p.z + p.d / 2, 0.42, groundH, 0.42);
              this.addInst(this.pillarMesh, p.x + fx * p.w, baseY, p.z - p.d / 2, 0.42, groundH, 0.42);
            }
            for (const fz of colStepsZ) {
              this.addInst(this.pillarMesh, p.x - p.w / 2, baseY, p.z + fz * p.d, 0.42, groundH, 0.42);
              this.addInst(this.pillarMesh, p.x + p.w / 2, baseY, p.z + fz * p.d, 0.42, groundH, 0.42);
            }

            // Road-facing canopies/awnings & crisp localized signage (NEVER slapped on back walls!)
            const awnColor = this.tmpColor.setHex(city.awningColors[p.awningIndex % city.awningColors.length]);
            const signMesh = this.signMeshes[p.signIndex % 6];
            const signW = Math.min(5.6, Math.max(3.2, p.w * 0.58));
            const signWD = Math.min(5.6, Math.max(3.2, p.d * 0.58));

            if (p.facesSouth) {
              this.addInst(this.awningMesh, p.x, baseY + groundH - 0.18, p.z + p.d / 2 + 0.55, p.w + 0.1, 0.18, 1.15, 0, awnColor);
              if (isNearDetail) this.addInst(signMesh, p.x, baseY + groundH + 0.45, p.z + p.d / 2 + 0.16, signW, 0.88, 1, 0);
            }
            if (p.facesNorth) {
              this.addInst(this.awningMesh, p.x, baseY + groundH - 0.18, p.z - p.d / 2 - 0.55, p.w + 0.1, 0.18, 1.15, 0, awnColor);
              if (isNearDetail) this.addInst(signMesh, p.x, baseY + groundH + 0.45, p.z - p.d / 2 - 0.16, signW, 0.88, 1, Math.PI);
            }
            if (p.facesWest) {
              this.addInst(this.awningMesh, p.x - p.w / 2 - 0.55, baseY + groundH - 0.18, p.z, 1.15, 0.18, p.d + 0.1, 0, awnColor);
              if (isNearDetail) this.addInst(signMesh, p.x - p.w / 2 - 0.16, baseY + groundH + 0.45, p.z, signWD, 0.88, 1, -Math.PI / 2);
            }
            if (p.facesEast) {
              this.addInst(this.awningMesh, p.x + p.w / 2 + 0.55, baseY + groundH - 0.18, p.z, 1.15, 0.18, p.d + 0.1, 0, awnColor);
              if (isNearDetail) this.addInst(signMesh, p.x + p.w / 2 + 0.16, baseY + groundH + 0.45, p.z, signWD, 0.88, 1, Math.PI / 2);
            }
          }

          // Main upper facade shaft
          const shaftMesh = this.facadeMeshes[p.facade][p.floors];
          const wallTint = this.tmpColor.setHex(city.wallTints[p.tintIndex % city.wallTints.length]);
          this.addInst(shaftMesh, p.x, shaftY, p.z, p.w, shaftH, p.d, 0, wallTint);

          // Horizontal cornice floor ledges (every floor on ruko/Paris, every 2 floors on tall towers)
          const stepFl = p.floors >= 9 ? 2 : 1;
          const upperCount = Math.max(1, p.floors - 1);
          for (let fl = 0; fl < upperCount; fl += stepFl) {
            if (p.facade === 'glass_curtain' && fl % 3 !== 0) continue;
            this.addInst(this.trimMesh, p.x, shaftY + fl * FLOOR_HEIGHT - 0.04, p.z, p.w + 0.34, 0.16, p.d + 0.34);
          }

          // Projecting 3D balconies & outdoor AC units on near detailed blocks
          if (isNearDetail && groundH > 0) {
            for (let fl = 0; fl < Math.min(upperCount, 5); fl++) {
              const fy = shaftY + fl * FLOOR_HEIGHT;
              if (p.hasBalcony && (fl + pi) % 2 === 0) {
                const bw = Math.min(3.8, p.w * 0.42);
                const bd = Math.min(3.8, p.d * 0.42);
                if (p.facesSouth) {
                  this.addInst(this.trimMesh, p.x, fy, p.z + p.d / 2 + 0.46, bw, 0.14, 0.92);
                  this.addInst(this.ironMesh, p.x, fy + 0.92, p.z + p.d / 2 + 0.88, bw, 0.07, 0.06);
                  this.addInst(this.ironMesh, p.x - bw / 2 + 0.1, fy + 0.12, p.z + p.d / 2 + 0.88, 0.05, 0.82, 0.05);
                  this.addInst(this.ironMesh, p.x + bw / 2 - 0.1, fy + 0.12, p.z + p.d / 2 + 0.88, 0.05, 0.82, 0.05);
                }
                if (p.facesWest) {
                  this.addInst(this.trimMesh, p.x - p.w / 2 - 0.46, fy, p.z, 0.92, 0.14, bd);
                  this.addInst(this.ironMesh, p.x - p.w / 2 - 0.88, fy + 0.92, p.z, 0.06, 0.07, bd);
                  this.addInst(this.ironMesh, p.x - p.w / 2 - 0.88, fy + 0.12, p.z - bd / 2 + 0.1, 0.05, 0.82, 0.05);
                  this.addInst(this.ironMesh, p.x - p.w / 2 - 0.88, fy + 0.12, p.z + bd / 2 - 0.1, 0.05, 0.82, 0.05);
                }
              } else if (p.hasAcUnits && (fl * 3 + pi) % 3 === 0) {
                if (p.facesWest) {
                  this.addInst(this.acUnitMesh, p.x - p.w / 2 - 0.2, fy + 0.45, p.z + (fl % 2 ? 1.8 : -1.8), 0.36, 0.56, 0.84);
                }
                if (p.facesSouth) {
                  this.addInst(this.acUnitMesh, p.x + (fl % 2 ? -1.8 : 1.8), fy + 0.45, p.z + p.d / 2 + 0.2, 0.84, 0.56, 0.36);
                }
              }
            }
          }

          // Roof silhouette (hip terracotta, Paris slate mansard, or flat parapet + penthouse/setback)
          if (p.roof === 'hip' || p.roof === 'mansard') {
            const isMansard = p.roof === 'mansard';
            const over = isMansard ? 0.55 : 1.35;
            const roofH = isMansard ? 2.85 : Math.min(4.2, Math.max(2.1, Math.min(p.w, p.d) * 0.29));
            this.addInst(this.fasciaMesh, p.x, topY, p.z, p.w + over, 0.26, p.d + over);
            this.addInst(
              isMansard ? this.hipRoofSlate : this.hipRoofTerra,
              p.x,
              topY + 0.24,
              p.z,
              p.w + over + 0.15,
              roofH,
              p.d + over + 0.15,
            );
            // Ridge cap trim
            const ridgeW = (p.w + over) * (isMansard ? 0.68 : 0.28);
            const ridgeD = (p.d + over) * (isMansard ? 0.68 : 0.28);
            this.addInst(this.trimMesh, p.x, topY + 0.24 + roofH, p.z, ridgeW, 0.18, ridgeD);
          } else {
            // Recessed roof slab + stepped parapet walls
            this.addInst(this.flatRoofMesh, p.x, topY, p.z, p.w, 0.24, p.d);
            const ph = p.floors >= 9 ? 1.15 : 0.68;
            this.addInst(this.trimMesh, p.x, topY, p.z + p.d / 2 - 0.08, p.w + 0.28, ph, 0.3);
            this.addInst(this.trimMesh, p.x, topY, p.z - p.d / 2 + 0.08, p.w + 0.28, ph, 0.3);
            this.addInst(this.trimMesh, p.x - p.w / 2 + 0.08, topY, p.z, 0.3, ph, p.d + 0.28);
            this.addInst(this.trimMesh, p.x + p.w / 2 - 0.08, topY, p.z, 0.3, ph, p.d + 0.28);

            let crownY = topY + 0.24;
            // Stepped setback crown for tall skyscrapers
            if (p.hasSetback) {
              const sw = p.w * 0.64;
              const sd = p.d * 0.64;
              const sh = FLOOR_HEIGHT * 2.2;
              this.addInst(this.facadeMeshes[p.facade][3], p.x, crownY, p.z, sw, sh, sd, 0, wallTint);
              this.addInst(this.trimMesh, p.x, crownY + sh, p.z, sw + 0.4, 0.65, sd + 0.4);
              crownY += sh + 0.65;
            }
            // Rooftop mechanical penthouse / stairwell
            this.addInst(this.flatRoofMesh, p.x + p.w * 0.14, crownY, p.z - p.d * 0.14, Math.min(4.2, p.w * 0.3), 2.1, Math.min(3.8, p.d * 0.3));
            // HVAC chillers
            this.addInst(this.acUnitMesh, p.x - p.w * 0.2, crownY, p.z + p.d * 0.18, 1.35, 0.9, 1.1);
            if (p.hasWaterTank) {
              const tc = this.tmpColor.setHex(pi % 2 === 0 ? 0xd96b24 : 0x24669c);
              this.addInst(this.waterTankMesh, p.x - p.w * 0.26, crownY, p.z - p.d * 0.22, 1.5, 1.9, 1.5, 0, tc);
            }
            if (p.hasAntenna) {
              const ah = 4.5 + p.seed * 6.5;
              this.addInst(this.ironMesh, p.x, crownY + 1.8, p.z, 0.14, ah, 0.14);
              this.addInst(this.beaconMesh, p.x, crownY + 1.8 + ah + 0.15, p.z, 1, 1, 1);
            }
          }

          if (distBlocks <= 2) addWorldCollider(p.x, p.z, p.w / 2, p.d / 2);
          if (distBlocks <= 3) {
            this.markers.push({ x: bx + p.x, z: bz + p.z, color: p.floors >= 9 ? '#88b4d8' : '#b8b1a3' });
          }
        }
      }
    }

    this.flushAllInstances();
    this.ensureAgents(city);
    this.updateDynamicAgents(performance.now() / 1000);
  }

  private ensureAgents(city: CityProfile) {
    if (this.vehicles.length > 0 && this.lastBuiltDrivingSide === city.drivingSide) return;
    this.lastBuiltDrivingSide = city.drivingSide;
    this.vehicles = [];
    this.peds = [];

    const lanes = getTrafficLanes(city.drivingSide);
    let seed = 10;
    const rnd = () => {
      seed++;
      return acak3(seed * 3.1, seed * 7.7, seed * 1.3);
    };

    // Populate continuous cross-tile road corridors (-3..+3 blocks)
    for (let corridor = -3; corridor <= 3; corridor++) {
      for (const lane of lanes) {
        const count = Math.abs(corridor) <= 1 ? 6 : 3;
        for (let i = 0; i < count; i++) {
          const roll = rnd();
          const kind: 'sedan' | 'suv' | 'scooter' =
            roll < city.scooterRatio ? 'scooter' : roll < city.scooterRatio + (1 - city.scooterRatio) * 0.55 ? 'sedan' : 'suv';
          this.vehicles.push({
            corridorOffset: corridor * BLOCK_SIZE,
            lane,
            kind,
            phase: (i / count) * TRAFFIC_SPAN + rnd() * 28,
            speed: (kind === 'scooter' ? 8.2 : 9.4) + rnd() * 3.4,
            color: this.fleetColors[Math.floor(rnd() * this.fleetColors.length)],
            jacketColor: this.shirtColors[Math.floor(rnd() * this.shirtColors.length)],
          });
        }
      }
    }

    // Populate continuous multi-block strolling pedestrians
    for (let corridor = -2; corridor <= 2; corridor++) {
      for (const axis of ['ew', 'ns'] as const) {
        for (const sideOffset of [17.4, -17.4]) {
          const count = Math.abs(corridor) <= 1 ? 5 : 2;
          for (let i = 0; i < count; i++) {
            this.peds.push({
              corridorOffset: corridor * BLOCK_SIZE,
              axis,
              sideOffset,
              phase: (i / count) * 320 + rnd() * 20,
              speed: 1.05 + rnd() * 0.65,
              direction: rnd() < 0.5 ? 1 : -1,
              skin: this.skinColors[Math.floor(rnd() * this.skinColors.length)],
              shirt: this.shirtColors[Math.floor(rnd() * this.shirtColors.length)],
              pants: this.pantsColors[Math.floor(rnd() * this.pantsColors.length)],
              hair: this.hairColors[Math.floor(rnd() * this.hairColors.length)],
            });
          }
        }
      }
    }
  }

  private updateDynamicAgents(timeSec: number) {
    if (!this.cityGroup.visible) return;
    // Reset dynamic buffers
    this.sedanBody.count = 0;
    this.sedanCabin.count = 0;
    this.suvBody.count = 0;
    this.suvCabin.count = 0;
    this.scooterBody.count = 0;
    this.wheelTire.count = 0;
    this.wheelRim.count = 0;
    this.headlightMesh.count = 0;
    this.taillightMesh.count = 0;
    this.contactShadow.count = 0;
    this.pedTorso.count = 0;
    this.pedLimb.count = 0;
    this.pedHead.count = 0;
    this.pedHair.count = 0;
    this.helmetMesh.count = 0;

    // Cycle traffic lights smoothly (green N-S vs red E-W)
    const nsGreen = Math.floor(timeSec / 12) % 2 === 0;
    this.trafficRedMat.color.setHex(nsGreen ? 0xff3b30 : 0x2ecc71);
    this.trafficGreenMat.color.setHex(nsGreen ? 0x2ecc71 : 0xff3b30);

    // Anchor dynamic agents cleanly to central block frame so every car sits dead-center in its lane
    this.blockObj.matrix.copy(this.centralBlockMatrix);
    const roadY = 0.08;

    // Player local position (for gentle culling)
    const pOffX = -this.cityGroup.position.x;
    const pOffZ = -this.cityGroup.position.z;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const along = wrapCorridorPos(v.phase, v.speed * v.lane.direction, timeSec, TRAFFIC_SPAN);
      const isEw = v.lane.axis === 'ew';
      const x = isEw ? along : v.corridorOffset + v.lane.offsetInBlock;
      const z = isEw ? v.corridorOffset + v.lane.offsetInBlock : along;
      if (Math.abs(x - pOffX) > 290 && Math.abs(z - pOffZ) > 290) continue;

      // Skip vehicle if directly over the beach setback or right inside the player's camera lens
      this.tmpPos2.set(x, 0, z).applyMatrix4(this.centralBlockMatrix);
      if (this.altitude < 10 && Math.hypot(this.tmpPos2.x - pOffX, this.tmpPos2.z - pOffZ) < (this.driving ? 4.5 : 7.5)) {
        continue;
      }
      if (this.nearBeach && this.coast.isTooCloseToCoast(this.tmpPos2.x, this.tmpPos2.z, this.mask)) continue;

      // Vehicle meshes face +X at yaw = 0
      const yaw = isEw ? (v.lane.direction > 0 ? 0 : Math.PI) : v.lane.direction > 0 ? -Math.PI / 2 : Math.PI / 2;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const toLocal = (fx: number, fz: number): [number, number] => [x + fx * cos + fz * sin, z - fx * sin + fz * cos];

      if (v.kind === 'scooter') {
        this.addInst(this.scooterBody, x, roadY, z, 1, 1, 1, yaw, v.color);
        this.addInst(this.contactShadow, x, roadY + 0.018, z, 1.9, 1, 0.85, yaw);
        for (const wx of [-0.62, 0.62]) {
          const [tx, tz] = toLocal(wx, 0);
          this.addInst(this.wheelTire, tx, roadY + 0.25, tz, 0.72, 0.72, 0.55, yaw);
          this.addInst(this.wheelRim, tx, roadY + 0.25, tz, 0.65, 0.65, 0.6, yaw);
        }
        // Rider torso, dark jacket/arms + helmet
        const [rx, rz] = toLocal(-0.08, 0);
        this.addInst(this.pedTorso, rx, roadY + 0.78, rz, 0.92, 0.92, 0.92, yaw, v.jacketColor);
        for (const s of [-1, 1]) {
          const [ax, az] = toLocal(0.14, s * 0.24);
          this.addInstRotXYZ(this.pedLimb, ax, roadY + 1.28, az, 0.62, 0.64, 0.62, 0, yaw, -0.78, v.jacketColor);
        }
        this.addInst(this.helmetMesh, rx, roadY + 1.56, rz, 1, 1, 1, yaw, this.fleetColors[2 + (i % 5)]);
        const [hx, hz] = toLocal(0.68, 0);
        this.addInst(this.headlightMesh, hx, roadY + 1.05, hz, 0.08, 0.14, 0.2, yaw);
        const [tlx, tlz] = toLocal(-0.82, 0);
        this.addInst(this.taillightMesh, tlx, roadY + 0.72, tlz, 0.08, 0.12, 0.22, yaw);
      } else {
        const isSuv = v.kind === 'suv';
        this.addInst(isSuv ? this.suvBody : this.sedanBody, x, roadY, z, 1, 1, 1, yaw, v.color);
        this.addInst(isSuv ? this.suvCabin : this.sedanCabin, x, roadY, z, 1, 1, 1, yaw);
        this.addInst(this.contactShadow, x, roadY + 0.018, z, 4.9, 1, 2.35, yaw);
        for (const wx of [-1.36, 1.36]) {
          for (const wz of [-0.9, 0.9]) {
            const [tx, tz] = toLocal(wx, wz);
            this.addInst(this.wheelTire, tx, roadY + 0.35, tz, isSuv ? 1.08 : 0.96, isSuv ? 1.08 : 0.96, 1, yaw);
            this.addInst(this.wheelRim, tx, roadY + 0.35, tz, isSuv ? 1.05 : 0.94, isSuv ? 1.05 : 0.94, 1, yaw);
          }
        }
        for (const lz of [-0.62, 0.62]) {
          const [hx, hz] = toLocal(2.22, lz);
          this.addInst(this.headlightMesh, hx, roadY + (isSuv ? 0.8 : 0.7), hz, 0.06, 0.16, 0.32, yaw);
          const [tlx, tlz] = toLocal(-2.19, lz);
          this.addInst(this.taillightMesh, tlx, roadY + (isSuv ? 0.88 : 0.76), tlz, 0.06, 0.16, 0.36, yaw);
        }
      }
    }

    // Articulated pedestrians facing true velocity direction (zero moonwalking!)
    const pedSpan = 320;
    const swY = 0.28;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      const along = wrapCorridorPos(p.phase, p.speed * p.direction, timeSec, pedSpan);
      const isEw = p.axis === 'ew';
      const x = isEw ? along : p.corridorOffset + p.sideOffset;
      const z = isEw ? p.corridorOffset + p.sideOffset : along;
      // Skip crossing right inside 10m asphalt road gap
      const modCoord = ((((isEw ? x : z) + ROAD_CENTER_OFFSET) % BLOCK_SIZE) + BLOCK_SIZE) % BLOCK_SIZE;
      if (modCoord < 6 || modCoord > BLOCK_SIZE - 6) continue;

      this.tmpPos2.set(x, 0, z).applyMatrix4(this.centralBlockMatrix);
      if (Math.hypot(this.tmpPos2.x - pOffX, this.tmpPos2.z - pOffZ) > 165) continue;
      if (this.nearBeach && this.coast.isTooCloseToCoast(this.tmpPos2.x, this.tmpPos2.z, this.mask)) continue;

      // Ped geometry faces +X at yaw = 0
      const yaw = isEw ? (p.direction > 0 ? 0 : Math.PI) : p.direction > 0 ? -Math.PI / 2 : Math.PI / 2;
      const phase = timeSec * p.speed * 5.2 + p.phase;
      const swing = Math.sin(phase) * 0.42;
      const bob = Math.abs(Math.cos(phase)) * 0.035;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const off = (fz: number): [number, number] => [x + fz * sin, z + fz * cos];

      this.addInst(this.contactShadow, x, swY + 0.015, z, 0.72, 1, 0.72, yaw);
      this.addInstRotXYZ(this.pedTorso, x, swY + 0.8 + bob, z, 1, 1, 1, 0, yaw, -0.05, p.shirt);
      this.addInst(this.pedHead, x, swY + 1.56 + bob, z, 1, 1, 1, yaw, p.skin);
      this.addInst(this.pedHair, x, swY + 1.58 + bob, z, 1, 1, 1, yaw, p.hair);
      for (const s of [-1, 1]) {
        const [lx, lz] = off(s * 0.1);
        this.addInstRotXYZ(this.pedLimb, lx, swY + 0.82 + bob, lz, 1, 1, 1, 0, yaw, swing * s, p.pants);
        const [ax, az] = off(s * 0.28);
        this.addInstRotXYZ(this.pedLimb, ax, swY + 1.38 + bob, az, 0.72, 0.74, 0.72, 0, yaw, -swing * s * 0.85, p.shirt);
      }
    }

    // Also orient lamp glow billboards toward camera Y-yaw
    if (this.lampGlow.visible && this.lampGlow.count > 0) {
      // Already axis-aligned gentle planes; orient camera-facing quad via rotation not needed at moderate angles,
      // wait — better to make them horizontal soft pool discs or billboarded sprites! Let's orient them flat below lamp?
      // Actually a subtle billboard pass keeps lamp halos circular from every angle:
      const camYaw = -this.smoothYaw;
      this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, camYaw);
      for (let i = 0; i < this.lampGlow.count; i++) {
        this.lampGlow.getMatrixAt(i, this.mat4);
        this.tmpPos2.setFromMatrixPosition(this.mat4);
        this.mat4.compose(this.tmpPos2, this.tmpQuat, this.oneVec);
        this.lampGlow.setMatrixAt(i, this.mat4);
      }
      this.lampGlow.instanceMatrix.needsUpdate = true;
    }

    const dyn = [
      this.sedanBody,
      this.sedanCabin,
      this.suvBody,
      this.suvCabin,
      this.scooterBody,
      this.wheelTire,
      this.wheelRim,
      this.headlightMesh,
      this.taillightMesh,
      this.contactShadow,
      this.pedTorso,
      this.pedLimb,
      this.pedHead,
      this.pedHair,
      this.helmetMesh,
    ];
    for (const m of dyn) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  private isBlocked(gx: number, gz: number): boolean {
    if (this.altitude > 45) return false;
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (gx >= b.minX && gx <= b.maxX && gz >= b.minZ && gz <= b.maxZ) return true;
    }
    return false;
  }

  update(dt: number, nowMs: number, interactive: boolean, isTitle: boolean) {
    const timeSec = nowMs / 1000;
    if (this.statusTimer > 0) {
      this.statusTimer = Math.max(0, this.statusTimer - dt);
      if (this.statusTimer === 0) this.statusMsg = '';
    }

    if (interactive) {
      if (!this.driving) {
        if (this.held.up) this.altitude = Math.min(2e7, this.altitude * Math.exp(dt * 1.9));
        if (this.held.down) this.altitude = Math.max(1.85, this.altitude * Math.exp(-dt * 1.9));
      } else {
        this.altitude = 1.95;
      }

      const steerInput = (this.held.right ? 1 : 0) - (this.held.left ? 1 : 0);
      this.yaw += steerInput * dt * (this.driving ? 1.65 : 1.7);

      const throttle = (this.held.forward ? 1 : 0) - (this.held.backward ? 1 : 0);
      const maxSpeed = (this.driving ? 28 : Math.max(9, this.altitude * 1.15)) * (this.held.boost ? 2.6 : 1);
      const targetSpeed = throttle * maxSpeed;
      const accelRate = this.driving ? 5.5 : 11.0;
      this.currentSpeed += (targetSpeed - this.currentSpeed) * (1 - Math.exp(-accelRate * dt));

      if (Math.abs(this.currentSpeed) > 0.05) {
        const east = this.tmpV1.crossVectors(this.north, this.pos).normalize();
        const fwd = this.tmpV2
          .copy(this.north)
          .multiplyScalar(Math.cos(this.yaw))
          .addScaledVector(east, Math.sin(this.yaw));
        const step = (this.currentSpeed * dt) / EARTH_RADIUS;

        const tryMove = (dir: THREE.Vector3) => {
          const next = this.tmpV3.copy(this.pos).addScaledVector(dir, step).normalize();
          const rel = this.tmpV4.copy(next).sub(this.center).multiplyScalar(EARTH_RADIUS);
          const gx = rel.dot(this.centerEast);
          const gz = -rel.dot(this.centerNorth);
          if (this.isBlocked(gx, gz)) return false;
          this.pos.copy(next);
          this.north.projectOnPlane(this.pos).normalize();
          return true;
        };

        if (!tryMove(fwd)) {
          const slideX = this.tmpV1.copy(this.centerEast).multiplyScalar(fwd.dot(this.centerEast));
          const slideZ = this.tmpV2.copy(this.centerNorth).multiplyScalar(fwd.dot(this.centerNorth));
          if (!tryMove(slideX) && !tryMove(slideZ)) {
            this.currentSpeed *= 0.25;
          }
        }
      }
    } else {
      this.currentSpeed *= Math.exp(-6 * dt);
    }

    // Offset relative to current polar terrain origin
    const rel = this.tmpV1.copy(this.pos).sub(this.center).multiplyScalar(EARTH_RADIUS);
    const ox = rel.dot(this.centerEast);
    const oz = -rel.dot(this.centerNorth);

    if (
      Math.hypot(ox, oz) > Math.max(420, this.lastBuildAlt * 0.16) ||
      Math.abs(Math.log(Math.max(1, this.altitude) / Math.max(1, this.lastBuildAlt))) > 0.55
    ) {
      this.rebuildTerrainAndCity(false);
    } else {
      this.terrain.position.set(-ox, 0, -oz);
      this.cityGroup.position.set(-ox, 0, -oz);
      if (this.cityGroup.visible && this.pos.distanceTo(this.cityOrigin) * EARTH_RADIUS > 96) {
        this.rebuildCity();
      }
    }

    // Exponential damping for silky camera motion
    const damp = 1 - Math.exp(-12 * dt);
    this.smoothYaw += (this.yaw - this.smoothYaw) * damp;
    this.smoothPitch += (this.pitch - this.smoothPitch) * damp;
    this.smoothAlt += (this.altitude - this.smoothAlt) * damp;

    // Gentle live-world breathing camera on title screen
    const titleSwayX = isTitle ? Math.sin(timeSec * 0.32) * 0.09 : 0;
    const titleSwayY = isTitle ? Math.sin(timeSec * 0.24) * 0.025 + 0.02 : 0;
    const titleAltBoost = isTitle ? 1.55 : 0;

    const camAlt = this.smoothAlt + titleAltBoost;
    const highTilt =
      camAlt > 2e5
        ? -Math.PI / 2 + 0.01
        : this.smoothPitch + titleSwayY - Math.min(0.45, Math.max(0, camAlt - 12) / 1100) - Math.min(0.5, camAlt / 2e5);

    const targetFov = this.driving ? 62 + clamp(Math.abs(this.currentSpeed) / 38, 0, 1) * 10 : 62;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-8 * dt));
      this.camera.updateProjectionMatrix();
    }

    this.camera.near = Math.max(0.35, camAlt * 0.06);
    this.camera.far = camAlt < 1000 ? 2800 : camAlt < 8e4 ? camAlt * 18 + 8000 : 4e7;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, camAlt, 0);
    this.camera.rotation.set(highTilt, -(this.smoothYaw + titleSwayX), 0, 'YXZ');

    // Space globe transition at orbital altitude (> 300 km)
    const inSpace = camAlt > 3e5;
    if (inSpace) {
      const globe = this.mask.getOrCreateSpaceGlobe(this.maxAniso, this.isSoftwareGl);
      if (!globe.parent) this.scene.add(globe);
      globe.visible = true;
      const negNorth = this.tmpV2.copy(this.centerNorth).negate();
      this.rotMat.makeBasis(this.centerEast, this.center, negNorth).transpose();
      globe.quaternion.setFromRotationMatrix(this.rotMat);
      const clouds = globe.getObjectByName('clouds');
      if (clouds) clouds.rotation.y = timeSec * 0.012;
      this.terrain.visible = false;
      this.distantCityDisc.visible = false;
    } else {
      this.terrain.visible = true;
    }

    // Atmosphere & fog continuity
    const spaceBlend = clamp(camAlt / 9.5e4, 0, 1);
    (this.scene.background as THREE.Color).copy(this.fogBase).lerp(this.spaceBlack, spaceBlend);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(this.scene.background as THREE.Color);
    fog.near = Math.max(155, camAlt * 3.8);
    fog.far = Math.max(540, camAlt * 11.5);

    if (!this.isSoftwareGl) {
      this.sunLight.castShadow = camAlt < 280;
    }

    this.sky.update(this.camera.position, timeSec, this.preset, !inSpace && !this.nearBeach && this.mask.sampleElevation(this.pos) > 0);
    this.coast.update(timeSec, this.terrain.position.x, this.terrain.position.z, camAlt, this.preset);
    this.updateDynamicAgents(timeSec);

    this.renderer.toneMappingExposure = this.preset.exposure;
    this.renderer.render(this.scene, this.camera);
  }

  resize(width: number, height: number) {
    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  drawMinimaps(globeCanvas: HTMLCanvasElement | null, radarCanvas: HTMLCanvasElement | null, nowMs: number) {
    if (globeCanvas && nowMs - this.lastGlobeDraw > 1200) {
      this.lastGlobeDraw = nowMs;
      const ctx = globeCanvas.getContext('2d');
      if (ctx) {
        const size = globeCanvas.width;
        const half = size / 2;
        const r = Math.floor(half / 2) - 2;
        ctx.clearRect(0, 0, size, size);
        const east = this.tmpV1.crossVectors(this.north, this.pos).normalize();
        const u = this.tmpV2;
        for (let y = -r; y < r; y++) {
          for (let x = -r; x < r; x++) {
            const a = (x + 0.5) / r;
            const b = -(y + 0.5) / r;
            const c = 1 - a * a - b * b;
            if (c < 0) continue;
            u.copy(this.pos).multiplyScalar(Math.sqrt(c)).addScaledVector(east, a).addScaledVector(this.north, b);
            const v = this.mask.sampleElevation(u);
            const shade = 0.65 + Math.sqrt(c) * 0.35;
            if (this.mask.isIce(u, v)) ctx.fillStyle = '#dde6ee';
            else if (v < 0) ctx.fillStyle = `rgb(${Math.round(28 * shade)}, ${Math.round(78 * shade)}, ${Math.round(118 * shade)})`;
            else ctx.fillStyle = `rgb(${Math.round(92 * shade)}, ${Math.round(118 * shade)}, ${Math.round(70 * shade)})`;
            ctx.fillRect(half + x * 2, half + y * 2, 2, 2);
          }
        }
        ctx.fillStyle = '#f2a44e';
        ctx.beginPath();
        ctx.arc(half, half, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    if (radarCanvas) {
      const ctx = radarCanvas.getContext('2d');
      if (ctx) {
        const size = radarCanvas.width;
        const half = size / 2;
        ctx.clearRect(0, 0, size, size);
        ctx.fillStyle = '#1b2028';
        ctx.beginPath();
        ctx.arc(half, half, half - 1, 0, Math.PI * 2);
        ctx.fill();

        const rel = this.tmpV1.copy(this.pos).sub(this.center).multiplyScalar(EARTH_RADIUS);
        const px = rel.dot(this.centerEast);
        const pz = -rel.dot(this.centerNorth);
        const c = Math.cos(this.smoothYaw);
        const s = Math.sin(this.smoothYaw);

        if (this.altitude < 2200) {
          for (let i = 0; i < this.markers.length; i++) {
            const m = this.markers[i];
            const dx = m.x - px;
            const dz = m.z - pz;
            const rx = half + (dx * c + dz * s) * 0.28;
            const ry = half - (dx * s - dz * c) * 0.28;
            if (Math.hypot(rx - half, ry - half) > half - 4) continue;
            ctx.fillStyle = m.color;
            ctx.fillRect(rx - 2, ry - 2, 4, 4);
          }
        }
        // Player arrow
        ctx.fillStyle = '#f6f3ec';
        ctx.beginPath();
        ctx.moveTo(half, half - 6);
        ctx.lineTo(half + 4.5, half + 5);
        ctx.lineTo(half, half + 2.5);
        ctx.lineTo(half - 4.5, half + 5);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  getHudSnapshot(): EarthHudSnapshot {
    const { lat, lon } = vecToLatLon(this.pos);
    const activeCity = CITY_PRESETS[getCityIndexForVec(this.pos)];
    const country = this.mask.countryAt(this.pos);
    const regionName =
      this.nearBeach && isInBaliVec(this.pos)
        ? 'Pantai Bali · Indonesia'
        : country === 'Daratan' && isNearAnyCity(this.pos, 45000)
          ? activeCity.countryLabel
          : country;
    const headingDeg = (((this.smoothYaw * 180) / Math.PI) % 360 + 360) % 360;
    return {
      cityId: activeCity.id,
      cityName: activeCity.name,
      regionName,
      lat,
      lon,
      altitude: this.altitude,
      speedKmh: Math.abs(this.currentSpeed) * 3.6,
      headingDeg,
      driving: this.driving,
      timeOfDay: this.timeOfDay,
      nearBeach: this.nearBeach,
      inSpace: this.altitude > 3e5,
      statusMessage: this.statusMsg,
    };
  }

  dispose() {
    this.sky.dispose();
    this.coast.dispose();
    this.mask.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          const sm = m as THREE.MeshStandardMaterial;
          sm.map?.dispose();
          sm.bumpMap?.dispose();
          sm.roughnessMap?.dispose();
          sm.emissiveMap?.dispose();
          sm.dispose();
        }
      }
    });
  }
}
