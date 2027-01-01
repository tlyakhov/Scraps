'use strict';

/**
 * Background Paper-Cutout Scenery Prop & Bird Perch Manager.
 *
 * Places biome-matched modular SVG trees, bushes, signs, and rocks along the terrain rim
 * (depth 17) and extracts exact foot-aligned bird perch world coordinates from prop artwork.
 */

import { WATER_Y, RENDER_DEPTH } from '../../game/constants.js';
import { EDITOR_PROP_KINDS } from '../../game/customLevelStore.js';
import {
  modularAssets,
  ModularFrameAnimator,
  computeSpriteWorldPoint,
} from '../modularAssetLoader.js';
import { getBackgroundPropBaseTint } from '../sceneLightingTint.js';

export const SCENERY_DENSITY_CONFIG = Object.freeze({
  LANDMARK_SCALE_MULT: 1.0,
  LANDMARK_MIN_COUNT: 1,
  LANDMARK_MAX_COUNT: 2,
  LANDMARK_MIN_GAP_PX: 130,
  LANDMARK_PAIR_GAP_PX: 520,
  LARGE_BASE_COUNT: 12,
  LARGE_MIN_GAP_PX: 96,
  SMALL_BASE_COUNT: 21,
  SMALL_MIN_GAP_PX: 54,
});

