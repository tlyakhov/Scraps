'use strict';

import {
  CHARACTER_MAX_HP,
  GRAVITY,
  RENDER_DEPTH,
  FX_CONFIG,
  COMBAT_CONFIG,
  UTILITY_CONFIG,
  QUADRUPED_SIT_CONFIG,
  computeChargedWeaponSpeed,
  computeShovelDigSteps,
} from '../game/constants.js';
import { CharacterRig } from './characterRig.js';
import { CharacterRagdollView } from './characterRagdollView.js';
import { getHeldWeaponTextureKey } from './weaponArt.js';
import { lerp, lerpAngle } from '../physics/timestep.js';
import { REPLAY_CHARACTER_FLAGS } from '../sim/characterFlags.js';

const POINTER_OFFSET_Y = -34;
const POINTER_BASE_SCALE = 0.44;
const POINTER_BOB_SPEED = 0.007;
const POINTER_BOB_AMP_PX = 5;
const TAG_HEAD_CLEARANCE_PAD_PX = 14;
const TAG_SCREEN_GAP_PX = 30;
const AIM_MELEE_ARC_RADIUS_PX = 48;
const AIM_PROTRACTOR_RADIUS_PX = 58;
const AIM_PROTRACTOR_HALF_SPAN_RAD = 0.60; // +/- ~34 deg clean arc around live aim angle
const AIM_PROTRACTOR_BAND_WIDTH_PX = 6.2;
const AIM_POINTER_LENGTH_PX = 13;
const AIM_POINTER_HALF_WIDTH_PX = 5.4;
const AIM_GAUGE_START_OFFSET_PX = 5;
const AIM_GAUGE_LENGTH_PX = 66;
const WEAPON_SWITCH_DURATION_MS = 240;
const WEAPON_RECOIL_OFFSET_PX = -11;
const WEAPON_RECOIL_DURATION_MS = 220;

export const WEAPON_STOW_CONFIG = Object.freeze({
  STOW_DURATION_SEC: 0.14,
  DRAW_DURATION_SEC: 0.16,
  WALK_HOLD_GRACE_SEC: 0.06,
  STEP_COUNT: 3,
  MIN_VISIBLE_SCALE_FRAC: 0.28,
  MIN_VISIBLE_ALPHA: 0.35,
  STOW_ROT_RAD: -0.95,
  STOW_PULL_IN_PX: 10,
  STOW_DROP_Y_PX: 7,
});

/**
 * Advances the stepped 3-frame paper-cutout weapon holster/draw state when a Scrap
 * starts walking (stows away in 3 quick frames) or settles back to idle (draws back in 3 frames).
 */
export function stepWeaponHolsterState({
  blend = 1,
  graceTimer = 0,
  dt = 0,
  isWalking = false,
  forceDrawn = false,
}) {
  const safeDt = Math.max(0, dt);
  let nextGrace = graceTimer;
  if (forceDrawn) {
    nextGrace = 0;
  } else if (isWalking) {
    nextGrace = WEAPON_STOW_CONFIG.WALK_HOLD_GRACE_SEC;
  } else {
    nextGrace = Math.max(0, nextGrace - safeDt);
  }

  const wantsStowed = !forceDrawn && (isWalking || nextGrace > 0);
  let nextBlend = blend;
  if (wantsStowed) {
    nextBlend = Math.max(0, nextBlend - safeDt / WEAPON_STOW_CONFIG.STOW_DURATION_SEC);
  } else {
    nextBlend = Math.min(1, nextBlend + safeDt / WEAPON_STOW_CONFIG.DRAW_DURATION_SEC);
  }

  const steps = WEAPON_STOW_CONFIG.STEP_COUNT;
  const stepValue = Math.round(nextBlend * steps) / steps;
  return {
    blend: nextBlend,
    graceTimer: nextGrace,
    stepValue,
    visible: stepValue > 0,
  };
}

/**
 * Computes zoom-compensated world scale and coordinates for a Scrap's floating
 * name/HP badge and active-turn pointer so they always remain constant screen-space
 * size and maintain clean visual clearance above the character at any camera zoom.
 */
export function computeConstantSizeHudLayout({
  x,
  y,
  hullHeight = 46,
  camZoom = 1,
  pointerOffsetY = POINTER_OFFSET_Y,
  pointerBobY = 0,
}) {
  const safeZoom = Math.max(0.25, Number.isFinite(camZoom) && camZoom > 0 ? camZoom : 1);
  const invZoom = 1 / safeZoom;
  const headTopWorldY = y - (hullHeight + TAG_HEAD_CLEARANCE_PAD_PX);
  const tagY = headTopWorldY - TAG_SCREEN_GAP_PX * invZoom;
  const pointerY = tagY + (pointerOffsetY + pointerBobY) * invZoom;
  return {
    invZoom,
    tagX: x,
    tagY,
    tagScale: invZoom,
    pointerX: x,
    pointerY,
    pointerScale: POINTER_BASE_SCALE * invZoom,
  };
}

/**
 * Computes geometry and contextual visibility for the Draftsman's Protractor aim instrument:
 *  - Strictly clears the Scrap's silhouette (`arcRadius >= 48 px`, nothing drawn over body/weapon)
 *  - Fades smoothly to zero while walking/holstered, tumbling, or during RETREAT/FIRING
 *  - Normalizes hairline stroke weight gently across camera zoom levels
 *  - Slides the folded-paper pointer outward along a graduated 0..100% power strip when charging
 */
