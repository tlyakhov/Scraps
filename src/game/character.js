'use strict';

/**
 * Live Phaser 4 Scrap Entity (`Scrap`).
 *
 * Extends the unified pure-simulation `ScrapEntity` core and attaches ONLY
 * presentation, audio, and particle FX hooks (`ScrapView`, `sfx`, `scrapVoices`,
 * `spawnSmokePuff`, `shatterScrap`), eliminating all simulation duplication
 * between live matches and headless AI self-play.
 */

import { WATER_Y, COMBAT_CONFIG, RAGDOLL_CONFIG, FX_CONFIG } from './constants.js';
import { CHARACTER_EVENT_FLAGS } from '../physics/index.js';
import { CharacterView } from '../art/characterView.js';
import { sfx } from '../audio/sfx.js';
import { characterVoices } from '../audio/characterVoices.js';
import { CharacterEntity, CHARACTER_FLAGS } from '../sim/CharacterEntity.js';

export { CHARACTER_FLAGS };

function getBiomePuffTint(biomeId) {
  switch (biomeId) {
    case 'snow_ice':
      return 0xf2faff;
    case 'glass':
      return 0xdcf7fa;
    case 'shallow_water':
      return 0x9bd7e8;
    default:
      return 0xe8dcc4;
  }
}

export class Character extends CharacterEntity {
  constructor(scene, opts) {
    super(scene, opts);
  }

  _initPresentation() {
    this.view = new CharacterView(this.scene, this);
    this.rig = this.view.rig;
    this.hull = this.view.hull;
    this.headTagOffset = this.view.headTagOffset;
  }

  // ===========================================================================
  // PRESENTATION, AUDIO & PARTICLE FX HOOKS
  // ===========================================================================

  playWeaponSwitchAnim(playVoice = false) {
    if (!this.alive) return;
    this.view.playWeaponSwitchAnim(this.getSelectedWeapon());
    sfx.playWeaponSwitch();
    if (playVoice) {
      characterVoices.play(this.species, 'weaponSwitch', { entityId: this.id });
    }
    this.scene.spawnSmokePuff(this.x + this.facing * 14, this.centerY, 0.28, 0xfaf4e6);
  }

  _onWeaponSelected(changed, animate) {
    if (animate && (changed || !this.view.weaponVisible)) {
      this.playWeaponSwitchAnim(changed);
    } else {
      this.view.syncWeaponTexture(this.getSelectedWeapon());
    }
  }

  _onPlayShootAnim() {
    characterVoices.play(this.species, 'shoot', { entityId: this.id });
    this.view.playShootAnim();
  }

  _onWeaponVisibilityChanged(visible) {
    this.view.setWeaponVisible(visible);
  }

  _onActiveStateChanged(isActiveAndAlive) {
    if (isActiveAndAlive) {
      this.playWeaponSwitchAnim();
      this.view.setActiveState(true, this.scene.time.now);
    } else {
      this.view.setActiveState(false, this.scene.time.now);
    }
  }

  _onWalkMoved() {
    if (this.surfaceSplashCd <= 0) {
      switch (this.currentBiomeId) {
        case 'shallow_water':
          this.surfaceSplashCd = 0.22;
          this.scene.spawnSmokePuff(this.x, this.y - 2, 0.22, 0x9bd7e8);
          break;
        case 'snow_ice':
          this.surfaceSplashCd = 0.28;
          this.scene.spawnSmokePuff(this.x, this.y - 1, 0.2, 0xf2faff);
          break;
        default:
          break;
      }
    }
  }

  _onJump(backflip) {
    this.view.playSquash(0.86, 1.18, 130, 'Quad.easeOut');
    this.scene.spawnSmokePuff(this.x, this.y + 2, 0.28, 0xf5ecdc);
    sfx.playJump(backflip);
    characterVoices.play(this.species, backflip ? 'backflip' : 'jump', { entityId: this.id });
  }

  _onDamageApplied(dmg) {
    this.view.triggerHitFlash();
    this.view.redrawTag();
    this.scene.spawnDamageNumber(this.x, this.y - this.hull.height - 10, `-${dmg}`, this.team.color);
    if (!this.isRagdoll) {
      this.view.playSquash(1.2, 0.8, 105, 'Quad.easeOut');
    }
  }

  _onPostDamageAudio(_dmg, impMag) {
    sfx.playHurt();
  }

