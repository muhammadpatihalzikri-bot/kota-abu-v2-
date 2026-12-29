import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyBlock,
  generateBlockParcels,
  getTrafficLanes,
  parcelsOverlap,
  parcelToAabb,
  pointInsideAnyAabb,
  wrapCorridorPos,
} from './cityRules.ts';
import { CITY_PRESETS, SIDEWALK_SIZE } from './geo.ts';

describe('world/cityRules', () => {
  it('generates non-overlapping parcels strictly inside sidewalk bounds for all 8 cities', () => {
    const maxHalf = SIDEWALK_SIZE / 2 - 1.5; // keep at least 1.5 m clear walkway
    for (const city of CITY_PRESETS) {
      for (let bi = -4; bi <= 4; bi++) {
        for (let ki = -4; ki <= 4; ki++) {
          for (const density of [0.42, 0.78]) {
            const parcels = generateBlockParcels(bi * 13, ki * 17, density, city);
            assert.ok(parcels.length >= 2, `expected parcels for ${city.id}`);
            for (let i = 0; i < parcels.length; i++) {
              const p = parcels[i];
              assert.ok(Math.abs(p.x) + p.w / 2 <= maxHalf, `${city.id} parcel X exceeds sidewalk`);
              assert.ok(Math.abs(p.z) + p.d / 2 <= maxHalf, `${city.id} parcel Z exceeds sidewalk`);
              assert.ok(p.w > 5 && p.d > 5);
              for (let j = i + 1; j < parcels.length; j++) {
                assert.equal(
                  parcelsOverlap(p, parcels[j], 0.5),
                  false,
                  `${city.id} parcels ${i} and ${j} overlap in (${bi},${ki})`,
                );
              }
            }
          }
        }
      }
    }
  });

  it('keeps the N-S road spawn strip clear of all building colliders', () => {
    // Player spawns near x = -21.6 (on N-S road), z = -8 in local block coords
    const spawnX = -21.6;
    const spawnZ = -8;
    for (const city of CITY_PRESETS) {
      for (let s = 0; s < 12; s++) {
        const parcels = generateBlockParcels(s * 7, s * 11, 0.78, city);
        const boxes = parcels.map((p) => parcelToAabb(p, 2.0));
        assert.equal(pointInsideAnyAabb(spawnX, spawnZ, boxes), false);
      }
    }
  });

  it('guarantees spawn corridor blocks are urban and landmark slot picks monument/park', () => {
    const bali = CITY_PRESETS[0];
    const jakarta = CITY_PRESETS[1];
    assert.equal(classifyBlock(0, 0, 0.1, bali, true, false), 'urban');
    assert.equal(classifyBlock(0, 1, 0.8, jakarta, false, true), 'monument');
    assert.equal(classifyBlock(0, 1, 0.8, bali, false, true), 'park');
  });

  it('assigns distinct opposite lanes matching left vs right-hand driving', () => {
    const left = getTrafficLanes('left');
    const right = getTrafficLanes('right');
    const eastLeft = left.find((l) => l.axis === 'ew' && l.direction === 1)!;
    const eastRight = right.find((l) => l.axis === 'ew' && l.direction === 1)!;
    // Going east (+X), left-hand drive is north (smaller Z), right-hand drive is south (larger Z)
    assert.ok(eastLeft.offsetInBlock < eastRight.offsetInBlock);
    assert.equal(new Set(left.map((l) => `${l.axis}:${l.offsetInBlock}`)).size, 4);
  });

  it('wraps corridor traffic smoothly within [-span/2, span/2)', () => {
    const span = 768;
    for (const t of [0, 12.5, 999.3]) {
      const a = wrapCorridorPos(100, 12, t, span);
      const b = wrapCorridorPos(100, -12, t, span);
      assert.ok(a >= -span / 2 && a < span / 2);
      assert.ok(b >= -span / 2 && b < span / 2);
    }
  });
});
