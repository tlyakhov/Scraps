'use strict';

/**
 * Lightweight Hybrid Entity-Component-System (`EcsWorld`).
 *
 * Designed specifically for Scraps' dynamic world entities (projectiles, mines,
 * walker bombs, airstrike planes, grappling hooks, flame embers, and registered
 * Scraps) without heavy archetype boilerplate:
 *
 * - Entities are monotonic positive integers (`1, 2, 3, ...`) with optional debug tags.
 * - Components are plain JS objects stored in per-component `Map<entityId, data>` stores.
 * - `query(...componentNames)` picks the **smallest** component store as the outer loop
 *   and checks membership in the remaining stores (`O(min |S_i| * k)`), avoiding full
 *   world scans and keeping allocation minimal.
 * - Ordered systems (`addSystem` / `runSystems`) execute deterministic simulation passes
 *   in ascending `priority` order.
 */

/**
 * Standard component keys used across Scraps simulation systems.
 *
 * @readonly
 * @enum {string}
 */
export const COMPONENT = Object.freeze({
  TRANSFORM: 'transform',
  PHYSICS_BODY: 'physicsBody',
  PROJECTILE: 'projectile',
  FUSE: 'fuse',
  MINE: 'mine',
  WALKER: 'walker',
  AIRPLANE: 'airplane',
  GRAPPLE: 'grapple',
  FLAME_EMBER: 'flameEmber',
  LIFETIME: 'lifetime',
  RENDER_BINDING: 'renderBinding',
  CHARACTER_REF: 'characterRef',
  FLAG: 'flag',
});

/**
 * Lightweight hybrid ECS registry and ordered system runner.
 */
export class EcsWorld {
  constructor() {
    this._nextEntityId = 1;
    /** @type {Set<number>} */
    this._entities = new Set();
    /** @type {Map<number, string>} */
    this._tags = new Map();
    /** @type {Map<string, Map<number, object>>} */
    this._stores = new Map();
    /** @type {Array<{name:string, fn:Function, priority:number}>} */
    this._systems = [];
  }

  /**
   * Allocates a new entity ID with an optional human-readable tag for debugging.
   *
   * @param {string} [tag='entity'] - Optional descriptive label (e.g. `'projectile'`, `'mine'`).
   * @returns {number} Newly allocated integer entity ID.
   */
  createEntity(tag = 'entity') {
    const id = this._nextEntityId++;
    this._entities.add(id);
    if (tag) this._tags.set(id, tag);
    return id;
  }

  /**
   * Checks whether an entity ID is currently alive in the world.
   *
   * @param {number} id - Entity ID.
   * @returns {boolean} `true` if alive.
   */
  hasEntity(id) {
    return this._entities.has(id);
  }

  /**
   * Returns the optional debug tag assigned to an entity.
   *
   * @param {number} id - Entity ID.
   * @returns {string|null} Tag string or `null`.
   */
  getTag(id) {
    return this._tags.get(id) || null;
  }

  /**
   * Destroys an entity and removes all components attached to it across every store.
   *
   * @param {number} id - Entity ID to remove.
   * @returns {boolean} `true` if the entity existed and was removed.
   */
  destroyEntity(id) {
    if (!this._entities.delete(id)) return false;
    this._tags.delete(id);
    for (const store of this._stores.values()) {
      store.delete(id);
    }
    return true;
  }

  /**
   * Attaches or replaces a component data object on an existing entity.
   *
   * @template T
   * @param {number} id - Target entity ID.
   * @param {string} componentName - Component key (prefer `COMPONENT.*`).
   * @param {T} data - Plain component payload object.
   * @returns {T|null} Attached data object, or `null` if the entity does not exist.
   */
  addComponent(id, componentName, data) {
    if (!this._entities.has(id)) return null;
    let store = this._stores.get(componentName);
    if (!store) {
      store = new Map();
      this._stores.set(componentName, store);
    }
    store.set(id, data);
    return data;
  }

  /**
   * Retrieves a component attached to an entity.
   *
   * @param {number} id - Entity ID.
   * @param {string} componentName - Component key.
   * @returns {object|undefined} Component data or `undefined`.
   */
  getComponent(id, componentName) {
    return this._stores.get(componentName)?.get(id);
  }

