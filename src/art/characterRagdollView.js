'use strict';

import {
  RENDER_DEPTH,
  RAGDOLL_CONFIG,
  computeRagdollRecoveryPartPose,
} from '../game/constants.js';
import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';

const RAGDOLL_DEPTH_STEP = 0.04;
const RAGDOLL_BACK_DEPTH_OFFSET = -0.18;
const HURT_FACE_FPS = 8.5;
const SHOCK_FACE_FPS = 7.0;

/**
 * Pure presentation renderer for a live articulated Scrap Ragdoll.
 * Syncs individual modular paper-cutout Phaser containers 1:1 with each RigidBody in
 * `PhysicsWorld`, preserving exact z-ordering, accessories, animated shock/hurt faces,
 * white hit-flash, and seamless break-apart export if defeated mid-ragdoll.
 */
export class CharacterRagdollView {
  constructor(scene, ragdoll, blueprint, opts = {}) {
    this.scene = scene;
    this.ragdoll = ragdoll;
    this.blueprint = blueprint;
    this.species = opts.species || blueprint.species || 'capybara';

    this.partViews = []; // { name, kind, mass, zOrder, body, container, backContainer, mainSprite, overlayEntries }
    this.allSprites = [];
    this.faceSprite = null;
    this.faceAnimator = null;
    this.currentFaceState = '';
    this.hitFlashTimer = 0;
    this._isFlashingWhite = false;
    this.recovery = null;

    const baseDepth = RENDER_DEPTH.CHARACTER_RIG;

    for (let i = 0; i < blueprint.parts.length; i++) {
      const partSpec = blueprint.parts[i];
      const body = ragdoll.getPart(partSpec.name);
      if (!body || !partSpec.texKey || !scene.textures.exists(partSpec.texKey)) continue;

      const zOrder = partSpec.zOrder ?? i;
      const container = scene.add
        .container(body.x, body.y)
        .setRotation(body.angle)
        .setDepth(baseDepth + zOrder * RAGDOLL_DEPTH_STEP);

      // Optional back-layer accessories (e.g. cape, backpack, wings) rendered behind torso & limbs
      let backContainer = null;
      const backOverlayEntries = [];
      if (Array.isArray(partSpec.backOverlays) && partSpec.backOverlays.length > 0) {
        backContainer = scene.add
          .container(body.x, body.y)
          .setRotation(body.angle)
          .setDepth(baseDepth + RAGDOLL_BACK_DEPTH_OFFSET);
        for (let b = 0; b < partSpec.backOverlays.length; b++) {
          const ov = partSpec.backOverlays[b];
          if (!ov.texKey || !scene.textures.exists(ov.texKey)) continue;
          const sp = scene.add
            .image(ov.localX, ov.localY, ov.texKey)
            .setOrigin(0.5, 0.5)
            .setScale(ov.scaleX, ov.scaleY)
            .setRotation(ov.localRot);
          backContainer.add(sp);
          this.allSprites.push(sp);
          backOverlayEntries.push({ sprite: sp, spec: ov });
        }
      }

      const mainSprite = scene.add
        .image(0, 0, partSpec.texKey)
        .setOrigin(0.5, 0.5)
        .setScale(partSpec.scaleX, partSpec.scaleY);
      container.add(mainSprite);
      this.allSprites.push(mainSprite);

      const overlayEntries = [];
      for (let k = 0; k < (partSpec.overlays || []).length; k++) {
        const ov = partSpec.overlays[k];
        if (!ov.texKey || !scene.textures.exists(ov.texKey)) continue;
        const sp = scene.add
          .image(ov.localX, ov.localY, ov.texKey)
          .setOrigin(0.5, 0.5)
          .setScale(ov.scaleX, ov.scaleY)
          .setRotation(ov.localRot);
        container.add(sp);
        this.allSprites.push(sp);
        overlayEntries.push({ sprite: sp, spec: ov });

        if (ov.isFace) {
          this.faceSprite = sp;
          const shockBank = `mod_character_${this.species}_face_shock`;
          const shockFrames = modularAssets.getFrames(shockBank);
          if (shockFrames.length) {
            this.faceAnimator = new ModularFrameAnimator(sp, shockFrames, SHOCK_FACE_FPS, true);
            this.faceAnimator.bankId = shockBank;
            this.currentFaceState = 'shock';
          }
        }
      }

      this.partViews.push({
        name: partSpec.name,
        kind: partSpec.kind,
        mass: partSpec.mass || 1.0,
        zOrder,
        body,
        container,
        backContainer,
        mainSprite,
        overlayEntries,
        backOverlayEntries,
      });
    }
  }