export function computeDraftsmanAimMetrics({
  weaponKind = 'rocket',
  weaponVisible = true,
  holsterBlend = 1,
  isCharging = false,
  chargeRatio = 0,
  isKnocked = false,
  isTumbling = false,
  camZoom = 1,
} = {}) {
  const blend = Math.max(0, Math.min(1, Number.isFinite(holsterBlend) ? holsterBlend : 0));
  const visible =
    Boolean(weaponVisible) && !isKnocked && !isTumbling && (isCharging || blend > 0.04);
  const alpha = visible ? (isCharging ? 1 : blend) : 0;
  const safeZoom = Math.max(0.25, Number.isFinite(camZoom) && camZoom > 0 ? camZoom : 1);
  const strokeScale = Math.max(0.55, Math.min(1.35, 1 / Math.sqrt(safeZoom)));
  const arcRadius =
    weaponKind === 'melee' ? AIM_MELEE_ARC_RADIUS_PX : AIM_PROTRACTOR_RADIUS_PX;
  const clampedCharge = Math.max(0, Math.min(1, Number.isFinite(chargeRatio) ? chargeRatio : 0));
  const gaugeStartR = arcRadius + AIM_GAUGE_START_OFFSET_PX;
  const gaugeEndR = gaugeStartR + AIM_GAUGE_LENGTH_PX;
  const pointerBaseR =
    isCharging && weaponKind !== 'grapple' && weaponKind !== 'shovel'
      ? gaugeStartR + clampedCharge * AIM_GAUGE_LENGTH_PX
      : arcRadius;
  return {
    visible,
    alpha,
    strokeScale,
    arcRadius,
    halfSpanRad: AIM_PROTRACTOR_HALF_SPAN_RAD,
    gaugeStartR,
    gaugeEndR,
    pointerBaseR,
    pointerTipR: pointerBaseR + AIM_POINTER_LENGTH_PX,
    chargeRatio: clampedCharge,
  };
}

/**
 * Pure presentation layer for a Scrap character:
 * owns the modular SVG ScrapRig, held weapon sprite, floating cardstock nameplate/HP bar,
 * active turn pointer, aim reticle & charge meter, and squash/stretch animation tweens.
 *
 * Keeps all Phaser rendering & tween logic cleanly separated from Scrap gameplay state!
 */
export class CharacterView {
  constructor(scene, character) {
    this.scene = scene;
    this.character = character;

    this.rig = new CharacterRig(scene, {
      species: character.species,
      teamId: character.teamId,
      accessories: character.accessories,
    });

    this.hull = this.rig.getWorldCollisionHull();
    this.headTagOffset = Math.round(this.hull.height + 38);

    const startWeapon = character.getSelectedWeapon();
    this.weaponSprite = scene.add
      .image(
        character.x,
        character.y - this.hull.centerYOffset,
        getHeldWeaponTextureKey(startWeapon?.id || 'rocket')
      )
      .setOrigin(0.32, 0.5)
      .setScale(FX_CONFIG.HELD_WEAPON_BASE_SCALE)
      .setDepth(RENDER_DEPTH.HELD_WEAPON)
      .setVisible(false);

    this.weaponVisible = false;
    this.weaponRecoilOffset = 0;
    this.weaponSwitchScale = 1;
    this.weaponSwitchSpin = 0;
    this.weaponHolsterBlend = 1.0;
    this.weaponHolsterStep = 1.0;
    this.walkHolsterGraceTimer = 0;
    this._switchTween = null;
    this._squashTween = null;

    this.tagContainer = scene.add
      .container(character.x, character.y - this.headTagOffset)
      .setDepth(RENDER_DEPTH.CHARACTER_TAG)
      .setAlpha(FX_CONFIG.TAG_IDLE_ALPHA);
    this.tagBg = scene.add.graphics();
    this.nameText = scene.add
      .text(0, -6.5, character.name, {
        fontFamily: 'Georgia, "Times New Roman", serif',
        fontSize: '11.5px',
        fontStyle: 'bold',
        color: '#3A2A20',
      })
      .setOrigin(0.5, 0.5);
    this.hpText = scene.add
      .text(0, 6.5, `${character.hp}`, {
        fontFamily: '"Trebuchet MS", system-ui, sans-serif',
        fontSize: '10.5px',
        fontStyle: 'bold',
        color: character.team.colorDark,
      })
      .setOrigin(0.5, 0.5);

    this.tagContainer.add([this.tagBg, this.nameText, this.hpText]);
    this.redrawTag();

    this.pointer = scene.add
      .image(character.x, character.y - this.headTagOffset + POINTER_OFFSET_Y, 'mod_fx_pointer_0')
      .setScale(POINTER_BASE_SCALE)
      .setDepth(RENDER_DEPTH.AIM_OVERLAY)
      .setVisible(false);

    this.aimGfx = scene.add.graphics().setDepth(RENDER_DEPTH.CHARACTER_TAG);
    this.ragdollView = null;
    this._lastWeaponTint = 0xffffff;
    this._syncHeadHudTransform(character.x, character.y, false, 0);
  }

  /**
   * Synchronizes the Scrap rig and held weapon sprite with live scene lighting (time-of-day + nearby lamps).
   */
  setSceneTint(tintHex) {
    const next = tintHex ?? 0xffffff;
    this.rig?.setSceneTint?.(next);
    if (this.weaponSprite && this._lastWeaponTint !== next) {
      this._lastWeaponTint = next;
      if (next === 0xffffff) {
        if (typeof this.weaponSprite.clearTint === 'function') this.weaponSprite.clearTint();
      } else if (typeof this.weaponSprite.setTint === 'function') {
        this.weaponSprite.setTint(next);
      }
    }
  }

  /**
   * Keeps the floating health/nameplate badge and active-turn pointer at a constant,
   * readable screen-space size regardless of camera zoom level.
   */
  _syncHeadHudTransform(x, y, isActive, timeMs = 0) {
    const camZoom = this.scene?.cameras?.main?.zoom ?? 1;
    const bob = isActive ? Math.sin(timeMs * POINTER_BOB_SPEED) * POINTER_BOB_AMP_PX : 0;
    const layout = computeConstantSizeHudLayout({
      x,
      y,
      hullHeight: this.hull?.height ?? 46,
      camZoom,
      pointerOffsetY: POINTER_OFFSET_Y,
      pointerBobY: bob,
    });
    this.tagContainer.setPosition(layout.tagX, layout.tagY).setScale(layout.tagScale);
    if (isActive) {
      this.pointer
        .setVisible(true)
        .setPosition(layout.pointerX, layout.pointerY)
        .setScale(layout.pointerScale);
    } else {
      this.pointer.setVisible(false);
    }
    return layout;
  }

