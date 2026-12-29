import { acak3, BLOCK_SIZE, SIDEWALK_SIZE } from './geo.ts';
import type { CityProfile, DrivingSide, FacadeStyleId, RoofStyle } from './types.ts';

export type BlockKind =
  | 'forest'
  | 'urban'
  | 'suburb'
  | 'park'
  | 'mosque'
  | 'sawah'
  | 'monument'
  | 'plaza_cafe';

export type FloorBucket = 2 | 3 | 5 | 9 | 14;
export const FLOOR_BUCKETS: readonly FloorBucket[] = [2, 3, 5, 9, 14];
export const FLOOR_HEIGHT = 3.25;
export const GROUND_FLOOR_HEIGHT = 3.4;

export interface BuildingParcel {
  /** Local center relative to block center (0,0) */
  x: number;
  z: number;
  /** Footprint dimensions along local X and Z */
  w: number;
  d: number;
  floors: FloorBucket;
  facade: FacadeStyleId;
  tintIndex: number;
  awningIndex: number;
  signIndex: number;
  roof: RoofStyle;
  hasSetback: boolean;
  hasBalcony: boolean;
  hasAcUnits: boolean;
  hasWaterTank: boolean;
  hasAntenna: boolean;
  /** Road-facing sides for storefronts, awnings, and signs */
  facesSouth: boolean;
  facesWest: boolean;
  facesNorth: boolean;
  facesEast: boolean;
  /** 0 = ruko/commercial, 1 = residential house, 2 = tower */
  archetype: 0 | 1 | 2;
  seed: number;
}

export interface TrafficLane {
  axis: 'ew' | 'ns';
  /** Fixed coordinate offset relative to a block center grid line */
  offsetInBlock: number;
  /** +1 = moving +X (east) or +Z (south), -1 = moving -X (west) or -Z (north) */
  direction: 1 | -1;
}

export interface Aabb2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function blockRand(bi: number, ki: number, salt: number): number {
  const bx = ((bi % 997) + 997) % 997;
  const kz = ((ki % 991) + 991) % 991;
  return acak3(bx, kz, salt);
}

export function classifyBlock(
  bi: number,
  ki: number,
  density: number,
  city: CityProfile,
  isSpawnCorridor: boolean,
  isLandmarkSlot: boolean,
): BlockKind {
  if (isLandmarkSlot) return city.hasMonas ? 'monument' : 'park';
  if (isSpawnCorridor) return 'urban';
  if (density < 0.34) return 'forest';

  const r = blockRand(bi, ki, 3);
  if (city.hasMosque && r < 0.045) return 'mosque';
  if (city.hasMonas && r >= 0.045 && r < 0.062) return 'monument';
  if (city.hasSawah && r >= 0.062 && r < 0.115) return 'sawah';
  if (r >= 0.115 && r < 0.185) return 'park';
  if (r >= 0.185 && r < 0.24) return 'plaza_cafe';
  return density > 0.54 ? 'urban' : 'suburb';
}

export function pickFloorBucket(city: CityProfile, r: number, density: number): FloorBucket {
  const minF = city.minFloors;
  const maxF = city.maxFloors;
  const allowed = FLOOR_BUCKETS.filter((f) => f >= minF && f <= maxF);
  if (allowed.length === 0) return minF <= 2 ? 2 : minF <= 3 ? 3 : minF <= 5 ? 5 : 9;

  // Weight slightly toward mid/high in very dense metropolitan centers
  const bias = density > 0.72 ? Math.pow(r, 0.85) : Math.pow(r, 1.35);
  const idx = Math.min(allowed.length - 1, Math.floor(bias * allowed.length));
  return allowed[idx];
}

/**
 * Generates non-overlapping rectangular building parcels cleanly inside
 * a 37.4 x 37.4 m sidewalk (leaving >= 2.2 m pedestrian walkway on every side).
 */
