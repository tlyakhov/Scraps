'use strict';

/**
 * Modular Wave Function Collapse (WFC) Terrain Tile Catalog & Material Rules.
 *
 * Defines socket constraints and tile prototypes across four material families:
 * organic hills, alpine ridges, rectangular masonry, and faceted crystalline glass,
 * plus floating sky-platforms and grounded landscape light fixtures.
 */

export const WFC_CONFIG = Object.freeze({
  TILE_W: 120,
  TILE_H: 88,
  MIN_GRID_COLS: 12,
  MAX_GRID_COLS: 40,
  MIN_GRID_ROWS: 8,
  MAX_GRID_ROWS: 20,
  MIN_SKY_HEADROOM_PX: 130,
  MIN_SKY_HEADROOM_FRAC: 0.125,
  MAX_SOLVE_ATTEMPTS: 8,
  MAX_LIGHTS: 16,
  MIN_LIGHT_SPACING_PX: 160,
  CAVERN_MIN_ROOF_PX: 46,
  CAVERN_MIN_FLOOR_PX: 44,
  CAVERN_MIN_HALF_W: 70,
  CAVERN_MIN_HALF_H: 50,
  FLOAT_MIN_CLEARANCE_PX: 102,
  FLOAT_MIN_WATER_CLEARANCE_PX: 148,
  WATER_CHANNEL_DEPTH_PX: 58,
  ISLAND_EDGE_MARGIN_COLS: 1,
  ENTROPY_NOISE_EPS: 1e-4,
});

export const WFC_TOPOLOGIES = Object.freeze({
  CONTINUOUS: 'continuous',
  MULTI_ISLAND: 'multi_island',
  FLOATING_ISLANDS: 'floating_islands',
});

export const WFC_MATERIAL_GROUPS = Object.freeze({
  ANY: 'any',
  ORGANIC: 'organic',
  ALPINE: 'alpine',
  MASONRY: 'masonry',
  CRYSTALLINE: 'crystalline',
});

const G = WFC_MATERIAL_GROUPS;

function mkRule(group, contourSmoothness, shapeFamily, hillAmplitude, basinBias, cavernBias, boulderBias, [streetlamp, lantern, tiki, crystal]) {
  return Object.freeze({
    group, contourSmoothness, shapeFamily, hillAmplitude, basinBias, cavernBias, boulderBias,
    lightWeights: Object.freeze({ streetlamp, lantern, tiki, crystal }),
  });
}

export const BIOME_MATERIAL_RULES = Object.freeze({
  grass: mkRule(G.ORGANIC, 1.0, 'organic', 1.0, 0.5, 1.0, 1.15, [0.36, 0.38, 0.26, 0.0]),
  dirt: mkRule(G.ORGANIC, 0.96, 'organic', 1.08, 0.6, 1.15, 1.35, [0.08, 0.34, 0.58, 0.0]),
  high_grass: mkRule(G.ORGANIC, 1.0, 'organic', 0.85, 1.1, 0.95, 0.8, [0.05, 0.45, 0.5, 0.0]),
  shallow_water: mkRule(G.ORGANIC, 1.0, 'organic', 0.65, 2.3, 0.75, 0.5, [0.0, 0.35, 0.65, 0.0]),
  snow_ice: mkRule(G.ALPINE, 0.68, 'alpine', 1.15, 0.35, 1.05, 0.9, [0.46, 0.2, 0.0, 0.34]),
  concrete: mkRule(G.MASONRY, 0.1, 'rectangular', 0.2, 0.1, 1.15, 0.15, [0.9, 0.1, 0.0, 0.0]),
  brick: mkRule(G.MASONRY, 0.14, 'rectangular', 0.25, 0.1, 1.1, 0.2, [0.86, 0.14, 0.0, 0.0]),
  glass: mkRule(G.CRYSTALLINE, 0.06, 'crystalline', 1.1, 0.1, 1.05, 0.2, [0.0, 0.0, 0.0, 1.0]),
});

export function getBiomeMaterialRule(biomeId) {
  return BIOME_MATERIAL_RULES[biomeId] || BIOME_MATERIAL_RULES.grass;
}

export const WFC_SOCKETS = Object.freeze({
  AIR: 'AIR',
  WATER: 'WATER',
  SOLID: 'SOLID',
  SURFACE: 'SURFACE',
  CAVERN: 'CAVERN',
  SLOPE_HI: 'SLOPE_HI',
  SLOPE_MID: 'SLOPE_MID',
  SLOPE_LO: 'SLOPE_LO',
  RECT_EDGE: 'RECT_EDGE',
  CRYSTAL_EDGE: 'CRYSTAL_EDGE',
  PLAT_EDGE: 'PLAT_EDGE',
  LIGHT_FOOT: 'LIGHT_FOOT',
  LIGHT_TOP: 'LIGHT_TOP',
  LIGHT_AIR: 'LIGHT_AIR',
});

