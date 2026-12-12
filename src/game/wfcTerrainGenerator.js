'use strict';

import { WORLD_W, WORLD_H, WATER_Y } from './constants.js';

/**
 * Modular Wave Function Collapse (WFC) Terrain Generator for Scraps.
 *
 * Generates rich, material-aware 2D destructible landscapes by solving a
 * socket-constrained Wave Function Collapse grid (Minimum Remaining Values
 * entropy selection + AC-3 constraint propagation + seeded retry), then
 * realizing the collapsed tiles into TerrainPhysics's continuous 2D SDF,
 * floating platforms, underground caverns/bunkers/geodes, rock outcrops,
 * and WFC-placed light fixtures.
 *
 * Material-specific rules:
 *  - concrete / brick (masonry): rectangular slabs, 90° stair steps, battlements,
 *    sheer seawalls, rectangular bunkers & archways, squared floating sky-decks, streetlamps.
 *  - grass / dirt / high_grass / shallow_water (organic): rolling hills, gentle slopes,
 *    concave wading basins, rounded swiss-cheese grottoes, organic floating islands, lanterns & tiki torches.
 *  - glass (crystalline): sharp faceted crystal spires, diagonal bevels, chamfered terraces,
 *    hexagonal crystal geodes, faceted floating crystal shards, crystal beacons.
 *  - snow_ice (alpine): sculpted snowdrift ridges, brisk glacial inclines, ice caves, streetlamps/crystals.
 *
 * Supported topologies (randomly chosen or archetype-guided):
 *  - continuous         : Connected mainland massif + caverns + floating platforms.
 *  - multi_island       : 2–4 distinct islands separated by open water channels + floating platforms.
 *  - floating_islands   : Multi-tiered floating platforms & sky-bridges suspended over lower islets/water.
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

/**
 * Maps each game biome ID to its modular WFC material rule profile.
 */
export const BIOME_MATERIAL_RULES = Object.freeze({
  grass: Object.freeze({
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    contourSmoothness: 1.0,
    shapeFamily: 'organic',
    hillAmplitude: 1.0,
    basinBias: 0.5,
    cavernBias: 1.0,
    boulderBias: 1.15,
    lightWeights: Object.freeze({ streetlamp: 0.36, lantern: 0.38, tiki: 0.26, crystal: 0.0 }),
  }),
  dirt: Object.freeze({
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    contourSmoothness: 0.96,
    shapeFamily: 'organic',
    hillAmplitude: 1.08,
    basinBias: 0.6,
    cavernBias: 1.15,
    boulderBias: 1.35,
    lightWeights: Object.freeze({ streetlamp: 0.08, lantern: 0.34, tiki: 0.58, crystal: 0.0 }),
  }),
  high_grass: Object.freeze({
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    contourSmoothness: 1.0,
    shapeFamily: 'organic',
    hillAmplitude: 0.85,
    basinBias: 1.1,
    cavernBias: 0.95,
    boulderBias: 0.8,
    lightWeights: Object.freeze({ streetlamp: 0.05, lantern: 0.45, tiki: 0.5, crystal: 0.0 }),
  }),
  shallow_water: Object.freeze({
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    contourSmoothness: 1.0,
    shapeFamily: 'organic',
    hillAmplitude: 0.65,
    basinBias: 2.3,
    cavernBias: 0.75,
    boulderBias: 0.5,
    lightWeights: Object.freeze({ streetlamp: 0.0, lantern: 0.35, tiki: 0.65, crystal: 0.0 }),
  }),
  snow_ice: Object.freeze({
    group: WFC_MATERIAL_GROUPS.ALPINE,
    contourSmoothness: 0.68,
    shapeFamily: 'alpine',
    hillAmplitude: 1.15,
    basinBias: 0.35,
    cavernBias: 1.05,
    boulderBias: 0.9,
    lightWeights: Object.freeze({ streetlamp: 0.46, lantern: 0.2, tiki: 0.0, crystal: 0.34 }),
  }),
  concrete: Object.freeze({
    group: WFC_MATERIAL_GROUPS.MASONRY,
    contourSmoothness: 0.1,
    shapeFamily: 'rectangular',
    hillAmplitude: 0.2,
    basinBias: 0.1,
    cavernBias: 1.15,
    boulderBias: 0.15,
    lightWeights: Object.freeze({ streetlamp: 0.9, lantern: 0.1, tiki: 0.0, crystal: 0.0 }),
  }),
  brick: Object.freeze({
    group: WFC_MATERIAL_GROUPS.MASONRY,
    contourSmoothness: 0.14,
    shapeFamily: 'rectangular',
    hillAmplitude: 0.25,
    basinBias: 0.1,
    cavernBias: 1.1,
    boulderBias: 0.2,
    lightWeights: Object.freeze({ streetlamp: 0.86, lantern: 0.14, tiki: 0.0, crystal: 0.0 }),
  }),
  glass: Object.freeze({
    group: WFC_MATERIAL_GROUPS.CRYSTALLINE,
    contourSmoothness: 0.06,
    shapeFamily: 'crystalline',
    hillAmplitude: 1.1,
    basinBias: 0.1,
    cavernBias: 1.05,
    boulderBias: 0.2,
    lightWeights: Object.freeze({ streetlamp: 0.0, lantern: 0.0, tiki: 0.0, crystal: 1.0 }),
  }),
});

export function getBiomeMaterialRule(biomeId) {
  return BIOME_MATERIAL_RULES[biomeId] || BIOME_MATERIAL_RULES.grass;
}

/**
 * Edge socket vocabulary for 4-neighbor (N, E, S, W) WFC arc consistency.
 */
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

/**
 * Symmetric compatibility table between touching sockets across a cell border:
 *  - Horizontal (cell A East <-> cell B West)
 *  - Vertical   (cell A South <-> cell B North)
 */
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
  // LIGHT_AIR explicitly excludes LIGHT_AIR so adjacent light tiles never clump!
  [S.LIGHT_AIR]: [S.AIR, S.WATER, S.SLOPE_LO, S.SLOPE_MID, S.RECT_EDGE, S.CRYSTAL_EDGE],
});

// Vertical compatibility: key = South edge of upper cell, values = allowed North edge of lower cell
const VERTICAL_COMPAT = Object.freeze({
  [S.AIR]: [S.AIR, S.WATER, S.SURFACE, S.LIGHT_TOP],
  [S.WATER]: [S.WATER],
  [S.SOLID]: [S.SOLID],
  // LIGHT_FOOT (bottom of light tile) MUST sit directly on top of a SURFACE tile!
  [S.LIGHT_FOOT]: [S.SURFACE],
});