export function spawnBackgroundSceneryProps(renderer, rng) {
  const W = renderer.physics.width;
  const scaleCount = Math.max(0.7, W / 2880);
  const placedXs = [];

  const nearOutcrop = (x) =>
    renderer.physics.solidOutcrops.some((r) => Math.abs(r.cx - x) < r.rx + 26);

  const pickValidSpot = (minGap = 38) => {
    for (let tries = 0; tries < 28; tries++) {
      const x = Math.floor(150 + rng() * Math.max(200, W - 300));
      if (nearOutcrop(x)) continue;
      if (placedXs.some((px) => Math.abs(px - x) < minGap)) continue;
      const y = renderer.physics.findTopGroundY(x);
      if (y === null || y > (renderer.physics.waterY || WATER_Y) - 34) continue;
      const yL = renderer.physics.findTopGroundY(x - 14);
      const yR = renderer.physics.findTopGroundY(x + 14);
      if (yL === null || yR === null || Math.abs(yL - yR) > 13) continue;
      placedXs.push(x);
      const biome = renderer.physics.getBiomeAt(x, y + 4);
      return { x, y, slope: Math.atan2(yR - yL, 28), biome };
    }
    return null;
  };

  const bgTint = getBackgroundPropBaseTint(renderer.theme.id);

  const addBgProp = (texKey, x, y, scale, rot = 0, frames = null, fps = 0, flipX = false, alpha = 0.78) => {
    if (!texKey) return;
    const sp = renderer.scene.add
      .image(x, y + 6, texKey)
      .setOrigin(0.5, 0.94)
      .setScale(scale / 1.5)
      .setFlipX(flipX)
      .setRotation(rot)
      .setTint(bgTint)
      .setAlpha(alpha)
      .setDepth(17);

    let anim = null;
    if (frames && frames.length > 1 && fps > 0) {
      anim = new ModularFrameAnimator(sp, frames, fps, true);
      renderer.animators.push(anim);
    }
    const perchNorm = modularAssets.getTexturePerchPoint(texKey);
    const perchPt = computeSpriteWorldPoint(sp, perchNorm.normX, perchNorm.normY);
    renderer.decorations.push({
      x,
      y,
      texKey,
      perchX: perchPt.x,
      perchY: perchPt.y,
      sprite: sp,
      anim,
      destroyed: false,
    });
  };

  // Custom Levels use the exact player-placed scenery props instead of random scatter!
  if (renderer.physics.customLevel) {
    const list = Array.isArray(renderer.physics.customLevel.props)
      ? renderer.physics.customLevel.props
      : [];
    for (const pr of list) {
      const def = EDITOR_PROP_KINDS.find((k) => k.id === pr.propId);
      if (!def) continue;
      const frames = modularAssets.getFrames(def.bank);
      if (!frames || !frames.length) continue;
      addBgProp(
        frames[0],
        pr.x,
        pr.y,
        pr.scale || def.scale || 0.9,
        0,
        frames.length > 1 ? frames : null,
        frames.length > 1 ? 1.6 : 0,
        !!pr.flipX
      );
    }
    return;
  }

  // Asset pools from our modular SVG manifest
  const assets = {
    pine: modularAssets.getFrames('mod_terrain_tree_pine'),
    round: modularAssets.getFrames('mod_terrain_tree_round'),
    birch: modularAssets.getFrames('mod_terrain_tree_birch'),
    snowPine: modularAssets.getFrames('mod_terrain_tree_snow_pine'),
    iceCrystal: modularAssets.getFrames('mod_terrain_ice_crystal'),
    cattail: modularAssets.getFrames('mod_terrain_cattail_reed'),
    lilyPad: modularAssets.getFrames('mod_terrain_lily_pad'),
    streetlamp: modularAssets.getFrames('mod_terrain_streetlamp'),
    trafficCone: modularAssets.getFrames('mod_terrain_traffic_cone'),
    brickPillar: modularAssets.getFrames('mod_terrain_brick_pillar'),
    glassPrism: modularAssets.getFrames('mod_terrain_glass_prism'),
    dryShrub: modularAssets.getFrames('mod_terrain_dry_shrub'),
    signpost: modularAssets.getFrames('mod_terrain_signpost'),
    fence: modularAssets.getFrames('mod_terrain_fence'),
    stump: modularAssets.getFrames('mod_terrain_stump'),
    bush: modularAssets.getFrames('mod_terrain_bush'),
    fern: modularAssets.getFrames('mod_terrain_fern'),
    mushroom: modularAssets.getFrames('mod_terrain_mushroom'),
    tallGrass: modularAssets.getFrames('mod_terrain_tall_grass'),
    daisy: modularAssets.getFrames('mod_terrain_flower_daisy'),
    tulip: modularAssets.getFrames('mod_terrain_flower_tulip'),
    cosmos: modularAssets.getFrames('mod_terrain_flower_cosmos'),
    // Curated biome-specific Hero Landmarks (Phase 2 environmental storytelling)
    landmarkWindmill: modularAssets.getFrames('mod_terrain_landmark_windmill'),
    landmarkChalet: modularAssets.getFrames('mod_terrain_landmark_alpine_chalet'),
    landmarkLighthouse: modularAssets.getFrames('mod_terrain_landmark_lighthouse'),
    landmarkBrickArch: modularAssets.getFrames('mod_terrain_landmark_brick_arch'),
    landmarkGreenhouse: modularAssets.getFrames('mod_terrain_landmark_greenhouse'),
  };

  // 0. Curated Hero Landmarks (1-2 memorable biome focal points spaced widely across the map)
  const landmarkCount = Math.max(
    SCENERY_DENSITY_CONFIG.LANDMARK_MIN_COUNT,
    Math.min(
      SCENERY_DENSITY_CONFIG.LANDMARK_MAX_COUNT,
      Math.round(SCENERY_DENSITY_CONFIG.LANDMARK_SCALE_MULT * scaleCount)
    )
  );
  const landmarkXs = [];
  for (let i = 0; i < landmarkCount; i++) {
    let pt = null;
    for (let tries = 0; tries < 24; tries++) {
      const cand = pickValidSpot(SCENERY_DENSITY_CONFIG.LANDMARK_MIN_GAP_PX);
      if (!cand) break;
      if (landmarkXs.some((lx) => Math.abs(lx - cand.x) < SCENERY_DENSITY_CONFIG.LANDMARK_PAIR_GAP_PX)) continue;
      pt = cand;
      break;
    }
    if (!pt) continue;
    landmarkXs.push(pt.x);
    const flip = rng() < 0.5;
    switch (pt.biome) {
      case 'snow_ice':
        if (assets.landmarkChalet.length) {
          addBgProp(assets.landmarkChalet[0], pt.x, pt.y + 2, 1.04 + rng() * 0.14, pt.slope * 0.08, null, 0, flip, 0.84);
        }
        break;
      case 'brick':
      case 'concrete':
        if (assets.landmarkBrickArch.length) {
          addBgProp(assets.landmarkBrickArch[0], pt.x, pt.y + 2, 1.02 + rng() * 0.14, pt.slope * 0.06, null, 0, flip, 0.84);
        }
        break;
      case 'glass':
        if (assets.landmarkGreenhouse.length) {
          addBgProp(assets.landmarkGreenhouse[0], pt.x, pt.y + 2, 1.02 + rng() * 0.14, pt.slope * 0.08, null, 0, flip, 0.82);
        }
        break;
      case 'shallow_water':
      case 'dirt':
        if (assets.landmarkLighthouse.length) {
          addBgProp(assets.landmarkLighthouse[0], pt.x, pt.y + 2, 1.02 + rng() * 0.14, pt.slope * 0.08, null, 0, flip, 0.84);
        }
        break;
      default:
        if (assets.landmarkWindmill.length) {
          addBgProp(
            assets.landmarkWindmill[0],
            pt.x,
            pt.y + 2,
            1.05 + rng() * 0.14,
            pt.slope * 0.08,
            assets.landmarkWindmill,
            1.6,
            flip,
            0.84
          );
        }
        break;
    }
  }

  // 1. Large biome props (trees, snow pines, streetlamps, brick pillars, glass spires, cattails)
  const largeCount = Math.round(SCENERY_DENSITY_CONFIG.LARGE_BASE_COUNT * scaleCount);
  for (let i = 0; i < largeCount; i++) {
    const pt = pickValidSpot(SCENERY_DENSITY_CONFIG.LARGE_MIN_GAP_PX);
    if (!pt) continue;
    const r = rng();
    const flip = rng() < 0.5;
    switch (pt.biome) {
      case 'snow_ice':
        if (r < 0.55) addBgProp(assets.snowPine[0], pt.x, pt.y, 0.78 + rng() * 0.34, pt.slope * 0.16, null, 0, flip);
        else if (r < 0.88) addBgProp(assets.iceCrystal[0], pt.x, pt.y, 0.78 + rng() * 0.32, pt.slope * 0.25, assets.iceCrystal, 1.4, flip);
        else addBgProp(assets.signpost[0], pt.x, pt.y, 0.76, pt.slope * 0.2, null, 0, flip);
        break;
      case 'concrete':
        if (r < 0.52) addBgProp(assets.streetlamp[0], pt.x, pt.y, 0.82 + rng() * 0.18, pt.slope * 0.1, null, 0, flip);
        else if (r < 0.8) addBgProp(assets.trafficCone[0], pt.x, pt.y, 0.85 + rng() * 0.18, pt.slope * 0.45, null, 0, flip);
        else addBgProp(assets.signpost[0], pt.x, pt.y, 0.78, pt.slope * 0.18, null, 0, flip);
        break;
      case 'brick':
        if (r < 0.48) addBgProp(assets.brickPillar[0], pt.x, pt.y, 0.78 + rng() * 0.24, pt.slope * 0.15, null, 0, flip);
        else if (r < 0.8) addBgProp(assets.streetlamp[0], pt.x, pt.y, 0.82 + rng() * 0.16, pt.slope * 0.1, null, 0, flip);
        else addBgProp(assets.fence[0], pt.x, pt.y, 0.82, pt.slope * 0.55);
        break;
      case 'glass':
        if (r < 0.68) addBgProp(assets.glassPrism[0], pt.x, pt.y, 0.78 + rng() * 0.36, pt.slope * 0.2, assets.glassPrism, 1.5, flip, 0.84);
        else addBgProp(assets.iceCrystal[0], pt.x, pt.y, 0.74 + rng() * 0.26, pt.slope * 0.22, assets.iceCrystal, 1.6, flip, 0.82);
        break;
      case 'shallow_water':
        if (r < 0.62) addBgProp(assets.cattail[0], pt.x, pt.y, 0.84 + rng() * 0.28, pt.slope * 0.22, assets.cattail, 1.6 + rng() * 0.6, flip);
        else if (r < 0.88) addBgProp(assets.lilyPad[0], pt.x, pt.y + 2, 0.82 + rng() * 0.25, pt.slope * 0.4, null, 0, flip);
        else addBgProp(assets.fern[0], pt.x, pt.y, 0.8, pt.slope * 0.3, null, 0, flip);
        break;
      case 'dirt':
        if (r < 0.46) addBgProp(assets.dryShrub[0], pt.x, pt.y, 0.82 + rng() * 0.28, pt.slope * 0.35, null, 0, flip);
        else if (r < 0.78) addBgProp(assets.stump[0], pt.x, pt.y, 0.78 + rng() * 0.22, pt.slope * 0.45, null, 0, flip);
        else addBgProp(assets.signpost[0], pt.x, pt.y, 0.78, pt.slope * 0.25, null, 0, flip);
        break;
      case 'high_grass':
        if (r < 0.35) addBgProp(assets.birch[0], pt.x, pt.y, 0.78 + rng() * 0.3, pt.slope * 0.16, null, 0, flip);
        else if (r < 0.75) addBgProp(assets.tallGrass[0], pt.x, pt.y, 1.05 + rng() * 0.35, pt.slope * 0.25, assets.tallGrass, 1.9 + rng() * 0.7, flip);
        else addBgProp(assets.fern[0], pt.x, pt.y, 0.92 + rng() * 0.26, pt.slope * 0.3, null, 0, flip);
        break;
      default: {
        // Lush Grass
        const key = r < 0.38 ? assets.pine[0] : r < 0.7 ? assets.round[0] : assets.birch[0];
        addBgProp(key, pt.x, pt.y, 0.74 + rng() * 0.34, pt.slope * 0.18, null, 0, flip);
        break;
      }
    }
  }

  // 2. Smaller ground-cover biome foliage & accents
  const smallCount = Math.round(SCENERY_DENSITY_CONFIG.SMALL_BASE_COUNT * scaleCount);
  for (let i = 0; i < smallCount; i++) {
    const pt = pickValidSpot(SCENERY_DENSITY_CONFIG.SMALL_MIN_GAP_PX);
    if (!pt) continue;
    const r = rng();
    const flip = rng() < 0.5;
    switch (pt.biome) {
      case 'snow_ice':
        addBgProp(assets.iceCrystal[0], pt.x, pt.y, 0.55 + rng() * 0.26, pt.slope * 0.3, assets.iceCrystal, 1.5, flip);
        break;
      case 'concrete':
        if (r < 0.55) addBgProp(assets.trafficCone[0], pt.x, pt.y, 0.72 + rng() * 0.2, pt.slope * 0.4, null, 0, flip);
        else addBgProp(assets.fence[0], pt.x, pt.y, 0.74, pt.slope * 0.55);
        break;
      case 'brick':
        if (r < 0.5) addBgProp(assets.bush[0], pt.x, pt.y, 0.66 + rng() * 0.22, pt.slope * 0.35, null, 0, flip);
        else addBgProp(assets.fence[0], pt.x, pt.y, 0.72, pt.slope * 0.55);
        break;
      case 'glass':
        addBgProp(assets.glassPrism[0], pt.x, pt.y, 0.52 + rng() * 0.26, pt.slope * 0.28, assets.glassPrism, 1.8, flip, 0.8);
        break;
      case 'shallow_water':
        if (r < 0.55) addBgProp(assets.lilyPad[0], pt.x, pt.y + 2, 0.76 + rng() * 0.24, pt.slope * 0.35, null, 0, flip);
        else addBgProp(assets.cattail[0], pt.x, pt.y, 0.68 + rng() * 0.24, pt.slope * 0.25, assets.cattail, 1.8, flip);
        break;
      case 'dirt':
        if (r < 0.6) addBgProp(assets.dryShrub[0], pt.x, pt.y, 0.66 + rng() * 0.24, pt.slope * 0.35, null, 0, flip);
        else addBgProp(assets.mushroom[0], pt.x, pt.y, 0.68 + rng() * 0.2, pt.slope * 0.3, null, 0, flip);
        break;
      case 'high_grass':
        if (r < 0.58) addBgProp(assets.tallGrass[0], pt.x, pt.y, 0.96 + rng() * 0.38, pt.slope * 0.28, assets.tallGrass, 2.0 + rng() * 0.8, flip);
        else if (r < 0.8) addBgProp(assets.fern[0], pt.x, pt.y, 0.82 + rng() * 0.28, pt.slope * 0.32, null, 0, flip);
        else addBgProp(assets.cosmos[0], pt.x, pt.y, 0.84 + rng() * 0.22, pt.slope * 0.22, assets.cosmos, 1.6, flip);
        break;
      default:
        // Lush Grass flowers & foliage
        if (r < 0.18) addBgProp(assets.bush[0], pt.x, pt.y, 0.68 + rng() * 0.26, pt.slope * 0.4, null, 0, flip);
        else if (r < 0.34) addBgProp(assets.fern[0], pt.x, pt.y, 0.72 + rng() * 0.26, pt.slope * 0.35, null, 0, flip);
        else if (r < 0.48) addBgProp(assets.mushroom[0], pt.x, pt.y, 0.72 + rng() * 0.24, pt.slope * 0.3, null, 0, flip);
        else if (r < 0.64) addBgProp(assets.tallGrass[0], pt.x, pt.y, 0.74 + rng() * 0.24, pt.slope * 0.3, assets.tallGrass, 1.8, flip);
        else if (r < 0.76) addBgProp(assets.daisy[0], pt.x, pt.y, 0.8 + rng() * 0.24, pt.slope * 0.22, assets.daisy, 1.5, flip);
        else if (r < 0.88) addBgProp(assets.tulip[0], pt.x, pt.y, 0.78 + rng() * 0.24, pt.slope * 0.22, assets.tulip, 1.4, flip);
        else addBgProp(assets.cosmos[0], pt.x, pt.y, 0.8 + rng() * 0.24, pt.slope * 0.22, assets.cosmos, 1.6, flip);
        break;
    }
  }

  // 3. Subtle tabletop-stage foreground framing silhouettes at the extreme outer left/right flanks
  //    (strictly outside the gameplay arena margin, low alpha so combat is never obstructed)
  const wy = renderer.physics.waterY || WATER_Y;
  const edgeFlanks = [
    { x: 64, flip: false },
    { x: W - 64, flip: true },
  ];
  for (const flank of edgeFlanks) {
    const gy = renderer.physics.findTopGroundY(flank.x);
    if (gy === null || gy > wy - 20) continue;
    const biome = renderer.physics.getBiomeAt(flank.x, gy + 4);
    const key =
      biome === 'snow_ice'
        ? assets.snowPine[0]
        : biome === 'shallow_water'
          ? assets.cattail[0]
          : biome === 'glass'
            ? assets.glassPrism[0]
            : assets.fern[0] || assets.bush[0];
    if (!key) continue;
    const fg = renderer.scene.add
      .image(flank.x, gy + 14, key)
      .setOrigin(0.5, 0.94)
      .setScale(0.72)
      .setFlipX(flank.flip)
      .setTint(bgTint)
      .setAlpha(0.38)
      .setDepth(35.5);
    renderer.decorations.push({
      x: flank.x,
      y: gy,
      texKey: key,
      perchX: flank.x,
      perchY: gy - 32,
      sprite: fg,
      anim: null,
      destroyed: false,
    });
  }
}