const S = WFC_SOCKETS;

const HORIZONTAL_COMPAT = Object.freeze({
  [S.AIR]: [S.AIR, S.WATER, S.SOLID, S.SLOPE_LO, S.SLOPE_MID, S.SLOPE_HI, S.RECT_EDGE, S.CRYSTAL_EDGE, S.LIGHT_AIR],
  [S.WATER]: [S.WATER, S.AIR, S.SOLID, S.SLOPE_LO, S.SLOPE_MID, S.RECT_EDGE, S.CRYSTAL_EDGE, S.LIGHT_AIR],
  [S.SOLID]: [S.SOLID, S.CAVERN, S.AIR, S.WATER, S.SLOPE_HI, S.SLOPE_MID, S.RECT_EDGE, S.CRYSTAL_EDGE],
  [S.CAVERN]: [S.CAVERN, S.SOLID, S.SLOPE_HI, S.SLOPE_MID, S.RECT_EDGE, S.CRYSTAL_EDGE],
  [S.SLOPE_HI]: [S.SLOPE_HI, S.SLOPE_MID, S.SLOPE_LO, S.RECT_EDGE, S.CRYSTAL_EDGE, S.SOLID, S.CAVERN, S.AIR],
  [S.SLOPE_MID]: [S.SLOPE_MID, S.SLOPE_HI, S.SLOPE_LO, S.RECT_EDGE, S.CRYSTAL_EDGE, S.SOLID, S.CAVERN, S.AIR, S.WATER, S.LIGHT_AIR],
  [S.SLOPE_LO]: [S.SLOPE_LO, S.SLOPE_MID, S.SLOPE_HI, S.RECT_EDGE, S.CRYSTAL_EDGE, S.AIR, S.WATER, S.LIGHT_AIR],
  [S.RECT_EDGE]: [S.RECT_EDGE, S.SLOPE_HI, S.SLOPE_MID, S.SLOPE_LO, S.CRYSTAL_EDGE, S.SOLID, S.CAVERN, S.AIR, S.WATER, S.LIGHT_AIR],
  [S.CRYSTAL_EDGE]: [S.CRYSTAL_EDGE, S.SLOPE_HI, S.SLOPE_MID, S.SLOPE_LO, S.RECT_EDGE, S.SOLID, S.CAVERN, S.AIR, S.WATER, S.LIGHT_AIR],
  [S.PLAT_EDGE]: [S.PLAT_EDGE],
  [S.LIGHT_AIR]: [S.AIR, S.WATER, S.SLOPE_LO, S.SLOPE_MID, S.RECT_EDGE, S.CRYSTAL_EDGE],
});

const VERTICAL_COMPAT = Object.freeze({
  [S.AIR]: [S.AIR, S.WATER, S.SURFACE, S.LIGHT_TOP],
  [S.WATER]: [S.WATER],
  [S.SOLID]: [S.SOLID],
  [S.LIGHT_FOOT]: [S.SURFACE],
});

function mkTile(id, group, category, shapeKind, [N, E, So, W], weight, solid, surface, extra = null) {
  const base = { id, group, category, shapeKind, sockets: Object.freeze({ N, E, S: So, W }), weight, solid, surface };
  return Object.freeze(extra ? { ...base, ...extra } : base);
}

const LIGHT_SOCKETS = [S.LIGHT_TOP, S.LIGHT_AIR, S.LIGHT_FOOT, S.LIGHT_AIR];

