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
 * 2D Marching-Squares / Voxel-Style Continuous Scalar-Field Terrain Engine.
 *
 * Stores a signed-distance density field on a uniform 2D grid (CELL = 8px):
 *   field > 0  => inside solid destructible terrain
 *   field < 0  => air
 *   field == 0 => exact smooth surface iso-contour
 *
 * - Bilinear interpolation powers sub-pixel accurate isSolid(x, y) & smooth normals
 * - Full 16-case Marching Squares (with saddle decider) extracts closed smooth contour loops
 * - Laplacian curve smoothing produces C1-continuous anti-aliased Bezier terrain silhouettes
 *   for islands, overhangs, caverns, solid rock outcrops, and dynamically blasted craters!
 */
export class TerrainPhysics {
  constructor(seed, terrainSpec = null) {
    this.seed = seed || Math.floor(Math.random() * 999999);
    this.terrainSpec = terrainSpec || { layout: 'random', craters: [] };
    this.layout = this.terrainSpec.layout || 'random';
    this.width = WORLD_W;
    this.height = WORLD_H;

    // 1-cell padded scalar field grid so every solid contour forms a 100% closed loop
    this.cellSize = 8;
    this.cols = Math.ceil(this.width / this.cellSize) + 3;
    this.rows = Math.ceil(this.height / this.cellSize) + 3;
    this.field = new Float32Array(this.cols * this.rows);
    this.initialField = null;

    this.solidOutcrops = [];
    this.archetype = 'classic_hills';
    this._generateScalarField();
  }

  _gridToWorldX(gx) {
    return (gx - 1) * this.cellSize;
  }

  _gridToWorldY(gy) {
    return (gy - 1) * this.cellSize;
  }

  _generateScalarField() {
    const rng = createSeededRng(this.seed);
    const W = this.width;
    const H = this.height;
    const cols = this.cols;
    const rows = this.rows;

    if (this.layout && this.layout !== 'random') {
      this._generatePresetLayout(this.layout, rng);
    } else {
      this._generateRandomIsland(rng);
    }

    // Ensure outer border ring stays strictly negative (air) so all contours close cleanly
    this._enforceBorderAir();

    // Snapshot original untouched terrain SDF so renderer distinguishes grass vs blasted craters!
    this.initialField = new Float32Array(this.field);

    // Replay any saved craters from a test case / match snapshot deterministically!
    if (Array.isArray(this.terrainSpec?.craters) && this.terrainSpec.craters.length > 0) {
      const craterRng = createSeededRng((this.seed ^ 0x51a7c3) >>> 0);
      for (const c of this.terrainSpec.craters) {
        if (Number.isFinite(c?.cx) && Number.isFinite(c?.cy)) {
          this.carveCraterMask(c.cx, c.cy, c.r || 44, craterRng);
        }
      }
      this._enforceBorderAir();
    }
  }

