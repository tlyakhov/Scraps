'use strict';

/**
 * Landscape Light Fixture & Day/Night Illumination Manager.
 *
 * Spawns paper-cutout torches, lampposts, and lanterns (sourced from WFC light slots
 * or custom editor levels), handles daytime flame extinguishing with smoke wisps,
 * and synchronizes additive glow tinting with the day/night cycle.
 */

import { WATER_Y, RENDER_DEPTH } from '../../game/constants.js';
import { EDITOR_PROP_KINDS } from '../../game/customLevelStore.js';
import { modularAssets, ModularFrameAnimator } from '../modularAssetLoader.js';

export function spawnLandscapeLights(renderer, rng) {
  renderer.lights = [];
  renderer.lightsExtinguished = false;
  renderer.lightAnimators = [];
  const W = renderer.physics.width;
  const wy = renderer.physics.waterY || WATER_Y;
  const margin = Math.max(150, Math.round(W * 0.065));
  const usableW = Math.max(300, W - margin * 2);
  const sectorCount = Math.max(6, Math.min(11, Math.round(W / 310)));
  const sectorW = usableW / sectorCount;

  const lampFrames = {
    streetlamp: modularAssets.getFrames('mod_terrain_light_streetlamp'),
    tiki: modularAssets.getFrames('mod_terrain_light_tiki_torch'),
    lantern: modularAssets.getFrames('mod_terrain_light_lantern_post'),
    crystal: modularAssets.getFrames('mod_terrain_light_crystal_beacon'),
  };
  const lampOffKeys = {
    streetlamp: modularAssets.getFrames('mod_terrain_light_streetlamp_off')[0] || null,
    tiki: modularAssets.getFrames('mod_terrain_light_tiki_torch_off')[0] || null,
    lantern: modularAssets.getFrames('mod_terrain_light_lantern_post_off')[0] || null,
    crystal: modularAssets.getFrames('mod_terrain_light_crystal_beacon_off')[0] || null,
  };

  const pickLightKind = (biome) => {
    const r = rng();
    if (biome === 'concrete' || biome === 'brick') return 'streetlamp';
    if (biome === 'glass') return 'crystal';
    if (biome === 'snow_ice') return r < 0.52 ? 'streetlamp' : r < 0.82 ? 'crystal' : 'lantern';
    if (biome === 'shallow_water' || biome === 'dirt') return r < 0.65 ? 'tiki' : 'lantern';
    if (biome === 'high_grass') return r < 0.5 ? 'tiki' : 'lantern';
    return r < 0.38 ? 'streetlamp' : r < 0.72 ? 'lantern' : 'tiki';
  };

  const placeFixtureAt = (x, y, slope, biome, forcedKind = null, forcedFlip = null) => {
    if (renderer.lights.length >= 16) return;
    const kind = forcedKind || pickLightKind(biome);
    const frames = lampFrames[kind];
    if (!frames || !frames.length) return;

    const scale = kind === 'streetlamp' ? 0.96 : kind === 'lantern' ? 0.92 : 0.88;
    const flipX = forcedFlip !== null ? !!forcedFlip : rng() < 0.5;
    const sp = renderer.scene.add
      .image(x, y + 5, frames[0])
      .setOrigin(0.5, 0.95)
      .setScale(scale / 1.5)
      .setFlipX(flipX)
      .setRotation(slope * 0.14)
      .setDepth(RENDER_DEPTH.FOREGROUND_LIGHTS);

    const fps = kind === 'tiki' ? 6.0 + rng() * 2.0 : 2.2 + rng() * 0.8;
    const anim = frames.length > 1 ? new ModularFrameAnimator(sp, frames, fps, true) : null;
    if (anim) renderer.lightAnimators.push(anim);

    // Compute exact world position of the glowing bulb / flame tip
    let bulbDx = 0;
    let bulbDy = -50;
    let color = [1.0, 0.84, 0.52];
    let radius = 330;
    let flickerAmp = 0.05;
    switch (kind) {
      case 'streetlamp':
        bulbDy = -56 * scale;
        color = [1.0, 0.87, 0.58];
        radius = 355;
        flickerAmp = 0.035;
        break;
      case 'tiki':
        bulbDy = -49 * scale;
        color = [1.0, 0.64, 0.28];
        radius = 320;
        flickerAmp = 0.11;
        break;
      case 'lantern':
        bulbDx = (flipX ? -9 : 9) * scale;
        bulbDy = -36 * scale;
        color = [1.0, 0.78, 0.40];
        radius = 340;
        flickerAmp = 0.065;
        break;
      case 'crystal':
        bulbDy = -44 * scale;
        color = [0.64, 0.94, 1.0];
        radius = 335;
        flickerAmp = 0.045;
        break;
      default:
        break;
    }

    renderer.lights.push({
      kind,
      x,
      y,
      lightX: x + bulbDx,
      lightY: y + bulbDy,
      color,
      radius,
      flickerAmp,
      phase: rng() * Math.PI * 2,
      sprite: sp,
      litFrames: frames,
      offKey: lampOffKeys[kind] || frames[0],
      anim,
      destroyed: false,
    });
  };

  // Custom Levels place ONLY the player's exact placed lights!
  if (renderer.physics.customLevel) {
    const list = Array.isArray(renderer.physics.customLevel.lights)
      ? renderer.physics.customLevel.lights
      : [];
    for (const lt of list) {
      placeFixtureAt(lt.x, lt.y, 0, 'grass', lt.kind, !!lt.flipX);
    }
    return;
  }

  // WFC-generated maps place the exact light fixtures resolved by Wave Function Collapse!
  if (Array.isArray(renderer.physics.wfcLights) && renderer.physics.wfcLights.length > 0) {
    for (const lt of renderer.physics.wfcLights) {
      placeFixtureAt(lt.x, lt.y, lt.slope || 0, lt.biome || 'grass', lt.kind, !!lt.flipX);
    }
    return;
  }

  // 1. One randomly jittered fixture per evenly spaced horizontal sector across the island
  for (let s = 0; s < sectorCount; s++) {
    const sx0 = margin + s * sectorW;
    let placed = false;
    for (let tries = 0; tries < 24; tries++) {
      const x = Math.round(sx0 + (0.14 + rng() * 0.72) * sectorW);
      const y = renderer.physics.findTopGroundY(x);
      if (y === null || y > wy - 36 || y < 130) continue;
      const yL = renderer.physics.findTopGroundY(x - 12);
      const yR = renderer.physics.findTopGroundY(x + 12);
      if (yL === null || yR === null || Math.abs(yL - yR) > 16) continue;
      const biome = renderer.physics.getBiomeAt(x, y + 4);
      placeFixtureAt(x, y, Math.atan2(yR - yL, 24), biome);
      placed = true;
      break;
    }
    if (!placed) {
      const cx = Math.round(sx0 + sectorW * 0.5);
      const cy = renderer.physics.findTopGroundY(cx);
      if (cy !== null && cy < wy - 28) {
        placeFixtureAt(cx, cy, 0, renderer.physics.getBiomeAt(cx, cy + 4));
      }
    }
  }

  // 2. Add a light fixture on each elevated floating ledge not already closely lit!
  for (const ledge of renderer.physics.floatingLedges) {
    if (renderer.lights.length >= 16) break;
    const lx = Math.round(ledge.lx + (rng() - 0.5) * ledge.lw * 0.55);
    // Scan specifically around the ledge's height rather than the ground far below
    let ly = null;
    for (let sy = Math.max(80, Math.round(ledge.ly - 26)); sy < Math.round(ledge.ly + 24); sy++) {
      if (renderer.physics.isSolid(lx, sy)) {
        ly = sy;
        break;
      }
    }
    if (ly === null) continue;
    if (renderer.lights.some((lt) => Math.hypot(lt.x - lx, lt.y - ly) < 170)) continue;
    const biome = ledge.biome || renderer.physics.getBiomeAt(lx, ly + 4);
    placeFixtureAt(lx, ly, 0, biome);
  }
}


