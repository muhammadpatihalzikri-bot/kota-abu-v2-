import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  acak3,
  CITY_PRESETS,
  CITY_VECS,
  deru3,
  EARTH_RADIUS,
  findCountryAtVec,
  formatAltitude,
  getCityIndexForVec,
  isInBaliVec,
  latLonToVec,
  snapToBlockRoad,
  surfaceDistanceMeters,
  vecToLatLon,
  type CountryTuple,
} from './geo.ts';

describe('world/geo', () => {
  it('round-trips lat/lon and unit vectors accurately', () => {
    for (const city of CITY_PRESETS) {
      const v = latLonToVec(city.lat, city.lon);
      const len = Math.hypot(v.x, v.y, v.z);
      assert.ok(Math.abs(len - 1) < 1e-12, `expected unit vector for ${city.id}`);
      const back = vecToLatLon(v);
      assert.ok(Math.abs(back.lat - city.lat) < 1e-9);
      assert.ok(Math.abs(back.lon - city.lon) < 1e-9);
    }
  });

  it('produces deterministic bounded hashes and noise', () => {
    assert.equal(acak3(12, 34, 56), acak3(12, 34, 56));
    assert.notEqual(acak3(12, 34, 56), acak3(12, 34, 57));
    for (let i = 0; i < 40; i++) {
      const v = deru3(i * 0.37, i * 0.91 - 3, i * 0.13);
      assert.ok(v >= 0 && v <= 1);
    }
  });

  it('identifies closest city and Bali region', () => {
    CITY_VECS.forEach((v, idx) => {
      assert.equal(getCityIndexForVec(v), idx);
    });
    assert.equal(isInBaliVec(CITY_VECS[0]), true);
    assert.equal(isInBaliVec(CITY_VECS[1]), false);
    const distBaliJakarta = surfaceDistanceMeters(CITY_VECS[0], CITY_VECS[1]);
    assert.ok(distBaliJakarta > 900_000 && distBaliJakarta < 1_050_000);
  });

  it('snaps city spawn close to original coordinate on unit sphere', () => {
    for (const v of CITY_VECS) {
      const s = snapToBlockRoad(v);
      assert.ok(Math.abs(Math.hypot(s.x, s.y, s.z) - 1) < 1e-12);
      const dist = surfaceDistanceMeters(v, s);
      assert.ok(dist < 65, `snap drift ${dist}m exceeded 65m`);
    }
  });

  it('detects point-in-polygon country names and ocean fallback', () => {
    const mockCountries: CountryTuple[] = [
      ['Testland', 10, 10, 1, [[500, 500, 1500, 500, 1500, 1500, 500, 1500, 500, 500]]],
    ];
    assert.equal(findCountryAtVec(latLonToVec(10, 10), mockCountries, false), 'Testland');
    assert.equal(findCountryAtVec(latLonToVec(-20, 40), mockCountries, true), 'Samudra');
    assert.equal(findCountryAtVec(latLonToVec(-20, 40), mockCountries, false), 'Daratan');
  });

  it('formats altitudes cleanly', () => {
    assert.equal(formatAltitude(1.8), '2 m');
    assert.equal(formatAltitude(450), '450 m');
    assert.equal(formatAltitude(2400), '2.4 km');
    assert.equal(formatAltitude(350_000), '350 km');
    assert.ok(EARTH_RADIUS === 6_371_000);
  });
});