  _onRespawnAtBase(x, y) {
    this.view?.redrawTag();
    this.view?.playSquash(0.84, 1.2, 180, 'Quad.easeOut');
    this.scene.spawnSmokePuff?.(x, y - 16, 0.72, 0xfaf4e6);
    this.scene.spawnPaperConfetti?.(x, y - 28, 16, [this.team?.color || '#D65A47', '#F2B44E', '#FAF6EC']);
    characterVoices.play(this.species, 'victory', { entityId: this.id });
  }
    if (impMag > COMBAT_CONFIG.KNOCK_VOICE_IMPULSE_THRESHOLD) {
      characterVoices.play(this.species, 'knockback', { entityId: this.id, force: true });
    } else {
      characterVoices.play(this.species, 'hurt', { entityId: this.id, force: true });
    }
  }

  _onDie(fromWater) {
    const wy = this.scene.waterY || WATER_Y;
    if (this.scene.characterDebris) {
      this.scene.characterDebris.shatterCharacter(this, { fromWater });
    }

    if (fromWater) {
      sfx.playSplash();
      characterVoices.play(this.species, 'drown', { entityId: this.id, force: true });
      this.scene.spawnWaterSplash(this.x, wy, true);
      this.scene.spawnDamageNumber(this.x, wy - 38, 'SPLASH! DROWNED!', '#2E6F8E');
    } else {
      sfx.playExplosion(0.75);
      characterVoices.play(this.species, 'defeat', { entityId: this.id, force: true });
      this.scene.spawnPaperConfetti(this.x, this.centerY, 18, [
        this.team.color,
        '#F7F1E3',
        '#F2B44E',
      ]);
    }
    this.view.hideForDefeat();
  }

  _onPreEnterRagdoll() {
    // If knocked into a fresh ragdoll mid-recovery, snap cleanly before sampling transforms
    if (this.view.isRecoveringFromRagdoll()) {
      this.view.finishRagdollRecovery(false);
      this.ragdollRecoveryTimer = 0;
    }
    // Clear any in-flight squash tween and ensure rig sits at clean rest scale before sampling
    this.view.resetSquash?.();
    this.view.syncVisuals(0, this.scene.time?.now || 0);
  }

  _buildRagdollBlueprint() {
    return this.rig.exportRagdollBlueprint();
  }

  _onEnterRagdoll(ragdoll, blueprint) {
    this.view.enterRagdoll(ragdoll, blueprint);
    if (this.tumbleVoiceCd <= 0) {
      this.tumbleVoiceCd = COMBAT_CONFIG.TUMBLE_VOICE_COOLDOWN_SEC;
      characterVoices.play(this.species, 'knockback', { entityId: this.id });
    }
  }

  _onRagdollTerrainImpact(_partName, _body, info) {
    if (info.impactSpeed >= RAGDOLL_CONFIG.IMPACT_SFX_SPEED && this.ragdollImpactSfxCd <= 0) {
      this.ragdollImpactSfxCd = RAGDOLL_CONFIG.IMPACT_SFX_COOLDOWN_SEC;
      sfx.playBounce(Math.min(0.85, 0.35 + info.impactSpeed / 520));
      this.scene.spawnSmokePuff(info.x, info.y, 0.28, getBiomePuffTint(this.currentBiomeId));
    }
  }

  _onRagdollAirborneTick(root, _rootSpeed, dt) {
    this.knockTrailTimer += dt;
    if (this.knockTrailTimer > FX_CONFIG.KNOCK_TRAIL_INTERVAL_SEC * 1.25) {
      this.knockTrailTimer = 0;
      this.scene.spawnSmokePuff(root.x, root.y, 0.24, 0xf7f1e3);
    }
  }

  _onExitRagdoll() {
    const startedRecovery = this.view.exitRagdoll(this.scene.time?.now || 0);
    if (this.alive) {
      this.scene.spawnSmokePuff(this.x, this.y, 0.28, getBiomePuffTint(this.currentBiomeId));
    }
    return startedRecovery;
  }

  _onStepBounce() {
    sfx.playBounce(0.65);
    this.scene.spawnSmokePuff(this.x, this.y, 0.32, 0xf5ecdc);
  }

  _onStepPreRagdoll(ev) {
    if (
      (ev.flags &
        (CHARACTER_EVENT_FLAGS.HIT_WALL |
          CHARACTER_EVENT_FLAGS.HIT_CEILING |
          CHARACTER_EVENT_FLAGS.LANDED)) !==
        0 ||
      ev.hitCharacter
    ) {
      sfx.playBounce(Math.min(0.85, 0.4 + (ev.impactSpeed || 140) / 500));
      this.scene.spawnSmokePuff(this.x, this.centerY, 0.3, getBiomePuffTint(this.currentBiomeId));
    }
  }

  _onStepLandedNoRagdoll() {
    this.view.playSquash(1.12, 0.88, 90, 'Quad.easeOut');
  }

  _onStepTelemetryFx(ev) {
    if (ev.startedTumble && this.tumbleVoiceCd <= 0) {
      this.tumbleVoiceCd = COMBAT_CONFIG.TUMBLE_VOICE_COOLDOWN_SEC;
      characterVoices.play(this.species, 'knockback', { entityId: this.id });
      this.scene.spawnSmokePuff(this.x, this.y, 0.3, 0xf5ecdc);
    }
    if (ev.sliding && this.surfaceSplashCd <= 0) {
      this.surfaceSplashCd = FX_CONFIG.SLIDE_PUFF_INTERVAL_SEC;
      this.scene.spawnSmokePuff(this.x, this.y - 1, 0.22, getBiomePuffTint(this.currentBiomeId));
    }
  }

  _onAirborneKnockTick(dt) {
    this.knockTrailTimer += dt;
    if (this.knockTrailTimer > FX_CONFIG.KNOCK_TRAIL_INTERVAL_SEC) {
      this.knockTrailTimer = 0;
      this.scene.spawnSmokePuff(this.centerX, this.centerY, 0.26, 0xf7f1e3);
    }
  }

  _onDestroy() {
    this.view.destroy();
  }

  /**
   * Render pass: draws the Scrap at its smoothly interpolated pose `alpha` in [0, 1].
   */
  render(renderDt, alpha, time) {
    if (!this.alive) return;
    this.view.syncVisuals(renderDt, time, alpha);
  }

  update(dt, time) {
    this.capturePreviousState();
    this.stepSimulation(dt);
    this.render(dt, 1, time);
  }
}
