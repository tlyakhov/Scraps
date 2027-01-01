'use strict';

/**
 * Zoom-Adaptive Vector-Crisp Terrain Renderer (`TerrainZoomRenderer.js`).
 *
 * At normal tactical zoom (`camZoom <= 1.25`), the chunked 1x terrain tile grid already
 * renders at >= 1:1 texel-to-pixel resolution with minimal cost.
 *
 * When the player zooms in (`camZoom >= 1.28`, up to 11x close-up), this module renders
 * the visible world rectangle (plus an 18% overscan margin) directly in vector space at
 * native screen pixel density (`ctx.scale(hdScale, hdScale)`) into ONE bounded offscreen
 * texture:
 *  - Exact Marching Squares quadratic vector contour clip (`_cachedClipPath`)
 *  - Procedural vector biome interiors (bricks, concrete panels, soil strata, outcrops, barriers)
 *  - Fine screen-resolution cardstock paper grain (never bloats into blocky pixels!)
 *  - Vector 2.5D biome surface ribbons and 5-layer torn-paper crater scars
 *  - Automatic pan-overscan reuse (0 ms/frame during small pans) and instant crater invalidation
 */

import { createSeededRng } from '../../game/terrainPhysics.js';
import { getPaperGrainCanvas } from '../paperPrimitives.js';
import {
  extractVisibleContourRuns,
  paintCraterScars,
} from './TerrainContourRenderer.js';

export const TERRAIN_ZOOM_CONFIG = Object.freeze({
  ACTIVATE_ZOOM: 1.28,
  DEACTIVATE_ZOOM: 1.18,
  OVERSCAN_FRAC: 0.18,
  MIN_OVERSCAN_PX: 24,
  ZOOM_DRIFT_REDRAW_FRAC: 0.12,
  MAX_HD_SCALE: 8.0,
  MAX_TEX_W: 1440,
  MAX_TEX_H: 864,
  TEX_SIZE_QUANT_PX: 64,
  HD_OVERLAY_DEPTH: 20.05,
});

/**
 * Pure cache planner for the zoom-adaptive HD vector terrain overlay.
 * Decides whether HD mode should be active, computes the overscanned world rectangle
 * and native `hdScale` capped within `maxTexW x maxTexH`, and determines if a vector
 * redraw is needed.
 */