/**
 * Distributes illuminated paper-craft landscape light fixtures (old-timey streetlamps,
 * flickering tiki torches, wooden hanging lanterns, and crystal beacons) randomly yet
 * evenly across the entire terrain & floating ledges so the battlefield stays clearly
 * illuminated at night without Scraps ever emitting light themselves!
 */

/**
 * Returns live elevated background scenery spots (trees, signposts, lamps, pillars, fences,
 * bushes, stumps) where foreground-sky paper birds can land, rest, and take off!
 */
export function getBirdPerches(renderer) {
  const perches = [];
  const perchablePattern =
    /tree_|streetlamp|brick_pillar|signpost|fence|stump|bush|dry_shrub|ice_crystal|glass_prism|landmark_/;
  for (let i = 0; i < renderer.decorations.length; i++) {
    const d = renderer.decorations[i];
    if (d.destroyed || !d.sprite || !d.texKey || !perchablePattern.test(d.texKey)) continue;
    // Only perch if the landing spot above the prop is clear air (not buried under an overhang)
    const px = d.perchX ?? d.x;
    const py = d.perchY ?? d.y - 36;
    if (renderer.physics.isSolid(px, py - 6)) continue;
    perches.push({
      id: `dec_${i}`,
      x: px,
      y: py,
      depth: d.sprite.depth,
      isLight: false,
      ref: d,
    });
  }
  for (let i = 0; i < renderer.lights.length; i++) {
    const lt = renderer.lights[i];
    if (lt.destroyed || !lt.sprite || lt.kind === 'tiki') continue;
    const texKey = lt.litFrames?.[0] || lt.sprite.texture?.key;
    const perchNorm = modularAssets.getTexturePerchPoint(texKey);
    const perchPt = computeSpriteWorldPoint(lt.sprite, perchNorm.normX, perchNorm.normY);
    if (renderer.physics.isSolid(perchPt.x, perchPt.y - 6)) continue;
    perches.push({
      id: `light_${i}`,
      x: perchPt.x,
      y: perchPt.y,
      depth: lt.sprite.depth,
      isLight: true,
      ref: lt,
    });
  }
  return perches;
}

