'use strict';

import { WORLD_W, WORLD_H, WATER_Y } from './constants.js';
import { getBiomeDef, pickBiomePaletteForMap } from './biomes.js';
import {
  solveWfcTerrainGrid,
  realizeWfcTerrain,
  getBiomeMaterialRule,
} from './wfcTerrainGenerator.js';
import { buildPresetTerrainLayout } from './terrain/presetTerrainBuilders.js';
import {
  findAllGroundSurfaces,
  collectSpawnCandidates,
  findSpawnPoints,
  findMultiTeamSpawnPoints,
  findTeamFlagBases,
  findTeamBaseSpawns,
} from './terrain/spawnPlanner.js';

export const BIOME_TRANSITION_CELLS = 1;

const WFC_ARCHETYPE_LAYOUTS = new Set([
  'random',
  'classic_hills',
  'swiss_cheese',
  'tiered_cliffs',
  'twin_peaks',
  'mesa_valley',
  'archipelago',
  'floating_platforms',
]);

const TERRAIN_GEN_CONFIG = Object.freeze({
  MIN_SKY_HEADROOM_PX: 135,
  MIN_SKY_HEADROOM_FRAC: 0.13,
  SWISS_MIN_POCKETS: 7,
  SWISS_EXTRA_POCKETS: 5,
  GENERAL_MIN_POCKETS: 4,
  GENERAL_EXTRA_POCKETS: 4,
  POCKET_MIN_RX: 68,
  POCKET_RX_SPAN: 56,
  POCKET_MIN_RY: 48,
  POCKET_RY_SPAN: 34,
  POCKET_MIN_ROOF_PX: 46,
  POCKET_MIN_FLOOR_PX: 44,
  SPAWN_SCAN_STEP_X: 18,
  SPAWN_SCAN_STEP_Y: 4,
  SPAWN_HEADROOM_PX: 58,
  SPAWN_FLOOR_DEPTH_PX: 14,
  SPAWN_MAX_LOCAL_SLOPE_PX: 18,
  SPAWN_MIN_WATER_CLEARANCE_PX: 54,
  UNDERGROUND_SPAWN_SHARE: 0.38,
});

