'use strict';

/**
 * Terrain Alpha Mask & Biome Seam Baker.
 *
 * Pre-computes offscreen alpha masks used during terrain interior baking and
 * Marching Squares compositing:
 *  - Smoothstep (`3t^2 - 2t^3`) feather gradients so biome transitions never show hard bands
 *  - Bedrock silhouette mask (`getBedrockTopY`, `bakeBedrockMask`)
 *  - Organic sinusoidal left-seam masks between adjacent biome columns
 *  - Translucent Prismatic Glass alpha mask (`bakeGlassMaskCanvas`)
 *  - Vector Path2D builders for custom level stamps, biome zones, and ledges
 */

import { WATER_Y } from '../../game/constants.js';
import { createSeededRng } from '../../game/terrainPhysics.js';

export function addSmoothstepStops(renderer, grad, fromAlpha, toAlpha) {
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const s = t * t * (3 - 2 * t);
    const a = fromAlpha + (toAlpha - fromAlpha) * s;
    grad.addColorStop(t, `rgba(255, 255, 255, ${a.toFixed(4)})`);
  }
}

/**
 * Organic geological bedrock top horizon undulating just above the waterline.
 */

export function getBedrockTopY(renderer, x) {
  const wy = renderer.physics.waterY || WATER_Y;
  const bandH = Math.max(42, Math.min(64, Math.round(52 * (renderer.physics.height / 1280))));
  const p = renderer.bedrockPhase;
  return (
    wy -
    bandH +
    Math.sin(x * 0.0046 + p) * 18 +
    Math.cos(x * 0.0112 - p * 0.7) * 9 +
    Math.sin(x * 0.023 + p * 1.4) * 4
  );
}

/**
 * Pre-bakes a crisp, hard-edged organic silhouette mask for the bedrock layer right above the water.
 */

export function bakeBedrockMask(renderer) {
  const W = renderer.physics.width;
  const H = renderer.physics.height;
  const wy = renderer.physics.waterY || WATER_Y;
  const bandH = Math.max(42, Math.min(64, Math.round(52 * (H / 1280))));
  const offsetY = Math.max(0, Math.floor(wy - bandH - 42));
  const h = Math.max(1, H - offsetY);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, renderer.getBedrockTopY(0) - offsetY);
  const step = 10;
  for (let x = step; x < W; x += step) {
    ctx.lineTo(x, renderer.getBedrockTopY(x) - offsetY);
  }
  ctx.lineTo(W, renderer.getBedrockTopY(W) - offsetY);
  ctx.lineTo(W, h);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  return { canvas, offsetY, height: h };
}

/**
 * Builds a smooth left-edge feathered alpha mask along the organic biome seam `seamLeftX`
 * covering `[offsetX, offsetX + width]` so adjacent biomes cross-fade cleanly with zero hard lines.
 */

export function bakeLeftSeamMask(renderer, seamLeftX, rightEndX, featherL) {
  const W = renderer.physics.width;
  const H = renderer.physics.height;
  const seamPad = 56;
  const offsetX = Math.max(0, Math.floor(seamLeftX - seamPad - featherL));
  const endX = Math.min(W, Math.ceil(rightEndX));
  const width = Math.max(1, endX - offsetX);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const rowStep = 6;
  for (let y = 0; y < H; y += rowStep) {
    const rh = Math.min(rowStep, H - y);
    const sx = seamLeftX - renderer.physics.getBiomeSeamOffset(y + rh * 0.5) - offsetX;
    const x0 = sx - featherL;
    const x1 = sx + featherL;

    if (x1 > 0 && x0 < width) {
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      renderer._addSmoothstepStops(g, 0, 1);
      ctx.fillStyle = g;
      const drawX0 = Math.max(0, x0);
      const drawX1 = Math.min(width, x1);
      if (drawX1 > drawX0) ctx.fillRect(drawX0, y, drawX1 - drawX0, rh);
    }
    if (x1 < width) {
      const solidX = Math.max(0, x1 - 0.5);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(solidX, y, width - solidX, rh);
    }
  }

  return { canvas, offsetX, width };
}

/**
 * Computes ordered opaque biome zones with shared smooth seams (extending seamlessly beneath
 * any adjacent glass transitions) and pre-bakes their feathered masks once per map.
 */

