'use strict';

import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';
import { getDefaultAccessories } from './accessories.js';
import {
  CHARACTER_HULL_CONFIG,
  QUADRUPED_SIT_CONFIG,
  computeGroundedRigCenterY,
} from '../game/constants.js';

/**
 * Modular multi-component Paper-Cutout Scrap Rig.
 * Supports distinct species proportions and TWO locomotion models:
 *  - BIPEDAL (Kangaroo, Sloth, Bear): upright body + articulated legs + opposing swinging arms!
 *  - QUADRUPED (Capybara, Giraffe, Dog, Cat, Zebra, Armadillo, Fox): 4 articulated legs + species gait!
 *
 * Also drives:
 *  - Multi-frame animated faces (idle blink, shoot, shock, 3-frame hurt)
 *  - Multi-frame animated accessories (propeller cap, fluttering scarf/cape, flapping wings)
 *  - Crisp white hit-flash on damage (2-3 frames using Phaser 4 TintModes.FILL)
 *  - Exact art-asset-derived collision hull exported to Scrap physics!
 */
const SQUASH_MIN = 0.78;
const SQUASH_MAX = 1.24;

/**
 * Sanitizes a transient squash/stretch multiplier so NaN, Infinity, or extreme
 * values can never distort a Scrap's aspect ratio.
 */
export function sanitizeSquashFactor(value, min = SQUASH_MIN, max = SQUASH_MAX) {
  if (!Number.isFinite(value)) return 1;
  return Math.max(min, Math.min(max, value));
}

