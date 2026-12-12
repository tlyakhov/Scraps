'use strict';

import { TEAMS, QUADRUPED_SIT_CONFIG } from '../game/constants.js';
import { getPaperGrainCanvas } from './paperPrimitives.js';

/**
 * Loads modular SVG & PNG assets declared in assets/manifest.json,
 * supports team-color SVG tokens ({{TEAM_COLOR}}, {{TEAM_DARK}}),
 * applies optional subtle cardstock paper grain on rasterization,
 * extracts exact per-species pixel collision hulls from the real art assets,
 * and registers crisp textures into Phaser 4 + HTML preview cache.
 */
const PERCH_SOLID_ALPHA_MIN = 135;
const PERCH_MIN_SPAN_FRAC = 0.14;
const PERCH_MIN_SPAN_PX = 7;
const PERCH_SURFACE_TUCK_PX = 2;
const DEFAULT_PERCH_POINT = Object.freeze({ normX: 0.5, normY: 0.14 });
const DEFAULT_BIRD_FOOT_ORIGIN_Y = 0.935;

/**
 * Scans a rasterized RGBA buffer from the top down to find the highest visually solid
 * horizontal span wide enough for a perched bird's feet, ignoring faint drop shadows.
 */
export function measurePerchPointFromPixels(data, w, h) {
  if (!data || w <= 0 || h <= 0) return { ...DEFAULT_PERCH_POINT };
  const minSpan = Math.max(PERCH_MIN_SPAN_PX, Math.round(w * PERCH_MIN_SPAN_FRAC));
  const centerX = w * 0.5;
  let fallback = null;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    let runStart = -1;
    let bestSpanMid = -1;
    let bestCenterDist = Infinity;

    for (let x = 0; x <= w; x++) {
      const solid = x < w && data[(rowOff + x) * 4 + 3] >= PERCH_SOLID_ALPHA_MIN;
      if (solid && runStart === -1) {
        runStart = x;
      } else if (!solid && runStart !== -1) {
        const runEnd = x - 1;
        const runLen = runEnd - runStart + 1;
        const midX = (runStart + runEnd + 1) * 0.5;
        if (!fallback) {
          fallback = {
            normX: midX / w,
            normY: Math.min(0.95, (y + PERCH_SURFACE_TUCK_PX) / h),
          };
        }
        if (runLen >= minSpan) {
          const dist = Math.abs(midX - centerX);
          if (dist < bestCenterDist) {
            bestCenterDist = dist;
            bestSpanMid = midX;
          }
        }
        runStart = -1;
      }
    }

    if (bestSpanMid >= 0) {
      return {
        normX: bestSpanMid / w,
        normY: Math.min(0.95, (y + PERCH_SURFACE_TUCK_PX) / h),
      };
    }
  }

  return fallback || { ...DEFAULT_PERCH_POINT };
}

/**
 * Scans a rasterized RGBA buffer from the bottom up to find the exact normalized Y
 * of the lowest solid foot pixels (for planting perched bird feet flush on surfaces).
 */
export function measureFootOriginYFromPixels(data, w, h) {
  if (!data || w <= 0 || h <= 0) return DEFAULT_BIRD_FOOT_ORIGIN_Y;
  for (let y = h - 1; y >= 0; y--) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      if (data[(rowOff + x) * 4 + 3] >= PERCH_SOLID_ALPHA_MIN) {
        return Math.max(0.5, Math.min(1, y / h));
      }
    }
  }
  return DEFAULT_BIRD_FOOT_ORIGIN_Y;
}

/**
 * Transforms a normalized texture coordinate (normX, normY in [0, 1]) on a sprite
 * into world coordinates, accounting for origin, display size, flipX, and rotation.
 */
export function computeSpriteWorldPoint(sprite, normX, normY) {
  const effectiveNormX = sprite.flipX ? 1 - normX : normX;
  const localX = (effectiveNormX - sprite.originX) * sprite.displayWidth;
  const localY = (normY - sprite.originY) * sprite.displayHeight;
  const rot = sprite.rotation || 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return {
    x: sprite.x + localX * cos - localY * sin,
    y: sprite.y + localX * sin + localY * cos,
  };
}