  triggerHitFlash(duration = 0.085) {
    this.hitFlashTimer = Math.max(this.hitFlashTimer, duration);
    this._applyWhiteFlash(true);
  }

  _applyWhiteFlash(active) {
    if (this._isFlashingWhite === active) return;
    this._isFlashingWhite = active;
    const fillMode = Phaser.TintModes ? Phaser.TintModes.FILL : 1;
    const multMode = Phaser.TintModes ? Phaser.TintModes.MULTIPLY : 0;

    for (let i = 0; i < this.allSprites.length; i++) {
      const sp = this.allSprites[i];
      if (!sp || !sp.scene) continue;
      if (active) {
        if (typeof sp.setTint === 'function') sp.setTint(0xffffff);
        if (typeof sp.setTintMode === 'function') sp.setTintMode(fillMode);
      } else {
        if (typeof sp.clearTint === 'function') sp.clearTint();
        if (typeof sp.setTintMode === 'function') sp.setTintMode(multMode);
      }
    }
  }

  setFaceState(state) {
    if (!this.faceAnimator || this.currentFaceState === state) return;
    this.currentFaceState = state;
    const bankId = `mod_character_${this.species}_face_${state}`;
    const fps = state === 'hurt' ? HURT_FACE_FPS : state === 'shock' ? SHOCK_FACE_FPS : 0;
    this.faceAnimator.setBank(bankId, fps, true);
  }

  isRecovering() {
    return this.recovery !== null;
  }

  /**
   * Begins a smooth articulated get-up animation from each ragdoll part's exact current
   * world-space transform to the upright standing idle transforms in `targetBlueprint`.
   */
  beginRecovery(targetBlueprint, durationSec = RAGDOLL_CONFIG.RECOVERY_DURATION_SEC) {
    if (!targetBlueprint || !Array.isArray(targetBlueprint.parts)) return false;
    const targetByName = new Map();
    for (let i = 0; i < targetBlueprint.parts.length; i++) {
      const tp = targetBlueprint.parts[i];
      targetByName.set(tp.name, tp);
    }

    const entries = [];
    for (let i = 0; i < this.partViews.length; i++) {
      const pv = this.partViews[i];
      const target = targetByName.get(pv.name);
      if (!target) continue;
      const fromPose = {
        x: pv.body ? pv.body.x : pv.container.x,
        y: pv.body ? pv.body.y : pv.container.y,
        angle: pv.body ? pv.body.angle : pv.container.rotation,
      };
      const toPose = {
        x: target.x,
        y: target.y,
        angle: target.rotation,
      };
      // Detach from destroyed physics bodies during recovery interpolation
      pv.body = null;
      entries.push({ pv, fromPose, toPose });
    }

    if (entries.length === 0) return false;
    this.recovery = {
      elapsed: 0,
      duration: Math.max(0.08, durationSec),
      entries,
    };
    return true;
  }

