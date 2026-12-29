export type AppMode = 'earth' | 'classic';
export type ShellState = 'title' | 'playing' | 'paused' | 'gameover';
export type TimeOfDay = 'pagi' | 'siang' | 'sore' | 'malam';
export type DrivingSide = 'left' | 'right';
export type CurbStyle = 'striped' | 'granite' | 'sandstone';
export type RoofStyle = 'hip' | 'mansard' | 'flat';
export type FacadeStyleId =
  | 'stucco_warm'
  | 'brick_terracotta'
  | 'glass_curtain'
  | 'limestone_paris'
  | 'sandstone_cairo'
  | 'concrete_tokyo';

export interface CitySignSpec {
  text: string;
  bg: string;
  fg: string;
  accent: string;
}

export interface CityProfile {
  id: string;
  name: string;
  countryLabel: string;
  lat: number;
  lon: number;
  drivingSide: DrivingSide;
  curbStyle: CurbStyle;
  defaultRoof: RoofStyle;
  hipRoofRatio: number;
  palmRatio: number;
  scooterRatio: number;
  hasBaliOrnament: boolean;
  hasMosque: boolean;
  hasSawah: boolean;
  hasMonas: boolean;
  hasWaterTank: boolean;
  hasGerobak: boolean;
  minFloors: number;
  maxFloors: number;
  glassTowerRatio: number;
  mountainHeight: number;
  mountainTintFar: number;
  mountainTintNear: number;
  facadePool: FacadeStyleId[];
  wallTints: number[];
  awningColors: number[];
  roofColor: number;
  foliageTint: number;
  signs: CitySignSpec[];
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface EarthHudSnapshot {
  cityId: string;
  cityName: string;
  regionName: string;
  lat: number;
  lon: number;
  altitude: number;
  speedKmh: number;
  headingDeg: number;
  driving: boolean;
  timeOfDay: TimeOfDay;
  nearBeach: boolean;
  inSpace: boolean;
  statusMessage: string;
}

export interface ClassicHudSnapshot {
  hp: number;
  maxHp: number;
  ammo: number;
  maxAmmo: number;
  reloading: boolean;
  grenades: number;
  wave: number;
  enemiesLeft: number;
  score: number;
  bestScore: number;
  cash: number;
  peaceful: boolean;
  inCar: boolean;
  inSpace: boolean;
  activeJobName: string;
  jobStep: string;
  statusMessage: string;
  timeLabel: string;
}

export interface EngineCallbacks {
  onEarthHud: (snap: EarthHudSnapshot) => void;
  onClassicHud: (snap: ClassicHudSnapshot) => void;
  onShellStateChange: (state: ShellState) => void;
  onModeChange: (mode: AppMode) => void;
  onContextLost: (lost: boolean) => void;
}
