import raw from "./worldPolygons.json";
export type CountryEntry = [name: string, lon: number, lat: number, continent: number, rings: number[][]];
export const DUNIA = raw as unknown as CountryEntry[];