  syncWeaponTexture(weapon) {
    if (!weapon) return;
    const key = getHeldWeaponTextureKey(weapon.id);
    if (this.scene.textures.exists(key)) {
      this.weaponSprite.setTexture(key);
    }
  }

  setWeaponVisible(visible) {
    this.weaponVisible = visible;
    this.weaponSprite.setVisible(visible);
  }

  playWeaponSwitchAnim(weapon) {
    this.syncWeaponTexture(weapon);
    this.weaponVisible = true;
    this.weaponHolsterBlend = 1.0;
    this.weaponHolsterStep = 1.0;
    this.walkHolsterGraceTimer = 0;
    this.weaponSprite.setVisible(true);

    if (this._switchTween) {
      this._switchTween.stop();
      this._switchTween = null;
    }

    this.weaponSwitchScale = 0.05;
    this.weaponSwitchSpin = -0.85;
    this._switchTween = this.scene.tweens.add({
      targets: this,
      weaponSwitchScale: 1.0,
      weaponSwitchSpin: 0,
      duration: WEAPON_SWITCH_DURATION_MS,
      ease: 'Back.easeOut',
    });

    this.playSquash(1.1, 0.9, 95, 'Quad.easeOut');
  }

  playShootAnim() {
    this.weaponRecoilOffset = WEAPON_RECOIL_OFFSET_PX;
    this.scene.tweens.add({
      targets: this,
      weaponRecoilOffset: 0,
      duration: WEAPON_RECOIL_DURATION_MS,
      ease: 'Back.easeOut',
    });
    this.playSquash(0.88, 1.13, 110, 'Cubic.easeOut');
  }

  /**
   * Stops any active squash-and-stretch tween and restores neutral (1, 1) rig scale
   * so overlapping triggers or state transitions can never leave a Scrap squished.
   */
  resetSquash() {
    if (this._squashTween) {
      this._squashTween.stop();
      this._squashTween = null;
    }
    if (this.rig) {
      this.rig.squashX = 1;
      this.rig.squashY = 1;
    }
  }

  playSquash(squashX, squashY, duration = 110, ease = 'Quad.easeOut') {
    if (!this.rig || !this.scene?.tweens) return;
    if (this.character?.isRagdoll || !this.character?.alive) {
      this.resetSquash();
      return;
    }
    // Cancel any in-flight squash tween and reset to neutral (1, 1) before starting
    // the new yoyo tween; otherwise Phaser captures the mid-flight squished value as
    // the yoyo return baseline and leaves the character permanently squished!
    this.resetSquash();
    const tween = this.scene.tweens.add({
      targets: this.rig,
      squashX: { from: 1, to: squashX },
      squashY: { from: 1, to: squashY },
      duration,
      yoyo: true,
      ease,
      onComplete: () => {
        if (this._squashTween === tween) {
          this._squashTween = null;
        }
        if (this.rig) {
          this.rig.squashX = 1;
          this.rig.squashY = 1;
        }
      },
      onStop: () => {
        if (this._squashTween === tween) {
          this._squashTween = null;
        }
        if (this.rig) {
          this.rig.squashX = 1;
          this.rig.squashY = 1;
        }
      },
    });
    this._squashTween = tween;
  }

  triggerHitFlash() {
    this.rig.triggerHitFlash(COMBAT_CONFIG.HIT_FLASH_DURATION_SEC);
    if (this.ragdollView) {
      this.ragdollView.triggerHitFlash(COMBAT_CONFIG.HIT_FLASH_DURATION_SEC);
    }
  }

  enterRagdoll(ragdoll, blueprint) {
    this.resetSquash();
    if (this.ragdollView) {
      this.ragdollView.destroy();
      this.ragdollView = null;
    }
    this.rig.setVisible(false);
    this.weaponSprite.setVisible(false);
    this.aimGfx.clear();
    this.ragdollView = new CharacterRagdollView(this.scene, ragdoll, blueprint, {
      species: this.character.species,
    });
    if (this.character.hurtTimer > 0) {
      this.ragdollView.setFaceState('hurt');
    }
  }

  isRecoveringFromRagdoll() {
    return !!(this.ragdollView && this.ragdollView.isRecovering());
  }

  exitRagdoll(timeNow = 0) {
    const s = this.character;
    this.resetSquash();
    if (this.ragdollView && s.alive) {
      // Position the hidden upright rig at the exact target idle pose so we can
      // smoothly animate every ragdoll body part straight into its resting spot!
      this.rig.sitBlend = 0;
      this.rig.updateVisuals(0, {
        x: s.x,
        y: s.y,
        facing: s.facing,
        rot: s.groundAngle || 0,
        mode: 'idle',
        walkPhase: s.walkAnimTimer,
        tumblePhase: 0,
        hurtActive: s.hurtTimer > 0,
        grounded: s.grounded,
        groundAngle: s.groundAngle || 0,
        time: timeNow,
        weaponAimActive: false,
        aimAngle: s.aimAngle,
        terrainSitLift: 0,
      });
      const targetBlueprint = this.rig.exportRagdollBlueprint();
      if (targetBlueprint && this.ragdollView.beginRecovery(targetBlueprint)) {
        this.rig.setVisible(false);
        this.weaponSprite.setVisible(false);
        this.aimGfx.clear();
        return true;
      }
    }

    this.finishRagdollRecovery(true);
    return false;
  }

  finishRagdollRecovery(withPop = true) {
    if (this.ragdollView) {
      this.ragdollView.destroy();
      this.ragdollView = null;
    }
    if (this.character.alive) {
      this.rig.setVisible(true);
      if (withPop) {
        this.playSquash(1.12, 0.88, 105, 'Quad.easeOut');
      }
    }
  }

