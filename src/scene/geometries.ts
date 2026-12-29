import * as THREE from 'three';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Merge non-indexed BufferGeometries preserving position, normal, and optional uv/color. */
export function mergeGeos(list: THREE.BufferGeometry[], includeUv = true, includeColor = false): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];

  for (const raw of list) {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) pos.push(p[i]);
    for (let i = 0; i < n.length; i++) nor.push(n[i]);
    if (includeUv) {
      const u = g.attributes.uv;
      if (u) {
        for (let i = 0; i < u.array.length; i++) uv.push(u.array[i]);
      } else {
        for (let i = 0; i < g.attributes.position.count * 2; i++) uv.push(0);
      }
    }
    if (includeColor) {
      const c = g.attributes.color;
      if (c) {
        for (let i = 0; i < c.array.length; i++) col.push(c.array[i]);
      } else {
        for (let i = 0; i < g.attributes.position.count * 3; i++) col.push(1);
      }
    }
    if (g !== raw) g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (includeUv) out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (includeColor) out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

export function unitBox(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
}

/** Building shaft box (bottom at y=0, height=1, width=1, depth=1) with properly tiled side UVs. */
export function facadeBox(uRepeat: number, vRepeat: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry face order: +x (0..3), -x (4..7), +y (8..11), -y (12..15), +z (16..19), -z (20..23)
  for (let i = 0; i < uv.count; i++) {
    if (i >= 8 && i <= 15) {
      uv.setXY(i, 0.02, 0.02);
    } else {
      uv.setXY(i, uv.getX(i) * uRepeat, uv.getY(i) * vRepeat);
    }
  }
  uv.needsUpdate = true;
  return g;
}

/**
 * Overhanging hipped/limasan roof (bottom at y=0, width 1, depth 1, height 1)
 * with flat ridge top ratio (0.28 for hip/limasan, 0.72 for steep Paris mansard).
 */
export function hipRoofGeometry(topRatio: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(topRatio * 0.7071, 0.7071, 1, 4, 1, false);
  g.rotateY(Math.PI / 4);
  g.translate(0, 0.5, 0);
  return g;
}

/** Double-sided thin signboard plane centered at origin (1x1). */
export function doublePlane(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 1).toNonIndexed();
  const b = a.clone().rotateY(Math.PI);
  const out = mergeGeos([a, b], true, false);
  a.dispose();
  b.dispose();
  return out;
}

/** Curved horizontal/beveled extruded profile along X-facing forward (+X = front). */
function extrudeProfile(
  pts: ReadonlyArray<readonly [number, number]>,
  width: number,
  bevelSize = 0.05,
  bevelThickness = 0.06,
): THREE.BufferGeometry {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelSize,
    bevelThickness,
    bevelSegments: 2,
  });
  g.translate(0, 0, -width / 2);
  g.computeVertexNormals();
  return g;
}

/** Sleek beveled sedan body (length ~4.4m, width ~1.82m, facing +X, wheels sit at y=0). */
export function buildSedanBody(): THREE.BufferGeometry {
  const pts: [number, number][] = [
    [-2.08, 0.34],
    [2.12, 0.34],
    [2.18, 0.62],
    [1.96, 0.88],
    [1.06, 0.98],
    [0.54, 1.44],
    [-0.78, 1.44],
    [-1.42, 0.98],
    [-2.04, 0.92],
    [-2.14, 0.66],
  ];
  return extrudeProfile(pts, 1.68, 0.06, 0.07);
}

export function buildSedanCabin(): THREE.BufferGeometry {
  const pts: [number, number][] = [
    [-1.34, 0.95],
    [0.98, 0.95],
    [0.5, 1.38],
    [-0.74, 1.38],
  ];
  return extrudeProfile(pts, 1.72, 0.02, 0.03);
}

/** Taller modern MPV / SUV body (length ~4.5m, width ~1.88m, facing +X). */
export function buildSuvBody(): THREE.BufferGeometry {
  const pts: [number, number][] = [
    [-2.12, 0.4],
    [2.12, 0.4],
    [2.2, 0.72],
    [2.02, 1.04],
    [1.06, 1.12],
    [0.64, 1.72],
    [-1.78, 1.72],
    [-2.06, 1.2],
    [-2.16, 0.78],
  ];
  return extrudeProfile(pts, 1.74, 0.06, 0.07);
}

