import * as THREE from 'three';
import type { CitySignSpec, FacadeStyleId } from '../world/types.ts';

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

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTexture(
  c: HTMLCanvasElement,
  aniso: number,
  isColor: boolean,
  repeat = true,
): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  } else {
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
  }
  t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

function speckle(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  count: number,
  maxAlpha: number,
  rand: () => number,
  sizeMax = 2.2,
) {
  for (let i = 0; i < count; i++) {
    const bright = rand() < 0.5;
    ctx.fillStyle = bright
      ? `rgba(255,252,246,${(rand() * maxAlpha).toFixed(3)})`
      : `rgba(18,15,12,${(rand() * maxAlpha).toFixed(3)})`;
    const s = 0.8 + rand() * (sizeMax - 0.8);
    ctx.fillRect(rand() * w, rand() * h, s, s);
  }
}

export interface FacadePbrSet {
  map: THREE.CanvasTexture;
  ormMap: THREE.CanvasTexture; // G = roughness, B = metalness
  bumpMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

/**
 * Generates a 512x512 4x4 window-bay architectural facade texture set
 * with strict PBR separation between matte masonry and sky-reflective glazing.
 */
export function makeFacadePbr(style: FacadeStyleId, aniso: number): FacadePbrSet {
  const size = 512;
  const seedMap: Record<FacadeStyleId, number> = {
    stucco_warm: 101,
    brick_terracotta: 202,
    glass_curtain: 303,
    limestone_paris: 404,
    sandstone_cairo: 505,
    concrete_tokyo: 606,
  };
  const rand = mulberry32(seedMap[style]);
  const [cCol, g] = makeCanvas(size, size);
  const [cOrm, go] = makeCanvas(size, size);
  const [cBmp, gb] = makeCanvas(size, size);
  const [cEm, ge] = makeCanvas(size, size);

  // Base wall color & ORM defaults (G = roughness, B = metalness)
  const baseColor: Record<FacadeStyleId, string> = {
    stucco_warm: '#ddd5c7',
    brick_terracotta: '#9d5942',
    glass_curtain: '#5d6b75',
    limestone_paris: '#e3d9c5',
    sandstone_cairo: '#d9be93',
    concrete_tokyo: '#cfd3d8',
  };
  g.fillStyle = baseColor[style];
  g.fillRect(0, 0, size, size);

  // Default matte masonry (rough ~0.90, metal 0)
  const wallRough = style === 'glass_curtain' ? 95 : style === 'concrete_tokyo' ? 215 : 234;
  const wallMetal = style === 'glass_curtain' ? 160 : 0;
  go.fillStyle = `rgb(255, ${wallRough}, ${wallMetal})`;
  go.fillRect(0, 0, size, size);

  gb.fillStyle = '#909090';
  gb.fillRect(0, 0, size, size);

  ge.fillStyle = '#000000';
  ge.fillRect(0, 0, size, size);

  // Wall surface patterning
  if (style === 'brick_terracotta') {
    for (let y = 0; y < size; y += 8) {
      const shift = (y / 8) % 2 === 0 ? 0 : 12;
      for (let x = -12; x < size; x += 24) {
        const v = Math.floor((rand() - 0.5) * 26);
        g.fillStyle = `rgb(${156 + v}, ${88 + Math.floor(v * 0.6)}, ${64 + Math.floor(v * 0.45)})`;
        g.fillRect(x + shift + 1, y + 1, 22, 6);
        const bv = 135 + Math.floor(rand() * 35);
        gb.fillStyle = `rgb(${bv},${bv},${bv})`;
        gb.fillRect(x + shift + 1, y + 1, 22, 6);
      }
      g.fillStyle = 'rgba(218,205,186,0.45)';
      g.fillRect(0, y, size, 1.5);
      gb.fillStyle = '#404040';
      gb.fillRect(0, y, size, 1.5);
    }
  } else if (style === 'limestone_paris') {
    // Ashlar limestone coursing
    for (let y = 0; y < size; y += 32) {
      g.fillStyle = 'rgba(110,98,80,0.22)';
      g.fillRect(0, y, size, 2);
      g.fillStyle = 'rgba(255,252,244,0.25)';
      g.fillRect(0, y + 2, size, 1);
      gb.fillStyle = '#555555';
      gb.fillRect(0, y, size, 2);
      const off = (y / 32) % 2 === 0 ? 0 : 32;
      for (let x = off; x < size; x += 64) {
        g.fillStyle = 'rgba(110,98,80,0.16)';
        g.fillRect(x, y, 1.5, 32);
        gb.fillStyle = '#606060';
        gb.fillRect(x, y, 1.5, 32);
      }
    }
    speckle(g, size, size, 4500, 0.08, rand, 1.8);
  } else if (style === 'concrete_tokyo') {
    // Ceramic tile / architectural precast concrete panels
    for (let y = 0; y < size; y += 16) {
      g.fillStyle = 'rgba(70,76,84,0.16)';
      g.fillRect(0, y, size, 1);
      gb.fillStyle = '#666666';
      gb.fillRect(0, y, size, 1);
      for (let x = 0; x < size; x += 32) {
        const shade = Math.floor((rand() - 0.5) * 14);
        g.fillStyle = `rgb(${206 + shade},${210 + shade},${215 + shade})`;
        g.fillRect(x + 1, y + 1, 30, 14);
      }
    }
    speckle(g, size, size, 3200, 0.06, rand, 1.4);
  } else if (style === 'sandstone_cairo' || style === 'stucco_warm') {
    // Subtle plaster mottling
    for (let i = 0; i < 180; i++) {
      g.fillStyle =
        rand() < 0.5
          ? `rgba(255,250,238,${(rand() * 0.09).toFixed(3)})`
          : `rgba(112,92,68,${(rand() * 0.1).toFixed(3)})`;
      g.beginPath();
      g.ellipse(rand() * size, rand() * size, 10 + rand() * 34, 6 + rand() * 20, rand() * 3, 0, Math.PI * 2);
      g.fill();
    }
    speckle(g, size, size, 6500, 0.1, rand, 1.8);
    speckle(gb, size, size, 4500, 0.12, rand, 1.6);
  }

  // Soft floor slab band & shadow at bottom of each 128px floor row
  for (let row = 0; row < 4; row++) {
    const Y = row * 128;
    if (style === 'glass_curtain') {
      // Spandrel glass band
      const sp = g.createLinearGradient(0, Y + 100, 0, Y + 128);
      sp.addColorStop(0, '#323f4a');
      sp.addColorStop(0.5, '#1e2730');
      sp.addColorStop(1, '#3b4854');
      g.fillStyle = sp;
      g.fillRect(0, Y + 100, size, 28);
      go.fillStyle = 'rgb(255, 62, 190)';
      go.fillRect(0, Y + 100, size, 28);
      // Aluminum transom strip
      g.fillStyle = '#aeb7be';
      g.fillRect(0, Y + 98, size, 4);
      go.fillStyle = 'rgb(255, 84, 212)';
      go.fillRect(0, Y + 98, size, 4);
      gb.fillStyle = '#e0e0e0';
      gb.fillRect(0, Y + 98, size, 4);
    } else {
      const band = g.createLinearGradient(0, Y + 112, 0, Y + 128);
      band.addColorStop(0, 'rgba(30,24,18,0)');
      band.addColorStop(0.65, 'rgba(30,24,18,0.16)');
      band.addColorStop(1, 'rgba(20,16,12,0.28)');
      g.fillStyle = band;
      g.fillRect(0, Y + 112, size, 16);
      g.fillStyle = 'rgba(255,252,245,0.22)';
      g.fillRect(0, Y, size, 3);
    }
  }

  // Draw 4x4 varied windows
  const curtainColors = ['#d8cbb2', '#b8a98e', '#e7e2d6', '#7b8c8a', '#9c624d', '#cfc7b8'];
  const warmLights = ['#ffcf87', '#ffdca8', '#ffb963', '#fff0d1', '#ffe3b3', '#d7e8ff'];

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const X = col * 128;
      const Y = row * 128;

      if (style === 'glass_curtain') {
        const wx = X + 5;
        const wy = Y + 4;
        const ww = 118;
        const wh = 92;

        // Subtle cool sky reflection gradient with slight per-pane variation
        const tint = (rand() - 0.5) * 18;
        const kg = g.createLinearGradient(wx, wy, wx + ww * 0.65, wy + wh);
        kg.addColorStop(0, `rgb(${112 + tint}, ${148 + tint}, ${172 + tint})`);
        kg.addColorStop(0.42, `rgb(${56 + tint * 0.7}, ${86 + tint * 0.7}, ${112 + tint * 0.7})`);
        kg.addColorStop(1, `rgb(${24 + tint * 0.4}, ${38 + tint * 0.4}, ${52 + tint * 0.4})`);
        g.fillStyle = kg;
        g.fillRect(wx, wy, ww, wh);

        // Highly reflective smooth glass (low roughness, high metalness for sky IBL)
        go.fillStyle = 'rgb(255, 24, 208)';
        go.fillRect(wx, wy, ww, wh);
        gb.fillStyle = '#303030';
        gb.fillRect(wx, wy, ww, wh);

        // Subtle interior ceiling band & office blinds
        g.fillStyle = 'rgba(210, 224, 236, 0.14)';
        g.fillRect(wx + 2, wy + 8, ww - 4, 14);
        if (rand() < 0.45) {
          const drop = 16 + rand() * 52;
          g.fillStyle = 'rgba(205, 210, 214, 0.28)';
          for (let by = wy + 4; by < wy + drop; by += 6) {
            g.fillRect(wx + 2, by, ww - 4, 3);
          }
        }

        // Crisp vertical aluminum mullion
        g.fillStyle = '#9aa4ad';
        g.fillRect(X, Y, 5, 128);
        g.fillRect(X + 62, wy, 4, wh);
        go.fillStyle = 'rgb(255, 86, 215)';
        go.fillRect(X, Y, 5, 128);
        go.fillRect(X + 62, wy, 4, wh);
        gb.fillStyle = '#dedede';
        gb.fillRect(X, Y, 5, 128);
        gb.fillRect(X + 62, wy, 4, wh);

        // Office night glow (~52% lit)
        if (rand() < 0.52) {
          const lc = warmLights[Math.floor(rand() * warmLights.length)];
          const eg = ge.createLinearGradient(0, wy, 0, wy + wh);
          eg.addColorStop(0, lc);
          eg.addColorStop(0.55, lc);
          eg.addColorStop(1, '#3b2b18');
          ge.fillStyle = eg;
          ge.fillRect(wx + 3, wy + 4, 56, wh - 10);
          if (rand() < 0.78) {
            ge.fillRect(wx + 64, wy + 4, 51, wh - 10);
          }
          // Dark blind/desk silhouette lines
          ge.fillStyle = 'rgba(0,0,0,0.45)';
          ge.fillRect(wx, wy + wh - 18, ww, 18);
        }
        continue;
      }

      // Masonry / residential / ruko / Paris window proportions
      const isParis = style === 'limestone_paris';
      const isCairo = style === 'sandstone_cairo';
      const isTokyo = style === 'concrete_tokyo';
      const ww = isTokyo ? 86 : isParis ? 64 : isCairo ? 58 : 74;
      const wh = isParis ? 90 : isCairo ? 72 : 76;
      const wx = X + Math.floor((128 - ww) / 2);
      const wy = Y + (isParis ? 16 : 22);

      // Deep recessed ambient occlusion shadow inside wall opening
      g.fillStyle = 'rgba(18, 15, 12, 0.52)';
      g.fillRect(wx - 4, wy - 5, ww + 8, wh + 9);
      gb.fillStyle = '#202020';
      gb.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

      // Stone/painted outer frame casing
      g.fillStyle =
        style === 'brick_terracotta'
          ? '#d9d1c3'
          : style === 'sandstone_cairo'
          ? '#ead8b8'
          : '#ede8de';
      g.fillRect(wx - 5, wy - 5, ww + 10, 5);
      g.fillRect(wx - 4, wy, 4, wh);
      g.fillRect(wx + ww, wy, 4, wh);

      // Dark inner sash frame
      g.fillStyle = isParis ? '#f0ece2' : '#2a2e33';
      g.fillRect(wx, wy, ww, wh);
      go.fillStyle = 'rgb(255, 110, 110)';
      go.fillRect(wx, wy, ww, wh);

      // Window glass pane
      const gx = wx + 4;
      const gy = wy + 4;
      const gw = ww - 8;
      const gh = wh - 8;

      const skyRef = g.createLinearGradient(gx, gy, gx + gw * 0.7, gy + gh);
      skyRef.addColorStop(0, '#9cb9cf');
      skyRef.addColorStop(0.45, '#3b5469');
      skyRef.addColorStop(1, '#141e27');
      g.fillStyle = skyRef;
      g.fillRect(gx, gy, gw, gh);
      go.fillStyle = 'rgb(255, 28, 195)';
      go.fillRect(gx, gy, gw, gh);

      // Subtle diagonal soft sheen
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.beginPath();
      g.moveTo(gx, gy);
      g.lineTo(gx + gw * 0.55, gy);
      g.lineTo(gx, gy + gh * 0.6);
      g.closePath();
      g.fill();

      // Top soffit shadow cast over upper glass
      const topSh = g.createLinearGradient(0, gy, 0, gy + 14);
      topSh.addColorStop(0, 'rgba(0,0,0,0.55)');
      topSh.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = topSh;
      g.fillRect(gx, gy, gw, 14);

      // Interior curtain or venetian blind variation
      const curtainRoll = rand();
      if (curtainRoll < 0.36) {
        g.fillStyle = curtainColors[Math.floor(rand() * curtainColors.length)] + 'b8';
        const cw = gw * (0.28 + rand() * 0.38);
        g.fillRect(rand() < 0.5 ? gx : gx + gw - cw, gy, cw, gh);
        go.fillStyle = 'rgb(255, 68, 120)';
        go.fillRect(gx, gy, cw * 0.8, gh);
      } else if (curtainRoll < 0.58) {
        g.fillStyle = 'rgba(222,216,204,0.65)';
        const bh = gh * (0.25 + rand() * 0.55);
        for (let by = gy; by < gy + bh; by += 6) {
          g.fillRect(gx, by, gw, 3.5);
        }
      }

      // Mullion & transom bars
      g.fillStyle = isParis ? '#f2eee4' : '#3a3f45';
      g.fillRect(gx + gw / 2 - 2, gy, 4, gh);
      g.fillRect(gx, gy + (isParis ? 24 : 20), gw, 3);
      if (isParis) {
        g.fillRect(gx, gy + 52, gw, 2.5);
        // Classic wrought-iron Juliette rail across bottom of tall Paris window
        g.fillStyle = '#1d2126';
        g.fillRect(wx - 4, wy + wh - 24, ww + 8, 3);
        g.fillRect(wx - 4, wy + wh - 3, ww + 8, 3);
        for (let rx = wx - 1; rx <= wx + ww + 2; rx += 7) {
          g.fillRect(rx, wy + wh - 24, 2, 22);
        }
      }

      // Projecting window sill & subtle shadow beneath
      g.fillStyle = '#c9c1b2';
      g.fillRect(wx - 8, wy + wh, ww + 16, 6);
      gb.fillStyle = '#e5e5e5';
      gb.fillRect(wx - 8, wy + wh, ww + 16, 6);
      const sillSh = g.createLinearGradient(0, wy + wh + 6, 0, wy + wh + 18);
      sillSh.addColorStop(0, 'rgba(25,20,14,0.34)');
      sillSh.addColorStop(1, 'rgba(25,20,14,0)');
      g.fillStyle = sillSh;
      g.fillRect(wx - 6, wy + wh + 6, ww + 12, 12);

      // Gentle rain-drip streak beneath sill corners (realistic organic weathering, not pixel blocks)
      for (const sx of [wx - 4, wx + ww + 1]) {
        if (rand() < 0.55) {
          const dripLen = 10 + rand() * 18;
          const dg = g.createLinearGradient(0, wy + wh + 6, 0, wy + wh + 6 + dripLen);
          dg.addColorStop(0, 'rgba(54,44,34,0.28)');
          dg.addColorStop(1, 'rgba(54,44,34,0)');
          g.fillStyle = dg;
          g.fillRect(sx, wy + wh + 6, 4 + rand() * 5, dripLen);
        }
      }

      // Warm lit interior for dusk/night (~42% lit)
      if (rand() < 0.42) {
        const lc = warmLights[Math.floor(rand() * warmLights.length)];
        const eg = ge.createRadialGradient(
          gx + gw * 0.5,
          gy + gh * 0.3,
          2,
          gx + gw * 0.5,
          gy + gh * 0.5,
          Math.max(gw, gh) * 0.85,
        );
        eg.addColorStop(0, lc);
        eg.addColorStop(0.65, lc);
        eg.addColorStop(1, '#4a2f14');
        ge.fillStyle = eg;
        ge.fillRect(gx, gy, gw, gh);
        // Darken mullions in emissive map
        ge.fillStyle = '#000000';
        ge.fillRect(gx + gw / 2 - 2, gy, 4, gh);
        ge.fillRect(gx, gy + (isParis ? 24 : 20), gw, 3);
      }
    }
  }

  return {
    map: toTexture(cCol, aniso, true, true),
    ormMap: toTexture(cOrm, aniso, false, true),
    bumpMap: toTexture(cBmp, aniso, false, true),
    emissiveMap: toTexture(cEm, aniso, true, true),
  };
}