  exportBreakApartPieces() {
    if (this.ragdollView) {
      return this.ragdollView.exportBreakApartPieces();
    }
    return this.rig.exportBreakApartPieces();
  }

  setActiveState(active, timeNow = 0) {
    const s = this.character;
    this.tagContainer.setAlpha(active ? FX_CONFIG.TAG_ACTIVE_ALPHA : FX_CONFIG.TAG_IDLE_ALPHA);
    if (active && s.alive) {
      this._syncHeadHudTransform(s.x, s.y, true, timeNow);
      this.updateHeldWeapon(timeNow);
    } else {
      this._syncHeadHudTransform(s.x, s.y, false, timeNow);
      this.weaponVisible = false;
      this.weaponSprite.setVisible(false);
      this.aimGfx.clear();
    }
  }

  redrawTag() {
    const s = this.character;
    this.tagBg.clear();
    const w = Math.max(
      FX_CONFIG.TAG_WIDTH_MIN_PX,
      Math.ceil(this.nameText.width) + FX_CONFIG.TAG_PADDING_X_PX
    );
    const h = FX_CONFIG.TAG_HEIGHT_PX;
    this.tagBg.fillStyle(0x2a1b12, 0.16);
    this.tagBg.fillRoundedRect(-w / 2 + 2, -h / 2 + 3, w, h, 6);
    this.tagBg.fillStyle(0xf9f3e6, 0.88);
    this.tagBg.fillRoundedRect(-w / 2, -h / 2, w, h, 6);
    this.tagBg.fillStyle(s.team.accentHex, 0.95);
    this.tagBg.fillRoundedRect(-w / 2, -h / 2, w, 4, { tl: 6, tr: 6, bl: 0, br: 0 });
    const pct = Math.max(0, Math.min(1, s.hp / Math.max(1, s.maxHp || CHARACTER_MAX_HP)));
    this.tagBg.fillStyle(0xdfd3be, 0.9);
    this.tagBg.fillRoundedRect(-w / 2 + 6, h / 2 - 5.5, w - 12, 3, 1.5);
    this.tagBg.fillStyle(s.team.accentHex, 0.95);
    this.tagBg.fillRoundedRect(-w / 2 + 6, h / 2 - 5.5, (w - 12) * pct, 3, 1.5);
    this.hpText.setText(`${Math.ceil(s.hp)}`);
  }

  syncVisuals(dt, time, alpha = 1) {
    const s = this.character;
    const renderX = lerp(s.prevX ?? s.x, s.x, alpha);
    const renderY = lerp(s.prevY ?? s.y, s.y, alpha);
    const renderGroundAngle = lerpAngle(s.prevGroundAngle ?? s.groundAngle, s.groundAngle, alpha);
    const renderAimAngle = lerpAngle(s.prevAimAngle ?? s.aimAngle, s.aimAngle, alpha);
    const renderWalkPhase = lerp(s.prevWalkAnimTimer ?? s.walkAnimTimer, s.walkAnimTimer, alpha);
    const renderTumblePhase = lerp(s.prevTumbleAnimTimer ?? s.tumbleAnimTimer, s.tumbleAnimTimer, alpha);

    if (s.isRagdoll && this.ragdollView) {
      this.ragdollView.update(dt, { hurtActive: s.hurtTimer > 0, alpha });
      this.weaponSprite.setVisible(false);
      this.aimGfx.clear();
      this._syncHeadHudTransform(renderX, renderY, s.isActive, time);
      return;
    }

    // Articulated ragdoll -> standing idle get-up transition!
    if (this.ragdollView && this.ragdollView.isRecovering()) {
      const interrupted =
        !s.grounded || s.isWalkingNow || s.isGrappling || s.isKnocked || s.isTumbling;
      if (interrupted) {
        this.finishRagdollRecovery(false);
      } else {
        const done = this.ragdollView.updateRecovery(dt, { hurtActive: s.hurtTimer > 0 });
        this.weaponSprite.setVisible(false);
        this.aimGfx.clear();
        this._syncHeadHudTransform(renderX, renderY, s.isActive, time);
        if (!done) return;
        this.finishRagdollRecovery(true);
      }
    }

    // Resolve animation mode cleanly
    let mode = 'idle';
    if (s.shootPoseTimer > 0) {
      mode = 'shoot';
    } else if (!s.grounded) {
      if (s.isKnocked || s.isTumbling || s.isBackflipping) {
        mode = 'tumble';
      } else {
        mode = 'jump';
      }
    } else if (s.isSliding) {
      mode = 'jump';
    } else if (s.wasWalkingLastTick || s.isWalkingNow) {
      mode = 'walk';
    }

    let yVisualOffset = 0;
    const rot = lerpAngle(s.prevRotation ?? s.currentRotation, s.currentRotation, alpha);
    if (s.grounded && s.isSliding) {
      yVisualOffset = FX_CONFIG.SLIDE_CROUCH_OFFSET_PX;
    } else if (s.grounded && (s.wasWalkingLastTick || s.isWalkingNow)) {
      const bounceAmp =
        this.rig.locomotion === 'bipedal'
          ? FX_CONFIG.WALK_BIPED_BOUNCE_PX
          : FX_CONFIG.WALK_QUAD_BOUNCE_PX;
      yVisualOffset = -Math.abs(Math.sin(renderWalkPhase * Math.PI * 0.5)) * bounceAmp;
    }

    const holster = stepWeaponHolsterState({
      blend: this.weaponHolsterBlend,
      graceTimer: this.walkHolsterGraceTimer,
      dt,
      isWalking: mode === 'walk',
      forceDrawn: s.isCharging || s.shootPoseTimer > 0,
    });
    this.weaponHolsterBlend = holster.blend;
    this.walkHolsterGraceTimer = holster.graceTimer;
    this.weaponHolsterStep = holster.stepValue;

    const weaponAimActive =
      s.isActive && this.weaponVisible && !s.isKnocked && !s.isTumbling && holster.visible;
    const terrainSitLift = this._computeQuadrupedTerrainSitLift(weaponAimActive);
    this.rig.setHealthRatio(s.hp / Math.max(1, s.maxHp || CHARACTER_MAX_HP));
    this.rig.updateVisuals(dt, {
      x: renderX,
      y: renderY + yVisualOffset,
      facing: s.facing,
      rot,
      mode,
      walkPhase: renderWalkPhase,
      tumblePhase: renderTumblePhase,
      hurtActive: s.hurtTimer > 0,
      grounded: s.grounded,
      groundAngle: renderGroundAngle,
      time,
      weaponAimActive,
      aimAngle: renderAimAngle,
      terrainSitLift,
    });

    this.updateHeldWeapon(time);
    this._syncHeadHudTransform(renderX, renderY, s.isActive, time);

    if (s.isActive) {
      this.drawAimVisuals();
    } else {
      this.aimGfx.clear();
    }
  }

