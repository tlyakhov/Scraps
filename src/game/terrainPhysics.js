import { WORLD_W, WORLD_H, WATER_Y } from './constants.js';

export function createSeededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function make1DNoise(rng, count) {
  const vals = new Float32Array(count + 2);
  for (let i = 0; i < vals.length; i++) vals[i] = rng() * 2 - 1;
  return (t) => {
    const x = Math.max(0, Math.min(count - 0.0001, t));
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return vals[i] * (1 - u) + vals[i + 1] * u;
  };
}

/**
 * Pure functional destructible terrain geometry & collision engine.
 * Holds the solidity bitmap, island silhouette math, solid destructible rock outcrops,
 * crater mask carving, ground queries, surface normals, and spawn-point selection.
 */
export class TerrainPhysics {
  constructor(seed) {
    this.seed = seed || Math.floor(Math.random() * 999999);
    this.width = WORLD_W;
    this.height = WORLD_H;
    this.solid = new Uint8Array(this.width * this.height);
    this.solidOutcrops = []; // Destructible solid boulders/crags baked directly into the solid mask!
    this.archetype = 'classic_hills';
    this._generateIslandMask();
  }

  _generateIslandMask() {
    const rng = createSeededRng(this.seed);
    const W = this.width;
    const H = this.height;

    const archetypes = ['classic_hills', 'twin_peaks', 'mesa_valley', 'archipelago'];
    this.archetype = archetypes[Math.floor(rng() * archetypes.length)];

    const n1 = make1DNoise(rng, 14);
    const n2 = make1DNoise(rng, 30);
    const n3 = make1DNoise(rng, 64);

    const surfaceY = new Float32Array(W);

    for (let x = 0; x < W; x++) {
      const u = x / W;
      const edgeLeft = Math.min(1, Math.max(0, (u - 0.05) / 0.095));
      const edgeRight = Math.min(1, Math.max(0, (0.95 - u) / 0.095));
      const islandMask =
        edgeLeft * edgeLeft * (3 - 2 * edgeLeft) *
        (edgeRight * edgeRight * (3 - 2 * edgeRight));

      let baseElevation = 0;
      if (this.archetype === 'classic_hills') {
        baseElevation =
          335 +
          Math.sin(u * Math.PI * 3.2 + 0.4) * 110 +
          n1(u * 12) * 130 +
          n2(u * 24) * 52 +
          n3(u * 54) * 16;
      } else if (this.archetype === 'twin_peaks') {
        const peak1 = Math.exp(-Math.pow((u - 0.25) / 0.13, 2)) * 390;
        const peak2 = Math.exp(-Math.pow((u - 0.75) / 0.13, 2)) * 390;
        const midBump = Math.exp(-Math.pow((u - 0.5) / 0.09, 2)) * 185;
        baseElevation =
          155 + peak1 + peak2 + midBump + n1(u * 12) * 78 + n2(u * 26) * 38 + n3(u * 56) * 14;
      } else if (this.archetype === 'mesa_valley') {
        const wave = Math.sin(u * Math.PI * 4 - 0.5);
        const plateau = Math.tanh(wave * 2.3) * 135;
        baseElevation =
          345 + plateau + n1(u * 10) * 95 + n2(u * 24) * 34 + n3(u * 54) * 12;
      } else {
        const cove1 = Math.exp(-Math.pow((u - 0.36) / 0.055, 2)) * 310;
        const cove2 = Math.exp(-Math.pow((u - 0.66) / 0.055, 2)) * 310;
        baseElevation =
          375 - cove1 - cove2 + n1(u * 12) * 115 + n2(u * 26) * 48 + n3(u * 54) * 15;
      }

      const elev = Math.max(-110, baseElevation * islandMask - (1 - islandMask) * 105);
      const y = Math.round(WATER_Y + 34 - elev);
      surfaceY[x] = Math.max(300, Math.min(H + 10, y));
    }

    this.solid.fill(0);
    for (let x = 0; x < W; x++) {
      const sy = Math.floor(surfaceY[x]);
      for (let y = Math.max(0, sy); y < H; y++) {
        this.solid[y * W + x] = 1;
      }
    }

    // Interior cutout cavern arches
    const archCount = 2 + Math.floor(rng() * 3);
    for (let a = 0; a < archCount; a++) {
      const ax = Math.floor(W * (0.16 + rng() * 0.68));
      const sy = surfaceY[ax];
      if (sy < WATER_Y - 220) {
        const ay = Math.floor(sy + 115 + rng() * 90);
        const rx = 64 + rng() * 58;
        const ry = 38 + rng() * 34;
        if (ay + ry < WATER_Y - 22) {
          this._carveEllipseMask(ax, ay, rx, ry, rng);
        }
      }
    }

    // Elevated floating island ledges
    const ledgeCount = 2 + Math.floor(rng() * 2);
    for (let l = 0; l < ledgeCount; l++) {
      const lx = Math.floor(W * (0.18 + l * 0.31 + (rng() - 0.5) * 0.1));
      const baseTop = surfaceY[lx];
      const ly = Math.max(290, Math.min(baseTop - 175, 420 + rng() * 110));
      const lw = 120 + rng() * 75;
      const lh = 30 + rng() * 16;
      for (let x = Math.max(50, Math.floor(lx - lw)); x < Math.min(W - 50, Math.ceil(lx + lw)); x++) {
        const nx = (x - lx) / lw;
        if (Math.abs(nx) > 1) continue;
        const topOff = Math.sin((nx + 1) * Math.PI * 1.5) * 7;
        const botThick = Math.sqrt(Math.max(0, 1 - nx * nx)) * lh * (0.85 + 0.25 * Math.cos(nx * 5));
        const y0 = Math.floor(ly + topOff);
        const y1 = Math.floor(ly + topOff + botThick);
        for (let y = y0; y <= y1; y++) {
          if (y >= 0 && y < H) this.solid[y * W + x] = 1;
        }
      }
    }

    // Solid destructible rock outcrops baked directly into the collision mask!
    // These protrude cleanly above ridges/ledges as tactical cover that blocks Scraps AND blows up!
    this.solidOutcrops = [];
    const placedOutcrops = [];
    for (let k = 0; k < 10; k++) {
      for (let tries = 0; tries < 24; tries++) {
        const cx = Math.floor(240 + rng() * (W - 480));
        if (placedOutcrops.some((px) => Math.abs(px - cx) < 165)) continue;
        const topY = this.findTopGroundY(cx);
        if (topY === null || topY > WATER_Y - 70 || topY < 290) continue;
        const yL = this.findTopGroundY(cx - 22);
        const yR = this.findTopGroundY(cx + 22);
        if (yL === null || yR === null || Math.abs(yL - yR) > 18) continue;

        const rx = 20 + rng() * 15;
        const ry = 16 + rng() * 12;
        const cy = topY - ry * 0.28;
        const variant = Math.floor(rng() * 3);
        const poly = this._makeRockPolygon(cx, cy, rx, ry, rng);
        this._fillPolygonSolid(poly);
        placedOutcrops.push(cx);
        this.solidOutcrops.push({ cx, cy, rx, ry, variant, poly });
        break;
      }
    }
  }

