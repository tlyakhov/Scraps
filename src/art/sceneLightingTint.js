'use strict';

/**
 * Pure Color & Scene-Lighting Tint Utilities for Cohesive Paper-Diorama Rendering.
 *
 * Enforces:
 *  - A strict 3-band value/saturation hierarchy (background scenery recedes gently toward
 *    theme sky ambient so foreground Scraps always pop without cartoon outlines).
 *  - Dynamic per-Scrap time-of-day + nearby landscape-lamp + explosion-flash tinting so
 *    Scraps feel physically illuminated by the world around them while staying readable.
 */

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Linearly blends two 24-bit RGB hex colors (`0xRRGGBB`).
 */
export function lerpRgbHex(c1, c2, t) {
  const k = clamp01(t);
  const r = Math.round(((c1 >> 16) & 0xff) + (((c2 >> 16) & 0xff) - ((c1 >> 16) & 0xff)) * k);
  const g = Math.round(((c1 >> 8) & 0xff) + (((c2 >> 8) & 0xff) - ((c1 >> 8) & 0xff)) * k);
  const b = Math.round((c1 & 0xff) + ((c2 & 0xff) - (c1 & 0xff)) * k);
  return (r << 16) | (g << 8) | b;
}

/**
 * Multiplies two 24-bit RGB hex colors component-wise (`0xRRGGBB`).
 */
export function multiplyRgbHex(c1, c2) {
  const r = Math.round((((c1 >> 16) & 0xff) * ((c2 >> 16) & 0xff)) / 255);
  const g = Math.round((((c1 >> 8) & 0xff) * ((c2 >> 8) & 0xff)) / 255);
  const b = Math.round(((c1 & 0xff) * (c2 & 0xff)) / 255);
  return (r << 16) | (g << 8) | b;
}

/**
 * Returns the atmospheric midground tint for background scenery props (`depth 17`) so they
 * gently recede behind high-contrast foreground Scraps (`depth 30`).
 */
export function getBackgroundPropBaseTint(themeId) {
  switch (themeId) {
    case 'alpine':
    case 'coastal':
      return 0xdce6f0;
    case 'autumn':
      return 0xeddcd0;
    case 'canyon':
      return 0xebd9ca;
    default:
      return 0xe2e8dc;
  }
}

/**
 * Combines the theme's atmospheric midground tint with the live time-of-day terrain tint.
 */
export function computeBackgroundPropTint({ themeId = 'meadow', terrainTintHex = 0xffffff } = {}) {
  return multiplyRgbHex(getBackgroundPropBaseTint(themeId), terrainTintHex);
}

/**
 * Computes a Scrap's live dynamic scene-lighting tint (`0xRRGGBB`) from:
 *  - Time-of-day ambient tint (kept ~38% brighter than terrain at night for clear readability)
 *  - Golden-hour warmth at sunrise/sunset
 *  - Proximity illumination from nearby lit landscape lamps (matching bulb RGB & flicker)
 *  - Transient warm glow from nearby explosions (`flashBoost` in `[0, 1]`)
 */
export function computeCharacterSceneTint({
  terrainTintHex = 0xffffff,
  x = 0,
  y = 0,
  nightWeight = 0,
  goldenWeight = 0,
  lights = null,
  lightsExtinguished = false,
  timeSec = 0,
  flashBoost = 0,
} = {}) {
  // Preserve figure-ground clarity: Scraps adopt ~62% of dark night tint so silhouettes stay legible
  const baseHex = lerpRgbHex(0xffffff, terrainTintHex, 0.62);
  let r = (baseHex >> 16) & 0xff;
  let g = (baseHex >> 8) & 0xff;
  let b = baseHex & 0xff;

  // Subtle warm golden-hour rim lift at dawn/dusk
  const gLift = clamp01(goldenWeight) * 0.14;
  if (gLift > 0.002) {
    r = r + (255 - r) * gLift;
    g = g + (232 - g) * (gLift * 0.72);
    b = b + (196 - b) * (gLift * 0.35);
  }

  // Warm/crystalline proximity glow from nearby lit landscape fixtures at dusk & night
  const lampStrength = clamp01((nightWeight + goldenWeight * 0.55 - 0.04) / 0.64);
  if (!lightsExtinguished && lampStrength > 0.01 && Array.isArray(lights) && lights.length > 0) {
    let addR = 0;
    let addG = 0;
    let addB = 0;
    for (let i = 0; i < lights.length; i++) {
      const lt = lights[i];
      if (!lt || lt.destroyed) continue;
      const rad = Math.max(80, lt.radius || 320);
      const dx = x - (lt.lightX ?? lt.x ?? 0);
      const dy = (y - 22) - (lt.lightY ?? lt.y ?? 0);
      const distSq = dx * dx + dy * dy;
      if (distSq >= rad * rad) continue;
      const dist = Math.sqrt(distSq);
      const atten = Math.pow(1 - dist / rad, 1.8);
      const flick =
        1 +
        Math.sin(timeSec * (lt.kind === 'tiki' ? 11.5 : 3.2) + (lt.phase || 0)) *
          (lt.flickerAmp || 0.04);
      const weight = atten * flick * lampStrength * 0.72;
      const col = lt.color || [1.0, 0.84, 0.52];
      addR += col[0] * 255 * weight;
      addG += col[1] * 255 * weight;
      addB += col[2] * 255 * weight;
    }
    if (addR > 0 || addG > 0 || addB > 0) {
      r = Math.min(255, r + addR * 0.42);
      g = Math.min(255, g + addG * 0.40);
      b = Math.min(255, b + addB * 0.38);
    }
  }

  // Brief fiery warm flash when an explosion detonates nearby
  const f = clamp01(flashBoost);
  if (f > 0.005) {
    r = Math.min(255, r + (255 - r) * f * 0.85);
    g = Math.min(255, g + (222 - g) * f * 0.55);
    b = Math.max(0, b * (1 - f * 0.25));
  }

  // Quantize to 2-bit-stripped 6-bit steps (4-unit buckets) so Phaser tint dirty checks skip jitter
  const qr = Math.min(255, Math.max(0, Math.round(r / 3) * 3));
  const qg = Math.min(255, Math.max(0, Math.round(g / 3) * 3));
  const qb = Math.min(255, Math.max(0, Math.round(b / 3) * 3));
  return (qr << 16) | (qg << 8) | qb;
}
