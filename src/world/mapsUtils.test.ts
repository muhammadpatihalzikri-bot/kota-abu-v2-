import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAP_TYPE_OPTIONS,
  LAYOUT_OPTIONS,
  buildLocationLabel,
  getCityZoomLevel,
  normalizeHeading,
  shouldShowSelectedPin,
  shouldShowStreetViewControl,
} from './mapsUtils.ts';

test('normalizeHeading wraps negative and large angles into [0, 360)', () => {
  assert.equal(normalizeHeading(0), 0);
  assert.equal(normalizeHeading(360), 0);
  assert.equal(normalizeHeading(-90), 270);
  assert.equal(normalizeHeading(450), 90);
  assert.equal(normalizeHeading(Number.NaN), 0);
});

test('shouldShowSelectedPin only enables custom pin on full map view', () => {
  assert.equal(shouldShowSelectedPin('map', true), true);
  assert.equal(shouldShowSelectedPin('map', false), false);
  assert.equal(shouldShowSelectedPin('split', true), false);
  assert.equal(shouldShowSelectedPin('streetview', true), false);
});

test('shouldShowStreetViewControl hides Pegman only for coordinate tile map type', () => {
  assert.equal(shouldShowStreetViewControl('roadmap'), true);
  assert.equal(shouldShowStreetViewControl('hybrid'), true);
  assert.equal(shouldShowStreetViewControl('terrain'), true);
  assert.equal(shouldShowStreetViewControl('coordinate'), false);
});

test('getCityZoomLevel returns valid zoomed-in street/city levels', () => {
  assert.equal(getCityZoomLevel('bali'), 14);
  assert.equal(getCityZoomLevel('tokyo'), 13);
  assert.equal(getCityZoomLevel('unknown-city'), 14);
});

test('buildLocationLabel prefers live Google description over fallback city name', () => {
  assert.equal(buildLocationLabel('Jl. Gajah Mada', 'Denpasar, Bali'), 'Jl. Gajah Mada');
  assert.equal(buildLocationLabel('   ', 'Tokyo'), 'Tokyo');
});

test('layout and map type option arrays expose expected ids', () => {
  assert.deepEqual(
    MAP_TYPE_OPTIONS.map((o) => o.id),
    ['roadmap', 'hybrid', 'terrain', 'coordinate'],
  );
  assert.deepEqual(
    LAYOUT_OPTIONS.map((o) => o.id),
    ['map', 'split', 'streetview'],
  );
});
