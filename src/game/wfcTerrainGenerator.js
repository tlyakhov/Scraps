'use strict';

/**
 * Compatibility Barrel for the Modular Wave Function Collapse Terrain Generator.
 *
 * Implementation is decomposed into three single-responsibility modules under `src/game/wfc/`:
 *  - `wfcTileCatalog.js` — Material rules, socket compatibility tables, and tile prototypes
 *  - `wfcSolver.js`      — Minimum-entropy MRV collapse + AC-3 constraint propagation
 *  - `wfcRealizer.js`    — Material-specific SDF sculpting, caverns, floating ledges, and WFC lights
 */

export {
  WFC_CONFIG,
  WFC_TOPOLOGIES,
  WFC_MATERIAL_GROUPS,
  BIOME_MATERIAL_RULES,
  WFC_SOCKETS,
  WFC_TILE_CATALOG,
  getBiomeMaterialRule,
} from './wfc/wfcTileCatalog.js';
export {
  resolveWfcArchetypePlan,
  buildWfcBiomeZones,
  solveWfcTerrainGrid,
} from './wfc/wfcSolver.js';
export { realizeWfcTerrain } from './wfc/wfcRealizer.js';