/**
 * Modular WFC Tile Prototype Catalog.
 * Each tile defines its N/E/S/W edge sockets, material group, SDF realization kind,
 * optional terrain element (lights, boulders), and base selection weight.
 */
export const WFC_TILE_CATALOG = Object.freeze([
  // --- Air & Water ---
  Object.freeze({
    id: 'sky_air',
    group: WFC_MATERIAL_GROUPS.ANY,
    category: 'air',
    shapeKind: 'air',
    sockets: Object.freeze({ N: S.AIR, E: S.AIR, S: S.AIR, W: S.AIR }),
    weight: 4.0,
    solid: false,
    surface: false,
  }),
  Object.freeze({
    id: 'water_channel',
    group: WFC_MATERIAL_GROUPS.ANY,
    category: 'water',
    shapeKind: 'water',
    sockets: Object.freeze({ N: S.WATER, E: S.WATER, S: S.WATER, W: S.WATER }),
    weight: 1.5,
    solid: false,
    surface: false,
  }),

  // --- Organic Rolling Hills (grass, dirt, high_grass, shallow_water) ---
  Object.freeze({
    id: 'org_hill_crest',
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    category: 'surface',
    shapeKind: 'hill_crest',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_MID, S: S.SOLID, W: S.SLOPE_MID }),
    weight: 3.4,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'org_hill_up',
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    category: 'surface',
    shapeKind: 'hill_slope_up',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_HI, S: S.SOLID, W: S.SLOPE_LO }),
    weight: 2.6,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'org_hill_down',
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    category: 'surface',
    shapeKind: 'hill_slope_dn',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_LO, S: S.SOLID, W: S.SLOPE_HI }),
    weight: 2.6,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'org_basin',
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    category: 'surface',
    shapeKind: 'organic_basin',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_MID, S: S.SOLID, W: S.SLOPE_MID }),
    weight: 1.5,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'org_boulder_ridge',
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    category: 'surface',
    shapeKind: 'hill_crest',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_MID, S: S.SOLID, W: S.SLOPE_MID }),
    weight: 1.0,
    solid: true,
    surface: true,
    element: Object.freeze({ category: 'boulder' }),
  }),
  Object.freeze({
    id: 'org_coast_left',
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    category: 'surface',
    shapeKind: 'coast_left',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_MID, S: S.SOLID, W: S.WATER }),
    weight: 2.4,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'org_coast_right',
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    category: 'surface',
    shapeKind: 'coast_right',
    sockets: Object.freeze({ N: S.SURFACE, E: S.WATER, S: S.SOLID, W: S.SLOPE_MID }),
    weight: 2.4,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'org_solid',
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    category: 'interior',
    shapeKind: 'solid_fill',
    sockets: Object.freeze({ N: S.SOLID, E: S.SOLID, S: S.SOLID, W: S.SOLID }),
    weight: 4.0,
    solid: true,
    surface: false,
  }),
  Object.freeze({
    id: 'org_cavern',
    group: WFC_MATERIAL_GROUPS.ORGANIC,
    category: 'cavern',
    shapeKind: 'cavern_round',
    sockets: Object.freeze({ N: S.SOLID, E: S.CAVERN, S: S.SOLID, W: S.CAVERN }),
    weight: 2.2,
    solid: true,
    surface: false,
    carvesCavern: true,
  }),

  // --- Alpine Glacial (snow_ice) ---
  Object.freeze({
    id: 'alp_ridge',
    group: WFC_MATERIAL_GROUPS.ALPINE,
    category: 'surface',
    shapeKind: 'alpine_ridge',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_MID, S: S.SOLID, W: S.SLOPE_MID }),
    weight: 3.2,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'alp_slope_up',
    group: WFC_MATERIAL_GROUPS.ALPINE,
    category: 'surface',
    shapeKind: 'hill_slope_up',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_HI, S: S.SOLID, W: S.SLOPE_LO }),
    weight: 2.8,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'alp_slope_down',
    group: WFC_MATERIAL_GROUPS.ALPINE,
    category: 'surface',
    shapeKind: 'hill_slope_dn',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_LO, S: S.SOLID, W: S.SLOPE_HI }),
    weight: 2.8,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'alp_coast_left',
    group: WFC_MATERIAL_GROUPS.ALPINE,
    category: 'surface',
    shapeKind: 'coast_left',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_MID, S: S.SOLID, W: S.WATER }),
    weight: 2.4,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'alp_coast_right',
    group: WFC_MATERIAL_GROUPS.ALPINE,
    category: 'surface',
    shapeKind: 'coast_right',
    sockets: Object.freeze({ N: S.SURFACE, E: S.WATER, S: S.SOLID, W: S.SLOPE_MID }),
    weight: 2.4,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'alp_solid',
    group: WFC_MATERIAL_GROUPS.ALPINE,
    category: 'interior',
    shapeKind: 'solid_fill',
    sockets: Object.freeze({ N: S.SOLID, E: S.SOLID, S: S.SOLID, W: S.SOLID }),
    weight: 4.0,
    solid: true,
    surface: false,
  }),
  Object.freeze({
    id: 'alp_ice_cave',
    group: WFC_MATERIAL_GROUPS.ALPINE,
    category: 'cavern',
    shapeKind: 'cavern_round',
    sockets: Object.freeze({ N: S.SOLID, E: S.CAVERN, S: S.SOLID, W: S.CAVERN }),
    weight: 2.2,
    solid: true,
    surface: false,
    carvesCavern: true,
  }),

  // --- Masonry Architectural (concrete, brick) — Rectangular Blocks, Steps & Bunkers ---
  Object.freeze({
    id: 'mas_roof',
    group: WFC_MATERIAL_GROUPS.MASONRY,
    category: 'surface',
    shapeKind: 'rect_roof',
    sockets: Object.freeze({ N: S.SURFACE, E: S.RECT_EDGE, S: S.SOLID, W: S.RECT_EDGE }),
    weight: 4.2,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'mas_step_up',
    group: WFC_MATERIAL_GROUPS.MASONRY,
    category: 'surface',
    shapeKind: 'rect_step_up',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_HI, S: S.SOLID, W: S.RECT_EDGE }),
    weight: 2.4,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'mas_step_down',
    group: WFC_MATERIAL_GROUPS.MASONRY,
    category: 'surface',
    shapeKind: 'rect_step_dn',
    sockets: Object.freeze({ N: S.SURFACE, E: S.RECT_EDGE, S: S.SOLID, W: S.SLOPE_HI }),
    weight: 2.4,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'mas_battlement',
    group: WFC_MATERIAL_GROUPS.MASONRY,
    category: 'surface',
    shapeKind: 'rect_battlement',
    sockets: Object.freeze({ N: S.SURFACE, E: S.RECT_EDGE, S: S.SOLID, W: S.RECT_EDGE }),
    weight: 2.1,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'mas_wall_left',
    group: WFC_MATERIAL_GROUPS.MASONRY,
    category: 'surface',
    shapeKind: 'rect_wall_left',
    sockets: Object.freeze({ N: S.SURFACE, E: S.RECT_EDGE, S: S.SOLID, W: S.WATER }),
    weight: 2.8,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'mas_wall_right',
    group: WFC_MATERIAL_GROUPS.MASONRY,
    category: 'surface',
    shapeKind: 'rect_wall_right',
    sockets: Object.freeze({ N: S.SURFACE, E: S.WATER, S: S.SOLID, W: S.RECT_EDGE }),
    weight: 2.8,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'mas_solid',
    group: WFC_MATERIAL_GROUPS.MASONRY,
    category: 'interior',
    shapeKind: 'rect_solid',
    sockets: Object.freeze({ N: S.SOLID, E: S.SOLID, S: S.SOLID, W: S.SOLID }),
    weight: 4.0,
    solid: true,
    surface: false,
  }),
  Object.freeze({
    id: 'mas_bunker',
    group: WFC_MATERIAL_GROUPS.MASONRY,
    category: 'cavern',
    shapeKind: 'rect_bunker',
    sockets: Object.freeze({ N: S.SOLID, E: S.CAVERN, S: S.SOLID, W: S.CAVERN }),
    weight: 2.5,
    solid: true,
    surface: false,
    carvesCavern: true,
  }),

  // --- Crystalline Faceted (glass) — Sharp Spires, Diagonal Prisms & Geodes ---
  Object.freeze({
    id: 'cry_spire',
    group: WFC_MATERIAL_GROUPS.CRYSTALLINE,
    category: 'surface',
    shapeKind: 'crystal_spire',
    sockets: Object.freeze({ N: S.SURFACE, E: S.CRYSTAL_EDGE, S: S.SOLID, W: S.CRYSTAL_EDGE }),
    weight: 3.6,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'cry_terrace',
    group: WFC_MATERIAL_GROUPS.CRYSTALLINE,
    category: 'surface',
    shapeKind: 'crystal_terrace',
    sockets: Object.freeze({ N: S.SURFACE, E: S.CRYSTAL_EDGE, S: S.SOLID, W: S.CRYSTAL_EDGE }),
    weight: 3.1,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'cry_facet_up',
    group: WFC_MATERIAL_GROUPS.CRYSTALLINE,
    category: 'surface',
    shapeKind: 'crystal_facet_up',
    sockets: Object.freeze({ N: S.SURFACE, E: S.SLOPE_HI, S: S.SOLID, W: S.CRYSTAL_EDGE }),
    weight: 2.5,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'cry_facet_down',
    group: WFC_MATERIAL_GROUPS.CRYSTALLINE,
    category: 'surface',
    shapeKind: 'crystal_facet_dn',
    sockets: Object.freeze({ N: S.SURFACE, E: S.CRYSTAL_EDGE, S: S.SOLID, W: S.SLOPE_HI }),
    weight: 2.5,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'cry_cliff_left',
    group: WFC_MATERIAL_GROUPS.CRYSTALLINE,
    category: 'surface',
    shapeKind: 'crystal_cliff_left',
    sockets: Object.freeze({ N: S.SURFACE, E: S.CRYSTAL_EDGE, S: S.SOLID, W: S.WATER }),
    weight: 2.8,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'cry_cliff_right',
    group: WFC_MATERIAL_GROUPS.CRYSTALLINE,
    category: 'surface',
    shapeKind: 'crystal_cliff_right',
    sockets: Object.freeze({ N: S.SURFACE, E: S.WATER, S: S.SOLID, W: S.CRYSTAL_EDGE }),
    weight: 2.8,
    solid: true,
    surface: true,
  }),
  Object.freeze({
    id: 'cry_solid',
    group: WFC_MATERIAL_GROUPS.CRYSTALLINE,
    category: 'interior',
    shapeKind: 'crystal_solid',
    sockets: Object.freeze({ N: S.SOLID, E: S.SOLID, S: S.SOLID, W: S.SOLID }),
    weight: 4.0,
    solid: true,
    surface: false,
  }),
  Object.freeze({
    id: 'cry_geode',
    group: WFC_MATERIAL_GROUPS.CRYSTALLINE,
    category: 'cavern',
    shapeKind: 'crystal_geode',
    sockets: Object.freeze({ N: S.SOLID, E: S.CAVERN, S: S.SOLID, W: S.CAVERN }),
    weight: 2.5,
    solid: true,
    surface: false,
    carvesCavern: true,
  }),

  // --- Floating Platforms (Suspended Sky-Islands & Bridges: Organic, Rectangular, Crystalline) ---
  Object.freeze({
    id: 'float_solo',
    group: WFC_MATERIAL_GROUPS.ANY,
    category: 'floating',
    shapeKind: 'float_solo',
    sockets: Object.freeze({ N: S.SURFACE, E: S.AIR, S: S.AIR, W: S.AIR }),
    weight: 1.4,
    solid: true,
    surface: true,
    floating: true,
  }),
  Object.freeze({
    id: 'float_left',
    group: WFC_MATERIAL_GROUPS.ANY,
    category: 'floating',
    shapeKind: 'float_left',
    sockets: Object.freeze({ N: S.SURFACE, E: S.PLAT_EDGE, S: S.AIR, W: S.AIR }),
    weight: 1.8,
    solid: true,
    surface: true,
    floating: true,
  }),
  Object.freeze({
    id: 'float_mid',
    group: WFC_MATERIAL_GROUPS.ANY,
    category: 'floating',
    shapeKind: 'float_mid',
    sockets: Object.freeze({ N: S.SURFACE, E: S.PLAT_EDGE, S: S.AIR, W: S.PLAT_EDGE }),
    weight: 1.6,
    solid: true,
    surface: true,
    floating: true,
  }),
  Object.freeze({
    id: 'float_right',
    group: WFC_MATERIAL_GROUPS.ANY,
    category: 'floating',
    shapeKind: 'float_right',
    sockets: Object.freeze({ N: S.SURFACE, E: S.AIR, S: S.AIR, W: S.PLAT_EDGE }),
    weight: 1.8,
    solid: true,
    surface: true,
    floating: true,
  }),

  // --- WFC Terrain Elements: Material-Matched Landscape Light Fixtures ---
  Object.freeze({
    id: 'light_streetlamp',
    group: WFC_MATERIAL_GROUPS.ANY,
    category: 'light',
    shapeKind: 'air',
    sockets: Object.freeze({ N: S.LIGHT_TOP, E: S.LIGHT_AIR, S: S.LIGHT_FOOT, W: S.LIGHT_AIR }),
    weight: 0.72,
    solid: false,
    surface: false,
    element: Object.freeze({ category: 'light', kind: 'streetlamp' }),
  }),
  Object.freeze({
    id: 'light_lantern',
    group: WFC_MATERIAL_GROUPS.ANY,
    category: 'light',
    shapeKind: 'air',
    sockets: Object.freeze({ N: S.LIGHT_TOP, E: S.LIGHT_AIR, S: S.LIGHT_FOOT, W: S.LIGHT_AIR }),
    weight: 0.72,
    solid: false,
    surface: false,
    element: Object.freeze({ category: 'light', kind: 'lantern' }),
  }),
  Object.freeze({
    id: 'light_tiki',
    group: WFC_MATERIAL_GROUPS.ANY,
    category: 'light',
    shapeKind: 'air',
    sockets: Object.freeze({ N: S.LIGHT_TOP, E: S.LIGHT_AIR, S: S.LIGHT_FOOT, W: S.LIGHT_AIR }),
    weight: 0.72,
    solid: false,
    surface: false,
    element: Object.freeze({ category: 'light', kind: 'tiki' }),
  }),
  Object.freeze({
    id: 'light_crystal',
    group: WFC_MATERIAL_GROUPS.ANY,
    category: 'light',
    shapeKind: 'air',
    sockets: Object.freeze({ N: S.LIGHT_TOP, E: S.LIGHT_AIR, S: S.LIGHT_FOOT, W: S.LIGHT_AIR }),
    weight: 0.72,
    solid: false,
    surface: false,
    element: Object.freeze({ category: 'light', kind: 'crystal' }),
  }),
]);

