'use strict';

import { WORLD_W, WORLD_H, WATER_Y } from '../../game/constants.js';
import { modularAssets, ModularFrameAnimator } from '../modularAssetLoader.js';

const FISH_BANKS = [
  'mod_marine_fish_coral',
  'mod_marine_fish_gold',
  'mod_marine_fish_mint',
  'mod_marine_fish_lilac',
];

function lerpTintRgb(c1, c2, t) {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const r = Math.round(((c1 >> 16) & 0xff) + (((c2 >> 16) & 0xff) - ((c1 >> 16) & 0xff)) * k);
  const g = Math.round(((c1 >> 8) & 0xff) + (((c2 >> 8) & 0xff) - ((c1 >> 8) & 0xff)) * k);
  const b = Math.round((c1 & 0xff) + ((c2 & 0xff) - (c1 & 0xff)) * k);
  return (r << 16) | (g << 8) | b;
}

/**
 * Purely decorative paper-cutout marine life re-using our modular multi-frame SVG
 * asset system: tail-swishing schools of fish distributed across 3 submerged ocean
 * strata (between the translucent paper-vellum water layers!) + occasional leaping
 * dolphin or cruising shark that dives through the waves and scatters nearby fish!
 */
export class PaperMarineLife {
  constructor(scene) {
    this.scene = scene;
    this.visible = true;
    this.fish = [];
    this.visitor = null;
    this.nextVisitorTimer = 5 + Math.random() * 4;
    this.bubbles = [];

    this._spawnFishSchool();
  }

  setVisible(visible) {
    const next = !!visible;
    if (this.visible === next) return;
    this.visible = next;
    for (const f of this.fish) {
      f.sprite?.setVisible(next);
    }
    if (this.visitor?.sprite) {
      this.visitor.sprite.setVisible(next);
    }
    if (!next) {
      for (const b of this.bubbles) b.obj?.destroy();
      this.bubbles = [];
    } else {
      for (const b of this.bubbles) b.obj?.setVisible(true);
    }
  }

  _getWaterColumnDepth() {
    const H = this.scene.worldH || WORLD_H;
    const wy = this.scene.waterY || WATER_Y;
    return Math.max(92, Math.min(220, H - wy - 14));
  }

  _spawnFishSchool() {
    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const colH = this._getWaterColumnDepth();
    const padX = 1100;
    const spanW = W + padX * 2;
    const count = Math.max(24, Math.round(28 * (spanW / WORLD_W)));

    // 3 submerged parallax strata interleaved cleanly between translucent water layers:
    //   water_mid (depth 36, y+2) -> water_front (depth 40, y+18) -> water_glaze (depth 42, y+34)
    const strata = [
      {
        name: 'deep',
        depth: 35,
        bubbleDepth: 35.5,
        minOff: 22,
        maxOff: Math.max(54, Math.min(96, colH * 0.78)),
        scaleMin: 0.62,
        scaleSpan: 0.16,
        alpha: 0.94,
        tint: 0xcde8f4,
      },
      {
        name: 'mid',
        depth: 37.5,
        bubbleDepth: 38.2,
        minOff: 30,
        maxOff: Math.max(64, Math.min(108, colH * 0.84)),
        scaleMin: 0.74,
        scaleSpan: 0.18,
        alpha: 0.96,
        tint: 0xe2f5fc,
      },
      {
        name: 'front',
        depth: 41,
        bubbleDepth: 41.4,
        minOff: 44,
        maxOff: Math.max(74, Math.min(118, colH * 0.88)),
        scaleMin: 0.84,
        scaleSpan: 0.20,
        alpha: 0.98,
        tint: 0xf4fcfe,
      },
    ];

    for (let i = 0; i < count; i++) {
      const bankId = FISH_BANKS[i % FISH_BANKS.length];
      const frames = modularAssets.getFrames(bankId);
      const st = strata[i % strata.length];
      const depthOffset = st.minOff + Math.random() * Math.max(16, st.maxOff - st.minOff);
      const baseY = wy + depthOffset;
      const x = -padX + Math.random() * spanW;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const baseSpeed = (st.name === 'deep' ? 20 : st.name === 'mid' ? 26 : 32) + Math.random() * 22;
      const scale = (st.scaleMin + Math.random() * st.scaleSpan) / 1.5;

      const sprite = this.scene.add
        .image(x, baseY, frames[0])
        .setScale(scale)
        .setFlipX(dir < 0)
        .setDepth(st.depth)
        .setTint(st.tint)
        .setAlpha(st.alpha);

      const animator = new ModularFrameAnimator(sprite, frames, 4.5, true);

      this.fish.push({
        sprite,
        animator,
        x,
        y: baseY,
        baseY,
        depthOffset,
        minSubmerge: st.minOff - 4,
        bubbleDepth: st.bubbleDepth,
        vx: dir * baseSpeed,
        vy: 0,
        dir,
        baseSpeed,
        scale,
        phase: Math.random() * Math.PI * 2,
        scareTimer: 0,
        bubbleCd: Math.random() * 2,
      });
    }
  }