export const WFC_TILE_CATALOG = Object.freeze([
  // Air & Water
  mkTile('sky_air', G.ANY, 'air', 'air', [S.AIR, S.AIR, S.AIR, S.AIR], 4.0, false, false),
  mkTile('water_channel', G.ANY, 'water', 'water', [S.WATER, S.WATER, S.WATER, S.WATER], 1.5, false, false),

  // Organic Rolling Hills
  mkTile('org_hill_crest', G.ORGANIC, 'surface', 'hill_crest', [S.SURFACE, S.SLOPE_MID, S.SOLID, S.SLOPE_MID], 3.4, true, true),
  mkTile('org_hill_up', G.ORGANIC, 'surface', 'hill_slope_up', [S.SURFACE, S.SLOPE_HI, S.SOLID, S.SLOPE_LO], 2.6, true, true),
  mkTile('org_hill_down', G.ORGANIC, 'surface', 'hill_slope_dn', [S.SURFACE, S.SLOPE_LO, S.SOLID, S.SLOPE_HI], 2.6, true, true),
  mkTile('org_basin', G.ORGANIC, 'surface', 'organic_basin', [S.SURFACE, S.SLOPE_MID, S.SOLID, S.SLOPE_MID], 1.5, true, true),
  mkTile('org_boulder_ridge', G.ORGANIC, 'surface', 'hill_crest', [S.SURFACE, S.SLOPE_MID, S.SOLID, S.SLOPE_MID], 1.0, true, true, { element: Object.freeze({ category: 'boulder' }) }),
  mkTile('org_coast_left', G.ORGANIC, 'surface', 'coast_left', [S.SURFACE, S.SLOPE_MID, S.SOLID, S.WATER], 2.4, true, true),
  mkTile('org_coast_right', G.ORGANIC, 'surface', 'coast_right', [S.SURFACE, S.WATER, S.SOLID, S.SLOPE_MID], 2.4, true, true),
  mkTile('org_solid', G.ORGANIC, 'interior', 'solid_fill', [S.SOLID, S.SOLID, S.SOLID, S.SOLID], 4.0, true, false),
  mkTile('org_cavern', G.ORGANIC, 'cavern', 'cavern_round', [S.SOLID, S.CAVERN, S.SOLID, S.CAVERN], 2.2, true, false, { carvesCavern: true }),

  // Alpine Glacial
  mkTile('alp_ridge', G.ALPINE, 'surface', 'alpine_ridge', [S.SURFACE, S.SLOPE_MID, S.SOLID, S.SLOPE_MID], 3.2, true, true),
  mkTile('alp_slope_up', G.ALPINE, 'surface', 'hill_slope_up', [S.SURFACE, S.SLOPE_HI, S.SOLID, S.SLOPE_LO], 2.8, true, true),
  mkTile('alp_slope_down', G.ALPINE, 'surface', 'hill_slope_dn', [S.SURFACE, S.SLOPE_LO, S.SOLID, S.SLOPE_HI], 2.8, true, true),
  mkTile('alp_coast_left', G.ALPINE, 'surface', 'coast_left', [S.SURFACE, S.SLOPE_MID, S.SOLID, S.WATER], 2.4, true, true),
  mkTile('alp_coast_right', G.ALPINE, 'surface', 'coast_right', [S.SURFACE, S.WATER, S.SOLID, S.SLOPE_MID], 2.4, true, true),
  mkTile('alp_solid', G.ALPINE, 'interior', 'solid_fill', [S.SOLID, S.SOLID, S.SOLID, S.SOLID], 4.0, true, false),
  mkTile('alp_ice_cave', G.ALPINE, 'cavern', 'cavern_round', [S.SOLID, S.CAVERN, S.SOLID, S.CAVERN], 2.2, true, false, { carvesCavern: true }),

  // Masonry Architectural
  mkTile('mas_roof', G.MASONRY, 'surface', 'rect_roof', [S.SURFACE, S.RECT_EDGE, S.SOLID, S.RECT_EDGE], 4.2, true, true),
  mkTile('mas_step_up', G.MASONRY, 'surface', 'rect_step_up', [S.SURFACE, S.SLOPE_HI, S.SOLID, S.RECT_EDGE], 2.4, true, true),
  mkTile('mas_step_down', G.MASONRY, 'surface', 'rect_step_dn', [S.SURFACE, S.RECT_EDGE, S.SOLID, S.SLOPE_HI], 2.4, true, true),
  mkTile('mas_battlement', G.MASONRY, 'surface', 'rect_battlement', [S.SURFACE, S.RECT_EDGE, S.SOLID, S.RECT_EDGE], 2.1, true, true),
  mkTile('mas_wall_left', G.MASONRY, 'surface', 'rect_wall_left', [S.SURFACE, S.RECT_EDGE, S.SOLID, S.WATER], 2.8, true, true),
  mkTile('mas_wall_right', G.MASONRY, 'surface', 'rect_wall_right', [S.SURFACE, S.WATER, S.SOLID, S.RECT_EDGE], 2.8, true, true),
  mkTile('mas_solid', G.MASONRY, 'interior', 'rect_solid', [S.SOLID, S.SOLID, S.SOLID, S.SOLID], 4.0, true, false),
  mkTile('mas_bunker', G.MASONRY, 'cavern', 'rect_bunker', [S.SOLID, S.CAVERN, S.SOLID, S.CAVERN], 2.5, true, false, { carvesCavern: true }),

  // Crystalline Faceted
  mkTile('cry_spire', G.CRYSTALLINE, 'surface', 'crystal_spire', [S.SURFACE, S.CRYSTAL_EDGE, S.SOLID, S.CRYSTAL_EDGE], 3.6, true, true),
  mkTile('cry_terrace', G.CRYSTALLINE, 'surface', 'crystal_terrace', [S.SURFACE, S.CRYSTAL_EDGE, S.SOLID, S.CRYSTAL_EDGE], 3.1, true, true),
  mkTile('cry_facet_up', G.CRYSTALLINE, 'surface', 'crystal_facet_up', [S.SURFACE, S.SLOPE_HI, S.SOLID, S.CRYSTAL_EDGE], 2.5, true, true),
  mkTile('cry_facet_down', G.CRYSTALLINE, 'surface', 'crystal_facet_dn', [S.SURFACE, S.CRYSTAL_EDGE, S.SOLID, S.SLOPE_HI], 2.5, true, true),
  mkTile('cry_cliff_left', G.CRYSTALLINE, 'surface', 'crystal_cliff_left', [S.SURFACE, S.CRYSTAL_EDGE, S.SOLID, S.WATER], 2.8, true, true),
  mkTile('cry_cliff_right', G.CRYSTALLINE, 'surface', 'crystal_cliff_right', [S.SURFACE, S.WATER, S.SOLID, S.CRYSTAL_EDGE], 2.8, true, true),
  mkTile('cry_solid', G.CRYSTALLINE, 'interior', 'crystal_solid', [S.SOLID, S.SOLID, S.SOLID, S.SOLID], 4.0, true, false),
  mkTile('cry_geode', G.CRYSTALLINE, 'cavern', 'crystal_geode', [S.SOLID, S.CAVERN, S.SOLID, S.CAVERN], 2.5, true, false, { carvesCavern: true }),

  // Floating Platforms
  mkTile('float_solo', G.ANY, 'floating', 'float_solo', [S.SURFACE, S.AIR, S.AIR, S.AIR], 1.4, true, true, { floating: true }),
  mkTile('float_left', G.ANY, 'floating', 'float_left', [S.SURFACE, S.PLAT_EDGE, S.AIR, S.AIR], 1.8, true, true, { floating: true }),
  mkTile('float_mid', G.ANY, 'floating', 'float_mid', [S.SURFACE, S.PLAT_EDGE, S.AIR, S.PLAT_EDGE], 1.6, true, true, { floating: true }),
  mkTile('float_right', G.ANY, 'floating', 'float_right', [S.SURFACE, S.AIR, S.AIR, S.PLAT_EDGE], 1.8, true, true, { floating: true }),

  // Landscape Light Fixtures
  ...['streetlamp', 'lantern', 'tiki', 'crystal'].map((kind) =>
    mkTile(`light_${kind}`, G.ANY, 'light', 'air', LIGHT_SOCKETS, 0.72, false, false, {
      element: Object.freeze({ category: 'light', kind }),
    })
  ),
]);