export function buildSuvCabin(): THREE.BufferGeometry {
  const pts: [number, number][] = [
    [-1.96, 1.08],
    [0.98, 1.08],
    [0.6, 1.66],
    [-1.72, 1.66],
  ];
  return extrudeProfile(pts, 1.78, 0.02, 0.03);
}

/** Detailed scooter fairing/body facing +X, bottom around y=0.25. */
export function buildScooterBody(): THREE.BufferGeometry {
  const parts = [
    // Front leg shield
    new THREE.BoxGeometry(0.18, 0.66, 0.42).rotateZ(-0.18).translate(0.5, 0.72, 0),
    // Floorboard
    new THREE.BoxGeometry(0.68, 0.12, 0.36).translate(0.05, 0.38, 0),
    // Rear body fairing
    new THREE.BoxGeometry(0.76, 0.36, 0.38).translate(-0.42, 0.62, 0),
    // Headlight cowl
    new THREE.BoxGeometry(0.24, 0.2, 0.32).translate(0.54, 1.08, 0),
    // Front mudguard
    new THREE.BoxGeometry(0.32, 0.12, 0.18).translate(0.62, 0.48, 0),
  ];
  const out = mergeGeos(parts, false, false);
  parts.forEach((p) => p.dispose());
  return out;
}

/** Seated scooter rider torso+head+arms facing +X (split into jacket + helmet in instancer). */
export function buildWheelGeo(radius = 0.34, width = 0.22): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(radius, radius, width, 16).rotateX(Math.PI / 2);
}

/** Branching deciduous / tropical shade tree trunk (base y=0, height ~1.0 before scaling). */
export function buildBranchingTrunk(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.24, 0.46, 1.05, 9).translate(0, 0.525, 0);
  // Subtle root flare
  const flare = new THREE.CylinderGeometry(0.42, 0.62, 0.22, 8).translate(0, 0.11, 0);
  parts.push(main, flare);

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.25;
    const len = 0.68 + (i % 2) * 0.14;
    const b = new THREE.CylinderGeometry(0.06, 0.17, len, 6).translate(0, len / 2, 0);
    b.rotateZ(-0.62 - (i % 3) * 0.12);
    b.rotateY(a);
    b.translate(Math.cos(a) * 0.1, 0.72 + (i % 2) * 0.1, -Math.sin(a) * 0.1);
    parts.push(b);
  }
  const out = mergeGeos(parts, true, false);
  parts.forEach((p) => p.dispose());
  return out;
}

/**
 * Rich multi-cluster alpha-tested botanical leaf-card crown (base at y~0.2, height ~1.0).
 * Includes radial vertex AO (bright sunlit outer/top tips, deeper cool interior).
 */
export function buildLeafCrown(dense: boolean): THREE.BufferGeometry {
  const rand = mulberry32(dense ? 1234 : 5678);
  const P: number[] = [];
  const N: number[] = [];
  const U: number[] = [];
  const C: number[] = [];
  const I: number[] = [];
  let idx = 0;

  const clusters = dense ? 14 : 7;
  const cardsPerCluster = dense ? 11 : 6;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ax = new THREE.Vector3();
  const ay = new THREE.Vector3();
  const nr = new THREE.Vector3();

  const randUnit = (out: THREE.Vector3) => {
    out.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
    if (out.lengthSq() < 1e-4) out.set(0, 1, 0);
    return out.normalize();
  };

  for (let k = 0; k < clusters; k++) {
    randUnit(v);
    const radial = k < clusters * 0.75 ? 0.42 : 0.18;
    const cx = v.x * radial;
    const cy = 0.62 + v.y * 0.28 + (k >= clusters * 0.75 ? 0.14 : 0);
    const cz = v.z * radial;

    for (let j = 0; j < cardsPerCluster; j++) {
      randUnit(c).multiplyScalar(0.16 * Math.cbrt(rand()));
      c.x += cx;
      c.y += cy;
      c.z += cz;

      const cardSize = (dense ? 0.2 : 0.29) * (0.82 + rand() * 0.36);
      randUnit(ax).multiplyScalar(cardSize);
      randUnit(ay).cross(ax).normalize().multiplyScalar(cardSize);

      // Soft outward-and-upward baked normal for cohesive natural canopy shading
      nr.set(c.x, c.y - 0.35, c.z).normalize().addScaledVector(THREE.Object3D.DEFAULT_UP, 0.55).normalize();

      // Vertex AO: darker low/interior, brighter sunlit top
      const ao = Math.max(0.46, Math.min(1.12, 0.38 + c.y * 0.78 + rand() * 0.12));

      const corners: [number, number][] = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
      for (const [sx, sy] of corners) {
        P.push(c.x + sx * ax.x + sy * ay.x, c.y + sx * ax.y + sy * ay.y, c.z + sx * ax.z + sy * ay.z);
        N.push(nr.x, nr.y, nr.z);
        U.push((sx + 1) * 0.5, (sy + 1) * 0.5);
        C.push(ao, ao, ao * 0.94);
      }
      // Double-sided triangles (front & back)
      I.push(idx, idx + 1, idx + 2, idx, idx + 2, idx + 3);
      I.push(idx, idx + 2, idx + 1, idx, idx + 3, idx + 2);
      idx += 4;
    }
  }

  const g = new THREE.BufferGeometry();
  g.setIndex(I);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return g;
}