  _makeRockPolygon(cx, cy, rx, ry, rng) {
    const verts = 7;
    const pts = [];
    for (let i = 0; i < verts; i++) {
      const a = (i / verts) * Math.PI * 2;
      const jitter = 0.84 + rng() * 0.28;
      // Flatten base slightly so rock embeds solidly into terrain
      const yScale = Math.sin(a) > 0.2 ? 0.85 : 1.08;
      pts.push([
        cx + Math.cos(a) * rx * jitter,
        cy + Math.sin(a) * ry * jitter * yScale,
      ]);
    }
    return pts;
  }

  _fillPolygonSolid(poly) {
    const W = this.width;
    const H = this.height;
    let minX = W, maxX = 0, minY = H, maxY = 0;
    for (const [px, py] of poly) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const x0 = Math.max(0, Math.floor(minX));
    const x1 = Math.min(W - 1, Math.ceil(maxX));
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(H - 1, Math.ceil(maxY));

    const n = poly.length;
    for (let y = y0; y <= y1; y++) {
      const row = y * W;
      for (let x = x0; x <= x1; x++) {
        let inside = false;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const xi = poly[i][0], yi = poly[i][1];
          const xj = poly[j][0], yj = poly[j][1];
          const intersect = ((yi > y) !== (yj > y)) &&
            (x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi);
          if (intersect) inside = !inside;
        }
        if (inside) this.solid[row + x] = 1;
      }
    }
  }

  _carveEllipseMask(cx, cy, rx, ry, rng) {
    const W = this.width;
    const H = this.height;
    const phase = rng() * Math.PI * 2;
    const minX = Math.max(0, Math.floor(cx - rx * 1.2));
    const maxX = Math.min(W - 1, Math.ceil(cx + rx * 1.2));
    const minY = Math.max(0, Math.floor(cy - ry * 1.2));
    const maxY = Math.min(H - 1, Math.ceil(cy + ry * 1.2));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const ang = Math.atan2(dy, dx);
        const wobble = 1 + 0.08 * Math.sin(ang * 5 + phase) + 0.05 * Math.cos(ang * 9 - phase);
        if (dx * dx + dy * dy < wobble * wobble) {
          this.solid[y * W + x] = 0;
        }
      }
    }
  }

  carveCraterMask(cx, cy, radius) {
    const W = this.width;
    const H = this.height;
    const r = Math.max(8, radius);
    const steps = 28;
    const radii = [];
    for (let i = 0; i < steps; i++) {
      radii.push(r * (0.91 + Math.random() * 0.17));
    }

    const getRadiusAtAngle = (ang) => {
      const norm = ((ang + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
      const idx = norm * steps;
      const i0 = Math.floor(idx) % steps;
      const i1 = (i0 + 1) % steps;
      const f = idx - Math.floor(idx);
      return radii[i0] * (1 - f) + radii[i1] * f;
    };

    const maxR = Math.ceil(r * 1.12);
    const x0 = Math.max(0, Math.floor(cx - maxR));
    const x1 = Math.min(W - 1, Math.ceil(cx + maxR));
    const y0 = Math.max(0, Math.floor(cy - maxR));
    const y1 = Math.min(H - 1, Math.ceil(cy + maxR));

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * W;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dSq = dx * dx + dy * dy;
        if (dSq > maxR * maxR) continue;
        const rad = getRadiusAtAngle(Math.atan2(dy, dx));
        if (dSq <= rad * rad) {
          this.solid[row + x] = 0;
        }
      }
    }

    return { cx, cy, r, steps, radii };
  }

  isSolid(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return false;
    return this.solid[iy * this.width + ix] === 1;
  }

  findTopGroundY(x) {
    const ix = Math.max(0, Math.min(this.width - 1, Math.floor(x)));
    for (let y = 120; y < WATER_Y + 4; y++) {
      if (this.solid[y * this.width + ix]) return y;
    }
    return null;
  }

  findGroundNear(x, y, maxStepUp = 12, maxDropDown = 16) {
    const ix = Math.max(0, Math.min(this.width - 1, Math.floor(x)));
    const iy = Math.floor(y);
    if (this.isSolid(ix, iy)) {
      for (let dy = 1; dy <= maxStepUp; dy++) {
        if (!this.isSolid(ix, iy - dy)) return iy - dy + 1;
      }
      return null;
    } else {
      for (let dy = 1; dy <= maxDropDown; dy++) {
        if (this.isSolid(ix, iy + dy)) return iy + dy;
      }
      return null;
    }
  }

  getSurfaceNormal(x, y) {
    let nx = 0;
    let ny = 0;
    const rad = 5;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (dx === 0 && dy === 0) continue;
        if (this.isSolid(x + dx, y + dy)) {
          nx -= dx;
          ny -= dy;
        }
      }
    }
    const len = Math.hypot(nx, ny);
    if (len < 0.001) return { x: 0, y: -1 };
    return { x: nx / len, y: ny / len };
  }

  findSpawnPoints(count) {
    const candidates = [];
    const margin = 220;
    for (let x = margin; x < this.width - margin; x += 22) {
      const y = this.findTopGroundY(x);
      if (y === null || y > WATER_Y - 58 || y < 250) continue;
      const yL = this.findTopGroundY(x - 18);
      const yR = this.findTopGroundY(x + 18);
      if (yL === null || yR === null || Math.abs(yL - yR) > 14) continue;
      // Wide art-hull clearance check so even tall Giraffes & wide Capybaras never spawn clipped!
      let clearSpace = true;
      for (let h = 8; h <= 56; h += 8) {
        if (this.isSolid(x - 18, y - h) || this.isSolid(x, y - h) || this.isSolid(x + 18, y - h)) {
          clearSpace = false;
          break;
        }
      }
      if (clearSpace) candidates.push({ x, y: Math.min(y, yL, yR) });
    }

    const points = [];
    if (candidates.length < count) {
      for (let i = 0; i < count; i++) {
        const x = Math.floor(280 + ((this.width - 560) * i) / (count - 1));
        const y = this.findTopGroundY(x) || 680;
        points.push({ x, y });
      }
      return points;
    }

    const minX = candidates[0].x;
    const maxX = candidates[candidates.length - 1].x;
    const span = maxX - minX;
    for (let i = 0; i < count; i++) {
      const targetX = minX + (span * (i + 0.5)) / count;
      let best = candidates[0];
      let bestDist = Infinity;
      for (const c of candidates) {
        const d = Math.abs(c.x - targetX);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      points.push({ x: best.x, y: best.y });
    }
    return points;
  }
}
