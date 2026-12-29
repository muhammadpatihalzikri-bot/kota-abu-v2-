export type MapsLayout = 'map' | 'split' | 'streetview';
export type MapTypeOption = 'roadmap' | 'hybrid' | 'terrain' | 'coordinate';

export interface OptionItem<T extends string> {
  id: T;
  label: string;
}

export const MAP_TYPE_OPTIONS: ReadonlyArray<OptionItem<MapTypeOption>> = [
  { id: 'roadmap', label: 'Peta' },
  { id: 'hybrid', label: 'Satelit' },
  { id: 'terrain', label: 'Medan' },
  { id: 'coordinate', label: 'Koordinat' },
];

export const LAYOUT_OPTIONS: ReadonlyArray<OptionItem<MapsLayout>> = [
  { id: 'map', label: 'Peta' },
  { id: 'split', label: 'Belah' },
  { id: 'streetview', label: 'Street View' },
];

/** Normalizes any heading angle in degrees into [0, 360). */
export function normalizeHeading(heading: number): number {
  if (!Number.isFinite(heading)) return 0;
  return ((heading % 360) + 360) % 360;
}

/**
 * Only show the custom pin marker on full map view so it never overlaps
 * Google's native Street View Pegman when split or mini-map sync is active.
 */
export function shouldShowSelectedPin(layout: MapsLayout, hasSelection: boolean): boolean {
  return layout === 'map' && hasSelection;
}

/**
 * Mirrors the official CoordMapType sample rule: hide Street View Pegman
 * control while the synthetic tile-coordinate grid map type is active.
 */
export function shouldShowStreetViewControl(mapType: MapTypeOption): boolean {
  return mapType !== 'coordinate';
}

/** Returns a balanced city overview zoom level tailored per preset city. */
export function getCityZoomLevel(cityId: string): number {
  switch (cityId) {
    case 'bali':
      return 14;
    case 'jakarta':
    case 'surabaya':
    case 'tokyo':
    case 'newyork':
      return 13;
    case 'paris':
    case 'cairo':
    case 'sydney':
      return 14;
    default:
      return 14;
  }
}

/** Builds a clean location label from live Google Street View metadata with city fallback. */
export function buildLocationLabel(description: string, fallbackName: string): string {
  const cleaned = description.trim();
  return cleaned.length > 0 ? cleaned : fallbackName;
}