export class CharacterRig {
  constructor(scene, { species, teamId, accessories, baseScale = null }) {
    this.scene = scene;
    this.species = species;
    this.teamId = teamId;
    this.acc = { ...getDefaultAccessories(species), ...(accessories || {}) };
    this.spec = modularAssets.getCharacterSpec(species);
    this.rig = this.spec.rig;
    this.locomotion = this.spec.locomotion || 'quadruped';
    this.gait = this.spec.gait || 'trot';
    this.baseScale = baseScale || this.spec.rigScale || 0.46;

    // Exact art-asset-derived bounding hull & center-of-mass pivot!
    this.artHull = modularAssets.getCharacterCollision(species);
    this.pivotX = this.artHull ? this.artHull.pivotX : 64;
    this.pivotY = this.artHull ? this.artHull.pivotY : 68;
    this.footY = this.artHull ? this.artHull.footY : 114;
    this.sitFootY = this.artHull?.sitFootY ?? this.footY;
    this.visualCenterOffset = (this.footY - this.pivotY) * this.baseScale;

    this.container = scene.add.container(0, 0).setDepth(30).setScale(this.baseScale);
    this.animators = [];
    this.allSprites = []; // Tracked for crisp full-silhouette white hit flash!
    this.hitFlashTimer = 0;
    this._isFlashingWhite = false;

    const makePart = (texKey, lx, ly, ox = 0.5, oy = 0.5) => {
      if (!texKey || !scene.textures.exists(texKey)) return null;
      const img = scene.add
        .image(lx - this.pivotX, ly - this.pivotY, texKey)
        .setOrigin(ox, oy)
        .setScale(0.5);
      this.allSprites.push(img);
      return img;
    };

    const addAnimatedAcc = (slot, itemId, lx, ly, ox, oy, fps = 0) => {
      if (!itemId || itemId === 'none') return null;
      const bankId = `mod_acc_${slot}_${itemId}_${teamId}`;
      const frames = modularAssets.getFrames(bankId);
      if (!frames.length) return null;
      const img = makePart(frames[0], lx, ly, ox, oy);
      if (!img) return null;
      const anim = new ModularFrameAnimator(img, frames, fps, true);
      anim.bankId = bankId;
      if (frames.length > 1 && fps > 0) this.animators.push(anim);
      return { img, anim };
    };

    const backAnchor = this.rig.anchors.back;
    const neckAnchor = this.rig.anchors.neck;

    // 1. Back accessories (Flowing Hero Cape anchored at NECK, Backpack, Flapping Origami Wings)
    this.backParts = [];
    this.backPartBaseYs = [];
    this.capeSprite = null;
    if (this.acc.neckwear === 'cape') {
      // Anchor the flowing cape directly at the Scrap's neck collar point (72/86 ≈ 0.84, 14/66 ≈ 0.21)!
      const cape = addAnimatedAcc('neckwear', 'cape', neckAnchor[0] - 4, neckAnchor[1] - 1, 0.84, 0.21, 4.5);
      if (cape) {
        this.capeSprite = cape.img;
        this.container.add(cape.img);
        this.backParts.push(cape.img);
        this.backPartBaseYs.push(cape.img.y);
      }
    }
    if (this.acc.extra === 'backpack') {
      const pack = addAnimatedAcc('extra', 'backpack', backAnchor[0] - 4, backAnchor[1], 0.5, 0.5, 0);
      if (pack) {
        this.container.add(pack.img);
        this.backParts.push(pack.img);
        this.backPartBaseYs.push(pack.img.y);
      }
    }
    if (this.acc.extra === 'wings') {
      const wings = addAnimatedAcc('extra', 'wings', backAnchor[0] - 6, backAnchor[1] - 6, 0.78, 0.65, 5.5);
      if (wings) {
        this.container.add(wings.img);
        this.backParts.push(wings.img);
        this.backPartBaseYs.push(wings.img.y);
      }
    }

    // 2. Tail (uses per-species tailOrigin tucked cleanly inside the rear body!)
    this.tailSprite = null;
    this.tailBaseY = 0;
    if (this.spec.parts.tail && this.rig.tailPos) {
      const tKey = `mod_character_${species}_tail`;
      const to = this.rig.tailOrigin || [0.85, 0.82];
      this.tailSprite = makePart(tKey, this.rig.tailPos[0], this.rig.tailPos[1], to[0], to[1]);
      if (this.tailSprite) {
        this.tailBaseY = this.tailSprite.y;
        this.container.add(this.tailSprite);
      }
    }

    // 3. Limbs + Body (separate layering for BIPEDAL vs QUADRUPED!)
    this.armBackGroup = null;
    this.armBack = null;
    this.forearmBack = null;
    this.armFrontGroup = null;
    this.armFront = null;
    this.forearmFront = null;
    this.armElbowOffset = this.rig.arms?.elbowOffset ?? 14;
    this.armHandOffset = this.rig.arms?.handOffset ?? 16;
    this.legBack = null;
    this.legFront = null;
    this.bBackLeg = null;
    this.bFrontLeg = null;
    this.fBackLeg = null;
    this.fFrontLeg = null;

    if (this.locomotion === 'bipedal') {
      // Back arm behind torso (articulated 2-segment shoulder -> elbow -> forearm/paw!)
      if (this.spec.parts.armBack && this.rig.arms?.back) {
        const bx = this.rig.arms.back[0] - this.pivotX;
        const by = this.rig.arms.back[1] - this.pivotY;
        this.armBackGroup = scene.add.container(bx, by);
        const upperKey = `mod_character_${species}_armBack`;
        if (scene.textures.exists(upperKey)) {
          this.armBack = scene.add.image(0, 0, upperKey).setOrigin(0.5, 0.22).setScale(0.5);
          this.allSprites.push(this.armBack);
          this.armBackGroup.add(this.armBack);
        }
        const foreKey = `mod_character_${species}_forearmBack`;
        if (this.spec.parts.forearmBack && scene.textures.exists(foreKey)) {
          this.forearmBack = scene.add
            .image(0, this.armElbowOffset, foreKey)
            .setOrigin(0.5, 0.19)
            .setScale(0.5);
          this.allSprites.push(this.forearmBack);
          this.armBackGroup.add(this.forearmBack);
        }
        this.container.add(this.armBackGroup);
      }
      // Back leg
      this.legBack = makePart(
        `mod_character_${species}_legBack`,
        this.rig.legs.back[0],
        this.rig.legs.back[1],
        0.5,
        0.14
      );
      if (this.legBack) this.container.add(this.legBack);

      // Torso body
      this.bodySprite = makePart(
        `mod_character_${species}_body`,
        this.rig.bodyPos[0],
        this.rig.bodyPos[1],
        0.5,
        0.5
      );
      if (this.bodySprite) this.container.add(this.bodySprite);
      this.bodyBaseY = this.bodySprite ? this.bodySprite.y : 0;

      // Front leg
      this.legFront = makePart(
        `mod_character_${species}_legFront`,
        this.rig.legs.front[0],
        this.rig.legs.front[1],
        0.5,
        0.14
      );
      if (this.legFront) this.container.add(this.legFront);
    } else {
      // Quadruped: Back legs -> Body -> Front legs
      const legBackKey = `mod_character_${species}_legBack`;
      this.bBackLeg = makePart(legBackKey, this.rig.legs.bBack[0], this.rig.legs.bBack[1], 0.5, 0.14);
      this.bFrontLeg = makePart(legBackKey, this.rig.legs.bFront[0], this.rig.legs.bFront[1], 0.5, 0.14);
      if (this.bBackLeg) this.container.add(this.bBackLeg);
      if (this.bFrontLeg) this.container.add(this.bFrontLeg);

      this.bodySprite = makePart(
        `mod_character_${species}_body`,
        this.rig.bodyPos[0],
        this.rig.bodyPos[1],
        0.5,
        0.5
      );
      if (this.bodySprite) this.container.add(this.bodySprite);
      this.bodyBaseY = this.bodySprite ? this.bodySprite.y : 0;

      const legFrontKey = `mod_character_${species}_legFront`;
      this.fBackLeg = makePart(legFrontKey, this.rig.legs.fBack[0], this.rig.legs.fBack[1], 0.5, 0.14);
      this.fFrontLeg = makePart(legFrontKey, this.rig.legs.fFront[0], this.rig.legs.fFront[1], 0.5, 0.14);
      if (this.fBackLeg) this.container.add(this.fBackLeg);
      if (this.fFrontLeg) this.container.add(this.fFrontLeg);
    }

    // 3b. Torso Fashion Outfit (vest, overalls, striped tee, hoodie, tutu, belt — never hides the face!)
    // Prefer the bespoke species-tailored variant locked 1:1 to `body.svg` at `bodyPos`;
    // fall back cleanly to the legacy generic outfit bank if a mock/test omits species variants.
    this.outfitSprite = null;
    this.outfitBaseY = 0;
    this.outfitBaseScaleX = 0.5;
    this.outfitBaseScaleY = 0.5;
    if (this.acc.outfit && this.acc.outfit !== 'none') {
      const speciesBankId = `mod_acc_outfit_${species}_${this.acc.outfit}_${teamId}`;
      const speciesFrames = modularAssets.getFrames(speciesBankId);
      if (speciesFrames.length) {
        const img = makePart(speciesFrames[0], this.rig.bodyPos[0], this.rig.bodyPos[1], 0.5, 0.5);
        if (img) {
          this.outfitSprite = img;
          this.outfitBaseY = img.y;
          this.outfitBaseScaleX = 0.5;
          this.outfitBaseScaleY = 0.5;
          this.container.add(this.outfitSprite);
        }
      } else {
        const outfitAnchor = this.rig.anchors.outfit || this.rig.bodyPos;
        const outfit = addAnimatedAcc('outfit', this.acc.outfit, outfitAnchor[0], outfitAnchor[1], 0.5, 0.5, 0);
        if (outfit) {
          const sx = this.locomotion === 'bipedal' ? 0.64 : 0.56;
          const sy = this.locomotion === 'bipedal' ? 0.48 : 0.44;
          outfit.img.setScale(sx, sy);
          this.outfitSprite = outfit.img;
          this.outfitBaseY = outfit.img.y;
          this.outfitBaseScaleX = sx;
          this.outfitBaseScaleY = sy;
          this.container.add(this.outfitSprite);
        }
      }
    }

    // 4. Neckwear (bandana, knit scarf, bowtie, medal, OR the front collar+gold clasp for Hero Cape!)
    this.neckSprite = null;
    this.neckBaseY = 0;
    if (this.acc.neckwear && this.acc.neckwear !== 'none') {
      const neckItem = this.acc.neckwear === 'cape' ? 'cape_collar' : this.acc.neckwear;
      const fps = neckItem === 'knit_scarf' ? 3.5 : 0;
      const neck = addAnimatedAcc('neckwear', neckItem, neckAnchor[0], neckAnchor[1], 0.56, 0.36, fps);
      if (neck) {
        this.neckSprite = neck.img;
        this.neckBaseY = neck.img.y;
        this.container.add(this.neckSprite);
      }
    }

    // 5. Articulated Head Sub-Container (enlarged head + bold species face + extra + hat!)
    const hp = this.rig.headPos;
    const headScale = this.rig.headScale || 1.28;
    const faceScale = this.rig.faceScale ?? 1.0;
    const headLift = this.rig.headLift || -5;
    this.headBaseX = hp[0] - this.pivotX;
    this.headBaseY = hp[1] + headLift - this.pivotY;
    this.headGroup = scene.add.container(this.headBaseX, this.headBaseY).setScale(headScale);
    this.container.add(this.headGroup);

    const headKey = `mod_character_${species}_head`;
    if (scene.textures.exists(headKey)) {
      this.headSprite = scene.add.image(0, 0, headKey).setOrigin(0.5, 0.5).setScale(0.5);
      this.allSprites.push(this.headSprite);
      this.headGroup.add(this.headSprite);
    }

    // Multi-frame animated Face sprite (extra crisp & expressive!)
    const idleFaceBank = `mod_character_${species}_face_idle`;
    const idleFrames = modularAssets.getFrames(idleFaceBank);
    const fo = this.rig.faceOffset || [4, 2];
    this.faceSprite = scene.add
      .image(fo[0], fo[1], idleFrames[0])
      .setOrigin(0.5, 0.5)
      .setScale(0.5 * faceScale);
    this.allSprites.push(this.faceSprite);
    this.headGroup.add(this.faceSprite);
    this.faceAnimator = new ModularFrameAnimator(this.faceSprite, idleFrames, 0.7, true);
    this.faceAnimator.bankId = idleFaceBank;
    this.currentFaceState = 'idle';
    this.blinkTimer = 2.0 + Math.random() * 2.5;

    // Head-top Extras (flower, bandaid) — faces stay completely unobstructed!
    this.headExtraSprite = null;
    this.headExtraBaseY = 0;
    const ha = this.rig.anchors.hat;
    if (this.acc.extra === 'bandaid') {
      const frames = modularAssets.getFrames(`mod_acc_extra_bandaid_${teamId}`);
      if (frames.length) {
        this.headExtraBaseY = ha[1] + 9;
        this.headExtraSprite = scene.add
          .image(ha[0] - 6, this.headExtraBaseY, frames[0])
          .setOrigin(0.5, 0.5)
          .setScale(0.5);
        this.allSprites.push(this.headExtraSprite);
        this.headGroup.add(this.headExtraSprite);
      }
    } else if (this.acc.extra === 'flower') {
      const frames = modularAssets.getFrames(`mod_acc_extra_flower_${teamId}`);
      if (frames.length) {
        this.headExtraBaseY = ha[1] + 2;
        this.headExtraSprite = scene.add
          .image(ha[0] - 10, this.headExtraBaseY, frames[0])
          .setOrigin(0.5, 0.5)
          .setScale(0.5);
        this.allSprites.push(this.headExtraSprite);
        this.headGroup.add(this.headExtraSprite);
      }
    }

    // Hat
    this.hatSprite = null;
    this.hatBaseY = ha[1] + 2;
    if (this.acc.hat && this.acc.hat !== 'none') {
      const hatBank = `mod_acc_hat_${this.acc.hat}_${teamId}`;
      const frames = modularAssets.getFrames(hatBank);
      if (frames.length) {
        this.hatSprite = scene.add
          .image(ha[0], this.hatBaseY, frames[0])
          .setOrigin(0.5, 0.86)
          .setScale(0.5);
        this.allSprites.push(this.hatSprite);
        this.headGroup.add(this.hatSprite);
        if (frames.length > 1) {
          const hatAnim = new ModularFrameAnimator(this.hatSprite, frames, 12, true);
          hatAnim.bankId = hatBank;
          this.animators.push(hatAnim);
        }
      }
    }

    // 6. Bipedal front arm (articulated 2-segment shoulder -> elbow -> forearm/paw over torso!)
    this.armBackBaseY = this.armBackGroup ? this.armBackGroup.y : 0;
    this.armFrontBaseY = 0;
    if (this.locomotion === 'bipedal' && this.spec.parts.armFront && this.rig.arms?.front) {
      const fx = this.rig.arms.front[0] - this.pivotX;
      const fy = this.rig.arms.front[1] - this.pivotY;
      this.armFrontGroup = scene.add.container(fx, fy);
      this.armFrontBaseY = fy;
      const upperKey = `mod_character_${species}_armFront`;
      if (scene.textures.exists(upperKey)) {
        this.armFront = scene.add.image(0, 0, upperKey).setOrigin(0.5, 0.22).setScale(0.5);
        this.allSprites.push(this.armFront);
        this.armFrontGroup.add(this.armFront);
      }
      const foreKey = `mod_character_${species}_forearmFront`;
      if (this.spec.parts.forearmFront && scene.textures.exists(foreKey)) {
        this.forearmFront = scene.add
          .image(0, this.armElbowOffset, foreKey)
          .setOrigin(0.5, 0.19)
          .setScale(0.5);
        this.allSprites.push(this.forearmFront);
        this.armFrontGroup.add(this.forearmFront);
      }
      this.container.add(this.armFrontGroup);
    }

    this.squashX = 1;
    this.squashY = 1;
    this.sitBlend = 0; // Smoothly blends quadrupeds into sitting posture when aiming a weapon!
    this.aimHandLocal = { x: 14, y: 0 };
  }