export function prepareBiomeBlendData(renderer) {
  const W = renderer.physics.width;
  const F = renderer.biomeBlendHalfW;
  const rawOpaque = renderer.physics.biomeZones.filter((z) => z.biome !== 'glass');

  if (rawOpaque.length === 0) {
    renderer.opaqueBlendZones = [
      { biome: 'grass', x0: 0, x1: W, seamLeftX: 0, featherL: 0, leftMask: null },
    ];
    return;
  }

  // Merge consecutive identical opaque biomes and expand across any sandwiched glass regions
  const merged = [];
  for (const z of rawOpaque) {
    const prev = merged[merged.length - 1];
    if (prev && prev.biome === z.biome) {
      prev.x1 = z.x1;
    } else {
      merged.push({ biome: z.biome, x0: z.x0, x1: z.x1 });
    }
  }

  merged[0].x0 = 0;
  merged[merged.length - 1].x1 = W;
  for (let i = 1; i < merged.length; i++) {
    const prev = merged[i - 1];
    const curr = merged[i];
    if (prev.x1 < curr.x0) {
      // Glass zone sat between prev and curr: put the hidden opaque handoff right at glass center!
      const mid = (prev.x1 + curr.x0) * 0.5;
      prev.x1 = mid;
      curr.x0 = mid;
    }
  }

  renderer.opaqueBlendZones = merged.map((z, idx) => {
    if (idx === 0) {
      return {
        biome: z.biome,
        x0: z.x0,
        x1: z.x1,
        seamLeftX: 0,
        featherL: 0,
        leftMask: null,
      };
    }
    const prev = merged[idx - 1];
    const featherL = Math.max(
      14,
      Math.min(F, (prev.x1 - prev.x0) * 0.42, (z.x1 - z.x0) * 0.42)
    );
    const nextRightPad = idx < merged.length - 1 ? F + 56 : 0;
    const rightEndX = Math.min(W, z.x1 + nextRightPad);
    const leftMask = renderer._bakeLeftSeamMask(z.x0, rightEndX, featherL);
    return {
      biome: z.biome,
      x0: z.x0,
      x1: z.x1,
      seamLeftX: z.x0,
      featherL,
      leftMask,
    };
  });
}

/**
 * Pre-bakes a smooth feathered alpha mask for translucent Prismatic Glass regions:
 *  - Smooth S-curve horizontal crossfade where glass meets neighboring biomes
 *  - Smooth vertical fade into solid rocky Bedrock just above the water
 *  - Crisp inclusion of glass floating ledges & protection of opaque floating ledges
 */

export function bakeGlassMaskCanvas(renderer) {
  if (!renderer.hasGlass) return null;
  const W = renderer.physics.width;
  const H = renderer.physics.height;
  const F = renderer.biomeBlendHalfW;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const zones = renderer.physics.biomeZones;
  const rowStep = 6;

  for (let zi = 0; zi < zones.length; zi++) {
    const z = zones[zi];
    if (z.biome !== 'glass') continue;

    const leftIsOther = zi > 0 && zones[zi - 1].biome !== 'glass';
    const rightIsOther = zi < zones.length - 1 && zones[zi + 1].biome !== 'glass';
    const featherL = leftIsOther
      ? Math.max(14, Math.min(F, (z.x1 - z.x0) * 0.4, (zones[zi - 1].x1 - zones[zi - 1].x0) * 0.4))
      : 0;
    const featherR = rightIsOther
      ? Math.max(14, Math.min(F, (z.x1 - z.x0) * 0.4, (zones[zi + 1].x1 - zones[zi + 1].x0) * 0.4))
      : 0;

    for (let y = 0; y < H; y += rowStep) {
      const rh = Math.min(rowStep, H - y);
      const off = renderer.physics.getBiomeSeamOffset(y + rh * 0.5);
      const lx = leftIsOther ? z.x0 - off : 0;
      const rx = rightIsOther ? z.x1 - off : W;

      const solidL = leftIsOther ? lx + featherL : 0;
      const solidR = rightIsOther ? rx - featherR : W;

      if (leftIsOther && featherL > 0) {
        const gL = ctx.createLinearGradient(lx - featherL, 0, lx + featherL, 0);
        renderer._addSmoothstepStops(gL, 0, 1);
        ctx.fillStyle = gL;
        const dx0 = Math.max(0, lx - featherL);
        const dx1 = Math.min(W, Math.min(solidR, lx + featherL));
        if (dx1 > dx0) ctx.fillRect(dx0, y, dx1 - dx0, rh);
      }

      if (solidR > solidL) {
        ctx.fillStyle = '#FFFFFF';
        const sx0 = Math.max(0, solidL - (leftIsOther ? 0.5 : 0));
        const sx1 = Math.min(W, solidR + (rightIsOther ? 0.5 : 0));
        if (sx1 > sx0) ctx.fillRect(sx0, y, sx1 - sx0, rh);
      }

      if (rightIsOther && featherR > 0) {
        const gR = ctx.createLinearGradient(rx - featherR, 0, rx + featherR, 0);
        renderer._addSmoothstepStops(gR, 1, 0);
        ctx.fillStyle = gR;
        const dx0 = Math.max(0, Math.max(solidL, rx - featherR));
        const dx1 = Math.min(W, rx + featherR);
        if (dx1 > dx0) ctx.fillRect(dx0, y, dx1 - dx0, rh);
      }
    }
  }

  // Smoothly dissolve glass into solid rocky bedrock just above the waterline!
  if (renderer.bedrockMask) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(renderer.bedrockMask.canvas, 0, renderer.bedrockMask.offsetY);
    ctx.restore();
  }

  // Floating ledges retain crisp per-ledge glass vs opaque identity
  for (const l of renderer.physics.floatingLedges) {
    const box = renderer._buildLedgeBoxPath(l);
    ctx.save();
    if (l.biome === 'glass') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#FFFFFF';
      ctx.fill(box);
    } else if (l.biome) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fill(box);
    }
    ctx.restore();
  }

  // Apply player-painted custom biome stamps (glass adds to mask, opaque biomes carve out of glass mask)
  for (const st of renderer.physics.customBiomeStamps || []) {
    const p = renderer._buildCustomStampPath(st, 8);
    ctx.save();
    if (st.biome === 'glass') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#FFFFFF';
      ctx.fill(p);
    } else if (st.biome) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fill(p);
    }
    ctx.restore();
  }

  return canvas;
}