  /**
   * Advances the ragdoll-to-idle get-up transition. Returns `true` when complete.
   */
  updateRecovery(dt, { hurtActive = false } = {}) {
    if (!this.recovery) return true;

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        this.hitFlashTimer = 0;
        this._applyWhiteFlash(false);
      }
    }

    this.recovery.elapsed += dt;
    const progress = Math.min(1, this.recovery.elapsed / this.recovery.duration);

    if (progress >= RAGDOLL_CONFIG.RECOVERY_FACE_IDLE_FRAC && !hurtActive) {
      this.setFaceState('idle');
    } else {
      this.setFaceState(hurtActive ? 'hurt' : 'shock');
      if (this.faceAnimator) {
        this.faceAnimator.update(dt);
      }
    }

    const entries = this.recovery.entries;
    for (let i = 0; i < entries.length; i++) {
      const { pv, fromPose, toPose } = entries[i];
      const pose = computeRagdollRecoveryPartPose(fromPose, toPose, pv.name, progress);
      pv.container.setPosition(pose.x, pose.y);
      pv.container.setRotation(pose.angle);
      if (pv.backContainer) {
        pv.backContainer.setPosition(pose.x, pose.y);
        pv.backContainer.setRotation(pose.angle);
      }
    }

    return progress >= 1;
  }

  update(dt, { hurtActive = false, alpha = 1 } = {}) {
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        this.hitFlashTimer = 0;
        this._applyWhiteFlash(false);
      }
    }

    this.setFaceState(hurtActive ? 'hurt' : 'shock');
    if (this.faceAnimator) {
      this.faceAnimator.update(dt);
    }

    for (let i = 0; i < this.partViews.length; i++) {
      const pv = this.partViews[i];
      const b = pv.body;
      const pose = b.getInterpolatedTransform ? b.getInterpolatedTransform(alpha) : { x: b.x, y: b.y, angle: b.angle };
      pv.container.setPosition(pose.x, pose.y);
      pv.container.setRotation(pose.angle);
      if (pv.backContainer) {
        pv.backContainer.setPosition(pose.x, pose.y);
        pv.backContainer.setRotation(pose.angle);
      }
    }
  }

  /**
   * Exports every visible ragdoll body part & accessory at its EXACT current
   * ragdoll world-space position, rotation, and scale so `ScrapDebrisSystem`
   * can shatter a Scrap seamlessly if it dies mid-ragdoll!
   */
  exportBreakApartPieces() {
    const pieces = [];
    const hurtFrames = modularAssets.getFrames(`mod_character_${this.species}_face_hurt`);
    const deadFaceKey =
      hurtFrames[1] || hurtFrames[0] || this.faceSprite?.texture?.key || null;

    const pushWorldSprite = (sprite, kind, mass, zOrder, extra = null) => {
      if (!sprite || !sprite.visible || !sprite.texture) return;
      const texKey = sprite.texture.key;
      if (!texKey || texKey === '__MISSING') return;

      const m = sprite.getWorldTransformMatrix();
      const tw = sprite.width || 32;
      const th = sprite.height || 32;
      const clx = (0.5 - (sprite.originX ?? 0.5)) * tw;
      const cly = (0.5 - (sprite.originY ?? 0.5)) * th;
      const pt = m.transformPoint(clx, cly);

      const sx = Math.hypot(m.a, m.b);
      const sy = Math.hypot(m.c, m.d);
      const det = m.a * m.d - m.b * m.c;
      const flipped = det < 0;
      const rotation = flipped ? Math.atan2(-m.b, -m.a) : Math.atan2(m.b, m.a);
      const scaleX = flipped ? -sx : sx;
      const scaleY = sy;

      const worldW = tw * sx;
      const worldH = th * sy;
      const radius = Math.max(4.8, Math.min(15.5, (worldW + worldH) * 0.21));

      pieces.push({
        kind,
        texKey,
        x: pt.x,
        y: pt.y,
        rotation,
        scaleX,
        scaleY,
        worldW,
        worldH,
        radius,
        mass,
        zOrder,
        ...(extra || {}),
      });
    };

    const rigSpec = modularAssets.getCharacterSpec(this.species)?.rig || {};
    const fo = rigSpec.faceOffset || [0, 0];
    const faceScale = rigSpec.faceScale ?? 1.0;

    let z = 0;
    for (let i = 0; i < this.partViews.length; i++) {
      const pv = this.partViews[i];
      for (let b = 0; b < pv.backOverlayEntries.length; b++) {
        const entry = pv.backOverlayEntries[b];
        pushWorldSprite(entry.sprite, entry.spec.kind || 'accessory', 0.72, z++);
      }
      if (pv.name === 'head') {
        pushWorldSprite(pv.mainSprite, 'head', 1.85, z++, {
          overlayTexKey: deadFaceKey,
          overlayOffsetX: fo[0] * 2,
          overlayOffsetY: fo[1] * 2,
          overlayScale: faceScale,
        });
      } else {
        pushWorldSprite(pv.mainSprite, pv.kind || 'part', pv.mass, z++);
      }
      for (let k = 0; k < pv.overlayEntries.length; k++) {
        const entry = pv.overlayEntries[k];
        if (entry.spec.isFace) continue; // Face is already composited onto head!
        const ovMass = entry.spec.kind === 'hat' ? 0.62 : entry.spec.kind === 'extra' ? 0.55 : 0.75;
        pushWorldSprite(entry.sprite, entry.spec.kind || 'accessory', ovMass, z++);
      }
    }

    return pieces;
  }

  destroy() {
    for (let i = 0; i < this.partViews.length; i++) {
      const pv = this.partViews[i];
      pv.container.destroy(true);
      if (pv.backContainer) pv.backContainer.destroy(true);
    }
    this.partViews = [];
    this.allSprites = [];
    this.faceSprite = null;
    this.faceAnimator = null;
  }
}