  /**
   * Computes exact world-space coordinates of the Scrap's aiming hand (bipedal)
   * or lifted front paw (sitting quadruped) so held weapons attach directly to it!
   */
  getWeaponHandWorldPosition(recoilOffset = 0, worldAimAngle = 0) {
    const lx = this.aimHandLocal.x;
    const ly = this.aimHandLocal.y;
    const sx = lx * this.container.scaleX;
    const sy = ly * this.container.scaleY;
    const r = this.container.rotation;
    const cr = Math.cos(r);
    const sr = Math.sin(r);
    return {
      x: this.container.x + sx * cr - sy * sr + Math.cos(worldAimAngle) * recoilOffset,
      y: this.container.y + sx * sr + sy * cr + Math.sin(worldAimAngle) * recoilOffset,
    };
  }

  /**
   * Returns the uniform, roughly-square world-pixel collision hull matched 1:1 to all
   * reshaped Scrap species silhouettes for consistent, predictable locomotion across species!
   */
  getWorldCollisionHull() {
    return {
      halfW: CHARACTER_HULL_CONFIG.HALF_W,
      stanceHalfW: CHARACTER_HULL_CONFIG.STANCE_HALF_W,
      height: CHARACTER_HULL_CONFIG.HEIGHT,
      centerYOffset: CHARACTER_HULL_CONFIG.CENTER_Y_OFFSET,
      slices: CHARACTER_HULL_CONFIG.SLICE_SPECS.map((sl) => ({
        yFromFeet: sl.yFromFeet,
        left: -sl.halfW,
        right: sl.halfW,
      })),
    };
  }

