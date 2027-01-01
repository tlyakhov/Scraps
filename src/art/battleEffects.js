'use strict';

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
const BARRIER_VALID_FILL = 0xc58a52;
const BARRIER_VALID_STROKE = 0x5c391e;
const BARRIER_INVALID_FILL = 0xd65a47;
const BARRIER_INVALID_STROKE = 0x8f2c1f;
const BARRIER_RANGE_RING_COLOR = 0xfaf3e3;
const BARRIER_RANGE_DASH_COUNT = 36;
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
    this.windLeavesVisible = true;
    this.airstrikePreview = scene.add.graphics().setDepth(RENDER_DEPTH.AIRSTRIKE_RETICLE);
  }

  setWindLeavesVisible(visible) {
    const next = !!visible;
    if (this.windLeavesVisible === next) return;
    this.windLeavesVisible = next;
    for (const leaf of this.windLeaves) {
      leaf.setVisible(next);
    }
  }

  initWindLeaves(worldW = WORLD_W, waterY = WATER_Y) {
    this.clearWindLeaves();
    const padX = 1100;
    const spanW = worldW + padX * 2;
    const leafCount = Math.max(
      FX_CONFIG.WIND_LEAF_MIN_COUNT,
      Math.round(FX_CONFIG.WIND_LEAF_BASE_COUNT * (spanW / WORLD_W))
    );
    const maxLeafY = Math.max(120, waterY - 220);

    for (let i = 0; i < leafCount; i++) {
      const leaf = this.scene.add
        .image(
          -padX + Math.random() * spanW,
          100 + Math.random() * maxLeafY,
          'mod_fx_confetti_0'
        )
        .setScale((0.55 + Math.random() * 0.45) / STARBURST_SCALE_DIV)
        .setTint(WIND_LEAF_TINT)
        .setAlpha(0.55)
        .setDepth(RENDER_DEPTH.WIND_LEAVES)
        .setVisible(this.windLeavesVisible);
      leaf.phase = Math.random() * Math.PI * 2;
      this.windLeaves.push(leaf);
    }
  }

  clearWindLeaves() {
    for (const leaf of this.windLeaves) leaf.destroy();
    this.windLeaves = [];
  }

  updateWindLeaves(dt, timeSec, wind, worldW = WORLD_W) {
    if (!this.windLeavesVisible || !this.windLeaves.length) return;
    const wrapMargin = 1120;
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
    g.lineStyle(2.0, RETICLE_COLOR, 0.85);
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

  drawEditorCursor(worldX, worldY, toolState) {
    const g = this.airstrikePreview;
    if (!g) return;
    g.clear();
    if (!toolState || toolState.tool === 'pan') return;

    switch (toolState.tool) {
      case 'add': {
        const r = toolState.radius || 54;
        g.fillStyle(0x6d9c60, 0.22);
        g.fillCircle(worldX, worldY, r);
        g.lineStyle(2.0, 0x3f6f36, 0.9);
        g.strokeCircle(worldX, worldY, r);
        g.lineStyle(1.4, 0xfaf3e3, 0.8);
        g.strokeCircle(worldX, worldY, Math.max(4, r - 2.5));
        break;
      }
      case 'erase': {
        const r = toolState.radius || 54;
        g.fillStyle(0xd65a47, 0.18);
        g.fillCircle(worldX, worldY, r);
        g.lineStyle(2.0, 0xc84b39, 0.9);
        g.strokeCircle(worldX, worldY, r);
        g.beginPath();
        g.moveTo(worldX - 8, worldY - 8);
        g.lineTo(worldX + 8, worldY + 8);
        g.moveTo(worldX + 8, worldY - 8);
        g.lineTo(worldX - 8, worldY + 8);
        g.strokePath();
        break;
      }
      case 'rect': {
        const hw = (toolState.rectW || 180) * 0.5;
        const hh = (toolState.rectH || 34) * 0.5;
        const ang = ((toolState.rectAngle || 0) * Math.PI) / 180;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        const pts = [
          { x: worldX + (-hw * cos - -hh * sin), y: worldY + (-hw * sin + -hh * cos) },
          { x: worldX + (hw * cos - -hh * sin), y: worldY + (hw * sin + -hh * cos) },
          { x: worldX + (hw * cos - hh * sin), y: worldY + (hw * sin + hh * cos) },
          { x: worldX + (-hw * cos - hh * sin), y: worldY + (-hw * sin + hh * cos) },
        ];
        g.fillStyle(0xc58a52, 0.34);
        g.beginPath();
        g.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
        g.closePath();
        g.fillPath();
        g.lineStyle(2.0, 0x5c391e, 0.9);
        g.strokePath();
        break;
      }
      case 'boulder': {
        const rx = toolState.boulderSize || 28;
        const ry = Math.round(rx * 0.78);
        g.fillStyle(0x8a847c, 0.36);
        g.fillEllipse(worldX, worldY, rx * 2, ry * 2);
        g.lineStyle(2.0, 0x4f4b46, 0.9);
        g.strokeEllipse(worldX, worldY, rx * 2, ry * 2);
        break;
      }
      case 'light': {
        g.fillStyle(0xf5c85c, 0.35);
        g.fillCircle(worldX, worldY - 24, 18);
        g.lineStyle(2.0, 0xd4942a, 0.95);
        g.strokeCircle(worldX, worldY - 24, 18);
        g.beginPath();
        g.moveTo(worldX, worldY - 6);
        g.lineTo(worldX, worldY + 4);
        g.moveTo(worldX - 10, worldY);
        g.lineTo(worldX + 10, worldY);
        g.strokePath();
        break;
      }
      case 'prop': {
        g.fillStyle(0x76a465, 0.28);
        g.fillCircle(worldX, worldY - 22, 18);
        g.lineStyle(2.0, 0x4b7740, 0.95);
        g.strokeCircle(worldX, worldY - 22, 18);
        g.beginPath();
        g.moveTo(worldX - 10, worldY);
        g.lineTo(worldX + 10, worldY);
        g.strokePath();
        break;
      }
      case 'remove': {
        g.fillStyle(0xd65a47, 0.16);
        g.fillCircle(worldX, worldY, 44);
        g.lineStyle(2.0, 0xc84b39, 0.9);
        g.strokeCircle(worldX, worldY, 44);
        g.beginPath();
        g.moveTo(worldX - 12, worldY - 12);
        g.lineTo(worldX + 12, worldY + 12);
        g.moveTo(worldX + 12, worldY - 12);
        g.lineTo(worldX - 12, worldY + 12);
        g.strokePath();
        break;
      }
      default:
        break;
    }
  }

  drawBarrierPreview(worldX, worldY, angle, length, thickness, originX, originY, maxRange, isValid) {
    const g = this.airstrikePreview;
    if (!g) return;
    g.clear();

    // Subtle dashed craft-paper build range circle around the active Scrap
    g.lineStyle(2, BARRIER_RANGE_RING_COLOR, 0.48);
    const step = (Math.PI * 2) / BARRIER_RANGE_DASH_COUNT;
    for (let i = 0; i < BARRIER_RANGE_DASH_COUNT; i += 2) {
      g.beginPath();
      g.arc(originX, originY, maxRange, i * step, (i + 1.1) * step);
      g.strokePath();
    }

    // Rotated wooden plank ghost preview
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const hw = length * 0.5;
    const hh = thickness * 0.5;
    const corners = [
      { x: worldX + (-hw * cos - -hh * sin), y: worldY + (-hw * sin + -hh * cos) },
      { x: worldX + (hw * cos - -hh * sin), y: worldY + (hw * sin + -hh * cos) },
      { x: worldX + (hw * cos - hh * sin), y: worldY + (hw * sin + hh * cos) },
      { x: worldX + (-hw * cos - hh * sin), y: worldY + (-hw * sin + hh * cos) },
    ];

    const fillColor = isValid ? BARRIER_VALID_FILL : BARRIER_INVALID_FILL;
    const strokeColor = isValid ? BARRIER_VALID_STROKE : BARRIER_INVALID_STROKE;

    g.fillStyle(fillColor, isValid ? 0.52 : 0.42);
    g.beginPath();
    g.moveTo(corners[0].x, corners[0].y);
    for (let i = 1; i < corners.length; i++) g.lineTo(corners[i].x, corners[i].y);
    g.closePath();
    g.fillPath();

    g.lineStyle(2.0, strokeColor, 0.9);
    g.strokePath();

    // Center plank seam line & brass nail dots
    g.lineStyle(1.4, 0xfaf3e3, 0.7);
    g.beginPath();
    g.moveTo(worldX - hw * 0.88 * cos, worldY - hw * 0.88 * sin);
    g.lineTo(worldX + hw * 0.88 * cos, worldY + hw * 0.88 * sin);
    g.strokePath();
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

    // Layered cut-paper starburst + crisp expanding paper shockwave ring
    const ring = this.scene.add.graphics().setDepth(RENDER_DEPTH.EXPLOSION_STAR - 0.1);
    ring.lineStyle(3.2, 0xfaf3e3, 0.78);
    ring.strokeCircle(x, y, Math.max(12, blastRadius * 0.42));
    this.scene.tweens.add({
      targets: ring,
      scaleX: 2.15,
      scaleY: 2.15,
      alpha: 0,
      duration: STARBURST_DURATION_MS * 0.9,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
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
      const baseScale = (0.6 + Math.random() * 0.6) / STARBURST_SCALE_DIV;
      const sp = this.scene.add
        .image(x, y, 'mod_fx_confetti_0')
        .setTint(col)
        .setScale(baseScale)
        .setDepth(RENDER_DEPTH.CONFETTI);
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 220;
      this.particles.push({
        sprite: sp,
        baseScale,
        flutterPhase: Math.random() * Math.PI * 2,
        flutterSpeed: 7 + Math.random() * 8,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 95,
        rotSpeed: (Math.random() - 0.5) * 9,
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
      const dragPow = Math.pow(p.drag, dt * 60);
      p.vx *= dragPow;
      p.rotSpeed *= Math.pow(0.975, dt * 60);
      p.sprite.x += p.vx * dt;
      p.sprite.y += p.vy * dt;
      p.sprite.rotation += p.rotSpeed * dt;
      // 3D tumbling cut-paper flutter (width narrows as scrap turns edge-on)
      if (p.baseScale) {
        p.flutterPhase += p.flutterSpeed * dt;
        p.sprite.setScale(
          p.baseScale * (0.28 + 0.72 * Math.abs(Math.cos(p.flutterPhase))),
          p.baseScale
        );
      }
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