class ModularAssetRegistry {
  constructor() {
    this.manifest = null;
    this.loaded = false;
    this.loadPromise = null;
    this.canvasCache = new Map(); // key -> HTMLCanvasElement
    this.svgTextCache = new Map(); // url -> raw svg string
    this.frameBanks = new Map(); // bankId -> [texKey0, texKey1, ...]
    this.scrapCollisions = new Map(); // species -> exact pixel-derived hull in rig units
    this.perchPoints = new Map(); // texKey -> { normX, normY }
    this.footOrigins = new Map(); // texKey -> normalized bottom foot Y
    this.registeredInScene = new WeakSet();
  }

  async ensureLoaded(scene = null) {
    if (!this.loadPromise) {
      this.loadPromise = this._loadEverything();
    }
    await this.loadPromise;
    if (scene && !this.registeredInScene.has(scene)) {
      this.registerAllInPhaser(scene);
      this.registeredInScene.add(scene);
    }
    return this.manifest;
  }

  async _loadEverything() {
    const resp = await fetch('assets/manifest.json');
    if (!resp.ok) throw new Error(`Failed to load assets/manifest.json: ${resp.status}`);
    this.manifest = await resp.json();

    const tasks = [];
    const loadAssetToKey = (texKey, url, opts = {}) => {
      tasks.push(this._loadSingleAsset(texKey, url, opts));
    };

    // 1. All 10 modular Scrap species (parts + multi-frame animated faces)
    for (const [species, spec] of Object.entries(this.manifest.scraps)) {
      for (const [partName, url] of Object.entries(spec.parts)) {
        if (!url) continue;
        const key = `mod_scrap_${species}_${partName}`;
        loadAssetToKey(key, url, { grain: true, scale: 2 });
        this.frameBanks.set(key, [key]);
      }

      for (const [exprName, urls] of Object.entries(spec.faces)) {
        const bankKeys = [];
        urls.forEach((url, idx) => {
          const key = `mod_scrap_${species}_face_${exprName}_${idx}`;
          bankKeys.push(key);
          loadAssetToKey(key, url, { grain: false, scale: 2 });
        });
        this.frameBanks.set(`mod_scrap_${species}_face_${exprName}`, bankKeys);
      }
    }

    // 2. Modular accessories (both teamA & teamB palettes if SVG uses team tokens!)
    for (const [slot, items] of Object.entries(this.manifest.accessories)) {
      for (const [itemId, urls] of Object.entries(items)) {
        for (const teamKey of Object.keys(TEAMS)) {
          const team = TEAMS[teamKey];
          const bankKeys = [];
          urls.forEach((url, idx) => {
            const key = `mod_acc_${slot}_${itemId}_${teamKey}_${idx}`;
            bankKeys.push(key);
            loadAssetToKey(key, url, {
              grain: true,
              scale: 2,
              tokens: {
                '{{TEAM_COLOR}}': team.color,
                '{{TEAM_DARK}}': team.colorDark,
              },
            });
          });
          this.frameBanks.set(`mod_acc_${slot}_${itemId}_${teamKey}`, bankKeys);
        }
      }
    }

    // 3. Field elements: sun, clouds, terrain props, marine life, FX
    const field = this.manifest.field;

    const sunKeys = [];
    field.sun.forEach((url, idx) => {
      const key = `mod_field_sun_${idx}`;
      sunKeys.push(key);
      loadAssetToKey(key, url, { grain: true, scale: 1.5 });
    });
    this.frameBanks.set('mod_field_sun', sunKeys);

    if (field.moon) {
      const moonKeys = [];
      field.moon.forEach((url, idx) => {
        const key = `mod_field_moon_${idx}`;
        moonKeys.push(key);
        loadAssetToKey(key, url, { grain: true, scale: 1.5 });
      });
      this.frameBanks.set('mod_field_moon', moonKeys);
    }

    if (field.star) {
      const starKeys = [];
      field.star.forEach((url, idx) => {
        const key = `mod_field_star_${idx}`;
        starKeys.push(key);
        loadAssetToKey(key, url, { grain: false, scale: 1.5 });
      });
      this.frameBanks.set('mod_field_star', starKeys);
    }

    const cloudKeys = [];
    field.clouds.forEach((url, idx) => {
      const key = `mod_field_cloud_${idx}`;
      cloudKeys.push(key);
      loadAssetToKey(key, url, { grain: true, scale: 1.25 });
    });
    this.frameBanks.set('mod_field_cloud', cloudKeys);

    for (const [propName, urls] of Object.entries(field.terrain)) {
      const keys = [];
      urls.forEach((url, idx) => {
        const key = `mod_terrain_${propName}_${idx}`;
        keys.push(key);
        loadAssetToKey(key, url, { grain: propName !== 'fossil', scale: 1.5 });
      });
      this.frameBanks.set(`mod_terrain_${propName}`, keys);
    }

    for (const [creatureName, urls] of Object.entries(field.marine)) {
      const keys = [];
      urls.forEach((url, idx) => {
        const key = `mod_marine_${creatureName}_${idx}`;
        keys.push(key);
        loadAssetToKey(key, url, { grain: true, scale: 1.5 });
      });
      this.frameBanks.set(`mod_marine_${creatureName}`, keys);
    }

    if (field.sky) {
      for (const [skyName, urls] of Object.entries(field.sky)) {
        const keys = [];
        urls.forEach((url, idx) => {
          const key = `mod_sky_${skyName}_${idx}`;
          keys.push(key);
          loadAssetToKey(key, url, { grain: true, scale: 1.5 });
        });
        this.frameBanks.set(`mod_sky_${skyName}`, keys);
      }
    }

    for (const [fxName, urls] of Object.entries(field.fx)) {
      const keys = [];
      urls.forEach((url, idx) => {
        const key = `mod_fx_${fxName}_${idx}`;
        keys.push(key);
        loadAssetToKey(key, url, { grain: fxName !== 'confetti', scale: 1.5 });
      });
      this.frameBanks.set(`mod_fx_${fxName}`, keys);
    }

    await Promise.all(tasks);

    // Measure exact pixel-derived collision silhouettes from the loaded modular art assets!
    for (const [species, spec] of Object.entries(this.manifest.scraps)) {
      this.scrapCollisions.set(species, this._measureScrapCollisionHull(species, spec));
    }

    this.loaded = true;
  }