export function setLightsExtinguished(renderer, extinguished, emitWisp = false) {
  const next = !!extinguished;
  if (next === renderer.lightsExtinguished) return;
  renderer.lightsExtinguished = next;

  const bgLampOffKey = modularAssets.getFrames('mod_terrain_streetlamp_off')[0] || null;
  const bgLampOnKey = modularAssets.getFrames('mod_terrain_streetlamp')[0] || null;

  for (const lt of renderer.lights) {
    if (lt.destroyed || !lt.sprite) continue;
    if (next) {
      if (lt.offKey) lt.sprite.setTexture(lt.offKey);
      if (emitWisp && lt.kind === 'tiki' && renderer.scene?.spawnSmokePuff) {
        renderer.scene.spawnSmokePuff(lt.lightX, lt.lightY, 0.24, 0xdfe4e8);
      }
    } else if (lt.litFrames && lt.litFrames[0]) {
      lt.sprite.setTexture(lt.litFrames[0]);
    }
  }

  if (bgLampOffKey && bgLampOnKey) {
    for (const d of renderer.decorations) {
      if (d.destroyed || !d.sprite) continue;
      if (d.texKey === bgLampOnKey) {
        d.sprite.setTexture(next ? bgLampOffKey : bgLampOnKey);
      }
    }
  }
}