  /**
   * Flashes the entire modular Scrap silhouette solid white for a couple of frames (~85ms) on damage!
   */
  triggerHitFlash(duration = 0.085) {
    this.hitFlashTimer = Math.max(this.hitFlashTimer, duration);
    this._applyWhiteFlash(true);
  }

  _applyWhiteFlash(active) {
    if (this._isFlashingWhite === active) return;
    this._isFlashingWhite = active;
    const fillMode = Phaser.TintModes ? Phaser.TintModes.FILL : 1;
    const multMode = Phaser.TintModes ? Phaser.TintModes.MULTIPLY : 0;

    for (const sp of this.allSprites) {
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
    if (this.currentFaceState === state) return;
    this.currentFaceState = state;
    const bankId = `mod_character_${this.species}_face_${state}`;
    const fps = state === 'hurt' ? 8.5 : state === 'shock' ? 7 : state === 'shoot' ? 5 : 0;
    this.faceAnimator.setBank(bankId, fps, true);
  }

  updateVisuals(
    dt,
    {
      x,
      y,
      facing,
      rot,
      mode,
      walkPhase,
      tumblePhase,
      hurtActive,
      grounded,
      groundAngle,
      time,
      weaponAimActive = false,
      aimAngle = -0.35,
      terrainSitLift = 0,
    }
  ) {
    // 0. White damage flash decay (2-3 frames crisp white silhouette!)
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        this.hitFlashTimer = 0;
        this._applyWhiteFlash(false);
      }
    }

