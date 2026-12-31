'use strict';

import { makeCanvasTexture, getPaperGrainCanvas } from './paperPrimitives.js';
import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';
import { WORLD_W, WORLD_H, WATER_Y, CAMERA_CONFIG } from '../game/constants.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

function lerpRgbHex(c1, c2, t) {
  const k = clamp01(t);
  const r = Math.round(lerp((c1 >> 16) & 0xff, (c2 >> 16) & 0xff, k));
  const g = Math.round(lerp((c1 >> 8) & 0xff, (c2 >> 8) & 0xff, k));
  const b = Math.round(lerp(c1 & 0xff, c2 & 0xff, k));
  return (r << 16) | (g << 8) | b;
}

function getTimeOfDayMeta(p) {
  if (p < 0.13) return { label: 'Sunrise', icon: '🌅', tone: 'dawn' };
  if (p < 0.36) return { label: 'Daytime', icon: '☀️', tone: 'day' };
  if (p < 0.52) return { label: 'Sunset', icon: '🌇', tone: 'dusk' };
  if (p < 0.64) return { label: 'Twilight', icon: '🌙', tone: 'night' };
  if (p < 0.87) return { label: 'Midnight', icon: '🌙', tone: 'night' };
  return { label: 'Dawn', icon: '🌅', tone: 'dawn' };
}

