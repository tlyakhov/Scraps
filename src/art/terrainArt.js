'use strict';

/**
 * Multi-Biome Smooth Anti-Aliased Paper-Cutout Terrain Renderer (`TerrainArtRenderer`).
 *
 * Coordinates five focused terrain rendering collaborators under `src/art/terrain/`:
 *  - `TerrainMaskBaker.js`      — bedrock, biome seam, and glass alpha masks
 *  - `TerrainInteriorPainter.js`— procedural biome interiors, outcrops, and bedrock canvas
 *  - `TerrainContourRenderer.js`— Marching Squares surface ribbons, tile grid, and glass shader
 *  - `TerrainSceneryManager.js` — paper-cutout background scenery props and bird perches
 *  - `TerrainLightManager.js`   — landscape torches/lampposts and day/night lighting tint
 */

import { createSeededRng } from '../game/terrainPhysics.js';
import {
  addSmoothstepStops,
  getBedrockTopY,
  bakeBedrockMask,
  bakeLeftSeamMask,
  prepareBiomeBlendData,
  bakeGlassMaskCanvas,
  buildCustomStampPath,
  buildBiomeZonePath,
  buildLedgeBoxPath,
  buildGlassMaskPath,
} from './terrain/TerrainMaskBaker.js';
import {
  drawCorrugatedPeekWindow,
  stampModularSvg,
  paintSolidOutcrops,
  buildSmoothContourPath,
  traceOpenCurve,
  paintSoilInterior,
  paintBiomeInteriorStyle,
  bakeBedrockCanvas,
  bakeInteriorCanvas,
  bakeGlassBaseCanvas,
  computeGlassBounds,
} from './terrain/TerrainInteriorPainter.js';
import {
  TERRAIN_TILE_CONFIG,
  initTileGrid,
  syncTilesFromBackingCanvases,
  updateTileFrustumCulling,
  createGlassDisplay,
  findLedgeAt,
  redrawFromContours,
  drawBiomeSurfaceRibbon,
} from './terrain/TerrainContourRenderer.js';
import {
  spawnBackgroundSceneryProps,
  getBirdPerches,
} from './terrain/TerrainSceneryManager.js';
import {
  spawnLandscapeLights,
  setLightsExtinguished,
  setLightingTint,
} from './terrain/TerrainLightManager.js';
import {
  updateTerrainZoomOverlay,
  destroyTerrainZoomOverlay,
} from './terrain/TerrainZoomRenderer.js';

export class TerrainArtRenderer {
  constructor(scene, physics, theme) {
    this.scene = scene;
    this.physics = physics;
    this.theme = theme;
    this.shadowTexKey = 'terrain_shadow';
    this.mainTexKey = 'terrain_main';
    this.glassTexKey = 'terrain_glass';
    this.maskTexKey = 'terrain_solid_mask';
    this.shadowSprite = null;
    this.mainSprite = null;
    this.mainTiles = [];
    this.shadowTiles = [];
    this.mainCanvas = null;
    this.shadowCanvas = null;
    this.maskScale = TERRAIN_TILE_CONFIG.MASK_SCALE;
    this.maskW = 0;
    this.maskH = 0;
    this.glassBounds = null;
    this.glassDisplay = null;
    this.glassIsShader = false;
    this.interiorCanvas = null;
    this.glassBaseCanvas = null;
    this.glassMaskCanvas = null;
    this.bedrockMask = null;
    this.ribbonAccumCanvas = null;
    this.ribbonAccumCtx = null;
    this.surfaceScratchCanvas = null;
    this.surfaceScratchCtx = null;
    this.opaqueBlendZones = [];
    this.biomeBlendHalfW = Math.max(22, Math.min(34, Math.round(this.physics.width * 0.011)));
    this.bedrockPhase = createSeededRng(this.physics.seed + 313)() * Math.PI * 2;
    this.decorations = [];
    this.lights = [];
    this.animators = [];
    this.elapsedTime = 0;
    this.lightingRgb = [1, 1, 1];
    this._lastAppliedTintHex = -1;
    this._lastLightsExtinguishedTint = null;
    this._pendingDirtyRect = null;
    this.paintedBarriers = [];
    this.bedrockCanvas = null;
    this.hdZoomActive = false;
    this.hdZoomTex = null;
    this.hdZoomSprite = null;
    this._hdZoomPlan = null;
    this._cachedContours = null;
    this._cachedClipPath = null;
    this._terrainGeometryVersion = 0;

    this._initCanvases();
  }

