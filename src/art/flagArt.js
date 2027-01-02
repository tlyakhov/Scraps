'use strict';

/**
 * Paper-Cutout Capture the Flag Renderer (`FlagArtRenderer`).
 *
 * Renders each team's home base pedestal, animated waving cardstock pennant on a wooden
 * dowel pole, dropped-flag auto-return countdown ring, and screen-edge directional
 * flag indicators when flags are off-camera across the 2x battlefield.
 */

import { RENDER_DEPTH, CTF_CONFIG } from '../game/constants.js';
import { FLAG_STATE } from '../sim/FlagSystem.js';

function parseHexColor(hexStr, fallback = 0xd65a47) {
  if (typeof hexStr === 'number') return hexStr;
  if (typeof hexStr !== 'string') return fallback;
  const clean = hexStr.replace('#', '');
  const n = parseInt(clean, 16);
  return Number.isFinite(n) ? n : fallback;
}

export class FlagArtRenderer {
  constructor(scene) {
    this.scene = scene;
    this.baseGfx = scene.add.graphics().setDepth(RENDER_DEPTH.FLAG - 0.5);
    this.flagGfx = scene.add.graphics().setDepth(RENDER_DEPTH.FLAG + 0.4);
    this.labels = new Map();
    this.elapsed = 0;
  }

  _ensureLabel(teamId, colorHex) {
    if (this.labels.has(teamId)) return this.labels.get(teamId);
    const lbl = this.scene.add
      .text(0, 0, 'FLAG', {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#FAF6EC',
        backgroundColor: colorHex || '#D65A47',
        padding: { x: 5, y: 2 },
      })
      .setOrigin(0.5, 1)
      .setDepth(RENDER_DEPTH.CHARACTER_TAG + 0.3);
    this.labels.set(teamId, lbl);
    return lbl;
  }

