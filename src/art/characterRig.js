'use strict';

import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';
import { getDefaultAccessories } from './accessories.js';
import { makeCanvasTexture } from './paperPrimitives.js';
import {
  TEAMS,
  CHARACTER_HULL_CONFIG,
  QUADRUPED_SIT_CONFIG,
  computeGroundedRigCenterY,
} from '../game/constants.js';

/**
 * Ensures the shared soft paper-lift diorama shadow texture exists once per scene.
 * Rendered directly behind every Scrap rig so silhouettes float cleanly off matching terrain.
 */
function ensurePaperLiftShadowTexture(scene) {
  const key = 'char_paper_lift_shadow';
  if (scene.textures.exists(key)) return key;
  makeCanvasTexture(scene, key, 128, 128, (ctx) => {
    const grad = ctx.createRadialGradient(64, 66, 14, 64, 66, 56);
    grad.addColorStop(0, 'rgba(34, 20, 12, 0.34)');
    grad.addColorStop(0.58, 'rgba(34, 20, 12, 0.16)');
    grad.addColorStop(1, 'rgba(34, 20, 12, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  });
  return key;
}

/**
 * Ensures a small stitched felt team-badge texture exists once per team color so team
 * ownership reads directly on every Scrap silhouette (even without accessories equipped).
 */
function ensureTeamCraftPatchTexture(scene, teamId) {
  const key = `char_team_patch_${teamId}`;
  if (scene.textures.exists(key)) return key;
  const team = TEAMS[teamId] || TEAMS.teamA;
  makeCanvasTexture(scene, key, 28, 28, (ctx) => {
    // Soft paper drop shadow
    ctx.save();
    ctx.translate(1.5, 2.0);
    ctx.fillStyle = 'rgba(34, 20, 12, 0.28)';
    ctx.beginPath();
    ctx.moveTo(14, 3);
    ctx.lineTo(24, 13);
    ctx.lineTo(14, 23);
    ctx.lineTo(4, 13);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Sewn felt diamond patch with studio top-left highlight
    const g = ctx.createLinearGradient(5, 4, 23, 22);
    g.addColorStop(0, team.color);
    g.addColorStop(1, team.colorDark || team.color);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(14, 3);
    ctx.lineTo(24, 13);
    ctx.lineTo(14, 23);
    ctx.lineTo(4, 13);
    ctx.closePath();
    ctx.fill();

    // Crisp cream cut-paper highlight rim + hand-sewn dotted craft border
    ctx.strokeStyle = 'rgba(255, 249, 236, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([2.4, 2.0]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(14, 6.2);
    ctx.lineTo(20.8, 13);
    ctx.lineTo(14, 19.8);
    ctx.lineTo(7.2, 13);
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);

    // Center cream cross-stitch button accent
    ctx.fillStyle = '#FFF7E8';
    ctx.beginPath();
    ctx.arc(14, 13, 2.1, 0, Math.PI * 2);
    ctx.fill();
  });
  return key;
}

/**
 * Ensures the diegetic low-HP craft masking-tape X bandage texture exists once per scene.
 * Displayed automatically on a Scrap's torso whenever HP drops to <= 40%.
 */
function ensureMaskingTapeWearTexture(scene) {
  const key = 'char_wear_tape';
  if (scene.textures.exists(key)) return key;
  makeCanvasTexture(scene, key, 34, 34, (ctx) => {
    const drawStrip = (angle) => {
      ctx.save();
      ctx.translate(17, 17);
      ctx.rotate(angle);
      // Soft paper-lift shadow
      ctx.fillStyle = 'rgba(38, 22, 12, 0.22)';
      ctx.fillRect(-12, -2.5, 25, 7);
      // Translucent warm masking tape strip with notched torn ends
      ctx.beginPath();
      ctx.moveTo(-13, -3.6);
      ctx.lineTo(13, -3.6);
      ctx.lineTo(11.5, -1.2);
      ctx.lineTo(13.2, 1.2);
      ctx.lineTo(12, 3.6);
      ctx.lineTo(-12, 3.6);
      ctx.lineTo(-13.2, 1.0);
      ctx.lineTo(-11.5, -1.2);
      ctx.closePath();
      ctx.fillStyle = 'rgba(248, 238, 212, 0.90)';
      ctx.fill();
      // Subtle warm highlight filament
      ctx.fillStyle = 'rgba(255, 253, 246, 0.55)';
      ctx.fillRect(-10, -2.8, 20, 1.4);
      ctx.restore();
    };
    drawStrip(0.68);
    drawStrip(-0.68);
    // Tiny cute coral craft cross-stitch dot at the center
    ctx.fillStyle = 'rgba(214, 90, 71, 0.65)';
    ctx.beginPath();
    ctx.arc(17, 17, 1.8, 0, Math.PI * 2);
    ctx.fill();
  });
  return key;
}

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
    this.allSprites = []; // Tracked for crisp full-silhouette white hit flash & live scene lighting!
    this.hitFlashTimer = 0;
    this.flinchTimer = 0;
    this._isFlashingWhite = false;
    this._sceneTint = 0xffffff;
    this._lowHpWearVisible = false;

    // 0. Subtle diorama paper-lift backdrop shadow (separates Scrap cleanly from terrain behind it)
    const shadowKey = ensurePaperLiftShadowTexture(scene);
    this.liftShadow = scene.add
      .image(4.5, 6.5, shadowKey)
      .setOrigin(0.5, 0.5)
      .setScale(this.locomotion === 'bipedal' ? 0.92 : 1.02, this.locomotion === 'bipedal' ? 1.06 : 0.84)
      .setAlpha(0.68);
    this.container.add(this.liftShadow);

    const makePart = (texKey, lx, ly, ox = 0.5, oy = 0.5) => {
      if (!texKey || !scene.textures.exists(texKey)) return null;
      const img = scene.add.image(lx - this.pivotX, ly - this.pivotY, texKey).setOrigin(ox, oy).setScale(0.5);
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

    const makeBipedArm = (side) => {
      const cap = side === 'back' ? 'Back' : 'Front';
      const anchor = this.rig.arms?.[side];
      if (!this.spec.parts[`arm${cap}`] || !anchor) return null;
      const group = scene.add.container(anchor[0] - this.pivotX, anchor[1] - this.pivotY);
      const upperKey = `mod_character_${species}_arm${cap}`;
      const foreKey = `mod_character_${species}_forearm${cap}`;
      const upper = scene.textures.exists(upperKey)
        ? scene.add.image(0, 0, upperKey).setOrigin(0.5, 0.22).setScale(0.5)
        : null;
      if (upper) {
        this.allSprites.push(upper);
        group.add(upper);
      }
      const forearm =
        this.spec.parts[`forearm${cap}`] && scene.textures.exists(foreKey)
          ? scene.add.image(0, this.armElbowOffset, foreKey).setOrigin(0.5, 0.19).setScale(0.5)
          : null;
      if (forearm) {
        this.allSprites.push(forearm);
        group.add(forearm);
      }
      this.container.add(group);
      return { group, upper, forearm };
    };

    const backAnchor = this.rig.anchors.back;
    const neckAnchor = this.rig.anchors.neck;

    // 1. Back accessories (Cape, Backpack, Wings)
    this.backParts = [];
    this.backPartBaseYs = [];
    this.capeSprite = null;
    for (const [cond, slot, id, lx, ly, ox, oy, fps] of [
      [this.acc.neckwear === 'cape', 'neckwear', 'cape', neckAnchor[0] - 4, neckAnchor[1] - 1, 0.84, 0.21, 4.5],
      [this.acc.extra === 'backpack', 'extra', 'backpack', backAnchor[0] - 4, backAnchor[1], 0.5, 0.5, 0],
      [this.acc.extra === 'wings', 'extra', 'wings', backAnchor[0] - 6, backAnchor[1] - 6, 0.78, 0.65, 5.5],
    ]) {
      if (!cond) continue;
      const built = addAnimatedAcc(slot, id, lx, ly, ox, oy, fps);
      if (built) {
        if (id === 'cape') this.capeSprite = built.img;
        this.container.add(built.img);
        this.backParts.push(built.img);
        this.backPartBaseYs.push(built.img.y);
      }
    }

    // 2. Tail
    this.tailSprite = null;
    this.tailBaseY = 0;
    if (this.spec.parts.tail && this.rig.tailPos) {
      const [tox, toy] = this.rig.tailOrigin || [0.85, 0.82];
      this.tailSprite = makePart(`mod_character_${species}_tail`, this.rig.tailPos[0], this.rig.tailPos[1], tox, toy);
      if (this.tailSprite) {
        this.tailBaseY = this.tailSprite.y;
        this.container.add(this.tailSprite);
      }
    }

    // 3. Limbs + Body (BIPEDAL vs QUADRUPED layering)
    this.armBackGroup = this.armBack = this.forearmBack = null;
    this.armFrontGroup = this.armFront = this.forearmFront = null;
    this.armElbowOffset = this.rig.arms?.elbowOffset ?? 14;
    this.armHandOffset = this.rig.arms?.handOffset ?? 16;
    this.legBack = this.legFront = this.bBackLeg = this.bFrontLeg = this.fBackLeg = this.fFrontLeg = null;

    const addPart = (key, pos, ox = 0.5, oy = 0.14) => {
      const img = makePart(key, pos[0], pos[1], ox, oy);
      if (img) this.container.add(img);
      return img;
    };

    if (this.locomotion === 'bipedal') {
      const backArm = makeBipedArm('back');
      if (backArm) ({ group: this.armBackGroup, upper: this.armBack, forearm: this.forearmBack } = backArm);
      this.legBack = addPart(`mod_character_${species}_legBack`, this.rig.legs.back);
      this.bodySprite = addPart(`mod_character_${species}_body`, this.rig.bodyPos, 0.5, 0.5);
      this.bodyBaseY = this.bodySprite ? this.bodySprite.y : 0;
      this.legFront = addPart(`mod_character_${species}_legFront`, this.rig.legs.front);
    } else {
      const lbKey = `mod_character_${species}_legBack`;
      const lfKey = `mod_character_${species}_legFront`;
      this.bBackLeg = addPart(lbKey, this.rig.legs.bBack);
      this.bFrontLeg = addPart(lbKey, this.rig.legs.bFront);
      this.bodySprite = addPart(`mod_character_${species}_body`, this.rig.bodyPos, 0.5, 0.5);
      this.bodyBaseY = this.bodySprite ? this.bodySprite.y : 0;
      this.fBackLeg = addPart(lfKey, this.rig.legs.fBack);
      this.fFrontLeg = addPart(lfKey, this.rig.legs.fFront);
    }

    // 3b. Torso Fashion Outfit (species-tailored 1:1 on bodyPos, fallback to legacy generic bank)
    this.outfitSprite = null;
    this.outfitBaseY = 0;
    this.outfitBaseScaleX = 0.5;
    this.outfitBaseScaleY = 0.5;
    if (this.acc.outfit && this.acc.outfit !== 'none') {
      const speciesFrames = modularAssets.getFrames(`mod_acc_outfit_${species}_${this.acc.outfit}_${teamId}`);
      if (speciesFrames.length) {
        this.outfitSprite = addPart(speciesFrames[0], this.rig.bodyPos, 0.5, 0.5);
        this.outfitBaseY = this.outfitSprite ? this.outfitSprite.y : 0;
      } else {
        const oa = this.rig.anchors.outfit || this.rig.bodyPos;
        const outfit = addAnimatedAcc('outfit', this.acc.outfit, oa[0], oa[1], 0.5, 0.5, 0);
        if (outfit) {
          this.outfitBaseScaleX = this.locomotion === 'bipedal' ? 0.64 : 0.56;
          this.outfitBaseScaleY = this.locomotion === 'bipedal' ? 0.48 : 0.44;
          outfit.img.setScale(this.outfitBaseScaleX, this.outfitBaseScaleY);
          this.outfitSprite = outfit.img;
          this.outfitBaseY = outfit.img.y;
          this.container.add(this.outfitSprite);
        }
      }
    }

    // 4. Neckwear (or built-in sewn team craft patch when no team-colored outfit/neckwear is worn)
    this.neckSprite = null;
    this.neckBaseY = 0;
    const hasOutfit = !!(this.acc.outfit && this.acc.outfit !== 'none');
    const hasNeckwear = !!(this.acc.neckwear && this.acc.neckwear !== 'none');
    if (hasNeckwear) {
      const neckItem = this.acc.neckwear === 'cape' ? 'cape_collar' : this.acc.neckwear;
      const neck = addAnimatedAcc('neckwear', neckItem, neckAnchor[0], neckAnchor[1], 0.56, 0.36, neckItem === 'knit_scarf' ? 3.5 : 0);
      if (neck) {
        this.neckSprite = neck.img;
        this.neckBaseY = neck.img.y;
        this.container.add(this.neckSprite);
      }
    } else if (!hasOutfit) {
      const patchKey = ensureTeamCraftPatchTexture(scene, teamId);
      const px = this.rig.bodyPos[0] + (this.locomotion === 'bipedal' ? 5 : 9) - this.pivotX;
      const py = this.rig.bodyPos[1] - (this.locomotion === 'bipedal' ? 6 : 2) - this.pivotY;
      const patchImg = scene.add.image(px, py, patchKey).setOrigin(0.5, 0.5).setScale(0.68);
      this.allSprites.push(patchImg);
      this.neckSprite = patchImg;
      this.neckBaseY = patchImg.y;
      this.container.add(patchImg);
    }

    // 4b. Diegetic low-HP masking-tape X bandage (shown automatically when HP <= 40%)
    const wearKey = ensureMaskingTapeWearTexture(scene);
    const wx = this.rig.bodyPos[0] - (this.locomotion === 'bipedal' ? 4 : 6) - this.pivotX;
    const wy = this.rig.bodyPos[1] + (this.locomotion === 'bipedal' ? 2 : 0) - this.pivotY;
    this.wearTapeSprite = scene.add
      .image(wx, wy, wearKey)
      .setOrigin(0.5, 0.5)
      .setScale(0.66)
      .setVisible(false);
    this.wearTapeBaseY = wy;
    this.allSprites.push(this.wearTapeSprite);
    this.container.add(this.wearTapeSprite);

    // 5. Articulated Head Sub-Container
    const hp = this.rig.headPos;
    this.headBaseX = hp[0] - this.pivotX;
    this.headBaseY = hp[1] + (this.rig.headLift || -5) - this.pivotY;
    this.headGroup = scene.add.container(this.headBaseX, this.headBaseY).setScale(this.rig.headScale || 1.28);
    this.container.add(this.headGroup);

    const addHeadChild = (texKey, x, y, ox = 0.5, oy = 0.5, scale = 0.5) => {
      if (!texKey || !scene.textures.exists(texKey)) return null;
      const img = scene.add.image(x, y, texKey).setOrigin(ox, oy).setScale(scale);
      this.allSprites.push(img);
      this.headGroup.add(img);
      return img;
    };

    this.headSprite = addHeadChild(`mod_character_${species}_head`, 0, 0);

    const idleFaceBank = `mod_character_${species}_face_idle`;
    const idleFrames = modularAssets.getFrames(idleFaceBank);
    const fo = this.rig.faceOffset || [4, 2];
    this.faceSprite = scene.add.image(fo[0], fo[1], idleFrames[0]).setOrigin(0.5, 0.5).setScale(0.5 * (this.rig.faceScale ?? 1.0));
    this.allSprites.push(this.faceSprite);
    this.headGroup.add(this.faceSprite);
    this.faceAnimator = new ModularFrameAnimator(this.faceSprite, idleFrames, 0.7, true);
    this.faceAnimator.bankId = idleFaceBank;
    this.currentFaceState = 'idle';
    this.blinkTimer = 2.0 + Math.random() * 2.5;

    // Head-top Extras (bandaid, flower) & Hat
    const ha = this.rig.anchors.hat;
    this.headExtraSprite = null;
    this.headExtraBaseY = 0;
    const headExtraSpec = this.acc.extra === 'bandaid' ? [-6, 9] : this.acc.extra === 'flower' ? [-10, 2] : null;
    if (headExtraSpec) {
      const frames = modularAssets.getFrames(`mod_acc_extra_${this.acc.extra}_${teamId}`);
      if (frames.length) {
        this.headExtraBaseY = ha[1] + headExtraSpec[1];
        this.headExtraSprite = addHeadChild(frames[0], ha[0] + headExtraSpec[0], this.headExtraBaseY);
      }
    }

    this.hatSprite = null;
    this.hatBaseY = ha[1] + 2;
    if (this.acc.hat && this.acc.hat !== 'none') {
      const hatBank = `mod_acc_hat_${this.acc.hat}_${teamId}`;
      const frames = modularAssets.getFrames(hatBank);
      if (frames.length) {
        this.hatSprite = addHeadChild(frames[0], ha[0], this.hatBaseY, 0.5, 0.86);
        if (this.hatSprite && frames.length > 1) {
          const hatAnim = new ModularFrameAnimator(this.hatSprite, frames, 12, true);
          hatAnim.bankId = hatBank;
          this.animators.push(hatAnim);
        }
      }
    }

    // 6. Bipedal front arm over torso
    this.armBackBaseY = this.armBackGroup ? this.armBackGroup.y : 0;
    this.armFrontBaseY = 0;
    if (this.locomotion === 'bipedal') {
      const frontArm = makeBipedArm('front');
      if (frontArm) {
        ({ group: this.armFrontGroup, upper: this.armFront, forearm: this.forearmFront } = frontArm);
        this.armFrontBaseY = this.armFrontGroup.y;
      }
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

  /**
   * Triggers a brief reactive flinch (shock face + subtle head duck) when a nearby blast goes off.
   */
  triggerFlinch(duration = 0.42) {
    this.flinchTimer = Math.max(this.flinchTimer, duration);
  }

  /**
   * Updates diegetic low-HP craft wear (shows torn masking-tape X bandage when HP <= 40%).
   */
  setHealthRatio(hpRatio) {
    const show = Number.isFinite(hpRatio) && hpRatio > 0 && hpRatio <= 0.4;
    if (this._lowHpWearVisible === show) return;
    this._lowHpWearVisible = show;
    if (this.wearTapeSprite) this.wearTapeSprite.setVisible(show);
  }

  /**
   * Applies live time-of-day & nearby-lamp scene lighting tint to all Scrap parts
   * (dirty-checked; seamlessly paused while a crisp white damage flash is active).
   */
  setSceneTint(tintHex) {
    const next = tintHex ?? 0xffffff;
    if (this._sceneTint === next) return;
    this._sceneTint = next;
    if (this._isFlashingWhite) return;
    const multMode = Phaser.TintModes ? Phaser.TintModes.MULTIPLY : 0;
    for (const sp of this.allSprites) {
      if (!sp || !sp.scene) continue;
      if (next === 0xffffff) {
        if (typeof sp.clearTint === 'function') sp.clearTint();
      } else if (typeof sp.setTint === 'function') {
        sp.setTint(next);
      }
      if (typeof sp.setTintMode === 'function') sp.setTintMode(multMode);
    }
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
        if (this._sceneTint === 0xffffff) {
          if (typeof sp.clearTint === 'function') sp.clearTint();
        } else if (typeof sp.setTint === 'function') {
          sp.setTint(this._sceneTint);
        }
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
    // 0. White damage flash & nearby-blast flinch decay
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        this.hitFlashTimer = 0;
        this._applyWhiteFlash(false);
      }
    }
    if (this.flinchTimer > 0) {
      this.flinchTimer = Math.max(0, this.flinchTimer - dt);
    }

    // 1. Face animation state priority: HURT > SHOOT > SHOCK/FLINCH > IDLE (with periodic blink)
    if (hurtActive) {
      this.setFaceState('hurt');
      this.faceAnimator.update(dt);
    } else if (mode === 'shoot') {
      this.setFaceState('shoot');
      this.faceAnimator.update(dt);
    } else if (mode === 'tumble' || mode === 'jump' || this.flinchTimer > 0) {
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
    if (this.wearTapeSprite) {
      this.wearTapeSprite.y = this.wearTapeBaseY + idleBreath * 1.1 + squashDropY;
    }
    for (let i = 0; i < this.backParts.length; i++) {
      this.backParts[i].y = this.backPartBaseYs[i] + squashDropY;
    }

    const flinchDuck = this.flinchTimer > 0 ? Math.min(1, this.flinchTimer / 0.25) * 2.8 : 0;
    const aimGlance = canAimPosture ? Math.max(-0.14, Math.min(0.14, aimAngle * 0.16)) : 0;
    this.headGroup.y = this.headBaseY + idleBreath * 1.6 + squashDropY * 1.15 + flinchDuck;
    this.headGroup.rotation = headRot + aimGlance + (this.flinchTimer > 0 ? -0.1 : 0);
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

  _readSpriteWorld(sprite) {
    if (!sprite || !sprite.visible || !sprite.texture) return null;
    const texKey = sprite.texture.key;
    if (!texKey || texKey === '__MISSING') return null;
    const m = sprite.getWorldTransformMatrix();
    const tw = sprite.width || 32;
    const th = sprite.height || 32;
    const center = m.transformPoint((0.5 - (sprite.originX ?? 0.5)) * tw, (0.5 - (sprite.originY ?? 0.5)) * th);
    const pivot = m.transformPoint(0, 0);
    const sx = Math.hypot(m.a, m.b);
    const sy = Math.hypot(m.c, m.d);
    const flipped = m.a * m.d - m.b * m.c < 0;
    return {
      texKey, x: center.x, y: center.y, pivotX: pivot.x, pivotY: pivot.y,
      rotation: flipped ? Math.atan2(-m.b, -m.a) : Math.atan2(m.b, m.a),
      scaleX: flipped ? -sx : sx, scaleY: sy, worldW: tw * sx, worldH: th * sy,
    };
  }

  exportBreakApartPieces() {
    return this._withRestScaleForExport(() => {
      const pieces = [];
      const hurtFrames = modularAssets.getFrames(`mod_character_${this.species}_face_hurt`);
      const deadFaceKey = hurtFrames[1] || hurtFrames[0] || this.faceSprite?.texture?.key || null;
      const fo = this.rig.faceOffset || [0, 0];
      const pushSprite = (sprite, kind, mass, zOrder, extra = null) => {
        const w = this._readSpriteWorld(sprite);
        if (!w) return;
        pieces.push({
          kind, ...w, radius: Math.max(4.8, Math.min(15.5, (w.worldW + w.worldH) * 0.21)), mass, zOrder, ...(extra || {}),
        });
      };

      let z = 0;
      for (const bp of this.backParts) pushSprite(bp, 'accessory', 0.72, z++);
      for (const [sp, kind, mass, extra] of [
        [this.tailSprite, 'tail', 0.68],
        [this.armBack, 'limb', 0.55], [this.forearmBack, 'limb', 0.52],
        [this.legBack, 'limb', 0.90], [this.bBackLeg, 'limb', 0.88], [this.bFrontLeg, 'limb', 0.88],
        [this.bodySprite, 'body', 2.25],
        [this.legFront, 'limb', 0.92], [this.fBackLeg, 'limb', 0.90], [this.fFrontLeg, 'limb', 0.90],
        [this.outfitSprite, 'outfit', 0.82], [this.neckSprite, 'neckwear', 0.65],
        [this.headSprite, 'head', 1.85, { overlayTexKey: deadFaceKey, overlayOffsetX: fo[0] * 2, overlayOffsetY: fo[1] * 2, overlayScale: this.rig.faceScale ?? 1.0 }],
        [this.headExtraSprite, 'extra', 0.55], [this.hatSprite, 'hat', 0.62],
        [this.armFront, 'limb', 0.58], [this.forearmFront, 'limb', 0.55],
      ]) {
        pushSprite(sp, kind, mass, z++, extra);
      }
      return pieces;
    });
  }

  exportRagdollBlueprint() {
    return this._withRestScaleForExport(() => {
      const toLocalOverlay = (childW, parentW, kind, zOffset = 0, extra = null) => {
        if (!childW || !parentW) return null;
        const dx = childW.x - parentW.x;
        const dy = childW.y - parentW.y;
        const cosP = Math.cos(-parentW.rotation);
        const sinP = Math.sin(-parentW.rotation);
        return {
          kind, texKey: childW.texKey, localX: dx * cosP - dy * sinP, localY: dx * sinP + dy * cosP,
          localRot: childW.rotation - parentW.rotation, scaleX: childW.scaleX, scaleY: childW.scaleY,
          worldW: childW.worldW, worldH: childW.worldH, zOffset, ...(extra || {}),
        };
      };

      const bodyW = this._readSpriteWorld(this.bodySprite);
      if (!bodyW) return null;

      const parts = [];
      const joints = [];
      const backOverlays = this.backParts
        .map((bp, i) => toLocalOverlay(this._readSpriteWorld(bp), bodyW, 'accessory', -2 + i * 0.1))
        .filter(Boolean);
      const bodyOverlays = [
        toLocalOverlay(this._readSpriteWorld(this.outfitSprite), bodyW, 'outfit', 0.2),
        toLocalOverlay(this._readSpriteWorld(this.neckSprite), bodyW, 'neckwear', 0.4),
      ].filter(Boolean);

      parts.push({ name: 'body', kind: 'body', mass: 2.4, zOrder: 6, ...bodyW, backOverlays, overlays: bodyOverlays });

      const addJointedPart = (name, sprite, kind, mass, zOrder, jointKind, anchorOverride = null, parentName = 'body') => {
        const pw = this._readSpriteWorld(sprite);
        if (!pw) return null;
        const partObj = { name, kind, mass, zOrder, ...pw, overlays: [] };
        parts.push(partObj);
        joints.push({ bodyA: parentName, bodyB: name, kind: jointKind, worldAnchor: anchorOverride || { x: pw.pivotX, y: pw.pivotY } });
        return partObj;
      };

      addJointedPart('tail', this.tailSprite, 'tail', 0.58, 1, 'tail');
      if (this.locomotion === 'bipedal') {
        const ab = addJointedPart('armBack', this.armBack, 'limb', 0.48, 2, 'limb');
        if (this.forearmBack) addJointedPart('forearmBack', this.forearmBack, 'limb', 0.42, 2.5, 'limb', null, ab ? 'armBack' : 'body');
        addJointedPart('legBack', this.legBack, 'limb', 0.85, 3, 'limb');
        addJointedPart('legFront', this.legFront, 'limb', 0.88, 7, 'limb');
        const af = addJointedPart('armFront', this.armFront, 'limb', 0.50, 11, 'limb');
        if (this.forearmFront) addJointedPart('forearmFront', this.forearmFront, 'limb', 0.44, 11.5, 'limb', null, af ? 'armFront' : 'body');
      } else {
        for (const [name, sp, mass, z] of [
          ['bBackLeg', this.bBackLeg, 0.82, 2], ['bFrontLeg', this.bFrontLeg, 0.82, 3],
          ['fBackLeg', this.fBackLeg, 0.85, 7], ['fFrontLeg', this.fFrontLeg, 0.85, 8],
        ]) {
          addJointedPart(name, sp, 'limb', mass, z, 'limb');
        }
      }

      const headW = this._readSpriteWorld(this.headSprite);
      if (headW) {
        const na = this.rig.anchors?.neck;
        const neckAnchorPt = na
          ? this.container.getWorldTransformMatrix().transformPoint(na[0] - this.pivotX, na[1] - this.pivotY)
          : { x: headW.x * 0.58 + bodyW.x * 0.42, y: headW.y * 0.58 + bodyW.y * 0.42 };
        const headPart = addJointedPart('head', this.headSprite, 'head', 1.55, 9, 'neck', { x: neckAnchorPt.x, y: neckAnchorPt.y });
        if (headPart) {
          for (const [sp, kind, zo, extra] of [
            [this.faceSprite, 'face', 0.2, { isFace: true }],
            [this.headExtraSprite, 'extra', 0.35],
            [this.hatSprite, 'hat', 0.5],
          ]) {
            const ov = toLocalOverlay(this._readSpriteWorld(sp), headW, kind, zo, extra);
            if (ov) headPart.overlays.push(ov);
          }
        }
      }

      return { species: this.species, locomotion: this.locomotion, parts, joints };
    });
  }

  setVisible(v) {
    this.container.setVisible(v);
  }

  destroy() {
    this.container.destroy(true);
  }
}