  // --- Mask & Seam Baking Delegates ---
  _addSmoothstepStops(grad, fromAlpha, toAlpha) { return addSmoothstepStops(this, grad, fromAlpha, toAlpha); }
  getBedrockTopY(x) { return getBedrockTopY(this, x); }
  _bakeBedrockMask() { return bakeBedrockMask(this); }
  _bakeLeftSeamMask(seamLeftX, rightEndX, featherL) { return bakeLeftSeamMask(this, seamLeftX, rightEndX, featherL); }
  _prepareBiomeBlendData() { return prepareBiomeBlendData(this); }
  _bakeGlassMaskCanvas() { return bakeGlassMaskCanvas(this); }
  _buildCustomStampPath(st, pad = 6) { return buildCustomStampPath(this, st, pad); }
  _buildBiomeZonePath(zone) { return buildBiomeZonePath(this, zone); }
  _buildLedgeBoxPath(ledge) { return buildLedgeBoxPath(this, ledge); }
  _buildGlassMaskPath() { return buildGlassMaskPath(this); }

  // --- Interior & Bedrock Baking Delegates ---
  _drawCorrugatedPeekWindow(ctx, cx, cy, rx, ry, rng) { return drawCorrugatedPeekWindow(this, ctx, cx, cy, rx, ry, rng); }
  _stampModularSvg(ctx, texKey, cx, cy, scale, rot) { return stampModularSvg(this, ctx, texKey, cx, cy, scale, rot); }
  _paintSolidOutcrops(ctx) { return paintSolidOutcrops(this, ctx); }
  _buildSmoothContourPath(contours) { return buildSmoothContourPath(this, contours); }
  _traceOpenCurve(ctx, pts, moveToStart = true) { return traceOpenCurve(this, ctx, pts, moveToStart); }
  _paintSoilInterior(ctx, minX, maxX, H) { return paintSoilInterior(this, ctx, minX, maxX, H); }
  _paintBiomeInteriorStyle(ctx, biome, clipPath, x0, x1, rng) { return paintBiomeInteriorStyle(this, ctx, biome, clipPath, x0, x1, rng); }
  _bakeBedrockCanvas(rng) { return bakeBedrockCanvas(this, rng); }
  _bakeInteriorCanvas() { return bakeInteriorCanvas(this); }
  _bakeGlassBaseCanvas() { return bakeGlassBaseCanvas(this); }
  _computeGlassBounds(W, H) { return computeGlassBounds(this, W, H); }

  // --- Contour, Tile Grid & Glass Shader Delegates ---
  _initTileGrid(W, H) { return initTileGrid(this, W, H); }
  _syncTilesFromBackingCanvases(dirtyRect = null) { return syncTilesFromBackingCanvases(this, dirtyRect); }
  _updateTileFrustumCulling() { return updateTileFrustumCulling(this); }
  _createGlassDisplay() { return createGlassDisplay(this); }
  _findLedgeAt(x, y) { return findLedgeAt(this, x, y); }
  _redrawFromContours(dirtyRect = null) { return redrawFromContours(this, dirtyRect); }
  _drawBiomeSurfaceRibbon(ctx, run, biomeId) { return drawBiomeSurfaceRibbon(this, ctx, run, biomeId); }