/** Gently curving tapered coconut/royal palm trunk (base y=0, top y=1.0). */
export function buildPalmTrunk(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.06, 0.35, 0.02),
    new THREE.Vector3(0.14, 0.72, -0.02),
    new THREE.Vector3(0.18, 1.0, -0.04),
  ]);
  const segs = 12;
  const radSegs = 7;
  const g = new THREE.TubeGeometry(curve, segs, 1, radSegs, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const center = new THREE.Vector3();
  const pt = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, center);
    const radius = 0.042 * (1 - t) + 0.02 * t;
    for (let j = 0; j <= radSegs; j++) {
      const k = i * (radSegs + 1) + j;
      pt.fromBufferAttribute(pos, k).sub(center).multiplyScalar(radius).add(center);
      pos.setXYZ(k, pt.x, pt.y, pt.z);
    }
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/** Arched feathered palm crown (10 curved ribbon fronds radiating from origin). */
export function buildPalmCrown(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const count = 10;
  for (let i = 0; i < count; i++) {
    const g = new THREE.PlaneGeometry(1.0, 0.36, 9, 2);
    g.translate(0.5, 0, 0);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const tier = i % 2 === 0 ? 0.52 : 0.76;
    const droop = i % 2 === 0 ? 0.88 : 0.68;
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k);
      const z = pos.getZ(k);
      const archY = tier * x - droop * x * x - Math.abs(z) * 0.42;
      pos.setY(k, archY);
    }
    g.rotateY((i / count) * Math.PI * 2 + (i % 3) * 0.14);
    g.computeVertexNormals();
    parts.push(g);
  }
  const out = mergeGeos(parts, true, false);
  parts.forEach((p) => p.dispose());
  return out;
}

/** Graceful curved cobra-head streetlamp pole (base y=0, arm extends toward +Z). */
export function buildStreetLampPole(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 5.2, 0),
    new THREE.Vector3(0, 6.2, 0.35),
    new THREE.Vector3(0, 6.45, 1.35),
    new THREE.Vector3(0, 6.38, 2.05),
  ]);
  const pole = new THREE.TubeGeometry(curve, 12, 0.085, 7, false);
  const base = new THREE.CylinderGeometry(0.14, 0.2, 0.9, 8).translate(0, 0.45, 0);
  const housing = new THREE.BoxGeometry(0.32, 0.14, 0.58).translate(0, 6.34, 2.15);
  const out = mergeGeos([pole, base, housing], false, false);
  pole.dispose();
  base.dispose();
  housing.dispose();
  return out;
}

/** Sagging catenary power cable spanning length 1 along X (centered at X=0, endpoints at Y=0). */
export function buildCatenaryCable(sag = 0.72): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const x = t - 0.5;
    const y = -4 * sag * t * (1 - t);
    pts.push(new THREE.Vector3(x, y, 0));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, 12, 0.01, 4, false);
}

