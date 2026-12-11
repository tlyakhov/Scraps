import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';
import { getDefaultAccessories } from './accessories.js';

/**
 * Modular multi-component Paper-Cutout Scrap Rig.
 * Composes a Scrap out of individual loaded SVG/PNG parts inside a Phaser Container:
 *   backAccessory -> tail -> backLegs -> body -> frontLegs -> neckwear -> headGroup (head + animated face + eyewear + extra + hat)
 *
 * Every animated part uses ModularFrameAnimator so faces (idle blink, shoot, shock, 3-frame hurt!),
 * propeller hats, fluttering scarves/capes, and flapping wings animate seamlessly!
 */
export class ScrapRig {
  constructor(scene, { species, teamId, accessories, baseScale = 0.46 }) {
    this.scene = scene;
    this.species = species;
    this.teamId = teamId;
    this.baseScale = baseScale;
    this.acc = { ...getDefaultAccessories(species), ...(accessories || {}) };
    this.spec = modularAssets.getScrapSpec(species);
    this.rig = this.spec.rig;

    // Pivot of the entire Scrap rig in local 128x128 coordinates (true center of mass!)
    this.pivotX = 64;
    this.pivotY = species === 'giraffe' ? 66.5 : 70.4;
    this.footY = 114;
    this.visualCenterOffset = (this.footY - this.pivotY) * this.baseScale;

    this.container = scene.add.container(0, 0).setDepth(30).setScale(this.baseScale);
    this.animators = [];

    // Helper: create a Phaser Image from a 2x rasterized SVG texture (drawn at 0.5 local scale = exact 1:1 in 128x128 rig units!)
    const makePart = (texKey, lx, ly, ox = 0.5, oy = 0.5) => {
      if (!texKey || !scene.textures.exists(texKey)) return null;
      const img = scene.add
        .image(lx - this.pivotX, ly - this.pivotY, texKey)
        .setOrigin(ox, oy)
        .setScale(0.5);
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

    // 1. Back accessories (Cape, Backpack, Flapping Origami Wings)
    this.backParts = [];
    if (this.acc.neckwear === 'cape') {
      const cape = addAnimatedAcc('neckwear', 'cape', backAnchor[0] - 8, backAnchor[1] + 2, 0.72, 0.35, 4.5);
      if (cape) {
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

    // 2. Tail (pivoted cleanly at base)
    this.tailSprite = null;
    if (this.spec.parts.tail && this.rig.tailPos) {
      const tKey = `mod_scrap_${species}_tail`;
      this.tailSprite = makePart(tKey, this.rig.tailPos[0], this.rig.tailPos[1], 0.85, 0.82);
      if (this.tailSprite) this.container.add(this.tailSprite);
    }

    // 3. Back legs (pivoted at top-center hip socket)
    const legBackKey = `mod_scrap_${species}_legBack`;
    this.bBackLeg = makePart(legBackKey, this.rig.legs.bBack[0], this.rig.legs.bBack[1], 0.5, 0.14);
    this.bFrontLeg = makePart(legBackKey, this.rig.legs.bFront[0], this.rig.legs.bFront[1], 0.5, 0.14);
    if (this.bBackLeg) this.container.add(this.bBackLeg);
    if (this.bFrontLeg) this.container.add(this.bFrontLeg);

    // 4. Body
    const bodyKey = `mod_scrap_${species}_body`;
    this.bodySprite = makePart(bodyKey, this.rig.bodyPos[0], this.rig.bodyPos[1], 0.5, 0.5);
    if (this.bodySprite) this.container.add(this.bodySprite);

    // 5. Front legs
    const legFrontKey = `mod_scrap_${species}_legFront`;
    this.fBackLeg = makePart(legFrontKey, this.rig.legs.fBack[0], this.rig.legs.fBack[1], 0.5, 0.14);
    this.fFrontLeg = makePart(legFrontKey, this.rig.legs.fFront[0], this.rig.legs.fFront[1], 0.5, 0.14);
    if (this.fBackLeg) this.container.add(this.fBackLeg);
    if (this.fFrontLeg) this.container.add(this.fFrontLeg);

    // 6. Neckwear (bandana, 2-frame knit scarf, bowtie, medal)
    this.neckSprite = null;
    if (this.acc.neckwear && this.acc.neckwear !== 'none' && this.acc.neckwear !== 'cape') {
      const fps = this.acc.neckwear === 'knit_scarf' ? 3.5 : 0;
      const neck = addAnimatedAcc('neckwear', this.acc.neckwear, neckAnchor[0], neckAnchor[1], 0.56, 0.36, fps);
      if (neck) {
        this.neckSprite = neck.img;
        this.container.add(this.neckSprite);
      }
    }

    // 7. Articulated Head Sub-Container (head + multi-frame face + eyewear + extra + hat!)
    const hp = this.rig.headPos;
    this.headBaseX = hp[0] - this.pivotX;
    this.headBaseY = hp[1] - this.pivotY;
    this.headGroup = scene.add.container(this.headBaseX, this.headBaseY);
    this.container.add(this.headGroup);

    const headKey = `mod_scrap_${species}_head`;
    if (scene.textures.exists(headKey)) {
      this.headSprite = scene.add.image(0, 0, headKey).setOrigin(0.5, 0.5).setScale(0.5);
      this.headGroup.add(this.headSprite);
    }

    // Multi-frame animated Face sprite!
    const idleFaceBank = `mod_scrap_${species}_face_idle`;
    const idleFrames = modularAssets.getFrames(idleFaceBank);
    const fo = this.rig.faceOffset || [4, 2];
    this.faceSprite = scene.add
      .image(fo[0], fo[1], idleFrames[0])
      .setOrigin(0.5, 0.5)
      .setScale(0.5);
    this.headGroup.add(this.faceSprite);
    this.faceAnimator = new ModularFrameAnimator(this.faceSprite, idleFrames, 0.7, true);
    this.faceAnimator.bankId = idleFaceBank;
    this.currentFaceState = 'idle';
    this.blinkTimer = 2.0 + Math.random() * 2.5;

    // Eyewear
    this.eyewearSprite = null;
    if (this.acc.eyewear && this.acc.eyewear !== 'none') {
      const eyeBank = `mod_acc_eyewear_${this.acc.eyewear}_${teamId}`;
      const frames = modularAssets.getFrames(eyeBank);
      if (frames.length) {
        const ea = this.rig.anchors.eye;
        this.eyewearSprite = scene.add
          .image(ea[0], ea[1], frames[0])
          .setOrigin(0.5, 0.48)
          .setScale(0.5);
        this.headGroup.add(this.eyewearSprite);
      }
    }

    // Head-top Extras (yuzu, flower, bandaid)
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
        this.headGroup.add(this.headExtraSprite);
      }
    }

    // Hat (including 2-frame spinning propeller cap!)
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
        this.headGroup.add(this.hatSprite);
        if (frames.length > 1) {
          const hatAnim = new ModularFrameAnimator(this.hatSprite, frames, 12, true);
          hatAnim.bankId = hatBank;
          this.animators.push(hatAnim);
        }
      }
    }