  /**
   * Samples the terrain surface behind a grounded sitting quadruped to detect gentle
   * concave curvature (e.g. crater bowls or bumps under the hind feet) so the rear paws
   * stay cleanly on top of uneven terrain without lifting awkwardly next to sheer walls.
   */
  _computeQuadrupedTerrainSitLift(weaponAimActive) {
    const s = this.character;
    if (
      this.rig.locomotion === 'bipedal' ||
      !s.grounded ||
      (!weaponAimActive && this.rig.sitBlend <= 0.005)
    ) {
      return 0;
    }
    const terrain = this.scene.terrainPhysics;
    if (!terrain || typeof terrain.findGroundNear !== 'function') return 0;

    const slopeTan = Math.tan(Math.max(-0.72, Math.min(0.72, s.groundAngle || 0)));
    let maxRise = 0;
    for (const relX of QUADRUPED_SIT_CONFIG.TERRAIN_HIND_PROBE_X_OFFSETS) {
      const dx = relX * s.facing;
      const expectedY = s.y + dx * slopeTan;
      const gy = terrain.findGroundNear(
        s.x + dx,
        expectedY,
        QUADRUPED_SIT_CONFIG.TERRAIN_HIND_PROBE_UP_PX,
        QUADRUPED_SIT_CONFIG.TERRAIN_HIND_PROBE_DOWN_PX
      );
      if (gy !== null) {
        const rise = expectedY - gy;
        if (rise > maxRise) maxRise = rise;
      }
    }
    return Math.min(QUADRUPED_SIT_CONFIG.TERRAIN_HIND_MAX_EXTRA_LIFT_PX, maxRise);
  }

  updateHeldWeapon() {
    const s = this.character;
    const holsterStep = this.weaponHolsterStep ?? 1.0;
    if (
      !s.isActive ||
      !s.alive ||
      !this.weaponVisible ||
      s.isKnocked ||
      s.isTumbling ||
      holsterStep <= 0
    ) {
      this.weaponSprite.setVisible(false);
      return;
    }
    const w = s.getSelectedWeapon();
    if (!w) {
      this.weaponSprite.setVisible(false);
      return;
    }
    this.weaponSprite.setVisible(true);
    const stowAmt = 1 - holsterStep;
    const worldAngle = s.getWorldAimAngle();
    const handPos = this.rig.getWeaponHandWorldPosition(this.weaponRecoilOffset, worldAngle);
    this.weaponSprite.setPosition(
      handPos.x - s.facing * WEAPON_STOW_CONFIG.STOW_PULL_IN_PX * stowAmt,
      handPos.y + WEAPON_STOW_CONFIG.STOW_DROP_Y_PX * stowAmt
    );
    const holsterScale =
      WEAPON_STOW_CONFIG.MIN_VISIBLE_SCALE_FRAC +
      (1 - WEAPON_STOW_CONFIG.MIN_VISIBLE_SCALE_FRAC) * holsterStep;
    this.weaponSprite.setScale(FX_CONFIG.HELD_WEAPON_BASE_SCALE * this.weaponSwitchScale * holsterScale);
    this.weaponSprite.setAlpha(
      WEAPON_STOW_CONFIG.MIN_VISIBLE_ALPHA + (1 - WEAPON_STOW_CONFIG.MIN_VISIBLE_ALPHA) * holsterStep
    );

    const stowSpin = WEAPON_STOW_CONFIG.STOW_ROT_RAD * stowAmt * s.facing;
    if (w.targetMap || w.kind === 'mine') {
      this.weaponSprite.setFlipX(s.facing < 0);
      this.weaponSprite.setFlipY(false);
      this.weaponSprite.setRotation(this.weaponSwitchSpin * s.facing + stowSpin);
    } else {
      this.weaponSprite.setFlipX(false);
      this.weaponSprite.setFlipY(s.facing < 0);
      this.weaponSprite.setRotation(worldAngle + this.weaponSwitchSpin * s.facing + stowSpin);
    }
  }