export function computeTerrainZoomCachePlan({
  camZoom = 1,
  viewRect = null,
  worldW = 1920,
  worldH = 1080,
  terrainVersion = 0,
  cachedPlan = null,
  maxTexW = TERRAIN_ZOOM_CONFIG.MAX_TEX_W,
  maxTexH = TERRAIN_ZOOM_CONFIG.MAX_TEX_H,
} = {}) {
  const safeZoom = Number.isFinite(camZoom) && camZoom > 0 ? camZoom : 1;
  const wasActive = !!(cachedPlan && cachedPlan.active);
  const threshold = wasActive
    ? TERRAIN_ZOOM_CONFIG.DEACTIVATE_ZOOM
    : TERRAIN_ZOOM_CONFIG.ACTIVATE_ZOOM;

  if (safeZoom < threshold || !viewRect || viewRect.width <= 1 || viewRect.height <= 1) {
    return { active: false, needsRedraw: false };
  }

  // Clamp visible rect against world bounds to test containment cleanly at map edges
  const visX0 = Math.max(0, viewRect.x);
  const visY0 = Math.max(0, viewRect.y);
  const visX1 = Math.min(worldW, viewRect.x + viewRect.width);
  const visY1 = Math.min(worldH, viewRect.y + viewRect.height);
  if (visX1 <= visX0 + 2 || visY1 <= visY0 + 2) {
    return { active: false, needsRedraw: false };
  }

  // Reuse existing cached HD vector texture whenever camera remains inside its overscan
  // bounds, zoom has not drifted > 12%, and terrain geometry version has not changed!
  if (wasActive && cachedPlan.terrainVersion === terrainVersion) {
    const zoomDrift =
      Math.abs(safeZoom - cachedPlan.camZoom) / Math.max(0.5, cachedPlan.camZoom);
    const fitsX =
      (visX0 >= cachedPlan.x0 + 1 || cachedPlan.x0 <= 0) &&
      (visX1 <= cachedPlan.x1 - 1 || cachedPlan.x1 >= worldW);
    const fitsY =
      (visY0 >= cachedPlan.y0 + 1 || cachedPlan.y0 <= 0) &&
      (visY1 <= cachedPlan.y1 - 1 || cachedPlan.y1 >= worldH);
    if (zoomDrift <= TERRAIN_ZOOM_CONFIG.ZOOM_DRIFT_REDRAW_FRAC && fitsX && fitsY) {
      return { ...cachedPlan, needsRedraw: false };
    }
  }

  const padX = Math.max(
    TERRAIN_ZOOM_CONFIG.MIN_OVERSCAN_PX,
    viewRect.width * TERRAIN_ZOOM_CONFIG.OVERSCAN_FRAC
  );
  const padY = Math.max(
    TERRAIN_ZOOM_CONFIG.MIN_OVERSCAN_PX,
    viewRect.height * TERRAIN_ZOOM_CONFIG.OVERSCAN_FRAC
  );
  const x0 = Math.max(0, Math.floor(visX0 - padX));
  const y0 = Math.max(0, Math.floor(visY0 - padY));
  const x1 = Math.min(worldW, Math.ceil(visX1 + padX));
  const y1 = Math.min(worldH, Math.ceil(visY1 + padY));
  const worldSpanW = Math.max(2, x1 - x0);
  const worldSpanH = Math.max(2, y1 - y0);

  // Target native screen pixel density, cleanly bounded by max texture dimensions
  const maxScaleW = maxTexW / worldSpanW;
  const maxScaleH = maxTexH / worldSpanH;
  const hdScale = Math.max(
    1.1,
    Math.min(TERRAIN_ZOOM_CONFIG.MAX_HD_SCALE, safeZoom, maxScaleW, maxScaleH)
  );
  const texW = Math.max(2, Math.min(maxTexW, Math.ceil(worldSpanW * hdScale)));
  const texH = Math.max(2, Math.min(maxTexH, Math.ceil(worldSpanH * hdScale)));

  return {
    active: true,
    needsRedraw: true,
    camZoom: safeZoom,
    terrainVersion,
    x0,
    y0,
    x1,
    y1,
    worldSpanW,
    worldSpanH,
    hdScale,
    texW,
    texH,
  };
}

/**
 * Draws any placed wooden plank barriers directly in vector space at `hdScale`.
 */
function paintVectorWoodenBarriers(renderer, ctx, x0, y0, x1, y1) {
  const barriers = renderer.paintedBarriers;
  if (!barriers || barriers.length === 0) return;
  for (let i = 0; i < barriers.length; i++) {
    const b = barriers[i];
    const span = Math.hypot(b.length, b.thickness) * 0.5 + 16;
    if (b.cx + span < x0 || b.cx - span > x1 || b.cy + span < y0 || b.cy - span > y1) continue;
    renderer._drawWoodenBarrierVector(ctx, b);
  }
}

/**
 * Paints crisp vector procedural biome interiors for `[x0..x1, y0..y1]` directly at `hdScale`.
 */
