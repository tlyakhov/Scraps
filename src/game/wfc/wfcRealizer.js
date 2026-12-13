'use strict';

/**
 * WFC-to-SDF Terrain Geometry Realizer.
 *
 * Converts a collapsed discrete WFC tile grid into TerrainPhysics's continuous
 * 2D signed-distance field (SDF), sculpting material-specific silhouettes:
 *  - Masonry (concrete/brick): exact signed boxes (`sdRoundedBox`), sheer walls, bunkers
 *  - Organic (dirt/grass/wetlands): Hermite-blended rolling hills, ellipses, boulders
 *  - Crystalline (glass): faceted convex crystal spires & hexagonal geode polygons
 * Also synthesizes contiguous floating sky-platforms and snapped WFC light fixtures.
 */

import {
  WFC_CONFIG,
  WFC_TILE_CATALOG,
  getBiomeMaterialRule,
} from './wfcTileCatalog.js';

/**
 * Evaluates a signed-distance function for a rounded-corner rectangle (positive inside).
 */
function sdRoundedBox(px, py, cx, cy, hw, hh, cornerR) {
  const r = Math.min(cornerR, hw * 0.5, hh * 0.5);
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  const outDist = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inDist = Math.min(Math.max(dx, dy), 0);
  return r - (outDist + inDist);
}

/**
 * Builds a convex crystalline polygon (flat or pointed top + faceted angled underside)
 * for glass spires, crystal terraces, and floating crystal shards.
 */
function makeCrystalPolygon(cx, topY, halfW, height, spirePeak = 0) {
  if (spirePeak > 4) {
    return [
      [cx, topY - spirePeak],
      [cx + halfW * 0.72, topY + height * 0.2],
      [cx + halfW, topY + height * 0.58],
      [cx + halfW * 0.45, topY + height],
      [cx - halfW * 0.45, topY + height],
      [cx - halfW, topY + height * 0.58],
      [cx - halfW * 0.72, topY + height * 0.2],
    ];
  }
  return [
    [cx - halfW * 0.82, topY],
    [cx + halfW * 0.82, topY],
    [cx + halfW, topY + height * 0.36],
    [cx + halfW * 0.52, topY + height * 0.86],
    [cx, topY + height],
    [cx - halfW * 0.52, topY + height * 0.86],
    [cx - halfW, topY + height * 0.36],
  ];
}

/**
 * Builds a hexagonal crystalline geode cavity polygon for glass caverns.
 */
function makeHexGeodePolygon(cx, cy, rx, ry) {
  return [
    [cx - rx * 0.62, cy - ry],
    [cx + rx * 0.62, cy - ry],
    [cx + rx, cy - ry * 0.08],
    [cx + rx * 0.68, cy + ry],
    [cx - rx * 0.68, cy + ry],
    [cx - rx, cy - ry * 0.08],
  ];
}

/**
 * Realizes a solved WFC grid directly onto a TerrainPhysics instance:
 *  - Material-specific surface silhouettes (rectangular concrete/brick, rolling dirt/grass, crystalline glass)
 *  - Continuous mainland, multi-island ocean channels, and multi-tile floating platforms
 *  - Material-specific underground caverns (organic ellipses, rectangular bunkers, hexagonal crystal geodes)
 *  - Solid rock outcrops and WFC-placed light fixtures
 */