// Pre-build fast bitmask / adjacency lookup tables once at module load
const TILE_COUNT = WFC_TILE_CATALOG.length;
const TILE_INDEX_BY_ID = new Map(WFC_TILE_CATALOG.map((t, i) => [t.id, i]));
const SKY_AIR_IDX = TILE_INDEX_BY_ID.get('sky_air');
const WATER_CHANNEL_IDX = TILE_INDEX_BY_ID.get('water_channel');

function buildAdjacencyTables() {
  // Direction indices: 0 = N (y-1), 1 = E (x+1), 2 = S (y+1), 3 = W (x-1)
  const compat = Array.from({ length: 4 }, () =>
    Array.from({ length: TILE_COUNT }, () => new Uint8Array(TILE_COUNT))
  );

  for (let a = 0; a < TILE_COUNT; a++) {
    const ta = WFC_TILE_CATALOG[a];
    for (let b = 0; b < TILE_COUNT; b++) {
      const tb = WFC_TILE_CATALOG[b];

      // East: ta.E <-> tb.W
      const hListE = HORIZONTAL_COMPAT[ta.sockets.E] || [];
      if (hListE.includes(tb.sockets.W)) {
        compat[1][a][b] = 1;
        compat[3][b][a] = 1;
      }

      // South: ta.S (upper cell's south) <-> tb.N (lower cell's north)
      const vListS = VERTICAL_COMPAT[ta.sockets.S] || [];
      if (vListS.includes(tb.sockets.N)) {
        compat[2][a][b] = 1;
        compat[0][b][a] = 1;
      }
    }
  }
  return compat;
}

