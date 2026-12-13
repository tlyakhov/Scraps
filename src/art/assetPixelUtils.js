'use strict';

import { QUADRUPED_SIT_CONFIG } from '../game/constants.js';

export const PERCH_SOLID_ALPHA_MIN = 135;
export const PERCH_MIN_SPAN_FRAC = 0.14;
export const PERCH_MIN_SPAN_PX = 7;
export const PERCH_SURFACE_TUCK_PX = 2;
export const DEFAULT_PERCH_POINT = Object.freeze({ normX: 0.5, normY: 0.14 });
export const DEFAULT_BIRD_FOOT_ORIGIN_Y = 0.935;
export const HULL_SOLID_ALPHA_MIN = 140;
export const HULL_PAD_PX = 32;
export const HULL_CANVAS_SIZE = 128 + HULL_PAD_PX * 2;
export const PAPER_GRAIN_SIZE = 128;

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

/**
 * Extracts intrinsic SVG width & height from root attributes or viewBox.
 */
export function parseSvgSize(svgText) {
  if (!svgText) return { width: 64, height: 64 };
  const openTagMatch = svgText.match(/<svg\b[^>]*>/i);
  const tag = openTagMatch ? openTagMatch[0] : '';
  const wMatch = tag.match(/\bwidth\s*=\s*["']\s*([0-9.]+)/i);
  const hMatch = tag.match(/\bheight\s*=\s*["']\s*([0-9.]+)/i);
  if (wMatch && hMatch) {
    const w = parseFloat(wMatch[1]);
    const h = parseFloat(hMatch[1]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { width: w, height: h };
    }
  }
  const vbMatch = tag.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] };
    }
  }
  return { width: 64, height: 64 };
}

/**
 * Rewrites the root `<svg>` width & height attributes by `scale` while preserving `viewBox`
 * so vector rasterization happens crisply at exact target pixel dimensions.
 */
export function scaleSvgDimensions(svgText, scale = 1) {
  const { width, height } = parseSvgSize(svgText);
  const targetW = Math.max(2, Math.round(width * scale));
  const targetH = Math.max(2, Math.round(height * scale));
  const scaledSvg = svgText.replace(/<svg\b([^>]*)>/i, (_full, attrs) => {
    let cleaned = attrs
      .replace(/\s+width\s*=\s*["'][^"']*["']/gi, '')
      .replace(/\s+height\s*=\s*["'][^"']*["']/gi, '');
    if (!/\bviewBox\s*=/i.test(cleaned)) {
      cleaned += ` viewBox="0 0 ${width} ${height}"`;
    }
    return `<svg${cleaned} width="${targetW}" height="${targetH}">`;
  });
  return { svgText: scaledSvg, width: targetW, height: targetH };
}

/**
 * Draws the tileable subtle cardstock paper grain texture onto any 2D context
 * (works identically on HTMLCanvasElement and OffscreenCanvas in Web Workers).
 */
export function drawPaperGrainToContext(ctx, size = PAPER_GRAIN_SIZE) {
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
}

/**
 * Builds the deterministic list of all modular texture jobs and frame banks from `manifest.json`.
 */