export function realizeWfcTerrain(terrain, wfcResult, biomePalette, rng) {
  const { gridCols, gridRows, tileW, tileH, skyTop, plan, biomeZones, colBiomes, grid } = wfcResult;
  const W = terrain.width;
  const H = terrain.height;
  const wySurf = terrain.waterY;
  const cols = terrain.cols;
  const rows = terrain.rows;

  terrain.archetype = plan.archetype;
  terrain.wfcTopology = plan.topology;
  terrain.biomeZones = biomeZones;
  terrain.cavernPockets = [];
  terrain.floatingLedges = [];
  terrain.solidOutcrops = [];
  terrain.wfcLights = [];
  terrain.wfcGrid = {
    cols: gridCols,
    rows: gridRows,
    tileW,
    tileH,
    skyTop,
    topology: plan.topology,
    archetype: plan.archetype,
    attemptsUsed: wfcResult.attemptsUsed,
    usedFallback: !!wfcResult.usedFallback,
    tiles: Array.from(grid, (tIdx) => WFC_TILE_CATALOG[tIdx].id),
    colBiomes: [...colBiomes],
  };

  // 1. Identify each column's grounded surface tile & base height from the collapsed WFC grid
  const colSurfRow = new Int16Array(gridCols);
  const colSurfTile = new Int16Array(gridCols);
  const colBaseY = new Float32Array(gridCols);
  const colJitter = new Float32Array(gridCols);
  colSurfRow.fill(-1);
  colSurfTile.fill(-1);

  for (let c = 0; c < gridCols; c++) {
    colJitter[c] = (rng() - 0.5) * 2;
    for (let r = 1; r < gridRows; r++) {
      const tIdx = grid[r * gridCols + c];
      const tile = WFC_TILE_CATALOG[tIdx];
      if (tile.solid && !tile.floating) {
        colSurfRow[c] = r;
        colSurfTile[c] = tIdx;
        // Surface baseline sits gently inside the collapsed surface tile
        colBaseY[c] = skyTop + r * tileH + tileH * 0.42;
        break;
      }
    }
    if (colSurfRow[c] === -1) {
      colBaseY[c] = wySurf + WFC_CONFIG.WATER_CHANNEL_DEPTH_PX;
    }
  }

  // Helper: evaluate material-specific surface Y at arbitrary world X across collapsed WFC columns
  const evalWfcSurfaceY = (wx) => {
    const fc = Math.max(0, Math.min(gridCols - 1e-4, wx / tileW));
    const c = Math.floor(fc);
    const u = fc - c; // local [0..1] inside tile c
    const surfR = colSurfRow[c];

    if (surfR === -1) {
      return wySurf + WFC_CONFIG.WATER_CHANNEL_DEPTH_PX;
    }

    const tile = WFC_TILE_CATALOG[colSurfTile[c]];
    const biome = colBiomes[c];
    const matRule = getBiomeMaterialRule(biome);
    const yCenter = colBaseY[c];
    const leftGrounded = c > 0 && colSurfRow[c - 1] !== -1;
    const rightGrounded = c < gridCols - 1 && colSurfRow[c + 1] !== -1;
    const yLeft = leftGrounded ? colBaseY[c - 1] : wySurf + WFC_CONFIG.WATER_CHANNEL_DEPTH_PX;
    const yRight = rightGrounded ? colBaseY[c + 1] : wySurf + WFC_CONFIG.WATER_CHANNEL_DEPTH_PX;

    const smooth = (t) => {
      const k = Math.max(0, Math.min(1, t));
      return k * k * (3 - 2 * k);
    };

    // Material-specific horizontal sculpting!
    switch (matRule.shapeFamily) {
      case 'rectangular': {
        // Concrete & Brick: crisp flat plateaus, sheer 90° seawalls, sharp stair steps & battlements!
        switch (tile.shapeKind) {
          case 'rect_wall_left':
            return u < 0.16 ? wySurf + WFC_CONFIG.WATER_CHANNEL_DEPTH_PX : yCenter;
          case 'rect_wall_right':
            return u > 0.84 ? wySurf + WFC_CONFIG.WATER_CHANNEL_DEPTH_PX : yCenter;
          case 'rect_step_up': {
            const hiY = Math.min(yCenter - tileH * 0.34, rightGrounded ? yRight : yCenter - 26);
            return u < 0.48 ? yCenter : hiY;
          }
          case 'rect_step_dn': {
            const hiY = Math.min(yCenter - tileH * 0.34, leftGrounded ? yLeft : yCenter - 26);
            return u < 0.52 ? hiY : yCenter;
          }
          case 'rect_battlement': {
            // Flat architectural deck with subtle crisp raised merlon blocks
            const merlon = (u > 0.12 && u < 0.34) || (u > 0.66 && u < 0.88) ? -14 : 0;
            return yCenter + merlon;
          }
          default:
            return yCenter;
        }
      }

      case 'crystalline': {
        // Glass: sharp piecewise-linear crystalline facets, diamond spires & angled prism bevels!
        const leftMid = leftGrounded ? (yCenter + yLeft) * 0.5 : wySurf + 48;
        const rightMid = rightGrounded ? (yCenter + yRight) * 0.5 : wySurf + 48;
        switch (tile.shapeKind) {
          case 'crystal_cliff_left':
            if (u < 0.22) return wySurf + WFC_CONFIG.WATER_CHANNEL_DEPTH_PX;
            if (u < 0.42) return yCenter + (1 - (u - 0.22) / 0.2) * 145;
            return yCenter - 18 * (1 - Math.abs((u - 0.7) / 0.3));
          case 'crystal_cliff_right':
            if (u > 0.78) return wySurf + WFC_CONFIG.WATER_CHANNEL_DEPTH_PX;
            if (u > 0.58) return yCenter + ((u - 0.58) / 0.2) * 145;
            return yCenter - 18 * (1 - Math.abs((u - 0.3) / 0.3));
          case 'crystal_spire': {
            // Sharp triangular crystal peak with crisp bevel shoulders
            const peakH = 38 + Math.abs(colJitter[c]) * 20;
            if (u < 0.5) {
              const t = u / 0.5;
              return leftMid + (yCenter - peakH - leftMid) * t;
            }
            const t = (u - 0.5) / 0.5;
            return yCenter - peakH + (rightMid - (yCenter - peakH)) * t;
          }
          case 'crystal_facet_up':
            return leftMid + (rightMid - leftMid) * u - (u > 0.35 && u < 0.72 ? 12 : 0);
          case 'crystal_facet_dn':
            return leftMid + (rightMid - leftMid) * u - (u > 0.28 && u < 0.65 ? 12 : 0);
          default: {
            // crystal_terrace: crisp chamfered flat top (great footing + beacon platform)
            if (u < 0.2) return leftMid + (yCenter - leftMid) * (u / 0.2);
            if (u > 0.8) return yCenter + (rightMid - yCenter) * ((u - 0.8) / 0.2);
            return yCenter;
          }
        }
      }

      case 'alpine': {
        // Snow & Ice: crisp windswept alpine ridges & swift slopes
        const leftMid = leftGrounded ? (yCenter + yLeft) * 0.5 : wySurf + 44;
        const rightMid = rightGrounded ? (yCenter + yRight) * 0.5 : wySurf + 44;
        if (tile.shapeKind === 'coast_left') {
          const rise = smooth(u / 0.62);
          return wySurf + 52 - rise * (wySurf + 52 - yCenter);
        }
        if (tile.shapeKind === 'coast_right') {
          const drop = smooth((1 - u) / 0.62);
          return wySurf + 52 - drop * (wySurf + 52 - yCenter);
        }
        const base = leftMid + (rightMid - leftMid) * smooth(u);
        const ridge = -Math.sin(u * Math.PI) * (tile.shapeKind === 'alpine_ridge' ? 24 : 12);
        return base + ridge;
      }

      default: {
        // Organic (grass, dirt, high_grass, shallow_water): lush rolling hills, smooth coastlines & basins!
        const leftMid = leftGrounded ? (yCenter + yLeft) * 0.5 : wySurf + 50;
        const rightMid = rightGrounded ? (yCenter + yRight) * 0.5 : wySurf + 50;
        if (tile.shapeKind === 'coast_left') {
          const rise = smooth((u - 0.08) / 0.68);
          return wySurf + 54 - rise * (wySurf + 54 - rightMid);
        }
        if (tile.shapeKind === 'coast_right') {
          const rise = smooth((0.92 - u) / 0.68);
          return wySurf + 54 - rise * (wySurf + 54 - leftMid);
        }
        const blend = smooth(u);
        const interpY = leftMid + (rightMid - leftMid) * blend;
        let hillCurve = 0;
        if (tile.shapeKind === 'hill_crest') {
          hillCurve = -Math.sin(u * Math.PI) * (22 + Math.abs(colJitter[c]) * 14) * matRule.hillAmplitude;
        } else if (tile.shapeKind === 'organic_basin') {
          hillCurve = Math.sin(u * Math.PI) * (biome === 'shallow_water' ? 26 : 18);
        } else {
          hillCurve = Math.sin(u * Math.PI * 2 + colJitter[c]) * 8 * matRule.hillAmplitude;
        }
        const fineRoll = Math.sin(wx * 0.019 + colJitter[c] * 2) * 5.5;
        return interpY + hillCurve + fineRoll;
      }
    }
  };

  // 2. Rasterize base WFC landmass into the 8px signed-distance field
  terrain.field.fill(-64);
  const surfCache = new Float32Array(cols);
  for (let gx = 1; gx < cols - 1; gx++) {
    const wx = terrain._gridToWorldX(gx);
    const rawSy = evalWfcSurfaceY(wx);
    surfCache[gx] = Math.max(skyTop - 16, Math.min(H + 24, rawSy));
  }

  for (let gy = 1; gy < rows - 1; gy++) {
    const wy = terrain._gridToWorldY(gy);
    const rowOff = gy * cols;
    const dBot = H - 2 - wy;
    for (let gx = 1; gx < cols - 1; gx++) {
      const sy = surfCache[gx];
      const dTop = wy - sy;
      terrain.field[rowOff + gx] = Math.max(-80, Math.min(80, Math.min(dTop, dBot)));
    }
  }

  // Reinforce crisp rectangular edges on masonry walls & crystalline facets along steep jumps
  for (let c = 0; c < gridCols; c++) {
    if (colSurfRow[c] === -1) continue;
    const tile = WFC_TILE_CATALOG[colSurfTile[c]];
    const mat = getBiomeMaterialRule(colBiomes[c]);
    if (mat.shapeFamily === 'crystalline' && tile.shapeKind === 'crystal_spire') {
      const cx = (c + 0.5) * tileW;
      const topY = colBaseY[c] - 12;
      const poly = makeCrystalPolygon(cx, topY, tileW * 0.44, tileH * 0.88, 30);
      terrain._unionPolygonSdf(poly);
    }
  }

  // 3. Carve material-specific underground caverns from collapsed WFC cavern tiles!
  const carvedCaverns = [];
  for (let r = 1; r < gridRows - 1; r++) {
    for (let c = 1; c < gridCols - 1; c++) {
      const tile = WFC_TILE_CATALOG[grid[r * gridCols + c]];
      if (!tile.carvesCavern) continue;

      const cx = (c + 0.5) * tileW + (rng() - 0.5) * tileW * 0.22;
      const gx = Math.max(1, Math.min(cols - 2, Math.round(cx / terrain.cellSize) + 1));
      const sy = surfCache[gx];
      const availThick = wySurf - sy;
      if (availThick < 200) continue;

      const rx = WFC_CONFIG.CAVERN_MIN_HALF_W + rng() * 34;
      const ry = WFC_CONFIG.CAVERN_MIN_HALF_H + rng() * 22;
      const minCy = sy + ry + WFC_CONFIG.CAVERN_MIN_ROOF_PX;
      const maxCy = wySurf - ry - WFC_CONFIG.CAVERN_MIN_FLOOR_PX;
      if (maxCy <= minCy + 6) continue;

      const rawCy = skyTop + (r + 0.5) * tileH;
      const cy = Math.max(minCy, Math.min(maxCy, rawCy));

      const tooClose = carvedCaverns.some(
        (o) => Math.hypot(o.cx - cx, o.cy - cy) < (o.rx + rx) * 0.62
      );
      if (tooClose) continue;

      switch (tile.shapeKind) {
        case 'rect_bunker': {
          // Crisp rectangular concrete/brick underground chamber with flat walkable floor!
          carveRoundedBoxSdf(terrain, cx, cy, rx * 1.04, ry * 0.96, 8);
          break;
        }
        case 'crystal_geode': {
          // Faceted hexagonal crystal geode chamber!
          const hexPoly = makeHexGeodePolygon(cx, cy, rx * 1.05, ry * 1.02);
          carvePolygonSdf(terrain, hexPoly);
          break;
        }
        default: {
          // Organic rounded swiss-cheese grotto!
          terrain._carveEllipseSdf(cx, cy, rx, ry, rng);
          break;
        }
      }

      carvedCaverns.push({ cx, cy, rx, ry, shapeKind: tile.shapeKind, col: c, row: r });
      terrain.cavernPockets.push({ cx, cy, rx, ry, style: tile.shapeKind });

      // Occasional angled entrance skylight/mouth on organic & crystal caverns
      if (rng() < (plan.archetype === 'swiss_cheese' ? 0.52 : 0.34)) {
        const dir = rng() < 0.5 ? -1 : 1;
        const mx = cx + dir * rx * 0.82;
        const my = cy - ry * 0.3;
        if (my < wySurf - 68) {
          terrain._carveEllipseSdf(mx, my, rx * 0.45, ry * 0.42, rng);
        }
      }
    }
  }

  // Guarantee minimum cavern pockets when thick islands exist (especially for swiss_cheese archetype!)
  const minWantedPockets = plan.archetype === 'swiss_cheese' ? 6 : 3;
  if (terrain.cavernPockets.length < minWantedPockets) {
    for (let attempt = 0; attempt < 28 && terrain.cavernPockets.length < minWantedPockets; attempt++) {
      const c = 2 + Math.floor(rng() * Math.max(1, gridCols - 4));
      if (colSurfRow[c] === -1) continue;
      const cx = (c + 0.5) * tileW + (rng() - 0.5) * tileW * 0.3;
      const gx = Math.max(1, Math.min(cols - 2, Math.round(cx / terrain.cellSize) + 1));
      const sy = surfCache[gx];
      if (wySurf - sy < 205) continue;
      const rx = WFC_CONFIG.CAVERN_MIN_HALF_W + rng() * 34;
      const ry = WFC_CONFIG.CAVERN_MIN_HALF_H + rng() * 20;
      const minCy = sy + ry + WFC_CONFIG.CAVERN_MIN_ROOF_PX;
      const maxCy = wySurf - ry - WFC_CONFIG.CAVERN_MIN_FLOOR_PX;
      if (maxCy <= minCy + 8) continue;
      const cy = minCy + rng() * (maxCy - minCy);
      if (terrain.cavernPockets.some((o) => Math.hypot(o.cx - cx, o.cy - cy) < (o.rx + rx) * 0.62)) {
        continue;
      }
      const mat = getBiomeMaterialRule(colBiomes[c]);
      if (mat.shapeFamily === 'rectangular') {
        carveRoundedBoxSdf(terrain, cx, cy, rx, ry * 0.95, 8);
      } else if (mat.shapeFamily === 'crystalline') {
        carvePolygonSdf(terrain, makeHexGeodePolygon(cx, cy, rx, ry));
      } else {
        terrain._carveEllipseSdf(cx, cy, rx, ry, rng);
      }
      terrain.cavernPockets.push({ cx, cy, rx, ry, style: mat.shapeFamily });
    }
  }

  // Connect adjacent cavern chambers cleanly into navigable passages
  for (let i = 0; i < terrain.cavernPockets.length - 1; i++) {
    const a = terrain.cavernPockets[i];
    const b = terrain.cavernPockets[i + 1];
    const dist = Math.hypot(b.cx - a.cx, b.cy - a.cy);
    if (dist > 110 && dist < 310 && rng() < 0.5) {
      const mx = (a.cx + b.cx) * 0.5;
      const my = (a.cy + b.cy) * 0.5;
      if (my < wySurf - 74) {
        terrain._carveEllipseSdf(mx, my, 46, 36, rng);
      }
    }
  }

  // 4. Realize contiguous WFC floating platform runs with material-specific shapes!
  const safePalette = Array.isArray(biomePalette) && biomePalette.length > 0 ? biomePalette : ['grass'];
  let floatRunIndex = 0;
  for (let r = 1; r < gridRows - 1; r++) {
    let c = 0;
    while (c < gridCols) {
      const tile = WFC_TILE_CATALOG[grid[r * gridCols + c]];
      if (!tile.floating) {
        c++;
        continue;
      }
      const runStart = c;
      while (c < gridCols && WFC_TILE_CATALOG[grid[r * gridCols + c]].floating) {
        c++;
      }
      const runEnd = c - 1;
      const spanCols = runEnd - runStart + 1;
      const lx = ((runStart + runEnd + 1) * 0.5) * tileW;
      const lw = Math.max(76, spanCols * tileW * 0.46);
      const rawLy = skyTop + r * tileH + tileH * 0.34;

      // Ensure generous clearance above lower ground & water
      let minGroundBelow = wySurf;
      const x0 = Math.max(24, lx - lw);
      const x1 = Math.min(W - 24, lx + lw);
      for (let sx = x0; sx <= x1; sx += 24) {
        const gx = Math.max(1, Math.min(cols - 2, Math.round(sx / terrain.cellSize) + 1));
        if (surfCache[gx] < minGroundBelow) minGroundBelow = surfCache[gx];
      }

      const maxAllowedLy = Math.min(
        wySurf - WFC_CONFIG.FLOAT_MIN_WATER_CLEARANCE_PX,
        minGroundBelow - WFC_CONFIG.FLOAT_MIN_CLEARANCE_PX
      );
      const ly = Math.max(skyTop + 26, Math.min(maxAllowedLy, rawLy));
      if (ly > maxAllowedLy + 6) continue;

      // Choose platform biome (contrasting glass/masonry/organic from map palette!)
      let platBiome = colBiomes[Math.floor((runStart + runEnd) * 0.5)];
      if (safePalette.length > 1) {
        if (safePalette.includes('glass') && floatRunIndex === 0) {
          platBiome = 'glass';
        } else {
          platBiome = safePalette[(floatRunIndex + 1) % safePalette.length];
        }
      }
      const matRule = getBiomeMaterialRule(platBiome);
      const lh =
        matRule.shapeFamily === 'rectangular'
          ? 34 + rng() * 12
          : matRule.shapeFamily === 'crystalline'
            ? 42 + rng() * 14
            : 32 + rng() * 16;

      switch (matRule.shapeFamily) {
        case 'rectangular': {
          // Crisp rectangular concrete/brick floating sky-slab!
          unionRoundedBoxSdf(terrain, lx, ly + lh * 0.48, lw, lh * 0.5, 4);
          break;
        }
        case 'crystalline': {
          // Faceted diamond/hexagonal floating crystal shard with flat walkable top!
          const poly = makeCrystalPolygon(lx, ly, lw, lh * 1.15, 0);
          terrain._unionPolygonSdf(poly);
          break;
        }
        default: {
          // Organic rounded floating earth island!
          terrain._unionFloatingLedgeSdf(lx, ly, lw, lh);
          break;
        }
      }

      terrain.floatingLedges.push({
        lx,
        ly,
        lw,
        lh,
        biome: platBiome,
        shapeFamily: matRule.shapeFamily,
        gridRow: r,
        colStart: runStart,
        colEnd: runEnd,
      });
      floatRunIndex++;
    }
  }

  // 5. Realize WFC solid rock outcrops from collapsed boulder-ridge tiles
  const placedOutcropXs = [];
  for (let r = 1; r < gridRows; r++) {
    for (let c = 1; c < gridCols - 1; c++) {
      const tile = WFC_TILE_CATALOG[grid[r * gridCols + c]];
      if (tile.element?.category !== 'boulder') continue;
      const cx = Math.round((c + 0.5) * tileW + (rng() - 0.5) * tileW * 0.28);
      if (placedOutcropXs.some((px) => Math.abs(px - cx) < 140)) continue;
      const expectedY = colBaseY[c];
      const surfaces = terrain.findAllGroundSurfaces(cx);
      let topY = null;
      let bestDist = Infinity;
      for (let si = 0; si < surfaces.length; si++) {
        const d = Math.abs(surfaces[si].y - expectedY);
        if (d < tileH * 1.1 && d < bestDist) {
          bestDist = d;
          topY = surfaces[si].y;
        }
      }
      if (topY === null || topY > wySurf - 64 || topY < skyTop + 16) continue;
      const yL = terrain.findGroundNear(cx - 20, topY, 22, 22);
      const yR = terrain.findGroundNear(cx + 20, topY, 22, 22);
      if (yL === null || yR === null || Math.abs(yL - yR) > 20) continue;

      const rx = 21 + rng() * 13;
      const ry = 17 + rng() * 10;
      const cy = topY - ry * 0.24;
      const variant = Math.floor(rng() * 3);
      const poly = terrain._makeRockPolygon(cx, cy, rx, ry, rng);
      terrain._unionPolygonSdf(poly);
      placedOutcropXs.push(cx);
      terrain.solidOutcrops.push({ cx, cy, rx, ry, variant, poly });
    }
  }

  // 6. Realize WFC-placed terrain light fixtures directly from collapsed light_* tiles!
  const addWfcLight = (x, y, kind, biome, slope, onFloatingPlatform, col, row) => {
    if (terrain.wfcLights.length >= WFC_CONFIG.MAX_LIGHTS) return false;
    if (
      terrain.wfcLights.some(
        (lt) => Math.hypot(lt.x - x, lt.y - y) < WFC_CONFIG.MIN_LIGHT_SPACING_PX
      )
    ) {
      return false;
    }
    terrain.wfcLights.push({
      x: Math.round(x),
      y: Math.round(y),
      kind,
      biome,
      slope,
      flipX: rng() < 0.5,
      onFloatingPlatform: !!onFloatingPlatform,
      gridCol: col,
      gridRow: row,
    });
    return true;
  };

  for (let r = 1; r < gridRows - 1; r++) {
    for (let c = 1; c < gridCols - 1; c++) {
      const tile = WFC_TILE_CATALOG[grid[r * gridCols + c]];
      if (tile.element?.category !== 'light') continue;

      const belowTile = WFC_TILE_CATALOG[grid[(r + 1) * gridCols + c]];
      const onFloating = !!belowTile.floating;
      const x = (c + 0.5) * tileW + (rng() - 0.5) * tileW * 0.24;

      // Scan downward from the light tile's vertical band to snap flush onto the supporting surface
      let y = null;
      if (onFloating) {
        const ledge = terrain.floatingLedges.find(
          (l) => l.gridRow === r + 1 && c >= l.colStart && c <= l.colEnd
        );
        if (ledge) {
          const scanStart = Math.max(80, Math.round(ledge.ly - 28));
          const scanEnd = Math.round(ledge.ly + ledge.lh + 12);
          for (let sy = scanStart; sy <= scanEnd; sy++) {
            if (terrain.isSolid(x, sy) && !terrain.isSolid(x, sy - 1)) {
              y = sy;
              break;
            }
          }
          if (y !== null) {
            const b = ledge.biome || colBiomes[c];
            const kind = pickMaterialLightKind(b, tile.element.kind, rng);
            addWfcLight(x, y, kind, b, 0, true, c, r);
          }
        }
      } else {
        const expectedY = colBaseY[c];
        const surfaces = terrain.findAllGroundSurfaces(x);
        let bestY = null;
        let bestDist = Infinity;
        for (let si = 0; si < surfaces.length; si++) {
          const sy = surfaces[si].y;
          const d = Math.abs(sy - expectedY);
          if (d < tileH * 1.1 && d < bestDist) {
            bestDist = d;
            bestY = sy;
          }
        }
        const topY = bestY !== null ? bestY : terrain.findTopGroundY(x);
        if (
          topY !== null &&
          topY < wySurf - 34 &&
          topY > skyTop - 10 &&
          !terrain.isSolid(x, topY - 24) &&
          !terrain.isSolid(x, topY - 48)
        ) {
          const yL = terrain.findGroundNear(x - 12, topY, 20, 20);
          const yR = terrain.findGroundNear(x + 12, topY, 20, 20);
          const slope =
            yL !== null && yR !== null && Math.abs(yL - yR) <= 22
              ? Math.atan2(yR - yL, 24)
              : 0;
          const b = colBiomes[c];
          const kind = pickMaterialLightKind(b, tile.element.kind, rng);
          addWfcLight(x, topY, kind, b, slope, false, c, r);
        }
      }
    }
  }

  // Ensure every floating platform & large island has good nighttime visibility if WFC rolled sparse lights
  const minDesiredLights = Math.max(5, Math.min(10, Math.round(W / 380)));
  if (terrain.wfcLights.length < minDesiredLights) {
    for (let c = 2; c < gridCols - 2 && terrain.wfcLights.length < minDesiredLights; c += 2) {
      if (colSurfRow[c] === -1) continue;
      const x = (c + 0.5) * tileW;
      const expectedY = colBaseY[c];
      const surfaces = terrain.findAllGroundSurfaces(x);
      let topY = null;
      let bestDist = Infinity;
      for (let si = 0; si < surfaces.length; si++) {
        const d = Math.abs(surfaces[si].y - expectedY);
        if (d < tileH * 1.1 && d < bestDist) {
          bestDist = d;
          topY = surfaces[si].y;
        }
      }
      if (
        topY === null ||
        topY > wySurf - 36 ||
        topY < skyTop ||
        terrain.isSolid(x, topY - 24) ||
        terrain.isSolid(x, topY - 48)
      ) {
        continue;
      }
      const b = colBiomes[c];
      const kind = pickMaterialLightKind(b, null, rng);
      addWfcLight(x, topY, kind, b, 0, false, c, Math.max(1, colSurfRow[c] - 1));
    }
  }
}