const WFC_ADJ = buildAdjacencyTables();
const DIR_DX = [0, 1, 0, -1];
const DIR_DY = [-1, 0, 1, 0];

/**
 * Selects the WFC topology mode and archetype profile from the requested archetype + RNG.
 */
export function resolveWfcArchetypePlan(forcedArchetype, rng) {
  const validArchetypes = [
    'swiss_cheese',
    'tiered_cliffs',
    'classic_hills',
    'twin_peaks',
    'mesa_valley',
    'archipelago',
    'floating_platforms',
  ];
  const randomPool = [
    'swiss_cheese',
    'classic_hills',
    'archipelago',
    'floating_platforms',
    'tiered_cliffs',
    'mesa_valley',
    'archipelago',
    'floating_platforms',
    'swiss_cheese',
    'twin_peaks',
  ];
  const archetype = validArchetypes.includes(forcedArchetype)
    ? forcedArchetype
    : randomPool[Math.floor(rng() * randomPool.length)];

  let topology = WFC_TOPOLOGIES.CONTINUOUS;
  let cavernBoost = 1.0;
  let floatBoost = 1.0;
  let islandCount = 1;

  switch (archetype) {
    case 'archipelago':
      topology = WFC_TOPOLOGIES.MULTI_ISLAND;
      islandCount = 2 + Math.floor(rng() * 3); // 2, 3, or 4 distinct islands in the water
      cavernBoost = 1.15;
      floatBoost = 1.1;
      break;
    case 'floating_platforms':
      topology = WFC_TOPOLOGIES.FLOATING_ISLANDS;
      islandCount = 2 + Math.floor(rng() * 2); // 2-3 lower anchor islets beneath sky platforms
      cavernBoost = 1.05;
      floatBoost = 2.6;
      break;
    case 'twin_peaks':
      topology = rng() < 0.55 ? WFC_TOPOLOGIES.MULTI_ISLAND : WFC_TOPOLOGIES.CONTINUOUS;
      islandCount = topology === WFC_TOPOLOGIES.MULTI_ISLAND ? 2 : 1;
      cavernBoost = 1.15;
      floatBoost = 1.0;
      break;
    case 'swiss_cheese':
      topology = WFC_TOPOLOGIES.CONTINUOUS;
      cavernBoost = 2.3;
      floatBoost = 1.05;
      break;
    case 'tiered_cliffs':
      topology = WFC_TOPOLOGIES.CONTINUOUS;
      cavernBoost = 1.3;
      floatBoost = 1.4;
      break;
    case 'mesa_valley':
      topology = WFC_TOPOLOGIES.CONTINUOUS;
      cavernBoost = 1.0;
      floatBoost = 1.15;
      break;
    default:
      // 'classic_hills'
      topology = WFC_TOPOLOGIES.CONTINUOUS;
      cavernBoost = 1.0;
      floatBoost = 0.95;
      break;
  }

  return { archetype, topology, islandCount, cavernBoost, floatBoost };
}

/**
 * Generates horizontal biome zones spanning [0..width] before WFC collapse so every
 * WFC grid column knows its material rules upfront.
 */