export const TILE_COUNT = WFC_TILE_CATALOG.length;
export const TILE_INDEX_BY_ID = new Map(WFC_TILE_CATALOG.map((t, i) => [t.id, i]));
export const SKY_AIR_IDX = TILE_INDEX_BY_ID.get('sky_air');
export const WATER_CHANNEL_IDX = TILE_INDEX_BY_ID.get('water_channel');

function buildAdjacencyTables() {
  const compat = Array.from({ length: 4 }, () =>
    Array.from({ length: TILE_COUNT }, () => new Uint8Array(TILE_COUNT))
  );
  for (let a = 0; a < TILE_COUNT; a++) {
    const ta = WFC_TILE_CATALOG[a];
    const hListE = HORIZONTAL_COMPAT[ta.sockets.E] || [];
    const vListS = VERTICAL_COMPAT[ta.sockets.S] || [];
    for (let b = 0; b < TILE_COUNT; b++) {
      const tb = WFC_TILE_CATALOG[b];
      if (hListE.includes(tb.sockets.W)) {
        compat[1][a][b] = 1;
        compat[3][b][a] = 1;
      }
      if (vListS.includes(tb.sockets.N)) {
        compat[2][a][b] = 1;
        compat[0][b][a] = 1;
      }
    }
  }
  return compat;
}

export const WFC_ADJ = buildAdjacencyTables();
export const DIR_DX = [0, 1, 0, -1];
export const DIR_DY = [-1, 0, 1, 0];