function pickMaterialLightKind(biome, wfcHint, rng) {
  const rule = getBiomeMaterialRule(biome);
  const lw = rule.lightWeights || {};
  if (wfcHint && (lw[wfcHint] || 0) > 0) return wfcHint;
  const entries = Object.entries(lw).filter(([, w]) => w > 0);
  if (!entries.length) return 'lantern';
  const total = entries.reduce((acc, [, w]) => acc + w, 0);
  let p = rng() * total;
  for (const [k, w] of entries) {
    p -= w;
    if (p <= 0) return k;
  }
  return entries[0][0];
}

function unionRoundedBoxSdf(terrain, cx, cy, hw, hh, cornerR) {
  const pad = terrain.cellSize * 2.5;
  const gx0 = Math.max(1, Math.floor((cx - hw - pad) / terrain.cellSize) + 1);
  const gx1 = Math.min(terrain.cols - 2, Math.ceil((cx + hw + pad) / terrain.cellSize) + 1);
  const gy0 = Math.max(1, Math.floor((cy - hh - pad) / terrain.cellSize) + 1);
  const gy1 = Math.min(terrain.rows - 2, Math.ceil((cy + hh + pad) / terrain.cellSize) + 1);

  for (let gy = gy0; gy <= gy1; gy++) {
    const wy = terrain._gridToWorldY(gy);
    const rowOff = gy * terrain.cols;
    for (let gx = gx0; gx <= gx1; gx++) {
      const wx = terrain._gridToWorldX(gx);
      const sdf = sdRoundedBox(wx, wy, cx, cy, hw, hh, cornerR);
      const idx = rowOff + gx;
      if (sdf > terrain.field[idx]) {
        terrain.field[idx] = Math.min(80, sdf);
      }
    }
  }
}

