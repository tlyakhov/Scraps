'use strict';

import { computeMipmapCanvasLayout } from './assetPixelUtils.js';

let cachedGrainCanvas = null;

function mixHexColor(hex, targetHex, t) {
  if (typeof hex !== 'string' || !hex.startsWith('#')) return hex;
  const parse = (s) => {
    const h = s.slice(1);
    const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
    const n = parseInt(full, 16);
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  };
  const [r1, g1, b1] = parse(hex);
  const [r2, g2, b2] = parse(targetHex);
  const r = Math.max(0, Math.min(255, Math.round(r1 + (r2 - r1) * t)));
  const g = Math.max(0, Math.min(255, Math.round(g1 + (g2 - g1) * t)));
  const b = Math.max(0, Math.min(255, Math.round(b1 + (b2 - b1) * t)));
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Generates a tileable subtle cardstock fiber texture canvas matching `assetPixelUtils`.
 */
export function getPaperGrainCanvas() {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 2200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.48;
    const alpha = 0.032 + rand() * 0.056;
    ctx.fillStyle = bright
      ? `rgba(255, 250, 238, ${alpha})`
      : `rgba(56, 38, 24, ${alpha})`;
    ctx.fillRect(x, y, 1 + rand() * 1.35, 1 + rand() * 1.35);
  }

  ctx.lineWidth = 0.75;
  for (let i = 0; i < 105; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const angle = rand() * Math.PI * 2;
    const len = 3 + rand() * 7.5;
    ctx.strokeStyle =
      rand() > 0.45 ? 'rgba(255, 249, 236, 0.095)' : 'rgba(68, 45, 28, 0.072)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    ctx.stroke();
  }

  cachedGrainCanvas = c;
  return c;
}

/**
 * Draws a closed path with unified cut-paper studio shading (matching SVG Scrap art):
 *  - 3-stop warm studio cardstock gradient (upper-left key light -> lower-right shade)
 *  - Crisp short paper-offset shadow (never fuzzy halo blur)
 *  - Cardstock fiber grain + subtle cut-paper sunlit rim (no straight fold lines or cartoon outlines)
 */
export function fillPaperShape(ctx, buildPath, fillColor, opts = {}) {
  const {
    shadow = true,
    shadowBlur = 1.6,
    shadowX = 1.6,
    shadowY = 2.1,
    shadowAlpha = 0.24,
    bevel = true,
    outline = false,
    outlineWidth = 1.45,
    grain = true,
    studioGrad = true,
  } = opts;

  // Compute unified top-left -> bottom-right studio cardstock gradient matching SVG Scraps
  let fillStyle = fillColor;
  if (studioGrad && typeof fillColor === 'string' && fillColor.startsWith('#')) {
    const cw = ctx.canvas?.width || 64;
    const ch = ctx.canvas?.height || 64;
    const grad = ctx.createLinearGradient(cw * 0.12, ch * 0.06, cw * 0.88, ch * 0.94);
    grad.addColorStop(0, mixHexColor(fillColor, '#FFF9EB', 0.20));
    grad.addColorStop(0.52, fillColor);
    grad.addColorStop(1, mixHexColor(fillColor, '#2A170C', 0.22));
    fillStyle = grad;
  }

  ctx.save();
  if (shadow) {
    ctx.shadowColor = `rgba(38, 23, 14, ${shadowAlpha})`;
    ctx.shadowBlur = Math.min(2.2, shadowBlur);
    ctx.shadowOffsetX = shadowX;
    ctx.shadowOffsetY = shadowY;
  }
  ctx.beginPath();
  buildPath(ctx);
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  buildPath(ctx);
  ctx.clip();

  if (grain) {
    const pat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    }
  }

  // Subtle cut-paper sunlit core bevel inside clip (matches applyPaperThicknessRim on SVGs)
  if (bevel) {
    ctx.save();
    ctx.translate(0.75, 0.75);
    ctx.beginPath();
    buildPath(ctx);
    ctx.strokeStyle = 'rgba(255, 250, 238, 0.34)';
    ctx.lineWidth = 1.15;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(-0.75, -0.75);
    ctx.beginPath();
    buildPath(ctx);
    ctx.strokeStyle = 'rgba(44, 26, 15, 0.14)';
    ctx.lineWidth = 1.0;
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  if (outline) {
    ctx.save();
    ctx.beginPath();
    buildPath(ctx);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(54, 34, 23, 0.44)';
    ctx.lineWidth = outlineWidth;
    ctx.stroke();
    ctx.restore();
  }
}