  // --- Scenery & Landscape Light Delegates ---
  _spawnBackgroundSceneryProps(rng) { return spawnBackgroundSceneryProps(this, rng); }
  _spawnLandscapeLights(rng) { return spawnLandscapeLights(this, rng); }
  getBirdPerches() { return getBirdPerches(this); }
  setLightsExtinguished(extinguished, emitWisp = false) { return setLightsExtinguished(this, extinguished, emitWisp); }
  setLightingTint(tintHex, timeOfDayMeta = null) { return setLightingTint(this, tintHex, timeOfDayMeta); }

  _initCanvases() {
    const W = this.physics.width;
    const H = this.physics.height;

    if (this.scene.textures.exists(this.mainTexKey)) this.scene.textures.remove(this.mainTexKey);
    if (this.scene.textures.exists(this.shadowTexKey)) this.scene.textures.remove(this.shadowTexKey);
    if (this.scene.textures.exists(this.glassTexKey)) this.scene.textures.remove(this.glassTexKey);
    if (this.scene.textures.exists(this.maskTexKey)) this.scene.textures.remove(this.maskTexKey);

    // Offscreen backing canvases for clipped dirty-rect redraws + chunked WebGL tile uploads
    this.mainCanvas = document.createElement('canvas');
    this.mainCanvas.width = W;
    this.mainCanvas.height = H;
    this.mainCtx = this.mainCanvas.getContext('2d');

    this.shadowCanvas = document.createElement('canvas');
    this.shadowCanvas.width = W;
    this.shadowCanvas.height = H;
    this.shadowCtx = this.shadowCanvas.getContext('2d');

    // Half-resolution terrain solid mask for the downscaled WebGL lighting/shadow shader (4x smaller upload!)
    this.maskW = Math.max(64, Math.ceil(W * this.maskScale));
    this.maskH = Math.max(64, Math.ceil(H * this.maskScale));
    this.maskTex = this.scene.textures.createCanvas(this.maskTexKey, this.maskW, this.maskH);
    this.maskCtx = this.maskTex.getContext();

    this._initTileGrid(W, H);

    this.bedrockMask = this._bakeBedrockMask();
    this._prepareBiomeBlendData();

    this.hasGlass = this.physics.hasGlassBiome();
    if (this.hasGlass) {
      this.glassBounds = this._computeGlassBounds(W, H);
      this.glassTex = this.scene.textures.createCanvas(
        this.glassTexKey,
        this.glassBounds.w,
        this.glassBounds.h
      );
      this.glassCtx = this.glassTex.getContext();
      this.glassBaseCanvas = this._bakeGlassBaseCanvas();
      this.glassMaskCanvas = this._bakeGlassMaskCanvas();
    } else {
      this.glassBounds = null;
      this.glassTex = null;
      this.glassCtx = null;
      this.glassBaseCanvas = null;
      this.glassMaskCanvas = null;
    }

    if (this.opaqueBlendZones.length > 1) {
      this.ribbonAccumCanvas = document.createElement('canvas');
      this.ribbonAccumCanvas.width = W;
      this.ribbonAccumCanvas.height = H;
      this.ribbonAccumCtx = this.ribbonAccumCanvas.getContext('2d');

      this.surfaceScratchCanvas = document.createElement('canvas');
      this.surfaceScratchCanvas.width = W;
      this.surfaceScratchCanvas.height = H;
      this.surfaceScratchCtx = this.surfaceScratchCanvas.getContext('2d');
    } else {
      this.ribbonAccumCanvas = null;
      this.ribbonAccumCtx = null;
      this.surfaceScratchCanvas = null;
      this.surfaceScratchCtx = null;
    }

    this.interiorCanvas = this._bakeInteriorCanvas();
    this._redrawFromContours(null);

    if (this.hasGlass) {
      this._createGlassDisplay();
    }

    this._spawnBackgroundSceneryProps(createSeededRng(this.physics.seed + 1337));
    this._spawnLandscapeLights(createSeededRng(this.physics.seed + 4242));
  }

  /**
   * Attaches the live WebGL Transparent Prismatic Glass Shader cropped strictly to the
   * glass biome's world bounding box (with automatic Canvas fallback & Fast-mode toggle).
   */