export function createSeededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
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
    this.width = Math.max(1280, Math.round(this.terrainSpec.worldW || WORLD_W));
    this.height = Math.max(820, Math.round(this.terrainSpec.worldH || WORLD_H));
    this.waterY = Math.max(
      Math.round(this.height * 0.42),
      Math.min(this.height - 56, Math.round(this.terrainSpec.waterY || WATER_Y))
    );
    this.terrainPct = Number.isFinite(Number(this.terrainSpec.terrainPct))
      ? Number(this.terrainSpec.terrainPct)
      : 42;
    this.waterPct = Number.isFinite(Number(this.terrainSpec.waterPct))
      ? Number(this.terrainSpec.waterPct)
      : 12;
    this.forcedArchetype = this.terrainSpec.archetype || 'random';
    this.themeId = this.terrainSpec.themeId || 'meadow';
    this.biomeMix = this.terrainSpec.biomeMix || 'mixed';

    // 1-cell padded scalar field grid so every solid contour forms a 100% closed loop
    this.cellSize = 8;
    this.cols = Math.ceil(this.width / this.cellSize) + 3;
    this.rows = Math.ceil(this.height / this.cellSize) + 3;
    this.field = new Float32Array(this.cols * this.rows);
    this.initialField = null;

    // Pre-allocated flat typed-array scratch buffers for zero-Map/Set Marching Squares extraction
    const maxEdgeSlots = this.cols * this.rows * 2;
    this._msNextEdge = new Int32Array(maxEdgeSlots);
    this._msNextEdge.fill(-1);
    this._msEdgePtX = new Float32Array(maxEdgeSlots);
    this._msEdgePtY = new Float32Array(maxEdgeSlots);
    this._msEdgeHasPt = new Uint8Array(maxEdgeSlots);
    this._msEdgeVisited = new Uint8Array(maxEdgeSlots);
    this._msActiveKeys = new Int32Array(Math.min(maxEdgeSlots, 32768));

    // Per-column minimum solid Y cache for O(1) airborne broadphase early-out in physics
    this.colTopY = new Int16Array(this.cols);
    this.colTopY.fill(this.height + 64);

    this.solidOutcrops = [];
    this.floatingLedges = [];
    this.cavernPockets = [];
    this.woodBarriers = [];
    this.wfcLights = [];
    this.wfcGrid = null;
    this.wfcTopology = null;
    this.customLevel = this.terrainSpec.customLevel || null;
    this.customBiomeStamps = [];
    this.biomeZones = [];
    this.biomeSeamPhase = 0;
    this.archetype = 'classic_hills';
    this._generateScalarField();
    this.rebuildColumnTopCache();
    if (this.biomeZones.length === 0) {
      this._generateBiomeZones();
    }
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

    if (this.layout && !WFC_ARCHETYPE_LAYOUTS.has(this.layout)) {
      this._generatePresetLayout(this.layout, rng);
    } else {
      if (this.layout && this.layout !== 'random' && this.forcedArchetype === 'random') {
        this.forcedArchetype = this.layout;
      }
      this._generateWfcTerrain(rng);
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
    buildPresetTerrainLayout(this, layout, rng, createSeededRng);
  }

  /**
   * Generates a procedural landscape using the modular Wave Function Collapse (WFC) solver:
   * selects material zones upfront so masonry (concrete/brick), organic (dirt/grass),
   * crystalline (glass), and alpine (snow_ice) regions obey material-specific geometry rules,
   * supporting continuous terrain, multi-island archipelagos, floating platforms, caverns,
   * outcrops, and WFC-placed light fixtures.
   */
  _generateWfcTerrain(rng) {
    const biomeRng = createSeededRng((this.seed ^ 0x9e3779b9) >>> 0);
    this.biomeSeamPhase = biomeRng() * Math.PI * 2;
    const palette =
      Array.isArray(this.terrainSpec?.biomePalette) && this.terrainSpec.biomePalette.length > 0
        ? this.terrainSpec.biomePalette
        : pickBiomePaletteForMap(this.themeId, this.biomeMix, biomeRng);

    const wfcResult = solveWfcTerrainGrid({
      width: this.width,
      height: this.height,
      waterY: this.waterY,
      terrainPct: this.terrainPct,
      waterPct: this.waterPct,
      forcedArchetype: this.forcedArchetype,
      biomePalette: palette,
      rng,
    });

    realizeWfcTerrain(this, wfcResult, palette, rng);
  }

  /**
   * Generates organic multi-biome surface regions spanning the map, plus distinct
   * specialty biomes on floating island ledges!
   */
  _generateBiomeZones() {
    const rng = createSeededRng((this.seed ^ 0x9e3779b9) >>> 0);
    this.biomeSeamPhase = rng() * Math.PI * 2;
    const palette = Array.isArray(this.terrainSpec?.biomePalette) && this.terrainSpec.biomePalette.length > 0
      ? this.terrainSpec.biomePalette
      : pickBiomePaletteForMap(this.themeId, this.biomeMix, rng);

    const W = this.width;
    const zoneCount = palette.length === 1 ? 1 : Math.max(3, Math.min(6, palette.length + (W > 3200 ? 1 : 0)));
    const weights = [];
    let totalW = 0;
    for (let i = 0; i < zoneCount; i++) {
      const wt = 0.72 + rng() * 0.58;
      weights.push(wt);
      totalW += wt;
    }

    this.biomeZones = [];
    let cursorX = 0;
    for (let i = 0; i < zoneCount; i++) {
      const span = i === zoneCount - 1 ? W - cursorX : (weights[i] / totalW) * W;
      const biome = palette[i % palette.length];
      this.biomeZones.push({
        x0: cursorX,
        x1: cursorX + span,
        biome,
      });
      cursorX += span;
    }

    // Assign fun contrasting specialty biomes (like glass skybridges or brick/snow ledges!) to floating ledges
    for (let i = 0; i < this.floatingLedges.length; i++) {
      const ledge = this.floatingLedges[i];
      if (palette.length === 1) {
        ledge.biome = palette[0];
      } else if (palette.includes('glass') && i === 0) {
        ledge.biome = 'glass';
      } else {
        ledge.biome = palette[(i + 1) % palette.length];
      }
    }
  }

  getBiomeSeamOffset(y) {
    if (this.biomeZones.length <= 1) return 0;
    return (
      Math.sin(y * 0.0085 + this.biomeSeamPhase) * 34 +
      Math.cos(y * 0.017 - this.biomeSeamPhase * 0.6) * 14
    );
  }

  getBiomeAt(x, y) {
    // Check player-painted custom biome stamps (newest first)
    if (this.customBiomeStamps.length > 0) {
      for (let i = this.customBiomeStamps.length - 1; i >= 0; i--) {
        const s = this.customBiomeStamps[i];
        if (!s.biome) continue;
        if (s.shape === 'rect') {
          const dx = x - s.x;
          const dy = y - s.y;
          const cos = Math.cos(-(s.angle || 0));
          const sin = Math.sin(-(s.angle || 0));
          const lx = dx * cos - dy * sin;
          const ly = dx * sin + dy * cos;
          if (Math.abs(lx) <= s.w * 0.5 + 8 && Math.abs(ly) <= s.h * 0.5 + 8) {
            return s.biome;
          }
        } else {
          if (Math.hypot(x - s.x, y - s.y) <= s.r + 8) {
            return s.biome;
          }
        }
      }
    }

    // Check floating ledges first so elevated specialty ledges keep crisp identity
    for (let i = 0; i < this.floatingLedges.length; i++) {
      const l = this.floatingLedges[i];
      if (!l.biome) continue;
      if (
        x >= l.lx - l.lw - 14 &&
        x <= l.lx + l.lw + 14 &&
        y >= l.ly - 26 &&
        y <= l.ly + l.lh + 22
      ) {
        return l.biome;
      }
    }

    if (!this.biomeZones.length) return 'grass';
    const warpedX = Math.max(0, Math.min(this.width - 1, x + this.getBiomeSeamOffset(y)));
    for (let i = 0; i < this.biomeZones.length; i++) {
      const z = this.biomeZones[i];
      if (warpedX >= z.x0 && warpedX <= z.x1) return z.biome;
    }
    return this.biomeZones[this.biomeZones.length - 1].biome;
  }

  getBiomeDefAt(x, y) {
    return getBiomeDef(this.getBiomeAt(x, y));
  }

  hasGlassBiome() {
    return (
      this.customBiomeStamps.some((s) => s.biome === 'glass') ||
      this.biomeZones.some((z) => z.biome === 'glass') ||
      this.floatingLedges.some((l) => l.biome === 'glass')
    );
  }

  getActiveBiomes() {
    const set = new Set();
    for (const s of this.customBiomeStamps) {
      if (s.biome) set.add(s.biome);
    }
    for (const z of this.biomeZones) set.add(z.biome);
    for (const l of this.floatingLedges) {
      if (l.biome) set.add(l.biome);
    }
    return [...set];
  }

  /**
   * Measures the actual battlefield composition percentages directly from the 2D scalar field.
   */
  getCompositionStats() {
    let solid = 0;
    let water = 0;
    let empty = 0;
    for (let gy = 1; gy < this.rows - 1; gy++) {
      const wy = this._gridToWorldY(gy);
      const rowOff = gy * this.cols;
      for (let gx = 1; gx < this.cols - 1; gx++) {
        if (this.field[rowOff + gx] >= 0) solid++;
        else if (wy >= this.waterY) water++;
        else empty++;
      }
    }
    const total = Math.max(1, solid + water + empty);
    return {
      terrainPct: Math.round((solid / total) * 100),
      waterPct: Math.round((water / total) * 100),
      emptySpacePct: Math.round((empty / total) * 100),
    };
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
   * Constructs a solid, destructible wooden plank barrier by unioning its rotated
   * polygon directly into the terrain scalar field so projectiles, Scraps, and blasts
   * interact with it identically to natural terrain!
   */
  addWoodenBarrier(cx, cy, angle, length = 112, thickness = 20) {
    const hw = length * 0.5;
    const hh = thickness * 0.5;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const poly = [
      [cx + (-hw * cos - -hh * sin), cy + (-hw * sin + -hh * cos)],
      [cx + (hw * cos - -hh * sin), cy + (hw * sin + -hh * cos)],
      [cx + (hw * cos - hh * sin), cy + (hw * sin + hh * cos)],
      [cx + (-hw * cos - hh * sin), cy + (-hw * sin + hh * cos)],
    ];

    this._unionPolygonSdf(poly);
    this._enforceBorderAir();
    const halfSpan = Math.hypot(hw, hh) + this.cellSize * 2;
    this.rebuildColumnTopCache(
      Math.floor((cx - halfSpan) / this.cellSize) + 1,
      Math.ceil((cx + halfSpan) / this.cellSize) + 1
    );

    const barrier = { cx, cy, angle, length, thickness, poly };
    this.woodBarriers.push(barrier);
    return barrier;
  }

  isPointOnWoodBarrier(x, y, pad = 6) {
    for (const b of this.woodBarriers) {
      const dx = x - b.cx;
      const dy = y - b.cy;
      const cos = Math.cos(-b.angle);
      const sin = Math.sin(-b.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= b.length * 0.5 + pad && Math.abs(ly) <= b.thickness * 0.5 + pad) {
        return true;
      }
    }
    return false;
  }

  _unionCircleSdf(cx, cy, radius) {
    const r = Math.max(12, radius);
    const pad = this.cellSize * 2.5;
    const gx0 = Math.max(1, Math.floor((cx - r - pad) / this.cellSize) + 1);
    const gx1 = Math.min(this.cols - 2, Math.ceil((cx + r + pad) / this.cellSize) + 1);
    const gy0 = Math.max(1, Math.floor((cy - r - pad) / this.cellSize) + 1);
    const gy1 = Math.min(this.rows - 2, Math.ceil((cy + r + pad) / this.cellSize) + 1);

    for (let gy = gy0; gy <= gy1; gy++) {
      const wy = this._gridToWorldY(gy);
      const dy = wy - cy;
      const rowOff = gy * this.cols;
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = this._gridToWorldX(gx);
        const sdf = r - Math.hypot(wx - cx, dy);
        const idx = rowOff + gx;
        if (sdf > this.field[idx]) {
          this.field[idx] = Math.min(80, sdf);
        }
      }
    }
  }

  _carveCircleSdf(cx, cy, radius) {
    const r = Math.max(12, radius);
    const pad = this.cellSize * 2.5;
    const gx0 = Math.max(1, Math.floor((cx - r - pad) / this.cellSize) + 1);
    const gx1 = Math.min(this.cols - 2, Math.ceil((cx + r + pad) / this.cellSize) + 1);
    const gy0 = Math.max(1, Math.floor((cy - r - pad) / this.cellSize) + 1);
    const gy1 = Math.min(this.rows - 2, Math.ceil((cy + r + pad) / this.cellSize) + 1);

    for (let gy = gy0; gy <= gy1; gy++) {
      const wy = this._gridToWorldY(gy);
      const dy = wy - cy;
      const rowOff = gy * this.cols;
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = this._gridToWorldX(gx);
        const sdf = Math.hypot(wx - cx, dy) - r;
        const idx = rowOff + gx;
        if (sdf < this.field[idx]) {
          this.field[idx] = Math.max(-80, sdf);
        }
      }
    }
  }

  applyCustomStroke(stroke) {
    if (!stroke) return;
    switch (stroke.tool) {
      case 'erase':
        this._carveCircleSdf(stroke.x, stroke.y, stroke.r || 48);
        break;
      case 'rect': {
        const w = stroke.w || 160;
        const h = stroke.h || 36;
        const hw = w * 0.5;
        const hh = h * 0.5;
        const angle = stroke.angle || 0;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const cx = stroke.x;
        const cy = stroke.y;
        const poly = [
          [cx + (-hw * cos - -hh * sin), cy + (-hw * sin + -hh * cos)],
          [cx + (hw * cos - -hh * sin), cy + (hw * sin + -hh * cos)],
          [cx + (hw * cos - hh * sin), cy + (hw * sin + hh * cos)],
          [cx + (-hw * cos - hh * sin), cy + (-hw * sin + hh * cos)],
        ];
        this._unionPolygonSdf(poly);
        if (stroke.biome) {
          this.customBiomeStamps.push({
            shape: 'rect',
            x: cx,
            y: cy,
            w,
            h,
            angle,
            biome: stroke.biome,
          });
        }
        break;
      }
      default: {
        const r = stroke.r || 52;
        this._unionCircleSdf(stroke.x, stroke.y, r);
        if (stroke.biome) {
          this.customBiomeStamps.push({
            shape: 'circle',
            x: stroke.x,
            y: stroke.y,
            r,
            biome: stroke.biome,
          });
        }
        break;
      }
    }
    this._enforceBorderAir();
    this.rebuildColumnTopCache();
  }

  addCustomBoulder({ x, y, rx = 28, ry = 22, variant = 0, seed = 101 }) {
    const rng = createSeededRng(seed);
    const poly = this._makeRockPolygon(x, y, rx, ry, rng);
    this._unionPolygonSdf(poly);
    this._enforceBorderAir();
    this.rebuildColumnTopCache(
      Math.floor((x - rx - 20) / this.cellSize) + 1,
      Math.ceil((x + rx + 20) / this.cellSize) + 1
    );
    const outcrop = { cx: x, cy: y, rx, ry, variant: variant % 3, poly };
    this.solidOutcrops.push(outcrop);
    return outcrop;
  }

  /**
   * Recomputes the conservative minimum world Y of solid terrain for grid columns [gx0..gx1].
   * Used by physics narrowphase for O(1) airborne early-out before per-vertex SDF probing.
   */
  rebuildColumnTopCache(gx0 = 0, gx1 = this.cols - 1) {
    const c0 = Math.max(0, Math.min(this.cols - 1, gx0));
    const c1 = Math.max(c0, Math.min(this.cols - 1, gx1));
    const cols = this.cols;
    const rows = this.rows;
    const field = this.field;
    const cs = this.cellSize;
    const fallbackY = this.height + 64;

    for (let gx = c0; gx <= c1; gx++) {
      let topY = fallbackY;
      for (let gy = 0; gy < rows; gy++) {
        if (field[gy * cols + gx] >= 0) {
          // Conservative 1-cell upward margin so bilinear interpolation is never skipped near surface
          topY = Math.max(-cs, (gy - 2) * cs);
          break;
        }
      }
      this.colTopY[gx] = topY;
    }
  }

  /**
   * Returns a conservative minimum world Y where solid terrain could exist within [minX, maxX].
   */
  getColumnMinY(minX, maxX) {
    const cs = this.cellSize;
    const gx0 = Math.max(0, Math.floor(minX / cs));
    const gx1 = Math.min(this.cols - 1, Math.ceil(maxX / cs) + 2);
    let best = this.height + 64;
    const topArr = this.colTopY;
    for (let gx = gx0; gx <= gx1; gx++) {
      const y = topArr[gx];
      if (y < best) best = y;
    }
    return best;
  }

  commitInitialFieldSnapshot() {
    this.initialField = new Float32Array(this.field);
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

    this.rebuildColumnTopCache(gx0 - 1, gx1 + 1);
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
    for (let y = 90; y < this.waterY + 4; y += 4) {
      if (this.sampleField(x, y) >= 0) {
        let ry = y;
        while (ry > 90 && this.sampleField(x, ry - 1) >= 0) ry -= 1;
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
   * and applies light Taubin smoothing for silky C1 curved terrain edges.
   *
   * Uses pre-allocated flat typed arrays (zero Map/Set hashing or GC churn).
   */
  extractContours() {
    const cols = this.cols;
    const rows = this.rows;
    const cs = this.cellSize;
    const field = this.field;

    const nextEdge = this._msNextEdge;
    const edgePtX = this._msEdgePtX;
    const edgePtY = this._msEdgePtY;
    const edgeHasPt = this._msEdgeHasPt;
    const edgeVisited = this._msEdgeVisited;
    let activeKeys = this._msActiveKeys;
    let activeCount = 0;

    const pushActive = (k) => {
      if (activeCount >= activeKeys.length) {
        const grown = new Int32Array(activeKeys.length * 2);
        grown.set(activeKeys);
        activeKeys = grown;
        this._msActiveKeys = grown;
      }
      activeKeys[activeCount++] = k;
    };

    const interpEdge = (edgeIdx, gx, gy, vTL, vTR, vBR, vBL) => {
      let k;
      if (edgeIdx === 0) {
        k = (gy * cols + gx) << 1;
        if (edgeHasPt[k] === 0) {
          edgeHasPt[k] = 1;
          pushActive(k);
          const t = vTL / (vTL - vTR);
          edgePtX[k] = (gx - 1 + t) * cs;
          edgePtY[k] = (gy - 1) * cs;
        }
        return k;
      }
      if (edgeIdx === 1) {
        k = ((gy * cols + gx + 1) << 1) | 1;
        if (edgeHasPt[k] === 0) {
          edgeHasPt[k] = 1;
          pushActive(k);
          const t = vTR / (vTR - vBR);
          edgePtX[k] = gx * cs;
          edgePtY[k] = (gy - 1 + t) * cs;
        }
        return k;
      }
      if (edgeIdx === 2) {
        k = ((gy + 1) * cols + gx) << 1;
        if (edgeHasPt[k] === 0) {
          edgeHasPt[k] = 1;
          pushActive(k);
          const t = vBL / (vBL - vBR);
          edgePtX[k] = (gx - 1 + t) * cs;
          edgePtY[k] = gy * cs;
        }
        return k;
      }
      k = ((gy * cols + gx) << 1) | 1;
      if (edgeHasPt[k] === 0) {
        edgeHasPt[k] = 1;
        pushActive(k);
        const t = vTL / (vTL - vBL);
        edgePtX[k] = (gx - 1) * cs;
        edgePtY[k] = (gy - 1 + t) * cs;
      }
      return k;
    };

    const emitSeg = (fromE, toE, gx, gy, vTL, vTR, vBR, vBL) => {
      const kFrom = interpEdge(fromE, gx, gy, vTL, vTR, vBR, vBL);
      const kTo = interpEdge(toE, gx, gy, vTL, vTR, vBR, vBL);
      nextEdge[kFrom] = kTo;
    };

    const rowsM1 = rows - 1;
    const colsM1 = cols - 1;
    for (let gy = 0; gy < rowsM1; gy++) {
      const r0 = gy * cols;
      const r1 = r0 + cols;
      for (let gx = 0; gx < colsM1; gx++) {
        let vTL = field[r0 + gx];
        let vTR = field[r0 + gx + 1];
        let vBR = field[r1 + gx + 1];
        let vBL = field[r1 + gx];

        // Fast-path skip (97%+ of cells are completely air or completely solid!)
        if (vTL > 0 && vTR > 0 && vBR > 0 && vBL > 0) continue;
        if (vTL < 0 && vTR < 0 && vBR < 0 && vBL < 0) continue;

        if (vTL === 0) vTL = 1e-5;
        if (vTR === 0) vTR = 1e-5;
        if (vBR === 0) vBR = 1e-5;
        if (vBL === 0) vBL = 1e-5;

        // Build 4-bit Marching Squares case index from corner signs (TL=8, TR=4, BR=2, BL=1).
        // Ambiguous saddle cases (5 and 10, diagonally opposite solid corners) are disambiguated
        // via the bilinear cell-center average `(vTL + vTR + vBR + vBL) / 4` (asymptotic decider)
        // so narrow bridges and cavern pinch-points stay topologically manifold.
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

    // Chain directed edge keys into clean closed loops using flat arrays
    const rawLoops = [];
    for (let i = 0; i < activeCount; i++) {
      const startKey = activeKeys[i];
      if (edgeVisited[startKey] !== 0 || nextEdge[startKey] === -1) continue;
      const loop = [];
      let cur = startKey;
      let guard = 0;
      while (cur !== -1 && edgeVisited[cur] === 0 && guard < 20000) {
        edgeVisited[cur] = 1;
        loop.push({ x: edgePtX[cur], y: edgePtY[cur] });
        cur = nextEdge[cur];
        guard++;
      }
      if (loop.length >= 4) {
        rawLoops.push(loop);
      }
    }

    // O(activeCount) clean reset of only the touched slots (~1,600 writes instead of 124,000!)
    for (let i = 0; i < activeCount; i++) {
      const k = activeKeys[i];
      nextEdge[k] = -1;
      edgeHasPt[k] = 0;
      edgeVisited[k] = 0;
    }

    // Material-aware 3-pass Taubin low-pass contour smoothing:
    //   p'_i = p_i + (lambda * w_i) * ((p_{i-1} + p_{i+1}) / 2 - p_i)
    // Alternating positive shrink passes (lambda = +0.42, +0.35) with a negative inflate
    // pass (mu = -0.26) removes grid stair-stepping without shrinking island volume.
    //  - Organic biomes (grass/dirt) receive high w_i for smooth rolling hills
    //  - Masonry (concrete/brick) uses low w_i to keep crisp rectangular corners
    //  - Glass uses w_i ~ 0 to preserve razor-sharp crystalline facets
    const flatLimitY = this.height - 6;
    const smoothLoop = (pts) => {
      const n = pts.length;
      const ax = new Float32Array(n);
      const ay = new Float32Array(n);
      const bx = new Float32Array(n);
      const by = new Float32Array(n);
      const smoothWeight = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        ax[i] = pts[i].x;
        ay[i] = pts[i].y;
        smoothWeight[i] = getBiomeMaterialRule(this.getBiomeAt(pts[i].x, pts[i].y)).contourSmoothness;
      }

      const pass = (sx, sy, dx, dy, lambda) => {
        for (let i = 0; i < n; i++) {
          const py = sy[i];
          const w = smoothWeight[i];
          if (py > flatLimitY || w <= 0.02) {
            dx[i] = sx[i];
            dy[i] = py;
          } else {
            const iPrev = i === 0 ? n - 1 : i - 1;
            const iNext = i === n - 1 ? 0 : i + 1;
            const avgX = (sx[iPrev] + sx[iNext]) * 0.5;
            const avgY = (sy[iPrev] + sy[iNext]) * 0.5;
            const eff = lambda * w;
            dx[i] = sx[i] + (avgX - sx[i]) * eff;
            dy[i] = py + (avgY - py) * eff;
          }
        }
      };

      pass(ax, ay, bx, by, 0.42);
      pass(bx, by, ax, ay, -0.26);
      pass(ax, ay, bx, by, 0.35);

      for (let i = 0; i < n; i++) {
        pts[i].x = bx[i];
        pts[i].y = by[i];
      }
      return pts;
    };

    for (let i = 0; i < rawLoops.length; i++) {
      smoothLoop(rawLoops[i]);
    }
    return rawLoops;
  }

  findAllGroundSurfaces(x) {
    return findAllGroundSurfaces(this, x);
  }

  _collectSpawnCandidates() {
    return collectSpawnCandidates(this);
  }

  findSpawnPoints(count) {
    return findSpawnPoints(this, count);
  }

  findMultiTeamSpawnPoints(teamSpecs = [], opts = {}) {
    return findMultiTeamSpawnPoints(this, teamSpecs, opts);
  }

  findTeamFlagBases(slotIds = ['teamA', 'teamB']) {
    return findTeamFlagBases(this, slotIds);
  }

  findTeamBaseSpawns(teamSpecs = [], flagBases = {}) {
    return findTeamBaseSpawns(this, teamSpecs, flagBases);
  }

  findTeamSpawnPoints(countA, countB, opts = {}) {
    const res = this.findMultiTeamSpawnPoints(
      [
        { slotId: 'teamA', count: countA, spread: opts.teamASpread },
        { slotId: 'teamB', count: countB, spread: opts.teamBSpread },
      ],
      opts
    );
    return { teamA: res.teamA || [], teamB: res.teamB || [] };
  }
}