  drawAimVisuals() {
    const s = this.character;
    this.aimGfx.clear();
    const weapon = s.getSelectedWeapon();
    if (!weapon || weapon.targetMap || weapon.kind === 'mine') return;

    const camZoom = this.scene?.cameras?.main?.zoom ?? 1;
    const m = computeDraftsmanAimMetrics({
      weaponKind: weapon.kind,
      weaponVisible: this.weaponVisible,
      holsterBlend: this.weaponHolsterBlend,
      isCharging: s.isCharging,
      chargeRatio: s.chargeRatio,
      isKnocked: s.isKnocked,
      isTumbling: s.isTumbling,
      camZoom,
    });
    if (!m.visible || m.alpha <= 0.01) return;

    const g = this.aimGfx;
    const ang = s.getWorldAimAngle();
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const perpX = -sin;
    const perpY = cos;
    const cx = s.centerX;
    const cy = s.centerY;
    const sw = m.strokeScale;
    const a = m.alpha;
    const R = m.arcRadius;
    const startA = ang - m.halfSpanRad;
    const endA = ang + m.halfSpanRad;
    const arcDim = s.isCharging ? 0.56 : 1.0;

    // 1. Subtle Draftsman's Protractor Arc orbiting strictly outside the Scrap silhouette
    //    (warm-umber shadow + translucent ivory parchment band + crisp brass/ivory rim)
    g.lineStyle(AIM_PROTRACTOR_BAND_WIDTH_PX * sw, 0x2d1b10, 0.12 * a * arcDim);
    g.beginPath();
    g.arc(cx + 1.2, cy + 1.6, R, startA, endA, false);
    g.strokePath();

    g.lineStyle(AIM_PROTRACTOR_BAND_WIDTH_PX * sw, 0xfaf3e3, 0.24 * a * arcDim);
    g.beginPath();
    g.arc(cx, cy, R, startA, endA, false);
    g.strokePath();

    // Fine outer parchment/brass rim & delicate inner drafting arc
    const outerR = R + AIM_PROTRACTOR_BAND_WIDTH_PX * 0.5 * sw;
    const innerR = R - AIM_PROTRACTOR_BAND_WIDTH_PX * 0.5 * sw;
    g.lineStyle(1.3 * sw, 0xf7ecd4, 0.78 * a * arcDim);
    g.beginPath();
    g.arc(cx, cy, outerR, startA, endA, false);
    g.strokePath();

    g.lineStyle(0.9 * sw, 0x5c3e26, 0.26 * a * arcDim);
    g.beginPath();
    g.arc(cx, cy, innerR, startA, endA, false);
    g.strokePath();

    // 2. Graduated 15-degree angle tick marks snapped to world compass angles (0°, ±15°, ±30°, ±45°...)
    const degStep = Math.PI / 12; // 15 deg
    const firstIdx = Math.ceil(startA / degStep);
    const lastIdx = Math.floor(endA / degStep);
    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const ta = idx * degStep;
      const distFromCenter = Math.abs(ta - ang) / m.halfSpanRad;
      const edgeFade = Math.max(0.15, 1 - distFromCenter * distFromCenter * 0.72);
      const isMajor = idx % 3 === 0; // 0°, 45°, 90°, 135°, 180°
      const tCos = Math.cos(ta);
      const tSin = Math.sin(ta);
      const r0 = innerR + (isMajor ? -1.4 * sw : 0.8 * sw);
      const r1 = outerR + (isMajor ? 2.6 * sw : 0.8 * sw);

      g.lineStyle((isMajor ? 1.45 : 0.95) * sw, isMajor ? 0xfaf3e3 : 0x6b4c33, (isMajor ? 0.82 : 0.42) * a * arcDim * edgeFade);
      g.beginPath();
      g.moveTo(cx + tCos * r0, cy + tSin * r0);
      g.lineTo(cx + tCos * r1, cy + tSin * r1);
      g.strokePath();
    }

    // 3. Graduated Paper-Strip Power Gauge when charging standard ballistic weapons
    const showLinearGauge = s.isCharging && weapon.kind !== 'grapple' && weapon.kind !== 'shovel';
    if (showLinearGauge) {
      const gStart = m.gaugeStartR;
      const gLen = m.gaugeEndR - m.gaugeStartR;
      const fillLen = Math.max(3, m.chargeRatio * gLen);
      const trackHalfW = 2.9 * sw;

      // Translucent parchment ruler track (0% -> 100%)
      const drawStripQuad = (r0, r1, hw0, hw1, color, alphaVal, ox = 0, oy = 0) => {
        g.fillStyle(color, alphaVal);
        g.beginPath();
        g.moveTo(cx + cos * r0 + perpX * hw0 + ox, cy + sin * r0 + perpY * hw0 + oy);
        g.lineTo(cx + cos * r1 + perpX * hw1 + ox, cy + sin * r1 + perpY * hw1 + oy);
        g.lineTo(cx + cos * r1 - perpX * hw1 + ox, cy + sin * r1 - perpY * hw1 + oy);
        g.lineTo(cx + cos * r0 - perpX * hw0 + ox, cy + sin * r0 - perpY * hw0 + oy);
        g.closePath();
        g.fillPath();
      };

      drawStripQuad(gStart, m.gaugeEndR, trackHalfW * 0.72, trackHalfW * 1.15, 0x2d1b10, 0.16 * a, 1.1, 1.4);
      drawStripQuad(gStart, m.gaugeEndR, trackHalfW * 0.72, trackHalfW * 1.15, 0xfaf3e3, 0.30 * a);

      // Smoothly tapered power ribbon fill (sage green -> ochre gold -> vermilion coral)
      const pCol =
        m.chargeRatio < 0.45 ? 0x6fa161 : m.chargeRatio < 0.78 ? 0xeeb14a : 0xd65a47;
      const tipHalfW = trackHalfW * (0.72 + 0.43 * m.chargeRatio);
      drawStripQuad(gStart, gStart + fillLen, trackHalfW * 0.65, tipHalfW, pCol, 0.94 * a);

      // Subtle top-edge sunlit paper highlight along the filled power strip
      g.lineStyle(1.0 * sw, 0xfffaf0, 0.55 * a);
      g.beginPath();
      g.moveTo(cx + cos * gStart + perpX * (trackHalfW * 0.5), cy + sin * gStart + perpY * (trackHalfW * 0.5));
      g.lineTo(cx + cos * (gStart + fillLen) + perpX * (tipHalfW * 0.75), cy + sin * (gStart + fillLen) + perpY * (tipHalfW * 0.75));
      g.strokePath();

      // Crisp 25% / 50% / 75% / 100% drafting graduation hairlines
      for (const frac of [0.25, 0.5, 0.75, 1.0]) {
        const nr = gStart + frac * gLen;
        const nhw = trackHalfW * (0.8 + 0.48 * frac) + (frac === 1 ? 1.4 * sw : 0.4 * sw);
        g.lineStyle((frac === 0.5 || frac === 1 ? 1.3 : 0.95) * sw, 0xfaf3e3, 0.78 * a);
        g.beginPath();
        g.moveTo(cx + cos * nr + perpX * nhw, cy + sin * nr + perpY * nhw);
        g.lineTo(cx + cos * nr - perpX * nhw, cy + sin * nr - perpY * nhw);
        g.strokePath();
      }
    }