export function makeStorefrontPbr(aniso: number): {
  map: THREE.CanvasTexture;
  ormMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 160;
  const rand = mulberry32(777);
  const [cCol, g] = makeCanvas(w, h);
  const [cOrm, go] = makeCanvas(w, h);
  const [cEm, ge] = makeCanvas(w, h);

  // Dark stone/concrete ground-floor plinth
  g.fillStyle = '#403d39';
  g.fillRect(0, 0, w, h);
  go.fillStyle = 'rgb(255, 225, 0)';
  go.fillRect(0, 0, w, h);
  ge.fillStyle = '#000000';
  ge.fillRect(0, 0, w, h);

  const interiors = [
    { top: '#5a3e28', bot: '#261a11', light: '#ffcf86', shelf: '#7a5234', closed: false },
    { top: '#4b555c', bot: '#1e252b', light: '#ffe8c2', shelf: '#6b7780', closed: false },
    { top: '#5e432c', bot: '#291c12', light: '#ffc570', shelf: '#875c36', closed: false },
    { top: '#43534d', bot: '#1a2420', light: '#e8f4ec', shelf: '#5a6e66', closed: false },
  ];

  for (let i = 0; i < 4; i++) {
    const X = i * 128;
    const spec = interiors[i];
    const gx = X + 8;
    const gy = 14;
    const gw = 112;
    const gh = 114;

    // Warm lit shop interior backing
    const ig = g.createLinearGradient(0, gy, 0, gy + gh);
    ig.addColorStop(0, spec.top);
    ig.addColorStop(1, spec.bot);
    g.fillStyle = ig;
    g.fillRect(gx, gy, gw, gh);

    // Shelves / merchandise silhouettes
    for (let sy = gy + 36; sy < gy + gh - 20; sy += 22) {
      g.fillStyle = spec.shelf;
      g.fillRect(gx + 6, sy, gw - 12, 5);
      for (let bx = gx + 10; bx < gx + gw - 14; bx += 11) {
        g.fillStyle = `rgba(${160 + Math.floor(rand() * 80)}, ${120 + Math.floor(rand() * 70)}, ${90 + Math.floor(rand() * 60)}, 0.72)`;
        g.fillRect(bx, sy - 9, 7, 9);
      }
    }

    // Glowing pendant lights near ceiling
    for (const px of [gx + 28, gx + 60, gx + 92]) {
      g.fillStyle = '#fff5dc';
      g.beginPath();
      g.arc(px, gy + 16, 4.5, 0, Math.PI * 2);
      g.fill();
    }

    // Counter at bottom
    g.fillStyle = '#2d241d';
    g.fillRect(gx, gy + gh - 26, gw, 26);

    // Soft glass reflection sweep
    const rg = g.createLinearGradient(gx, gy, gx + gw, gy + gh);
    rg.addColorStop(0, 'rgba(195, 220, 240, 0.34)');
    rg.addColorStop(0.5, 'rgba(130, 165, 195, 0.14)');
    rg.addColorStop(1, 'rgba(30, 45, 60, 0.28)');
    g.fillStyle = rg;
    g.fillRect(gx, gy, gw, gh);

    // Shiny storefront glass
    go.fillStyle = 'rgb(255, 22, 185)';
    go.fillRect(gx, gy, gw, gh);

    // Glass door & aluminum framing
    g.fillStyle = '#23262a';
    g.fillRect(gx + 40, gy, 4, gh);
    g.fillRect(gx + 76, gy, 4, gh);
    g.fillStyle = '#c8cfd6';
    g.fillRect(gx + 71, gy + 58, 2.5, 18);

    // Emissive warm interior glow for dusk/night
    const eg = ge.createLinearGradient(0, gy, 0, gy + gh);
    eg.addColorStop(0, spec.light);
    eg.addColorStop(0.6, spec.light);
    eg.addColorStop(1, '#3b2510');
    ge.fillStyle = eg;
    ge.fillRect(gx + 2, gy + 2, gw - 4, gh - 4);
    ge.fillStyle = '#000000';
    ge.fillRect(gx + 40, gy, 4, gh);
    ge.fillRect(gx + 76, gy, 4, gh);
    ge.fillRect(gx, gy + gh - 24, gw, 24);
  }

  // Lower stone kickplate with grime near sidewalk
  g.fillStyle = '#33302c';
  g.fillRect(0, 128, w, 32);
  speckle(g, w, 32, 800, 0.15, rand, 1.8);

  return {
    map: toTexture(cCol, aniso, true, true),
    ormMap: toTexture(cOrm, aniso, false, true),
    emissiveMap: toTexture(cEm, aniso, true, true),
  };
}

