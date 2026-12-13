'use strict';

/**
 * Re-exports pure wardrobe accessory definitions from `src/data/accessoriesCatalog.js`
 * so legacy art/UI imports continue working without circular dependencies.
 */
export {
  ACCESSORY_CATALOG,
  getDefaultAccessories,
  sanitizeAccessories,
} from '../data/accessoriesCatalog.js';