export function buildWfcBiomeZones(width, palette, rng) {
  const safePalette = Array.isArray(palette) && palette.length > 0 ? palette : ['grass'];
  const zoneCount =
    safePalette.length === 1
      ? 1
      : Math.max(3, Math.min(6, safePalette.length + (width > 3200 ? 1 : 0)));
  const weights = [];
  let totalW = 0;
  for (let i = 0; i < zoneCount; i++) {
    const wt = 0.72 + rng() * 0.58;
    weights.push(wt);
    totalW += wt;
  }
  const zones = [];
  let cursorX = 0;
  for (let i = 0; i < zoneCount; i++) {
    const span = i === zoneCount - 1 ? width - cursorX : (weights[i] / totalW) * width;
    zones.push({
      x0: cursorX,
      x1: cursorX + span,
      biome: safePalette[i % safePalette.length],
    });
    cursorX += span;
  }
  return zones;
}

/**
 * Computes which macro-columns are water channels vs landmass columns and each
 * landmass column's target surface elevation row (used to bias WFC tile domains).
 */
function buildColumnTopologyPlan(gridCols, gridRows, plan, fillRatio, colBiomes, rng) {
  const isChannel = new Uint8Array(gridCols);
  const targetSurfRow = new Int16Array(gridCols);
  targetSurfRow.fill(-1);

  const edgeCols = Math.max(
    WFC_CONFIG.ISLAND_EDGE_MARGIN_COLS,
    Math.min(Math.floor(gridCols * 0.16), Math.round(gridCols * (0.04 + (0.5 - fillRatio) * 0.22)))
  );

  // Outer left/right water margins so coastlines drop cleanly into the ocean
  for (let c = 0; c < edgeCols; c++) {
    isChannel[c] = 1;
    isChannel[gridCols - 1 - c] = 1;
  }

  const usableStart = edgeCols;
  const usableEnd = gridCols - 1 - edgeCols;
  const usableSpan = Math.max(4, usableEnd - usableStart + 1);

  if (plan.topology === WFC_TOPOLOGIES.MULTI_ISLAND || plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS) {
    const numIslands = Math.max(2, Math.min(4, plan.islandCount));
    const channelW = gridCols >= 24 ? (plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS ? 3 : 2) : 2;
    const totalChannels = numIslands - 1;
    const minIslandW = Math.max(3, Math.floor((usableSpan - totalChannels * channelW) / numIslands));
    if (minIslandW >= 3) {
      for (let i = 1; i < numIslands; i++) {
        const rawCenter = usableStart + Math.round((usableSpan * i) / numIslands);
        const jitter = Math.round((rng() - 0.5) * 2);
        const cStart = Math.max(
          usableStart + 2,
          Math.min(usableEnd - 2 - channelW, rawCenter + jitter - Math.floor(channelW * 0.5))
        );
        for (let k = 0; k < channelW; k++) {
          isChannel[cStart + k] = 1;
        }
      }
    }
  }

  // Compute each landmass column's target elevation row respecting material & archetype rules
  const skyReserveRows = Math.max(2, Math.min(4, Math.floor(gridRows * 0.24)));
  const lowestSurfRow = Math.max(skyReserveRows + 1, gridRows - 3);
  const highestSurfRow = skyReserveRows;
  const heightSpan = Math.max(1, lowestSurfRow - highestSurfRow);
  const baseFrac =
    plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS
      ? Math.max(0.28, Math.min(0.62, fillRatio * 0.85))
      : Math.max(0.35, Math.min(0.82, fillRatio * 1.18));

  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;

  for (let c = 0; c < gridCols; c++) {
    if (isChannel[c]) {
      targetSurfRow[c] = -1;
      continue;
    }
    const u = (c + 0.5) / gridCols;
    const biome = colBiomes[c];
    const matRule = getBiomeMaterialRule(biome);

    let elevNorm = baseFrac;
    switch (plan.archetype) {
      case 'swiss_cheese':
        elevNorm = Math.min(
          0.92,
          baseFrac + 0.16 + Math.sin(u * Math.PI) * 0.22 + Math.sin(u * Math.PI * 4 + phaseA) * 0.08
        );
        break;
      case 'twin_peaks': {
        const p1 = Math.exp(-Math.pow((u - 0.26) / 0.15, 2)) * 0.44;
        const p2 = Math.exp(-Math.pow((u - 0.74) / 0.15, 2)) * 0.44;
        elevNorm = Math.min(0.92, baseFrac * 0.62 + p1 + p2);
        break;
      }
      case 'tiered_cliffs': {
        const tier = Math.floor(((Math.sin(u * Math.PI * 3.2 + phaseA) + 1) * 0.5) * 3.4) / 3;
        elevNorm = Math.min(0.92, baseFrac * 0.65 + tier * 0.42);
        break;
      }
      case 'mesa_valley': {
        const sq = Math.tanh(Math.sin(u * Math.PI * 3.5 + phaseA) * 3.2);
        elevNorm = Math.min(0.9, baseFrac + sq * 0.22);
        break;
      }
      case 'floating_platforms':
        elevNorm = Math.min(
          0.66,
          baseFrac * 0.72 + Math.sin(u * Math.PI * 3 + phaseA) * 0.12
        );
        break;
      default:
        elevNorm =
          baseFrac +
          Math.sin(u * Math.PI * 3.2 + phaseA) * 0.16 * matRule.hillAmplitude +
          Math.cos(u * Math.PI * 6.5 + phaseB) * 0.08 * matRule.hillAmplitude;
        break;
    }

    // Material-specific terrace quantization: masonry snaps to clean stepped levels!
    if (matRule.group === WFC_MATERIAL_GROUPS.MASONRY) {
      elevNorm = Math.round(elevNorm * 4) / 4;
    } else if (biome === 'shallow_water') {
      elevNorm = Math.max(0.24, elevNorm - 0.14);
    }

    const clamped = Math.max(0.18, Math.min(0.92, elevNorm));
    const row = Math.round(lowestSurfRow - clamped * heightSpan);
    targetSurfRow[c] = Math.max(highestSurfRow, Math.min(lowestSurfRow, row));
  }

  // Smooth extreme 3+ row jumps between adjacent non-masonry grounded columns so terrain is navigable
  for (let pass = 0; pass < 2; pass++) {
    for (let c = 1; c < gridCols - 1; c++) {
      if (isChannel[c]) continue;
      const mat = getBiomeMaterialRule(colBiomes[c]);
      const maxDelta = mat.group === WFC_MATERIAL_GROUPS.MASONRY ? 2 : 1;
      if (!isChannel[c - 1]) {
        const diff = targetSurfRow[c] - targetSurfRow[c - 1];
        if (Math.abs(diff) > maxDelta) {
          targetSurfRow[c] = targetSurfRow[c - 1] + Math.sign(diff) * maxDelta;
        }
      }
    }
  }

  return { isChannel, targetSurfRow };
}