    // Squash-and-stretch multipliers (tweened cleanly by Scrap)
    this.squashX = 1;
    this.squashY = 1;
  }

  /**
   * Switches the multi-frame face expression bank: 'idle' | 'shoot' | 'shock' | 'hurt'
   */
  setFaceState(state) {
    if (this.currentFaceState === state) return;
    this.currentFaceState = state;
    const bankId = `mod_scrap_${this.species}_face_${state}`;
    const fps = state === 'hurt' ? 8.5 : state === 'shock' ? 7 : state === 'shoot' ? 5 : 0;
    this.faceAnimator.setBank(bankId, fps, true);
  }

  /**
   * Updates limb articulation, tail wag, hat/yuzu inertia bounce, and multi-frame animators!
   */
  updateVisuals(dt, { x, y, facing, rot, mode, walkPhase, tumblePhase, hurtActive, grounded, groundAngle, time }) {
    // 1. Face animation state priority: HURT > SHOOT > SHOCK (airborne/tumble) > IDLE (with natural blink)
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
      // Natural periodic blink on idle!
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

    // 2. Update multi-frame animated accessories (propeller cap, flapping wings, cape, scarf)
    for (const anim of this.animators) {
      anim.update(dt);
    }

    // 3. Articulate modular limbs (legs, tail, head, hat inertia) smoothly per state!
    let bBack = 0, bFront = 0, fBack = 0, fFront = 0;
    let headRot = 0;
    let tailRot = 0;
    let hatBounce = 0;

    if (mode === 'tumble') {
      // Wide splayed-out centrifugal flailing legs!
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
      const stride = Math.sin(walkPhase * Math.PI);
      bBack = -stride * 0.48;
      bFront = stride * 0.46;
      fBack = stride * 0.5;
      fFront = -stride * 0.48;
      headRot = stride * 0.05;
      tailRot = -stride * 0.24;
      hatBounce = -Math.abs(stride) * 2.0;
    } else if (mode === 'shoot') {
      bBack = 0.24;
      bFront = -0.34;
      fBack = 0.18;
      fFront = -0.4;
      headRot = -0.11;
      hatBounce = -2.0;
    } else {
      const breath = Math.sin(time * 0.0042 + x * 0.02);
      headRot = breath * 0.025;
      tailRot = breath * 0.08;
    }

    if (hurtActive && grounded) {
      // Little startled wince jiggle while hurt!
      headRot += Math.sin(time * 0.045) * 0.14;
      hatBounce -= 2.5;
    }

    if (this.bBackLeg) this.bBackLeg.rotation = bBack;
    if (this.bFrontLeg) this.bFrontLeg.rotation = bFront;
    if (this.fBackLeg) this.fBackLeg.rotation = fBack;
    if (this.fFrontLeg) this.fFrontLeg.rotation = fFront;
    if (this.tailSprite) this.tailSprite.rotation = tailRot;
    this.headGroup.rotation = headRot;

    if (this.hatSprite) this.hatSprite.y = this.hatBaseY + hatBounce;
    if (this.headExtraSprite) this.headExtraSprite.y = this.headExtraBaseY + hatBounce;

    // 4. Position & orient the entire rig around TRUE visual center of mass!
    const effScaleY = this.baseScale * this.squashY;
    const effScaleX = this.baseScale * this.squashX * (facing < 0 ? -1 : 1);
    const currentOffset = (this.footY - this.pivotY) * effScaleY;
    const slopeSink = grounded ? Math.abs(Math.sin(groundAngle)) * 4.5 : 0;
    const centerY = grounded
      ? y - currentOffset + slopeSink
      : y - this.visualCenterOffset;

    this.container.setPosition(x, centerY);
    this.container.setScale(effScaleX, effScaleY);
    this.container.setRotation(rot);
  }

  setVisible(v) {
    this.container.setVisible(v);
  }

  destroy() {
    this.container.destroy(true);
  }
}