  /**
   * Renders a Scrap's structural art parts (body, head, legs, arms) into a scratch canvas
   * and scans the non-transparent pixels to extract exact collision bounds & slice widths!
   */
  _measureScrapCollisionHull(species, spec) {
    const PAD = 32;
    const SIZE = 128 + PAD * 2;
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');

    const rig = spec.rig;
    const headScale = rig.headScale || 1.28;
    const headLift = rig.headLift || -5;
    const drawPart = (texKey, lx, ly, ox = 0.5, oy = 0.5, extraScale = 1) => {
      const src = this.canvasCache.get(texKey);
      if (!src) return;
      const dw = (src.width / 2) * extraScale;
      const dh = (src.height / 2) * extraScale;
      ctx.drawImage(src, PAD + lx - dw * ox, PAD + ly - dh * oy, dw, dh);
    };

    if (spec.locomotion === 'bipedal') {
      if (spec.parts.armBack && rig.arms?.back) {
        drawPart(`mod_scrap_${species}_armBack`, rig.arms.back[0], rig.arms.back[1], 0.5, 0.12);
      }
      drawPart(`mod_scrap_${species}_legBack`, rig.legs.back[0], rig.legs.back[1], 0.5, 0.14);
      drawPart(`mod_scrap_${species}_body`, rig.bodyPos[0], rig.bodyPos[1], 0.5, 0.5);
      drawPart(`mod_scrap_${species}_legFront`, rig.legs.front[0], rig.legs.front[1], 0.5, 0.14);
      drawPart(`mod_scrap_${species}_head`, rig.headPos[0], rig.headPos[1] + headLift, 0.5, 0.5, headScale);
      if (spec.parts.armFront && rig.arms?.front) {
        drawPart(`mod_scrap_${species}_armFront`, rig.arms.front[0], rig.arms.front[1], 0.5, 0.12);
      }
    } else {
      drawPart(`mod_scrap_${species}_legBack`, rig.legs.bBack[0], rig.legs.bBack[1], 0.5, 0.14);
      drawPart(`mod_scrap_${species}_legBack`, rig.legs.bFront[0], rig.legs.bFront[1], 0.5, 0.14);
      drawPart(`mod_scrap_${species}_body`, rig.bodyPos[0], rig.bodyPos[1], 0.5, 0.5);
      drawPart(`mod_scrap_${species}_legFront`, rig.legs.fBack[0], rig.legs.fBack[1], 0.5, 0.14);
      drawPart(`mod_scrap_${species}_legFront`, rig.legs.fFront[0], rig.legs.fFront[1], 0.5, 0.14);
      drawPart(`mod_scrap_${species}_head`, rig.headPos[0], rig.headPos[1] + headLift, 0.5, 0.5, headScale);
    }

    const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
    let minX = SIZE, maxX = 0, minY = SIZE, maxY = 0;

    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        // Ignore faint drop-shadow pixels (< 140 alpha) so solid paper body determines collision!
        if (data[(y * SIZE + x) * 4 + 3] >= 140) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX <= minX || maxY <= minY) {
      return {
        minX: 30, maxX: 98, minY: 20, maxY: 114,
        pivotX: 64, pivotY: 67, footY: 114, sitFootY: 114,
        width: 68, height: 94, stanceHalfW: 22,
        slices: [
          { yFromFeet: 12, left: -24, right: 24 },
          { yFromFeet: 38, left: -30, right: 32 },
          { yFromFeet: 64, left: -26, right: 30 },
          { yFromFeet: 84, left: -18, right: 24 },
        ],
      };
    }

