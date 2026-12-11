import {
  WORLD_W,
  WATER_Y,
  RENDER_DEPTH,
  COMBAT_CONFIG,
  FX_CONFIG,
} from '../game/constants.js';
import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';

const DEFAULT_CONFETTI_COLORS = ['#D65A47', '#F2B44E', '#F7F1E3'];
const SMOKE_DEFAULT_TINT = 0xf5efe2;
const BLAST_SMOKE_TINT = 0xf6efe1;
const SPLASH_SMOKE_TINT = 0xdfeff4;
const WIND_LEAF_TINT = 0xfaf3e3;
const RETICLE_COLOR = 0xd65a47;
const RETICLE_RADIUS_PX = 20;
const RETICLE_CROSSHAIR_SPAN_PX = 28;
const RETICLE_SKY_TOP_Y = 40;
const STARBURST_BASE_PX = 116;
const STARBURST_SCALE_DIV = 1.5;
const STARBURST_FPS = 14;
const STARBURST_DURATION_MS = 320;
const BLAST_SMOKE_COUNT = 4;
const BIG_SPLASH_CONFETTI = 34;
const SMALL_SPLASH_CONFETTI = 18;
const BIG_SPLASH_PUFFS = 6;
const DAMAGE_POPUP_RISE_PX = 44;
const DAMAGE_POPUP_DURATION_MS = 1100;

/**
 * Pure presentation layer for battlefield visual effects:
 * wind-blown paper confetti leaves, airstrike targeting reticle, explosion starbursts,
 * camera shake, confetti particles, smoke puffs, water splashes, and floating damage popups.
 */