    // 4. Origami Two-Facet Folded-Paper Compass Pointer riding smoothly along the rim (or power tip!)
    const pBase = m.pointerBaseR;
    const pTip = m.pointerTipR;
    const pHw = AIM_POINTER_HALF_WIDTH_PX * sw;
    const bx = cx + cos * pBase;
    const by = cy + sin * pBase;
    const tx = cx + cos * pTip;
    const ty = cy + sin * pTip;
    const lx = bx + perpX * pHw;
    const ly = by + perpY * pHw;
    const rx = bx - perpX * pHw;
    const ry = by - perpY * pHw;

    // Grounded paper drop shadow behind pointer
    g.fillStyle(0x2d1b10, 0.24 * a);
    g.beginPath();
    g.moveTo(tx + 1.3, ty + 1.7);
    g.lineTo(lx + 1.3, ly + 1.7);
    g.lineTo(rx + 1.3, ry + 1.7);
    g.closePath();
    g.fillPath();

    // Sunlit upper origami facet + warm shaded lower facet
    g.fillStyle(0xfcf7eb, 0.96 * a);
    g.beginPath();
    g.moveTo(tx, ty);
    g.lineTo(lx, ly);
    g.lineTo(bx, by);
    g.closePath();
    g.fillPath();

    g.fillStyle(0xe2d2b5, 0.96 * a);
    g.beginPath();
    g.moveTo(tx, ty);
    g.lineTo(bx, by);
    g.lineTo(rx, ry);
    g.closePath();
    g.fillPath();

    // Team-colored craft rivet dot anchored cleanly on the pointer base
    g.fillStyle(s.team.accentHex, 0.96 * a);
    g.fillCircle(bx + cos * (3.2 * sw), by + sin * (3.2 * sw), 2.3 * sw);

    // Crisp hairline sight tick extending lightly beyond the pointer tip (zero opaque blob!)
    if (!showLinearGauge) {
      const tick0 = pTip + 4 * sw;
      const tick1 = pTip + 11 * sw;
      g.lineStyle(2.1 * sw, 0x2d1b10, 0.22 * a);
      g.beginPath();
      g.moveTo(cx + cos * tick0 + 0.8, cy + sin * tick0 + 1.0);
      g.lineTo(cx + cos * tick1 + 0.8, cy + sin * tick1 + 1.0);
      g.strokePath();
      g.lineStyle(1.3 * sw, 0xfcf7eb, 0.86 * a);
      g.beginPath();
      g.moveTo(cx + cos * tick0, cy + sin * tick0);
      g.lineTo(cx + cos * tick1, cy + sin * tick1);
      g.strokePath();
    }

    // 5. Live dig-tunnel preview when holding or charging the Paper Shovel
    if (weapon.kind === 'shovel') {
      const steps = s.isCharging
        ? computeShovelDigSteps(weapon, s.chargeRatio)
        : weapon.digMinSteps || UTILITY_CONFIG.SHOVEL_DIG_MIN_STEPS;
      const stepDist = weapon.digStepDist || UTILITY_CONFIG.SHOVEL_DIG_STEP_DIST_PX;
      const rad = (weapon.digRadius || UTILITY_CONFIG.SHOVEL_DIG_RADIUS_PX) * 0.72;
      const ringColor = s.isCharging ? 0xf2b94b : 0xfaf3e3;
      const ringAlpha = (s.isCharging ? 0.76 : 0.45) * a;
      g.lineStyle(1.8 * sw, ringColor, ringAlpha);
      for (let i = 0; i < steps; i++) {
        const d = UTILITY_CONFIG.SHOVEL_DIG_START_DIST_PX + i * stepDist;
        g.strokeCircle(cx + cos * d, cy + sin * d, rad);
      }
    }

