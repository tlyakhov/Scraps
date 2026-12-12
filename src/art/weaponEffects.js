'use strict';

import { RENDER_DEPTH } from '../game/constants.js';

const MELEE_OUTER_RADIUS = 38;
const MELEE_INNER_RADIUS = 42;
const MELEE_ARC_SPAN = 0.85;
const MELEE_INNER_ARC_SPAN = 0.7;
const MELEE_FADE_MS = 240;
const MELEE_SHAKE_MS = 150;
const MELEE_SHAKE_INTENSITY = 0.005;
const GEYSER_PLUME_COUNT = 8;
const GEYSER_PLUME_STEP_Y = 14;
const GEYSER_PLUME_TINT = 0xe6f4f7;
const FUSE_LABEL_OFFSET_Y = -20;
const GRAPPLE_ROPE_OUTLINE_COLOR = 0x5c3e26;
const GRAPPLE_ROPE_CORE_COLOR = 0xe5cca0;
const GRAPPLE_ANCHOR_RING_COLOR = 0xfaf3e3;
const SHOVEL_ARC_COLOR = 0xf5ecdc;
const SHOVEL_BLADE_FLASH_COLOR = 0xcfd8dd;
const SHOVEL_FX_FADE_MS = 220;

/**
 * Presentation helper for weapon-specific visual effects (melee arcs, airstrike
 * paper planes, projectile & mine sprites, fuse counters, and geyser plumes),
 * keeping Phaser rendering details out of WeaponSystem gameplay logic.
 */
export class WeaponEffectsPresenter {
  constructor(scene) {
    this.scene = scene;
  }