export function buildCustomStampPath(renderer, st, pad = 6) {
  const p = new Path2D();
  if (st.shape === 'rect') {
    const hw = st.w * 0.5 + pad;
    const hh = st.h * 0.5 + pad;
    const cos = Math.cos(st.angle || 0);
    const sin = Math.sin(st.angle || 0);
    const pts = [
      [st.x + (-hw * cos - -hh * sin), st.y + (-hw * sin + -hh * cos)],
      [st.x + (hw * cos - -hh * sin), st.y + (hw * sin + -hh * cos)],
      [st.x + (hw * cos - hh * sin), st.y + (hw * sin + hh * cos)],
      [st.x + (-hw * cos - hh * sin), st.y + (-hw * sin + hh * cos)],
    ];
    p.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]);
    p.closePath();
  } else {
    p.arc(st.x, st.y, (st.r || 48) + pad, 0, Math.PI * 2);
  }
  return p;
}

/**
 * Builds a smooth curved CLOCKWISE Path2D matching TerrainPhysics's organic biome zone seam!
 * (CW winding matches Path2D.rect() so overlapping zones & ledges always add positively under nonzero fill.)
 */

export function buildBiomeZonePath(renderer, zone) {
  const H = renderer.physics.height;
  const step = 28;
  const p = new Path2D();
  p.moveTo(zone.x0 - renderer.physics.getBiomeSeamOffset(0), 0);
  p.lineTo(zone.x1 - renderer.physics.getBiomeSeamOffset(0), 0);
  for (let y = step; y <= H + step; y += step) {
    const cy = Math.min(H, y);
    p.lineTo(zone.x1 - renderer.physics.getBiomeSeamOffset(cy), cy);
  }
  for (let y = H; y >= 0; y -= step) {
    p.lineTo(zone.x0 - renderer.physics.getBiomeSeamOffset(y), y);
  }
  p.closePath();
  return p;
}


export function buildLedgeBoxPath(renderer, ledge) {
  const p = new Path2D();
  p.rect(
    ledge.lx - ledge.lw - 14,
    ledge.ly - 26,
    (ledge.lw + 14) * 2,
    ledge.lh + 64
  );
  return p;
}

/**
 * Returns a single Path2D covering every `glass` biome zone & `glass` floating ledge, or null.
 */

export function buildGlassMaskPath(renderer) {
  if (!renderer.physics.hasGlassBiome()) return null;
  const path = new Path2D();
  for (const z of renderer.physics.biomeZones) {
    if (z.biome === 'glass') path.addPath(renderer._buildBiomeZonePath(z));
  }
  for (const l of renderer.physics.floatingLedges) {
    if (l.biome === 'glass') path.addPath(renderer._buildLedgeBoxPath(l));
  }
  return path;
}