export function makeRoadTextures(aniso: number): {
  segmentMap: THREE.CanvasTexture;
  intersectionMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughMap: THREE.CanvasTexture;
} {
  const size = 512;
  const rand = mulberry32(888);

  const buildBase = (withMarkings: boolean) => {
    const [c, g] = makeCanvas(size, size);
    const [cb, gb] = makeCanvas(size, size);
    const [cr, gr] = makeCanvas(size, size);

    g.fillStyle = '#323438';
    g.fillRect(0, 0, size, size);
    gb.fillStyle = '#808080';
    gb.fillRect(0, 0, size, size);
    gr.fillStyle = 'rgb(255, 224, 0)';
    gr.fillRect(0, 0, size, size);

    // Subtle aggregate asphalt texture
    for (let i = 0; i < 24000; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const v = 38 + Math.floor(rand() * 34);
      g.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
      g.fillRect(x, y, 1.6, 1.6);
      if (i % 2 === 0) {
        const bv = 80 + Math.floor(rand() * 110);
        gb.fillStyle = `rgb(${bv},${bv},${bv})`;
        gb.fillRect(x, y, 1.6, 1.6);
      }
    }

    // Broad soft weathering blotches
    for (let i = 0; i < 48; i++) {
      g.fillStyle =
        rand() < 0.5
          ? `rgba(255,255,255,${(rand() * 0.032).toFixed(3)})`
          : `rgba(10,12,15,${(rand() * 0.055).toFixed(3)})`;
      g.beginPath();
      g.ellipse(rand() * size, rand() * size, 24 + rand() * 70, 14 + rand() * 44, rand() * 3, 0, Math.PI * 2);
      g.fill();
    }

    // Occasional subtle darker tar hairline crack
    g.strokeStyle = 'rgba(18,19,22,0.52)';
    g.lineWidth = 1.4;
    for (let i = 0; i < 7; i++) {
      let x = rand() * size;
      let y = rand() * size;
      g.beginPath();
      g.moveTo(x, y);
      for (let s = 0; s < 10; s++) {
        x += (rand() - 0.5) * 34;
        y += (rand() - 0.5) * 34;
        g.lineTo(x, y);
      }
      g.stroke();
    }

    if (withMarkings) {
      // Road runs along U (X) axis in segment texture; V (Y) is road width (10 m)
      // Subtle slightly darker & smoother tire wheel tracks in both lanes
      const trackYs = [110, 168, 344, 402];
      for (const ty of trackYs) {
        const tg = g.createLinearGradient(0, ty - 26, 0, ty + 26);
        tg.addColorStop(0, 'rgba(16,17,19,0)');
        tg.addColorStop(0.5, 'rgba(16,17,19,0.22)');
        tg.addColorStop(1, 'rgba(16,17,19,0)');
        g.fillStyle = tg;
        g.fillRect(0, ty - 26, size, 52);

        const rg = gr.createLinearGradient(0, ty - 24, 0, ty + 24);
        rg.addColorStop(0, 'rgba(255,172,0,0)');
        rg.addColorStop(0.5, 'rgba(255,172,0,0.45)');
        rg.addColorStop(1, 'rgba(255,172,0,0)');
        gr.fillStyle = rg;
        gr.fillRect(0, ty - 24, size, 48);
      }

      // Slightly darker gutter shading along curbs
      const topG = g.createLinearGradient(0, 0, 0, 34);
      topG.addColorStop(0, 'rgba(12,13,15,0.42)');
      topG.addColorStop(1, 'rgba(12,13,15,0)');
      g.fillStyle = topG;
      g.fillRect(0, 0, size, 34);

      const botG = g.createLinearGradient(0, size - 34, 0, size);
      botG.addColorStop(0, 'rgba(12,13,15,0)');
      botG.addColorStop(1, 'rgba(12,13,15,0.42)');
      g.fillStyle = botG;
      g.fillRect(0, size - 34, size, 34);

      // Subtle weathered solid white edge/shoulder lines
      g.fillStyle = 'rgba(222, 218, 206, 0.72)';
      g.fillRect(0, 26, size, 6);
      g.fillRect(0, size - 32, size, 6);

      // Warm amber-white dashed centerline (4 dashes per segment repeat)
      g.fillStyle = 'rgba(232, 198, 102, 0.88)';
      for (let x = 22; x < size; x += 128) {
        g.fillRect(x, size / 2 - 5, 68, 10);
      }
      // Subtle tire-wear scuffs over paint
      speckle(g, size, 24, 300, 0.16, rand, 1.8);
    }

    return { c, cb, cr };
  };

  const seg = buildBase(true);
  const inter = buildBase(false);

  const segmentMap = toTexture(seg.c, aniso, true, false);
  segmentMap.wrapS = THREE.ClampToEdgeWrapping;
  segmentMap.wrapT = THREE.ClampToEdgeWrapping;
  const intersectionMap = toTexture(inter.c, aniso, true, false);

  return {
    segmentMap,
    intersectionMap,
    bumpMap: toTexture(seg.cb, aniso, false, true),
    roughMap: toTexture(seg.cr, aniso, false, true),
  };
}