/**
 * Computes per-cell initial allowed tile set & weights based on material rules,
 * column topology, elevation bands, floating-platform sky corridors, and light spacing.
 */
function buildCellDomainsAndWeights(
  gridCols,
  gridRows,
  colBiomes,
  topologyPlan,
  plan,
  rng
) {
  const cellCount = gridCols * gridRows;
  const domains = new Array(cellCount);
  const cellWeights = new Array(cellCount);

  // Pick 1–2 dedicated floating-platform sky rows depending on topology
  const floatRows = new Set();
  const minFloatRow = 2;
  const maxFloatRow = Math.max(3, Math.min(gridRows - 4, 5));
  if (plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS) {
    floatRows.add(minFloatRow);
    if (maxFloatRow >= minFloatRow + 2) floatRows.add(minFloatRow + 2);
  } else {
    floatRows.add(minFloatRow + (rng() < 0.45 && maxFloatRow > minFloatRow ? 1 : 0));
  }

  // Decide floating platform horizontal spans gently so multi-tile sky bridges form reliably
  const floatSlots = new Uint8Array(cellCount);
  const targetFloatClusters =
    plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS
      ? Math.max(3, Math.min(6, Math.round(gridCols / 4.5)))
      : Math.max(2, Math.min(4, Math.round(gridCols / 7.5)));

  const floatRowList = [...floatRows];
  for (let k = 0; k < targetFloatClusters; k++) {
    const r = floatRowList[k % floatRowList.length];
    const slotCenter = Math.round(
      2 + ((k + 0.5) / targetFloatClusters) * Math.max(4, gridCols - 5) + (rng() - 0.5) * 1.6
    );
    const spanLen = plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS
      ? 2 + Math.floor(rng() * 3) // 2..4 tiles wide!
      : 1 + Math.floor(rng() * 2); // 1..2 tiles wide!
    const c0 = Math.max(2, Math.min(gridCols - 2 - spanLen, slotCenter - Math.floor(spanLen * 0.5)));

    // Verify open vertical clearance above ground (at least 2 full rows above targetSurfRow)
    let clear = true;
    for (let c = c0 - 1; c <= c0 + spanLen; c++) {
      if (c < 1 || c >= gridCols - 1) {
        clear = false;
        break;
      }
      const surfR = topologyPlan.targetSurfRow[c];
      if (surfR >= 0 && surfR <= r + 1) {
        clear = false;
        break;
      }
      if (floatSlots[r * gridCols + c]) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;
    for (let c = c0; c < c0 + spanLen; c++) {
      floatSlots[r * gridCols + c] = spanLen === 1 ? 1 : c === c0 ? 2 : c === c0 + spanLen - 1 ? 4 : 3;
    }
  }

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const idx = r * gridCols + c;
      const dom = new Uint8Array(TILE_COUNT);
      const wts = new Float32Array(TILE_COUNT);
      const biome = colBiomes[c];
      const matRule = getBiomeMaterialRule(biome);
      const isChan = topologyPlan.isChannel[c] === 1;
      const surfR = topologyPlan.targetSurfRow[c];
      const fSlot = floatSlots[idx];

      // Top sky row (r === 0) is ALWAYS open sky air for headroom
      if (r === 0) {
        dom[SKY_AIR_IDX] = 1;
        wts[SKY_AIR_IDX] = 1.0;
        domains[idx] = dom;
        cellWeights[idx] = wts;
        continue;
      }

      // Floating platform slot (can even hover over water channels!)
      if (fSlot > 0) {
        const targetId =
          fSlot === 1
            ? 'float_solo'
            : fSlot === 2
              ? 'float_left'
              : fSlot === 3
                ? 'float_mid'
                : 'float_right';
        const fIdx = TILE_INDEX_BY_ID.get(targetId);
        dom[fIdx] = 1;
        wts[fIdx] = 3.0 * plan.floatBoost;
        // Also allow sky_air on non-floating topologies occasionally so WFC has genuine choice
        if (plan.topology !== WFC_TOPOLOGIES.FLOATING_ISLANDS && fSlot === 1) {
          dom[SKY_AIR_IDX] = 1;
          wts[SKY_AIR_IDX] = 0.35;
        }
        domains[idx] = dom;
        cellWeights[idx] = wts;
        continue;
      }

      // Open water channel column (below any floating platform)
      if (isChan) {
        const belowFloat = r > 0 && floatSlots[(r - 1) * gridCols + c] > 0;
        if (r >= gridRows - 3 && !belowFloat) {
          dom[WATER_CHANNEL_IDX] = 1;
          wts[WATER_CHANNEL_IDX] = 3.0;
        } else {
          dom[SKY_AIR_IDX] = 1;
          wts[SKY_AIR_IDX] = 3.0;
          // Allow WFC light fixtures right on top of a floating platform spanning a channel!
          if (r < gridRows - 1 && floatSlots[(r + 1) * gridCols + c] > 0) {
            enableMaterialLights(dom, wts, matRule, 1.35);
          }
          if (r >= gridRows - 4) {
            dom[WATER_CHANNEL_IDX] = 1;
            wts[WATER_CHANNEL_IDX] = 1.5;
          }
        }
        domains[idx] = dom;
        cellWeights[idx] = wts;
        continue;
      }

      // Grounded column: classify row relative to surfR
      if (r < surfR - 1) {
        dom[SKY_AIR_IDX] = 1;
        wts[SKY_AIR_IDX] = 4.0;
        if (r < gridRows - 1 && floatSlots[(r + 1) * gridCols + c] > 0) {
          enableMaterialLights(dom, wts, matRule, 1.45);
        }
      } else if (r === surfR - 1) {
        // Directly above ground surface: either open air OR a WFC light fixture tile!
        dom[SKY_AIR_IDX] = 1;
        wts[SKY_AIR_IDX] = 2.6;
        enableMaterialLights(dom, wts, matRule, 1.15);
      } else if (r === surfR) {
        // Ground surface tile: filter strictly to this column's material group!
        const leftIsWater = c > 0 && topologyPlan.isChannel[c - 1] === 1;
        const rightIsWater = c < gridCols - 1 && topologyPlan.isChannel[c + 1] === 1;
        for (let t = 0; t < TILE_COUNT; t++) {
          const tile = WFC_TILE_CATALOG[t];
          if (tile.category !== 'surface' || tile.group !== matRule.group) continue;

          const isLeftEdge = tile.sockets.W === S.WATER;
          const isRightEdge = tile.sockets.E === S.WATER;
          if (isLeftEdge && !leftIsWater) continue;
          if (isRightEdge && !rightIsWater) continue;
          if (!isLeftEdge && leftIsWater && (tile.sockets.W === S.SOLID || tile.sockets.W === S.SLOPE_HI)) {
            continue;
          }
          if (!isRightEdge && rightIsWater && (tile.sockets.E === S.SOLID || tile.sockets.E === S.SLOPE_HI)) {
            continue;
          }

          let w = tile.weight;
          if (tile.shapeKind === 'organic_basin') w *= matRule.basinBias;
          if (tile.element?.category === 'boulder') w *= matRule.boulderBias;
          if ((isLeftEdge && leftIsWater) || (isRightEdge && rightIsWater)) w *= 3.5;

          // Bias directional slopes toward neighboring target surface elevation
          if (!leftIsWater && !rightIsWater) {
            const prevR = c > 0 ? topologyPlan.targetSurfRow[c - 1] : surfR;
            const nextR = c < gridCols - 1 ? topologyPlan.targetSurfRow[c + 1] : surfR;
            if (prevR >= 0 && nextR >= 0) {
              if (nextR < surfR && (tile.shapeKind.endsWith('_up'))) w *= 2.4;
              if (nextR > surfR && (tile.shapeKind.endsWith('_dn'))) w *= 2.4;
            }
          }

          dom[t] = 1;
          wts[t] = Math.max(0.05, w);
        }
      } else {
        // Sub-surface interior row (r > surfR): solid core OR WFC cavern/bunker/geode!
        const depthBelowSurf = r - surfR;
        const rowsAboveSeabed = gridRows - 1 - r;
        const canCarveCavern =
          depthBelowSurf >= 1 &&
          rowsAboveSeabed >= 2 &&
          c >= 2 &&
          c <= gridCols - 3 &&
          !topologyPlan.isChannel[c - 1] &&
          !topologyPlan.isChannel[c + 1];

        for (let t = 0; t < TILE_COUNT; t++) {
          const tile = WFC_TILE_CATALOG[t];
          if (tile.group !== matRule.group) continue;
          if (tile.category === 'interior') {
            dom[t] = 1;
            wts[t] = tile.weight;
          } else if (tile.category === 'cavern' && canCarveCavern) {
            dom[t] = 1;
            wts[t] = tile.weight * matRule.cavernBias * plan.cavernBoost;
          }
        }
      }

      // Safety guard: guarantee non-empty domain
      let anyAllowed = false;
      for (let t = 0; t < TILE_COUNT; t++) {
        if (dom[t]) {
          anyAllowed = true;
          break;
        }
      }
      if (!anyAllowed) {
        dom[SKY_AIR_IDX] = 1;
        wts[SKY_AIR_IDX] = 1.0;
      }

      domains[idx] = dom;
      cellWeights[idx] = wts;
    }
  }

  return { domains, cellWeights };
}

