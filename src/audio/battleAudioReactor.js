'use strict';

/**
 * Event-Driven Battle Audio Reactor (`BattleAudioReactor`).
 *
 * Subscribes to pure simulation events emitted via `EventBus` (`SIM_EVENTS`) and
 * triggers procedural Web Audio SFX (`sfx`), cute species voices (`scrapVoices`),
 * and adaptive lo-fi beat mood surges (`lofiMusic`).
 *
 * Keeping audio reactions here guarantees that `MatchSimulation`, `WeaponSystem`,
 * and headless AI-vs-AI simulations stay free of audio side effects.
 */

import { SIM_EVENTS } from '../ecs/eventBus.js';
import { sfx } from './sfx.js';
import { lofiMusic } from './lofiMusic.js';

export class BattleAudioReactor {
  /**
   * @param {import('../ecs/eventBus.js').EventBus} eventBus - Shared match event bus.
   */
  constructor(eventBus) {
    this.eventBus = eventBus;
    /** @type {Array<() => void>} */
    this._unsubs = [];
    this._bind();
  }

  /**
   * Subscribes all audio reactions to the simulation event bus.
   */
  _bind() {
    const bus = this.eventBus;
    if (!bus) return;

    this._unsubs.push(
      bus.on(SIM_EVENTS.EXPLOSION, ({ scale = 1.0, isGeyser = false }) => {
        if (isGeyser) {
          sfx.playSplash(true);
        } else {
          sfx.playExplosion(scale);
        }
      }),

      bus.on(SIM_EVENTS.SHOVEL_DUG, () => {
        sfx.playDig();
      }),

      bus.on(SIM_EVENTS.BARRIER_BUILT, () => {
        sfx.playWoodBuild();
      }),

      bus.on(SIM_EVENTS.CHARACTER_DAMAGED, ({ amount = 0 }) => {
        if (amount > 0) {
          lofiMusic.notifyDamage(amount);
        }
      }),

      bus.on(SIM_EVENTS.CHARACTER_ELIMINATED, () => {
        lofiMusic.notifyDamage(35);
      })
    );
  }

  /**
   * Unsubscribes all listeners cleanly when a match or scene shuts down.
   */
  destroy() {
    for (let i = 0; i < this._unsubs.length; i++) {
      this._unsubs[i]();
    }
    this._unsubs.length = 0;
  }
}
