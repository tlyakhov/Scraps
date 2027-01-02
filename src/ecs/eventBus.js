'use strict';

/**
 * Lightweight Synchronous Event Bus (`EventBus`) & Canonical Simulation Event Catalog (`SIM_EVENTS`).
 *
 * Decouples pure gameplay simulation (`MatchSimulation`, `WeaponSystem`, `Scrap`) from
 * presentation and audio consumers (`BattleScene`, `BattleEffectsPresenter`,
 * `BattleAudioReactor`, `ActionReplayController`, `HUD`).
 *
 * Design notes:
 * - Zero external dependencies; runs identically in browsers and headless JavaScriptCore.
 * - Handlers are invoked synchronously in registration order so simulation-frame ordering
 *   remains deterministic.
 * - `on()` returns an unsubscribe closure so listeners can tear down cleanly on match reset.
 */

/**
 * Canonical domain event names emitted by the Scraps simulation layer.
 *
 * @readonly
 * @enum {string}
 */
export const SIM_EVENTS = Object.freeze({
  MATCH_STARTED: 'match:started',
  TURN_STARTED: 'turn:started',
  TURN_ENDED: 'turn:ended',
  TURN_END_NOTICE: 'turn:end_notice',
  WEAPON_FIRED: 'weapon:fired',
  EXPLOSION: 'combat:explosion',
  TERRAIN_CARVED: 'terrain:carved',
  BARRIER_BUILT: 'terrain:barrier_built',
  CHARACTER_DAMAGED: 'character:damaged',
  CHARACTER_ELIMINATED: 'character:eliminated',
  CHARACTER_SPLASHED: 'character:splashed',
  GRAPPLE_FIRED: 'utility:grapple_fired',
  GRAPPLE_ANCHORED: 'utility:grapple_anchored',
  GRAPPLE_RELEASED: 'utility:grapple_released',
  MINE_PLANTED: 'utility:mine_planted',
  MINE_TRIGGERED: 'utility:mine_triggered',
  AIRSTRIKE_CALLED: 'weapon:airstrike_called',
  WALKER_LAUNCHED: 'weapon:walker_launched',
  MELEE_STRIKE: 'weapon:melee_strike',
  SHOVEL_DUG: 'utility:shovel_dug',
  SUDDEN_DEATH_RISE: 'match:sudden_death_rise',
  FLAG_PICKED_UP: 'ctf:flag_picked_up',
  FLAG_DROPPED: 'ctf:flag_dropped',
  FLAG_RETURNED: 'ctf:flag_returned',
  FLAG_CAPTURED: 'ctf:flag_captured',
  STRATEGY_CHANGED: 'ai:strategy_changed',
  ACTIVE_CHARACTER_SWITCHED: 'player:character_switched',
  MATCH_OVER: 'match:over',
});

/**
 * Synchronous publish/subscribe bus for simulation-to-presentation communication.
 */
export class EventBus {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this._listeners = new Map();
  }

  /**
   * Registers a persistent listener for `event`.
   *
   * @param {string} event - Event identifier (prefer a `SIM_EVENTS.*` constant).
   * @param {Function} handler - Callback receiving the event payload object.
   * @returns {() => void} Unsubscribe function that removes this listener.
   */
  on(event, handler) {
    if (typeof handler !== 'function') return () => {};
    let bucket = this._listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this._listeners.set(event, bucket);
    }
    bucket.add(handler);
    return () => this.off(event, handler);
  }

  /**
   * Registers a one-shot listener that automatically unsubscribes before firing.
   *
   * @param {string} event - Event identifier.
   * @param {Function} handler - Callback invoked at most once.
   * @returns {() => void} Unsubscribe function.
   */
  once(event, handler) {
    if (typeof handler !== 'function') return () => {};
    const wrapper = (payload) => {
      this.off(event, wrapper);
      handler(payload);
    };
    return this.on(event, wrapper);
  }

  /**
   * Removes a previously registered listener.
   *
   * @param {string} event - Event identifier.
   * @param {Function} handler - Previously registered callback.
   */
  off(event, handler) {
    const bucket = this._listeners.get(event);
    if (!bucket) return;
    bucket.delete(handler);
    if (bucket.size === 0) {
      this._listeners.delete(event);
    }
  }

  /**
   * Synchronously dispatches `payload` to every listener subscribed to `event`.
   * Copies the active listener list only if mutating during dispatch could occur
   * (iterates a snapshot array when non-empty for complete re-entrancy safety).
   *
   * @param {string} event - Event identifier.
   * @param {object} [payload] - Structured event data.
   * @returns {number} Number of listeners invoked.
   */
  emit(event, payload = undefined) {
    const bucket = this._listeners.get(event);
    if (!bucket || bucket.size === 0) return 0;
    const handlers = Array.from(bucket);
    for (let i = 0; i < handlers.length; i++) {
      handlers[i](payload);
    }
    return handlers.length;
  }

  /**
   * Returns the number of registered listeners for a specific event, or total
   * listeners across all events when `event` is omitted.
   *
   * @param {string} [event] - Optional event name to inspect.
   * @returns {number} Active listener count.
   */
  listenerCount(event) {
    if (event !== undefined) {
      return this._listeners.get(event)?.size || 0;
    }
    let total = 0;
    for (const bucket of this._listeners.values()) {
      total += bucket.size;
    }
    return total;
  }

  /**
   * Removes all listeners for a specific event, or resets the entire bus when omitted.
   *
   * @param {string} [event] - Optional single event channel to clear.
   */
  clear(event) {
    if (event !== undefined) {
      this._listeners.delete(event);
    } else {
      this._listeners.clear();
    }
  }
}
