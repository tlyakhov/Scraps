'use strict';

import { createSuite, assert, assertEqual } from './testHarness.mjs';
import { TerrainPhysics, createSeededRng } from '../src/game/terrainPhysics.js';
import {
  WFC_CONFIG,
  WFC_TOPOLOGIES,
  WFC_MATERIAL_GROUPS,
  WFC_TILE_CATALOG,
  getBiomeMaterialRule,
  solveWfcTerrainGrid,
} from '../src/game/wfcTerrainGenerator.js';

export const suite = createSuite('WFC Terrain Generation');
const { test } = suite;

const TILE_BY_ID = new Map(WFC_TILE_CATALOG.map((t) => [t.id, t]));

/**
 * Counts distinct above-water grounded islands by scanning columns across [0..width]
 * excluding suspended floating ledges.
 */
function countGroundedIslands(terrain) {
  const step = 16;
  const wy = terrain.waterY - 12;
  let islands = 0;
  let inLand = false;
  for (let x = step; x < terrain.width - step; x += step) {
    // Check solid grounded rock near waterline (ignoring sky floating platforms)
    const grounded = terrain.isSolid(x, wy) || terrain.isSolid(x, wy - 28);
    if (grounded && !inLand) {
      islands++;
      inLand = true;
    } else if (!grounded && inLand) {
      inLand = false;
    }
  }
  return islands;
}

test('WFC solver produces deterministic identical collapsed grids for the same seed', () => {
  const a = solveWfcTerrainGrid({
    width: 2880,
    height: 1340,
    waterY: 1215,
    forcedArchetype: 'random',
    biomePalette: ['grass', 'concrete', 'glass'],
    rng: createSeededRng(424242),
  });
  const b = solveWfcTerrainGrid({
    width: 2880,
    height: 1340,
    waterY: 1215,
    forcedArchetype: 'random',
    biomePalette: ['grass', 'concrete', 'glass'],
    rng: createSeededRng(424242),
  });
  assertEqual(a.usedFallback, false, 'WFC solved via true constraint propagation (no fallback)');
  assertEqual(a.gridCols, b.gridCols, 'Same grid column count');
  assertEqual(a.gridRows, b.gridRows, 'Same grid row count');
  assertEqual(a.plan.archetype, b.plan.archetype, 'Same resolved archetype');
  assertEqual(a.plan.topology, b.plan.topology, 'Same resolved topology');
  for (let i = 0; i < a.grid.length; i++) {
    assert(a.grid[i] >= 0 && a.grid[i] < WFC_TILE_CATALOG.length, `Cell ${i} collapsed to valid tile`);
    assertEqual(a.grid[i], b.grid[i], `Cell ${i} deterministic match`);
  }
});

test('Concrete and brick zones collapse masonry tiles and sculpt rectangular flat-topped profiles', () => {
  const terrain = new TerrainPhysics(31337, {
    layout: 'random',
    archetype: 'classic_hills',
    biomePalette: ['concrete', 'brick'],
    themeId: 'meadow',
  });

  const masonryRule = getBiomeMaterialRule('concrete');
  const brickRule = getBiomeMaterialRule('brick');
  assertEqual(masonryRule.group, WFC_MATERIAL_GROUPS.MASONRY, 'Concrete uses masonry WFC group');
  assertEqual(brickRule.group, WFC_MATERIAL_GROUPS.MASONRY, 'Brick uses masonry WFC group');
  assert(masonryRule.contourSmoothness <= 0.15, 'Concrete preserves crisp rectangular corners');

  const { cols, rows, tiles } = terrain.wfcGrid;
  let masonrySurfaceCount = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tile = TILE_BY_ID.get(tiles[r * cols + c]);
      if (tile.category === 'surface') {
        assertEqual(
          tile.group,
          WFC_MATERIAL_GROUPS.MASONRY,
          `Masonry map collapsed masonry surface tile (${tile.id})`
        );
        masonrySurfaceCount++;
      }
    }
  }
  assert(masonrySurfaceCount >= 10, `Expected >= 10 masonry surface tiles, got ${masonrySurfaceCount}`);

  // Measure flatness across grounded top surface: rectangular decks should have a high share of flat spans
  let samples = 0;
  let flatSamples = 0;
  for (let x = 220; x < terrain.width - 220; x += 16) {
    const y0 = terrain.findTopGroundY(x);
    const y1 = terrain.findTopGroundY(x + 12);
    if (y0 === null || y1 === null || y0 > terrain.waterY - 40) continue;
    // Skip floating ledges so we measure the grounded masonry roofline
    if (terrain.floatingLedges.some((l) => Math.abs(x - l.lx) <= l.lw + 12 && Math.abs(y0 - l.ly) < 40)) {
      continue;
    }
    samples++;
    if (Math.abs(y1 - y0) <= 1.5) flatSamples++;
  }
  const flatRatio = samples > 0 ? flatSamples / samples : 0;
  assert(
    flatRatio >= 0.65,
    `Concrete/brick terrain should be predominantly flat/rectangular (flatRatio=${flatRatio.toFixed(2)})`
  );
});