function hexToRgba(hex, a) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 0xff}, ${(n >> 8) & 0xff}, ${n & 0xff}, ${a.toFixed(3)})`;
}

/**
 * Builds the layered parallax paper-cutout sky, day/night sky overlays, twinkling paper stars,
 * animated Sun & Moon, tileable mountain ridges, hanging clouds, and day/night lighting controller.
 */
export function buildDioramaBackdrop(scene, theme) {
  const W = scene.worldW || WORLD_W;
  const H = scene.worldH || WORLD_H;
  const PAD_X = CAMERA_CONFIG.ULTRAWIDE_ART_PAD_X;
  const SPAN_X0 = -(PAD_X + 200);
  const SPAN_W = W + (PAD_X + 200) * 2;
  const bgObjects = [];
  const hangingClouds = [];
  const mountainImgs = [];
  const fieldAnimators = [];

  const addSkyLayer = (key, stops, depth, alpha = 1) => {
    makeCanvasTexture(scene, key, 16, 512, (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      for (const [pos, col] of stops) grad.addColorStop(pos, col);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    });
    const img = scene.add.image(SPAN_X0, -260, key).setOrigin(0, 0).setDisplaySize(SPAN_W, H + 520).setScrollFactor(0.12).setDepth(depth).setAlpha(alpha);
    bgObjects.push(img);
    return img;
  };

  addSkyLayer('bg_sky_board', [[0, theme.skyTop], [0.75, theme.skyBottom], [1, theme.skyBottom]], 1, 1);
  const sunsetSky = addSkyLayer('bg_sky_sunset', [[0, '#5B507A'], [0.32, '#C76D66'], [0.62, '#F09A60'], [0.85, '#F8CB82'], [1, '#F5B971']], 1.3, 0);
  const nightSky = addSkyLayer('bg_sky_night', [[0, '#101A36'], [0.42, '#1C2B52'], [0.76, '#2D416E'], [1, '#364A75']], 1.6, 0);

  // Modular twinkling stars across ultrawide sky
  const starFrames = modularAssets.getFrames('mod_field_star');
  const stars = [];
  const starSpanMinX = -Math.round(PAD_X * 0.78);
  const starSpanW = W + Math.round(PAD_X * 1.56);
  for (let i = 0; i < 72; i++) {
    const sp = scene.add
      .image(starSpanMinX + ((i * 211 + 67) % starSpanW), 36 + ((i * 73 + 19) % 430), starFrames[i % Math.max(1, starFrames.length)] || 'mod_field_star_0')
      .setScale((0.35 + ((i * 17) % 10) * 0.05) / 1.5)
      .setScrollFactor(0.12)
      .setDepth(2.2)
      .setAlpha(0);
    bgObjects.push(sp);
    if (starFrames.length > 1) fieldAnimators.push(new ModularFrameAnimator(sp, starFrames, 1.3 + (i % 4) * 0.45, true));
    stars.push({ sprite: sp, phase: i * 1.37, speed: 1.6 + (i % 5) * 0.5, maxAlpha: 0.55 + (i % 4) * 0.12 });
  }

  const addCelestial = (key, x, y, scale, fps, alpha = 1) => {
    const frames = modularAssets.getFrames(key);
    const obj = scene.add.image(x, y, frames[0] || `${key}_0`).setScale(scale).setScrollFactor(0.16).setDepth(3).setAlpha(alpha);
    bgObjects.push(obj);
    if (frames.length > 1) fieldAnimators.push(new ModularFrameAnimator(obj, frames, fps, true));
    return obj;
  };
  const sunObj = addCelestial('mod_field_sun', 330, 155, 0.68, 1.8, 1);
  const moonObj = addCelestial('mod_field_moon', 330, 680, 0.66, 1.4, 0);

  // Seamlessly tileable parallax cut-paper mountains
  const mountainRidges = {};
  const addMountainLayer = (idKey, texKey, color, baseY, amp, freq, scrollFactor, depth) => {
    const tileW = 2048;
    const k1 = Math.max(1, Math.round((freq * tileW) / (Math.PI * 2)));
    const f1 = (k1 * Math.PI * 2) / tileW;
    const f2 = (Math.max(2, Math.round(k1 * 2.1)) * Math.PI * 2) / tileW;
    const sampleLocalRidgeY = (lx) => {
      const ridge = Math.sin(lx * f1 + depth) * amp * 0.65 + Math.cos(lx * f2 - depth) * amp * 0.35;
      return baseY - Math.abs(ridge) * 0.75 + ridge * 0.45;
    };
    const pts = [];
    let minRidgeY = H;
    for (let x = 0; x <= tileW; x += 32) {
      const ry = sampleLocalRidgeY(x);
      if (ry < minRidgeY) minRidgeY = ry;
      pts.push([x, ry]);
    }
    const cropTopY = Math.max(0, Math.floor(minRidgeY - 24));
    const texH = Math.max(64, H - cropTopY + 120);

    makeCanvasTexture(scene, texKey, tileW, texH, (ctx) => {
      const trace = () => {
        ctx.beginPath();
        ctx.moveTo(0, texH);
        for (const [x, y] of pts) ctx.lineTo(x, y - cropTopY);
        ctx.lineTo(tileW, texH);
        ctx.closePath();
      };
      ctx.save();
      ctx.shadowColor = 'rgba(42, 28, 18, 0.18)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = -5;
      trace();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();

      ctx.save();
      trace();
      ctx.clip();
      const grainPat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
      if (grainPat) {
        ctx.fillStyle = grainPat;
        ctx.fillRect(0, 0, tileW, texH);
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y - cropTopY + 1) : ctx.lineTo(x, y - cropTopY + 1)));
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();
    });
    const img = scene.add.tileSprite(SPAN_X0, cropTopY, SPAN_W, texH, texKey).setOrigin(0, 0).setScrollFactor(scrollFactor).setDepth(depth);
    bgObjects.push(img);
    mountainImgs.push(img);
    mountainRidges[idKey] = {
      baseY, amp, freq: f1, scrollFactor, depth,
      sampleRidgeY: (layerX) => sampleLocalRidgeY((((layerX - SPAN_X0) % tileW) + tileW) % tileW),
    };
  };

  const wyRatio = (scene.waterY || WATER_Y) / WATER_Y;
  addMountainLayer('far', 'bg_mtn_far', theme.mountainFar, Math.round(710 * wyRatio), 155, 0.0034, 0.3, 5);
  addMountainLayer('mid', 'bg_mtn_mid', theme.mountainMid, Math.round(825 * wyRatio), 135, 0.0052, 0.48, 8);

  // Hanging clouds on pre-baked twine sprites
  if (!scene.textures.exists('bg_cloud_twine')) {
    makeCanvasTexture(scene, 'bg_cloud_twine', 4, 64, (ctx) => {
      ctx.fillStyle = 'rgba(141, 123, 107, 0.42)';
      ctx.fillRect(1.3, 0, 1.4, 64);
    });
  }
  const cloudFrames = modularAssets.getFrames('mod_field_cloud');
  const cloudMinX = -Math.round(PAD_X * 0.65);
  const cloudSpanW = W + Math.round(PAD_X * 1.3);
  const cloudCount = Math.max(12, Math.round(8 * (cloudSpanW / WORLD_W)));
  for (let i = 0; i < cloudCount; i++) {
    const cx = Math.round(cloudMinX + ((i + 0.5) / cloudCount) * cloudSpanW) + (Math.random() - 0.5) * 80;
    const cy = 115 + (i % 3) * 52 + Math.random() * 24;
    const scrollF = 0.35 + (i % 2) * 0.14;
    const stringImg = scene.add.image(cx, -180, 'bg_cloud_twine').setOrigin(0.5, 0).setDisplaySize(2, Math.max(12, cy + 158)).setScrollFactor(scrollF).setDepth(6);
    const cloudImg = scene.add.image(cx, cy, cloudFrames[i % cloudFrames.length] || 'mod_field_cloud_0').setScale((0.72 + Math.random() * 0.34) * 0.8).setScrollFactor(scrollF).setDepth(7);
    bgObjects.push(stringImg, cloudImg);
    hangingClouds.push({ baseX: cx, baseY: cy, img: cloudImg, stringImg, phase: Math.random() * Math.PI * 2, amp: 6 + Math.random() * 6 });
  }

  let lastMtnTint = -1;
  let lastCloudTint = -1;
  let lastWaterTint = -1;
  let starsHidden = false;
  let lastSunsetAlpha = -1;
  let lastNightAlpha = -1;

  const syncSkyAlpha = (img, nextA, prevA) => {
    if (Math.abs(nextA - prevA) <= 0.002) return prevA;
    const vis = nextA > 0.003;
    img.setVisible(vis);
    if (vis) img.setAlpha(nextA);
    return nextA;
  };

  const dayNight = {
    lastMeta: { ...getTimeOfDayMeta(0.06), nightWeight: 0, goldenWeight: 0.5, sunDirX: -0.75, sunDirY: 0.65 },
    applyPhase(rawPhase, timeSec, targets = {}) {
      const p = ((rawPhase % 1) + 1) % 1;
      const pWrap = p < 0.12 ? p + 1 : p;
      const nightWeight = clamp01(smoothstep(0.42, 0.58, pWrap) * (1 - smoothstep(0.88, 1.09, pWrap)));
      const dawnDist = Math.min(p, 1 - p);
      const goldenWeight = clamp01(Math.max(Math.exp(-Math.pow(dawnDist / 0.095, 2)), Math.exp(-Math.pow((p - 0.485) / 0.095, 2))));

      lastSunsetAlpha = syncSkyAlpha(sunsetSky, goldenWeight * 0.82, lastSunsetAlpha);
      lastNightAlpha = syncSkyAlpha(nightSky, nightWeight * 0.94, lastNightAlpha);

      const starBase = smoothstep(0.47, 0.62, pWrap) * (1 - smoothstep(0.89, 1.02, pWrap));
      if (starBase <= 0.005) {
        if (!starsHidden) {
          starsHidden = true;
          for (const st of stars) st.sprite.setVisible(false);
        }
      } else {
        if (starsHidden) {
          starsHidden = false;
          for (const st of stars) st.sprite.setVisible(true);
        }
        for (const st of stars) st.sprite.setAlpha(starBase * st.maxAlpha * (0.62 + 0.38 * Math.sin(timeSec * st.speed + st.phase)));
      }

      const cam = scene.cameras.main;
      const visW = cam ? cam.width / Math.max(0.45, cam.zoom || 1) : 1280;
      const arcSpanX = Math.max(920, Math.min(visW * 0.86, 3600));
      const parallaxCenterX = (cam ? (cam.scrollX + cam.width * 0.5) * 0.16 : 640) + (cam ? cam.width * 0.5 * 0.84 : 0);
      const arcStartX = parallaxCenterX - arcSpanX * 0.5;

      const updateArc = (obj, u, lo, hi, lift, fadeIn, rot, warmTint) => {
        if (u < lo || u > hi) {
          obj.setVisible(false);
          return;
        }
        const c = clamp01(u);
        obj.setVisible(true);
        obj.setPosition(arcStartX + c * arcSpanX, 670 - Math.sin(c * Math.PI) * lift);
        obj.setAlpha(smoothstep(0.0, fadeIn, c) * (1 - smoothstep(0.94, 1.0, c)));
        obj.setRotation(rot);
        if (warmTint) obj.setTint(lerpRgbHex(0xffffff, 0xffaa70, (1 - Math.sin(c * Math.PI)) * 0.65));
      };
      updateArc(sunObj, p / 0.5, 0, 1.06, 545, 0.05, Math.sin(timeSec * 0.35) * 0.06, true);
      updateArc(moonObj, (p - 0.5) / 0.5, -0.04, 1.04, 533, 0.06, Math.sin(timeSec * 0.25) * 0.04 - 0.08, false);

      const tintWithCycle = (d, g, n) => lerpRgbHex(lerpRgbHex(d, g, goldenWeight * 0.85), n, nightWeight);
      const mtnTint = tintWithCycle(0xffffff, 0xf2bf9e, 0x566992);
      if (mtnTint !== lastMtnTint) {
        lastMtnTint = mtnTint;
        for (const img of mountainImgs) img.setTint(mtnTint);
      }
      const cloudTint = tintWithCycle(0xffffff, 0xfad1b8, 0x7a8eb8);
      if (cloudTint !== lastCloudTint) {
        lastCloudTint = cloudTint;
        for (const cl of hangingClouds) cl.img.setTint(cloudTint);
      }
      const waterTint = tintWithCycle(0xffffff, 0xe4b59e, 0x546a94);
      if (waterTint !== lastWaterTint && targets.waterLayers) {
        lastWaterTint = waterTint;
        for (const wl of targets.waterLayers) wl.img.setTint(waterTint);
      }

      const todMeta = getTimeOfDayMeta(p);
      const terrainTint = tintWithCycle(0xffffff, 0xfce0c5, 0x8ea0c7);
      targets.terrainArt?.setLightingTint?.(terrainTint, todMeta);
      targets.characterDebris?.setLightingTint?.(terrainTint);
      targets.skyBirds?.setLightingState?.({ nearTint: terrainTint, midTint: cloudTint, farTint: mtnTint, nightWeight, goldenWeight });

      const sunArcU = clamp01(p / 0.5);
      const sunDirX = Math.cos(sunArcU * Math.PI) * -0.9;
      const sunDirY = Math.max(0.32, Math.sin(sunArcU * Math.PI));
      const sdLen = Math.hypot(sunDirX, sunDirY) || 1;
      this.lastMeta = {
        ...todMeta,
        nightWeight,
        goldenWeight,
        terrainTint,
        sunDirX: sunDirX / sdLen,
        sunDirY: sunDirY / sdLen,
      };
      return this.lastMeta;
    },
  };

  return { bgObjects, sunObj, moonObj, hangingClouds, mountainRidges, fieldAnimators, dayNight };
}

/**
 * Builds the 4 layered scrolling scalloped paper-cutout ocean wave strips.
 */
export function buildPaperOceanWaves(scene, theme) {
  const W = scene.worldW || WORLD_W;
  const H = scene.worldH || WORLD_H;
  const wy = scene.waterY || WATER_Y;
  // [key, color, yOffset, depth, speed, amp, bodyAlphaTop, bodyAlphaBot, rimAlpha, causticAlpha]
  const specs = [
    ['water_back', theme.waterBack, -12, 15, 0.85, 14, 0.96, 1.0, 0.42, 0.0],
    ['water_mid', theme.waterMid, 2, 36, -1.18, 18, 0.36, 0.50, 0.70, 0.0],
    ['water_front', theme.waterFront, 18, 40, 1.48, 22, 0.28, 0.42, 0.64, 0.08],
    ['water_glaze', theme.waterFront, 34, 42, -1.72, 25, 0.20, 0.34, 0.52, 0.0],
  ];

  const PAD_X = CAMERA_CONFIG.ULTRAWIDE_ART_PAD_X;
  const tileW = 1024;
  const oceanStartX = -(PAD_X + 200);
  const oceanTotalW = W + (PAD_X + 200) * 2;
  const stripH = Math.max(240, Math.round(H - wy + 220));
  const waterLayers = [];

  for (const [key, color, yOffset, depth, speed, amp, bodyAlphaTop, bodyAlphaBot, rimAlpha, causticAlpha] of specs) {
    makeCanvasTexture(scene, key, tileW, stripH, (ctx) => {
      const traceCrest = () => {
        ctx.moveTo(0, 26);
        for (let x = 0; x < tileW; x += 64) ctx.quadraticCurveTo(x + 32, 4, x + 64, 26);
      };
      const traceWave = () => {
        ctx.beginPath();
        ctx.moveTo(0, stripH);
        ctx.lineTo(0, 26);
        for (let x = 0; x < tileW; x += 64) ctx.quadraticCurveTo(x + 32, 4, x + 64, 26);
        ctx.lineTo(tileW, stripH);
        ctx.closePath();
      };

      ctx.save();
      ctx.shadowColor = `rgba(22, 32, 42, ${(0.22 * bodyAlphaTop).toFixed(3)})`;
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = -3;
      traceWave();
      const bodyGrad = ctx.createLinearGradient(0, 6, 0, Math.min(stripH, 165));
      bodyGrad.addColorStop(0, hexToRgba(color, bodyAlphaTop));
      bodyGrad.addColorStop(1, hexToRgba(color, bodyAlphaBot));
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.restore();

      ctx.save();
      traceWave();
      ctx.clip();
      if (causticAlpha > 0) {
        const rayGrad = ctx.createLinearGradient(0, 12, 0, 130);
        rayGrad.addColorStop(0, `rgba(232, 249, 255, ${causticAlpha.toFixed(3)})`);
        rayGrad.addColorStop(0.65, `rgba(232, 249, 255, ${(causticAlpha * 0.35).toFixed(3)})`);
        rayGrad.addColorStop(1, 'rgba(232, 249, 255, 0)');
        ctx.fillStyle = rayGrad;
        for (let x = 32; x < tileW; x += 256) {
          const rw = 30 + ((x * 7) % 24);
          ctx.beginPath();
          ctx.moveTo(x, 12);
          ctx.lineTo(x + rw, 12);
          ctx.lineTo(x + rw - 38, 132);
          ctx.lineTo(x - 42, 132);
          ctx.closePath();
          ctx.fill();
        }
        const crestGlow = ctx.createLinearGradient(0, 8, 0, 38);
        crestGlow.addColorStop(0, `rgba(225, 248, 255, ${(causticAlpha * 1.6).toFixed(3)})`);
        crestGlow.addColorStop(1, 'rgba(225, 248, 255, 0)');
        ctx.fillStyle = crestGlow;
        ctx.fillRect(0, 4, tileW, 38);
      }
      const pat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
      if (pat) {
        ctx.globalAlpha = Math.max(0.28, bodyAlphaTop);
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, tileW, stripH);
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      traceCrest();
      ctx.strokeStyle = `rgba(255, 252, 245, ${rimAlpha.toFixed(3)})`;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.restore();
    });

    const baseY = wy + yOffset;
    const img = scene.add.tileSprite(oceanStartX, baseY, oceanTotalW, stripH, key).setOrigin(0, 0).setDepth(depth);
    waterLayers.push({ img, baseX: oceanStartX, baseY, yOffset, speed, amp });
  }

  return waterLayers;
}
