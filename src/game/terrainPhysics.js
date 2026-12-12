'use strict';

import { WORLD_W, WORLD_H, WATER_Y } from './constants.js';
import { getBiomeDef, pickBiomePaletteForMap } from './biomes.js';

export const BIOME_TRANSITION_CELLS = 1;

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
    this.customLevel = this.terrainSpec.customLevel || null;
    this.customBiomeStamps = [];
    this.biomeZones = [];
    this.biomeSeamPhase = 0;
    this.archetype = 'classic_hills';
    this._generateScalarField();
    this.rebuildColumnTopCache();
    this._generateBiomeZones();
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
    const wySurf = this.waterY;
    const cols = this.cols;
    const rows = this.rows;
    const sx = W / WORLD_W;
    const fillRatio = Math.max(0.22, Math.min(0.86, this.terrainPct / Math.max(18, 100 - this.waterPct)));
    const elevScale = Math.max(0.45, Math.min(1.55, fillRatio / 0.477));
    const availH = Math.max(240, wySurf - 120);
    const platY = Math.max(170, Math.round(wySurf - Math.min(availH * 0.78, 392 * (H / WORLD_H) * elevScale)));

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

    switch (layout) {
      case 'flat_cliff': {
        const padFrac = Math.max(0.06, Math.min(0.28, 0.20 - (fillRatio - 0.48) * 0.25));
        const xL0 = W * padFrac;
        const xL1 = xL0 + 105 * sx;
        const xR1 = W * (1 - padFrac);
        const xR0 = xR1 - 105 * sx;
        fillSurface((wx) => {
          const leftRise = smoothstep(xL0, xL1, wx);
          const rightDrop = 1 - smoothstep(xR0, xR1, wx);
          const mask = leftRise * rightDrop;
          return wySurf + 75 - mask * (wySurf + 75 - platY);
        });
        break;
      }

      case 'steep_overhang': {
        const lowY = Math.min(wySurf - 110, platY + Math.round(90 * (H / WORLD_H)));
        const highY = Math.max(180, platY - Math.round(160 * (H / WORLD_H)));
        const shelfY = Math.min(wySurf - 125, platY + Math.round(60 * (H / WORLD_H)));
        fillSurface((wx) => {
          const u = wx / W;
          if (u < 0.215 || u > 0.82) return wySurf + 70;
          const leftEdge = smoothstep(0.215, 0.257, u);
          const rightEdge = 1 - smoothstep(0.778, 0.82, u);
          let topY = lowY;
          if (u >= 0.292 && u <= 0.472) {
            const t = smoothstep(0.292, 0.472, u);
            topY = lowY - t * (lowY - highY);
          } else if (u > 0.472 && u <= 0.618) {
            topY = highY;
          } else if (u > 0.618) {
            const t = smoothstep(0.618, 0.66, u);
            topY = highY + t * (shelfY - highY);
          }
          const mask = leftEdge * rightEdge;
          return wySurf + 75 - mask * (wySurf + 75 - topY);
        });
        this._carveEllipseSdf(W * 0.611, (highY + shelfY) * 0.52, 165 * sx, 68 * (H / WORLD_H), rng);
        const rockSpots = [
          { cx: Math.round(W * 0.283), rx: 28, ry: 22 },
          { cx: Math.round(W * 0.719), rx: 30, ry: 24 },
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
        break;
      }

      case 'twin_towers': {
        const towerY = Math.max(180, platY - Math.round(75 * (H / WORLD_H)));
        fillSurface((wx) => {
          const u = wx / W;
          const leftIsland = smoothstep(0.194, 0.233, u) * (1 - smoothstep(0.41, 0.444, u));
          const rightIsland = smoothstep(0.556, 0.59, u) * (1 - smoothstep(0.767, 0.806, u));
          const centerRock = Math.exp(-Math.pow((u - 0.5) / 0.029, 2)) * 0.52;
          const elev = Math.max(leftIsland, rightIsland, centerRock);
          return wySurf + 75 - elev * (wySurf + 75 - towerY);
        });
        break;
      }

      case 'arch_canyon': {
        fillSurface((wx) => {
          const u = wx / W;
          const mask = smoothstep(0.201, 0.25, u) * (1 - smoothstep(0.75, 0.799, u));
          const gentleArch = Math.sin(Math.max(0, Math.min(1, (u - 0.243) / 0.514)) * Math.PI) * 52;
          const topY = platY + 5 - gentleArch;
          return wySurf + 75 - mask * (wySurf + 75 - topY);
        });
        this._carveEllipseSdf(W * 0.5, Math.min(wySurf - 55, platY + 175), 295 * sx, Math.min(138, (wySurf - platY) * 0.42), rng);
        const ledgeY = Math.max(175, platY - 245);
        this._unionFloatingLedgeSdf(W * 0.361, ledgeY, 165 * sx, 38);
        this._unionFloatingLedgeSdf(W * 0.639, ledgeY, 165 * sx, 38);
        this.floatingLedges.push(
          { lx: W * 0.361, ly: ledgeY, lw: 165 * sx, lh: 38, biome: null },
          { lx: W * 0.639, ly: ledgeY, lw: 165 * sx, lh: 38, biome: null }
        );
        break;
      }

      case 'training_range': {
        // Wide, gently rolling meadow firing range — 100% walkable end-to-end
        const baseY = Math.round(wySurf - 360 * (H / WORLD_H));
        fillSurface((wx) => {
          const u = wx / W;
          const mask = smoothstep(0.14, 0.18, u) * (1 - smoothstep(0.82, 0.86, u));
          const roll = Math.sin((u - 0.5) * Math.PI * 3.5) * 18;
          const topY = baseY + roll;
          return wySurf + 75 - mask * (wySurf + 75 - topY);
        });
        break;
      }

      case 'training_bunker': {
        // Easily traversable flat range with a central earthen hillock for cover/digging/arc drills
        const baseY = Math.round(wySurf - 340 * (H / WORLD_H));
        fillSurface((wx) => {
          const u = wx / W;
          const mask = smoothstep(0.15, 0.19, u) * (1 - smoothstep(0.81, 0.85, u));
          const mound = Math.exp(-Math.pow((u - 0.5) / 0.044, 2)) * 105;
          const topY = baseY - mound;
          return wySurf + 75 - mask * (wySurf + 75 - topY);
        });
        break;
      }

      case 'training_cliff': {
        // Accessible low floor + crisp climbable cliff step (~145px) for Grappling Hook drills
        const lowY = Math.round(wySurf - 275 * (H / WORLD_H));
        const highY = Math.round(wySurf - 425 * (H / WORLD_H));
        fillSurface((wx) => {
          const u = wx / W;
          const mask = smoothstep(0.16, 0.2, u) * (1 - smoothstep(0.8, 0.84, u));
          let topY = lowY;
          if (u >= 0.47 && u <= 0.5) {
            topY = lowY - smoothstep(0.47, 0.5, u) * (lowY - highY);
          } else if (u > 0.5 && u <= 0.68) {
            topY = highY;
          } else if (u > 0.68) {
            topY = highY + smoothstep(0.68, 0.77, u) * (lowY - highY);
          }
          return wySurf + 75 - mask * (wySurf + 75 - topY);
        });
        break;
      }

      case 'training_step': {
        // Flat range terminating in a clean coastal drop-off into water for knockback/drowning drills
        const baseY = Math.round(wySurf - 320 * (H / WORLD_H));
        fillSurface((wx) => {
          const u = wx / W;
          const leftRise = smoothstep(0.18, 0.22, u);
          const rightCliff = 1 - smoothstep(0.555, 0.578, u);
          const mask = leftRise * rightCliff;
          return wySurf + 75 - mask * (wySurf + 75 - baseY);
        });
        break;
      }

      case 'custom_level': {
        const lvl = this.customLevel || {};
        const preset = lvl.basePreset || 'flat_island';
        this.customBiomeStamps = [];
        switch (preset) {
          case 'blank':
            this.field.fill(-64);
            break;
          case 'twin_peaks': {
            fillSurface((wx) => {
              const u = wx / W;
              const mask = smoothstep(0.1, 0.16, u) * (1 - smoothstep(0.84, 0.9, u));
              const p1 = Math.exp(-Math.pow((u - 0.28) / 0.13, 2)) * 340;
              const p2 = Math.exp(-Math.pow((u - 0.72) / 0.13, 2)) * 340;
              const elev = (175 + p1 + p2) * (H / WORLD_H);
              return wySurf + 60 - mask * (60 + elev);
            });
            break;
          }
          case 'swiss_cheese': {
            fillSurface((wx) => {
              const u = wx / W;
              const mask = smoothstep(0.12, 0.18, u) * (1 - smoothstep(0.82, 0.88, u));
              const dome = Math.sin(Math.max(0, Math.min(1, (u - 0.12) / 0.76)) * Math.PI) * 180;
              const elev = (350 + dome) * (H / WORLD_H);
              return wySurf + 60 - mask * (60 + elev);
            });
            const cRng = createSeededRng(7007);
            for (const [cx, cy, rx, ry] of [
              [W * 0.32, wySurf - 220, 88, 60],
              [W * 0.5, wySurf - 310, 96, 66],
              [W * 0.68, wySurf - 220, 88, 60],
              [W * 0.42, wySurf - 140, 72, 50],
              [W * 0.58, wySurf - 140, 72, 50],
            ]) {
              this._carveEllipseSdf(cx, cy, rx * sx, ry * (H / WORLD_H), cRng);
            }
            break;
          }
          default: {
            // 'flat_island': clean wide starter island ready for hand-sculpting
            const baseY = Math.round(wySurf - 365 * (H / WORLD_H));
            fillSurface((wx) => {
              const u = wx / W;
              const mask = smoothstep(0.14, 0.19, u) * (1 - smoothstep(0.81, 0.86, u));
              return wySurf + 75 - mask * (wySurf + 75 - baseY);
            });
            break;
          }
        }

        if (Array.isArray(lvl.strokes)) {
          for (const st of lvl.strokes) {
            this.applyCustomStroke(st);
          }
        }
        if (Array.isArray(lvl.boulders)) {
          for (const b of lvl.boulders) {
            this.addCustomBoulder(b);
          }
        }
        break;
      }

      default:
        break;
    }
  }

  _generateRandomIsland(rng) {
    const W = this.width;
    const H = this.height;
    const wySurf = this.waterY;
    const cols = this.cols;
    const rows = this.rows;
    const syScale = Math.max(0.68, (wySurf - 120) / (WATER_Y - 120));

    // Scale island width, elevation, caverns & ledges to match configured Terrain% vs Water% vs Empty Space%!
    const aboveWaterShare = Math.max(18, 100 - this.waterPct);
    const fillRatio = Math.max(0.16, Math.min(0.88, this.terrainPct / aboveWaterShare));
    const densityFactor = Math.max(0.36, Math.min(1.68, fillRatio / 0.477));
    const edgeMargin = Math.max(0.02, Math.min(0.24, 0.05 + (0.48 - fillRatio) * 0.42));
    const edgeRamp = Math.max(0.05, Math.min(0.11, 0.095));

    const archetypes = [
      'swiss_cheese',
      'tiered_cliffs',
      'swiss_cheese',
      'classic_hills',
      'twin_peaks',
      'mesa_valley',
      'archipelago',
      'tiered_cliffs',
    ];
    const validForced = [
      'classic_hills',
      'twin_peaks',
      'mesa_valley',
      'archipelago',
      'swiss_cheese',
      'tiered_cliffs',
    ];
    this.archetype = validForced.includes(this.forcedArchetype)
      ? this.forcedArchetype
      : archetypes[Math.floor(rng() * archetypes.length)];

    const n1 = make1DNoise(rng, 14);
    const n2 = make1DNoise(rng, 30);
    const n3 = make1DNoise(rng, 64);
    const minSkyHeadroom = Math.max(
      TERRAIN_GEN_CONFIG.MIN_SKY_HEADROOM_PX,
      Math.round(H * TERRAIN_GEN_CONFIG.MIN_SKY_HEADROOM_FRAC)
    );

    const evalSurfaceY = (wx) => {
      const u = Math.max(0, Math.min(1, wx / W));
      const edgeLeft = Math.min(1, Math.max(0, (u - edgeMargin) / edgeRamp));
      const edgeRight = Math.min(1, Math.max(0, (1 - edgeMargin - u) / edgeRamp));
      const islandMask =
        edgeLeft * edgeLeft * (3 - 2 * edgeLeft) *
        (edgeRight * edgeRight * (3 - 2 * edgeRight));

      let baseElevation = 0;
      switch (this.archetype) {
        case 'swiss_cheese': {
          // Tall, thick sculpted massif ideal for multi-story swiss-cheese pockets & caverns!
          const dome = Math.sin(Math.max(0, Math.min(1, (u - 0.08) / 0.84)) * Math.PI) * 195;
          const spires = Math.sin(u * Math.PI * 5.0 + 0.3) * 95;
          baseElevation =
            430 + dome + spires + n1(u * 12) * 120 + n2(u * 26) * 44 + n3(u * 54) * 14;
          break;
        }
        case 'tiered_cliffs': {
          // Dramatic multi-level vertical cliff steps, spires, and deep canyon drops
          const stepA = Math.tanh((u - 0.28) * 18) * 135;
          const stepB = -Math.tanh((u - 0.56) * 18) * 160;
          const stepC = Math.tanh((u - 0.74) * 16) * 145;
          const spire = Math.exp(-Math.pow((u - 0.42) / 0.09, 2)) * 240;
          baseElevation =
            385 + stepA + stepB + stepC + spire + n1(u * 12) * 95 + n2(u * 26) * 38 + n3(u * 56) * 14;
          break;
        }
        case 'classic_hills':
          baseElevation =
            360 +
            Math.sin(u * Math.PI * 3.4 + 0.4) * 145 +
            n1(u * 12) * 140 +
            n2(u * 24) * 52 +
            n3(u * 54) * 16;
          break;
        case 'twin_peaks': {
          const peak1 = Math.exp(-Math.pow((u - 0.25) / 0.14, 2)) * 450;
          const peak2 = Math.exp(-Math.pow((u - 0.75) / 0.14, 2)) * 450;
          const midBump = Math.exp(-Math.pow((u - 0.5) / 0.1, 2)) * 240;
          baseElevation =
            185 + peak1 + peak2 + midBump + n1(u * 12) * 85 + n2(u * 26) * 38 + n3(u * 56) * 14;
          break;
        }
        case 'mesa_valley': {
          const wave = Math.sin(u * Math.PI * 4 - 0.5);
          const plateau = Math.tanh(wave * 2.6) * 175;
          baseElevation =
            390 + plateau + n1(u * 10) * 105 + n2(u * 24) * 36 + n3(u * 54) * 12;
          break;
        }
        default: {
          const cove1 = Math.exp(-Math.pow((u - 0.36) / 0.055, 2)) * 310;
          const cove2 = Math.exp(-Math.pow((u - 0.66) / 0.055, 2)) * 310;
          baseElevation =
            415 - cove1 - cove2 + n1(u * 12) * 125 + n2(u * 26) * 48 + n3(u * 54) * 15;
          break;
        }
      }

      const scaledElev = baseElevation * syScale * densityFactor;
      const elev = Math.max(-110, scaledElev * islandMask - (1 - islandMask) * 105);
      return Math.max(minSkyHeadroom, Math.min(H + 24, wySurf + 34 - elev));
    };

    // 1. Base island continuous signed distance
    this.field.fill(-64);
    for (let gy = 1; gy < rows - 1; gy++) {
      const wy = this._gridToWorldY(gy);
      const rowOff = gy * cols;
      for (let gx = 1; gx < cols - 1; gx++) {
        const wx = this._gridToWorldX(gx);
        const sy = evalSurfaceY(wx);
        const dTop = wy - sy;
        const dBot = H - 2 - wy;
        this.field[rowOff + gx] = Math.max(-80, Math.min(80, Math.min(dTop, dBot)));
      }
    }

    // 2. Swiss-Cheese Caverns, Layered Grotto Pockets & Connecting Tunnels
    this.cavernPockets = [];
    const isSwiss = this.archetype === 'swiss_cheese';
    const isVertical = isSwiss || this.archetype === 'tiered_cliffs' || this.archetype === 'twin_peaks';
    const widthFactor = Math.max(0.75, W / WORLD_W);
    const pocketTarget =
      fillRatio < 0.24
        ? 2
        : isSwiss
          ? Math.round(
              (TERRAIN_GEN_CONFIG.SWISS_MIN_POCKETS +
                Math.floor(rng() * TERRAIN_GEN_CONFIG.SWISS_EXTRA_POCKETS)) *
                widthFactor
            )
          : Math.round(
              (TERRAIN_GEN_CONFIG.GENERAL_MIN_POCKETS +
                Math.floor(rng() * TERRAIN_GEN_CONFIG.GENERAL_EXTRA_POCKETS)) *
                widthFactor
            );
    const pocketScale = Math.max(0.78, Math.min(1.22, 1.12 - (fillRatio - 0.45) * 0.45));

    for (let p = 0; p < pocketTarget; p++) {
      // Spread pocket X slots evenly across the island with organic jitter so holes distribute nicely
      const slotU = 0.14 + ((p + 0.5) / pocketTarget) * 0.72;
      for (let tries = 0; tries < 10; tries++) {
        const u = Math.max(0.11, Math.min(0.89, slotU + (rng() - 0.5) * 0.14));
        const ax = Math.floor(W * u);
        const sy = evalSurfaceY(ax);
        const availThick = wySurf - sy;
        if (availThick < 215) continue;

        const rx =
          (TERRAIN_GEN_CONFIG.POCKET_MIN_RX + rng() * TERRAIN_GEN_CONFIG.POCKET_RX_SPAN) *
          pocketScale;
        const ry =
          (TERRAIN_GEN_CONFIG.POCKET_MIN_RY + rng() * TERRAIN_GEN_CONFIG.POCKET_RY_SPAN) *
          pocketScale;

        const minCy = sy + ry + TERRAIN_GEN_CONFIG.POCKET_MIN_ROOF_PX;
        const maxCy = wySurf - ry - TERRAIN_GEN_CONFIG.POCKET_MIN_FLOOR_PX;
        if (maxCy <= minCy + 10) continue;

        // Alternate upper and lower depth bands on tall terrain for true multi-level swiss cheese!
        const bandBias =
          isVertical && p % 2 === 0
            ? rng() * 0.48
            : isVertical
              ? 0.42 + rng() * 0.55
              : rng();
        const ay = Math.floor(minCy + Math.min(1, bandBias) * (maxCy - minCy));

        // Avoid stamping directly on top of an identical pocket center (slight overlap is okay for tunnels!)
        const tooClose = this.cavernPockets.some(
          (o) => Math.hypot(o.cx - ax, o.cy - ay) < (o.rx + rx) * 0.58
        );
        if (tooClose) continue;

        this._carveEllipseSdf(ax, ay, rx, ry, rng);
        this.cavernPockets.push({ cx: ax, cy: ay, rx, ry });

        // Occasionally carve an organic angled side entrance / skylight window on swiss-cheese pockets!
        if (rng() < (isSwiss ? 0.52 : 0.35)) {
          const openDir = rng() < 0.5 ? -1 : 1;
          const mouthX = ax + openDir * (rx * 0.82);
          const mouthY = ay - ry * (0.28 + rng() * 0.38);
          this._carveEllipseSdf(mouthX, mouthY, rx * 0.48, ry * 0.44, rng);
        }
        break;
      }
    }

    // Carve 1-2 connecting passages between neighboring pockets for navigable swiss-cheese caverns!
    for (let i = 0; i < this.cavernPockets.length - 1; i++) {
      const a = this.cavernPockets[i];
      const b = this.cavernPockets[i + 1];
      const dist = Math.hypot(b.cx - a.cx, b.cy - a.cy);
      if (dist < 320 && dist > 110 && rng() < (isSwiss ? 0.65 : 0.4)) {
        const mx = (a.cx + b.cx) * 0.5;
        const my = (a.cy + b.cy) * 0.5;
        if (my < wySurf - 78) {
          this._carveEllipseSdf(mx, my, 46, 36, rng);
        }
      }
    }

    // 3. Multi-tier elevated floating island ledges & sky bridges
    const baseLedges = Math.max(
      2,
      Math.round(((isVertical ? 3 : 2) + Math.floor(rng() * 2)) * widthFactor)
    );
    const ledgeCount = fillRatio < 0.25 ? 1 : Math.min(7, baseLedges);
    for (let l = 0; l < ledgeCount; l++) {
      const lx = Math.floor(W * (0.14 + ((l + 0.5) / ledgeCount) * 0.72 + (rng() - 0.5) * 0.08));
      const baseTop = evalSurfaceY(lx);
      const tierLift = l % 2 === 0 ? 150 + rng() * 85 : 225 + rng() * 95;
      const ly = Math.max(minSkyHeadroom + 36, Math.min(baseTop - 135, baseTop - tierLift));
      const lw = (108 + rng() * 76) * Math.max(0.75, Math.min(1.28, densityFactor));
      const lh = 28 + rng() * 16;
      if (ly < baseTop - 108 && ly < wySurf - 165) {
        this._unionFloatingLedgeSdf(lx, ly, lw, lh);
        this.floatingLedges.push({ lx, ly, lw, lh, biome: null });
      }
    }

    // 4. Solid destructible rock outcrops merged smoothly into the scalar field!
    this.solidOutcrops = [];
    const placedOutcrops = [];
    const maxRocks = Math.max(6, Math.round(10 * (W / WORLD_W)));
    for (let k = 0; k < maxRocks; k++) {
      for (let tries = 0; tries < 24; tries++) {
        const cx = Math.floor(200 + rng() * Math.max(200, W - 400));
        if (placedOutcrops.some((px) => Math.abs(px - cx) < 165)) continue;
        const topY = this.findTopGroundY(cx);
        if (topY === null || topY > wySurf - 68 || topY < minSkyHeadroom + 20) continue;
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

    // Light 3-pass Taubin-style smoothing (in-place ping-pong float buffers -> fewer object allocs!)
    const flatLimitY = this.height - 6;
    const smoothLoop = (pts) => {
      const n = pts.length;
      const ax = new Float32Array(n);
      const ay = new Float32Array(n);
      const bx = new Float32Array(n);
      const by = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        ax[i] = pts[i].x;
        ay[i] = pts[i].y;
      }

      const pass = (sx, sy, dx, dy, lambda) => {
        for (let i = 0; i < n; i++) {
          const py = sy[i];
          if (py > flatLimitY) {
            dx[i] = sx[i];
            dy[i] = py;
          } else {
            const iPrev = i === 0 ? n - 1 : i - 1;
            const iNext = i === n - 1 ? 0 : i + 1;
            const avgX = (sx[iPrev] + sx[iNext]) * 0.5;
            const avgY = (sy[iPrev] + sy[iNext]) * 0.5;
            dx[i] = sx[i] + (avgX - sx[i]) * lambda;
            dy[i] = py + (avgY - py) * lambda;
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
    if (x < 0 || x >= this.width) return [];
    const surfaces = [];
    const minY = Math.max(96, Math.round(this.height * 0.1));
    const maxY = this.waterY - TERRAIN_GEN_CONFIG.SPAWN_MIN_WATER_CLEARANCE_PX;
    let prevSolid = this.sampleField(x, minY - 4) >= 0;
    let sawSolidAbove = prevSolid;

    for (let y = minY; y <= maxY; y += TERRAIN_GEN_CONFIG.SPAWN_SCAN_STEP_Y) {
      const nowSolid = this.sampleField(x, y) >= 0;
      if (!prevSolid && nowSolid) {
        let ry = y;
        while (ry > minY && this.sampleField(x, ry - 1) >= 0) ry -= 1;
        surfaces.push({ y: ry, isUnderground: sawSolidAbove });
      }
      if (nowSolid) sawSolidAbove = true;
      prevSolid = nowSolid;
    }
    return surfaces;
  }

  _collectSpawnCandidates() {
    const candidates = [];
    const margin = Math.max(120, Math.round(this.width * 0.06));
    const minY = Math.max(120, Math.round(this.height * 0.12));
    const maxY = this.waterY - TERRAIN_GEN_CONFIG.SPAWN_MIN_WATER_CLEARANCE_PX;

    for (let x = margin; x < this.width - margin; x += TERRAIN_GEN_CONFIG.SPAWN_SCAN_STEP_X) {
      const surfaces = this.findAllGroundSurfaces(x);
      for (const surf of surfaces) {
        const y = surf.y;
        if (y > maxY || y < minY) continue;
        // Require solid floor thickness underneath so Scraps stand on real terrain
        if (
          !this.isSolid(x, y + 6) ||
          !this.isSolid(x, y + TERRAIN_GEN_CONFIG.SPAWN_FLOOR_DEPTH_PX)
        ) {
          continue;
        }
        const yL = this.findGroundNear(x - 16, y, 16, 16);
        const yR = this.findGroundNear(x + 16, y, 16, 16);
        if (
          yL === null ||
          yR === null ||
          Math.abs(yL - yR) > TERRAIN_GEN_CONFIG.SPAWN_MAX_LOCAL_SLOPE_PX
        ) {
          continue;
        }
        let clearSpace = true;
        for (let h = 8; h <= TERRAIN_GEN_CONFIG.SPAWN_HEADROOM_PX; h += 8) {
          if (
            this.isSolid(x - 15, y - h) ||
            this.isSolid(x, y - h) ||
            this.isSolid(x + 15, y - h)
          ) {
            clearSpace = false;
            break;
          }
        }
        if (clearSpace) {
          candidates.push({
            x,
            y: Math.min(y, yL, yR),
            isUnderground: surf.isUnderground,
          });
        }
      }
    }
    return candidates;
  }

  findSpawnPoints(count) {
    const candidates = this._collectSpawnCandidates();
    const points = [];
    if (candidates.length < count) {
      for (let i = 0; i < count; i++) {
        const denom = Math.max(1, count - 1);
        const x = Math.floor(220 + ((this.width - 440) * i) / denom);
        const y = this.findTopGroundY(x) || Math.round(this.waterY - 220);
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

  /**
   * Computes non-overlapping spawn positions for 2 to 4 teams respecting
   * independent map-spread ratios (0.10 clustered .. 1.00 full span) and layout ('mixed' | 'opposed').
   * @param {Array<{ slotId: string, count: number, spread?: number }>} teamSpecs
   */
  findMultiTeamSpawnPoints(teamSpecs = [], opts = {}) {
    const specs = (teamSpecs || [])
      .filter((s) => s && s.slotId && (s.count || 0) > 0)
      .map((s) => ({
        slotId: s.slotId,
        count: Math.max(0, Math.round(s.count)),
        spread: Math.max(0.1, Math.min(1.0, Number(s.spread) || 0.85)),
      }));

    const result = {};
    for (const s of teamSpecs || []) {
      if (s?.slotId) result[s.slotId] = [];
    }
    if (specs.length === 0) return result;

    const spawnLayout = opts.spawnLayout === 'opposed' ? 'opposed' : 'mixed';
    const totalCount = specs.reduce((acc, s) => acc + s.count, 0);
    const candidates = this._collectSpawnCandidates();
    if (candidates.length < 2) {
      const fallback = this.findSpawnPoints(totalCount);
      let cursor = 0;
      for (const s of specs) {
        result[s.slotId] = fallback.slice(cursor, cursor + s.count);
        cursor += s.count;
      }
      return result;
    }

    const minX = candidates.reduce((m, c) => Math.min(m, c.x), Infinity);
    const maxX = candidates.reduce((m, c) => Math.max(m, c.x), -Infinity);
    const totalSpan = Math.max(120, maxX - minX);
    const undergroundCandidates = candidates.filter((c) => c.isUnderground);
    const surfaceCandidates = candidates.filter((c) => !c.isUnderground);
    const chosenPts = [];
    let undergroundPicked = 0;
    const targetUnderground =
      undergroundCandidates.length > 0
        ? Math.max(1, Math.round(totalCount * TERRAIN_GEN_CONFIG.UNDERGROUND_SPAWN_SHARE))
        : 0;
    let spawnIndex = 0;

    const pickClosestUnused = (targetX, minSep = 38, preferUnderground = false) => {
      const searchPool = (pool, maxHorizDist = Infinity) => {
        let best = null;
        let bestScore = Infinity;
        for (const c of pool) {
          const tooClose = chosenPts.some(
            (pt) => Math.hypot(pt.x - c.x, pt.y - c.y) < minSep
          );
          if (tooClose) continue;
          const d = Math.abs(c.x - targetX);
          if (d > maxHorizDist) continue;
          if (d < bestScore) {
            bestScore = d;
            best = c;
          }
        }
        return best;
      };

      let best = null;
      if (preferUnderground && undergroundCandidates.length > 0) {
        // Prefer an underground swiss-cheese pocket near this Scrap's target zone (or wider if sparse)
        best = searchPool(undergroundCandidates, totalSpan * 0.34);
        if (!best && undergroundPicked === 0) {
          best = searchPool(undergroundCandidates, totalSpan * 0.65);
        }
      } else if (!preferUnderground && surfaceCandidates.length > 0) {
        best = searchPool(surfaceCandidates, totalSpan * 0.28);
      }

      if (!best) best = searchPool(candidates, Infinity);
      if (!best && minSep > 20) return pickClosestUnused(targetX, 20, preferUnderground);
      if (!best) {
        best = candidates.reduce((a, b) =>
          Math.abs(a.x - targetX) < Math.abs(b.x - targetX) ? a : b
        );
      }
      chosenPts.push({ x: best.x, y: best.y });
      if (best.isUnderground) undergroundPicked++;
      return { x: best.x, y: best.y, isUnderground: !!best.isUnderground };
    };

    const pickTeamWindow = (count, centerU, maxWindowFrac, spread) => {
      const winSpan = totalSpan * maxWindowFrac * spread;
      const half = winSpan * 0.5;
      const center = Math.max(minX + half, Math.min(maxX - half, minX + totalSpan * centerU));
      const start = center - half;
      const pts = [];
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const targetX = start + t * winSpan;
        const remainingSpawns = Math.max(1, totalCount - spawnIndex);
        const remainingNeed = Math.max(0, targetUnderground - undergroundPicked);
        const preferUnderground =
          remainingNeed > 0 &&
          (remainingNeed >= remainingSpawns || spawnIndex % 2 === 1);
        spawnIndex++;
        pts.push(pickClosestUnused(targetX, spread < 0.25 ? 26 : 38, preferUnderground));
      }
      return pts;
    };

    const n = specs.length;
    // Shuffle territory indices so no team is pinned to the same side every match
    const order = specs.map((_, idx) => idx);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }

    if (spawnLayout === 'opposed') {
      const zoneFrac = Math.min(0.44, 0.88 / n);
      for (let i = 0; i < n; i++) {
        const spec = specs[order[i]];
        const centerU = (i + 0.5) / n;
        result[spec.slotId] = pickTeamWindow(spec.count, centerU, zoneFrac, spec.spread);
      }
      return result;
    }

    // 'mixed' layout: if all teams have high spread (>= 0.78), interleave cleanly across the full island!
    const allHighSpread = specs.every((s) => s.spread >= 0.78);
    if (allHighSpread) {
      for (let i = 0; i < n; i++) {
        const spec = specs[order[i]];
        const centerOffset = n === 1 ? 0.5 : 0.44 + (i / (n - 1)) * 0.12;
        result[spec.slotId] = pickTeamWindow(spec.count, centerOffset, 0.94, spec.spread);
      }
      return result;
    }

    // Mixed with tighter custom spreads: distinct randomized anchors across the island
    for (let i = 0; i < n; i++) {
      const spec = specs[order[i]];
      const baseU = 0.16 + ((i + 0.5) / n) * 0.68;
      const jitter = (Math.random() - 0.5) * (0.14 / Math.max(1, n - 1));
      const anchor = Math.max(0.14, Math.min(0.86, baseU + jitter));
      result[spec.slotId] = pickTeamWindow(spec.count, anchor, 0.92, spec.spread);
    }
    return result;
  }

  /**
   * Computes non-overlapping spawn positions for Team A & Team B respecting
   * independent map-spread ratios (0.10 clustered .. 1.00 full span) and layout ('mixed' | 'opposed').
   */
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