test('Dirt and grass zones collapse organic tiles and produce smooth rolling hills', () => {
  const terrain = new TerrainPhysics(5150, {
    layout: 'random',
    archetype: 'classic_hills',
    biomePalette: ['grass', 'dirt'],
    themeId: 'meadow',
  });

  assertEqual(getBiomeMaterialRule('grass').group, WFC_MATERIAL_GROUPS.ORGANIC, 'Grass is organic');
  assertEqual(getBiomeMaterialRule('dirt').group, WFC_MATERIAL_GROUPS.ORGANIC, 'Dirt is organic');
  assert(getBiomeMaterialRule('grass').contourSmoothness >= 0.95, 'Grass uses full rolling smoothing');

  const { cols, rows, tiles } = terrain.wfcGrid;
  let organicSurfaceCount = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tile = TILE_BY_ID.get(tiles[r * cols + c]);
      if (tile.category === 'surface') {
        assertEqual(
          tile.group,
          WFC_MATERIAL_GROUPS.ORGANIC,
          `Organic map collapsed organic surface tile (${tile.id})`
        );
        organicSurfaceCount++;
      }
    }
  }
  assert(organicSurfaceCount >= 10, `Expected >= 10 organic surface tiles, got ${organicSurfaceCount}`);

  // Verify rolling hills vary smoothly in elevation without harsh flat stair-stepping
  let slopedSamples = 0;
  let totalSamples = 0;
  for (let x = 260; x < terrain.width - 260; x += 20) {
    const y0 = terrain.findTopGroundY(x);
    const y1 = terrain.findTopGroundY(x + 14);
    if (y0 === null || y1 === null || y0 > terrain.waterY - 40) continue;
    totalSamples++;
    const dy = Math.abs(y1 - y0);
    if (dy >= 1 && dy <= 16) slopedSamples++;
  }
  assert(
    totalSamples > 30 && slopedSamples / totalSamples >= 0.35,
    `Organic dirt/grass should form rolling slopes (${slopedSamples}/${totalSamples})`
  );
});

test('Glass zones collapse crystalline tiles with angular spire facets and minimal contour smoothing', () => {
  const terrain = new TerrainPhysics(8088, {
    layout: 'random',
    archetype: 'classic_hills',
    biomePalette: ['glass'],
    themeId: 'meadow',
  });

  const glassRule = getBiomeMaterialRule('glass');
  assertEqual(glassRule.group, WFC_MATERIAL_GROUPS.CRYSTALLINE, 'Glass uses crystalline WFC group');
  assert(glassRule.contourSmoothness <= 0.1, 'Glass keeps razor-sharp crystalline contours');

  const { cols, rows, tiles } = terrain.wfcGrid;
  let crystalSurface = 0;
  let spireOrTerrace = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tile = TILE_BY_ID.get(tiles[r * cols + c]);
      if (tile.category === 'surface') {
        assertEqual(tile.group, WFC_MATERIAL_GROUPS.CRYSTALLINE, `Glass collapsed ${tile.id}`);
        crystalSurface++;
        if (tile.id === 'cry_spire' || tile.id === 'cry_terrace') spireOrTerrace++;
      }
    }
  }
  assert(crystalSurface >= 10, `Expected >= 10 crystalline surface tiles, got ${crystalSurface}`);
  assert(spireOrTerrace >= 3, `Expected crystalline spires/terraces, got ${spireOrTerrace}`);
  assert(terrain.hasGlassBiome(), 'TerrainPhysics reports glass biome active');
});