export function makeSidewalkTextures(aniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const rand = mulberry32(909);
  const [c, g] = makeCanvas(size, size);
  const [cb, gb] = makeCanvas(size, size);

  g.fillStyle = '#9f998d';
  g.fillRect(0, 0, size, size);
  gb.fillStyle = '#9a9a9a';
  gb.fillRect(0, 0, size, size);

  // Staggered stone / conblock paving slabs
  const rows = 8;
  const cols = 4;
  const th = size / rows;
  const tw = size / cols;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 === 0 ? 0 : tw / 2;
    for (let k = -1; k <= cols; k++) {
      const x = k * tw + off;
      const y = r * th;
      const d = Math.floor((rand() - 0.5) * 18);
      g.fillStyle = `rgb(${164 + d}, ${158 + d}, ${146 + d})`;
      g.fillRect(x + 2, y + 2, tw - 4, th - 4);
      const bv = 152 + Math.floor(rand() * 28);
      gb.fillStyle = `rgb(${bv},${bv},${bv})`;
      gb.fillRect(x + 2, y + 2, tw - 4, th - 4);
    }
  }
  speckle(g, size, size, 3600, 0.12, rand, 1.8);
  // Darkened mortar lines
  g.strokeStyle = 'rgba(68, 63, 55, 0.58)';
  g.lineWidth = 2;
  gb.strokeStyle = '#383838';
  gb.lineWidth = 2.5;
  for (let r = 0; r < rows; r++) {
    const y = r * th;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(size, y);
    g.stroke();
    gb.beginPath();
    gb.moveTo(0, y);
    gb.lineTo(size, y);
    gb.stroke();
    const off = r % 2 === 0 ? 0 : tw / 2;
    for (let k = 0; k <= cols; k++) {
      const x = (k * tw + off) % size;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, y + th);
      g.stroke();
      gb.beginPath();
      gb.moveTo(x, y);
      gb.lineTo(x, y + th);
      gb.stroke();
    }
  }

  const map = toTexture(c, aniso, true, true);
  map.repeat.set(16, 16);
  const bumpMap = toTexture(cb, aniso, false, true);
  bumpMap.repeat.set(16, 16);
  return { map, bumpMap };
}

