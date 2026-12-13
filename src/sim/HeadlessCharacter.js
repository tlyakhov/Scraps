'use strict';

/**
 * Zero-Render Headless Scrap Entity (`HeadlessScrap`).
 *
 * Thin specialization of the unified `ScrapEntity` simulation core that runs with
 * zero Phaser, DOM, or Web Audio dependencies for high-speed AI-vs-AI simulations
 * and automated unit/integration tests.
 */

import { CharacterEntity, CHARACTER_FLAGS } from './CharacterEntity.js';

export { CHARACTER_FLAGS };

export class HeadlessCharacter extends CharacterEntity {
  constructor(sim, config = {}) {
    super(sim, {
      ...config,
      isAI: config.isAI !== false,
      grounded: config.grounded !== false,
    });
  }

  _onEnterRagdoll() {
    if (this.scene?.telemetry) {
      this.scene.telemetry.ragdollTriggers += 1;
    }
  }
}
