'use strict';

import { WORLD_W, WORLD_H } from '../constants.js';

/**
 * Hand-Authored Preset, Training-Drill, and Custom-Level Terrain Builders.
 *
 * Sculpted via analytic surface functions y(x) rasterized into `terrain.field`
 * (signed vertical distance to surface: `wy - sy` clamped to `[-80, 80]`), plus
 * CSG ellipse carving, floating ledge unions, and deterministic custom-stroke replay.
 *
 * @param {import('../terrainPhysics.js').TerrainPhysics} terrain - Target SDF terrain instance.
 * @param {string} layout - Preset layout key (e.g. `flat_cliff`, `arch_canyon`, `training_range`, `custom_level`).
 * @param {() => number} rng - Seeded PRNG in `[0, 1)`.
 * @param {(seed: number) => () => number} createSeededRng - Seeded PRNG factory for deterministic sub-features.
 * @returns {void}
 */
export function buildPresetTerrainLayout(terrain, layout, rng, createSeededRng) {
  const W = terrain.width;
  const H = terrain.height;
  const wySurf = terrain.waterY;
  const cols = terrain.cols;
  const rows = terrain.rows;
  const sx = W / WORLD_W;
  const fillRatio = Math.max(0.22, Math.min(0.86, terrain.terrainPct / Math.max(18, 100 - terrain.waterPct)));
  const elevScale = Math.max(0.45, Math.min(1.55, fillRatio / 0.477));
  const availH = Math.max(240, wySurf - 120);
  const platY = Math.max(170, Math.round(wySurf - Math.min(availH * 0.78, 392 * (H / WORLD_H) * elevScale)));

  terrain.archetype = layout;
  terrain.solidOutcrops = [];
  terrain.field.fill(-64);

  const fillSurface = (evalY) => {
    for (let gy = 1; gy < rows - 1; gy++) {
      const wy = terrain._gridToWorldY(gy);
      const rowOff = gy * cols;
      for (let gx = 1; gx < cols - 1; gx++) {
        const wx = terrain._gridToWorldX(gx);
        const sy = evalY(wx);
        const dTop = wy - sy;
        const dBot = H - 2 - wy;
        terrain.field[rowOff + gx] = Math.max(-80, Math.min(80, Math.min(dTop, dBot)));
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
      terrain._carveEllipseSdf(W * 0.611, (highY + shelfY) * 0.52, 165 * sx, 68 * (H / WORLD_H), rng);
      const rockSpots = [
        { cx: Math.round(W * 0.283), rx: 28, ry: 22 },
        { cx: Math.round(W * 0.719), rx: 30, ry: 24 },
      ];
      for (let i = 0; i < rockSpots.length; i++) {
        const rs = rockSpots[i];
        const topY = terrain.findTopGroundY(rs.cx);
        if (topY !== null) {
          const cy = topY - rs.ry * 0.22;
          const poly = terrain._makeRockPolygon(rs.cx, cy, rs.rx, rs.ry, rng);
          terrain._unionPolygonSdf(poly);
          terrain.solidOutcrops.push({ cx: rs.cx, cy, rx: rs.rx, ry: rs.ry, variant: i % 3, poly });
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
      terrain._carveEllipseSdf(W * 0.5, Math.min(wySurf - 55, platY + 175), 295 * sx, Math.min(138, (wySurf - platY) * 0.42), rng);
      const ledgeY = Math.max(175, platY - 245);
      terrain._unionFloatingLedgeSdf(W * 0.361, ledgeY, 165 * sx, 38);
      terrain._unionFloatingLedgeSdf(W * 0.639, ledgeY, 165 * sx, 38);
      terrain.floatingLedges.push(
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
      const lvl = terrain.customLevel || {};
      const preset = lvl.basePreset || 'flat_island';
      terrain.customBiomeStamps = [];
      switch (preset) {
        case 'blank':
          terrain.field.fill(-64);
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
            terrain._carveEllipseSdf(cx, cy, rx * sx, ry * (H / WORLD_H), cRng);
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
          terrain.applyCustomStroke(st);
        }
      }
      if (Array.isArray(lvl.boulders)) {
        for (const b of lvl.boulders) {
          terrain.addCustomBoulder(b);
        }
      }
      break;
    }

    default:
      break;
  }
}