export function makeRoofTileTextures(
  aniso: number,
  palette: 'terracotta' | 'slate',
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(palette === 'terracotta' ? 314 : 628);
  const [c, g] = makeCanvas(size, size);
  const [cb, gb] = makeCanvas(size, size);

  const isTerra = palette === 'terracotta';
  g.fillStyle = isTerra ? '#8d3f2b' : '#3d454f';
  g.fillRect(0, 0, size, size);
  gb.fillStyle = '#808080';
  gb.fillRect(0, 0, size, size);

  const rows = 10;
  const cols = isTerra ? 10 : 8;
  const rh = size / rows;
  const cw = size / cols;

  for (let r = 0; r < rows; r++) {
    const off = isTerra ? 0 : (r % 2) * (cw / 2);
    for (let k = -1; k <= cols; k++) {
      const x = k * cw + off;
      const y = r * rh;
      const v = Math.floor((rand() - 0.5) * 28);
      if (isTerra) {
        const tg = g.createLinearGradient(x, y, x + cw, y);
        tg.addColorStop(0, `rgb(${112 + v},${48 + v * 0.4},${32 + v * 0.3})`);
        tg.addColorStop(0.45, `rgb(${178 + v},${84 + v * 0.5},${56 + v * 0.35})`);
        tg.addColorStop(1, `rgb(${102 + v},${42 + v * 0.4},${28 + v * 0.3})`);
        g.fillStyle = tg;
      } else {
        const sv = 62 + v * 0.6;
        g.fillStyle = `rgb(${sv},${sv + 7},${sv + 14})`;
      }
      g.fillRect(x, y, cw, rh);

      // Overlap shadow at bottom of tile course
      const sh = g.createLinearGradient(0, y + rh - 7, 0, y + rh);
      sh.addColorStop(0, 'rgba(0,0,0,0)');
      sh.addColorStop(1, 'rgba(0,0,0,0.48)');
      g.fillStyle = sh;
      g.fillRect(x, y + rh - 7, cw, 7);

      // Bump curve
      const bg = gb.createLinearGradient(x, y, x + cw, y);
      bg.addColorStop(0, '#444444');
      bg.addColorStop(0.5, '#e8e8e8');
      bg.addColorStop(1, '#444444');
      gb.fillStyle = isTerra ? bg : '#b8b8b8';
      gb.fillRect(x, y, cw, rh - 2);
      gb.fillStyle = '#242424';
      gb.fillRect(x, y + rh - 2, cw, 2);
    }
  }
  speckle(g, size, size, 2400, 0.14, rand, 2);

  const map = toTexture(c, aniso, true, true);
  map.repeat.set(5, 3);
  const bumpMap = toTexture(cb, aniso, false, true);
  bumpMap.repeat.set(5, 3);
  return { map, bumpMap };
}