  setGlassShaderEnabled(enabled) {
    if (!this.hasGlass) return;
    const want = !!enabled;
    if (want === this.glassIsShader) return;
    this._createGlassDisplay();
  }


  getActiveLights() {
    if (this.lightsExtinguished) return [];
    return this.lights.filter((l) => !l.destroyed);
  }


  /**
   * Synchronizes the zoom-adaptive HD vector terrain overlay immediately after camera
   * scroll/zoom settles for the current frame (eliminating 1-frame camera lag).
   */
  syncZoomOverlay() {
    updateTerrainZoomOverlay(this);
  }

  update(dt) {
    this.elapsedTime += dt;
    for (let i = 0; i < this.animators.length; i++) {
      this.animators[i].update(dt);
    }
    if (!this.lightsExtinguished && this.lightAnimators) {
      for (let i = 0; i < this.lightAnimators.length; i++) {
        this.lightAnimators[i].update(dt);
      }
    }
    this._updateTileFrustumCulling();
    // Frustum-cull the cropped GlassTerrainShader whenever the glass strip is off-screen
    if (this.glassDisplay && this.glassBounds) {
      const wv = this.scene.cameras?.main?.worldView;
      if (wv && wv.width > 1) {
        const vis =
          this.glassBounds.x1 >= wv.x - 16 &&
          this.glassBounds.x0 <= wv.x + wv.width + 16 &&
          this.glassBounds.y1 >= wv.y - 16 &&
          this.glassBounds.y0 <= wv.y + wv.height + 16;
        if (this.glassDisplay.visible !== vis) {
          this.glassDisplay.setVisible(vis);
        }
      }
    }
  }

