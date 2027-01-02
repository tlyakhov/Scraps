'use strict';

/**
 * Procedural Paper-Cutout Terrain Interior & Bedrock Painter.
 *
 * Bakes the static offscreen interior canvases clipped by Marching Squares contours:
 *  - Per-biome interior styles (soil strata, corrugated cardboard peeks, alpine ice,
 *    rebar concrete, staggered brick masonry, coastal damp earth, and faceted glass)
 *  - Deep bedrock strata canvas with smooth contour curves and modular rock/fossil stamps
 *  - Tight glass bounding box calculation (`computeGlassBounds`) for minimal GPU fill-rate
 */

import { WATER_Y } from '../../game/constants.js';
import { createSeededRng } from '../../game/terrainPhysics.js';
import { getPaperGrainCanvas } from '../paperPrimitives.js';
import { modularAssets } from '../modularAssetLoader.js';
import { TERRAIN_TILE_CONFIG } from './TerrainContourRenderer.js';

function makeOffscreen(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function traceSmoothClosed(ctx, pts) {
  ctx.beginPath();
  const n = pts.length;
  const last = pts[n - 1], first = pts[0];
  ctx.moveTo((last[0] + first[0]) * 0.5, (last[1] + first[1]) * 0.5);
  for (let i = 0; i < n; i++) {
    const p = pts[i], next = pts[(i + 1) % n];
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + next[0]) * 0.5, (p[1] + next[1]) * 0.5);
  }
  ctx.closePath();
}

function fillVGrad(ctx, x, y0, y1, w, rectH, stops, rectY = 0) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [pos, col] of stops) g.addColorStop(pos, col);
  ctx.fillStyle = g;
  ctx.fillRect(x, rectY, w, rectH);
}

export function drawCorrugatedPeekWindow(renderer, ctx, cx, cy, rx, ry, rng) {
  const pts = Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    const r = 0.8 + rng() * 0.36;
    return [cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r];
  });
  ctx.save();
  traceSmoothClosed(ctx, pts);
  ctx.strokeStyle = 'rgba(244, 236, 221, 0.52)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  traceSmoothClosed(ctx, pts);
  ctx.clip();
  ctx.fillStyle = renderer.theme.soilDeep;
  ctx.fillRect(cx - rx * 1.4, cy - ry * 1.4, rx * 2.8, ry * 2.8);
  for (let x = cx - rx * 1.4; x < cx + rx * 1.4; x += 8) {
    ctx.fillStyle = 'rgba(32, 18, 10, 0.24)';
    ctx.fillRect(x, cy - ry * 1.4, 3.5, ry * 2.8);
    ctx.fillStyle = 'rgba(255, 242, 220, 0.1)';
    ctx.fillRect(x + 3.5, cy - ry * 1.4, 2, ry * 2.8);
  }
  ctx.strokeStyle = 'rgba(30, 18, 10, 0.35)';
  ctx.lineWidth = 3.2;
  ctx.translate(2, 3);
  traceSmoothClosed(ctx, pts);
  ctx.stroke();
  ctx.restore();
}


