import { WORLD_W, WATER_Y } from './constants.js';

const FISH_KEYS = ['sea_fish_coral', 'sea_fish_gold', 'sea_fish_mint', 'sea_fish_lilac'];

/**
 * Purely decorative paper-cutout marine life swimming inside the layered paper ocean:
 * - Cute schools of colorful paper fish gliding between the wave layers
 * - Occasional playful Dolphin (leaping in arcs out of the waves!) or sleek Shark
 *   cruising across the diorama and startling nearby fish into a lively scatter!
 * Zero gameplay or collision impact.
 */
export class PaperMarineLife {
  constructor(scene) {
    this.scene = scene;
    this.fish = [];
    this.visitor = null; // Active dolphin or shark
    // Trigger first dolphin/shark visitor fairly soon (~7-11s) so players get to enjoy it!
    this.nextVisitorTimer = 7 + Math.random() * 4;
    this.bubbles = [];

    this._spawnFishSchool();
  }

  _spawnFishSchool() {
    // 22 cute paper-cutout fish nestled between water_back (15), water_mid (36), and water_front (40)
    const count = 22;
    for (let i = 0; i < count; i++) {
      const key = FISH_KEYS[i % FISH_KEYS.length];
      const layer = i % 2 === 0 ? 'mid' : 'front';
      const depth = layer === 'mid' ? 35 : 39;
      const baseY = layer === 'mid' ? WATER_Y + 14 + Math.random() * 24 : WATER_Y + 34 + Math.random() * 34;
      const x = Math.random() * WORLD_W;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const baseSpeed = 24 + Math.random() * 26;
      const scale = (layer === 'mid' ? 0.58 : 0.72) + Math.random() * 0.16;

      const sprite = this.scene.add
        .image(x, baseY, key)
        .setScale(scale)
        .setFlipX(dir < 0)
        .setDepth(depth)
        .setAlpha(layer === 'mid' ? 0.88 : 0.95);

      this.fish.push({
        sprite,
        x,
        y: baseY,
        baseY,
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
    const isDolphin = Math.random() < 0.55;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const startX = dir === 1 ? -140 : WORLD_W + 140;
    const speed = isDolphin ? 185 : 155;
    const texKey = isDolphin ? 'sea_dolphin' : 'sea_shark';

    const sprite = this.scene.add
      .image(startX, WATER_Y + 20, texKey)
      .setScale(isDolphin ? 0.88 : 0.94)
      .setFlipX(dir < 0)
      .setDepth(37); // Right between water_mid (36) and water_front (40), peeking above waves!

    this.visitor = {
      type: isDolphin ? 'dolphin' : 'shark',
      sprite,
      x: startX,
      y: WATER_Y + 18,
      dir,
      speed,
      age: 0,
      leapPhase: 0,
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

    // 1. Update occasional Dolphin or Shark visitor
    if (!this.visitor) {
      this.nextVisitorTimer -= dt;
      if (this.nextVisitorTimer <= 0) {
        this._spawnVisitor();
      }
    } else {
      const v = this.visitor;
      v.age += dt;
      v.x += v.dir * v.speed * dt;
      if (v.splashCd > 0) v.splashCd -= dt;

      if (v.type === 'dolphin') {
        // Playful parabolic dolphin breaches out of the paper waves!
        v.leapPhase += dt * 1.45;
        const arc = Math.sin(v.leapPhase);
        // Spend part of cycle gliding under waves and part leaping gracefully above!
        const leapOffset = arc > -0.15 ? -Math.pow(Math.max(0, arc + 0.15), 1.35) * 76 : 16;
        const nextY = WATER_Y + 12 + leapOffset;
        const dy = nextY - v.y;
        v.y = nextY;

        // Tilt nose cleanly along leap tangent
        const pitch = Math.atan2(dy, v.speed * dt * 1.4);
        v.sprite.setPosition(v.x, v.y);
        v.sprite.setRotation(v.dir === 1 ? pitch : -pitch);

        // Little paper water droplet puff when breaching or re-entering waves!
        const above = v.y < WATER_Y - 10;
        if (above !== v.wasAboveWater && v.splashCd <= 0) {
          v.splashCd = 0.45;
          for (let k = 0; k < 4; k++) {
            this._spawnBubble(v.x + (Math.random() - 0.5) * 26, WATER_Y - 4, 41);
          }
        }
        v.wasAboveWater = above;
      } else {
        // Sleek shark cruising smoothly right at the wave crest with dorsal fin visible!
        v.y = WATER_Y + 6 + Math.sin(v.age * 2.6) * 7;
        v.sprite.setPosition(v.x, v.y);
        v.sprite.setRotation(Math.cos(v.age * 2.6) * 0.05 * v.dir);
        if (Math.random() < dt * 4.5) {
          this._spawnBubble(v.x - v.dir * 38, v.y + 6, 38);
        }
      }

      // Despawn after crossing the entire diorama
      if ((v.dir === 1 && v.x > WORLD_W + 220) || (v.dir === -1 && v.x < -220)) {
        v.sprite.destroy();
        this.visitor = null;
        this.nextVisitorTimer = 14 + Math.random() * 12;
      }
    }

    // 2. Update cute fish + scatter reaction when dolphin/shark swims nearby!
    for (const f of this.fish) {
      if (this.visitor) {
        const dx = f.x - this.visitor.x;
        const dy = f.y - this.visitor.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 220) {
          // Startled! Dart away rapidly in a playful scatter burst!
          const fleeDir = dx >= 0 ? 1 : -1;
          f.dir = fleeDir;
          f.scareTimer = 1.4 + Math.random() * 0.9;
          const burstSpeed = 165 + Math.random() * 95;
          f.vx = fleeDir * burstSpeed;
          // Some dart slightly deeper, some briefly hop higher
          f.vy = (Math.random() - 0.35) * 95;
        }
      }

      if (f.scareTimer > 0) {
        f.scareTimer -= dt;
        // Gradually ease back to calm cruising speed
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
        // Gentle peaceful schooling glide
        const targetVx = f.dir * f.baseSpeed;
        f.vx += (targetVx - f.vx) * Math.min(1, dt * 3);
        const bobY = f.baseY + Math.sin(t * 2.1 + f.phase) * 7.5;
        f.vy = (bobY - f.y) * 4;
      }

      f.x += f.vx * dt;
      f.y = Math.max(WATER_Y - 2, Math.min(WATER_Y + 78, f.y + f.vy * dt));

      // Wrap smoothly across map ocean edges
      if (f.x > WORLD_W + 70) f.x = -60;
      if (f.x < -70) f.x = WORLD_W + 60;

      // Tail-wiggle & pitch visual animation
      const wagFreq = f.scareTimer > 0 ? 22 : 6.5;
      const wag = Math.sin(t * wagFreq + f.phase) * (f.scareTimer > 0 ? 0.16 : 0.06);
      const tilt = Phaser.Math.Clamp(f.vy * 0.003 * f.dir, -0.35, 0.35);

      f.sprite.setPosition(f.x, f.y);
      f.sprite.setFlipX(f.dir < 0);
      f.sprite.setScale(f.scale * (1 + wag * 0.35), f.scale);
      f.sprite.setRotation(tilt + wag * 0.3);
    }

    // 3. Update tiny rising paper bubbles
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
