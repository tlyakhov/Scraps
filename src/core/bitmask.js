'use strict';

/**
 * Shared 32-bit Bitmask Utilities.
 *
 * Used across physics, simulation entities, replay snapshots, scene state,
 * graphics settings, and audio controllers to pack >4 boolean flags into a
 * single 32-bit integer (V8/JSC Smi) per instance. This reduces object slot
 * footprint and allows multi-flag checks to execute in a single bitwise AND.
 */

const MAX_SAFE_SMI_BITS = 31;

/**
 * Builds a frozen bitmask enum object mapping each name to `1 << index`.
 * Rejects definitions exceeding 31 bits so masks remain non-negative signed
 * 32-bit integers without sign-bit surprises during bitwise ops.
 *
 * @param {readonly string[]} names - Ordered flag names.
 * @returns {Readonly<Record<string, number>>}
 */
export function createFlagBits(names) {
  if (!Array.isArray(names) || names.length > MAX_SAFE_SMI_BITS) {
    throw new RangeError(`Bitmask supports at most ${MAX_SAFE_SMI_BITS} flags (got ${names?.length}).`);
  }
  const map = {};
  for (let i = 0; i < names.length; i++) {
    map[names[i]] = 1 << i;
  }
  return Object.freeze(map);
}

/**
 * Returns true if the single bit (or any bit in `bit`) is set in `mask`.
 * @param {number} mask
 * @param {number} bit
 * @returns {boolean}
 */
export function hasFlag(mask, bit) {
  return (mask & bit) !== 0;
}

/**
 * Returns true if at least one bit in `bits` is set in `mask`.
 * @param {number} mask
 * @param {number} bits
 * @returns {boolean}
 */
export function hasAnyFlag(mask, bits) {
  return (mask & bits) !== 0;
}

/**
 * Returns true if every bit in `bits` is set in `mask`.
 * @param {number} mask
 * @param {number} bits
 * @returns {boolean}
 */
export function hasAllFlags(mask, bits) {
  return (mask & bits) === bits;
}

/**
 * Returns true if none of the bits in `bits` are set in `mask`.
 * @param {number} mask
 * @param {number} bits
 * @returns {boolean}
 */
export function hasNoneFlags(mask, bits) {
  return (mask & bits) === 0;
}

/**
 * Returns `mask` with `bit` set (when `enabled` is truthy) or cleared (when falsy).
 * @param {number} mask
 * @param {number} bit
 * @param {boolean} enabled
 * @returns {number}
 */
export function setFlag(mask, bit, enabled) {
  return enabled ? mask | bit : mask & ~bit;
}

/**
 * Toggles all bits in `bit` within `mask`.
 * @param {number} mask
 * @param {number} bit
 * @returns {number}
 */
export function toggleFlag(mask, bit) {
  return mask ^ bit;
}

/**
 * Installs prototype getter/setter accessors backed by a single integer bitmask
 * property (`fieldName`) on `proto`, plus `hasFlag`, `hasAnyFlag`, `hasAllFlags`,
 * and `setFlag` convenience methods.
 *
 * Instances only allocate the single `this[fieldName]` integer slot instead of
 * N separate boolean properties, while existing `obj.prop` reads/writes remain
 * ergonomic and backward-compatible.
 *
 * @param {object} proto - Class prototype (or plain prototype object).
 * @param {string} fieldName - Name of the integer bitmask slot on each instance (e.g. `'flags'`).
 * @param {Record<string, number>} propToBitMap - Map of JS property names to single-bit masks.
 * @param {{ readOnly?: boolean, enumerable?: boolean }} [options]
 */
export function defineBitmaskAccessors(proto, fieldName, propToBitMap, options = {}) {
  const readOnly = !!options.readOnly;
  const enumerable = !!options.enumerable;
  const descriptors = {};

  for (const [propName, bit] of Object.entries(propToBitMap)) {
    const desc = {
      enumerable,
      configurable: true,
      get() {
        return (this[fieldName] & bit) !== 0;
      },
    };
    if (!readOnly) {
      desc.set = function setBit(val) {
        if (val) {
          this[fieldName] |= bit;
        } else {
          this[fieldName] &= ~bit;
        }
      };
    }
    descriptors[propName] = desc;
  }

  Object.defineProperties(proto, descriptors);

  if (typeof proto.hasFlag !== 'function') {
    proto.hasFlag = function hasFlagMethod(bit) {
      return (this[fieldName] & bit) !== 0;
    };
  }
  if (typeof proto.hasAnyFlag !== 'function') {
    proto.hasAnyFlag = function hasAnyFlagMethod(bits) {
      return (this[fieldName] & bits) !== 0;
    };
  }
  if (typeof proto.hasAllFlags !== 'function') {
    proto.hasAllFlags = function hasAllFlagsMethod(bits) {
      return (this[fieldName] & bits) === bits;
    };
  }
  if (!readOnly && typeof proto.setFlag !== 'function') {
    proto.setFlag = function setFlagMethod(bit, enabled) {
      if (enabled) {
        this[fieldName] |= bit;
      } else {
        this[fieldName] &= ~bit;
      }
      return this;
    };
  }
}