export function buildAssetManifestPlan(manifest, teams) {
  const frameBanks = [];
  const jobs = [];

  const addJob = (key, url, opts = {}) => {
    jobs.push({
      key,
      url,
      grain: !!opts.grain,
      scale: opts.scale ?? 2,
      tokens: opts.tokens || null,
      measurePerch: !!opts.measurePerch,
      measureFoot: !!opts.measureFoot,
    });
  };

  // 1. All 10 modular Scrap species (parts + multi-frame animated faces)
  for (const [species, spec] of Object.entries(manifest.characters || manifest.scraps || {})) {
    for (const [partName, url] of Object.entries(spec.parts || {})) {
      if (!url) continue;
      const key = `mod_character_${species}_${partName}`;
      addJob(key, url, { grain: true, scale: 2 });
      frameBanks.push([key, [key]]);
    }

    for (const [exprName, urls] of Object.entries(spec.faces || {})) {
      const bankKeys = [];
      urls.forEach((url, idx) => {
        const key = `mod_character_${species}_face_${exprName}_${idx}`;
        bankKeys.push(key);
        addJob(key, url, { grain: false, scale: 2 });
      });
      frameBanks.push([`mod_character_${species}_face_${exprName}`, bankKeys]);
    }

    // Species-tailored, perspective-accurate torso outfit variants (locked 1:1 to body.svg!)
    for (const [itemId, url] of Object.entries(spec.outfits || {})) {
      if (!url) continue;
      for (const teamKey of Object.keys(teams)) {
        const team = teams[teamKey];
        const key = `mod_acc_outfit_${species}_${itemId}_${teamKey}_0`;
        addJob(key, url, {
          grain: true,
          scale: 2,
          tokens: {
            '{{TEAM_COLOR}}': team.color,
            '{{TEAM_DARK}}': team.colorDark,
          },
        });
        frameBanks.push([`mod_acc_outfit_${species}_${itemId}_${teamKey}`, [key]]);
      }
    }
  }

  // 2. Modular accessories (per-team palette token variants)
  for (const [slot, items] of Object.entries(manifest.accessories || {})) {
    for (const [itemId, urls] of Object.entries(items)) {
      for (const teamKey of Object.keys(teams)) {
        const team = teams[teamKey];
        const bankKeys = [];
        urls.forEach((url, idx) => {
          const key = `mod_acc_${slot}_${itemId}_${teamKey}_${idx}`;
          bankKeys.push(key);
          addJob(key, url, {
            grain: true,
            scale: 2,
            tokens: {
              '{{TEAM_COLOR}}': team.color,
              '{{TEAM_DARK}}': team.colorDark,
            },
          });
        });
        frameBanks.push([`mod_acc_${slot}_${itemId}_${teamKey}`, bankKeys]);
      }
    }
  }

  // 3. Field elements: sun, moon, star, clouds, terrain props, marine life, sky birds, FX
  const field = manifest.field || {};

  if (field.sun) {
    const sunKeys = [];
    field.sun.forEach((url, idx) => {
      const key = `mod_field_sun_${idx}`;
      sunKeys.push(key);
      addJob(key, url, { grain: true, scale: 1.5 });
    });
    frameBanks.push(['mod_field_sun', sunKeys]);
  }

  if (field.moon) {
    const moonKeys = [];
    field.moon.forEach((url, idx) => {
      const key = `mod_field_moon_${idx}`;
      moonKeys.push(key);
      addJob(key, url, { grain: true, scale: 1.5 });
    });
    frameBanks.push(['mod_field_moon', moonKeys]);
  }

  if (field.star) {
    const starKeys = [];
    field.star.forEach((url, idx) => {
      const key = `mod_field_star_${idx}`;
      starKeys.push(key);
      addJob(key, url, { grain: false, scale: 1.5 });
    });
    frameBanks.push(['mod_field_star', starKeys]);
  }

  if (field.clouds) {
    const cloudKeys = [];
    field.clouds.forEach((url, idx) => {
      const key = `mod_field_cloud_${idx}`;
      cloudKeys.push(key);
      addJob(key, url, { grain: true, scale: 1.25 });
    });
    frameBanks.push(['mod_field_cloud', cloudKeys]);
  }

  for (const [propName, urls] of Object.entries(field.terrain || {})) {
    const keys = [];
    urls.forEach((url, idx) => {
      const key = `mod_terrain_${propName}_${idx}`;
      keys.push(key);
      addJob(key, url, { grain: propName !== 'fossil', scale: 1.5, measurePerch: idx === 0 });
    });
    frameBanks.push([`mod_terrain_${propName}`, keys]);
  }

  for (const [creatureName, urls] of Object.entries(field.marine || {})) {
    const keys = [];
    urls.forEach((url, idx) => {
      const key = `mod_marine_${creatureName}_${idx}`;
      keys.push(key);
      addJob(key, url, { grain: true, scale: 1.5 });
    });
    frameBanks.push([`mod_marine_${creatureName}`, keys]);
  }

  for (const [skyName, urls] of Object.entries(field.sky || {})) {
    const keys = [];
    const isPerch = skyName.endsWith('_perch');
    urls.forEach((url, idx) => {
      const key = `mod_sky_${skyName}_${idx}`;
      keys.push(key);
      addJob(key, url, { grain: true, scale: 1.5, measureFoot: isPerch });
    });
    frameBanks.push([`mod_sky_${skyName}`, keys]);
  }

  for (const [fxName, urls] of Object.entries(field.fx || {})) {
    const keys = [];
    urls.forEach((url, idx) => {
      const key = `mod_fx_${fxName}_${idx}`;
      keys.push(key);
      addJob(key, url, { grain: fxName !== 'confetti', scale: 1.5 });
    });
    frameBanks.push([`mod_fx_${fxName}`, keys]);
  }

  return { frameBanks, jobs };
}

/**
 * Measures exact pixel-derived standing & sitting collision silhouettes for a Scrap species
 * on any 2D Canvas/OffscreenCanvas context configured with `{ willReadFrequently: true }`.
 */