export function generateBlockParcels(
  bi: number,
  ki: number,
  density: number,
  city: CityProfile,
): BuildingParcel[] {
  const halfWalk = SIDEWALK_SIZE / 2 - 2.3; // 16.4 m usable buildable half-extent
  const parcels: BuildingParcel[] = [];

  if (density <= 0.54) {
    // Suburban / residential 2x2 cozy houses with small yards
    for (let i = 0; i < 4; i++) {
      const rx = blockRand(bi, ki, 40 + i);
      const rz = blockRand(bi, ki, 50 + i);
      const sx = i % 2 === 0 ? -1 : 1;
      const sz = i < 2 ? -1 : 1;
      const w = 9.2 + rx * 3.0;
      const d = 8.4 + rz * 2.8;
      const cx = sx * (8.6 + (rx - 0.5) * 1.1);
      const cz = sz * (8.6 + (rz - 0.5) * 1.1);
      parcels.push(
        makeParcel(bi, ki, i, cx, cz, w, d, 1, 2, density, city, sz === 1, sx === -1, sz === -1, sx === 1),
      );
    }
    return parcels;
  }

  // Urban block: choose among 3 realistic subdivision patterns so footprints aren't identical squares
  const pattern = Math.floor(blockRand(bi, ki, 19) * 3);
  const alley = 2.6; // breathable service/garden alley between buildings

  interface RawSlot {
    x0: number;
    x1: number;
    z0: number;
    z1: number;
  }
  const slots: RawSlot[] = [];

  if (pattern === 0) {
    // Asymmetric 2x2 with offset cross-alley
    const splitX = (blockRand(bi, ki, 21) - 0.5) * 5.2;
    const splitZ = (blockRand(bi, ki, 22) - 0.5) * 5.2;
    slots.push(
      { x0: -halfWalk, x1: splitX - alley / 2, z0: -halfWalk, z1: splitZ - alley / 2 },
      { x0: splitX + alley / 2, x1: halfWalk, z0: -halfWalk, z1: splitZ - alley / 2 },
      { x0: -halfWalk, x1: splitX - alley / 2, z0: splitZ + alley / 2, z1: halfWalk },
      { x0: splitX + alley / 2, x1: halfWalk, z0: splitZ + alley / 2, z1: halfWalk },
    );
  } else if (pattern === 1) {
    // Shophouse row on south & north (3 along south, 2 along north)
    const splitZ = (blockRand(bi, ki, 23) - 0.5) * 3.0;
    const s1 = -halfWalk + 9.4 + blockRand(bi, ki, 24) * 2.0;
    const s2 = s1 + 9.2 + blockRand(bi, ki, 25) * 2.0;
    const gap = 1.1; // tight ruko party-wall rhythm
    slots.push(
      { x0: -halfWalk, x1: s1 - gap / 2, z0: splitZ + alley / 2, z1: halfWalk },
      { x0: s1 + gap / 2, x1: s2 - gap / 2, z0: splitZ + alley / 2, z1: halfWalk },
      { x0: s2 + gap / 2, x1: halfWalk, z0: splitZ + alley / 2, z1: halfWalk },
    );
    const n1 = (blockRand(bi, ki, 26) - 0.5) * 4.5;
    slots.push(
      { x0: -halfWalk, x1: n1 - alley / 2, z0: -halfWalk, z1: splitZ - alley / 2 },
      { x0: n1 + alley / 2, x1: halfWalk, z0: -halfWalk, z1: splitZ - alley / 2 },
    );
  } else {
    // Large anchor building / tower on west + 3 smaller rectangular buildings
    const splitX = 1.2 + (blockRand(bi, ki, 27) - 0.5) * 3.2;
    const splitZ = (blockRand(bi, ki, 28) - 0.5) * 4.0;
    slots.push(
      { x0: -halfWalk, x1: splitX - alley / 2, z0: -halfWalk, z1: 3.5 },
      { x0: -halfWalk, x1: splitX - alley / 2, z0: 3.5 + alley, z1: halfWalk },
      { x0: splitX + alley / 2, x1: halfWalk, z0: -halfWalk, z1: splitZ - alley / 2 },
      { x0: splitX + alley / 2, x1: halfWalk, z0: splitZ + alley / 2, z1: halfWalk },
    );
  }

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const inset = 0.2 + blockRand(bi, ki, 60 + i) * 0.55;
    const w = s.x1 - s.x0 - inset * 2;
    const d = s.z1 - s.z0 - inset * 2;
    if (w < 6.4 || d < 6.4) continue;
    const cx = (s.x0 + s.x1) / 2;
    const cz = (s.z0 + s.z1) / 2;
    const rFloor = blockRand(bi, ki, 70 + i);
    const floors = pickFloorBucket(city, rFloor, density);
    const archetype: 0 | 2 = floors >= 9 ? 2 : 0;
    const facesSouth = s.z1 >= halfWalk - 1.5;
    const facesWest = s.x0 <= -halfWalk + 1.5;
    const facesNorth = s.z0 <= -halfWalk + 1.5;
    const facesEast = s.x1 >= halfWalk - 1.5;
    parcels.push(
      makeParcel(bi, ki, i, cx, cz, w, d, archetype, floors, density, city, facesSouth, facesWest, facesNorth, facesEast),
    );
  }

  return parcels;
}