    const rigMinX = minX - PAD;
    const rigMaxX = maxX - PAD;
    const rigMinY = minY - PAD;
    const rigMaxY = maxY - PAD;
    const pivotX = (rigMinX + rigMaxX) * 0.5;
    const pivotY = (rigMinY + rigMaxY) * 0.5;
    const footY = rigMaxY;
    const height = rigMaxY - rigMinY;

    // Measure foot stance width in the bottom 16% of the silhouette
    let footMinX = SIZE, footMaxX = 0;
    const footBandTop = Math.max(minY, Math.floor(maxY - height * 0.16));
    for (let y = footBandTop; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (data[(y * SIZE + x) * 4 + 3] >= 140) {
          if (x < footMinX) footMinX = x;
          if (x > footMaxX) footMaxX = x;
        }
      }
    }
    const stanceHalfW = Math.max(12, ((footMaxX - footMinX) * 0.5) - 2);

    // Measure 5 horizontal silhouette slices from ankle to crown (in rig coordinates relative to pivotX & footY)
    const sliceFracs = [0.14, 0.34, 0.54, 0.74, 0.90];
    const slices = [];
    for (const frac of sliceFracs) {
      const sampleY = Math.round(maxY - height * frac);
      const y0 = Math.max(minY, sampleY - 3);
      const y1 = Math.min(maxY, sampleY + 3);
      let sMin = SIZE, sMax = 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = minX; x <= maxX; x++) {
          if (data[(y * SIZE + x) * 4 + 3] >= 140) {
            if (x < sMin) sMin = x;
            if (x > sMax) sMax = x;
          }
        }
      }
      if (sMax > sMin) {
        slices.push({
          yFromFeet: height * frac,
          left: (sMin - PAD) - pivotX,
          right: (sMax - PAD) - pivotX,
        });
      }
    }

    // For quadrupeds, render the exact sitting aiming posture (tilted back on hind legs with lifted tail)
    // and measure its lowest solid pixel Y (`sitFootY`) so aiming never overlaps the terrain!
    let sitFootY = footY;
    if (spec.locomotion !== 'bipedal') {
      ctx.clearRect(0, 0, SIZE, SIZE);
      const drawRotatedPart = (texKey, lx, ly, ox = 0.5, oy = 0.5, rot = 0, extraScale = 1) => {
        const src = this.canvasCache.get(texKey);
        if (!src) return;
        const dw = (src.width / 2) * extraScale;
        const dh = (src.height / 2) * extraScale;
        ctx.save();
        ctx.translate(lx, ly);
        if (rot) ctx.rotate(rot);
        ctx.drawImage(src, -dw * ox, -dh * oy, dw, dh);
        ctx.restore();
      };

      ctx.save();
      ctx.translate(PAD + pivotX, PAD + pivotY);
      ctx.rotate(QUADRUPED_SIT_CONFIG.TILT_RAD);
      ctx.translate(-pivotX, -pivotY);
      if (spec.parts.tail && rig.tailPos) {
        const to = rig.tailOrigin || [0.85, 0.82];
        drawRotatedPart(
          `mod_scrap_${species}_tail`,
          rig.tailPos[0],
          rig.tailPos[1],
          to[0],
          to[1],
          QUADRUPED_SIT_CONFIG.TAIL_LIFT_ROT_RAD
        );
      }
      drawRotatedPart(
        `mod_scrap_${species}_legBack`,
        rig.legs.bBack[0],
        rig.legs.bBack[1],
        0.5,
        0.14,
        QUADRUPED_SIT_CONFIG.HIND_BACK_ROT_RAD
      );
      drawRotatedPart(`mod_scrap_${species}_body`, rig.bodyPos[0], rig.bodyPos[1], 0.5, 0.5, 0);
      drawRotatedPart(
        `mod_scrap_${species}_legFront`,
        rig.legs.fBack[0],
        rig.legs.fBack[1],
        0.5,
        0.14,
        QUADRUPED_SIT_CONFIG.HIND_FRONT_ROT_RAD
      );
      drawRotatedPart(
        `mod_scrap_${species}_head`,
        rig.headPos[0],
        rig.headPos[1] + headLift,
        0.5,
        0.5,
        QUADRUPED_SIT_CONFIG.HEAD_COUNTER_TILT_RAD,
        headScale
      );
      ctx.restore();

      const sitData = ctx.getImageData(0, 0, SIZE, SIZE).data;
      let sitMaxY = 0;
      for (let y = SIZE - 1; y >= 0; y--) {
        let found = false;
        for (let x = 0; x < SIZE; x++) {
          if (sitData[(y * SIZE + x) * 4 + 3] >= 140) {
            sitMaxY = y;
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (sitMaxY > 0) {
        sitFootY = Math.max(footY, sitMaxY - PAD);
      }
    }

    return {
      minX: rigMinX,
      maxX: rigMaxX,
      minY: rigMinY,
      maxY: rigMaxY,
      pivotX,
      pivotY,
      footY,
      sitFootY,
      width: rigMaxX - rigMinX,
      height,
      stanceHalfW,
      slices,
    };
  }

  async _fetchSvgText(url) {
    if (this.svgTextCache.has(url)) return this.svgTextCache.get(url);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Asset fetch failed (${r.status}): ${url}`);
    const txt = await r.text();
    this.svgTextCache.set(url, txt);
    return txt;
  }

  async _loadSingleAsset(texKey, url, opts = {}) {
    const { grain = false, scale = 2, tokens = null } = opts;
    const isSvg = url.toLowerCase().endsWith('.svg');

    let imgSrc = url;
    let revokeUrl = null;

    if (isSvg) {
      let svgText = await this._fetchSvgText(url);
      if (tokens) {
        for (const [tok, val] of Object.entries(tokens)) {
          svgText = svgText.split(tok).join(val);
        }
      }
      const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      imgSrc = URL.createObjectURL(blob);
      revokeUrl = imgSrc;
    }

    const img = new Image();
    img.src = imgSrc;
    try {
      await img.decode();
    } catch {
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
    } finally {
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    }

    const w = Math.max(2, Math.round((img.naturalWidth || img.width || 64) * scale));
    const h = Math.max(2, Math.round((img.naturalHeight || img.height || 64) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);

    if (grain) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      const pat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
    }

    this.canvasCache.set(texKey, canvas);
  }

  registerAllInPhaser(scene) {
    for (const [key, canvas] of this.canvasCache.entries()) {
      if (scene.textures.exists(key)) {
        scene.textures.remove(key);
      }
      scene.textures.addCanvas(key, canvas);
    }
  }

  getFrames(bankId) {
    return this.frameBanks.get(bankId) || [];
  }

  /**
   * Returns the exact pixel-measured normalized perch spot { normX, normY } on a
   * terrain prop or light fixture texture so perched birds touch solid art.
   */
  getTexturePerchPoint(texKey) {
    if (!texKey) return { ...DEFAULT_PERCH_POINT };
    if (this.perchPoints.has(texKey)) return this.perchPoints.get(texKey);
    const canvas = this.canvasCache.get(texKey);
    if (!canvas) return { ...DEFAULT_PERCH_POINT };
    const ctx = canvas.getContext('2d');
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pt = measurePerchPointFromPixels(imgData.data, canvas.width, canvas.height);
    this.perchPoints.set(texKey, pt);
    return pt;
  }

  /**
   * Returns the exact normalized Y of the bottom of a perched bird's feet so its
   * sprite origin locks its toes directly onto the perch point.
   */
  getTextureFootOriginY(texKey) {
    if (!texKey) return DEFAULT_BIRD_FOOT_ORIGIN_Y;
    if (this.footOrigins.has(texKey)) return this.footOrigins.get(texKey);
    const canvas = this.canvasCache.get(texKey);
    if (!canvas) return DEFAULT_BIRD_FOOT_ORIGIN_Y;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const oy = measureFootOriginYFromPixels(imgData.data, canvas.width, canvas.height);
    this.footOrigins.set(texKey, oy);
    return oy;
  }

  getCanvas(texKey) {
    return this.canvasCache.get(texKey) || null;
  }

  getScrapSpec(species) {
    return this.manifest?.scraps?.[species] || this.manifest?.scraps?.capybara || null;
  }

  getScrapCollision(species) {
    return this.scrapCollisions.get(species) || this.scrapCollisions.get('capybara') || null;
  }
}

export const modularAssets = new ModularAssetRegistry();

/**
 * Reusable multi-frame animator for ANY modular Phaser Image (Scrap faces,
 * spinning propeller hats, flapping wings, shimmering sun, swimming fish/dolphin/shark,
 * swaying wildflowers, explosion starbursts).
 */
export class ModularFrameAnimator {
  constructor(sprite, frames = [], fps = 6, loop = true) {
    this.sprite = sprite;
    this.frames = frames;
    this.fps = fps;
    this.loop = loop;
    this.elapsed = 0;
    this.frameIdx = 0;
    this.bankId = null;
    this._applyFrame();
  }

  setBank(bankId, fps = this.fps, loop = true) {
    if (this.bankId === bankId) {
      this.fps = fps;
      return;
    }
    this.bankId = bankId;
    this.frames = modularAssets.getFrames(bankId);
    this.fps = fps;
    this.loop = loop;
    this.elapsed = 0;
    this.frameIdx = 0;
    this._applyFrame();
  }

  update(dt) {
    if (!this.sprite || !this.sprite.visible || this.frames.length <= 1 || this.fps <= 0) return;
    this.elapsed += dt;
    const frameDur = 1 / this.fps;
    if (this.elapsed >= frameDur) {
      const steps = Math.floor(this.elapsed / frameDur);
      this.elapsed -= steps * frameDur;
      if (this.loop) {
        this.frameIdx = (this.frameIdx + steps) % this.frames.length;
      } else {
        this.frameIdx = Math.min(this.frames.length - 1, this.frameIdx + steps);
      }
      this._applyFrame();
    }
  }

  _applyFrame() {
    if (!this.sprite || !this.frames.length) return;
    const key = this.frames[this.frameIdx];
    if (key && this.sprite.texture?.key !== key) {
      this.sprite.setTexture(key);
    }
  }
}