test('Random WFC generation naturally produces continuous terrain, multiple islands, and floating platforms', () => {
  const seenTopologies = new Set();
  let multiIslandMaps = 0;
  let continuousMaps = 0;
  let mapsWithFloatingPlatforms = 0;

  for (let i = 0; i < 24; i++) {
    const terrain = new TerrainPhysics(9000 + i * 211, {
      layout: 'random',
      themeId: 'meadow',
    });
    assertEqual(
      terrain.wfcGrid.usedFallback,
      false,
      `Seed ${9000 + i * 211} solved cleanly via WFC without fallback`
    );
    seenTopologies.add(terrain.wfcTopology);
    const islands = countGroundedIslands(terrain);
    if (terrain.wfcTopology === WFC_TOPOLOGIES.CONTINUOUS && islands === 1) {
      continuousMaps++;
    }
    if (terrain.wfcTopology === WFC_TOPOLOGIES.MULTI_ISLAND && islands >= 2) {
      multiIslandMaps++;
    }
    if (terrain.floatingLedges.length >= 1) {
      mapsWithFloatingPlatforms++;
    }
  }

  assert(seenTopologies.has(WFC_TOPOLOGIES.CONTINUOUS), 'Random maps include continuous topology');
  assert(seenTopologies.has(WFC_TOPOLOGIES.MULTI_ISLAND), 'Random maps include multi_island topology');
  assert(
    seenTopologies.has(WFC_TOPOLOGIES.FLOATING_ISLANDS),
    'Random maps include floating_islands topology'
  );
  assert(continuousMaps >= 3, `Expected >= 3 single-landmass continuous maps (got ${continuousMaps})`);
  assert(multiIslandMaps >= 2, `Expected >= 2 multi-island water-separated maps (got ${multiIslandMaps})`);
  assert(
    mapsWithFloatingPlatforms >= 18,
    `Expected >= 18/24 maps with floating platforms (got ${mapsWithFloatingPlatforms}/24)`
  );
});

test('Archipelago archetype generates multiple distinct water-separated islands', () => {
  const terrain = new TerrainPhysics(12345, {
    layout: 'random',
    archetype: 'archipelago',
    themeId: 'meadow',
  });
  assertEqual(terrain.wfcTopology, WFC_TOPOLOGIES.MULTI_ISLAND, 'Archipelago selects multi_island');
  const islands = countGroundedIslands(terrain);
  assert(islands >= 2 && islands <= 4, `Expected 2..4 distinct islands in water, got ${islands}`);
});

test('Floating platforms archetype suspends multiple walkable sky platforms above open air', () => {
  const terrain = new TerrainPhysics(54321, {
    layout: 'random',
    archetype: 'floating_platforms',
    themeId: 'meadow',
  });
  assertEqual(
    terrain.wfcTopology,
    WFC_TOPOLOGIES.FLOATING_ISLANDS,
    'floating_platforms selects floating_islands topology'
  );
  assert(
    terrain.floatingLedges.length >= 2,
    `Expected >= 2 floating platforms, got ${terrain.floatingLedges.length}`
  );
  for (const ledge of terrain.floatingLedges) {
    assert(ledge.ly < terrain.waterY - 120, `Floating platform well above water (ly=${ledge.ly})`);
    // Confirm open air underneath the floating platform
    const underY = ledge.ly + ledge.lh + 26;
    assert(
      !terrain.isSolid(ledge.lx, underY),
      `Open air beneath floating platform at (${ledge.lx.toFixed(0)}, ${underY.toFixed(0)})`
    );
  }
});