  /**
   * Draws a single wooden plank barrier in vector coordinates onto any 2D context
   * (shared between 1x `interiorCanvas` and the zoom-adaptive HD vector overlay).
   */
  _drawWoodenBarrierVector(ctx, barrier) {
    const { cx, cy, angle, length, thickness } = barrier;
    const pad = 6;
    const hw = length * 0.5 + pad;
    const hh = thickness * 0.5 + pad;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Base warm cedar timber fill
    ctx.fillStyle = '#B87C47';
    ctx.fillRect(-hw, -hh, hw * 2, hh * 2);

    // Upper & lower plank tone split for tactile folded wood-cutout depth
    ctx.fillStyle = '#C78B54';
    ctx.fillRect(-hw, -hh, hw * 2, hh);
    ctx.fillStyle = '#9E6536';
    ctx.fillRect(-hw, 0, hw * 2, hh);

    // Subtle wood-grain striations
    ctx.strokeStyle = 'rgba(72, 42, 18, 0.22)';
    ctx.lineWidth = 1.2;
    for (let gy = -hh + 3; gy < hh; gy += 4.2) {
      ctx.beginPath();
      ctx.moveTo(-hw, gy);
      ctx.bezierCurveTo(-hw * 0.35, gy + 1.2, hw * 0.35, gy - 1.2, hw, gy);
      ctx.stroke();
    }

    // Center plank seam line
    ctx.strokeStyle = 'rgba(64, 38, 18, 0.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-hw, 0);
    ctx.lineTo(hw, 0);
    ctx.stroke();

    // Vertical wooden end & mid cleats + brass paper-brads
    const cleatXs = [-length * 0.34, 0, length * 0.34];
    for (const bx of cleatXs) {
      ctx.fillStyle = '#855129';
      ctx.fillRect(bx - 5.5, -hh, 11, hh * 2);

      for (const ny of [-thickness * 0.24, thickness * 0.24]) {
        ctx.fillStyle = '#EBD082';
        ctx.beginPath();
        ctx.arc(bx, ny, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  /**
   * Paints a tactile paper-cutout wooden plank barrier directly onto the terrain
   * interior canvas (so craters blast chunks out of it naturally!) and refreshes contours.
   */
  paintWoodenBarrier(barrier) {
    if (!barrier || !this.interiorCanvas) return;
    this.paintedBarriers.push({ ...barrier });
    const { cx, cy, angle, length, thickness } = barrier;
    const ctx = this.interiorCanvas.getContext('2d');
    const pad = 6;
    const hw = length * 0.5 + pad;
    const hh = thickness * 0.5 + pad;
    this._drawWoodenBarrierVector(ctx, barrier);

    // If built overlapping a translucent glass biome, carve the glass mask out so the wood stays opaque!
    if (this.glassMaskCanvas) {
      const gmCtx = this.glassMaskCanvas.getContext('2d');
      gmCtx.save();
      gmCtx.globalCompositeOperation = 'destination-out';
      gmCtx.translate(cx, cy);
      gmCtx.rotate(angle);
      gmCtx.fillStyle = '#FFFFFF';
      gmCtx.fillRect(-hw, -hh, hw * 2, hh * 2);
      gmCtx.restore();
    }

    const span = Math.hypot(hw, hh) + 28;
    this._redrawFromContours({
      x0: cx - span,
      y0: cy - span,
      x1: cx + span,
      y1: cy + span,
    });
  }

  /**
   * Fast incremental visual refresh for live Level Editor brush sculpting.
   */
  applyCustomStrokeVisual(stroke) {
    if (!stroke) return;
    let dirty = null;
    if (stroke.tool === 'rect') {
      const span = Math.hypot(stroke.w || 160, stroke.h || 36) * 0.5 + 36;
      dirty = { x0: stroke.x - span, y0: stroke.y - span, x1: stroke.x + span, y1: stroke.y + span };
    } else {
      const span = (stroke.r || 52) + 36;
      dirty = { x0: stroke.x - span, y0: stroke.y - span, x1: stroke.x + span, y1: stroke.y + span };
    }
    if (stroke.tool !== 'erase' && stroke.biome) {
      const stamp =
        stroke.tool === 'rect'
          ? { shape: 'rect', x: stroke.x, y: stroke.y, w: stroke.w, h: stroke.h, angle: stroke.angle || 0, biome: stroke.biome }
          : { shape: 'circle', x: stroke.x, y: stroke.y, r: stroke.r || 52, biome: stroke.biome };
      const clipPath = this._buildCustomStampPath(stamp, 8);
      if (stroke.biome !== 'glass' && this.interiorCanvas) {
        const ctx = this.interiorCanvas.getContext('2d');
        const halfSpan = stamp.shape === 'rect' ? Math.hypot(stamp.w, stamp.h) * 0.5 + 12 : (stamp.r || 52) + 12;
        this._paintBiomeInteriorStyle(
          ctx,
          stroke.biome,
          clipPath,
          stamp.x - halfSpan,
          stamp.x + halfSpan,
          createSeededRng((Math.round(stamp.x) * 31 + Math.round(stamp.y) * 17) >>> 0)
        );
      }
      if (this.glassMaskCanvas) {
        const gmCtx = this.glassMaskCanvas.getContext('2d');
        gmCtx.save();
        gmCtx.globalCompositeOperation = stroke.biome === 'glass' ? 'source-over' : 'destination-out';
        gmCtx.fillStyle = '#FFFFFF';
        gmCtx.fill(clipPath);
        gmCtx.restore();
      }
    }
    this._redrawFromContours(dirty);
  }

  /**
   * Re-renders the Marching Squares terrain contours & masks from the current `physics.field`.
   */
  refreshContours() {
    this._pendingDirtyRect = null;
    this.physics?.rebuildColumnTopCache?.();
    this._redrawFromContours(null);
  }

  /**
   * Queues a dirty rectangle so multiple craters on the same tick (cluster bombs, shovel scoops)
   * coalesce into ONE fast clipped redraw + minimal tile upload right before rendering!
   */
  queueDirtyRect(x0, y0, x1, y1) {
    if (!this._pendingDirtyRect) {
      this._pendingDirtyRect = { x0, y0, x1, y1 };
    } else {
      const d = this._pendingDirtyRect;
      if (x0 < d.x0) d.x0 = x0;
      if (y0 < d.y0) d.y0 = y0;
      if (x1 > d.x1) d.x1 = x1;
      if (y1 > d.y1) d.y1 = y1;
    }
  }

  flushDirtyRedraw() {
    if (!this._pendingDirtyRect) return false;
    const dirty = this._pendingDirtyRect;
    this._pendingDirtyRect = null;
    this._redrawFromContours(dirty);
    return true;
  }

  paintCrater({ cx, cy, r }) {
    const pad = Math.max(24, r * 1.25 + TERRAIN_TILE_CONFIG.CRATER_DIRTY_PAD_PX);
    this.queueDirtyRect(cx - pad, cy - pad, cx + pad, cy + pad);

    for (const d of this.decorations) {
      if (d.destroyed) continue;
      const inBlast = Math.hypot(d.x - cx, d.y - cy) < r + 18;
      const lostGround = !this.physics.isSolid(d.x, d.y + 4) && !this.physics.isSolid(d.x, d.y + 9);
      if (inBlast || lostGround) {
        d.destroyed = true;
        if (d.sprite) {
          this.scene.tweens.add({
            targets: d.sprite,
            y: d.sprite.y + 18,
            alpha: 0,
            rotation: d.sprite.rotation + (Math.random() < 0.5 ? -0.6 : 0.6),
            duration: 240,
            ease: 'Quad.easeIn',
            onComplete: () => d.sprite.destroy(),
          });
        }
      }
    }
    for (const lt of this.lights) {
      if (lt.destroyed) continue;
      const inBlast = Math.hypot(lt.x - cx, lt.y - cy) < r + 20;
      const lostGround = !this.physics.isSolid(lt.x, lt.y + 4) && !this.physics.isSolid(lt.x, lt.y + 10);
      if (inBlast || lostGround) {
        lt.destroyed = true;
        if (lt.sprite) {
          this.scene.tweens.add({
            targets: lt.sprite,
            y: lt.sprite.y + 22,
            alpha: 0,
            rotation: lt.sprite.rotation + (Math.random() < 0.5 ? -0.9 : 0.9),
            duration: 280,
            ease: 'Quad.easeIn',
            onComplete: () => lt.sprite.destroy(),
          });
        }
      }
    }
  }

  destroy() {
    this._pendingDirtyRect = null;
    destroyTerrainZoomOverlay(this);
    this.paintedBarriers = [];
    this.bedrockCanvas = null;
    this._cachedContours = null;
    this._cachedClipPath = null;
    if (this.shadowSprite) this.shadowSprite.destroy();
    if (this.mainSprite) this.mainSprite.destroy();
    for (let i = 0; i < this.mainTiles.length; i++) {
      const mt = this.mainTiles[i];
      mt.sprite?.destroy();
      if (this.scene?.textures?.exists(mt.key)) this.scene.textures.remove(mt.key);
    }
    for (let i = 0; i < this.shadowTiles.length; i++) {
      const st = this.shadowTiles[i];
      st.sprite?.destroy();
      if (this.scene?.textures?.exists(st.key)) this.scene.textures.remove(st.key);
    }
    this.mainTiles = [];
    this.shadowTiles = [];
    this.mainCanvas = null;
    this.shadowCanvas = null;
    if (this.glassDisplay) this.glassDisplay.destroy();
    this.interiorCanvas = null;
    this.glassBaseCanvas = null;
    this.glassMaskCanvas = null;
    this.bedrockMask = null;
    this.ribbonAccumCanvas = null;
    this.ribbonAccumCtx = null;
    this.surfaceScratchCanvas = null;
    this.surfaceScratchCtx = null;
    this.opaqueBlendZones = [];
    for (const d of this.decorations) {
      if (!d.destroyed && d.sprite) d.sprite.destroy();
    }
    for (const lt of this.lights) {
      if (!lt.destroyed && lt.sprite) lt.sprite.destroy();
    }
    this.decorations = [];
    this.lights = [];
    this.animators = [];
    this.lightAnimators = [];
  }
}