export function stampModularSvg(renderer, ctx, texKey, cx, cy, scale, rot) {
  const src = modularAssets.getCanvas(texKey);
  if (!src) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  const dw = (src.width / 1.5) * scale;
  const dh = (src.height / 1.5) * scale;
  ctx.drawImage(src, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}


export function paintSolidOutcrops(renderer, ctx) {
  const palettes = [
    ['#85807A', '#A7A198', '#625E58'],
    ['#80766F', '#A0948B', '#5D544E'],
    ['#757E87', '#96A0AA', '#545D66'],
  ];

  for (const rock of renderer.physics.solidOutcrops) {
    const [base, hi, shade] = palettes[rock.variant % palettes.length];
    const fillPoly = (verts, col) => {
      ctx.beginPath();
      verts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
    };
    ctx.save();
    traceSmoothClosed(ctx, rock.poly);
    ctx.fillStyle = base;
    ctx.fill();
    traceSmoothClosed(ctx, rock.poly);
    ctx.clip();
    fillPoly([
      [rock.cx - rock.rx * 1.2, rock.cy + rock.ry * 0.2],
      [rock.cx - rock.rx * 0.2, rock.cy - rock.ry * 1.2],
      [rock.cx + rock.rx * 0.4, rock.cy - rock.ry * 0.4],
      [rock.cx - rock.rx * 0.15, rock.cy + rock.ry * 0.25],
    ], hi);
    fillPoly([
      [rock.cx + rock.rx * 0.15, rock.cy - rock.ry * 0.5],
      [rock.cx + rock.rx * 1.3, rock.cy - rock.ry * 0.1],
      [rock.cx + rock.rx * 1.2, rock.cy + rock.ry * 1.2],
      [rock.cx - rock.rx * 0.25, rock.cy + rock.ry * 1.2],
    ], shade);
    ctx.strokeStyle = 'rgba(255, 250, 238, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rock.cx - rock.rx * 0.5, rock.cy - rock.ry * 0.2);
    ctx.lineTo(rock.cx + rock.rx * 0.15, rock.cy - rock.ry * 0.55);
    ctx.lineTo(rock.cx + rock.rx * 0.6, rock.cy + rock.ry * 0.25);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    traceSmoothClosed(ctx, rock.poly);
    ctx.strokeStyle = 'rgba(38, 24, 14, 0.28)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  }
}


export function buildSmoothContourPath(renderer, contours) {
  const path = new Path2D();
  for (const loop of contours) {
    const n = loop.length;
    if (n < 3) continue;
    const last = loop[n - 1];
    const first = loop[0];
    path.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
    for (let i = 0; i < n; i++) {
      const p = loop[i];
      const next = loop[(i + 1) % n];
      path.quadraticCurveTo(p.x, p.y, (p.x + next.x) * 0.5, (p.y + next.y) * 0.5);
    }
    path.closePath();
  }
  return path;
}


export function traceOpenCurve(renderer, ctx, pts, moveToStart = true) {
  const n = pts.length;
  if (n < 2) return;
  if (moveToStart) ctx.moveTo(pts[0].x, pts[0].y);
  else ctx.lineTo(pts[0].x, pts[0].y);
  for (let i = 1; i < n - 1; i++) {
    const p = pts[i];
    const next = pts[i + 1];
    ctx.quadraticCurveTo(p.x, p.y, (p.x + next.x) * 0.5, (p.y + next.y) * 0.5);
  }
  ctx.lineTo(pts[n - 1].x, pts[n - 1].y);
}

/**
 * Classic warm paper-cardboard soil texture (used by `grass`, `high_grass`, and fallback)
 * painted in world coordinates so cross-faded strips align seamlessly.
 */

export function paintSoilInterior(renderer, ctx, minX, maxX, H) {
  const spanW = maxX - minX;
  if (spanW <= 0) return;
  fillVGrad(ctx, minX, 320, H, spanW, H, [
    [0, renderer.theme.soilBase],
    [0.52, renderer.theme.soilStripe],
    [1, renderer.theme.soilDeep],
  ]);

  ctx.save();
  // Broad watercolor/gouache tonal washes across wide spans so hills have organic warmth
  for (let wx = Math.floor((minX - 360) / 360) * 360; wx <= maxX + 360; wx += 360) {
    const cy = 440 + Math.abs(Math.sin(wx * 0.005)) * 280;
    const rad = 220 + Math.abs(Math.cos(wx * 0.009)) * 120;
    const wash = ctx.createRadialGradient(wx, cy, 20, wx, cy, rad);
    const warm = Math.sin(wx * 0.013) >= 0;
    wash.addColorStop(0, warm ? 'rgba(255, 242, 214, 0.085)' : 'rgba(42, 24, 14, 0.085)');
    wash.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = wash;
    ctx.fillRect(Math.max(minX, wx - rad), Math.max(0, cy - rad), rad * 2, rad * 2);
  }

  // Layered torn-paper soil strata with subtle drop shadow + deckled cream top edge
  for (let band = 0; band < 5; band++) {
    const yBase = 540 + band * 135;
    const pts = [];
    for (let x = Math.floor(minX / 28) * 28; x <= maxX + 28; x += 28) {
      const y =
        yBase +
        Math.sin(x * 0.004 + band * 1.7) * 34 +
        Math.cos(x * 0.011 - band) * 14 +
        Math.sin(x * 0.037 + band * 2.3) * 2.5;
      pts.push([x, y]);
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0], H);
    for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.lineTo(pts[pts.length - 1][0], H);
    ctx.closePath();
    ctx.fillStyle = band % 2 === 0 ? 'rgba(54, 33, 18, 0.11)' : 'rgba(255, 245, 225, 0.055)';
    ctx.fill();

    // Soft cast shadow just below the torn edge + warm cream cut-paper seam highlight
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i][0], pts[i][1] + 2.6);
      else ctx.lineTo(pts[i][0], pts[i][1] + 2.6);
    }
    ctx.strokeStyle = 'rgba(38, 22, 12, 0.14)';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
      else ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.strokeStyle = 'rgba(255, 248, 232, 0.22)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Whisper-subtle diagonal kraft paper weave (low contrast so foreground Scraps pop cleanly)
  ctx.strokeStyle = 'rgba(48, 28, 16, 0.032)';
  ctx.lineWidth = 2.6;
  for (let i = Math.floor((minX - H * 0.35) / 16) * 16; i <= Math.ceil((maxX + H * 0.45) / 16) * 16; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i - H * 0.35, H);
    ctx.stroke();
  }
  ctx.restore();
}