  _spawnVisitor(forcedType = null) {
    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const isDolphin = forcedType ? forcedType === 'dolphin' : Math.random() < 0.55;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const padX = 1150;
    const startX = dir === 1 ? -padX : W + padX;
    const speed = isDolphin ? 185 : 155;
    const bankId = isDolphin ? 'mod_marine_dolphin' : 'mod_marine_shark';
    const frames = modularAssets.getFrames(bankId);

    // Depth 37.5 sits IN FRONT of water_mid (36) and BEHIND translucent water_front (40) & water_glaze (42):
    // - Shark cruises visibly submerged behind the front translucent wave while its dorsal fin cuts the surface
    // - Dolphin dives visibly through the translucent front waves, leaps into clear air above, and plunges back in!
    const sprite = this.scene.add
      .image(startX, wy + 34, frames[0])
      .setScale((isDolphin ? 0.90 : 0.96) / 1.5)
      .setFlipX(dir < 0)
      .setTint(0xd4eef7)
      .setDepth(37.5);

    const animator = new ModularFrameAnimator(sprite, frames, isDolphin ? 5.5 : 4.2, true);

    this.visitor = {
      type: isDolphin ? 'dolphin' : 'shark',
      sprite,
      animator,
      x: startX,
      y: wy + 34,
      dir,
      speed,
      age: 0,
      leapPhase: -Math.PI * 0.5,
      pitch: 0,
      wasAboveWater: false,
      splashCd: 0,
    };
  }

  _spawnBubble(x, y, depth = 38.2) {
    const g = this.scene.add.circle(x, y, 2 + Math.random() * 2.2, 0xfaf6ec, 0.72).setDepth(depth);
    this.bubbles.push({
      obj: g,
      vy: -24 - Math.random() * 18,
      vx: (Math.random() - 0.5) * 14,
      life: 0.75 + Math.random() * 0.45,
    });
  }