function enableMaterialLights(dom, wts, matRule, boost = 1.0) {
  const lw = matRule.lightWeights || {};
  const map = [
    ['light_streetlamp', lw.streetlamp || 0],
    ['light_lantern', lw.lantern || 0],
    ['light_tiki', lw.tiki || 0],
    ['light_crystal', lw.crystal || 0],
  ];
  for (let i = 0; i < map.length; i++) {
    const w = map[i][1];
    if (w <= 0) continue;
    const tIdx = TILE_INDEX_BY_ID.get(map[i][0]);
    dom[tIdx] = 1;
    wts[tIdx] = w * boost;
  }
}

/**
 * Runs true Wave Function Collapse:
 *   1. Initial AC-3 constraint propagation over all cells.
 *   2. Repeatedly selects the uncollapsed cell with minimum Shannon entropy (MRV + tiny noise).
 *   3. Collapses that cell to one allowed tile sampled proportionally to its rule weight.
 *   4. Propagates neighbor socket constraints via queue-based arc consistency until quiescent.
 *   5. Returns `{ ok: true, grid }` or `{ ok: false }` on contradiction (so caller retries with new seed).
 */
function runWfcSolveAttempt(gridCols, gridRows, initDomains, cellWeights, rng) {
  const cellCount = gridCols * gridRows;
  const doms = new Array(cellCount);
  const collapsed = new Int16Array(cellCount);
  collapsed.fill(-1);
  const queue = [];
  const inQueue = new Uint8Array(cellCount);

  const enqueue = (idx) => {
    if (!inQueue[idx]) {
      inQueue[idx] = 1;
      queue.push(idx);
    }
  };

  for (let i = 0; i < cellCount; i++) {
    doms[i] = new Uint8Array(initDomains[i]);
    let count = 0;
    let only = -1;
    for (let t = 0; t < TILE_COUNT; t++) {
      if (doms[i][t]) {
        count++;
        only = t;
      }
    }
    if (count === 0) return { ok: false, grid: null };
    if (count === 1) collapsed[i] = only;
    enqueue(i);
  }

  const propagate = () => {
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      inQueue[cur] = 0;
      const cx = cur % gridCols;
      const cy = (cur - cx) / gridCols;
      const curDom = doms[cur];

      for (let d = 0; d < 4; d++) {
        const nx = cx + DIR_DX[d];
        const ny = cy + DIR_DY[d];
        if (nx < 0 || nx >= gridCols || ny < 0 || ny >= gridRows) continue;
        const nIdx = ny * gridCols + nx;
        const nDom = doms[nIdx];
        const adjDir = WFC_ADJ[d];

        let changed = false;
        let remaining = 0;
        let lastTile = -1;

        for (let nt = 0; nt < TILE_COUNT; nt++) {
          if (!nDom[nt]) continue;
          let supported = false;
          for (let ct = 0; ct < TILE_COUNT; ct++) {
            if (curDom[ct] && adjDir[ct][nt]) {
              supported = true;
              break;
            }
          }
          if (!supported) {
            nDom[nt] = 0;
            changed = true;
          } else {
            remaining++;
            lastTile = nt;
          }
        }

        if (remaining === 0) return false;
        if (changed) {
          if (remaining === 1) collapsed[nIdx] = lastTile;
          enqueue(nIdx);
        }
      }
    }
    queue.length = 0;
    return true;
  };

  if (!propagate()) return { ok: false, grid: null };

  // Main collapse loop: Minimum Shannon Entropy selection -> Weighted collapse -> AC-3 propagate
  for (let step = 0; step < cellCount; step++) {
    let bestIdx = -1;
    let bestEntropy = Infinity;

    for (let i = 0; i < cellCount; i++) {
      if (collapsed[i] !== -1) continue;
      const dom = doms[i];
      const wts = cellWeights[i];
      let sumW = 0;
      let sumWLogW = 0;
      let count = 0;
      let only = -1;
      for (let t = 0; t < TILE_COUNT; t++) {
        if (!dom[t]) continue;
        const w = wts[t] > 0 ? wts[t] : 0.01;
        sumW += w;
        sumWLogW += w * Math.log(w);
        count++;
        only = t;
      }
      if (count === 0) return { ok: false, grid: null };
      if (count === 1) {
        collapsed[i] = only;
        continue;
      }
      const entropy = Math.log(sumW) - sumWLogW / sumW + rng() * WFC_CONFIG.ENTROPY_NOISE_EPS;
      if (entropy < bestEntropy) {
        bestEntropy = entropy;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break; // All cells collapsed cleanly!

    // Weighted random collapse of bestIdx
    const dom = doms[bestIdx];
    const wts = cellWeights[bestIdx];
    let totalW = 0;
    for (let t = 0; t < TILE_COUNT; t++) {
      if (dom[t]) totalW += wts[t] > 0 ? wts[t] : 0.01;
    }
    let pick = rng() * totalW;
    let chosen = -1;
    for (let t = 0; t < TILE_COUNT; t++) {
      if (!dom[t]) continue;
      pick -= wts[t] > 0 ? wts[t] : 0.01;
      chosen = t;
      if (pick <= 0) break;
    }

    dom.fill(0);
    dom[chosen] = 1;
    collapsed[bestIdx] = chosen;
    enqueue(bestIdx);

    if (!propagate()) return { ok: false, grid: null };
  }

  return { ok: true, grid: collapsed };
}

/**
 * Solves a full WFC grid for the given map dimensions, biome palette, and archetype plan.
 * Retries with derived seeded RNG on any contradiction, guaranteeing a valid collapsed grid.
 */
export function solveWfcTerrainGrid({
  width,
  height,
  waterY,
  terrainPct = 42,
  waterPct = 12,
  forcedArchetype = 'random',
  biomePalette = ['grass'],
  rng,
}) {
  const aboveWaterShare = Math.max(18, 100 - waterPct);
  const fillRatio = Math.max(0.16, Math.min(0.88, terrainPct / aboveWaterShare));
  const skyTop = Math.max(
    WFC_CONFIG.MIN_SKY_HEADROOM_PX,
    Math.round(height * WFC_CONFIG.MIN_SKY_HEADROOM_FRAC)
  );
  const usableH = Math.max(360, waterY + WFC_CONFIG.TILE_H - skyTop);

  const gridCols = Math.max(
    WFC_CONFIG.MIN_GRID_COLS,
    Math.min(WFC_CONFIG.MAX_GRID_COLS, Math.round(width / WFC_CONFIG.TILE_W))
  );
  const gridRows = Math.max(
    WFC_CONFIG.MIN_GRID_ROWS,
    Math.min(WFC_CONFIG.MAX_GRID_ROWS, Math.round(usableH / WFC_CONFIG.TILE_H))
  );
  const tileW = width / gridCols;
  const tileH = usableH / gridRows;

  const plan = resolveWfcArchetypePlan(forcedArchetype, rng);
  const biomeZones = buildWfcBiomeZones(width, biomePalette, rng);

  // Assign each macro-column its exact biome from biomeZones
  const colBiomes = new Array(gridCols);
  for (let c = 0; c < gridCols; c++) {
    const cx = (c + 0.5) * tileW;
    let b = biomeZones[biomeZones.length - 1].biome;
    for (let z = 0; z < biomeZones.length; z++) {
      if (cx >= biomeZones[z].x0 && cx <= biomeZones[z].x1) {
        b = biomeZones[z].biome;
        break;
      }
    }
    colBiomes[c] = b;
  }

  let solvedGrid = null;
  let solvedTopology = null;
  let attemptsUsed = 0;
  let usedFallback = false;

  for (let attempt = 0; attempt < WFC_CONFIG.MAX_SOLVE_ATTEMPTS; attempt++) {
    attemptsUsed = attempt + 1;
    const topoPlan = buildColumnTopologyPlan(gridCols, gridRows, plan, fillRatio, colBiomes, rng);
    const { domains, cellWeights } = buildCellDomainsAndWeights(
      gridCols,
      gridRows,
      colBiomes,
      topoPlan,
      plan,
      rng
    );
    const res = runWfcSolveAttempt(gridCols, gridRows, domains, cellWeights, rng);
    if (res.ok) {
      solvedGrid = res.grid;
      solvedTopology = topoPlan;
      break;
    }
  }

  // Deterministic fallback if all attempts hit a rare edge contradiction
  if (!solvedGrid) {
    usedFallback = true;
    solvedTopology = buildColumnTopologyPlan(gridCols, gridRows, plan, fillRatio, colBiomes, rng);
    solvedGrid = new Int16Array(gridCols * gridRows);
    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const idx = r * gridCols + c;
        const mat = getBiomeMaterialRule(colBiomes[c]);
        if (solvedTopology.isChannel[c]) {
          solvedGrid[idx] = r >= gridRows - 3 ? WATER_CHANNEL_IDX : SKY_AIR_IDX;
        } else if (r < solvedTopology.targetSurfRow[c]) {
          solvedGrid[idx] = SKY_AIR_IDX;
        } else if (r === solvedTopology.targetSurfRow[c]) {
          const fallbackId =
            mat.group === WFC_MATERIAL_GROUPS.MASONRY
              ? 'mas_roof'
              : mat.group === WFC_MATERIAL_GROUPS.CRYSTALLINE
                ? 'cry_terrace'
                : mat.group === WFC_MATERIAL_GROUPS.ALPINE
                  ? 'alp_ridge'
                  : 'org_hill_crest';
          solvedGrid[idx] = TILE_INDEX_BY_ID.get(fallbackId);
        } else {
          const solidId =
            mat.group === WFC_MATERIAL_GROUPS.MASONRY
              ? 'mas_solid'
              : mat.group === WFC_MATERIAL_GROUPS.CRYSTALLINE
                ? 'cry_solid'
                : mat.group === WFC_MATERIAL_GROUPS.ALPINE
                  ? 'alp_solid'
                  : 'org_solid';
          solvedGrid[idx] = TILE_INDEX_BY_ID.get(solidId);
        }
      }
    }
  }

  return {
    gridCols,
    gridRows,
    tileW,
    tileH,
    skyTop,
    plan,
    biomeZones,
    colBiomes,
    topologyPlan: solvedTopology,
    grid: solvedGrid,
    attemptsUsed,
    usedFallback,
  };
}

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
