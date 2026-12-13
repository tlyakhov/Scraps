'use strict';

/**
 * Centralized Persistence Adapter (`StorageAdapter`) for Scraps.
 *
 * Isolates all browser `localStorage` access, JSON serialization, schema fallback,
 * and quota/security error handling behind a single clean interface. Automatically
 * falls back to an isolated in-memory Map when running in headless Node/JSC test
 * environments or restricted browser privacy modes.
 */

const memoryFallbackStore = new Map();
const MISSING = Symbol('STORAGE_MISSING');

/**
 * Resolves the underlying storage backend (`window.localStorage` when accessible,
 * otherwise `null` so callers fall back cleanly to the in-memory store).
 *
 * @returns {Storage | null}
 */
function resolveNativeStorage() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage !== null) {
      return localStorage;
    }
  } catch {
    // Private-browsing or sandboxed iframe may throw SecurityError on access.
  }
  return null;
}

/**
 * Reads and JSON-parses a stored value for `key`, returning `fallback` if missing,
 * corrupt, or inaccessible.
 *
 * @template T
 * @param {string} key - Storage key identifier.
 * @param {T} [fallback=null] - Value returned when key is absent or invalid JSON.
 * @returns {T}
 */
export function readJsonStorage(key, fallback = null) {
  if (!key) return fallback;
  const native = resolveNativeStorage();
  try {
    const raw = native ? native.getItem(key) : memoryFallbackStore.get(key);
    if (raw === null || raw === undefined) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Serializes `value` as JSON and writes it under `key`. Swallows storage quota
 * or privacy errors gracefully and returns whether the write succeeded.
 *
 * @param {string} key - Storage key identifier.
 * @param {*} value - JSON-serializable payload.
 * @returns {boolean} True when persisted successfully.
 */
export function writeJsonStorage(key, value) {
  if (!key) return false;
  const serialized = JSON.stringify(value);
  const native = resolveNativeStorage();
  try {
    if (native) {
      native.setItem(key, serialized);
    } else {
      memoryFallbackStore.set(key, serialized);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes a single key from storage (native `localStorage` or memory fallback).
 *
 * @param {string} key - Storage key identifier.
 * @returns {void}
 */
export function removeStorageKey(key) {
  if (!key) return;
  const native = resolveNativeStorage();
  try {
    if (native) {
      native.removeItem(key);
    } else {
      memoryFallbackStore.delete(key);
    }
  } catch {
    // Ignore restricted storage environments.
  }
}

/**
 * Reads a key with optional legacy-key migration: if `primaryKey` is absent,
 * attempts to read each key in `legacyKeys` in order and passes the raw value
 * through `migrateFn(raw, legacyKey)` before persisting under `primaryKey`.
 *
 * @template T
 * @param {string} primaryKey - Current schema storage key.
 * @param {{
 *   legacyKeys?: string[],
 *   migrateFn?: (raw: any, legacyKey: string) => T,
 *   fallback?: T
 * }} [options]
 * @returns {T}
 */
export function readJsonWithMigration(primaryKey, options = {}) {
  const { legacyKeys = [], migrateFn = null, fallback = null } = options;
  const current = readJsonStorage(primaryKey, MISSING);
  if (current !== MISSING) return current;

  for (let i = 0; i < legacyKeys.length; i++) {
    const legKey = legacyKeys[i];
    const legVal = readJsonStorage(legKey, MISSING);
    if (legVal !== MISSING) {
      const migrated = typeof migrateFn === 'function' ? migrateFn(legVal, legKey) : legVal;
      writeJsonStorage(primaryKey, migrated);
      return migrated;
    }
  }
  return fallback;
}

/**
 * Clears the headless in-memory fallback map (useful for isolating unit tests).
 *
 * @returns {void}
 */
export function clearMemoryStorage() {
  memoryFallbackStore.clear();
}
