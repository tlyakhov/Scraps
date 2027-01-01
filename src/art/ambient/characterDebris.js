'use strict';

import { WORLD_W, WORLD_H, WATER_Y } from '../../game/constants.js';
import { modularAssets } from '../modularAssetLoader.js';
import {
  RigidBody,
  CircleShape,
  BoxShape,
  CapsuleShape,
  CAT_DEBRIS,
  CAT_RAGDOLL,
  CAT_TERRAIN,
} from '../../physics/index.js';

const DESATURATION_DURATION = 30.0; // Seconds to transition smoothly from vibrant paper colors to lifeless greyscale
const MAX_DEBRIS_PIECES = 48; // Bound cosmetic death debris so late-game 4-team chaos stays silky smooth

/**
 * Generates (and caches once per texture key) a crisp monochrome greyscale twin
 * texture preserving all origami fold shading, paper creases, outlines, and alpha!
 */
function ensureGrayscaleTexture(scene, texKey) {
  if (!texKey || !scene.textures.exists(texKey)) return null;
  const grayKey = `${texKey}__gray`;
  if (scene.textures.exists(grayKey)) return grayKey;

  const srcCanvas = modularAssets.getCanvas(texKey);
  const srcImg = srcCanvas || scene.textures.get(texKey)?.getSourceImage();
  if (!srcImg || !srcImg.width || !srcImg.height) return null;

  const w = srcImg.width;
  const h = srcImg.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(srcImg, 0, 0, w, h);

  try {
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const g = Math.max(0, Math.min(255, Math.round(lum * 0.86 + 18)));
      data[i] = g;
      data[i + 1] = g;
      data[i + 2] = g;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch (_err) {
    // Fallback if canvas ever tainted
  }

  scene.textures.addCanvas(grayKey, c);
  return grayKey;
}

function buildShapeForPart(rp) {
  const w = Math.max(8, (rp.worldW || rp.radius * 2) * 0.72);
  const h = Math.max(8, (rp.worldH || rp.radius * 2) * 0.72);
  if (rp.kind === 'body' || rp.kind === 'outfit' || rp.kind === 'hat') {
    return new BoxShape(Math.min(34, w), Math.min(28, h));
  }
  if (rp.kind === 'limb' || rp.kind === 'tail') {
    const r = Math.max(3.5, Math.min(7, Math.min(w, h) * 0.42));
    const halfLen = Math.max(1, (Math.max(w, h) - r * 2) * 0.4);
    return new CapsuleShape(r, halfLen);
  }
  return new CircleShape(Math.max(5, Math.min(15, rp.radius || 9)));
}

/**
 * Visual & Desaturation Controller for Broken-Apart Scrap Body Shapes!
 *
 * Delegates 100% of rigid-body dynamics, SAT box/capsule/circle collisions,
 * jitter-free stacking, biome friction/slipping, crater wake-ups, and underwater
 * drag/sinking to `this.scene.physicsWorld` (`src/physics/`).
 */
export class CharacterDebrisSystem {
  constructor(scene, physicsWorld) {
    this.scene = scene;
    this.world = physicsWorld;
    this.pieces = [];
    this.lightingTint = 0xffffff;
  }

  /**
   * Breaks a defeated Scrap's modular rig into individual colliding RigidBody shapes
   * inside `PhysicsWorld`, scattering them across terrain or into the translucent water!
   */
  shatterCharacter(character, { fromWater = false } = {}) {
    if (!character || (!character.rig && !character.view) || !this.world) return;
    const rawPieces = character.view?.exportBreakApartPieces
      ? character.view.exportBreakApartPieces()
      : character.rig.exportBreakApartPieces();
    if (!rawPieces.length) return;

    const wy = this.scene.waterY || WATER_Y;
    const cx = character.centerX;
    const cy = character.centerY;
    const baseVx = Phaser.Math.Clamp((character.vx || 0) * 0.52, -250, 250);
    const baseVy = Phaser.Math.Clamp((character.vy || 0) * 0.48, -240, 210);

    for (let i = 0; i < rawPieces.length; i++) {
      const rp = rawPieces[i];
      if (!rp.texKey || !this.scene.textures.exists(rp.texKey)) continue;

      const grayKey = ensureGrayscaleTexture(this.scene, rp.texKey);
      const baseDepth = 27 + (rp.zOrder || 0) * 0.04;
      const container = this.scene.add
        .container(rp.x, rp.y)
        .setScale(rp.scaleX, rp.scaleY)
        .setRotation(rp.rotation)
        .setDepth(rp.y >= wy - 2 ? 37.2 : baseDepth);

      const colorSprites = [];
      const graySprites = [];

      const colorImg = this.scene.add.image(0, 0, rp.texKey).setOrigin(0.5, 0.5);
      container.add(colorImg);
      colorSprites.push(colorImg);

      let overlayGrayKey = null;
      if (rp.overlayTexKey && this.scene.textures.exists(rp.overlayTexKey)) {
        const ox = rp.overlayOffsetX || 0;
        const oy = rp.overlayOffsetY || 0;
        const os = rp.overlayScale ?? 1.0;
        const ovColor = this.scene.add
          .image(ox, oy, rp.overlayTexKey)
          .setOrigin(0.5, 0.5)
          .setScale(os);
        container.add(ovColor);
        colorSprites.push(ovColor);
        overlayGrayKey = ensureGrayscaleTexture(this.scene, rp.overlayTexKey);
      }

      if (grayKey) {
        const grayImg = this.scene.add.image(0, 0, grayKey).setOrigin(0.5, 0.5).setAlpha(0);
        container.add(grayImg);
        graySprites.push(grayImg);
      }
      if (overlayGrayKey) {
        const ox = rp.overlayOffsetX || 0;
        const oy = rp.overlayOffsetY || 0;
        const os = rp.overlayScale ?? 1.0;
        const ovGray = this.scene.add
          .image(ox, oy, overlayGrayKey)
          .setOrigin(0.5, 0.5)
          .setScale(os)
          .setAlpha(0);
        container.add(ovGray);
        graySprites.push(ovGray);
      }

      // Compute outward radial scatter burst from the Scrap's center of mass
      let dx = rp.x - cx;
      let dy = rp.y - cy;
      const d = Math.hypot(dx, dy);
      if (d < 2) {
        const ang = (i / Math.max(1, rawPieces.length)) * Math.PI * 2 + (Math.random() - 0.5) * 0.6;
        dx = Math.cos(ang);
        dy = Math.sin(ang);
      } else {
        dx /= d;
        dy /= d;
      }

      const mass = rp.mass || 1.0;
      const lightness = 1 / Math.sqrt(mass);
      let vx;
      let vy;
      let omega;

      if (fromWater) {
        const popScale = rp.kind === 'hat' || rp.kind === 'extra' ? 1.35 : 0.75;
        vx = baseVx * 0.5 + dx * (55 + Math.random() * 85) * lightness + (Math.random() - 0.5) * 65;
        vy = Math.min(-30, baseVy * 0.3) - (35 + Math.random() * 95) * popScale * lightness;
        omega = Math.max(-7.5, Math.min(7.5, (Math.random() - 0.5) * 6.5 * lightness));
      } else {
        const burst = (85 + Math.random() * 130) * lightness;
        vx = baseVx + dx * burst + (Math.random() - 0.5) * 85;
        vy = baseVy + dy * burst * 0.62 - (95 + Math.random() * 140) * lightness;
        const speedScale = Math.min(1.2, Math.hypot(vx, vy) / 240);
        const rawOmega =
          (vx >= 0 ? 1 : -1) * (1.8 + Math.random() * 3.8) * Math.min(1.4, lightness) * speedScale +
          (Math.random() - 0.5) * 2.2;
        omega = Math.max(-9.0, Math.min(9.0, rawOmega));
      }

      const shape = buildShapeForPart(rp);
      const piece = {
        kind: rp.kind || 'part',
        container,
        colorSprites,
        graySprites,
        body: null,
        age: 0,
        desatDone: false,
        inWater: rp.y >= wy,
        splashed: fromWater || rp.y >= wy,
        baseDepth,
      };

      const body = new RigidBody({
        label: `character_piece_${rp.kind}`,
        shape,
        x: rp.x,
        y: rp.y,
        angle: rp.rotation,
        vx,
        vy,
        omega,
        mass,
        restitution: 0.32,
        staticFriction: 0.78,
        dynamicFriction: 0.56,
        linearDamping: 0.08,
        angularDamping: 0.45,
        waterDrag: 4.2,
        waterSinkSpeed: 18 + Math.min(20, mass * 9) + Math.random() * 8,
        waterFlutter: 26,
        category: CAT_DEBRIS,
        mask: CAT_DEBRIS | CAT_RAGDOLL | CAT_TERRAIN,
        allowSleep: true,
        userData: piece,
        onWaterEnter: (b, waterY) => {
          piece.inWater = true;
          piece.container.setDepth(37.2); // Visibly submerged INSIDE translucent ocean layers!
          this._applyTintToPiece(piece, this.lightingTint);
          if (!piece.splashed) {
            piece.splashed = true;
            if (Math.hypot(b.vx, b.vy) > 65) {
              this.scene.spawnSmokePuff(b.x, waterY + 2, Math.min(0.42, 0.18 + (b.shape.boundingRadius || 8) * 0.016), 0xd8f3fb);
            }
          }
        },
      });

      piece.body = body;
      this.world.addBody(body);
      this._applyTintToPiece(piece, this.lightingTint);
      this.pieces.push(piece);
    }

    this._enforceDebrisBudget();
  }

  _enforceDebrisBudget() {
    while (this.pieces.length > MAX_DEBRIS_PIECES) {
      // Prefer retiring the oldest already-sleeping or submerged piece first!
      let pruneIdx = 0;
      for (let i = 0; i < this.pieces.length; i++) {
        const p = this.pieces[i];
        if (p.body?.sleeping || p.inWater || p.desatDone) {
          pruneIdx = i;
          break;
        }
      }
      const victim = this.pieces[pruneIdx];
      if (this.world && victim.body) this.world.removeBody(victim.body);
      victim.container?.destroy(true);
      this.pieces.splice(pruneIdx, 1);
    }
  }

  setLightingTint(tintHex) {
    if (tintHex === this.lightingTint) return;
    this.lightingTint = tintHex;
    for (let i = 0; i < this.pieces.length; i++) {
      this._applyTintToPiece(this.pieces[i], tintHex);
    }
  }

  _applyTintToPiece(piece, tintHex) {
    const t = piece.inWater ? this._blendWaterTint(tintHex) : tintHex;
    for (const sp of piece.colorSprites) sp.setTint(t);
    for (const sp of piece.graySprites) sp.setTint(t);
  }

  _blendWaterTint(tintHex) {
    const r = Math.round(((tintHex >> 16) & 0xff) * 0.84);
    const g = Math.round(((tintHex >> 8) & 0xff) * 0.94);
    const b = Math.round((tintHex & 0xff) * 0.99);
    return (r << 16) | (g << 8) | b;
  }

  /**
   * Fixed-step simulation housekeeping for shattered paper body pieces (age, water re-exit, OOB cleanup).
   */
  stepSimulation(dt) {
    if (this.pieces.length === 0) return;

    const W = this.scene.worldW || WORLD_W;
    const H = this.scene.worldH || WORLD_H;

    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      const b = p.body;
      p.age += dt;

      // Track if a piece left water (e.g. blasted back out by a geyser!)
      if (!b.inWater && p.inWater) {
        p.inWater = false;
        p.container.setDepth(p.baseDepth);
        this._applyTintToPiece(p, this.lightingTint);
      }

      if (b.x < -140 || b.x > W + 140 || b.y > H + 80) {
        this.world.removeBody(b);
        p.container.destroy(true);
        this.pieces.splice(i, 1);
      }
    }
  }

  /**
   * Render pass: syncs shattered paper pieces to their interpolated RigidBody transforms
   * and updates the smooth 30-second color -> greyscale desaturation!
   */
  render(_renderDt, alpha = 1) {
    if (this.pieces.length === 0) return;

    for (let i = 0; i < this.pieces.length; i++) {
      const p = this.pieces[i];
      const b = p.body;
      if (!b) continue;

      if (!p.desatDone) {
        const u = Math.min(1, p.age / DESATURATION_DURATION);
        const desat = u * u * (3 - 2 * u);
        if (u >= 1) {
          p.desatDone = true;
          for (const sp of p.graySprites) sp.setAlpha(1);
          for (const sp of p.colorSprites) sp.setVisible(false);
        } else {
          for (const sp of p.graySprites) sp.setAlpha(desat);
        }
      }

      if (b.sleeping && p._renderedAsleep) continue;
      const pose = b.getInterpolatedTransform ? b.getInterpolatedTransform(alpha) : { x: b.x, y: b.y, angle: b.angle };
      p.container.setPosition(pose.x, pose.y);
      p.container.setRotation(pose.angle);
      p._renderedAsleep = !!b.sleeping;
    }
  }

  update(dt) {
    this.stepSimulation(dt);
    this.render(dt, 1);
  }

  clear() {
    for (const p of this.pieces) {
      if (this.world && p.body) this.world.removeBody(p.body);
      p.container.destroy(true);
    }
    this.pieces = [];
  }

  destroy() {
    this.clear();
  }
}
