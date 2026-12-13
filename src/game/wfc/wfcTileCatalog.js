'use strict';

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
export const TILE_COUNT = WFC_TILE_CATALOG.length;
export const TILE_INDEX_BY_ID = new Map(WFC_TILE_CATALOG.map((t, i) => [t.id, i]));
export const SKY_AIR_IDX = TILE_INDEX_BY_ID.get('sky_air');
export const WATER_CHANNEL_IDX = TILE_INDEX_BY_ID.get('water_channel');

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

export const WFC_ADJ = buildAdjacencyTables();
export const DIR_DX = [0, 1, 0, -1];
export const DIR_DY = [-1, 0, 1, 0];