  _generatePresetLayout(layout, rng) {
    const W = this.width;
    const H = this.height;
    const cols = this.cols;
    const rows = this.rows;
    this.archetype = layout;
    this.solidOutcrops = [];
    this.field.fill(-64);

    const fillSurface = (evalY) => {
      for (let gy = 1; gy < rows - 1; gy++) {
        const wy = this._gridToWorldY(gy);
        const rowOff = gy * cols;
        for (let gx = 1; gx < cols - 1; gx++) {
          const wx = this._gridToWorldX(gx);
          const sy = evalY(wx);
          const dTop = wy - sy;
          const dBot = H - 2 - wy;
          this.field[rowOff + gx] = Math.max(-80, Math.min(80, Math.min(dTop, dBot)));
        }
      }
    };

    const smoothstep = (edge0, edge1, x) => {
      const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
      return t * t * (3 - 2 * t);
    };

    if (layout === 'flat_cliff') {
      // Crisp flat testing plateau (x: 680..2160 at y = 820) with sharp ocean cliffs at both ends!
      fillSurface((wx) => {
        const leftRise = smoothstep(580, 685, wx);
        const rightDrop = 1 - smoothstep(2155, 2260, wx);
        const mask = leftRise * rightDrop;
        return WATER_Y + 75 - mask * (WATER_Y + 75 - 820);
      });
    } else if (layout === 'steep_overhang') {
      // Climbable ramp (x: 780..1360), high mesa (1360..1760), cavern overhang, and lower shelf (1780..2260)
      fillSurface((wx) => {
        if (wx < 620 || wx > 2360) return WATER_Y + 70;
        const leftEdge = smoothstep(620, 740, wx);
        const rightEdge = 1 - smoothstep(2240, 2360, wx);
        let topY = 910;
        if (wx >= 840 && wx <= 1360) {
          const t = smoothstep(840, 1360, wx);
          topY = 910 - t * 250; // smooth steep slope up to 660
        } else if (wx > 1360 && wx <= 1780) {
          topY = 660;
        } else if (wx > 1780) {
          const t = smoothstep(1780, 1900, wx);
          topY = 660 + t * 220; // drops down to 880 shelf
        }
        const mask = leftEdge * rightEdge;
        return WATER_Y + 75 - mask * (WATER_Y + 75 - topY);
      });
      // Carve a pronounced overhang cavity under the right wall of the mesa!
      this._carveEllipseSdf(1760, 785, 165, 68, rng);
      // Add two solid destructible rock outcrops on the shelf & ramp foot
      const rockSpots = [
        { cx: 815, rx: 28, ry: 22 },
        { cx: 2070, rx: 30, ry: 24 },
      ];
      for (let i = 0; i < rockSpots.length; i++) {
        const rs = rockSpots[i];
        const topY = this.findTopGroundY(rs.cx);
        if (topY !== null) {
          const cy = topY - rs.ry * 0.22;
          const poly = this._makeRockPolygon(rs.cx, cy, rs.rx, rs.ry, rng);
          this._unionPolygonSdf(poly);
          this.solidOutcrops.push({ cx: rs.cx, cy, rx: rs.rx, ry: rs.ry, variant: i % 3, poly });
        }
      }
    } else if (layout === 'twin_towers') {
      // Two elevated flat-top cliffs separated by an open ocean chasm + low center rock pillar
      fillSurface((wx) => {
        const leftIsland = smoothstep(560, 670, wx) * (1 - smoothstep(1180, 1280, wx));
        const rightIsland = smoothstep(1600, 1700, wx) * (1 - smoothstep(2210, 2320, wx));
        const centerRock = Math.exp(-Math.pow((wx - 1440) / 82, 2)) * 0.52;
        const elev = Math.max(leftIsland, rightIsland, centerRock);
        return WATER_Y + 75 - elev * (WATER_Y + 75 - 735);
      });
    } else if (layout === 'arch_canyon') {
      // Grand central paper bridge with wide open archway + 2 symmetrical floating ledges!
      fillSurface((wx) => {
        const mask = smoothstep(580, 720, wx) * (1 - smoothstep(2160, 2300, wx));
        const gentleArch = Math.sin(Math.max(0, Math.min(1, (wx - 700) / 1480)) * Math.PI) * 52;
        const topY = 825 - gentleArch;
        return WATER_Y + 75 - mask * (WATER_Y + 75 - topY);
      });
      this._carveEllipseSdf(W * 0.5, 995, 295, 138, rng);
      this._unionFloatingLedgeSdf(1040, 565, 165, 38);
      this._unionFloatingLedgeSdf(1840, 565, 165, 38);
    }
  }

