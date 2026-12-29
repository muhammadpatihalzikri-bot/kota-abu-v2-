import type { CityProfile, Vec3Like } from './types.ts';

export const EARTH_RADIUS = 6_371_000;
export const BLOCK_SIZE = 48;
export const ROAD_WIDTH = 10;
export const SIDEWALK_SIZE = 37.4;
export const ROAD_CENTER_OFFSET = BLOCK_SIZE / 2; // +24 (E-W z) and -24 (N-S x)
export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function acak3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function deru3(x: number, y: number, z: number): number {
  const X = Math.floor(x);
  const Y = Math.floor(y);
  const Z = Math.floor(z);
  const fx = x - X;
  const fy = y - Y;
  const fz = z - Z;
  const a = fx * fx * (3 - 2 * fx);
  const b = fy * fy * (3 - 2 * fy);
  const c = fz * fz * (3 - 2 * fz);
  const lerp = (p: number, q: number, t: number) => p + (q - p) * t;
  const k = (j: number, l: number) =>
    lerp(acak3(X, Y + j, Z + l), acak3(X + 1, Y + j, Z + l), a);
  return lerp(lerp(k(0, 0), k(1, 0), b), lerp(k(0, 1), k(1, 1), b), c);
}

export function fbm3(u: Vec3Like, freq: number): number {
  return (
    deru3(u.x * freq, u.y * freq, u.z * freq) * 0.55 +
    deru3(u.x * freq * 3, u.y * freq * 3, u.z * freq * 3) * 0.3 +
    deru3(u.x * freq * 9, u.y * freq * 9, u.z * freq * 9) * 0.15
  );
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

export function latLonToVec(latDeg: number, lonDeg: number): Vec3Like {
  const a = latDeg * DEG2RAD;
  const b = lonDeg * DEG2RAD;
  const ca = Math.cos(a);
  return {
    x: ca * Math.cos(b),
    y: Math.sin(a),
    z: -ca * Math.sin(b),
  };
}

export function vecToLatLon(u: Vec3Like): { lat: number; lon: number } {
  return {
    lat: Math.asin(clamp(u.y, -1, 1)) * RAD2DEG,
    lon: Math.atan2(-u.z, u.x) * RAD2DEG,
  };
}

export function normalizeVec(u: Vec3Like): Vec3Like {
  const len = Math.hypot(u.x, u.y, u.z) || 1;
  return { x: u.x / len, y: u.y / len, z: u.z / len };
}

export function dotVec(a: Vec3Like, b: Vec3Like): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function angleBetween(a: Vec3Like, b: Vec3Like): number {
  return Math.acos(clamp(dotVec(a, b), -1, 1));
}

export function surfaceDistanceMeters(a: Vec3Like, b: Vec3Like): number {
  return angleBetween(a, b) * EARTH_RADIUS;
}

export const CITY_PRESETS: CityProfile[] = [
  {
    id: 'bali',
    name: 'Denpasar, Bali',
    countryLabel: 'Indonesia',
    lat: -8.66,
    lon: 115.22,
    drivingSide: 'left',
    curbStyle: 'striped',
    defaultRoof: 'hip',
    hipRoofRatio: 0.88,
    palmRatio: 0.48,
    scooterRatio: 0.56,
    hasBaliOrnament: true,
    hasMosque: false,
    hasSawah: true,
    hasMonas: false,
    hasWaterTank: true,
    hasGerobak: true,
    minFloors: 2,
    maxFloors: 4,
    glassTowerRatio: 0.08,
    mountainHeight: 155,
    mountainTintFar: 0x7b95ab,
    mountainTintNear: 0x4b6a64,
    facadePool: ['stucco_warm', 'stucco_warm', 'brick_terracotta', 'sandstone_cairo'],
    wallTints: [0xf4ede0, 0xe8d9c0, 0xead5c3, 0xdce0cf, 0xf0e4d0, 0xe2c7b1],
    awningColors: [0x9c3b28, 0x245d52, 0x7e4c2a, 0x2c4257, 0xa86b28],
    roofColor: 0xa24c34,
    foliageTint: 0xffffff,
    signs: [
      { text: 'KOPI KINTAMANI', bg: '#2e1f17', fg: '#f6ead4', accent: '#d98236' },
      { text: 'WARUNG MADE', bg: '#8a2d1f', fg: '#fff5e0', accent: '#e5a93c' },
      { text: 'APOTEK DEWATA', bg: '#165a3c', fg: '#f4fff8', accent: '#58b982' },
      { text: 'SINAR BALI', bg: '#1b4770', fg: '#f4f7fb', accent: '#e3a63e' },
      { text: 'ROTI SANUR', bg: '#f1eadc', fg: '#3b2416', accent: '#b84b2a' },
      { text: 'BATIK UBUD', bg: '#4e271c', fg: '#f7e6c4', accent: '#cf9540' },
    ],
  },
  {
    id: 'jakarta',
    name: 'Jakarta',
    countryLabel: 'Indonesia',
    lat: -6.2,
    lon: 106.83,
    drivingSide: 'left',
    curbStyle: 'striped',
    defaultRoof: 'flat',
    hipRoofRatio: 0.22,
    palmRatio: 0.34,
    scooterRatio: 0.48,
    hasBaliOrnament: false,
    hasMosque: true,
    hasSawah: false,
    hasMonas: true,
    hasWaterTank: true,
    hasGerobak: true,
    minFloors: 3,
    maxFloors: 14,
    glassTowerRatio: 0.54,
    mountainHeight: 110,
    mountainTintFar: 0x8ea2b3,
    mountainTintNear: 0x627782,
    facadePool: ['glass_curtain', 'glass_curtain', 'concrete_tokyo', 'stucco_warm'],
    wallTints: [0xeef2f5, 0xe2e8ec, 0xf2ece1, 0xd8dfe4, 0xe8dfd1],
    awningColors: [0x1c4a72, 0x8d2e22, 0x1e5c45, 0x353c45, 0xa86f24],
    roofColor: 0x924632,
    foliageTint: 0xf6fbf0,
    signs: [
      { text: 'KOPI NUSANTARA', bg: '#26201c', fg: '#f7eee0', accent: '#d98a3c' },
      { text: 'BAKMI MENTENG', bg: '#8f291c', fg: '#fff6e4', accent: '#f0b844' },
      { text: 'APOTEK SEHAT', bg: '#155e43', fg: '#f2fff9', accent: '#62c38f' },
      { text: 'MART JAYA 24', bg: '#174378', fg: '#ffffff', accent: '#e04f33' },
      { text: 'RM PADANG RAYA', bg: '#6e2119', fg: '#fdecc8', accent: '#e4a738' },
      { text: 'BANK SENTRAL', bg: '#1e2c40', fg: '#edf2f7', accent: '#c9a14a' },
    ],
  },
  {
    id: 'surabaya',
    name: 'Surabaya',
    countryLabel: 'Indonesia',
    lat: -7.27,
    lon: 112.74,
    drivingSide: 'left',
    curbStyle: 'striped',
    defaultRoof: 'flat',
    hipRoofRatio: 0.48,
    palmRatio: 0.32,
    scooterRatio: 0.5,
    hasBaliOrnament: false,
    hasMosque: true,
    hasSawah: true,
    hasMonas: false,
    hasWaterTank: true,
    hasGerobak: true,
    minFloors: 2,
    maxFloors: 10,
    glassTowerRatio: 0.32,
    mountainHeight: 125,
    mountainTintFar: 0x899fb0,
    mountainTintNear: 0x5c7273,
    facadePool: ['stucco_warm', 'glass_curtain', 'brick_terracotta', 'concrete_tokyo'],
    wallTints: [0xf3ece0, 0xe8d9c2, 0xe4e9ec, 0xf0e6d2, 0xded8cc],
    awningColors: [0x1c5442, 0x943424, 0x20476e, 0x9e6a24, 0x3b4048],
    roofColor: 0x9c4832,
    foliageTint: 0xf7faf0,
    signs: [
      { text: 'RAWON TUNJUNGAN', bg: '#2b1e16', fg: '#f8ebd2', accent: '#dc8d36' },
      { text: 'KEDAI DARMO', bg: '#1a5640', fg: '#f4fff9', accent: '#e0ad42' },
      { text: 'APOTEK SURYA', bg: '#164675', fg: '#f5f9ff', accent: '#e49f35' },
      { text: 'SOTO LAMONGAN', bg: '#92301e', fg: '#fff4de', accent: '#f2be49' },
      { text: 'TOKO BUKU JAYA', bg: '#efe9db', fg: '#1f3754', accent: '#b8492a' },
      { text: 'LAUNDRY KITA', bg: '#1d5d7a', fg: '#f3fbff', accent: '#62c4df' },
    ],
  },
  {
    id: 'tokyo',
    name: 'Tokyo',
    countryLabel: 'Jepang',
    lat: 35.68,
    lon: 139.76,
    drivingSide: 'left',
    curbStyle: 'granite',
    defaultRoof: 'flat',
    hipRoofRatio: 0.04,
    palmRatio: 0.02,
    scooterRatio: 0.14,
    hasBaliOrnament: false,
    hasMosque: false,
    hasSawah: false,
    hasMonas: false,
    hasWaterTank: false,
    hasGerobak: false,
    minFloors: 4,
    maxFloors: 14,
    glassTowerRatio: 0.48,
    mountainHeight: 165,
    mountainTintFar: 0x8ea0b8,
    mountainTintNear: 0x5c6f82,
    facadePool: ['concrete_tokyo', 'glass_curtain', 'concrete_tokyo', 'brick_terracotta'],
    wallTints: [0xe6e8eb, 0xd8dce0, 0xf0efeb, 0xcfd5dc, 0xe2dcd3],
    awningColors: [0x263445, 0x8b2c2c, 0x2a4f46, 0x3b3d42, 0x6b4b34],
    roofColor: 0x454d55,
    foliageTint: 0xeff7e8,
    signs: [
      { text: 'RAMEN SHIBUYA', bg: '#8c2320', fg: '#fff6e8', accent: '#e7b54a' },
      { text: 'CAFE HIKARI', bg: '#20242a', fg: '#f4f1ea', accent: '#d89b4b' },
      { text: 'CONVENI 24H', bg: '#16527c', fg: '#ffffff', accent: '#36a874' },
      { text: 'BOOKS GINZA', bg: '#f1efe9', fg: '#1e242b', accent: '#b3382c' },
      { text: 'SUSHI TORA', bg: '#2a221c', fg: '#f7ecd6', accent: '#c95c38' },
      { text: 'PHARMACY AOI', bg: '#1b6352', fg: '#f2fffc', accent: '#6ec7b1' },
    ],
  },
  {
    id: 'cairo',
    name: 'Kairo',
    countryLabel: 'Mesir',
    lat: 30.05,
    lon: 31.24,
    drivingSide: 'right',
    curbStyle: 'sandstone',
    defaultRoof: 'flat',
    hipRoofRatio: 0.0,
    palmRatio: 0.52,
    scooterRatio: 0.22,
    hasBaliOrnament: false,
    hasMosque: true,
    hasSawah: false,
    hasMonas: false,
    hasWaterTank: false,
    hasGerobak: false,
    minFloors: 3,
    maxFloors: 7,
    glassTowerRatio: 0.14,
    mountainHeight: 115,
    mountainTintFar: 0xc2ab8d,
    mountainTintNear: 0x997f5f,
    facadePool: ['sandstone_cairo', 'sandstone_cairo', 'stucco_warm', 'brick_terracotta'],
    wallTints: [0xeed9b7, 0xe4c79c, 0xf2e2c8, 0xdcb889, 0xe8cfb0],
    awningColors: [0x8c3a25, 0x2a5763, 0x9b6e2c, 0x5c3c24, 0x38573c],
    roofColor: 0xb99a70,
    foliageTint: 0xebe8cf,
    signs: [
      { text: 'AL-NILE CAFE', bg: '#243c4a', fg: '#f8eed9', accent: '#dca040' },
      { text: 'BAZAAR KHAN', bg: '#7f2d1e', fg: '#fff1d4', accent: '#e3ac42' },
      { text: 'SHAMS BAKERY', bg: '#f2e6cf', fg: '#3b2817', accent: '#b85a2b' },
      { text: 'AL-NOOR CARE', bg: '#195843', fg: '#f3fff9', accent: '#d8a648' },
      { text: 'ZAMALEK MART', bg: '#1f4569', fg: '#f6f8fb', accent: '#e08d3c' },
      { text: 'TEA & SPICE', bg: '#472a1a', fg: '#f9ebd0', accent: '#d98f38' },
    ],
  },
  {
    id: 'paris',
    name: 'Paris',
    countryLabel: 'Prancis',
    lat: 48.86,
    lon: 2.35,
    drivingSide: 'right',
    curbStyle: 'granite',
    defaultRoof: 'mansard',
    hipRoofRatio: 0.92,
    palmRatio: 0.0,
    scooterRatio: 0.12,
    hasBaliOrnament: false,
    hasMosque: false,
    hasSawah: false,
    hasMonas: false,
    hasWaterTank: false,
    hasGerobak: false,
    minFloors: 5,
    maxFloors: 6,
    glassTowerRatio: 0.04,
    mountainHeight: 62,
    mountainTintFar: 0x96a6b6,
    mountainTintNear: 0x6f7f8c,
    facadePool: ['limestone_paris', 'limestone_paris', 'limestone_paris', 'stucco_warm'],
    wallTints: [0xf2ead9, 0xebe0ca, 0xf5efe2, 0xe4d7bf, 0xeee5d3],
    awningColors: [0x6e2329, 0x1f3a32, 0x202d42, 0x453227, 0x2f343a],
    roofColor: 0x3b444e,
    foliageTint: 0xebf2df,
    signs: [
      { text: 'BOULANGERIE', bg: '#2c1e18', fg: '#f7ead0', accent: '#c99c4c' },
      { text: 'CAFE DE FLORE', bg: '#18382c', fg: '#f5ebd6', accent: '#d4a652' },
      { text: 'BRASSERIE SUD', bg: '#681f24', fg: '#faf0dc', accent: '#d8ab54' },
      { text: 'LIBRAIRIE', bg: '#1d2b3f', fg: '#f4f0e6', accent: '#c99d4e' },
      { text: 'PHARMACIE', bg: '#16523b', fg: '#f2fff8', accent: '#64c992' },
      { text: 'PATISSERIE', bg: '#f3ede0', fg: '#2b241d', accent: '#8e382e' },
    ],
  },
  {
    id: 'newyork',
    name: 'New York',
    countryLabel: 'Amerika Serikat',
    lat: 40.73,
    lon: -73.99,
    drivingSide: 'right',
    curbStyle: 'granite',
    defaultRoof: 'flat',
    hipRoofRatio: 0.0,
    palmRatio: 0.0,
    scooterRatio: 0.06,
    hasBaliOrnament: false,
    hasMosque: false,
    hasSawah: false,
    hasMonas: false,
    hasWaterTank: false,
    hasGerobak: false,
    minFloors: 5,
    maxFloors: 15,
    glassTowerRatio: 0.46,
    mountainHeight: 55,
    mountainTintFar: 0x8d9dae,
    mountainTintNear: 0x627180,
    facadePool: ['brick_terracotta', 'glass_curtain', 'glass_curtain', 'concrete_tokyo'],
    wallTints: [0xeadbd1, 0xe5e9ee, 0xdad5cd, 0xdfc9bc, 0xd5dce3],
    awningColors: [0x223042, 0x742525, 0x204237, 0x2c2f34, 0x7a5229],
    roofColor: 0x4b4f54,
    foliageTint: 0xe8f0db,
    signs: [
      { text: 'DELI & BAGELS', bg: '#8a261e', fg: '#fff4de', accent: '#ebb23e' },
      { text: 'ESPRESSO BAR', bg: '#1d2024', fg: '#f5efe2', accent: '#d69342' },
      { text: 'MIDTOWN BOOKS', bg: '#1e3552', fg: '#f4f6f9', accent: '#d4a348' },
      { text: 'CITY PHARMACY', bg: '#164e6b', fg: '#f2faff', accent: '#e04f3a' },
      { text: 'RAY PIZZERIA', bg: '#6e1e18', fg: '#fff3d6', accent: '#f0b640' },
      { text: 'BISTRO 42', bg: '#20382e', fg: '#f5ecd8', accent: '#cfa04c' },
    ],
  },
  {
    id: 'sydney',
    name: 'Sydney',
    countryLabel: 'Australia',
    lat: -33.87,
    lon: 151.2,
    drivingSide: 'left',
    curbStyle: 'granite',
    defaultRoof: 'flat',
    hipRoofRatio: 0.25,
    palmRatio: 0.24,
    scooterRatio: 0.08,
    hasBaliOrnament: false,
    hasMosque: false,
    hasSawah: false,
    hasMonas: false,
    hasWaterTank: false,
    hasGerobak: false,
    minFloors: 3,
    maxFloors: 13,
    glassTowerRatio: 0.5,
    mountainHeight: 105,
    mountainTintFar: 0x7f99b3,
    mountainTintNear: 0x516c78,
    facadePool: ['glass_curtain', 'limestone_paris', 'concrete_tokyo', 'brick_terracotta'],
    wallTints: [0xedf1f5, 0xf2e9da, 0xe4e8eb, 0xe8d7c2, 0xdce4ea],
    awningColors: [0x1c4666, 0x22554a, 0x353b42, 0x8b3a29, 0x9c6c2d],
    roofColor: 0x565c63,
    foliageTint: 0xe9f2e4,
    signs: [
      { text: 'HARBOUR CAFE', bg: '#1b384f', fg: '#f4f8fb', accent: '#e0a243' },
      { text: 'BONDI BAKERY', bg: '#f2ece0', fg: '#2b241d', accent: '#c96234' },
      { text: 'CHEMIST CARE', bg: '#165a49', fg: '#f2fffb', accent: '#e5a93c' },
      { text: 'ROASTERY CO.', bg: '#24201c', fg: '#f5ede0', accent: '#d88838' },
      { text: 'FRESH MARKET', bg: '#265c34', fg: '#f4fff6', accent: '#e8b544' },
      { text: 'BOOKSHOP', bg: '#26384d', fg: '#f2f5f8', accent: '#c99746' },
    ],
  },
];

export const CITY_VECS: Vec3Like[] = CITY_PRESETS.map((c) => latLonToVec(c.lat, c.lon));

export function getCityIndexForVec(u: Vec3Like): number {
  let bestIdx = 0;
  let bestDot = -2;
  for (let i = 0; i < CITY_VECS.length; i++) {
    const d = dotVec(u, CITY_VECS[i]);
    if (d > bestDot) {
      bestDot = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function isInBaliVec(u: Vec3Like): boolean {
  return surfaceDistanceMeters(u, CITY_VECS[0]) < 75_000;
}

export function isNearAnyCity(u: Vec3Like, radiusMeters = 8500): boolean {
  const threshold = Math.cos(radiusMeters / EARTH_RADIUS);
  for (let i = 0; i < CITY_VECS.length; i++) {
    if (dotVec(u, CITY_VECS[i]) > threshold) return true;
  }
  return false;
}

export function urbanDensity(u: Vec3Like): number {
  if (isNearAnyCity(u, 8500)) return 0.78;
  return deru3((u.x * EARTH_RADIUS) / 900, (u.y * EARTH_RADIUS) / 900, (u.z * EARTH_RADIUS) / 900);
}

export function getBlockIndices(u: Vec3Like): { br: number; kc: number; kel: number } {
  const latRad = Math.asin(clamp(u.y, -1, 1));
  const br = Math.round((latRad * EARTH_RADIUS) / BLOCK_SIZE);
  const kel = Math.max(
    BLOCK_SIZE,
    EARTH_RADIUS * Math.cos((Math.round(br / 100) * 100 * BLOCK_SIZE) / EARTH_RADIUS),
  );
  const kc = Math.round((Math.atan2(u.z, u.x) * kel) / BLOCK_SIZE);
  return { br, kc, kel };
}

export function blockCenterToVec(br: number, kc: number, kel: number): Vec3Like {
  const l = (br * BLOCK_SIZE) / EARTH_RADIUS;
  const bj = (kc * BLOCK_SIZE) / kel;
  const cl = Math.cos(l);
  return {
    x: cl * Math.cos(bj),
    y: Math.sin(l),
    z: cl * Math.sin(bj),
  };
}

/**
 * Snap a unit-sphere position cleanly onto the N-S avenue (x = -24 in block local coords)
 * just north of the intersection so the player never spawns inside a building.
 */
export function snapToBlockRoad(u: Vec3Like): Vec3Like {
  const { br, kc, kel } = getBlockIndices(u);
  const l = (br * BLOCK_SIZE + 8) / EARTH_RADIUS; // slight shift inside open street segment (away from intersection center)
  const bj = (kc * BLOCK_SIZE - ROAD_CENTER_OFFSET + 2.4) / kel; // right on the open N-S road/curbside strip
  const cl = Math.cos(l);
  return normalizeVec({
    x: cl * Math.cos(bj),
    y: Math.sin(l),
    z: cl * Math.sin(bj),
  });
}

export function formatAltitude(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  if (meters < 100_000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters / 1000)} km`;
}

export function formatCoord(val: number, pos: string, neg: string): string {
  return `${Math.abs(val).toFixed(4)}° ${val >= 0 ? pos : neg}`;
}

export type CountryTuple = [string, number, number, number, number[][]];

export function findCountryAtVec(
  u: Vec3Like,
  countries: readonly CountryTuple[],
  isOcean: boolean,
): string {
  const x = Math.atan2(-u.z, u.x) * RAD2DEG * 100;
  const y = Math.asin(clamp(u.y, -1, 1)) * RAD2DEG * 100;
  for (let c = 0; c < countries.length; c++) {
    const entry = countries[c];
    const rings = entry[4];
    let inside = false;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const yi = ring[i + 1];
        const yj = ring[j + 1];
        if (yi > y !== yj > y && x < ((ring[j] - ring[i]) * (y - yi)) / (yj - yi) + ring[i]) {
          inside = !inside;
        }
      }
    }
    if (inside) return entry[0];
  }
  return isOcean ? 'Samudra' : 'Daratan';
}

export const SEA_ICE_EDGE: ReadonlyArray<readonly [number, number]> = [
  [-180, 63],
  [-165, 62],
  [-150, 69],
  [-100, 66],
  [-95, 56],
  [-80, 55],
  [-72, 68],
  [-60, 63],
  [-52, 69],
  [-42, 61],
  [-30, 68],
  [-15, 73],
  [0, 77],
  [15, 80],
  [35, 78],
  [50, 76],
  [60, 70],
  [80, 70],
  [110, 73],
  [140, 71],
  [160, 69],
  [180, 63],
];

export function isPolarSeaIce(lat: number, lon: number, u: Vec3Like): boolean {
  const jitter =
    (deru3(u.x * 14, u.y * 14, u.z * 14) - 0.5) * 4 +
    (deru3(u.x * 50, u.y * 50, u.z * 50) - 0.5) * 2;
  if (lat < 0) return lat + jitter < -67;
  let a = 1;
  while (a < SEA_ICE_EDGE.length - 1 && SEA_ICE_EDGE[a][0] < lon) a++;
  const [x0, y0] = SEA_ICE_EDGE[a - 1];
  const [x1, y1] = SEA_ICE_EDGE[a];
  return lat + jitter > y0 + ((y1 - y0) * (lon - x0)) / (x1 - x0);
}