export function makeFlatRoofTexture(aniso: number): THREE.CanvasTexture {
  const size = 256;
  const rand = mulberry32(415);
  const [c, g] = makeCanvas(size, size);
  g.fillStyle = '#6c6a64';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 60; i++) {
    g.fillStyle =
      rand() < 0.5
        ? `rgba(255,255,255,${(rand() * 0.08).toFixed(3)})`
        : `rgba(20,20,18,${(rand() * 0.14).toFixed(3)})`;
    g.beginPath();
    g.ellipse(rand() * size, rand() * size, 12 + rand() * 38, 12 + rand() * 38, 0, 0, Math.PI * 2);
    g.fill();
  }
  speckle(g, size, size, 5000, 0.16, rand, 2);
  g.strokeStyle = 'rgba(40,40,38,0.35)';
  g.lineWidth = 2;
  g.strokeRect(4, 4, size - 8, size - 8);
  const t = toTexture(c, aniso, true, true);
  t.repeat.set(2, 2);
  return t;
}

export function makeBarkTextures(aniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [c, g] = makeCanvas(128, 256);
  const [cb, gb] = makeCanvas(128, 256);
  const rand = mulberry32(512);
  g.fillStyle = '#5c4836';
  g.fillRect(0, 0, 128, 256);
  gb.fillStyle = '#808080';
  gb.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 380; i++) {
    const x = rand() * 128;
    const y = rand() * 256;
    const w = 1 + rand() * 3.5;
    const h = 10 + rand() * 34;
    const dark = rand() < 0.58;
    g.fillStyle = dark ? 'rgba(34,24,16,0.48)' : 'rgba(146,124,102,0.35)';
    g.fillRect(x, y, w, h);
    gb.fillStyle = dark ? 'rgba(30,30,30,0.55)' : 'rgba(215,215,215,0.45)';
    gb.fillRect(x, y, w, h);
  }
  const map = toTexture(c, aniso, true, true);
  map.repeat.set(2, 2);
  const bumpMap = toTexture(cb, aniso, false, true);
  bumpMap.repeat.set(2, 2);
  return { map, bumpMap };
}

export function makePalmBarkTexture(aniso: number): THREE.CanvasTexture {
  const [c, g] = makeCanvas(128, 256);
  const rand = mulberry32(513);
  g.fillStyle = '#7c6b58';
  g.fillRect(0, 0, 128, 256);
  for (let y = 0; y < 256; y += 10) {
    g.fillStyle = 'rgba(46,38,30,0.45)';
    g.fillRect(0, y, 128, 3);
    g.fillStyle = 'rgba(182,168,148,0.28)';
    g.fillRect(0, y + 3, 128, 2);
  }
  speckle(g, 128, 256, 1200, 0.12, rand, 1.8);
  const t = toTexture(c, aniso, true, true);
  t.repeat.set(1, 3);
  return t;
}