    // 1. Face animation state priority: HURT > SHOOT > SHOCK > IDLE (with periodic blink)
    if (hurtActive) {
      this.setFaceState('hurt');
      this.faceAnimator.update(dt);
    } else if (mode === 'shoot') {
      this.setFaceState('shoot');
      this.faceAnimator.update(dt);
    } else if (mode === 'tumble' || mode === 'jump') {
      this.setFaceState('shock');
      this.faceAnimator.update(dt);
    } else {
      this.setFaceState('idle');
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        this.faceAnimator.frameIdx = 1;
        this.faceAnimator._applyFrame();
        if (this.blinkTimer <= -0.14) {
          this.faceAnimator.frameIdx = 0;
          this.faceAnimator._applyFrame();
          this.blinkTimer = 2.4 + Math.random() * 3.2;
        }
      }
    }

    // 2. Multi-frame animated accessories
    for (const anim of this.animators) {
      anim.update(dt);
    }

    // 3. Separate BIPEDAL vs QUADRUPED limb articulation!
    //    - During IDLE, feet & legs stay 100% PLANTED on the terrain while torso, head, tail & arms breathe.
    //    - When AIMING A WEAPON:
    //      * BIPEDAL Scraps point their arms/hands smoothly along `aimAngle`!
    //      * QUADRUPED Scraps sit back onto their hind legs and lift their front paws to hold & aim!
    let headRot = 0;
    let tailRot = 0;
    let hatBounce = 0;
    let extraBodyTilt = 0;
    const idleBreath = mode === 'idle' ? Math.sin(time * 0.004 + x * 0.02) : 0;
    const idleTailWave = mode === 'idle' ? Math.sin(time * 0.0056 + x * 0.03) : 0;

    const canAimPosture =
      weaponAimActive && grounded && !hurtActive && mode !== 'tumble' && mode !== 'jump';

    const sqX = sanitizeSquashFactor(this.squashX);
    const sqY = sanitizeSquashFactor(this.squashY);
    // Keep the root container strictly uniformly scaled so rotated child limbs, head,
    // tail, and cape NEVER experience affine shear; apply squash/stretch only to the
    // unrotated torso/outfit and translate upper attachments vertically to match.
    const bodySquashX = 1 + (sqX - 1) * 0.85;
    const bodySquashY = 1 + (sqY - 1) * 0.85;
    const squashDropSpan = Math.max(10, (this.footY - this.pivotY) * 0.5);
    const squashDropY = (1 - sqY) * squashDropSpan;

    if (this.locomotion === 'bipedal') {
      this.sitBlend = 0;
      let legF = 0, legB = 0, armF = 0, armB = 0;
      let elbowF = -0.55, elbowB = -0.5;
      const isKangaroo = this.gait === 'roo_hop';
      const isSloth = this.gait === 'slow_waddle';
      const isBear = this.gait === 'stomp';

      switch (mode) {
        case 'tumble': {
          const s = Math.sin(tumblePhase * Math.PI);
          const c = Math.cos(tumblePhase * Math.PI);
          legF = -0.95 + s * 0.45;
          legB = 0.95 - s * 0.45;
          armF = -2.1 + c * 0.6;
          armB = -1.65 - c * 0.6;
          elbowF = -0.65 - s * 0.28;
          elbowB = -0.58 + s * 0.28;
          headRot = s * 0.22;
          hatBounce = -5.5;
          break;
        }
        case 'jump':
          legF = -0.58;
          legB = 0.66;
          armF = isSloth ? -1.25 : -1.85;
          armB = isSloth ? -0.95 : -1.48;
          elbowF = isKangaroo ? -0.78 : -0.52;
          elbowB = isKangaroo ? -0.72 : -0.46;
          headRot = -0.09;
          hatBounce = -3.8;
          break;
        case 'walk': {
          const freq = isSloth ? 0.68 : isBear ? 0.85 : isKangaroo ? 1.1 : 1.0;
          const stride = Math.sin(walkPhase * Math.PI * freq);
          const legAmp = isSloth ? 0.44 : isBear ? 0.56 : isKangaroo ? 0.68 : 0.62;
          const armAmp = isKangaroo ? 0.64 : isSloth ? 0.56 : 0.54;
          const armBias = isSloth ? -0.18 : isKangaroo ? 0.08 : 0.12;
          const baseBend = isKangaroo ? 0.82 : isSloth ? 0.34 : 0.46;
          // Opposite-phase bipedal swing: legFront (x≈45) & armFront (x≈42) share the near (left) side,
          // while legBack (x≈79) & armBack (x≈82) share the far (right) side — swing each arm
          // opposite its same-side leg with natural forward elbow flexion!
          legF = stride * legAmp;
          legB = -stride * legAmp;
          armF = armBias - stride * armAmp;
          armB = armBias + stride * armAmp;
          elbowF = -(baseBend + Math.max(0, stride) * 0.42);
          elbowB = -(baseBend + Math.max(0, -stride) * 0.42);
          headRot = stride * (isKangaroo ? 0.07 : 0.05);
          extraBodyTilt = stride * (isKangaroo ? 0.08 : isBear ? 0.07 : 0.06);
          tailRot = isKangaroo ? -stride * 0.24 : 0;
          hatBounce = -Math.abs(stride) * (isBear ? 2.8 : isKangaroo ? 2.6 : 2.0);
          break;
        }
        case 'shoot': {
          const targetArm = aimAngle - Math.PI * 0.5;
          legF = -0.28;
          legB = 0.34;
          armF = targetArm + 0.14;
          elbowF = -0.30;
          armB = targetArm + 0.32;
          elbowB = -0.28;
          headRot = aimAngle * 0.25 - 0.08;
          hatBounce = -2.0;
          break;
        }
        default: {
          const armIdleBias = isSloth ? -0.14 : isKangaroo ? 0.16 : 0.18;
          const elbowIdleBias = isKangaroo ? -1.04 : isSloth ? -0.44 : -0.60;
          armF = armIdleBias + idleBreath * (isKangaroo ? 0.09 : 0.08);
          armB = armIdleBias - 0.22 - idleBreath * 0.07;
          elbowF = elbowIdleBias - idleBreath * 0.06;
          elbowB = elbowIdleBias + 0.08 + idleBreath * 0.05;
          headRot = idleBreath * 0.048;
          tailRot = idleTailWave * (isKangaroo ? 0.12 : 0.14);
          break;
        }
      }

      // Bipedal aiming: smoothly articulate upper arm + forearm along aimAngle!
      if (canAimPosture && mode !== 'walk') {
        const targetArm = aimAngle - Math.PI * 0.5;
        const shoulderLag = mode === 'shoot' ? 0.14 : 0.24;
        armF = targetArm + shoulderLag;
        elbowF = -shoulderLag - (mode === 'shoot' ? 0.16 : 0.02);
        armB = targetArm + 0.38;
        elbowB = -0.32;
        headRot = aimAngle * 0.25 + idleBreath * 0.025;
      }

      if (hurtActive && grounded) {
        const wave = Math.sin(time * 0.05) * 0.24;
        headRot += Math.sin(time * 0.045) * 0.15;
        armF = -0.95 + wave;
        elbowF = -0.78;
        armB = -0.78 - wave;
        elbowB = -0.72;
        hatBounce -= 2.5;
      }

      if (this.legFront) this.legFront.rotation = legF;
      if (this.legBack) this.legBack.rotation = legB;
      if (this.armFrontGroup) {
        this.armFrontGroup.rotation = armF;
        this.armFrontGroup.y = this.armFrontBaseY + idleBreath * 1.1 + squashDropY;
        if (this.forearmFront) {
          this.forearmFront.rotation = elbowF;
          // Exact 2-segment forward kinematics for front paw world grip!
          const elbowX = this.armFrontGroup.x - Math.sin(armF) * this.armElbowOffset;
          const elbowY = this.armFrontGroup.y + Math.cos(armF) * this.armElbowOffset;
          const totalAng = armF + elbowF;
          this.aimHandLocal.x = elbowX - Math.sin(totalAng) * this.armHandOffset;
          this.aimHandLocal.y = elbowY + Math.cos(totalAng) * this.armHandOffset;
        } else if (this.armFront) {
          const armReach = (this.armFront.height * 0.5) * 0.72;
          this.aimHandLocal.x = this.armFrontGroup.x - Math.sin(armF) * armReach;
          this.aimHandLocal.y = this.armFrontGroup.y + Math.cos(armF) * armReach;
        }
      }
      if (this.armBackGroup) {
        this.armBackGroup.rotation = armB;
        this.armBackGroup.y = this.armBackBaseY + idleBreath * 1.1 + squashDropY;
        if (this.forearmBack) {
          this.forearmBack.rotation = elbowB;
        }
      }
      if (this.tailSprite) {
        this.tailSprite.rotation = tailRot;
        this.tailSprite.y = this.tailBaseY + squashDropY * 0.7;
      }
    } else {
      // QUADRUPED gait + SITTING WEAPON AIMING posture!
      const shouldSit = canAimPosture && mode !== 'walk';
      const targetSit = shouldSit ? 1 : 0;
      const sitBlendRate = shouldSit
        ? QUADRUPED_SIT_CONFIG.BLEND_IN_RATE
        : QUADRUPED_SIT_CONFIG.BLEND_OUT_RATE;
      this.sitBlend += (targetSit - this.sitBlend) * Math.min(1, dt * sitBlendRate);
      const sit = this.sitBlend;

      let bBack = 0, bFront = 0, fBack = 0, fFront = 0;
      const isWaddle = this.gait === 'waddle';
      const isScurry = this.gait === 'scurry';
      const isStride = this.gait === 'stride';

      switch (mode) {
        case 'tumble': {
          const s = Math.sin(tumblePhase * Math.PI);
          bBack = 1.15 + s * 0.25;
          bFront = -1.25 - s * 0.2;
          fBack = 1.2 - s * 0.25;
          fFront = -1.05 + s * 0.28;
          headRot = s * 0.2;
          tailRot = -0.55 + s * 0.35;
          hatBounce = -5.5;
          break;
        }
        case 'jump':
          bBack = 0.72;
          bFront = -0.68;
          fBack = 0.62;
          fFront = -0.78;
          headRot = -0.09;
          tailRot = -0.32;
          hatBounce = -3.5;
          break;
        case 'walk': {
          const freq = isScurry ? 1.45 : isWaddle ? 0.92 : isStride ? 0.85 : 1.05;
          const amp = isWaddle ? 0.36 : isScurry ? 0.52 : isStride ? 0.42 : 0.5;
          const stride = Math.sin(walkPhase * Math.PI * freq);
          bBack = -stride * amp;
          bFront = stride * amp;
          fBack = stride * (amp * 1.05);
          fFront = -stride * (amp * 1.05);
          headRot = stride * (isWaddle ? 0.035 : isStride ? 0.07 : 0.05);
          extraBodyTilt = isWaddle ? stride * 0.045 : 0;
          tailRot = -stride * 0.28;
          hatBounce = -Math.abs(stride) * (isWaddle ? 1.4 : 2.0);
          break;
        }
        case 'shoot':
          bBack = 0.24;
          bFront = -0.34;
          fBack = 0.18;
          fFront = -0.4;
          headRot = -0.11;
          hatBounce = -2.0;
          break;
        default:
          headRot = idleBreath * 0.045;
          tailRot = idleTailWave * 0.18;
          break;
      }

      // Blend smoothly into SITTING posture on hind legs while front legs hold & aim the weapon!
      if (sit > 0.005) {
        const sitTilt = QUADRUPED_SIT_CONFIG.TILT_RAD * sit;
        extraBodyTilt += sitTilt;

        // Tuck hind legs cleanly beneath the sitting rump so feet stay inside the stance footprint
        const sitHindB = QUADRUPED_SIT_CONFIG.HIND_BACK_ROT_RAD;
        const sitHindF = QUADRUPED_SIT_CONFIG.HIND_FRONT_ROT_RAD;
        bBack = bBack + (sitHindB - bBack) * sit;
        fBack = fBack + (sitHindF - fBack) * sit;

        // Gently lift tail upward while damping wag so it clears the terrain cleanly
        tailRot =
          tailRot * (1 - sit * QUADRUPED_SIT_CONFIG.TAIL_WAG_DAMP_FACTOR) +
          QUADRUPED_SIT_CONFIG.TAIL_LIFT_ROT_RAD * sit;

        // Lift BOTH front legs up to hold and aim the weapon toward `aimAngle`!
        const recoilAdj = mode === 'shoot' ? QUADRUPED_SIT_CONFIG.SHOOT_RECOIL_PAW_RAD : 0;
        const pawAimRot = aimAngle - Math.PI * 0.5 - sitTilt + recoilAdj;
        fFront = fFront + (pawAimRot - fFront) * sit;
        bFront =
          bFront +
          (pawAimRot + QUADRUPED_SIT_CONFIG.FRONT_PAW_SUPPORT_OFFSET_RAD - bFront) * sit;

        // Counter-tilt head forward so the sitting quadruped looks down the weapon sights!
        headRot +=
          (QUADRUPED_SIT_CONFIG.HEAD_COUNTER_TILT_RAD +
            aimAngle * QUADRUPED_SIT_CONFIG.HEAD_AIM_FOLLOW_SCALE) *
          sit;
      }

      if (hurtActive && grounded) {
        headRot += Math.sin(time * 0.045) * 0.14;
        hatBounce -= 2.5;
      }

      if (this.bBackLeg) this.bBackLeg.rotation = bBack;
      if (this.bFrontLeg) this.bFrontLeg.rotation = bFront;
      if (this.fBackLeg) this.fBackLeg.rotation = fBack;
      if (this.fFrontLeg) {
        this.fFrontLeg.rotation = fFront;
        // Exact lifted front-paw position in container-local coordinates!
        const pawReach = (this.fFrontLeg.height * 0.5) * 0.72;
        this.aimHandLocal.x = this.fFrontLeg.x - Math.sin(fFront) * pawReach;
        this.aimHandLocal.y = this.fFrontLeg.y + Math.cos(fFront) * pawReach;
      }
      if (this.tailSprite) {
        this.tailSprite.rotation = tailRot;
        this.tailSprite.y = this.tailBaseY + squashDropY * 0.7;
      }
    }

    // Apply upper-body idle breathing + shear-free torso squash while keeping legs & feet planted!
    if (this.bodySprite) {
      this.bodySprite.y = this.bodyBaseY + idleBreath * 1.1 + squashDropY;
      this.bodySprite.setScale(
        0.5 * (1 + idleBreath * 0.018) * bodySquashX,
        0.5 * (1 - idleBreath * 0.024) * bodySquashY
      );
    }
    if (this.outfitSprite) {
      this.outfitSprite.y = this.outfitBaseY + idleBreath * 1.1 + squashDropY;
      this.outfitSprite.setScale(
        this.outfitBaseScaleX * (1 + idleBreath * 0.018) * bodySquashX,
        this.outfitBaseScaleY * (1 - idleBreath * 0.024) * bodySquashY
      );
    }
    if (this.neckSprite) {
      this.neckSprite.y = this.neckBaseY + idleBreath * 1.3 + squashDropY;
    }
    for (let i = 0; i < this.backParts.length; i++) {
      this.backParts[i].y = this.backPartBaseYs[i] + squashDropY;
    }

    this.headGroup.y = this.headBaseY + idleBreath * 1.6 + squashDropY * 1.15;
    this.headGroup.rotation = headRot;
    if (this.capeSprite) {
      // Dynamic billowing cape lift when walking, jumping, or tumbling!
      const capeSway =
        mode === 'tumble'
          ? 0.42 + Math.sin(tumblePhase * Math.PI) * 0.2
          : mode === 'jump'
            ? 0.28
            : mode === 'walk'
              ? 0.14 + Math.sin(walkPhase * Math.PI) * 0.08
              : Math.sin(time * 0.0038 + x * 0.02) * 0.05;
      this.capeSprite.rotation = capeSway;
    }
    if (this.hatSprite) this.hatSprite.y = this.hatBaseY + hatBounce;
    if (this.headExtraSprite) this.headExtraSprite.y = this.headExtraBaseY + hatBounce;

    // 4. Position & orient the rig around its exact art-derived center of mass with
    //    strictly uniform magnitude scale (|scaleX| === |scaleY| === baseScale) so
    //    rotated child parts can NEVER shear into parallelograms!
    const effScaleY = this.baseScale;
    const effScaleX = this.baseScale * (facing < 0 ? -1 : 1);
    const centerY = grounded
      ? computeGroundedRigCenterY({
          y,
          pivotY: this.pivotY,
          footY: this.footY,
          sitFootY: this.sitFootY,
          effScaleY,
          groundAngle,
          sitBlend: this.sitBlend,
          terrainSitLift,
        })
      : y - this.visualCenterOffset;

    this.container.setPosition(x, centerY);
    this.container.setScale(effScaleX, effScaleY);
    this.container.setRotation(rot + extraBodyTilt * (facing < 0 ? -1 : 1));
  }

  /**
   * Temporarily restores neutral rest scales on the container, body, and outfit while
   * sampling world transforms so ragdoll parts and shattered debris never inherit
   * transient squash-and-stretch or idle-breathing distortion.
   */
  _withRestScaleForExport(fn) {
    const prevContSX = this.container.scaleX;
    const prevContSY = this.container.scaleY;
    const facingSign = prevContSX < 0 ? -1 : 1;
    const prevBodySX = this.bodySprite?.scaleX;
    const prevBodySY = this.bodySprite?.scaleY;
    const prevOutfitSX = this.outfitSprite?.scaleX;
    const prevOutfitSY = this.outfitSprite?.scaleY;

    this.container.setScale(this.baseScale * facingSign, this.baseScale);
    if (this.bodySprite) this.bodySprite.setScale(0.5, 0.5);
    if (this.outfitSprite) {
      this.outfitSprite.setScale(this.outfitBaseScaleX, this.outfitBaseScaleY);
    }

    try {
      return fn();
    } finally {
      this.container.setScale(prevContSX, prevContSY);
      if (this.bodySprite && prevBodySX !== undefined) {
        this.bodySprite.setScale(prevBodySX, prevBodySY);
      }
      if (this.outfitSprite && prevOutfitSX !== undefined) {
        this.outfitSprite.setScale(prevOutfitSX, prevOutfitSY);
      }
    }
  }

  /**
   * Exports every visible modular shape that composes this Scrap's body (head + XX-eye
   * hurt face, torso, limbs, tail, and equipped accessories) at its EXACT current
   * world-space center, rotation, scale, and art-measured radius for break-apart physics!
   */
  exportBreakApartPieces() {
    return this._withRestScaleForExport(() => {
      const pieces = [];
      const hurtFrames = modularAssets.getFrames(`mod_character_${this.species}_face_hurt`);
      // hurt_1 is the classic XX-eye defeated face; fall back to hurt_0 or current face
      const deadFaceKey =
        hurtFrames[1] || hurtFrames[0] || this.faceSprite?.texture?.key || null;

      const fo = this.rig.faceOffset || [0, 0];
      const faceScale = this.rig.faceScale ?? 1.0;

      const pushSprite = (sprite, kind, mass, zOrder, extra = null) => {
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

      let z = 0;
      for (const bp of this.backParts) pushSprite(bp, 'accessory', 0.72, z++);
      pushSprite(this.tailSprite, 'tail', 0.68, z++);
      pushSprite(this.armBack, 'limb', 0.55, z++);
      pushSprite(this.forearmBack, 'limb', 0.52, z++);
      pushSprite(this.legBack, 'limb', 0.90, z++);
      pushSprite(this.bBackLeg, 'limb', 0.88, z++);
      pushSprite(this.bFrontLeg, 'limb', 0.88, z++);
      pushSprite(this.bodySprite, 'body', 2.25, z++);
      pushSprite(this.legFront, 'limb', 0.92, z++);
      pushSprite(this.fBackLeg, 'limb', 0.90, z++);
      pushSprite(this.fFrontLeg, 'limb', 0.90, z++);
      pushSprite(this.outfitSprite, 'outfit', 0.82, z++);
      pushSprite(this.neckSprite, 'neckwear', 0.65, z++);
      pushSprite(this.headSprite, 'head', 1.85, z++, {
        overlayTexKey: deadFaceKey,
        overlayOffsetX: fo[0] * 2,
        overlayOffsetY: fo[1] * 2,
        overlayScale: faceScale,
      });
      pushSprite(this.headExtraSprite, 'extra', 0.55, z++);
      pushSprite(this.hatSprite, 'hat', 0.62, z++);
      pushSprite(this.armFront, 'limb', 0.58, z++);
      pushSprite(this.forearmFront, 'limb', 0.55, z++);

      return pieces;
    });
  }

  /**
   * Exports a species-accurate articulated ragdoll blueprint from the Scrap's EXACT
   * current world-space modular sprite transforms & anatomical joint pivots (neck,
   * shoulders, hips, tail base), preserving all clothing/accessories and flip state!
   */
  exportRagdollBlueprint() {
    return this._withRestScaleForExport(() => {
      const readSpriteWorld = (sprite) => {
        if (!sprite || !sprite.visible || !sprite.texture) return null;
        const texKey = sprite.texture.key;
        if (!texKey || texKey === '__MISSING') return null;

        const m = sprite.getWorldTransformMatrix();
        const tw = sprite.width || 32;
        const th = sprite.height || 32;
        const clx = (0.5 - (sprite.originX ?? 0.5)) * tw;
        const cly = (0.5 - (sprite.originY ?? 0.5)) * th;
        const center = m.transformPoint(clx, cly);
        const pivot = m.transformPoint(0, 0);

        const sx = Math.hypot(m.a, m.b);
        const sy = Math.hypot(m.c, m.d);
        const det = m.a * m.d - m.b * m.c;
        const flipped = det < 0;
        const rotation = flipped ? Math.atan2(-m.b, -m.a) : Math.atan2(m.b, m.a);
        const scaleX = flipped ? -sx : sx;
        const scaleY = sy;

        return {
          texKey,
          x: center.x,
          y: center.y,
          pivotX: pivot.x,
          pivotY: pivot.y,
          rotation,
          scaleX,
          scaleY,
          worldW: tw * sx,
          worldH: th * sy,
        };
      };

      const toLocalOverlay = (childWorld, parentWorld, kind, zOffset = 0, extra = null) => {
        if (!childWorld || !parentWorld) return null;
        const dx = childWorld.x - parentWorld.x;
        const dy = childWorld.y - parentWorld.y;
        const cosP = Math.cos(-parentWorld.rotation);
        const sinP = Math.sin(-parentWorld.rotation);
        return {
          kind,
          texKey: childWorld.texKey,
          localX: dx * cosP - dy * sinP,
          localY: dx * sinP + dy * cosP,
          localRot: childWorld.rotation - parentWorld.rotation,
          scaleX: childWorld.scaleX,
          scaleY: childWorld.scaleY,
          worldW: childWorld.worldW,
          worldH: childWorld.worldH,
          zOffset,
          ...(extra || {}),
        };
      };

      const bodyW = readSpriteWorld(this.bodySprite);
      if (!bodyW) return null;

      const parts = [];
      const joints = [];

      // Back-layer body attachments (cape, backpack, wings) rendered behind torso/legs
      const backOverlays = [];
      for (let i = 0; i < this.backParts.length; i++) {
        const bw = readSpriteWorld(this.backParts[i]);
        const ov = toLocalOverlay(bw, bodyW, 'accessory', -2 + i * 0.1);
        if (ov) backOverlays.push(ov);
      }

      // Front-layer body attachments (outfit, neckwear)
      const bodyOverlays = [];
      const outfitW = readSpriteWorld(this.outfitSprite);
      if (outfitW) {
        const ov = toLocalOverlay(outfitW, bodyW, 'outfit', 0.2);
        if (ov) bodyOverlays.push(ov);
      }
      const neckW = readSpriteWorld(this.neckSprite);
      if (neckW) {
        const ov = toLocalOverlay(neckW, bodyW, 'neckwear', 0.4);
        if (ov) bodyOverlays.push(ov);
      }

      // Root torso part
      parts.push({
        name: 'body',
        kind: 'body',
        mass: 2.4,
        zOrder: 6,
        ...bodyW,
        backOverlays,
        overlays: bodyOverlays,
      });

      // Helper for adding jointed articulated parts
      const addJointedPart = (
        name,
        sprite,
        kind,
        mass,
        zOrder,
        jointKind,
        anchorOverride = null,
        parentName = 'body'
      ) => {
        const pw = readSpriteWorld(sprite);
        if (!pw) return null;
        const partObj = {
          name,
          kind,
          mass,
          zOrder,
          ...pw,
          overlays: [],
        };
        parts.push(partObj);
        joints.push({
          bodyA: parentName,
          bodyB: name,
          kind: jointKind,
          worldAnchor: anchorOverride || { x: pw.pivotX, y: pw.pivotY },
        });
        return partObj;
      };

      // Tail jointed at its exact rear body anchor
      addJointedPart('tail', this.tailSprite, 'tail', 0.58, 1, 'tail');

      // Bipedal (with articulated elbows!) or Quadruped limbs jointed at their exact pivots
      if (this.locomotion === 'bipedal') {
        const ab = addJointedPart('armBack', this.armBack, 'limb', 0.48, 2, 'limb');
        if (this.forearmBack) {
          addJointedPart('forearmBack', this.forearmBack, 'limb', 0.42, 2.5, 'limb', null, ab ? 'armBack' : 'body');
        }
        addJointedPart('legBack', this.legBack, 'limb', 0.85, 3, 'limb');
        addJointedPart('legFront', this.legFront, 'limb', 0.88, 7, 'limb');
        const af = addJointedPart('armFront', this.armFront, 'limb', 0.50, 11, 'limb');
        if (this.forearmFront) {
          addJointedPart('forearmFront', this.forearmFront, 'limb', 0.44, 11.5, 'limb', null, af ? 'armFront' : 'body');
        }
      } else {
        addJointedPart('bBackLeg', this.bBackLeg, 'limb', 0.82, 2, 'limb');
        addJointedPart('bFrontLeg', this.bFrontLeg, 'limb', 0.82, 3, 'limb');
        addJointedPart('fBackLeg', this.fBackLeg, 'limb', 0.85, 7, 'limb');
        addJointedPart('fFrontLeg', this.fFrontLeg, 'limb', 0.85, 8, 'limb');
      }

      // Head jointed at the exact neck anchor (with animated face + hat + head extra attached!)
      const headW = readSpriteWorld(this.headSprite);
      if (headW) {
        const cm = this.container.getWorldTransformMatrix();
        const na = this.rig.anchors?.neck;
        let neckAnchorPt;
        if (na) {
          neckAnchorPt = cm.transformPoint(na[0] - this.pivotX, na[1] - this.pivotY);
        } else {
          neckAnchorPt = {
            x: headW.x * 0.58 + bodyW.x * 0.42,
            y: headW.y * 0.58 + bodyW.y * 0.42,
          };
        }

        const headPart = addJointedPart('head', this.headSprite, 'head', 1.55, 9, 'neck', {
          x: neckAnchorPt.x,
          y: neckAnchorPt.y,
        });

        if (headPart) {
          const faceW = readSpriteWorld(this.faceSprite);
          if (faceW) {
            const ov = toLocalOverlay(faceW, headW, 'face', 0.2, { isFace: true });
            if (ov) headPart.overlays.push(ov);
          }
          const extraW = readSpriteWorld(this.headExtraSprite);
          if (extraW) {
            const ov = toLocalOverlay(extraW, headW, 'extra', 0.35);
            if (ov) headPart.overlays.push(ov);
          }
          const hatW = readSpriteWorld(this.hatSprite);
          if (hatW) {
            const ov = toLocalOverlay(hatW, headW, 'hat', 0.5);
            if (ov) headPart.overlays.push(ov);
          }
        }
      }

      return {
        species: this.species,
        locomotion: this.locomotion,
        parts,
        joints,
      };
    });
  }

  setVisible(v) {
    this.container.setVisible(v);
  }

  destroy() {
    this.container.destroy(true);
  }
}