  update(dt, flagSystem, wind = 0) {
    if (!flagSystem) return;
    this.elapsed += dt;
    const bg = this.baseGfx;
    const fg = this.flagGfx;
    bg.clear();
    fg.clear();

    const cam = this.scene.cameras?.main;
    const invZ = 1 / Math.max(0.4, cam?.zoom || 1);
    const poleH = CTF_CONFIG.FLAG_POLE_HEIGHT_PX;
    const windDir = Math.abs(wind) > 12 ? Math.sign(wind) : 1;
    const waveSpeed = 4.5 + Math.min(6, Math.abs(wind) * 0.035);

    const activeTeams = new Set();

    for (const f of flagSystem.flags) {
      activeTeams.add(f.teamId);
      const col = parseHexColor(f.colorHex, 0xd65a47);

      // 1. Home base paper-cutout stand & capture pad (always visible even when flag is away)
      bg.fillStyle(0x4f3a2a, 0.28);
      bg.fillEllipse(f.baseX + 2, f.baseY + 2, 46, 12);
      bg.fillStyle(0xefe5d2, 0.96);
      bg.fillRoundedRect(f.baseX - 20, f.baseY - 7, 40, 10, 4);
      bg.fillStyle(col, 0.92);
      bg.fillRoundedRect(f.baseX - 15, f.baseY - 5, 30, 5, 2.5);
      // Subtle beacon ring when home flag is safe and ready for capture
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 3.4);
      if (f.state === FLAG_STATE.AT_BASE) {
        bg.lineStyle(2.0, col, 0.28 + pulse * 0.22);
        bg.strokeEllipse(f.baseX, f.baseY - 2, 54 + pulse * 6, 16 + pulse * 2);
      } else {
        // Dashed empty stand indicator when home flag is stolen/dropped
        bg.lineStyle(2.0, 0xd65a47, 0.45 + pulse * 0.35);
        bg.strokeCircle(f.baseX, f.baseY - 22, 16);
      }

      // 2. Flagpole & waving paper-cutout pennant at live flag position
      const isCarried = f.state === FLAG_STATE.CARRIED;
      const fx = f.x;
      const fy = f.y;
      const h = isCarried ? poleH * 0.78 : poleH;
      const tilt = isCarried ? -(f.carrier?.facing || 1) * 0.22 : 0;
      const topX = fx + Math.sin(tilt) * h;
      const topY = fy - Math.cos(tilt) * h;

      // Ground shadow (when standing or dropped)
      if (!isCarried) {
        fg.fillStyle(0x3a2a20, 0.22);
        fg.fillEllipse(fx + 4, fy + 2, 24, 7);
      }

      // Wooden paper dowel pole + brass finial ball
      fg.lineStyle(4.2, 0x6f4d32, 1);
      fg.beginPath();
      fg.moveTo(fx, fy);
      fg.lineTo(topX, topY);
      fg.strokePath();

      fg.lineStyle(1.6, 0xc7a373, 0.85);
      fg.beginPath();
      fg.moveTo(fx - 0.8, fy);
      fg.lineTo(topX - 0.8, topY);
      fg.strokePath();

      fg.fillStyle(0xf2ca63, 1);
      fg.fillCircle(topX, topY - 2, 4.2);

      // Waving swallowtail paper pennant
      const dir = isCarried ? -(f.carrier?.facing || 1) : windDir;
      const penW = isCarried ? 32 : 38;
      const penH = isCarried ? 19 : 23;
      const wave1 = Math.sin(this.elapsed * waveSpeed + f.baseX * 0.01) * 3.2;
      const wave2 = Math.cos(this.elapsed * waveSpeed * 1.15 + f.baseX * 0.01) * 4.2;

      // Pennant shadow layer
      fg.fillStyle(0x3a2a20, 0.2);
      fg.beginPath();
      fg.moveTo(topX + 2, topY + 4);
      fg.lineTo(topX + dir * (penW * 0.52) + 2, topY + 4 + wave1);
      fg.lineTo(topX + dir * penW + 2, topY + 3 + wave2);
      fg.lineTo(topX + dir * (penW * 0.74) + 2, topY + penH * 0.52 + wave1 * 0.8);
      fg.lineTo(topX + dir * penW + 2, topY + penH + 2 + wave2);
      fg.lineTo(topX + dir * (penW * 0.52) + 2, topY + penH + 2 + wave1);
      fg.lineTo(topX + 2, topY + penH + 2);
      fg.closePath();
      fg.fillPath();

      // Main colored paper pennant
      fg.fillStyle(col, 0.98);
      fg.beginPath();
      fg.moveTo(topX, topY + 2);
      fg.lineTo(topX + dir * (penW * 0.52), topY + 2 + wave1);
      fg.lineTo(topX + dir * penW, topY + 1 + wave2);
      fg.lineTo(topX + dir * (penW * 0.74), topY + penH * 0.5 + wave1 * 0.8);
      fg.lineTo(topX + dir * penW, topY + penH + wave2);
      fg.lineTo(topX + dir * (penW * 0.52), topY + penH + wave1);
      fg.lineTo(topX, topY + penH);
      fg.closePath();
      fg.fillPath();

      // Cream stitched diamond emblem on the pennant
      const embX = topX + dir * (penW * 0.34);
      const embY = topY + penH * 0.5 + wave1 * 0.55;
      fg.fillStyle(0xfaf4e6, 0.95);
      fg.beginPath();
      fg.moveTo(embX, embY - 5);
      fg.lineTo(embX + 5, embY);
      fg.lineTo(embX, embY + 5);
      fg.lineTo(embX - 5, embY);
      fg.closePath();
      fg.fillPath();

      // Dropped flag auto-return radial progress arc
      if (f.state === FLAG_STATE.DROPPED && flagSystem.autoReturnSec > 0) {
        const frac = Math.max(0, Math.min(1, f.dropTimer / flagSystem.autoReturnSec));
        fg.lineStyle(3.2, 0xfaf4e6, 0.9);
        fg.beginPath();
        fg.arc(fx, fy - h * 0.5, 22, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * frac);
        fg.strokePath();
      }

      // Floating constant-screen-size flag label badge
      const lbl = this._ensureLabel(f.teamId, f.colorHex);
      lbl.setScale(invZ);
      if (f.state === FLAG_STATE.CARRIED) {
        lbl.setText('⚑ CARRIED!');
        lbl.setPosition(topX, topY - 12 * invZ);
      } else if (f.state === FLAG_STATE.DROPPED) {
        lbl.setText(`⚑ ${Math.ceil(Math.max(0, f.dropTimer))}s`);
        lbl.setPosition(topX, topY - 10 * invZ);
      } else {
        lbl.setText(`⚑ ${f.teamName}`);
        lbl.setPosition(topX, topY - 10 * invZ);
      }
      lbl.setVisible(true);
    }

    for (const [tid, lbl] of this.labels.entries()) {
      if (!activeTeams.has(tid)) {
        lbl.destroy();
        this.labels.delete(tid);
      }
    }
  }

  destroy() {
    this.baseGfx?.destroy();
    this.flagGfx?.destroy();
    for (const lbl of this.labels.values()) lbl.destroy();
    this.labels.clear();
  }
}
