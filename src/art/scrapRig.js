import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';
import { getDefaultAccessories } from './accessories.js';

/**
 * Modular multi-component Paper-Cutout Scrap Rig.
 * Supports distinct species proportions and TWO locomotion models:
 *  - BIPEDAL (Orangutan, Sloth, Bear): upright body + articulated legs + opposing swinging arms!
 *  - QUADRUPED (Capybara, Giraffe, Dog, Cat, Zebra, Armadillo, Fox): 4 articulated legs + species gait!
 *
 * Also drives:
 *  - Multi-frame animated faces (idle blink, shoot, shock, 3-frame hurt)
 *  - Multi-frame animated accessories (propeller cap, fluttering scarf/cape, flapping wings)
 *  - Crisp white hit-flash on damage (2-3 frames using Phaser 4 TintModes.FILL)
 *  - Exact art-asset-derived collision hull exported to Scrap physics!
 */
export class ScrapRig {
  constructor(scene, { species, teamId, accessories, baseScale = null }) {
    this.scene = scene;
    this.species = species;
    this.teamId = teamId;
    this.acc = { ...getDefaultAccessories(species), ...(accessories || {}) };
    this.spec = modularAssets.getScrapSpec(species);
    this.rig = this.spec.rig;
    this.locomotion = this.spec.locomotion || 'quadruped';
    this.gait = this.spec.gait || 'trot';
    this.baseScale = baseScale || this.spec.rigScale || 0.46;

    // Exact art-asset-derived bounding hull & center-of-mass pivot!
    this.artHull = modularAssets.getScrapCollision(species);
    this.pivotX = this.artHull ? this.artHull.pivotX : 64;
    this.pivotY = this.artHull ? this.artHull.pivotY : 68;
    this.footY = this.artHull ? this.artHull.footY : 114;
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
    this.capeSprite = null;
    if (this.acc.neckwear === 'cape') {
      // Anchor the flowing cape directly at the Scrap's neck collar point (72/86 ≈ 0.84, 14/66 ≈ 0.21)!
      const cape = addAnimatedAcc('neckwear', 'cape', neckAnchor[0] - 4, neckAnchor[1] - 1, 0.84, 0.21, 4.5);
      if (cape) {
        this.capeSprite = cape.img;
        this.container.add(cape.img);
        this.backParts.push(cape.img);
      }
    }
    if (this.acc.extra === 'backpack') {
      const pack = addAnimatedAcc('extra', 'backpack', backAnchor[0] - 4, backAnchor[1], 0.5, 0.5, 0);
      if (pack) {
        this.container.add(pack.img);
        this.backParts.push(pack.img);
      }
    }
    if (this.acc.extra === 'wings') {
      const wings = addAnimatedAcc('extra', 'wings', backAnchor[0] - 6, backAnchor[1] - 6, 0.78, 0.65, 5.5);
      if (wings) {
        this.container.add(wings.img);
        this.backParts.push(wings.img);
      }
    }

    // 2. Tail
    this.tailSprite = null;
    if (this.spec.parts.tail && this.rig.tailPos) {
      const tKey = `mod_scrap_${species}_tail`;
      this.tailSprite = makePart(tKey, this.rig.tailPos[0], this.rig.tailPos[1], 0.85, 0.82);
      if (this.tailSprite) this.container.add(this.tailSprite);
    }

    // 3. Limbs + Body (separate layering for BIPEDAL vs QUADRUPED!)
    this.armBack = null;
    this.armFront = null;
    this.legBack = null;
    this.legFront = null;
    this.bBackLeg = null;
    this.bFrontLeg = null;
    this.fBackLeg = null;
    this.fFrontLeg = null;

    if (this.locomotion === 'bipedal') {
      // Back arm behind torso
      if (this.spec.parts.armBack && this.rig.arms?.back) {
        this.armBack = makePart(
          `mod_scrap_${species}_armBack`,
          this.rig.arms.back[0],
          this.rig.arms.back[1],
          0.5,
          0.12
        );
        if (this.armBack) this.container.add(this.armBack);
      }
      // Back leg
      this.legBack = makePart(
        `mod_scrap_${species}_legBack`,
        this.rig.legs.back[0],
        this.rig.legs.back[1],
        0.5,
        0.14
      );
      if (this.legBack) this.container.add(this.legBack);

      // Torso body
      this.bodySprite = makePart(
        `mod_scrap_${species}_body`,
        this.rig.bodyPos[0],
        this.rig.bodyPos[1],
        0.5,
        0.5
      );
      if (this.bodySprite) this.container.add(this.bodySprite);
      this.bodyBaseY = this.bodySprite ? this.bodySprite.y : 0;

      // Front leg
      this.legFront = makePart(
        `mod_scrap_${species}_legFront`,
        this.rig.legs.front[0],
        this.rig.legs.front[1],
        0.5,
        0.14
      );
      if (this.legFront) this.container.add(this.legFront);
    } else {
      // Quadruped: Back legs -> Body -> Front legs
      const legBackKey = `mod_scrap_${species}_legBack`;
      this.bBackLeg = makePart(legBackKey, this.rig.legs.bBack[0], this.rig.legs.bBack[1], 0.5, 0.14);
      this.bFrontLeg = makePart(legBackKey, this.rig.legs.bFront[0], this.rig.legs.bFront[1], 0.5, 0.14);
      if (this.bBackLeg) this.container.add(this.bBackLeg);
      if (this.bFrontLeg) this.container.add(this.bFrontLeg);

      this.bodySprite = makePart(
        `mod_scrap_${species}_body`,
        this.rig.bodyPos[0],
        this.rig.bodyPos[1],
        0.5,
        0.5
      );
      if (this.bodySprite) this.container.add(this.bodySprite);
      this.bodyBaseY = this.bodySprite ? this.bodySprite.y : 0;

      const legFrontKey = `mod_scrap_${species}_legFront`;
      this.fBackLeg = makePart(legFrontKey, this.rig.legs.fBack[0], this.rig.legs.fBack[1], 0.5, 0.14);
      this.fFrontLeg = makePart(legFrontKey, this.rig.legs.fFront[0], this.rig.legs.fFront[1], 0.5, 0.14);
      if (this.fBackLeg) this.container.add(this.fBackLeg);
      if (this.fFrontLeg) this.container.add(this.fFrontLeg);
    }

    // 3b. Torso Fashion Outfit (vest, overalls, striped tee, hoodie, tutu, belt — never hides the face!)
    this.outfitSprite = null;
    this.outfitBaseY = 0;
    this.outfitBaseScaleX = 0.5;
    this.outfitBaseScaleY = 0.5;
    if (this.acc.outfit && this.acc.outfit !== 'none') {
      const outfitAnchor = this.rig.anchors.outfit || this.rig.bodyPos;
      const outfit = addAnimatedAcc('outfit', this.acc.outfit, outfitAnchor[0], outfitAnchor[1], 0.5, 0.5, 0);
      if (outfit) {
        const sx = this.locomotion === 'bipedal' ? 0.54 : species === 'capybara' ? 0.62 : 0.48;
        const sy = this.locomotion === 'bipedal' ? 0.58 : 0.44;
        outfit.img.setScale(sx, sy);
        this.outfitSprite = outfit.img;
        this.outfitBaseY = outfit.img.y;
        this.outfitBaseScaleX = sx;
        this.outfitBaseScaleY = sy;
        this.container.add(this.outfitSprite);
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
    const faceScale = this.rig.faceScale || 1.18;
    const headLift = this.rig.headLift || -5;
    this.headBaseX = hp[0] - this.pivotX;
    this.headBaseY = hp[1] + headLift - this.pivotY;
    this.headGroup = scene.add.container(this.headBaseX, this.headBaseY).setScale(headScale);
    this.container.add(this.headGroup);

    const headKey = `mod_scrap_${species}_head`;
    if (scene.textures.exists(headKey)) {
      this.headSprite = scene.add.image(0, 0, headKey).setOrigin(0.5, 0.5).setScale(0.5);
      this.allSprites.push(this.headSprite);
      this.headGroup.add(this.headSprite);
    }

    // Multi-frame animated Face sprite (extra crisp & expressive!)
    const idleFaceBank = `mod_scrap_${species}_face_idle`;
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

    // Head-top Extras (yuzu, flower, bandaid) — faces stay completely unobstructed!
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
    } else if (this.acc.extra === 'yuzu' && (!this.acc.hat || this.acc.hat === 'none')) {
      const frames = modularAssets.getFrames(`mod_acc_extra_yuzu_${teamId}`);
      if (frames.length) {
        this.headExtraBaseY = ha[1] - 5;
        this.headExtraSprite = scene.add
          .image(ha[0], this.headExtraBaseY, frames[0])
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

    // 6. Bipedal front arm rendered cleanly over torso & neckwear!
    this.armBackBaseY = this.armBack ? this.armBack.y : 0;
    this.armFrontBaseY = 0;
    if (this.locomotion === 'bipedal' && this.spec.parts.armFront && this.rig.arms?.front) {
      this.armFront = makePart(
        `mod_scrap_${species}_armFront`,
        this.rig.arms.front[0],
        this.rig.arms.front[1],
        0.5,
        0.12
      );
      if (this.armFront) {
        this.armFrontBaseY = this.armFront.y;
        this.container.add(this.armFront);
      }
    }

    this.squashX = 1;
    this.squashY = 1;
  }

  /**
   * Returns world-pixel collision geometry derived directly from the actual loaded SVG/PNG art assets!
   */
  getWorldCollisionHull() {
    const s = this.baseScale;
    const h = this.artHull;
    if (!h) {
      return {
        halfW: 15,
        stanceHalfW: 10,
        height: 40,
        centerYOffset: 20,
        slices: [
          { yFromFeet: 7, left: -12, right: 12 },
          { yFromFeet: 18, left: -14, right: 14 },
          { yFromFeet: 30, left: -13, right: 13 },
          { yFromFeet: 38, left: -10, right: 10 },
        ],
      };
    }

    return {
      halfW: Math.max(10, (h.width * 0.5) * s),
      stanceHalfW: Math.max(7, h.stanceHalfW * s),
      height: Math.max(24, h.height * s),
      centerYOffset: this.visualCenterOffset,
      slices: h.slices.map((sl) => ({
        yFromFeet: sl.yFromFeet * s,
        left: sl.left * s,
        right: sl.right * s,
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
    const bankId = `mod_scrap_${this.species}_face_${state}`;
    const fps = state === 'hurt' ? 8.5 : state === 'shock' ? 7 : state === 'shoot' ? 5 : 0;
    this.faceAnimator.setBank(bankId, fps, true);
  }

  updateVisuals(dt, { x, y, facing, rot, mode, walkPhase, tumblePhase, hurtActive, grounded, groundAngle, time }) {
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
    //    During IDLE, feet & legs stay 100% PLANTED on the terrain while torso, head, tail & arms breathe!
    let headRot = 0;
    let tailRot = 0;
    let hatBounce = 0;
    let extraBodyTilt = 0;
    const idleBreath = mode === 'idle' ? Math.sin(time * 0.004 + x * 0.02) : 0;
    const idleTailWave = mode === 'idle' ? Math.sin(time * 0.0056 + x * 0.03) : 0;

    if (this.locomotion === 'bipedal') {
      let legF = 0, legB = 0, armF = 0, armB = 0;
      const isOrangutan = this.gait === 'knuckle_swing';
      const isSloth = this.gait === 'slow_waddle';
      const isBear = this.gait === 'stomp';

      if (mode === 'tumble') {
        const s = Math.sin(tumblePhase * Math.PI);
        const c = Math.cos(tumblePhase * Math.PI);
        legF = -0.95 + s * 0.45;
        legB = 0.95 - s * 0.45;
        armF = -2.35 + c * 0.65;
        armB = -1.85 - c * 0.65;
        headRot = s * 0.22;
        hatBounce = -5.5;
      } else if (mode === 'jump') {
        legF = -0.58;
        legB = 0.66;
        armF = isSloth ? -1.45 : -2.15;
        armB = isSloth ? -1.15 : -1.75;
        headRot = -0.09;
        hatBounce = -3.8;
      } else if (mode === 'walk') {
        const freq = isSloth ? 0.68 : isBear ? 0.85 : 1.0;
        const stride = Math.sin(walkPhase * Math.PI * freq);
        const legAmp = isSloth ? 0.44 : isBear ? 0.56 : 0.62;
        const armAmp = isOrangutan ? 0.92 : isSloth ? 0.62 : 0.58;
        const armBias = isSloth ? -0.45 : isOrangutan ? -0.22 : -0.08;
        legF = stride * legAmp;
        legB = -stride * legAmp;
        armF = armBias - stride * armAmp;
        armB = armBias + stride * armAmp;
        headRot = stride * (isOrangutan ? 0.08 : 0.05);
        extraBodyTilt = stride * (isOrangutan ? 0.09 : isBear ? 0.07 : 0.06);
        hatBounce = -Math.abs(stride) * (isBear ? 2.8 : 2.0);
      } else if (mode === 'shoot') {
        legF = -0.28;
        legB = 0.34;
        armF = -0.95;
        armB = -0.65;
        headRot = -0.1;
        hatBounce = -2.0;
      } else {
        // Planted-feet idle: legs stay at 0 while arms sway & chest/head breathe gently!
        const armIdleBias = isSloth ? -0.35 : isOrangutan ? -0.12 : 0.0;
        armF = armIdleBias + idleBreath * (isOrangutan ? 0.16 : 0.1);
        armB = armIdleBias - idleBreath * 0.09;
        headRot = idleBreath * 0.048;
        tailRot = idleTailWave * 0.14;
      }

      if (hurtActive && grounded) {
        headRot += Math.sin(time * 0.045) * 0.15;
        armF = -1.1 + Math.sin(time * 0.05) * 0.25;
        armB = -0.9 - Math.sin(time * 0.05) * 0.25;
        hatBounce -= 2.5;
      }

      if (this.legFront) this.legFront.rotation = legF;
      if (this.legBack) this.legBack.rotation = legB;
      if (this.armFront) {
        this.armFront.rotation = armF;
        this.armFront.y = this.armFrontBaseY + idleBreath * 1.1;
      }
      if (this.armBack) {
        this.armBack.rotation = armB;
        this.armBack.y = this.armBackBaseY + idleBreath * 1.1;
      }
      if (this.tailSprite) this.tailSprite.rotation = tailRot;
    } else {
      // QUADRUPED gait tuning per species!
      let bBack = 0, bFront = 0, fBack = 0, fFront = 0;
      const isWaddle = this.gait === 'waddle';
      const isScurry = this.gait === 'scurry';
      const isStride = this.gait === 'stride';

      if (mode === 'tumble') {
        const s = Math.sin(tumblePhase * Math.PI);
        bBack = 1.15 + s * 0.25;
        bFront = -1.25 - s * 0.2;
        fBack = 1.2 - s * 0.25;
        fFront = -1.05 + s * 0.28;
        headRot = s * 0.2;
        tailRot = -0.55 + s * 0.35;
        hatBounce = -5.5;
      } else if (mode === 'jump') {
        bBack = 0.72;
        bFront = -0.68;
        fBack = 0.62;
        fFront = -0.78;
        headRot = -0.09;
        tailRot = -0.32;
        hatBounce = -3.5;
      } else if (mode === 'walk') {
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
      } else if (mode === 'shoot') {
        bBack = 0.24;
        bFront = -0.34;
        fBack = 0.18;
        fFront = -0.4;
        headRot = -0.11;
        hatBounce = -2.0;
      } else {
        // Planted-feet idle: legs stay at 0 while head nods, torso breathes, and tail wags!
        headRot = idleBreath * 0.045;
        tailRot = idleTailWave * 0.18;
      }

      if (hurtActive && grounded) {
        headRot += Math.sin(time * 0.045) * 0.14;
        hatBounce -= 2.5;
      }

      if (this.bBackLeg) this.bBackLeg.rotation = bBack;
      if (this.bFrontLeg) this.bFrontLeg.rotation = bFront;
      if (this.fBackLeg) this.fBackLeg.rotation = fBack;
      if (this.fFrontLeg) this.fFrontLeg.rotation = fFront;
      if (this.tailSprite) this.tailSprite.rotation = tailRot;
    }

    // Apply upper-body idle breathing while keeping legs & feet firmly planted!
    if (this.bodySprite) {
      this.bodySprite.y = this.bodyBaseY + idleBreath * 1.1;
      this.bodySprite.setScale(0.5 * (1 + idleBreath * 0.018), 0.5 * (1 - idleBreath * 0.024));
    }
    if (this.outfitSprite) {
      this.outfitSprite.y = this.outfitBaseY + idleBreath * 1.1;
      this.outfitSprite.setScale(
        this.outfitBaseScaleX * (1 + idleBreath * 0.018),
        this.outfitBaseScaleY * (1 - idleBreath * 0.024)
      );
    }
    if (this.neckSprite) {
      this.neckSprite.y = this.neckBaseY + idleBreath * 1.3;
    }

    this.headGroup.y = this.headBaseY + idleBreath * 1.6;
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

    // 4. Position & orient the rig around its exact art-derived center of mass!
    const effScaleY = this.baseScale * this.squashY;
    const effScaleX = this.baseScale * this.squashX * (facing < 0 ? -1 : 1);
    const currentOffset = (this.footY - this.pivotY) * effScaleY;
    // Slight lift on steep slopes prevents rotated outer feet/belly from clipping into solid ground!
    const slopeClearance = grounded ? Math.abs(Math.sin(groundAngle)) * 1.6 : 0;
    const centerY = grounded
      ? y - currentOffset - slopeClearance
      : y - this.visualCenterOffset;

    this.container.setPosition(x, centerY);
    this.container.setScale(effScaleX, effScaleY);
    this.container.setRotation(rot + extraBodyTilt * (facing < 0 ? -1 : 1));
  }

  setVisible(v) {
    this.container.setVisible(v);
  }

  destroy() {
    this.container.destroy(true);
  }
}