export function measureCharacterCollisionHullOnContext(ctx, species, spec, getImageSource) {
  const PAD = HULL_PAD_PX;
  const SIZE = HULL_CANVAS_SIZE;
  ctx.clearRect(0, 0, SIZE, SIZE);

  const rig = spec.rig;
  const headScale = rig.headScale || 1.28;
  const headLift = rig.headLift || -5;
  const drawPart = (texKey, lx, ly, ox = 0.5, oy = 0.5, extraScale = 1) => {
    const src = getImageSource(texKey);
    if (!src) return;
    const dw = (src.width / 2) * extraScale;
    const dh = (src.height / 2) * extraScale;
    ctx.drawImage(src, PAD + lx - dw * ox, PAD + ly - dh * oy, dw, dh);
  };

  if (spec.locomotion === 'bipedal') {
    const elbowOff = rig.arms?.elbowOffset ?? 14;
    if (spec.parts.armBack && rig.arms?.back) {
      drawPart(`mod_character_${species}_armBack`, rig.arms.back[0], rig.arms.back[1], 0.5, 0.22);
      if (spec.parts.forearmBack) {
        drawPart(`mod_character_${species}_forearmBack`, rig.arms.back[0], rig.arms.back[1] + elbowOff, 0.5, 0.19);
      }
    }
    drawPart(`mod_character_${species}_legBack`, rig.legs.back[0], rig.legs.back[1], 0.5, 0.14);
    drawPart(`mod_character_${species}_body`, rig.bodyPos[0], rig.bodyPos[1], 0.5, 0.5);
    drawPart(`mod_character_${species}_legFront`, rig.legs.front[0], rig.legs.front[1], 0.5, 0.14);
    drawPart(`mod_character_${species}_head`, rig.headPos[0], rig.headPos[1] + headLift, 0.5, 0.5, headScale);
    if (spec.parts.armFront && rig.arms?.front) {
      drawPart(`mod_character_${species}_armFront`, rig.arms.front[0], rig.arms.front[1], 0.5, 0.22);
      if (spec.parts.forearmFront) {
        drawPart(`mod_character_${species}_forearmFront`, rig.arms.front[0], rig.arms.front[1] + elbowOff, 0.5, 0.19);
      }
    }
  } else {
    drawPart(`mod_character_${species}_legBack`, rig.legs.bBack[0], rig.legs.bBack[1], 0.5, 0.14);
    drawPart(`mod_character_${species}_legBack`, rig.legs.bFront[0], rig.legs.bFront[1], 0.5, 0.14);
    drawPart(`mod_character_${species}_body`, rig.bodyPos[0], rig.bodyPos[1], 0.5, 0.5);
    drawPart(`mod_character_${species}_legFront`, rig.legs.fBack[0], rig.legs.fBack[1], 0.5, 0.14);
    drawPart(`mod_character_${species}_legFront`, rig.legs.fFront[0], rig.legs.fFront[1], 0.5, 0.14);
    drawPart(`mod_character_${species}_head`, rig.headPos[0], rig.headPos[1] + headLift, 0.5, 0.5, headScale);
  }

  const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
  let minX = SIZE, maxX = 0, minY = SIZE, maxY = 0;

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (data[(y * SIZE + x) * 4 + 3] >= HULL_SOLID_ALPHA_MIN) {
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

  let footMinX = SIZE, footMaxX = 0;
  const footBandTop = Math.max(minY, Math.floor(maxY - height * 0.16));
  for (let y = footBandTop; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (data[(y * SIZE + x) * 4 + 3] >= HULL_SOLID_ALPHA_MIN) {
        if (x < footMinX) footMinX = x;
        if (x > footMaxX) footMaxX = x;
      }
    }
  }
  const stanceHalfW = Math.max(12, ((footMaxX - footMinX) * 0.5) - 2);

  const sliceFracs = [0.14, 0.34, 0.54, 0.74, 0.90];
  const slices = [];
  for (const frac of sliceFracs) {
    const sampleY = Math.round(maxY - height * frac);
    const y0 = Math.max(minY, sampleY - 3);
    const y1 = Math.min(maxY, sampleY + 3);
    let sMin = SIZE, sMax = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (data[(y * SIZE + x) * 4 + 3] >= HULL_SOLID_ALPHA_MIN) {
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

  let sitFootY = footY;
  if (spec.locomotion !== 'bipedal') {
    ctx.clearRect(0, 0, SIZE, SIZE);
    const drawRotatedPart = (texKey, lx, ly, ox = 0.5, oy = 0.5, rot = 0, extraScale = 1) => {
      const src = getImageSource(texKey);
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
        `mod_character_${species}_tail`,
        rig.tailPos[0],
        rig.tailPos[1],
        to[0],
        to[1],
        QUADRUPED_SIT_CONFIG.TAIL_LIFT_ROT_RAD
      );
    }
    drawRotatedPart(
      `mod_character_${species}_legBack`,
      rig.legs.bBack[0],
      rig.legs.bBack[1],
      0.5,
      0.14,
      QUADRUPED_SIT_CONFIG.HIND_BACK_ROT_RAD
    );
    drawRotatedPart(`mod_character_${species}_body`, rig.bodyPos[0], rig.bodyPos[1], 0.5, 0.5, 0);
    drawRotatedPart(
      `mod_character_${species}_legFront`,
      rig.legs.fBack[0],
      rig.legs.fBack[1],
      0.5,
      0.14,
      QUADRUPED_SIT_CONFIG.HIND_FRONT_ROT_RAD
    );
    drawRotatedPart(
      `mod_character_${species}_head`,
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
        if (sitData[(y * SIZE + x) * 4 + 3] >= HULL_SOLID_ALPHA_MIN) {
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