export function makeLeafSprigTexture(aniso: number): THREE.CanvasTexture {
  const size = 256;
  const rand = mulberry32(616);
  const [c, g] = makeCanvas(size, size);
  g.clearRect(0, 0, size, size);

  // Subtle interior twigs
  g.strokeStyle = 'rgba(66,48,32,0.75)';
  g.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    g.beginPath();
    g.moveTo(128, 128);
    g.lineTo(128 + Math.cos(a) * 86, 128 + Math.sin(a) * 86);
    g.stroke();
  }

  // Lush overlapping botanical leaves with pointed tips and midrib veins
  for (let i = 0; i < 92; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * 96;
    const lx = 128 + Math.cos(angle) * dist;
    const ly = 128 + Math.sin(angle) * dist;
    const rot = angle + (rand() - 0.5) * 1.4;
    const len = 18 + rand() * 14;
    const wid = 8 + rand() * 6;
    const hue = 84 + rand() * 28;
    const sat = 34 + rand() * 22;
    const light = 22 + (dist / 96) * 14 + rand() * 12;

    g.save();
    g.translate(lx, ly);
    g.rotate(rot);
    g.fillStyle = `hsl(${hue.toFixed(0)}, ${sat.toFixed(0)}%, ${light.toFixed(0)}%)`;
    g.beginPath();
    g.moveTo(-len * 0.6, 0);
    g.quadraticCurveTo(0, -wid, len * 0.7, 0);
    g.quadraticCurveTo(0, wid, -len * 0.6, 0);
    g.fill();

    // Subtle sunlit midrib vein
    g.strokeStyle = `hsla(${(hue + 8).toFixed(0)}, 42%, ${Math.min(72, light + 22).toFixed(0)}%, 0.45)`;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-len * 0.5, 0);
    g.lineTo(len * 0.55, 0);
    g.stroke();
    g.restore();
  }

  const t = toTexture(c, aniso, true, false);
  return t;
}

export function makePalmFrondTexture(aniso: number): THREE.CanvasTexture {
  const w = 512;
  const h = 192;
  const rand = mulberry32(717);
  const [c, g] = makeCanvas(w, h);
  g.clearRect(0, 0, w, h);

  const midY = h / 2;
  // Feathered pinnate leaflets along both sides of the rachis
  for (let x = 22; x < w - 12; x += 6.5) {
    const t = x / w;
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const len = env * 82 + 8;
    for (const side of [-1, 1]) {
      const hue = 86 + rand() * 20;
      const sat = 38 + rand() * 18;
      const light = 25 + t * 13 + rand() * 10;
      const sweep = 18 + t * 24 + (rand() - 0.5) * 6;
      const tipX = x + sweep;
      const tipY = midY + side * len;
      g.fillStyle = `hsl(${hue.toFixed(0)}, ${sat.toFixed(0)}%, ${light.toFixed(0)}%)`;
      g.beginPath();
      g.moveTo(x - 2, midY);
      g.quadraticCurveTo(x + sweep * 0.45, midY + side * len * 0.58 - 3.5, tipX, tipY);
      g.quadraticCurveTo(x + sweep * 0.45 + 4, midY + side * len * 0.52 + 2.5, x + 3, midY);
      g.closePath();
      g.fill();
    }
  }

  // Central woody-green rachis rib
  const rg = g.createLinearGradient(0, midY, w, midY);
  rg.addColorStop(0, '#5a6b30');
  rg.addColorStop(1, '#7a963e');
  g.strokeStyle = rg;
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(0, midY);
  g.lineTo(w - 8, midY);
  g.stroke();

  return toTexture(c, aniso, true, false);
}