  /**
   * Checks whether an entity currently has the given component.
   *
   * @param {number} id - Entity ID.
   * @param {string} componentName - Component key.
   * @returns {boolean} `true` if attached.
   */
  hasComponent(id, componentName) {
    return this._stores.get(componentName)?.has(id) || false;
  }

  /**
   * Removes a single component from an entity without destroying the entity.
   *
   * @param {number} id - Entity ID.
   * @param {string} componentName - Component key.
   * @returns {boolean} `true` if the component existed and was removed.
   */
  removeComponent(id, componentName) {
    return this._stores.get(componentName)?.delete(id) || false;
  }

  /**
   * Returns all live entity IDs that possess **every** specified component.
   * Iterates the smallest participating component store first for optimal performance.
   *
   * @param {...string} componentNames - Required component keys.
   * @returns {number[]} Matching entity IDs (safe to iterate even if systems destroy entities).
   */
  query(...componentNames) {
    if (componentNames.length === 0) return Array.from(this._entities);

    // Find the smallest component store to minimize intersection checks
    let smallestStore = null;
    let smallestIdx = 0;
    const stores = new Array(componentNames.length);
    for (let i = 0; i < componentNames.length; i++) {
      const st = this._stores.get(componentNames[i]);
      if (!st || st.size === 0) return [];
      stores[i] = st;
      if (!smallestStore || st.size < smallestStore.size) {
        smallestStore = st;
        smallestIdx = i;
      }
    }

    const result = [];
    for (const id of smallestStore.keys()) {
      let matchesAll = true;
      for (let i = 0; i < stores.length; i++) {
        if (i === smallestIdx) continue;
        if (!stores[i].has(id)) {
          matchesAll = false;
          break;
        }
      }
      if (matchesAll) result.push(id);
    }
    return result;
  }

  /**
   * Counts live entities possessing all specified components without allocating an ID array.
   *
   * @param {...string} componentNames - Required component keys.
   * @returns {number} Number of matching entities.
   */
  count(...componentNames) {
    if (componentNames.length === 0) return this._entities.size;
    if (componentNames.length === 1) return this._stores.get(componentNames[0])?.size || 0;
    return this.query(...componentNames).length;
  }

  /**
   * Registers a simulation system executed during `runSystems(dt, ctx)`.
   * Lower `priority` values run earlier in the frame.
   *
   * @param {string} name - Unique system name (useful for profiling & removal).
   * @param {(world: EcsWorld, dt: number, ctx: object) => void} fn - System step function.
   * @param {number} [priority=0] - Execution order priority (ascending).
   */
  addSystem(name, fn, priority = 0) {
    if (typeof fn !== 'function') return;
    this.removeSystem(name);
    this._systems.push({ name, fn, priority });
    this._systems.sort((a, b) => a.priority - b.priority);
  }

  /**
   * Unregisters a previously added system by name.
   *
   * @param {string} name - System name.
   * @returns {boolean} `true` if removed.
   */
  removeSystem(name) {
    const idx = this._systems.findIndex((s) => s.name === name);
    if (idx < 0) return false;
    this._systems.splice(idx, 1);
    return true;
  }

  /**
   * Executes all registered systems in priority order.
   *
   * @param {number} dt - Fixed simulation timestep in seconds.
   * @param {object} [ctx={}] - Shared simulation context passed to each system.
   */
  runSystems(dt, ctx = {}) {
    for (let i = 0; i < this._systems.length; i++) {
      this._systems[i].fn(this, dt, ctx);
    }
  }

  /**
   * Total count of currently live entities.
   *
   * @returns {number}
   */
  get entityCount() {
    return this._entities.size;
  }

  /**
   * Clears all entities and component stores (keeps registered systems unless `clearSystems` is true).
   *
   * @param {boolean} [clearSystems=false] - Whether to also remove registered systems.
   */
  clear(clearSystems = false) {
    this._entities.clear();
    this._tags.clear();
    this._stores.clear();
    if (clearSystems) {
      this._systems.length = 0;
    }
  }
}