  update(dt, time) {
    if (!this.visible) return;
    const t = time * 0.001;
    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const maxSubmerge = this._getWaterColumnDepth();

    if (!this.visitor) {
      this.nextVisitorTimer -= dt;
      if (this.nextVisitorTimer <= 0) this._spawnVisitor();
    } else {
      const v = this.visitor;
      v.age += dt;
      v.x += v.dir * v.speed * dt;
      v.animator.update(dt);
      if (v.splashCd > 0) v.splashCd -= dt;

      if (v.type === 'dolphin') {
        const omega = 1.42;
        v.leapPhase += dt * omega;
        const s = Math.sin(v.leapPhase);
        const c = Math.cos(v.leapPhase);
        // Smooth C1-continuous porpoising trajectory plunging deep behind translucent waves & arcing into air!
        const leapOffset = -s * 54 - (s > 0 ? s * s * 32 : 0);
        v.y = wy + 34 + leapOffset;

        // Analytical tangent velocity for silky-smooth nose pitch into and out of dives
        const vy = (-54 - (s > 0 ? 64 * s : 0)) * c * omega;
        const targetPitch = Phaser.Math.Clamp(Math.atan2(vy, v.speed * 1.3), -0.78, 0.78);
        v.pitch += (targetPitch - v.pitch) * Math.min(1, dt * 12);

        v.sprite.setPosition(v.x, v.y);
        v.sprite.setRotation(v.dir === 1 ? v.pitch : -v.pitch);

        // Smoothly transition from crisp sunlit white in air to cool submerged aqua tint underwater!
        const submergeT = Phaser.Math.Clamp((v.y - (wy + 6)) / 26, 0, 1);
        v.sprite.setTint(lerpTintRgb(0xffffff, 0xc8eaf6, submergeT));

        const above = v.y < wy + 6;
        if (above !== v.wasAboveWater && v.splashCd <= 0) {
          v.splashCd = 0.45;
          for (let k = 0; k < 6; k++) {
            this._spawnBubble(v.x + (Math.random() - 0.5) * 28, wy + 8, 43);
          }
        }
        v.wasAboveWater = above;
      } else {
        // Shark cruises clearly submerged inside the translucent front waves with fin skimming the surface!
        v.y = wy + 34 + Math.sin(v.age * 2.5) * 9;
        v.sprite.setPosition(v.x, v.y);
        v.sprite.setRotation(Math.cos(v.age * 2.5) * 0.055 * v.dir);
        v.sprite.setTint(0xd4eef7);
        if (Math.random() < dt * 4.5) {
          this._spawnBubble(v.x - v.dir * 38, v.y + 4, 38.2);
        }
      }

      if ((v.dir === 1 && v.x > W + 1240) || (v.dir === -1 && v.x < -1240)) {
        v.sprite.destroy();
        this.visitor = null;
        this.nextVisitorTimer = 14 + Math.random() * 12;
      }
    }

    for (const f of this.fish) {
      if (this.visitor) {
        const dx = f.x - this.visitor.x;
        const dy = f.y - this.visitor.y;
        if (Math.hypot(dx, dy) < 220) {
          const fleeDir = dx >= 0 ? 1 : -1;
          f.dir = fleeDir;
          f.scareTimer = 1.4 + Math.random() * 0.9;
          f.vx = fleeDir * (165 + Math.random() * 95);
          f.vy = (Math.random() - 0.35) * 95;
        }
      }

      if (f.scareTimer > 0) {
        f.scareTimer -= dt;
        f.animator.fps = 13; // Rapid tail-swish SVG frames when startled!
        const targetVx = f.dir * f.baseSpeed;
        f.vx += (targetVx - f.vx) * Math.min(1, dt * 1.9);
        f.vy += (f.baseY - f.y) * 2.4 * dt;
        f.vy *= Math.pow(0.25, dt);

        f.bubbleCd -= dt;
        if (f.bubbleCd <= 0) {
          f.bubbleCd = 0.22;
          this._spawnBubble(f.x - f.dir * 12, f.y, f.bubbleDepth);
        }
      } else {
        f.animator.fps = 4.5;
        const targetVx = f.dir * f.baseSpeed;
        f.vx += (targetVx - f.vx) * Math.min(1, dt * 3);
        const bobY = f.baseY + Math.sin(t * 2.1 + f.phase) * 7.5;
        f.vy = (bobY - f.y) * 4;
      }

      f.animator.update(dt);
      f.x += f.vx * dt;
      f.baseY = wy + (f.depthOffset ?? 36);
      f.y = Math.max(wy + f.minSubmerge, Math.min(wy + maxSubmerge, f.y + f.vy * dt));

      if (f.x > W + 1140) f.x = -1120;
      if (f.x < -1140) f.x = W + 1120;

      const tilt = Phaser.Math.Clamp(f.vy * 0.003 * f.dir, -0.35, 0.35);
      f.sprite.setPosition(f.x, f.y);
      f.sprite.setFlipX(f.dir < 0);
      f.sprite.setRotation(tilt);
    }

    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.life -= dt;
      if (b.life <= 0) {
        b.obj.destroy();
        this.bubbles.splice(i, 1);
        continue;
      }
      b.obj.x += b.vx * dt;
      b.obj.y += b.vy * dt;
      b.obj.alpha = Math.min(0.75, b.life);
    }
  }

  destroy() {
    for (const f of this.fish) f.sprite.destroy();
    this.fish = [];
    if (this.visitor) {
      this.visitor.sprite.destroy();
      this.visitor = null;
    }
    for (const b of this.bubbles) b.obj.destroy();
    this.bubbles = [];
  }
}