  _generateRandomIsland(rng) {
    const W = this.width;
    const H = this.height;
    const cols = this.cols;
    const rows = this.rows;

    const archetypes = ['classic_hills', 'twin_peaks', 'mesa_valley', 'archipelago'];
    this.archetype = archetypes[Math.floor(rng() * archetypes.length)];

    const n1 = make1DNoise(rng, 14);
    const n2 = make1DNoise(rng, 30);
    const n3 = make1DNoise(rng, 64);

    const evalSurfaceY = (wx) => {
      const u = Math.max(0, Math.min(1, wx / W));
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
      return Math.max(300, Math.min(H + 24, WATER_Y + 34 - elev));
    };

    // 1. Base island continuous signed distance
    this.field.fill(-64);
    for (let gy = 1; gy < rows - 1; gy++) {
      const wy = this._gridToWorldY(gy);
      const rowOff = gy * cols;
      for (let gx = 1; gx < cols - 1; gx++) {
        const wx = this._gridToWorldX(gx);
        const sy = evalSurfaceY(wx);
        // Positive below surfaceY, negative above; also taper smoothly at world bottom
        const dTop = wy - sy;
        const dBot = H - 2 - wy;
        this.field[rowOff + gx] = Math.max(-80, Math.min(80, Math.min(dTop, dBot)));
      }
    }

    // 2. Smooth interior cutout cavern arches
    const archCount = 2 + Math.floor(rng() * 3);
    for (let a = 0; a < archCount; a++) {
      const ax = Math.floor(W * (0.16 + rng() * 0.68));
      const sy = evalSurfaceY(ax);
      if (sy < WATER_Y - 220) {
        const ay = Math.floor(sy + 115 + rng() * 90);
        const rx = 64 + rng() * 58;
        const ry = 38 + rng() * 34;
        if (ay + ry < WATER_Y - 22) {
          this._carveEllipseSdf(ax, ay, rx, ry, rng);
        }
      }
    }

    // 3. Smooth elevated floating island ledges
    const ledgeCount = 2 + Math.floor(rng() * 2);
    for (let l = 0; l < ledgeCount; l++) {
      const lx = Math.floor(W * (0.18 + l * 0.31 + (rng() - 0.5) * 0.1));
      const baseTop = evalSurfaceY(lx);
      const ly = Math.max(290, Math.min(baseTop - 175, 420 + rng() * 110));
      const lw = 122 + rng() * 74;
      const lh = 32 + rng() * 16;
      this._unionFloatingLedgeSdf(lx, ly, lw, lh);
    }

    // 4. Solid destructible rock outcrops merged smoothly into the scalar field!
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

        const rx = 21 + rng() * 14;
        const ry = 17 + rng() * 11;
        const cy = topY - ry * 0.24;
        const variant = Math.floor(rng() * 3);
        const poly = this._makeRockPolygon(cx, cy, rx, ry, rng);
        this._unionPolygonSdf(poly);
        placedOutcrops.push(cx);
        this.solidOutcrops.push({ cx, cy, rx, ry, variant, poly });
        break;
      }
    }
  }

  _enforceBorderAir() {
    const cols = this.cols;
    const rows = this.rows;
    for (let gx = 0; gx < cols; gx++) {
      this.field[gx] = -32;
      this.field[(rows - 1) * cols + gx] = -32;
    }
    for (let gy = 0; gy < rows; gy++) {
      this.field[gy * cols] = -32;
      this.field[gy * cols + (cols - 1)] = -32;
    }
  }

  _carveEllipseSdf(cx, cy, rx, ry, rng) {
    const phase = rng() * Math.PI * 2;
    const avgR = (rx + ry) * 0.5;
    const pad = this.cellSize * 3;
    const gx0 = Math.max(1, Math.floor((cx - rx * 1.25 - pad) / this.cellSize) + 1);
    const gx1 = Math.min(this.cols - 2, Math.ceil((cx + rx * 1.25 + pad) / this.cellSize) + 1);
    const gy0 = Math.max(1, Math.floor((cy - ry * 1.25 - pad) / this.cellSize) + 1);
    const gy1 = Math.min(this.rows - 2, Math.ceil((cy + ry * 1.25 + pad) / this.cellSize) + 1);

    for (let gy = gy0; gy <= gy1; gy++) {
      const wy = this._gridToWorldY(gy);
      const rowOff = gy * this.cols;
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = this._gridToWorldX(gx);
        const dx = (wx - cx) / rx;
        const dy = (wy - cy) / ry;
        const ang = Math.atan2(dy, dx);
        const wobble = 1 + 0.08 * Math.sin(ang * 5 + phase) + 0.05 * Math.cos(ang * 9 - phase);
        const normDist = Math.hypot(dx, dy);
        const sdfOutsideHole = (normDist - wobble) * avgR;
        const idx = rowOff + gx;
        if (sdfOutsideHole < this.field[idx]) {
          this.field[idx] = Math.max(-80, sdfOutsideHole);
        }
      }
    }
  }

  _unionFloatingLedgeSdf(lx, ly, lw, lh) {
    const pad = this.cellSize * 3;
    const gx0 = Math.max(1, Math.floor((lx - lw - pad) / this.cellSize) + 1);
    const gx1 = Math.min(this.cols - 2, Math.ceil((lx + lw + pad) / this.cellSize) + 1);
    const gy0 = Math.max(1, Math.floor((ly - 22 - pad) / this.cellSize) + 1);
    const gy1 = Math.min(this.rows - 2, Math.ceil((ly + lh + 22 + pad) / this.cellSize) + 1);

    for (let gy = gy0; gy <= gy1; gy++) {
      const wy = this._gridToWorldY(gy);
      const rowOff = gy * this.cols;
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = this._gridToWorldX(gx);
        const nx = (wx - lx) / lw;
        const clampedNx = Math.max(-1, Math.min(1, nx));
        const topOff = Math.sin((clampedNx + 1) * Math.PI * 1.5) * 6.5;
        const botThick =
          Math.sqrt(Math.max(0, 1 - clampedNx * clampedNx)) *
          lh *
          (0.86 + 0.22 * Math.cos(clampedNx * 5));
        const y0 = ly + topOff;
        const y1 = y0 + botThick;

        let sdf;
        if (Math.abs(nx) <= 1) {
          sdf = Math.min(wy - y0, y1 - wy);
        } else {
          const ex = (Math.abs(nx) - 1) * lw;
          const ey = wy < y0 ? y0 - wy : wy > y1 ? wy - y1 : 0;
          sdf = -Math.hypot(ex, ey);
        }
        const idx = rowOff + gx;
        if (sdf > this.field[idx]) {
          this.field[idx] = Math.min(80, sdf);
        }
      }
    }
  }

  _makeRockPolygon(cx, cy, rx, ry, rng) {
    const verts = 7;
    const pts = [];
    for (let i = 0; i < verts; i++) {
      const a = (i / verts) * Math.PI * 2;
      const jitter = 0.85 + rng() * 0.26;
      const yScale = Math.sin(a) > 0.2 ? 0.86 : 1.06;
      pts.push([
        cx + Math.cos(a) * rx * jitter,
        cy + Math.sin(a) * ry * jitter * yScale,
      ]);
    }
    return pts;
  }

  _signedDistanceToPolygon(px, py, poly) {
    const n = poly.length;
    let minDistSq = Infinity;
    let inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = poly[j][0], ay = poly[j][1];
      const bx = poly[i][0], by = poly[i][1];
      if ((by > py) !== (ay > py) && px < ((ax - bx) * (py - by)) / (ay - by + 1e-9) + bx) {
        inside = !inside;
      }
      const abx = bx - ax, aby = by - ay;
      const lenSq = abx * abx + aby * aby + 1e-9;
      const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
      const dx = px - (ax + abx * t);
      const dy = py - (ay + aby * t);
      const dSq = dx * dx + dy * dy;
      if (dSq < minDistSq) minDistSq = dSq;
    }
    const d = Math.sqrt(minDistSq);
    return inside ? d : -d;
  }

  _unionPolygonSdf(poly) {
    let minX = this.width, maxX = 0, minY = this.height, maxY = 0;
    for (const [px, py] of poly) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const pad = this.cellSize * 2.5;
    const gx0 = Math.max(1, Math.floor((minX - pad) / this.cellSize) + 1);
    const gx1 = Math.min(this.cols - 2, Math.ceil((maxX + pad) / this.cellSize) + 1);
    const gy0 = Math.max(1, Math.floor((minY - pad) / this.cellSize) + 1);
    const gy1 = Math.min(this.rows - 2, Math.ceil((maxY + pad) / this.cellSize) + 1);

    for (let gy = gy0; gy <= gy1; gy++) {
      const wy = this._gridToWorldY(gy);
      const rowOff = gy * this.cols;
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = this._gridToWorldX(gx);
        const sdf = this._signedDistanceToPolygon(wx, wy, poly);
        const idx = rowOff + gx;
        if (sdf > this.field[idx]) {
          this.field[idx] = Math.min(80, sdf);
        }
      }
    }
  }

  /**
   * Smoothly carves an organic blast crater directly out of the 2D scalar field!
   */
  carveCraterMask(cx, cy, radius, rng = Math.random) {
    const r = Math.max(10, radius);
    const steps = 28;
    const radii = [];
    for (let i = 0; i < steps; i++) {
      radii.push(r * (0.92 + rng() * 0.16));
    }

    const getRadiusAtAngle = (ang) => {
      const norm = ((ang + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
      const idx = norm * steps;
      const i0 = Math.floor(idx) % steps;
      const i1 = (i0 + 1) % steps;
      const f = idx - Math.floor(idx);
      return radii[i0] * (1 - f) + radii[i1] * f;
    };

    const maxR = r * 1.2 + this.cellSize * 2.5;
    const gx0 = Math.max(1, Math.floor((cx - maxR) / this.cellSize) + 1);
    const gx1 = Math.min(this.cols - 2, Math.ceil((cx + maxR) / this.cellSize) + 1);
    const gy0 = Math.max(1, Math.floor((cy - maxR) / this.cellSize) + 1);
    const gy1 = Math.min(this.rows - 2, Math.ceil((cy + maxR) / this.cellSize) + 1);

    for (let gy = gy0; gy <= gy1; gy++) {
      const wy = this._gridToWorldY(gy);
      const dy = wy - cy;
      const rowOff = gy * this.cols;
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = this._gridToWorldX(gx);
        const dx = wx - cx;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) continue;
        const rad = getRadiusAtAngle(Math.atan2(dy, dx));
        const craterSdf = dist - rad; // negative inside blast crater, positive outside
        const idx = rowOff + gx;
        if (craterSdf < this.field[idx]) {
          this.field[idx] = Math.max(-80, craterSdf);
        }
      }
    }

    return { cx, cy, r, steps, radii };
  }

  /**
   * Bilinearly samples a scalar field grid at arbitrary floating-point world coordinates (x, y).
   */
  _sampleGrid(grid, x, y) {
    const fx = x / this.cellSize + 1;
    const fy = y / this.cellSize + 1;
    const gx = Math.floor(fx);
    const gy = Math.floor(fy);
    if (gx < 0 || gy < 0 || gx >= this.cols - 1 || gy >= this.rows - 1) return -64;
    const tx = fx - gx;
    const ty = fy - gy;
    const i00 = gy * this.cols + gx;
    const v00 = grid[i00];
    const v10 = grid[i00 + 1];
    const v01 = grid[i00 + this.cols];
    const v11 = grid[i00 + this.cols + 1];
    const top = v00 + (v10 - v00) * tx;
    const bot = v01 + (v11 - v01) * tx;
    return top + (bot - top) * ty;
  }

  sampleField(x, y) {
    return this._sampleGrid(this.field, x, y);
  }

  sampleInitialField(x, y) {
    return this._sampleGrid(this.initialField || this.field, x, y);
  }

  isSolid(x, y) {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
    return this.sampleField(x, y) >= 0;
  }

  findTopGroundY(x) {
    if (x < 0 || x >= this.width) return null;
    // Fast coarse scan at 4px stride, then refine to 1px exact surface!
    for (let y = 120; y < WATER_Y + 4; y += 4) {
      if (this.sampleField(x, y) >= 0) {
        let ry = y;
        while (ry > 120 && this.sampleField(x, ry - 1) >= 0) ry -= 1;
        return ry;
      }
    }
    return null;
  }

  findGroundNear(x, y, maxStepUp = 12, maxDropDown = 16) {
    if (x < 0 || x >= this.width) return null;
    const iy = Math.floor(y);
    if (this.isSolid(x, iy)) {
      for (let dy = 1; dy <= maxStepUp; dy++) {
        if (!this.isSolid(x, iy - dy)) return iy - dy + 1;
      }
      return null;
    } else {
      for (let dy = 1; dy <= maxDropDown; dy++) {
        if (this.isSolid(x, iy + dy)) return iy + dy;
      }
      return null;
    }
  }

  /**
   * Smooth analytical surface outward normal computed directly from the continuous scalar field!
   */
  getSurfaceNormal(x, y) {
    const h = 3.5;
    const gx = this.sampleField(x + h, y) - this.sampleField(x - h, y);
    const gy = this.sampleField(x, y + h) - this.sampleField(x, y - h);
    // Outward normal points toward negative field (air): -grad(field)
    const nx = -gx;
    const ny = -gy;
    const len = Math.hypot(nx, ny);
    if (len < 1e-4) return { x: 0, y: -1 };
    return { x: nx / len, y: ny / len };
  }

  /**
   * Extracts all closed 2D Marching-Squares iso-contour loops (field == 0)
   * with consistent winding (solid on RIGHT: CW outer islands, CCW interior holes)
   * and applies light Laplacian smoothing for silky C1 curved terrain edges!
   */
  extractContours() {
    const cols = this.cols;
    const rows = this.rows;
    const cs = this.cellSize;
    const field = this.field;

    // Map from unique grid-edge ID -> { toEdge, x, y }
    // Encode edge IDs as fast integer keys:
    //   Horizontal edge (gx, gy): (gy * cols + gx) * 2
    //   Vertical edge   (gx, gy): (gy * cols + gx) * 2 + 1
    const nextEdge = new Map();
    const edgePtX = new Map();
    const edgePtY = new Map();

    const hKey = (gx, gy) => (gy * cols + gx) * 2;
    const vKey = (gx, gy) => (gy * cols + gx) * 2 + 1;

    const nz = (v) => (v === 0 ? 1e-5 : v);

    const interpEdge = (edgeIdx, gx, gy, vTL, vTR, vBR, vBL) => {
      const wx = (gx - 1) * cs;
      const wy = (gy - 1) * cs;
      if (edgeIdx === 0) {
        const k = hKey(gx, gy);
        if (!edgePtX.has(k)) {
          const t = vTL / (vTL - vTR);
          edgePtX.set(k, wx + t * cs);
          edgePtY.set(k, wy);
        }
        return k;
      }
      if (edgeIdx === 1) {
        const k = vKey(gx + 1, gy);
        if (!edgePtX.has(k)) {
          const t = vTR / (vTR - vBR);
          edgePtX.set(k, wx + cs);
          edgePtY.set(k, wy + t * cs);
        }
        return k;
      }
      if (edgeIdx === 2) {
        const k = hKey(gx, gy + 1);
        if (!edgePtX.has(k)) {
          const t = vBL / (vBL - vBR);
          edgePtX.set(k, wx + t * cs);
          edgePtY.set(k, wy + cs);
        }
        return k;
      }
      const k = vKey(gx, gy);
      if (!edgePtX.has(k)) {
        const t = vTL / (vTL - vBL);
        edgePtX.set(k, wx);
        edgePtY.set(k, wy + t * cs);
      }
      return k;
    };

    const emitSeg = (fromE, toE, gx, gy, vTL, vTR, vBR, vBL) => {
      const kFrom = interpEdge(fromE, gx, gy, vTL, vTR, vBR, vBL);
      const kTo = interpEdge(toE, gx, gy, vTL, vTR, vBR, vBL);
      nextEdge.set(kFrom, kTo);
    };

    for (let gy = 0; gy < rows - 1; gy++) {
      const r0 = gy * cols;
      const r1 = (gy + 1) * cols;
      for (let gx = 0; gx < cols - 1; gx++) {
        const vTL = nz(field[r0 + gx]);
        const vTR = nz(field[r0 + gx + 1]);
        const vBR = nz(field[r1 + gx + 1]);
        const vBL = nz(field[r1 + gx]);

        const mask =
          (vTL > 0 ? 8 : 0) |
          (vTR > 0 ? 4 : 0) |
          (vBR > 0 ? 2 : 0) |
          (vBL > 0 ? 1 : 0);

        if (mask === 0 || mask === 15) continue;

        switch (mask) {
          case 1:  emitSeg(3, 2, gx, gy, vTL, vTR, vBR, vBL); break;
          case 2:  emitSeg(2, 1, gx, gy, vTL, vTR, vBR, vBL); break;
          case 3:  emitSeg(3, 1, gx, gy, vTL, vTR, vBR, vBL); break;
          case 4:  emitSeg(1, 0, gx, gy, vTL, vTR, vBR, vBL); break;
          case 5: {
            const center = (vTL + vTR + vBR + vBL) * 0.25;
            if (center > 0) {
              emitSeg(3, 0, gx, gy, vTL, vTR, vBR, vBL);
              emitSeg(1, 2, gx, gy, vTL, vTR, vBR, vBL);
            } else {
              emitSeg(3, 2, gx, gy, vTL, vTR, vBR, vBL);
              emitSeg(1, 0, gx, gy, vTL, vTR, vBR, vBL);
            }
            break;
          }
          case 6:  emitSeg(2, 0, gx, gy, vTL, vTR, vBR, vBL); break;
          case 7:  emitSeg(3, 0, gx, gy, vTL, vTR, vBR, vBL); break;
          case 8:  emitSeg(0, 3, gx, gy, vTL, vTR, vBR, vBL); break;
          case 9:  emitSeg(0, 2, gx, gy, vTL, vTR, vBR, vBL); break;
          case 10: {
            const center = (vTL + vTR + vBR + vBL) * 0.25;
            if (center > 0) {
              emitSeg(0, 1, gx, gy, vTL, vTR, vBR, vBL);
              emitSeg(2, 3, gx, gy, vTL, vTR, vBR, vBL);
            } else {
              emitSeg(0, 3, gx, gy, vTL, vTR, vBR, vBL);
              emitSeg(2, 1, gx, gy, vTL, vTR, vBR, vBL);
            }
            break;
          }
          case 11: emitSeg(0, 1, gx, gy, vTL, vTR, vBR, vBL); break;
          case 12: emitSeg(1, 3, gx, gy, vTL, vTR, vBR, vBL); break;
          case 13: emitSeg(1, 2, gx, gy, vTL, vTR, vBR, vBL); break;
          case 14: emitSeg(2, 3, gx, gy, vTL, vTR, vBR, vBL); break;
        }
      }
    }

    // Chain directed edge keys into clean closed loops
    const visited = new Set();
    const rawLoops = [];

    for (const startKey of nextEdge.keys()) {
      if (visited.has(startKey)) continue;
      const loop = [];
      let cur = startKey;
      let guard = 0;
      while (cur !== undefined && !visited.has(cur) && guard < 20000) {
        visited.add(cur);
        loop.push({ x: edgePtX.get(cur), y: edgePtY.get(cur) });
        cur = nextEdge.get(cur);
        guard++;
      }
      if (loop.length >= 4) {
        rawLoops.push(loop);
      }
    }

    // Light 2-pass Taubin-style smoothing (smooth + gentle inflate so volume never shrinks!)
    const smoothLoop = (pts) => {
      const n = pts.length;
      let cur = pts;
      const pass = (src, lambda) => {
        const dst = new Array(n);
        for (let i = 0; i < n; i++) {
          const prev = src[(i - 1 + n) % n];
          const p = src[i];
          const next = src[(i + 1) % n];
          // Keep submerged bottom boundary flat
          if (p.y > this.height - 6) {
            dst[i] = p;
          } else {
            const avgX = (prev.x + next.x) * 0.5;
            const avgY = (prev.y + next.y) * 0.5;
            dst[i] = {
              x: p.x + (avgX - p.x) * lambda,
              y: p.y + (avgY - p.y) * lambda,
            };
          }
        }
        return dst;
      };
      cur = pass(cur, 0.42);
      cur = pass(cur, -0.26);
      cur = pass(cur, 0.35);
      return cur;
    };

    return rawLoops.map(smoothLoop);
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