function paintHdVectorInterior(renderer, ctx, plan) {
  const { x0, y0, x1, y1, worldSpanW, worldSpanH, hdScale, texW, texH } = plan;
  const H = renderer.physics.height;

  // 1. Start with the pre-baked interior as base so fossils/corrugated windows/bedrock preserve seamlessly
  if (renderer.interiorCanvas) {
    ctx.drawImage(
      renderer.interiorCanvas,
      x0, y0, worldSpanW, worldSpanH,
      x0, y0, worldSpanW, worldSpanH
    );
  }

  // 2. Re-paint procedural vector biome patterns (bricks, concrete panels, soil strata, dirt, snow)
  //    strictly inside the zoomed world slice so every seam & brick edge is vector-crisp!
  const zones = renderer.opaqueBlendZones || [];
  const F = renderer.biomeBlendHalfW || 24;
  if (zones.length === 1) {
    const z = zones[0];
    if (z.biome !== 'glass') {
      const rng = createSeededRng((renderer.physics.seed + 777 + Math.floor(x0 / 64) * 13) >>> 0);
      renderer._paintBiomeInteriorStyle(ctx, z.biome, null, x0 - 4, x1 + 4, rng);
    }
  } else if (zones.length > 1) {
    // Only overpaint crisp interior where a single biome dominates (avoiding seam artifacts)
    for (let zi = 0; zi < zones.length; zi++) {
      const z = zones[zi];
      if (z.biome === 'glass') continue;
      const safeX0 = zi === 0 ? 0 : z.x0 + F;
      const safeX1 = zi === zones.length - 1 ? renderer.physics.width : z.x1 - F;
      const cx0 = Math.max(x0 - 4, safeX0);
      const cx1 = Math.min(x1 + 4, safeX1);
      if (cx1 <= cx0 + 2) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx0, y0 - 4, cx1 - cx0, worldSpanH + 8);
      ctx.clip();
      const rng = createSeededRng((renderer.physics.seed + 777 + zi * 97) >>> 0);
      renderer._paintBiomeInteriorStyle(ctx, z.biome, null, cx0, cx1, rng);
      ctx.restore();
    }
  }

  // 3. Re-overlay crisp bedrock strata & vector outcrops + placed wooden barriers
  if (renderer.bedrockCanvas && renderer.bedrockMask) {
    const by0 = renderer.bedrockMask.offsetY;
    if (y1 > by0) {
      ctx.drawImage(renderer.bedrockCanvas, 0, by0);
    }
  }
  for (const l of renderer.physics.floatingLedges || []) {
    if (!l.biome || l.biome === 'glass') continue;
    if (l.lx + l.lw + 16 < x0 || l.lx - l.lw - 16 > x1) continue;
    renderer._paintBiomeInteriorStyle(
      ctx,
      l.biome,
      renderer._buildLedgeBoxPath(l),
      Math.max(x0 - 8, l.lx - l.lw - 14),
      Math.min(x1 + 8, l.lx + l.lw + 14),
      createSeededRng(renderer.physics.seed + 991)
    );
  }
  renderer._paintSolidOutcrops(ctx);
  paintVectorWoodenBarriers(renderer, ctx, x0, y0, x1, y1);

  // 4. Screen-density cardstock paper grain (keeps fiber texture crisp instead of magnified!)
  ctx.save();
  ctx.scale(1 / hdScale, 1 / hdScale);
  const grainPat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
  if (grainPat) {
    ctx.fillStyle = grainPat;
    ctx.fillRect(x0 * hdScale, y0 * hdScale, texW, texH);
  }
  ctx.restore();
}

/**
 * Updates the zoom-adaptive vector-crisp terrain overlay each frame.
 * Zero work when zoomed out (`camZoom < 1.28`) or panning within cached overscan bounds!
 */