export class BattleEffectsPresenter {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.fxAnimators = [];
    this.windLeaves = [];
    this.airstrikePreview = scene.add.graphics().setDepth(RENDER_DEPTH.AIRSTRIKE_RETICLE);
  }

  initWindLeaves(worldW = WORLD_W, waterY = WATER_Y) {
    this.clearWindLeaves();
    const leafCount = Math.max(
      FX_CONFIG.WIND_LEAF_MIN_COUNT,
      Math.round(FX_CONFIG.WIND_LEAF_BASE_COUNT * (worldW / WORLD_W))
    );
    const maxLeafY = Math.max(120, waterY - 220);

    for (let i = 0; i < leafCount; i++) {
      const leaf = this.scene.add
        .image(
          Math.random() * worldW,
          100 + Math.random() * maxLeafY,
          'mod_fx_confetti_0'
        )
        .setScale((0.55 + Math.random() * 0.45) / STARBURST_SCALE_DIV)
        .setTint(WIND_LEAF_TINT)
        .setAlpha(0.55)
        .setDepth(RENDER_DEPTH.WIND_LEAVES);
      leaf.phase = Math.random() * Math.PI * 2;
      this.windLeaves.push(leaf);
    }
  }

  clearWindLeaves() {
    for (const leaf of this.windLeaves) leaf.destroy();
    this.windLeaves = [];
  }

  updateWindLeaves(dt, timeSec, wind, worldW = WORLD_W) {
    const wrapMargin = 20;
    for (const leaf of this.windLeaves) {
      leaf.x += (wind * 0.55 + 12) * dt;
      leaf.y += Math.sin(timeSec * 2 + leaf.phase) * 14 * dt;
      leaf.rotation += (wind * 0.012 + 0.6) * dt;
      if (leaf.x > worldW + wrapMargin) leaf.x = -wrapMargin;
      if (leaf.x < -wrapMargin) leaf.x = worldW + wrapMargin;
    }
  }

  drawAirstrikeReticle(worldX, worldY) {
    const g = this.airstrikePreview;
    if (!g) return;
    g.clear();
    g.lineStyle(2.5, RETICLE_COLOR, 0.85);
    g.strokeCircle(worldX, worldY, RETICLE_RADIUS_PX);
    g.beginPath();
    g.moveTo(worldX - RETICLE_CROSSHAIR_SPAN_PX, worldY);
    g.lineTo(worldX + RETICLE_CROSSHAIR_SPAN_PX, worldY);
    g.moveTo(worldX, RETICLE_SKY_TOP_Y);
    g.lineTo(worldX, worldY + RETICLE_CROSSHAIR_SPAN_PX);
    g.strokePath();
  }

  clearAirstrikeReticle() {
    if (this.airstrikePreview) this.airstrikePreview.clear();
  }

  playExplosionFx(x, y, blastRadius, confettiColors = DEFAULT_CONFETTI_COLORS) {
    const shakeMs = Math.min(
      COMBAT_CONFIG.BLAST_SHAKE_MAX_MS,
      COMBAT_CONFIG.BLAST_SHAKE_BASE_MS + blastRadius * COMBAT_CONFIG.BLAST_SHAKE_RADIUS_MS
    );
    const shakeIntensity = Math.min(
      COMBAT_CONFIG.BLAST_SHAKE_MAX_INTENSITY,
      COMBAT_CONFIG.BLAST_SHAKE_BASE_INTENSITY +
        blastRadius * COMBAT_CONFIG.BLAST_SHAKE_RADIUS_INTENSITY
    );
    this.scene.cameras.main.shake(shakeMs, shakeIntensity);

    const starFrames = modularAssets.getFrames('mod_fx_starburst');
    const star = this.scene.add
      .image(x, y, starFrames[0] || 'mod_fx_starburst_0')
      .setScale(0.18 / STARBURST_SCALE_DIV)
      .setRotation(Math.random() * Math.PI)
      .setDepth(RENDER_DEPTH.EXPLOSION_STAR);

    const starAnim =
      starFrames.length > 1
        ? new ModularFrameAnimator(star, starFrames, STARBURST_FPS, true)
        : null;
    if (starAnim) this.fxAnimators.push(starAnim);

    this.scene.tweens.add({
      targets: star,
      scale: (blastRadius * 2.05) / (STARBURST_BASE_PX * STARBURST_SCALE_DIV),
      alpha: 0,
      rotation: star.rotation + 0.45,
      duration: STARBURST_DURATION_MS,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (starAnim) {
          const i = this.fxAnimators.indexOf(starAnim);
          if (i !== -1) this.fxAnimators.splice(i, 1);
        }
        star.destroy();
      },
    });

    const confettiCount = Math.min(32, Math.round(10 + blastRadius * 0.3));
    this.spawnPaperConfetti(x, y, confettiCount, confettiColors);
    for (let i = 0; i < BLAST_SMOKE_COUNT; i++) {
      this.spawnSmokePuff(
        x + (Math.random() - 0.5) * blastRadius * 0.8,
        y + (Math.random() - 0.5) * blastRadius * 0.8,
        0.5 + Math.random() * 0.4,
        BLAST_SMOKE_TINT
      );
    }
  }

  spawnPaperConfetti(x, y, count = 14, hexColors = DEFAULT_CONFETTI_COLORS) {
    for (let i = 0; i < count; i++) {
      const colStr = hexColors[Math.floor(Math.random() * hexColors.length)];
      const col = Phaser.Display.Color.HexStringToColor(colStr).color;
      const sp = this.scene.add
        .image(x, y, 'mod_fx_confetti_0')
        .setTint(col)
        .setScale((0.6 + Math.random() * 0.6) / STARBURST_SCALE_DIV)
        .setDepth(RENDER_DEPTH.CONFETTI);
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 220;
      this.particles.push({
        sprite: sp,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 95,
        rotSpeed: (Math.random() - 0.5) * 14,
        life: FX_CONFIG.CONFETTI_BASE_LIFE_SEC + Math.random() * FX_CONFIG.CONFETTI_EXTRA_LIFE_SEC,
        gravity: FX_CONFIG.CONFETTI_GRAVITY,
        drag: FX_CONFIG.CONFETTI_DRAG,
      });
    }
  }

  spawnSmokePuff(x, y, scale = 0.45, tint = SMOKE_DEFAULT_TINT) {
    const sp = this.scene.add
      .image(x, y, 'mod_fx_puff_0')
      .setTint(tint)
      .setScale((scale * 0.65) / STARBURST_SCALE_DIV)
      .setAlpha(0.8)
      .setDepth(RENDER_DEPTH.SMOKE_PUFF);
    this.scene.tweens.add({
      targets: sp,
      y: y - 16 - Math.random() * 14,
      scale: (scale * 1.25) / STARBURST_SCALE_DIV,
      alpha: 0,
      duration: 460 + Math.random() * 200,
      ease: 'Quad.easeOut',
      onComplete: () => sp.destroy(),
    });
  }

  spawnWaterSplash(x, y, theme, big = false) {
    const count = big ? BIG_SPLASH_CONFETTI : SMALL_SPLASH_CONFETTI;
    this.spawnPaperConfetti(x, y - 6, count, [
      theme?.waterBack || '#69B3C9',
      theme?.waterFront || '#A8DCEB',
      '#FAF6EC',
    ]);
    if (big) {
      for (let i = 0; i < BIG_SPLASH_PUFFS; i++) {
        this.spawnSmokePuff(
          x + (Math.random() - 0.5) * 44,
          y - 10 - Math.random() * 28,
          0.65 + Math.random() * 0.35,
          SPLASH_SMOKE_TINT
        );
      }
    }
  }

  spawnDamageNumber(x, y, text, color) {
    const lbl = this.scene.add
      .text(x, y, text, {
        fontFamily: 'Georgia, serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color,
        backgroundColor: '#FAF4E8',
        padding: { x: 6, y: 2 },
      })
      .setOrigin(0.5)
      .setDepth(RENDER_DEPTH.FLOATING_TEXT);

    this.scene.tweens.add({
      targets: lbl,
      y: y - DAMAGE_POPUP_RISE_PX,
      alpha: 0,
      duration: DAMAGE_POPUP_DURATION_MS,
      ease: 'Cubic.easeOut',
      onComplete: () => lbl.destroy(),
    });
  }

  update(dt) {
    for (const anim of this.fxAnimators) anim.update(dt);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.destroy();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.sprite.x += p.vx * dt;
      p.sprite.y += p.vy * dt;
      p.sprite.rotation += p.rotSpeed * dt;
      p.sprite.alpha = Math.min(1, p.life / 0.35);
    }
  }

  destroy() {
    this.clearWindLeaves();
    for (const p of this.particles) {
      if (p.sprite) p.sprite.destroy();
    }
    this.particles = [];
    this.fxAnimators = [];
    if (this.airstrikePreview) {
      this.airstrikePreview.destroy();
      this.airstrikePreview = null;
    }
  }
}