    // 6. Clean parabolic trajectory preview when charging the Grappling Hook
    if (s.isCharging && weapon.kind === 'grapple') {
      const speed = computeChargedWeaponSpeed(weapon, s.chargeRatio);
      const grav = this.scene.gravity || GRAVITY;
      const vx = cos * speed;
      const vy = sin * speed;
      const startX = cx + cos * 20;
      const startY = cy + sin * 20;
      const maxRope = weapon.maxRopeLength || UTILITY_CONFIG.GRAPPLE_MAX_ROPE_PX;
      const dtStep = 0.055;
      for (let k = 1; k <= 22; k++) {
        const t = k * dtStep;
        const px = startX + vx * t;
        const py = startY + vy * t + 0.5 * grav * t * t;
        const distFromChar = Math.hypot(px - cx, py - cy);
        if (distFromChar > maxRope) break;
        if (distFromChar < R - 4) continue; // Keep Scrap silhouette unobstructed!
        const dotR = Math.max(1.8, (3.4 - k * 0.07) * sw);
        const alphaDot = Math.max(0.28, 0.9 - k * 0.028) * a;
        g.fillStyle(0x5c3e26, alphaDot * 0.48);
        g.fillCircle(px + 1, py + 1.2, dotR + 0.5);
        g.fillStyle(0xf5e2bc, alphaDot);
        g.fillCircle(px, py, dotR);
        if (this.scene.terrainPhysics?.isSolid(px, py)) {
          g.lineStyle(1.9 * sw, 0xe7ba5e, 0.95 * a);
          g.strokeCircle(px, py, 7.5 * sw);
          break;
        }
      }
    }
  }

  hideForDefeat() {
    if (this.ragdollView) {
      this.ragdollView.destroy();
      this.ragdollView = null;
    }
    this.applyReplayHidden();
  }

  applyReplayHidden() {
    this.resetSquash();
    this.rig.setVisible(false);
    this.weaponSprite.setVisible(false);
    this.tagContainer.setVisible(false);
    this.pointer.setVisible(false);
    this.aimGfx.clear();
  }

  applyReplayRagdollTag({ x, y, hp, maxHp, isActive, timeMs }) {
    this.resetSquash();
    this.rig.setVisible(false);
    this.weaponSprite.setVisible(false);
    this.aimGfx.clear();
    this.tagContainer.setVisible(true);
    this._drawReplayHpTag(hp, maxHp);
    this._syncHeadHudTransform(x, y, isActive, timeMs);
  }

  applyReplayPose(pose, renderDt, timeMs) {
    this.resetSquash();
    this.rig.setVisible(true);
    this.tagContainer.setVisible(true);

    const flags = pose.flags ?? 0;
    const grounded = (flags & REPLAY_CHARACTER_FLAGS.GROUNDED) !== 0;
    const isActive = (flags & REPLAY_CHARACTER_FLAGS.ACTIVE) !== 0;
    const mode =
      (flags & REPLAY_CHARACTER_FLAGS.SHOOT_POSE) !== 0 ? 'shoot' :
      !grounded ? ((flags & REPLAY_CHARACTER_FLAGS.TUMBLE_MODE_MASK) !== 0 ? 'tumble' : 'jump') :
      (flags & REPLAY_CHARACTER_FLAGS.SLIDING) !== 0 ? 'jump' :
      (flags & REPLAY_CHARACTER_FLAGS.WALKING) !== 0 ? 'walk' : 'idle';

    let yVisualOffset = 0;
    if ((flags & REPLAY_CHARACTER_FLAGS.GROUNDED_SLIDING) === REPLAY_CHARACTER_FLAGS.GROUNDED_SLIDING) {
      yVisualOffset = FX_CONFIG.SLIDE_CROUCH_OFFSET_PX;
    } else if ((flags & REPLAY_CHARACTER_FLAGS.GROUNDED_WALKING) === REPLAY_CHARACTER_FLAGS.GROUNDED_WALKING) {
      const amp = this.rig.locomotion === 'bipedal' ? FX_CONFIG.WALK_BIPED_BOUNCE_PX : FX_CONFIG.WALK_QUAD_BOUNCE_PX;
      yVisualOffset = -Math.abs(Math.sin(pose.walkPhase * Math.PI * 0.5)) * amp;
    }

    const weaponAimActive = (flags & REPLAY_CHARACTER_FLAGS.WEAPON_AIM_MASK) === REPLAY_CHARACTER_FLAGS.WEAPON_AIM_REQ;
    this.rig.updateVisuals(renderDt, {
      x: pose.x, y: pose.y + yVisualOffset, facing: pose.facing, rot: pose.rot, mode,
      walkPhase: pose.walkPhase, tumblePhase: pose.tumblePhase,
      hurtActive: (flags & REPLAY_CHARACTER_FLAGS.HURT_ACTIVE) !== 0,
      grounded, groundAngle: pose.groundAngle, time: timeMs, weaponAimActive, aimAngle: pose.aimAngle, terrainSitLift: 0,
    });

    const texKey = weaponAimActive && pose.weaponId ? getHeldWeaponTextureKey(pose.weaponId) : null;
    if (texKey && this.scene.textures.exists(texKey)) {
      if (this.weaponSprite.texture?.key !== texKey) this.weaponSprite.setTexture(texKey);
      const worldAim = pose.facing === 1 ? pose.aimAngle : Math.PI - pose.aimAngle;
      const hand = this.rig.getWeaponHandWorldPosition(0, worldAim);
      this.weaponSprite.setVisible(true).setAlpha(1).setPosition(hand.x, hand.y)
        .setScale(FX_CONFIG.HELD_WEAPON_BASE_SCALE).setFlipX(false).setFlipY(pose.facing < 0).setRotation(worldAim);
    } else {
      this.weaponSprite.setVisible(false);
    }

    this._drawReplayHpTag(pose.hp, pose.maxHp);
    const hudLayout = this._syncHeadHudTransform(pose.x, pose.y, isActive, timeMs);

    this.aimGfx.clear();
    if ((flags & REPLAY_CHARACTER_FLAGS.ACTIVE_CHARGING) === REPLAY_CHARACTER_FLAGS.ACTIVE_CHARGING) {
      const invZ = hudLayout.invZoom;
      const barW = 42 * invZ;
      const barH = 6 * invZ;
      const bx = pose.x - barW * 0.5;
      const by = hudLayout.tagY + 18 * invZ;
      this.aimGfx.fillStyle(0x2a1b12, 0.72).fillRoundedRect(bx - invZ, by - invZ, barW + 2 * invZ, barH + 2 * invZ, 3 * invZ);
      this.aimGfx.fillStyle(0xe85a47, 0.95).fillRoundedRect(bx, by, barW * Math.max(0.06, Math.min(1, pose.chargeRatio || 0)), barH, 2.5 * invZ);
    }
  }

  _drawReplayHpTag(hp, maxHp) {
    const s = this.character;
    const prevHp = s.hp;
    const prevMaxHp = s.maxHp;
    s.hp = hp;
    s.maxHp = maxHp || prevMaxHp;
    this.redrawTag();
    s.hp = prevHp;
    s.maxHp = prevMaxHp;
  }

  /**
   * Restores visuals cleanly to the Scrap's true live post-match state after Action Replay exits.
   */
  restoreFromLiveCharacter(timeMs) {
    const s = this.character;
    this.resetSquash();
    this.aimGfx.clear();
    if (!s.alive) {
      this.hideForDefeat();
      return;
    }
    this.rig.setVisible(true);
    this.tagContainer.setVisible(true);
    this.redrawTag();
    this.syncVisuals(0.016, timeMs, 1);
  }

  destroy() {
    this.resetSquash();
    if (this._switchTween) {
      this._switchTween.stop();
      this._switchTween = null;
    }
    if (this.ragdollView) {
      this.ragdollView.destroy();
      this.ragdollView = null;
    }
    this.rig.destroy();
    this.weaponSprite.destroy();
    this.tagContainer.destroy();
    this.pointer.destroy();
    this.aimGfx.destroy();
  }
}