export function setLightingTint(renderer, tintHex, timeOfDayMeta = null) {
  if (timeOfDayMeta && typeof timeOfDayMeta.tone === 'string') {
    const shouldExtinguish = timeOfDayMeta.tone === 'day';
    const hadPrevState = renderer._hasAppliedTodState;
    renderer._hasAppliedTodState = true;
    renderer.setLightsExtinguished(shouldExtinguish, hadPrevState);
  }

  // Dirty-check: skip touching 100+ terrain tiles, props, and lights when quantized tint is unchanged!
  if (
    tintHex === renderer._lastAppliedTintHex &&
    renderer.lightsExtinguished === renderer._lastLightsExtinguishedTint
  ) {
    return;
  }
  renderer._lastAppliedTintHex = tintHex;
  renderer._lastLightsExtinguishedTint = renderer.lightsExtinguished;

  const tr = ((tintHex >> 16) & 0xff) / 255;
  const tg = ((tintHex >> 8) & 0xff) / 255;
  const tb = (tintHex & 0xff) / 255;
  renderer.lightingRgb[0] = tr;
  renderer.lightingRgb[1] = tg;
  renderer.lightingRgb[2] = tb;

  for (let i = 0; i < renderer.mainTiles.length; i++) {
    renderer.mainTiles[i].sprite.setTint(tintHex);
  }
  if (renderer.glassDisplay && !renderer.glassIsShader && typeof renderer.glassDisplay.setTint === 'function') {
    renderer.glassDisplay.setTint(tintHex);
  }

  const baseTint =
    renderer.theme.id === 'alpine' || renderer.theme.id === 'coastal'
      ? 0xeaf0f5
      : renderer.theme.id === 'autumn'
        ? 0xf6ede2
        : 0xf2f4ec;
  const r = Math.round(((baseTint >> 16) & 0xff) * tr);
  const g = Math.round(((baseTint >> 8) & 0xff) * tg);
  const b = Math.round((baseTint & 0xff) * tb);
  const combined = (r << 16) | (g << 8) | b;
  for (let i = 0; i < renderer.decorations.length; i++) {
    const d = renderer.decorations[i];
    if (!d.destroyed && d.sprite) {
      d.sprite.setTint(combined);
    }
  }

  // Lit fixtures glow warmly in low light; extinguished daytime fixtures use natural ambient tint!
  const lampTint = renderer.lightsExtinguished
    ? tintHex
    : (Math.round(255 * (0.72 + 0.28 * tr)) << 16) |
      (Math.round(255 * (0.72 + 0.28 * tg)) << 8) |
      Math.round(255 * (0.72 + 0.28 * tb));
  for (let i = 0; i < renderer.lights.length; i++) {
    const lt = renderer.lights[i];
    if (!lt.destroyed && lt.sprite) {
      lt.sprite.setTint(lampTint);
    }
  }
}