function makeParcel(
  bi: number,
  ki: number,
  idx: number,
  x: number,
  z: number,
  w: number,
  d: number,
  archetype: 0 | 1 | 2,
  floors: FloorBucket,
  _density: number,
  city: CityProfile,
  facesSouth: boolean,
  facesWest: boolean,
  facesNorth: boolean,
  facesEast: boolean,
): BuildingParcel {
  const r = (salt: number) => blockRand(bi, ki, salt + idx * 17);
  const seed = r(101);

  let facade: FacadeStyleId;
  if (archetype === 2 && r(103) < city.glassTowerRatio + 0.2) {
    facade = 'glass_curtain';
  } else if (r(105) < city.glassTowerRatio && floors >= 5 && city.defaultRoof === 'flat') {
    facade = 'glass_curtain';
  } else {
    facade = city.facadePool[Math.floor(r(107) * city.facadePool.length)];
    if (archetype === 1 && facade === 'glass_curtain') facade = 'stucco_warm';
  }

  let roof: RoofStyle = city.defaultRoof;
  if (floors >= 9) {
    roof = 'flat';
  } else if (archetype === 1) {
    roof = city.defaultRoof === 'mansard' ? 'mansard' : 'hip';
  } else if (city.defaultRoof === 'hip') {
    roof = r(111) < city.hipRoofRatio ? 'hip' : 'flat';
  } else if (city.defaultRoof === 'mansard') {
    roof = r(111) < city.hipRoofRatio ? 'mansard' : 'flat';
  } else {
    roof = floors <= 3 && r(111) < city.hipRoofRatio ? 'hip' : 'flat';
  }

  return {
    x,
    z,
    w,
    d,
    floors,
    facade,
    tintIndex: Math.floor(r(113) * city.wallTints.length),
    awningIndex: Math.floor(r(117) * city.awningColors.length),
    signIndex: Math.floor(r(121) * city.signs.length),
    roof,
    hasSetback: floors >= 9 && r(123) < 0.72 && Math.min(w, d) >= 9.2,
    hasBalcony: archetype === 0 && facade !== 'glass_curtain' && floors >= 2 && r(127) < 0.62,
    hasAcUnits: archetype === 0 && facade !== 'glass_curtain' && city.defaultRoof !== 'mansard' && r(131) < 0.65,
    hasWaterTank: city.hasWaterTank && roof === 'flat' && floors <= 5 && r(137) < 0.52,
    hasAntenna: floors >= 9 && r(139) < 0.65,
    facesSouth,
    facesWest,
    facesNorth,
    facesEast,
    archetype,
    seed,
  };
}

export function parcelsOverlap(a: BuildingParcel, b: BuildingParcel, margin = 0): boolean {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 + margin &&
    Math.abs(a.z - b.z) < (a.d + b.d) / 2 + margin
  );
}

export function parcelToAabb(p: BuildingParcel, pad = 0): Aabb2D {
  return {
    minX: p.x - p.w / 2 - pad,
    maxX: p.x + p.w / 2 + pad,
    minZ: p.z - p.d / 2 - pad,
    maxZ: p.z + p.d / 2 + pad,
  };
}

export function pointInsideAnyAabb(px: number, pz: number, boxes: readonly Aabb2D[]): boolean {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (px >= b.minX && px <= b.maxX && pz >= b.minZ && pz <= b.maxZ) return true;
  }
  return false;
}

/**
 * Compute traffic lanes respecting left-hand vs right-hand driving rules.
 * Road centerlines sit at z = +24 (E-W) and x = -24 (N-S).
 */
export function getTrafficLanes(drivingSide: DrivingSide): TrafficLane[] {
  const laneSep = 2.4;
  // In local coords: +X = East, -Z = North, +Z = South.
  // Heading East (+X): driver's left is North (-Z), driver's right is South (+Z).
  // Heading North (-Z): driver's left is West (-X), driver's right is East (+X).
  const eastZ = drivingSide === 'left' ? BLOCK_SIZE / 2 - laneSep : BLOCK_SIZE / 2 + laneSep;
  const westZ = drivingSide === 'left' ? BLOCK_SIZE / 2 + laneSep : BLOCK_SIZE / 2 - laneSep;
  const northX = drivingSide === 'left' ? -BLOCK_SIZE / 2 - laneSep : -BLOCK_SIZE / 2 + laneSep;
  const southX = drivingSide === 'left' ? -BLOCK_SIZE / 2 + laneSep : -BLOCK_SIZE / 2 - laneSep;

  return [
    { axis: 'ew', offsetInBlock: eastZ, direction: 1 },
    { axis: 'ew', offsetInBlock: westZ, direction: -1 },
    { axis: 'ns', offsetInBlock: northX, direction: -1 },
    { axis: 'ns', offsetInBlock: southX, direction: 1 },
  ];
}

export function wrapCorridorPos(initial: number, speed: number, timeSec: number, span: number): number {
  const v = (((initial + speed * timeSec) % span) + span) % span;
  return v - span / 2;
}