function carveRoundedBoxSdf(terrain, cx, cy, hw, hh, cornerR) {
  const pad = terrain.cellSize * 2.5;
  const gx0 = Math.max(1, Math.floor((cx - hw - pad) / terrain.cellSize) + 1);
  const gx1 = Math.min(terrain.cols - 2, Math.ceil((cx + hw + pad) / terrain.cellSize) + 1);
  const gy0 = Math.max(1, Math.floor((cy - hh - pad) / terrain.cellSize) + 1);
  const gy1 = Math.min(terrain.rows - 2, Math.ceil((cy + hh + pad) / terrain.cellSize) + 1);

  for (let gy = gy0; gy <= gy1; gy++) {
    const wy = terrain._gridToWorldY(gy);
    const rowOff = gy * terrain.cols;
    for (let gx = gx0; gx <= gx1; gx++) {
      const wx = terrain._gridToWorldX(gx);
      // Negative inside the carved chamber, positive outside
      const sdfOutside = -sdRoundedBox(wx, wy, cx, cy, hw, hh, cornerR);
      const idx = rowOff + gx;
      if (sdfOutside < terrain.field[idx]) {
        terrain.field[idx] = Math.max(-80, sdfOutside);
      }
    }
  }
}

function carvePolygonSdf(terrain, poly) {
  let minX = terrain.width;
  let maxX = 0;
  let minY = terrain.height;
  let maxY = 0;
  for (const [px, py] of poly) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const pad = terrain.cellSize * 2.5;
  const gx0 = Math.max(1, Math.floor((minX - pad) / terrain.cellSize) + 1);
  const gx1 = Math.min(terrain.cols - 2, Math.ceil((maxX + pad) / terrain.cellSize) + 1);
  const gy0 = Math.max(1, Math.floor((minY - pad) / terrain.cellSize) + 1);
  const gy1 = Math.min(terrain.rows - 2, Math.ceil((maxY + pad) / terrain.cellSize) + 1);

  for (let gy = gy0; gy <= gy1; gy++) {
    const wy = terrain._gridToWorldY(gy);
    const rowOff = gy * terrain.cols;
    for (let gx = gx0; gx <= gx1; gx++) {
      const wx = terrain._gridToWorldX(gx);
      // _signedDistanceToPolygon is positive inside poly; negate to carve air!
      const sdfOutside = -terrain._signedDistanceToPolygon(wx, wy, poly);
      const idx = rowOff + gx;
      if (sdfOutside < terrain.field[idx]) {
        terrain.field[idx] = Math.max(-80, sdfOutside);
      }
    }
  }
}