  playMeleeSwingArc(cx, cy, angle) {
    const g = this.scene.add.graphics().setDepth(RENDER_DEPTH.WEAPON_FX);
    g.lineStyle(9, 0xf7f1e3, 0.9);
    g.beginPath();
    g.arc(cx, cy, MELEE_OUTER_RADIUS, angle - MELEE_ARC_SPAN, angle + MELEE_ARC_SPAN);
    g.strokePath();
    g.lineStyle(4, 0xe7ba5e, 0.95);
    g.beginPath();
    g.arc(cx, cy, MELEE_INNER_RADIUS, angle - MELEE_INNER_ARC_SPAN, angle + MELEE_INNER_ARC_SPAN);
    g.strokePath();
    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      duration: MELEE_FADE_MS,
      onComplete: () => g.destroy(),
    });
  }

  playMeleeHitFeedback() {
    this.scene.cameras.main.shake(MELEE_SHAKE_MS, MELEE_SHAKE_INTENSITY);
  }

  createAirplaneSprite(x, y, dir) {
    return this.scene.add
      .image(x, y, 'proj_airplane')
      .setScale(0.95)
      .setFlipX(dir < 0)
      .setDepth(RENDER_DEPTH.AIRSTRIKE_RETICLE - 1);
  }

  createWalkerView(x, y, facing, fuse) {
    const sprite = this.scene.add
      .image(x, y, 'proj_zoomie')
      .setScale(0.82)
      .setFlipX(facing < 0)
      .setDepth(RENDER_DEPTH.PROJECTILE);

    const fuseText = this.scene.add
      .text(x, y + FUSE_LABEL_OFFSET_Y, `${Math.ceil(fuse)}`, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#3A2A20',
        backgroundColor: '#F7F1E3',
        padding: { x: 4, y: 1 },
      })
      .setOrigin(0.5)
      .setDepth(RENDER_DEPTH.AIM_OVERLAY);

    return { sprite, fuseText };
  }

  createProjectileView(texKey, x, y, fuse = null, scale = 0.76) {
    const sprite = this.scene.add
      .image(x, y, texKey)
      .setScale(scale)
      .setDepth(RENDER_DEPTH.PROJECTILE);

    let fuseText = null;
    if (fuse !== null && fuse !== undefined) {
      fuseText = this.scene.add
        .text(x, y + FUSE_LABEL_OFFSET_Y, `${Math.ceil(fuse)}`, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#3A2A20',
          backgroundColor: '#F7F1E3',
          padding: { x: 3, y: 1 },
        })
        .setOrigin(0.5)
        .setDepth(RENDER_DEPTH.AIM_OVERLAY);
    }

    return { sprite, fuseText };
  }

  syncFuseBadge(fuseText, x, y, fuseSec) {
    if (!fuseText) return;
    fuseText.setPosition(x, y + FUSE_LABEL_OFFSET_Y);
    fuseText.setText(`${Math.max(1, Math.ceil(fuseSec))}`);
  }

  createMineView(texKey, x, y) {
    const sprite = this.scene.add.image(x, y, texKey).setScale(0.7).setDepth(28);
    const indicator = this.scene.add.graphics().setDepth(29);
    return { sprite, indicator };
  }

  spawnGeyserPlume(x, y) {
    for (let k = 0; k < GEYSER_PLUME_COUNT; k++) {
      this.scene.spawnSmokePuff(
        x + (Math.random() - 0.5) * 28,
        y - k * GEYSER_PLUME_STEP_Y,
        0.55 + Math.random() * 0.3,
        GEYSER_PLUME_TINT
      );
    }
  }

  playShovelDigFx(cx, cy, angle, radius = 24) {
    const g = this.scene.add.graphics().setDepth(RENDER_DEPTH.WEAPON_FX);
    g.lineStyle(5, SHOVEL_ARC_COLOR, 0.85);
    g.beginPath();
    g.arc(cx, cy, radius * 0.9, angle - 0.72, angle + 0.72);
    g.strokePath();
    g.lineStyle(2.5, SHOVEL_BLADE_FLASH_COLOR, 0.95);
    g.beginPath();
    g.arc(cx, cy, radius * 1.12, angle - 0.52, angle + 0.52);
    g.strokePath();
    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      duration: SHOVEL_FX_FADE_MS,
      onComplete: () => g.destroy(),
    });
  }

  createGrappleView(x, y) {
    const ropeGfx = this.scene.add.graphics().setDepth(RENDER_DEPTH.PROJECTILE - 1);
    const hookSprite = this.scene.add
      .image(x, y, 'proj_grapple_hook')
      .setScale(0.84)
      .setDepth(RENDER_DEPTH.PROJECTILE);
    return { ropeGfx, hookSprite };
  }

  drawGrappleRope(ropeGfx, x0, y0, x1, y1, anchored = false, sag = 0) {
    if (!ropeGfx) return;
    ropeGfx.clear();

    const mx = (x0 + x1) * 0.5;
    const my = (y0 + y1) * 0.5 + (anchored ? 0 : sag);

    // Subtle paper twine shadow/outline + braided craft twine core
    const strokeRope = (width, color, alpha) => {
      ropeGfx.lineStyle(width, color, alpha);
      ropeGfx.beginPath();
      ropeGfx.moveTo(x0, y0);
      const segs = 12;
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const inv = 1 - t;
        const px = inv * inv * x0 + 2 * inv * t * mx + t * t * x1;
        const py = inv * inv * y0 + 2 * inv * t * my + t * t * y1;
        ropeGfx.lineTo(px, py);
      }
      ropeGfx.strokePath();
    };

    strokeRope(4.2, GRAPPLE_ROPE_OUTLINE_COLOR, 0.72);
    strokeRope(2.1, GRAPPLE_ROPE_CORE_COLOR, 0.96);

    if (anchored) {
      ropeGfx.fillStyle(GRAPPLE_ANCHOR_RING_COLOR, 0.9);
      ropeGfx.fillCircle(x1, y1, 4.5);
      ropeGfx.lineStyle(2, GRAPPLE_ROPE_OUTLINE_COLOR, 0.85);
      ropeGfx.strokeCircle(x1, y1, 5.5);
    }
  }
}