export function makeSatelliteTerrainTexture(aniso: number): THREE.CanvasTexture {
  const size = 512;
  const rand = mulberry32(828);
  const [c, g] = makeCanvas(size, size);

  // Muted natural olive-earth base (no cartoonish neon greens!)
  g.fillStyle = '#4e5d3e';
  g.fillRect(0, 0, size, size);

  // Organic varied agricultural & woodland patches
  const patches = ['#5a6944', '#69744d', '#767a54', '#465638', '#6e6a4f', '#52613f', '#837b5c'];
  for (let y = 0; y < size; y += 24) {
    for (let x = 0; x < size; x += 24) {
      const pw = 24 + Math.floor(rand() * 2) * 24;
      g.fillStyle = patches[Math.floor(rand() * patches.length)];
      g.globalAlpha = 0.65;
      g.fillRect(x, y, pw, 24);
      g.globalAlpha = 1;
      g.strokeStyle = 'rgba(42,48,32,0.32)';
      g.lineWidth = 1;
      g.strokeRect(x, y, pw, 24);
    }
  }

  // Soft forest canopies
  for (let i = 0; i < 65; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    for (let k = 0; k < 35; k++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(48,66,36,0.55)' : 'rgba(62,82,46,0.48)';
      g.beginPath();
      g.arc(cx + (rand() - 0.5) * 64, cy + (rand() - 0.5) * 56, 3 + rand() * 7, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Subtle muted terracotta/gray distant settlement clusters
  for (let i = 0; i < 36; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    for (let k = 0; k < 28; k++) {
      g.fillStyle = rand() < 0.55 ? 'rgba(138,88,68,0.55)' : 'rgba(150,146,138,0.5)';
      g.fillRect(cx + (rand() - 0.5) * 54, cy + (rand() - 0.5) * 42, 4, 3);
    }
  }

  // Subtle gray regional roads
  g.fillStyle = 'rgba(92,90,86,0.55)';
  for (let p = 64; p < size; p += 128) {
    g.fillRect(p, 0, 2.5, size);
    g.fillRect(0, p + 24, size, 2.5);
  }

  // White sampling corner for ocean vertices (matches original UV sampling trick)
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 12, 12);

  const t = toTexture(c, aniso, true, true);
  t.flipY = false;
  return t;
}

export function makeSandTexture(aniso: number): THREE.CanvasTexture {
  const size = 256;
  const rand = mulberry32(939);
  const [c, g] = makeCanvas(size, size);
  g.fillStyle = '#e8dfc9';
  g.fillRect(0, 0, size, size);
  // Subtle wind ripples
  for (let y = 0; y < size; y += 8) {
    g.fillStyle = 'rgba(148,124,88,0.08)';
    g.beginPath();
    for (let x = 0; x <= size; x += 16) {
      const yy = y + Math.sin(x * 0.08 + y * 0.2) * 2.5;
      if (x === 0) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    g.lineTo(size, y + 5);
    g.lineTo(0, y + 5);
    g.closePath();
    g.fill();
  }
  speckle(g, size, size, 9500, 0.14, rand, 1.8);
  return toTexture(c, aniso, true, true);
}

export function makeContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [c, g] = makeCanvas(size, size);
  const rg = g.createRadialGradient(64, 64, 14, 64, 64, 62);
  rg.addColorStop(0, 'rgba(6, 8, 12, 0.68)');
  rg.addColorStop(0.55, 'rgba(6, 8, 12, 0.36)');
  rg.addColorStop(1, 'rgba(6, 8, 12, 0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, size, size);
  return toTexture(c, 1, false, false);
}

export function makeRectAoTexture(): THREE.CanvasTexture {
  const size = 128;
  const [c, g] = makeCanvas(size, size);
  g.clearRect(0, 0, size, size);
  g.shadowColor = 'rgba(8, 10, 14, 0.65)';
  g.shadowBlur = 18;
  g.fillStyle = 'rgba(8, 10, 14, 0.55)';
  g.fillRect(24, 24, 80, 80);
  return toTexture(c, 1, false, false);
}

export function makeLampGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [c, g] = makeCanvas(size, size);
  const rg = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  rg.addColorStop(0, 'rgba(255, 232, 178, 1)');
  rg.addColorStop(0.22, 'rgba(255, 198, 118, 0.55)');
  rg.addColorStop(0.6, 'rgba(255, 168, 78, 0.14)');
  rg.addColorStop(1, 'rgba(255, 168, 78, 0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, size, size);
  return toTexture(c, 1, true, false);
}

export function makeSignTexture(spec: CitySignSpec, aniso: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 96;
  const [c, g] = makeCanvas(w, h);
  const [ce, ge] = makeCanvas(w, h);

  g.fillStyle = spec.bg;
  g.fillRect(0, 0, w, h);
  // Subtle top sheen
  const sg = g.createLinearGradient(0, 0, 0, h);
  sg.addColorStop(0, 'rgba(255,255,255,0.12)');
  sg.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = sg;
  g.fillRect(0, 0, w, h);

  // Clean framing border & accent bar
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.lineWidth = 4;
  g.strokeRect(4, 4, w - 8, h - 8);
  g.fillStyle = spec.accent;
  g.fillRect(8, 8, 12, h - 16);
  g.fillRect(w - 20, 8, 12, h - 16);

  g.fillStyle = spec.fg;
  g.font = '700 40px "Plus Jakarta Sans", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(spec.text, w / 2, h / 2 + 2, w - 68);

  // Softly lit emissive version
  ge.fillStyle = '#080808';
  ge.fillRect(0, 0, w, h);
  ge.fillStyle = spec.accent;
  ge.globalAlpha = 0.5;
  ge.fillRect(8, 8, 12, h - 16);
  ge.fillRect(w - 20, 8, 12, h - 16);
  ge.globalAlpha = 0.92;
  ge.fillStyle = spec.fg;
  ge.font = '700 40px "Plus Jakarta Sans", system-ui, sans-serif';
  ge.textAlign = 'center';
  ge.textBaseline = 'middle';
  ge.fillText(spec.text, w / 2, h / 2 + 2, w - 68);

  return {
    map: toTexture(c, aniso, true, false),
    emissiveMap: toTexture(ce, aniso, true, false),
  };
}

export function makeKutaSignTexture(aniso: number): THREE.CanvasTexture {
  const [c, g] = makeCanvas(1024, 320);
  g.clearRect(0, 0, 1024, 320);
  g.textAlign = 'center';
  g.lineJoin = 'round';
  g.lineWidth = 16;
  g.strokeStyle = '#f7f4ec';
  g.font = '800 132px "Plus Jakarta Sans", system-ui, sans-serif';
  g.strokeText('KUTA BEACH', 512, 162);
  g.fillStyle = '#c81d25';
  g.fillText('KUTA BEACH', 512, 162);

  g.lineWidth = 11;
  g.strokeStyle = '#252b33';
  g.font = '700 72px "Plus Jakarta Sans", system-ui, sans-serif';
  g.strokeText('PARADISE', 675, 258);
  g.fillStyle = '#fff9ec';
  g.fillText('PARADISE', 675, 258);
  return toTexture(c, aniso, true, false);
}

export function makeCamoTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(128, 128);
  const rand = mulberry32(4242);
  g.fillStyle = '#9e9c8c';
  g.fillRect(0, 0, 128, 128);
  const cols = ['#4a4e3a', '#6e7056', '#33362a', '#8e846a'];
  for (let i = 0; i < 140; i++) {
    g.fillStyle = cols[i % cols.length];
    g.beginPath();
    g.ellipse(rand() * 128, rand() * 128, 4 + rand() * 12, 2 + rand() * 7, rand() * 3, 0, Math.PI * 2);
    g.fill();
  }
  return toTexture(c, 1, true, true);
}