/** Graceful curved Balinese penjor bamboo pole (base y=0, arches toward +Z). */
export function buildPenjorPole(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 2.8, 0.12),
    new THREE.Vector3(0, 5.4, 0.72),
    new THREE.Vector3(0, 7.1, 2.05),
    new THREE.Vector3(0, 7.55, 3.65),
    new THREE.Vector3(0, 6.85, 4.95),
    new THREE.Vector3(0, 5.65, 5.55),
  ]);
  const segs = 18;
  const radSegs = 6;
  const g = new THREE.TubeGeometry(curve, segs, 1, radSegs, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const center = new THREE.Vector3();
  const pt = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, center);
    const r = 0.068 * (1 - t) + 0.018 * t;
    for (let j = 0; j <= radSegs; j++) {
      const k = i * (radSegs + 1) + j;
      pt.fromBufferAttribute(pos, k).sub(center).multiplyScalar(r).add(center);
      pos.setXYZ(k, pt.x, pt.y, pt.z);
    }
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/** Curved hanging janur ornament along the penjor arch. */
export function buildPenjorJanur(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const anchors: [number, number, number][] = [
    [5.8, 1.0, 0.55],
    [6.7, 1.7, 0.65],
    [7.25, 2.6, 0.72],
    [7.4, 3.55, 0.78],
    [6.95, 4.5, 0.85],
    [6.1, 5.2, 0.92],
  ];
  for (const [y, z, len] of anchors) {
    parts.push(new THREE.ConeGeometry(0.14, len, 5).rotateX(Math.PI).translate(0, y - len * 0.5, z));
  }
  // Sampian pendant at tip
  parts.push(new THREE.OctahedronGeometry(0.26, 0).scale(0.8, 1.4, 0.5).translate(0, 5.15, 5.55));
  const out = mergeGeos(parts, false, false);
  parts.forEach((p) => p.dispose());
  return out;
}

/** Articulated pedestrian torso + head facing +X cleanly. */
export function buildPedestrianTorso(): THREE.BufferGeometry {
  const pts = [
    [0, 0],
    [0.18, 0],
    [0.17, 0.16],
    [0.24, 0.44],
    [0.25, 0.56],
    [0.14, 0.63],
    [0.06, 0.65],
    [0, 0.65],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 10).scale(0.82, 1, 1.15);
}

export function buildPedestrianLimb(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(0.082, 0.058, 0.82, 7).translate(0, -0.41, 0);
}

export function buildPedestrianHead(): THREE.BufferGeometry {
  const skull = new THREE.SphereGeometry(0.135, 10, 8).scale(0.95, 1.1, 0.9);
  const nose = new THREE.SphereGeometry(0.024, 6, 5).translate(0.12, -0.01, 0);
  const out = mergeGeos([skull, nose], false, false);
  skull.dispose();
  nose.dispose();
  return out;
}

export function buildPedestrianHair(): THREE.BufferGeometry {
  return new THREE.SphereGeometry(0.146, 10, 7, 0, Math.PI * 2, 0, 1.75).rotateZ(0.32).translate(-0.01, 0.02, 0);
}

/** Balinese split gate (candi bentar) — single unified decorative unit centered at X=0, facing +Z. */
export function buildCandiBentar(
  brickMat: THREE.Material,
  stoneMat: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  const tiers: [number, number, number, number][] = [
    [1.6, 0.0, 1.0, 1.2],
    [1.3, 1.0, 0.9, 1.0],
    [1.0, 1.9, 0.8, 0.88],
    [0.72, 2.7, 0.72, 0.76],
    [0.46, 3.42, 0.62, 0.64],
  ];
  for (const side of [-1, 1]) {
    for (const [w, y, h, d] of tiers) {
      const cx = side * (1.25 + w / 2);
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), brickMat);
      body.position.set(cx, y + h / 2, 0);
      group.add(body);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.22, 0.16, d + 0.22), stoneMat);
      cap.position.set(cx, y + h + 0.08, 0);
      group.add(cap);
    }
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 4).rotateY(Math.PI / 4), stoneMat);
    finial.position.set(side * 1.48, 4.38, 0);
    group.add(finial);
  }
  return group;
}
