import { WORLD_W, WATER_Y } from './constants.js';
import { modularAssets, ModularFrameAnimator } from '../art/modularAssetLoader.js';

const FISH_BANKS = [
  'mod_marine_fish_coral',
  'mod_marine_fish_gold',
  'mod_marine_fish_mint',
  'mod_marine_fish_lilac',
];

/**
 * Purely decorative paper-cutout marine life re-using our modular multi-frame SVG
 * asset system: tail-swishing schools of fish + occasional leaping dolphin or
 * cruising shark that scatters nearby fish!
 */
export class PaperMarineLife {
  constructor(scene) {
    this.scene = scene;
    this.fish = [];
    this.visitor = null;
    this.nextVisitorTimer = 7 + Math.random() * 4;
    this.bubbles = [];

    this._spawnFishSchool();
  }

  _spawnFishSchool() {
    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const count = Math.max(14, Math.round(22 * (W / WORLD_W)));
    for (let i = 0; i < count; i++) {
      const bankId = FISH_BANKS[i % FISH_BANKS.length];
      const frames = modularAssets.getFrames(bankId);
      const layer = i % 2 === 0 ? 'mid' : 'front';
      const depth = layer === 'mid' ? 35 : 39;
      const depthOffset =
        layer === 'mid'
          ? 14 + Math.random() * 24
          : 34 + Math.random() * 34;
      const baseY = wy + depthOffset;
      const x = Math.random() * W;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const baseSpeed = 24 + Math.random() * 26;
      const scale = ((layer === 'mid' ? 0.58 : 0.72) + Math.random() * 0.16) / 1.5;

      const sprite = this.scene.add
        .image(x, baseY, frames[0])
        .setScale(scale)
        .setFlipX(dir < 0)
        .setDepth(depth)
        .setAlpha(layer === 'mid' ? 0.88 : 0.95);

      const animator = new ModularFrameAnimator(sprite, frames, 4.5, true);

      this.fish.push({
        sprite,
        animator,
        x,
        y: baseY,
        baseY,
        depthOffset,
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

  _spawnVisitor() {
    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const isDolphin = Math.random() < 0.55;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const startX = dir === 1 ? -140 : W + 140;
    const speed = isDolphin ? 185 : 155;
    const bankId = isDolphin ? 'mod_marine_dolphin' : 'mod_marine_shark';
    const frames = modularAssets.getFrames(bankId);

    const sprite = this.scene.add
      .image(startX, wy + 20, frames[0])
      .setScale((isDolphin ? 0.88 : 0.94) / 1.5)
      .setFlipX(dir < 0)
      .setDepth(37);

    const animator = new ModularFrameAnimator(sprite, frames, isDolphin ? 5.5 : 4.2, true);

    this.visitor = {
      type: isDolphin ? 'dolphin' : 'shark',
      sprite,
      animator,
      x: startX,
      y: wy + 18,
      dir,
      speed,
      age: 0,
      leapPhase: -Math.PI * 0.5,
      pitch: 0,
      wasAboveWater: false,
      splashCd: 0,
    };
  }

  _spawnBubble(x, y, depth = 38) {
    const g = this.scene.add.circle(x, y, 2 + Math.random() * 2.2, 0xfaf6ec, 0.72).setDepth(depth);
    this.bubbles.push({
      obj: g,
      vy: -24 - Math.random() * 18,
      vx: (Math.random() - 0.5) * 14,
      life: 0.75 + Math.random() * 0.45,
    });
  }

  update(dt, time) {
    const t = time * 0.001;
    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;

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
        // Smooth C1-continuous porpoising trajectory (zero discontinuity at water entry/exit!)
        const leapOffset = -s * 50 - (s > 0 ? s * s * 28 : 0);
        v.y = wy + 18 + leapOffset;

        // Analytical tangent velocity for silky-smooth nose pitch into and out of dives
        const vy = (-50 - (s > 0 ? 56 * s : 0)) * c * omega;
        const targetPitch = Phaser.Math.Clamp(Math.atan2(vy, v.speed * 1.3), -0.78, 0.78);
        v.pitch += (targetPitch - v.pitch) * Math.min(1, dt * 12);

        v.sprite.setPosition(v.x, v.y);
        v.sprite.setRotation(v.dir === 1 ? v.pitch : -v.pitch);

        const above = v.y < wy - 8;
        if (above !== v.wasAboveWater && v.splashCd <= 0) {
          v.splashCd = 0.45;
          for (let k = 0; k < 5; k++) {
            this._spawnBubble(v.x + (Math.random() - 0.5) * 26, wy - 2, 41);
          }
        }
        v.wasAboveWater = above;
      } else {
        v.y = wy + 6 + Math.sin(v.age * 2.6) * 7;
        v.sprite.setPosition(v.x, v.y);
        v.sprite.setRotation(Math.cos(v.age * 2.6) * 0.05 * v.dir);
        if (Math.random() < dt * 4.5) {
          this._spawnBubble(v.x - v.dir * 38, v.y + 6, 38);
        }
      }

      if ((v.dir === 1 && v.x > W + 220) || (v.dir === -1 && v.x < -220)) {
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
          this._spawnBubble(f.x - f.dir * 12, f.y, 38);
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
      f.baseY = wy + (f.depthOffset ?? 24);
      f.y = Math.max(wy - 2, Math.min(wy + 78, f.y + f.vy * dt));

      if (f.x > W + 70) f.x = -60;
      if (f.x < -70) f.x = W + 60;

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