const BIOME_INTERIOR_GRADS = {
  dirt: [260, [[0, '#B57B4E'], [0.55, '#9A633C'], [1, '#7D4E2E']]],
  shallow_water: [280, [[0, '#7E725E'], [0.45, '#665C4C'], [1, '#52493D']]],
  snow_ice: [240, [[0, '#B9D6E6'], [0.35, '#8FB5CA'], [0.75, '#7195AD'], [1, '#5A7B93']]],
  concrete: [240, [[0, '#A5ABB2'], [0.5, '#8D949C'], [1, '#727982']]],
};

export function paintBiomeInteriorStyle(renderer, ctx, biome, clipPath, x0, x1, rng) {
  const H = renderer.physics.height;
  const minX = Math.max(0, Math.floor(x0));
  const maxX = Math.min(renderer.physics.width, Math.ceil(x1));
  const spanW = maxX - minX;
  if (spanW <= 0) return;

  ctx.save();
  if (clipPath) ctx.clip(clipPath);
  const gradSpec = BIOME_INTERIOR_GRADS[biome];
  if (gradSpec) fillVGrad(ctx, minX, gradSpec[0], H, spanW, H, gradSpec[1]);

  const worldSeed = (renderer.physics.seed || 1337) >>> 0;
  const forEachWorldColumn = (colW, fn) => {
    const startCol = Math.floor(minX / colW);
    const endCol = Math.floor(maxX / colW);
    for (let col = startCol; col <= endCol; col++) {
      const colX = col * colW;
      const colRng = createSeededRng((worldSeed ^ Math.imul(col + 1024, 73856093)) >>> 0);
      fn(colX, colW, colRng);
    }
  };

  if (biome === 'dirt') {
    const startX = Math.floor(minX / 28) * 28;
    for (let b = 0; b < 5; b++) {
      ctx.fillStyle = b % 2 === 0 ? 'rgba(84, 42, 18, 0.14)' : 'rgba(246, 224, 194, 0.08)';
      ctx.beginPath();
      ctx.moveTo(startX, H);
      for (let x = startX; x <= maxX + 28; x += 28) ctx.lineTo(x, 420 + b * 145 + Math.sin(x * 0.009 + b) * 22);
      ctx.lineTo(maxX + 28, H);
      ctx.closePath();
      ctx.fill();
    }
    forEachWorldColumn(128, (colX, colW, colRng) => {
      for (let i = 0; i < 48; i++) {
        ctx.fillStyle = colRng() < 0.5 ? 'rgba(65, 36, 18, 0.22)' : 'rgba(235, 206, 174, 0.22)';
        ctx.beginPath();
        ctx.ellipse(
          colX + colRng() * colW,
          220 + colRng() * (H - 220),
          2 + colRng() * 3.5,
          1.5 + colRng() * 2.2,
          colRng() * 3,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    });
  } else if (biome === 'shallow_water') {
    ctx.strokeStyle = 'rgba(110, 178, 194, 0.16)';
    ctx.lineWidth = 4;
    const startX = Math.floor(minX / 36) * 36;
    for (let x = startX; x <= maxX + 36; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 220);
      ctx.quadraticCurveTo(x + 14, H * 0.55, x - 8, H);
      ctx.stroke();
    }
  } else if (biome === 'snow_ice') {
    ctx.fillStyle = 'rgba(240, 250, 255, 0.15)';
    const startX = Math.floor((minX - 240) / 72) * 72;
    for (let x = startX; x <= maxX + 240; x += 72) {
      ctx.beginPath();
      ctx.moveTo(x, 140);
      ctx.lineTo(x + 42, 140);
      ctx.lineTo(x - 160, H);
      ctx.lineTo(x - 200, H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1.6;
    forEachWorldColumn(128, (colX, colW, colRng) => {
      for (let i = 0; i < 5; i++) {
        const cx = colX + colRng() * colW;
        const cy = 240 + colRng() * (H - 300);
        ctx.beginPath();
        ctx.moveTo(cx - 24, cy - 10);
        ctx.lineTo(cx, cy + 4);
        ctx.lineTo(cx + 22, cy - 14);
        ctx.stroke();
      }
    });
  } else if (biome === 'concrete') {
    const panelW = 112, panelH = 74;
    // Per-panel subtle cast-cardstock tonal variation (quiet contrast behind Scraps)
    for (let row = 0, y = 160; y < H; row++, y += panelH) {
      const rowShift = (row % 2) * (panelW * 0.5);
      for (let col = Math.floor((minX - rowShift) / panelW) - 1; col * panelW + rowShift < maxX + panelW; col++) {
        const px = col * panelW + rowShift;
        const shade = Math.sin(row * 19.3 + col * 37.7);
        if (Math.abs(shade) > 0.25) {
          ctx.fillStyle = shade > 0 ? 'rgba(255, 253, 248, 0.045)' : 'rgba(34, 40, 48, 0.055)';
          ctx.fillRect(px + 2, y + 2, panelW - 4, panelH - 4);
        }
        // Soft recessed formwork seam & tie-rod dimples
        ctx.strokeStyle = 'rgba(48, 54, 62, 0.18)';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(px, y, panelW, panelH);
        ctx.strokeStyle = 'rgba(255, 252, 246, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + 1, y + 1.5);
        ctx.lineTo(px + panelW - 1, y + 1.5);
        ctx.stroke();

        ctx.fillStyle = 'rgba(42, 48, 56, 0.26)';
        ctx.beginPath();
        ctx.arc(px + 14, y + 14, 2.2, 0, Math.PI * 2);
        ctx.arc(px + panelW - 14, y + 14, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // World-locked deterministic fissures & speckles (never shift on pan/zoom redraw!)
    ctx.strokeStyle = 'rgba(46, 52, 60, 0.22)';
    ctx.lineWidth = 1.1;
    forEachWorldColumn(128, (colX, colW, colRng) => {
      for (let i = 0; i < 3; i++) {
        const cx = colX + colRng() * colW;
        const cy = 220 + colRng() * (H - 260);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + (colRng() - 0.5) * 28, cy + 12 + colRng() * 18);
        ctx.lineTo(cx + (colRng() - 0.5) * 34, cy + 28 + colRng() * 20);
        ctx.stroke();
      }
      for (let i = 0; i < 44; i++) {
        ctx.fillStyle = colRng() < 0.5 ? 'rgba(245, 248, 250, 0.13)' : 'rgba(42, 47, 54, 0.13)';
        ctx.fillRect(colX + colRng() * colW, 180 + colRng() * (H - 180), 2.1, 2.1);
      }
    });
  } else if (biome === 'brick') {
    // Quieter weathered limestone mortar so characters read crisply over brick walls
    ctx.fillStyle = '#D5C6B2';
    ctx.fillRect(minX, 0, spanW, H);
    const brickW = 46, brickH = 20, mortar = 2.8;
    const brickTones = ['#B45D45', '#A8533D', '#BE684F', '#9B4A36', '#B86249', '#AC5842'];
    for (let row = 0; row * brickH < H; row++) {
      const y = row * brickH;
      const offset = (row % 2) * (brickW * 0.5) + ((row * 7) % 5) - 2;
      for (let col = Math.floor((minX - offset) / brickW) - 1; col <= Math.ceil((maxX - offset) / brickW) + 1; col++) {
        const h = Math.abs(Math.sin(row * 17.1 + col * 31.7));
        const x = col * brickW + offset;
        const bw = brickW - mortar;
        const bh = brickH - mortar;
        const bx = x + mortar * 0.5;
        const by = y + mortar * 0.5;
        ctx.fillStyle = brickTones[Math.abs((row * 17 + col * 31) % brickTones.length)];
        ctx.fillRect(bx, by, bw, bh);
        // Subtle cut-paper top-left key highlight & bottom-right thickness shade per brick
        ctx.fillStyle = h > 0.65 ? 'rgba(255, 246, 232, 0.16)' : 'rgba(255, 244, 228, 0.10)';
        ctx.fillRect(bx, by, bw, 2.4);
        ctx.fillStyle = 'rgba(42, 18, 10, 0.14)';
        ctx.fillRect(bx, by + bh - 2.2, bw, 2.2);
      }
    }
    // Gentle vertical weathering gradient & subtle mortar dust washes
    fillVGrad(ctx, minX, 280, H, spanW, H, [[0, 'rgba(30, 14, 8, 0.0)'], [1, 'rgba(30, 14, 8, 0.24)']]);
  } else {
    renderer._paintSoilInterior(ctx, minX, maxX, H);
  }
  ctx.restore();
}

/**
 * Pre-renders the sculpted origami basalt/slate Bedrock layer sitting just above the water
 * and smoothly fading upward into whatever biome pattern lies above it!
 */

export function bakeBedrockCanvas(renderer, rng) {
  const W = renderer.physics.width;
  const H = renderer.physics.height;
  const wy = renderer.physics.waterY || WATER_Y;
  const { canvas: maskCanvas, offsetY, height: h } = renderer.bedrockMask;

  const { canvas, ctx } = makeOffscreen(W, h);
  const isAlpine = renderer.theme.id === 'alpine' || renderer.theme.id === 'coastal';
  const isAutumn = renderer.theme.id === 'autumn';
  fillVGrad(ctx, 0, 0, h, W, h, [
    [0, isAlpine ? '#516072' : isAutumn ? '#5D524E' : '#555863'],
    [0.55, isAlpine ? '#3B4858' : isAutumn ? '#453C39' : '#3E414B'],
    [1, isAlpine ? '#252F3B' : isAutumn ? '#2E2726' : '#292C34'],
  ]);

  // 1. Undulating layered shale/slate strata shelves following the hard bedrock horizon wave!
  ctx.save();
  for (let s = 0; s < 4; s++) {
    const strataDepth = 12 + s * 38;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= W; x += 24) {
      const ridge =
        renderer.getBedrockTopY(x) -
        offsetY +
        strataDepth +
        Math.sin(x * 0.0075 + s * 1.8 + renderer.bedrockPhase) * 10 +
        Math.cos(x * 0.019 - s * 1.1) * 4;
      ctx.lineTo(x, ridge);
    }
    ctx.lineTo(W, h);
    ctx.closePath();
    ctx.fillStyle = s % 2 === 0 ? 'rgba(14, 16, 22, 0.22)' : 'rgba(220, 230, 245, 0.06)';
    ctx.fill();
    ctx.strokeStyle = s % 2 === 0 ? 'rgba(232, 240, 252, 0.12)' : 'rgba(16, 18, 26, 0.24)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
  ctx.restore();

  // 2. Interlocking folded-paper angular basalt rock slabs undulating organically with bedrockTopY(x)!
  ctx.save();
  const rowOffsets = [16, 58, 102, 146];
  for (let r = 0; r < rowOffsets.length; r++) {
    let cx = -30 + (r % 2) * 46;
    const depthAlpha = 1.0;
    while (cx < W + 70) {
      const bw = 62 + rng() * 62;
      const bh = 42 + rng() * 20;
      const midX = cx + bw * 0.5;
      const localHorizon = renderer.getBedrockTopY(midX) - offsetY;
      const midY = localHorizon + rowOffsets[r] + (rng() - 0.5) * 16;
      if (midY - bh > h + 20) {
        cx += bw - 6;
        continue;
      }
      const tilt = (rng() - 0.5) * 8;
      const pts = [
        [cx + rng() * 10, midY - bh * 0.40 + tilt],
        [midX - bw * 0.12 + rng() * 16, midY - bh * 0.54],
        [cx + bw - rng() * 10, midY - bh * 0.36 - tilt],
        [cx + bw - rng() * 6, midY + bh * 0.36 - tilt * 0.5],
        [midX + bw * 0.08 - rng() * 16, midY + bh * 0.52],
        [cx + rng() * 8, midY + bh * 0.38 + tilt * 0.5],
      ];

      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      const shadeVar = rng();
      ctx.fillStyle =
        shadeVar < 0.33
          ? `rgba(22, 24, 32, ${(0.22 * depthAlpha).toFixed(3)})`
          : shadeVar < 0.66
            ? `rgba(195, 206, 224, ${(0.08 * depthAlpha).toFixed(3)})`
            : `rgba(60, 66, 78, ${(0.18 * depthAlpha).toFixed(3)})`;
      ctx.fill();

      // Sunlit top-left origami planar facet
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.lineTo(midX, midY + 2);
      ctx.closePath();
      ctx.fillStyle = `rgba(232, 240, 252, ${(0.11 * depthAlpha).toFixed(3)})`;
      ctx.fill();

      // Crisp dark geological fissure crack (softer in upper transition zone!)
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.strokeStyle = `rgba(12, 14, 20, ${(0.32 * depthAlpha).toFixed(3)})`;
      ctx.lineWidth = 2.0;
      ctx.stroke();

      // Fold ridge crease across rock face
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + 5, midY);
      ctx.lineTo(midX, midY + 2);
      ctx.lineTo(pts[2][0] - 5, midY - 2);
      ctx.strokeStyle = `rgba(240, 246, 255, ${(0.12 * depthAlpha).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      cx += bw - 6;
    }
  }

  // 3. Mineral quartz / obsidian rock speckles
  const speckCount = Math.round(W * 0.42);
  for (let i = 0; i < speckCount; i++) {
    const px = rng() * W;
    const py = rng() * h;
    const isQuartz = rng() < 0.48;
    ctx.fillStyle = isQuartz ? 'rgba(226, 236, 248, 0.24)' : 'rgba(12, 14, 18, 0.30)';
    ctx.beginPath();
    ctx.ellipse(px, py, 1.3 + rng() * 2.4, 1.0 + rng() * 1.6, rng() * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Damp coastal tide-line darkening right near waterY + subtle mossy/mineral edge
  const waterLocalY = wy - offsetY;
  if (waterLocalY > 0 && waterLocalY < h) {
    const dampG = ctx.createLinearGradient(0, Math.max(0, waterLocalY - 34), 0, Math.min(h, waterLocalY + 26));
    dampG.addColorStop(0, 'rgba(14, 22, 30, 0)');
    dampG.addColorStop(0.55, 'rgba(12, 22, 30, 0.34)');
    dampG.addColorStop(1, 'rgba(10, 18, 26, 0.52)');
    ctx.fillStyle = dampG;
    ctx.fillRect(0, Math.max(0, waterLocalY - 34), W, 62);

    // Subtle mineral sea-foam / coastal moss specks just above the waterline
    for (let i = 0; i < Math.round(W * 0.08); i++) {
      const px = rng() * W;
      const py = waterLocalY - 4 - rng() * 24;
      ctx.fillStyle = isAlpine ? 'rgba(216, 240, 252, 0.26)' : 'rgba(120, 152, 114, 0.24)';
      ctx.beginPath();
      ctx.ellipse(px, py, 3 + rng() * 6, 1.5 + rng() * 2.4, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Apply hard-edged bedrock silhouette mask
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(maskCanvas, 0, 0);
  ctx.restore();

  // Crisp cut-paper geological seam highlight & bevel along the hard top edge of the bedrock
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, renderer.getBedrockTopY(0) - offsetY + 2.2);
  for (let x = 10; x <= W; x += 10) {
    ctx.lineTo(x, renderer.getBedrockTopY(x) - offsetY + 2.2);
  }
  ctx.strokeStyle = 'rgba(226, 234, 246, 0.34)';
  ctx.lineWidth = 2.0;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, renderer.getBedrockTopY(0) - offsetY);
  for (let x = 10; x <= W; x += 10) {
    ctx.lineTo(x, renderer.getBedrockTopY(x) - offsetY);
  }
  ctx.strokeStyle = 'rgba(16, 18, 26, 0.62)';
  ctx.lineWidth = 2.8;
  ctx.stroke();
  ctx.restore();

  return canvas;
}

/**
 * Pre-renders the opaque multi-biome interior texture once per map into an offscreen canvas
 * with silky feathered biome crossfades (no hard lines!) and a smooth Bedrock layer above water.
 */

export function bakeInteriorCanvas(renderer) {
  const W = renderer.physics.width;
  const H = renderer.physics.height;
  const artRng = createSeededRng(renderer.physics.seed + 77);

  const { canvas, ctx } = makeOffscreen(W, H);
  const zones = renderer.opaqueBlendZones;
  const F = renderer.biomeBlendHalfW;

  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (i === 0) {
      const rightEnd = zones.length > 1 ? Math.min(W, Math.ceil(z.x1 + F + 58)) : W;
      renderer._paintBiomeInteriorStyle(ctx, z.biome, null, 0, rightEnd, artRng);
    } else {
      const { canvas: maskCanvas, offsetX, width } = z.leftMask;
      const { canvas: strip, ctx: sCtx } = makeOffscreen(width, H);
      sCtx.save();
      sCtx.translate(-offsetX, 0);
      renderer._paintBiomeInteriorStyle(sCtx, z.biome, null, offsetX, offsetX + width, artRng);
      sCtx.restore();
      sCtx.save();
      sCtx.globalCompositeOperation = 'destination-in';
      sCtx.drawImage(maskCanvas, 0, 0);
      sCtx.restore();
      ctx.drawImage(strip, offsetX, 0);
    }
  }

  // 2. Corrugated peek windows, boulders & fossils inside organic earthen biomes (kept above bedrock!)
  const placedInterior = [];
  const isInsideSolidWithMargin = (cx, cy, radius) => {
    if (!renderer.physics.isSolid(cx, cy)) return false;
    const checkR = radius + 6;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (!renderer.physics.isSolid(cx + Math.cos(a) * checkR, cy + Math.sin(a) * checkR)) return false;
    }
    return true;
  };

  const tryPlaceInterior = (minX, maxX, minDepthBelowTop, boundRadius, padding = 16, earthyOnly = false, aboveBedrock = true) => {
    const wySurf = renderer.physics.waterY || WATER_Y;
    const clearR = boundRadius + padding;
    for (let attempt = 0; attempt < 30; attempt++) {
      const cx = minX + artRng() * (maxX - minX);
      const topY = renderer.physics.findTopGroundY(cx);
      const bedLimit = aboveBedrock ? renderer.getBedrockTopY(cx) - 18 : wySurf - 12;
      if (topY === null || topY > bedLimit - minDepthBelowTop - boundRadius - 10) continue;
      const minY = topY + minDepthBelowTop + boundRadius;
      const maxY = Math.min(wySurf - boundRadius - 12, bedLimit - boundRadius);
      if (maxY <= minY) continue;
      const cy = minY + artRng() * (maxY - minY);
      const b = renderer.physics.getBiomeAt(cx, cy);
      if (b === 'glass') continue;
      if (earthyOnly && (b === 'concrete' || b === 'brick')) continue;
      if (!isInsideSolidWithMargin(cx, cy, boundRadius)) continue;
      if (placedInterior.some((p) => Math.hypot(cx - p.x, cy - p.y) < clearR + p.r)) continue;
      placedInterior.push({ x: cx, y: cy, r: clearR });
      return { x: cx, y: cy };
    }
    return null;
  };

  const scaleCount = Math.max(0.7, W / 2880);
  for (let i = 0; i < Math.round(14 * scaleCount); i++) {
    const rx = 30 + artRng() * 30;
    const ry = 18 + artRng() * 18;
    const pt = tryPlaceInterior(180, W - 180, 48, Math.max(rx, ry) * 1.18, 20, true, true);
    if (pt) renderer._drawCorrugatedPeekWindow(ctx, pt.x, pt.y, rx, ry, artRng);
  }

  const boulderFrames = modularAssets.getFrames('mod_terrain_boulder');
  for (let i = 0; i < Math.round(44 * scaleCount); i++) {
    const isLarge = i < 14;
    const scale = isLarge ? 0.65 + artRng() * 0.45 : 0.28 + artRng() * 0.3;
    const boundR = 30 * scale;
    const pt = tryPlaceInterior(140, W - 140, 34, boundR, 14, true, false);
    if (pt && boulderFrames.length) {
      const key = boulderFrames[Math.floor(artRng() * boulderFrames.length)];
      renderer._stampModularSvg(ctx, key, pt.x, pt.y, scale, (artRng() - 0.5) * 1.1);
    }
  }

  const fossilFrames = modularAssets.getFrames('mod_terrain_fossil');
  for (let i = 0; i < Math.round(10 * scaleCount); i++) {
    const scale = 0.75 + artRng() * 0.45;
    const pt = tryPlaceInterior(200, W - 200, 85, 19 * scale, 22, true, true);
    if (pt && fossilFrames.length) {
      renderer._stampModularSvg(ctx, fossilFrames[0], pt.x, pt.y, scale, artRng() * Math.PI * 2);
    }
  }

  // 3. Sculpted Bedrock layer just above the water smoothly fading upward into the biome patterns!
  const bedrockCanvas = renderer._bakeBedrockCanvas(createSeededRng(renderer.physics.seed + 515));
  renderer.bedrockCanvas = bedrockCanvas;
  ctx.drawImage(bedrockCanvas, 0, renderer.bedrockMask.offsetY);

  // 4. Floating island ledges keep their own clean per-ledge biome interior (well above bedrock!)
  for (const l of renderer.physics.floatingLedges) {
    if (l.biome && l.biome !== 'glass') {
      renderer._paintBiomeInteriorStyle(
        ctx,
        l.biome,
        renderer._buildLedgeBoxPath(l),
        l.lx - l.lw - 14,
        l.lx + l.lw + 14,
        artRng
      );
    }
  }

  // 4b. Custom-level painted biome stamps
  for (const st of renderer.physics.customBiomeStamps || []) {
    if (st.biome && st.biome !== 'glass') {
      const halfSpan = st.shape === 'rect' ? Math.hypot(st.w, st.h) * 0.5 + 12 : (st.r || 48) + 12;
      renderer._paintBiomeInteriorStyle(
        ctx,
        st.biome,
        renderer._buildCustomStampPath(st, 8),
        st.x - halfSpan,
        st.x + halfSpan,
        artRng
      );
    }
  }

  renderer._paintSolidOutcrops(ctx);

  const grainPat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
  if (grainPat) {
    ctx.fillStyle = grainPat;
    ctx.fillRect(0, 0, W, H);
  }

  return canvas;
}

/**
 * Pre-renders the faceted translucent crystal-glass interior fed into our WebGL Glass Shader!
 */

export function bakeGlassBaseCanvas(renderer) {
  const W = renderer.physics.width;
  const H = renderer.physics.height;
  const rng = createSeededRng(renderer.physics.seed + 909);

  const { canvas, ctx } = makeOffscreen(W, H);
  fillVGrad(ctx, 0, 200, H, W, H, [[0, '#CCF4FF'], [0.45, '#89D8EE'], [1, '#4EAAC9']]);

  // Geometric faceted crystal glass planes
  for (let x = -180; x < W + 240; x += 86) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 48, 0);
    ctx.lineTo(x - 190, H);
    ctx.lineTo(x - 245, H);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x + 48, 0);
    ctx.lineTo(x + 86, 0);
    ctx.lineTo(x + 260, H);
    ctx.lineTo(x + 220, H);
    ctx.closePath();
    ctx.fillStyle = 'rgba(195, 232, 255, 0.14)';
    ctx.fill();
  }

  // Crisp etched facet hairline cracks & specular stars
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < Math.round((W / 2880) * 65); i++) {
    const cx = rng() * W;
    const cy = 180 + rng() * (H - 220);
    const r = 24 + rng() * 54;
    const a = rng() * Math.PI;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * r, cy - Math.sin(a) * r);
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.stroke();
  }

  return canvas;
}


export function computeGlassBounds(renderer, W, H) {
  // Custom levels may paint glass anywhere interactively in the editor
  if (renderer.physics.customLevel) {
    return { x0: 0, y0: 0, x1: W, y1: H, w: W, h: H };
  }
  const pad = renderer.biomeBlendHalfW + TERRAIN_TILE_CONFIG.GLASS_BOUNDS_PAD_PX;
  let minX = W;
  let maxX = 0;
  for (const z of renderer.physics.biomeZones || []) {
    if (z.biome === 'glass') {
      if (z.x0 - pad < minX) minX = z.x0 - pad;
      if (z.x1 + pad > maxX) maxX = z.x1 + pad;
    }
  }
  for (const l of renderer.physics.floatingLedges || []) {
    if (l.biome === 'glass') {
      if (l.lx - l.lw - pad < minX) minX = l.lx - l.lw - pad;
      if (l.lx + l.lw + pad > maxX) maxX = l.lx + l.lw + pad;
    }
  }
  for (const st of renderer.physics.customBiomeStamps || []) {
    if (st.biome === 'glass') {
      const span = st.shape === 'rect' ? Math.hypot(st.w, st.h) * 0.5 : st.r || 48;
      if (st.x - span - pad < minX) minX = st.x - span - pad;
      if (st.x + span + pad > maxX) maxX = st.x + span + pad;
    }
  }
  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(W, Math.ceil(maxX));
  const maxGlassW = 3840;
  if (x1 <= x0 + 8) {
    const cw = Math.min(W, maxGlassW);
    return { x0: 0, y0: 0, x1: cw, y1: H, w: cw, h: H };
  }
  const clampedX1 = x1 - x0 > maxGlassW ? x0 + maxGlassW : x1;
  // Also crop vertically above the highest solid terrain in [x0..clampedX1] so empty sky never runs GlassShader!
  const topSolidY = renderer.physics.getColumnMinY ? renderer.physics.getColumnMinY(x0, clampedX1) : 0;
  const y0 = Math.max(0, Math.min(H - 64, Math.floor(topSolidY - 32)));
  return { x0, y0, x1: clampedX1, y1: H, w: clampedX1 - x0, h: H - y0 };
}