export function roundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function polyPath(ctx, pts) {
  if (!pts.length) return;
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
}

export function ellipsePath(ctx, cx, cy, rx, ry, rot = 0) {
  ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
}

export function drawPivotedLeg(ctx, pivotX, pivotY, w, h, angleRad, color, sockColor = null) {
  ctx.save();
  ctx.translate(pivotX, pivotY);
  ctx.rotate(angleRad);
  fillPaperShape(ctx, (c) => roundedRectPath(c, -w / 2, 0, w, h, Math.min(6, w / 2)), color, {
    shadowBlur: 3,
  });
  if (sockColor) {
    fillPaperShape(
      ctx,
      (c) => roundedRectPath(c, -w / 2, h - 7, w, 7, 2.5),
      sockColor,
      { shadow: false, bevel: false }
    );
  }
  ctx.restore();
}

export function getLegAngles(pose) {
  switch (pose) {
    case 'walk1':
      return { bBack: -0.44, bFront: 0.42, fBack: 0.46, fFront: -0.42, bodyDy: -3.5, bodyDx: 1, headRot: 0.05 };
    case 'walk2':
      return { bBack: 0.42, bFront: -0.42, fBack: -0.44, fFront: 0.46, bodyDy: -1.0, bodyDx: -1, headRot: -0.04 };
    case 'jump':
      return { bBack: 0.78, bFront: -0.68, fBack: 0.65, fFront: -0.82, bodyDy: -5.5, bodyDx: 0, headRot: -0.08 };
    case 'tumble1':
      return { bBack: 1.28, bFront: -1.24, fBack: 1.02, fFront: -1.08, bodyDy: -3.0, bodyDx: 0, headRot: -0.18 };
    case 'tumble2':
      return { bBack: 0.85, bFront: -1.42, fBack: 1.4, fFront: -0.78, bodyDy: -3.0, bodyDx: 0, headRot: 0.14 };
    case 'shoot':
      return { bBack: 0.25, bFront: -0.35, fBack: 0.18, fFront: -0.42, bodyDy: 2.0, bodyDx: -4.5, headRot: -0.1 };
    default:
      return { bBack: 0, bFront: 0, fBack: 0, fFront: 0, bodyDy: 0, bodyDx: 0, headRot: 0 };
  }
}

export function makeCanvasTexture(scene, key, w, h, drawFn, opts = null) {
  if (scene.textures.exists(key)) {
    scene.textures.remove(key);
  }
  const wantMipmap = !!(opts && opts.mipmap);
  const layout = wantMipmap ? computeMipmapCanvasLayout(w, h) : null;
  const texW = layout ? layout.pow2W : w;
  const texH = layout ? layout.pow2H : h;
  const tex = scene.textures.createCanvas(key, texW, texH);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, texW, texH);
  if (layout && layout.padded) {
    ctx.save();
    ctx.translate(layout.padX, layout.padY);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    drawFn(ctx, w, h);
    ctx.restore();
    const baseFrame = tex.get('__BASE');
    if (baseFrame && typeof baseFrame.setSize === 'function') {
      baseFrame.setSize(w, h, layout.padX, layout.padY);
    }
  } else {
    drawFn(ctx, w, h);
  }
  tex.refresh();
  return tex;
}