test('WFC enforces light-tile socket adjacency (grounded on surface, never horizontally adjacent)', () => {
  let totalWfcLightTiles = 0;

  for (let i = 0; i < 8; i++) {
    const terrain = new TerrainPhysics(22000 + i * 97, {
      layout: 'random',
      themeId: 'meadow',
    });
    const { cols, rows, tiles } = terrain.wfcGrid;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tile = TILE_BY_ID.get(tiles[r * cols + c]);
        if (tile.category !== 'light') continue;
        totalWfcLightTiles++;

        // Socket rule 1: tile directly below MUST be a SURFACE tile
        assert(r + 1 < rows, 'Light tile is not on bottom row');
        const below = TILE_BY_ID.get(tiles[(r + 1) * cols + c]);
        assertEqual(below.sockets.N, 'SURFACE', `Light tile (${tile.id}) sits on SURFACE (got ${below.id})`);

        // Socket rule 2: horizontally adjacent tiles must NEVER also be light tiles
        if (c > 0) {
          const left = TILE_BY_ID.get(tiles[r * cols + (c - 1)]);
          assert(left.category !== 'light', 'No two WFC light tiles collapse horizontally adjacent');
        }
        if (c + 1 < cols) {
          const right = TILE_BY_ID.get(tiles[r * cols + (c + 1)]);
          assert(right.category !== 'light', 'No two WFC light tiles collapse horizontally adjacent');
        }
      }
    }
  }

  assert(
    totalWfcLightTiles >= 16,
    `WFC should collapse plenty of native light element tiles across 8 maps (got ${totalWfcLightTiles})`
  );
});

test('Realized WFC light fixtures match local biome material, spacing, and ground clearance', () => {
  const glassTerrain = new TerrainPhysics(7771, {
    layout: 'random',
    biomePalette: ['glass'],
    themeId: 'meadow',
  });
  assert(glassTerrain.wfcLights.length >= 4, `Glass map generated >= 4 WFC lights (got ${glassTerrain.wfcLights.length})`);
  for (const lt of glassTerrain.wfcLights) {
    assertEqual(lt.kind, 'crystal', 'Glass terrain receives crystal beacons from WFC');
    assert(lt.y < glassTerrain.waterY - 24, `Light above water (y=${lt.y})`);
    assert(!glassTerrain.isSolid(lt.x, lt.y - 24), `Clear air above light at (${lt.x}, ${lt.y})`);
  }

  const masonryTerrain = new TerrainPhysics(7772, {
    layout: 'random',
    biomePalette: ['concrete'],
    themeId: 'meadow',
  });
  assert(masonryTerrain.wfcLights.length >= 4, 'Concrete map generated >= 4 WFC lights');
  for (const lt of masonryTerrain.wfcLights) {
    assert(
      lt.kind === 'streetlamp' || lt.kind === 'lantern',
      `Concrete terrain receives streetlamp/lantern (got ${lt.kind})`
    );
  }

  // Verify minimum spacing across all WFC lights
  for (let i = 0; i < masonryTerrain.wfcLights.length; i++) {
    for (let j = i + 1; j < masonryTerrain.wfcLights.length; j++) {
      const a = masonryTerrain.wfcLights[i];
      const b = masonryTerrain.wfcLights[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      assert(
        d >= WFC_CONFIG.MIN_LIGHT_SPACING_PX - 2,
        `WFC lights respect min spacing (${d.toFixed(1)}px)`
      );
    }
  }
});

test('WFC generates valid 4-team spawn points across all major topologies quickly', () => {
  const start = Date.now();
  for (const archetype of ['classic_hills', 'archipelago', 'floating_platforms', 'swiss_cheese']) {
    const terrain = new TerrainPhysics(30303, {
      layout: 'random',
      archetype,
      themeId: 'meadow',
    });
    const spawns = terrain.findMultiTeamSpawnPoints([
      { slotId: 'teamA', count: 3, spread: 0.85 },
      { slotId: 'teamB', count: 3, spread: 0.85 },
      { slotId: 'teamC', count: 3, spread: 0.85 },
      { slotId: 'teamD', count: 3, spread: 0.85 },
    ]);
    const all = [...spawns.teamA, ...spawns.teamB, ...spawns.teamC, ...spawns.teamD];
    assertEqual(all.length, 12, `${archetype}: found all 12 spawn points for 4 teams`);
    for (const pt of all) {
      assert(pt.y < terrain.waterY - 36, `${archetype}: spawn safely above water`);
      assert(!terrain.isSolid(pt.x, pt.y - 24), `${archetype}: spawn headroom clear`);
    }
  }
  const elapsed = Date.now() - start;
  assert(elapsed < 1500, `4 full Standard WFC terrains + spawns generated swiftly (${elapsed}ms)`);
});

if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) throw new Error(`${res.failed} test(s) failed in ${suite.name}`);
}