export function updateTerrainZoomOverlay(renderer) {
  const cam = renderer.scene?.cameras?.main;
  if (!cam || !renderer._cachedContours || !renderer._cachedClipPath) return;

  const plan = computeTerrainZoomCachePlan({
    camZoom: cam.zoom,
    viewRect: cam.worldView,
    worldW: renderer.physics.width,
    worldH: renderer.physics.height,
    terrainVersion: renderer._terrainGeometryVersion || 0,
    cachedPlan: renderer._hdZoomPlan || null,
  });

  if (!plan.active) {
    if (renderer.hdZoomActive) {
      renderer.hdZoomActive = false;
      renderer._hdZoomPlan = null;
      if (renderer.hdZoomSprite) renderer.hdZoomSprite.setVisible(false);
      renderer._updateTileFrustumCulling();
    }
    return;
  }

  renderer.hdZoomActive = true;
  renderer._hdZoomPlan = plan;

  if (!plan.needsRedraw && renderer.hdZoomSprite && renderer.hdZoomSprite.visible) {
    return;
  }

  const key = renderer.hdZoomTexKey || 'terrain_hd_zoom';
  renderer.hdZoomTexKey = key;

  // Allocate or resize reusable HD canvas texture cleanly
  if (
    !renderer.hdZoomTex ||
    renderer.hdZoomTex.width !== plan.texW ||
    renderer.hdZoomTex.height !== plan.texH
  ) {
    if (renderer.hdZoomSprite) {
      renderer.hdZoomSprite.destroy();
      renderer.hdZoomSprite = null;
    }
    if (renderer.scene.textures.exists(key)) {
      renderer.scene.textures.remove(key);
    }
    renderer.hdZoomTex = renderer.scene.textures.createCanvas(key, plan.texW, plan.texH);
    renderer.hdZoomSprite = renderer.scene.add
      .image(plan.x0, plan.y0, key)
      .setOrigin(0, 0)
      .setDepth(TERRAIN_ZOOM_CONFIG.HD_OVERLAY_DEPTH);
    if (renderer._lastAppliedTintHex >= 0) {
      renderer.hdZoomSprite.setTint(renderer._lastAppliedTintHex);
    }
  }

  const ctx = renderer.hdZoomTex.getContext();
  ctx.clearRect(0, 0, plan.texW, plan.texH);

  ctx.save();
  ctx.scale(plan.hdScale, plan.hdScale);
  ctx.translate(-plan.x0, -plan.y0);
  ctx.clip(renderer._cachedClipPath, 'nonzero');

  // 1. Crisp vector biome interiors + outcrops + barriers + screen-density paper grain
  paintHdVectorInterior(renderer, ctx, plan);

  // 2. Crisp vector 5-layer torn-paper crater scars & 2.5D biome surface ribbons
  const { mainTopRuns, ledgeTopRuns, craterRuns } = extractVisibleContourRuns(
    renderer,
    renderer._cachedContours,
    plan
  );
  paintCraterScars(renderer, ctx, craterRuns);

  if (mainTopRuns.length > 0) {
    for (const run of mainTopRuns) {
      let segBiome = null;
      let segPts = [];
      const flushSeg = () => {
        if (segPts.length >= 2 && segBiome && segBiome !== 'glass') {
          renderer._drawBiomeSurfaceRibbon(ctx, segPts, segBiome);
        }
      };
      for (const pt of run.pts) {
        const b = renderer.physics.getBiomeAt(pt.x, pt.y + 4);
        if (segBiome !== null && b !== segBiome) {
          segPts.push(pt);
          flushSeg();
          segPts = [pt];
        } else {
          segPts.push(pt);
        }
        segBiome = b;
      }
      flushSeg();
    }
  }

  for (const item of ledgeTopRuns) {
    renderer._drawBiomeSurfaceRibbon(ctx, item.pts, item.biome);
  }

  // 3. Dissolve translucent glass biomes cleanly so Prismatic Glass shader shines through
  if (renderer.glassMaskCanvas) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(
      renderer.glassMaskCanvas,
      plan.x0, plan.y0, plan.worldSpanW, plan.worldSpanH,
      plan.x0, plan.y0, plan.worldSpanW, plan.worldSpanH
    );
    ctx.restore();
  }

  ctx.restore();
  renderer.hdZoomTex.refresh();

  renderer.hdZoomSprite
    .setPosition(plan.x0, plan.y0)
    .setDisplaySize(plan.worldSpanW, plan.worldSpanH)
    .setVisible(true);
  if (renderer._lastAppliedTintHex >= 0) {
    renderer.hdZoomSprite.setTint(renderer._lastAppliedTintHex);
  }

  // Hide 1x main tiles while the crisp HD overlay covers the screen (zero edge halo, zero overdraw!)
  renderer._updateTileFrustumCulling();
}

export function destroyTerrainZoomOverlay(renderer) {
  renderer.hdZoomActive = false;
  renderer._hdZoomPlan = null;
  if (renderer.hdZoomSprite) {
    renderer.hdZoomSprite.destroy();
    renderer.hdZoomSprite = null;
  }
  const key = renderer.hdZoomTexKey || 'terrain_hd_zoom';
  if (renderer.scene?.textures?.exists(key)) {
    renderer.scene.textures.remove(key);
  }
  renderer.hdZoomTex = null;
}
