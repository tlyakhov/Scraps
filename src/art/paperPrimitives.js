'use strict';

let cachedGrainCanvas = null;

/**
 * Generates a tileable subtle cardstock fiber texture canvas.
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

  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.5;
    const alpha = 0.025 + rand() * 0.045;
    ctx.fillStyle = bright
      ? `rgba(255, 250, 238, ${alpha})`
      : `rgba(60, 40, 25, ${alpha})`;
    ctx.fillRect(x, y, 1 + rand() * 1.4, 1 + rand() * 1.4);
  }

  ctx.lineWidth = 0.7;
  for (let i = 0; i < 75; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const angle = rand() * Math.PI * 2;
    const len = 3 + rand() * 7;
    ctx.strokeStyle =
      rand() > 0.45 ? 'rgba(255, 248, 235, 0.07)' : 'rgba(72, 48, 30, 0.055)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    ctx.stroke();
  }

  cachedGrainCanvas = c;
  return c;
}

/**
 * Draws a closed path with genuine cut-paper fill, cardstock grain,
 * subtle top-left cut bevel, and soft physical drop shadow.
 * Never draws black cartoon outlines.
 */
export function fillPaperShape(ctx, buildPath, fillColor, opts = {}) {
  const {
    shadow = true,
    shadowBlur = 4,
    shadowX = 2.2,
    shadowY = 3.2,
    shadowAlpha = 0.26,
    bevel = false,
    outline = false,
    outlineWidth = 1.45,
    grain = true,
    foldLine = null,
  } = opts;

  ctx.save();
  if (shadow) {
    ctx.shadowColor = `rgba(42, 28, 18, ${shadowAlpha})`;
    ctx.shadowBlur = shadowBlur;
    ctx.shadowOffsetX = shadowX;
    ctx.shadowOffsetY = shadowY;
  }
  ctx.beginPath();
  buildPath(ctx);
  ctx.fillStyle = fillColor;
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

  if (foldLine) {
    ctx.strokeStyle = 'rgba(255, 250, 238, 0.25)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(foldLine.x1, foldLine.y1);
    ctx.lineTo(foldLine.x2, foldLine.y2);
    ctx.stroke();
  }

  if (bevel) {
    ctx.save();
    ctx.translate(0.9, 0.9);
    ctx.beginPath();
    buildPath(ctx);
    ctx.strokeStyle = 'rgba(255, 253, 245, 0.40)';
    ctx.lineWidth = 1.35;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(-0.9, -0.9);
    ctx.beginPath();
    buildPath(ctx);
    ctx.strokeStyle = 'rgba(48, 32, 20, 0.14)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  // Crisp unified cut-paper outer edge matching Scrap & terrain prop SVG outlines (~1.05 world px)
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

export function makeCanvasTexture(scene, key, w, h, drawFn) {
  if (scene.textures.exists(key)) {
    scene.textures.remove(key);
  }
  const tex = scene.textures.createCanvas(key, w, h);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, w, h);
  drawFn(ctx, w, h);
  tex.refresh();
  return tex;
}
