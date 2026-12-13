'use strict';

import { makeCanvasTexture, getPaperGrainCanvas } from './paperPrimitives.js';
import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';
import { WORLD_W, WORLD_H, WATER_Y, CAMERA_CONFIG } from '../game/constants.js';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerpRgbHex(c1, c2, t) {
  const k = clamp01(t);
  const r1 = (c1 >> 16) & 0xff;
  const g1 = (c1 >> 8) & 0xff;
  const b1 = c1 & 0xff;
  const r2 = (c2 >> 16) & 0xff;
  const g2 = (c2 >> 8) & 0xff;
  const b2 = c2 & 0xff;
  const r = Math.round(lerp(r1, r2, k));
  const g = Math.round(lerp(g1, g2, k));
  const b = Math.round(lerp(b1, b2, k));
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

/**
 * Builds the layered parallax paper-cutout sky, day/night sky overlays,
 * twinkling paper stars, modular animated Sun & Moon that rise and set behind
 * the mountain ridges, hanging clouds, and theatrical ambient lighting controller!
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

  // 1. Daytime cardstock sky board (compact tileable vertical gradient stretched across full 32:9 span!)
  const skyKey = 'bg_sky_board';
  makeCanvasTexture(scene, skyKey, 256, 512, (sCtx, w, h) => {
    const grad = sCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, theme.skyTop);
    grad.addColorStop(0.75, theme.skyBottom);
    grad.addColorStop(1, theme.skyBottom);
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, w, h);
    const grainPat = sCtx.createPattern(getPaperGrainCanvas(), 'repeat');
    if (grainPat) {
      sCtx.fillStyle = grainPat;
      sCtx.fillRect(0, 0, w, h);
    }
  });
  const skyImg = scene.add
    .tileSprite(SPAN_X0, -260, SPAN_W, H + 520, skyKey)
    .setOrigin(0, 0)
    .setTileScale(1, (H + 520) / 512)
    .setScrollFactor(0.12)
    .setDepth(1);
  bgObjects.push(skyImg);

  // 2. Golden Hour (Sunrise / Sunset) paper-craft sky overlay
  const sunsetKey = 'bg_sky_sunset';
  makeCanvasTexture(scene, sunsetKey, 16, 512, (sCtx, w, h) => {
    const grad = sCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#5B507A');
    grad.addColorStop(0.32, '#C76D66');
    grad.addColorStop(0.62, '#F09A60');
    grad.addColorStop(0.85, '#F8CB82');
    grad.addColorStop(1, '#F5B971');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, w, h);
  });
  const sunsetSky = scene.add
    .image(SPAN_X0, -260, sunsetKey)
    .setOrigin(0, 0)
    .setDisplaySize(SPAN_W, H + 520)
    .setScrollFactor(0.12)
    .setDepth(1.3)
    .setAlpha(0);
  bgObjects.push(sunsetSky);

  // 3. Starry Night twilight indigo sky overlay
  const nightKey = 'bg_sky_night';
  makeCanvasTexture(scene, nightKey, 16, 512, (sCtx, w, h) => {
    const grad = sCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#101A36');
    grad.addColorStop(0.42, '#1C2B52');
    grad.addColorStop(0.76, '#2D416E');
    grad.addColorStop(1, '#364A75');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, w, h);
  });
  const nightSky = scene.add
    .image(SPAN_X0, -260, nightKey)
    .setOrigin(0, 0)
    .setDisplaySize(SPAN_W, H + 520)
    .setScrollFactor(0.12)
    .setDepth(1.6)
    .setAlpha(0);
  bgObjects.push(nightSky);

  // 4. Modular twinkling paper cutout Stars spread across full 32:9 ultrawide sky!
  const starFrames = modularAssets.getFrames('mod_field_star');
  const stars = [];
  const starSpanMinX = -Math.round(PAD_X * 0.78);
  const starSpanW = W + Math.round(PAD_X * 1.56);
  const starCount = 72;
  for (let i = 0; i < starCount; i++) {
    const sx = starSpanMinX + ((i * 211 + 67) % starSpanW);
    const sy = 36 + ((i * 73 + 19) % 430);
    const stScale = (0.35 + ((i * 17) % 10) * 0.05) / 1.5;
    const sp = scene.add
      .image(sx, sy, starFrames[i % Math.max(1, starFrames.length)] || 'mod_field_star_0')
      .setScale(stScale)
      .setScrollFactor(0.12)
      .setDepth(2.2)
      .setAlpha(0);
    bgObjects.push(sp);
    if (starFrames.length > 1) {
      fieldAnimators.push(new ModularFrameAnimator(sp, starFrames, 1.3 + (i % 4) * 0.45, true));
    }
    stars.push({
      sprite: sp,
      phase: i * 1.37,
      speed: 1.6 + (i % 5) * 0.5,
      maxAlpha: 0.55 + (i % 4) * 0.12,
    });
  }

  // 5. Modular multi-frame animated SVG Sun (behind mountain ridges so it rises & sets behind them!)
  const sunFrames = modularAssets.getFrames('mod_field_sun');
  const sunObj = scene.add
    .image(330, 155, sunFrames[0] || 'mod_field_sun_0')
    .setScale(0.68)
    .setScrollFactor(0.16)
    .setDepth(3);
  bgObjects.push(sunObj);
  if (sunFrames.length > 1) {
    fieldAnimators.push(new ModularFrameAnimator(sunObj, sunFrames, 1.8, true));
  }

  // 6. Modular multi-frame glowing SVG Crescent Moon (rises when sun sets, sets at dawn!)
  const moonFrames = modularAssets.getFrames('mod_field_moon');
  const moonObj = scene.add
    .image(330, 680, moonFrames[0] || 'mod_field_moon_0')
    .setScale(0.66)
    .setScrollFactor(0.16)
    .setDepth(3)
    .setAlpha(0);
  bgObjects.push(moonObj);
  if (moonFrames.length > 1) {
    fieldAnimators.push(new ModularFrameAnimator(moonObj, moonFrames, 1.4, true));
  }

  // 7. Seamlessly tileable parallax cut-paper mountains (periodic 2048px canvas tiled across 7,600+ px!)
  //    Uses integer-harmonic frequencies over `TILE_W` so left/right seams join smoothly with zero cutoff
  //    even in 32:9 ultrawide (5120x1440), while using less VRAM than a full-width bitmap.
  const mountainRidges = {};
  const addMountainLayer = (idKey, texKey, color, baseY, amp, freq, scrollFactor, depth) => {
    const tileW = 2048;
    const k1 = Math.max(1, Math.round((freq * tileW) / (Math.PI * 2)));
    const k2 = Math.max(2, Math.round(k1 * 2.1));
    const f1 = (k1 * Math.PI * 2) / tileW;
    const f2 = (k2 * Math.PI * 2) / tileW;
    const sampleLocalRidgeY = (lx) => {
      const ridge =
        Math.sin(lx * f1 + depth) * amp * 0.65 + Math.cos(lx * f2 - depth) * amp * 0.35;
      return baseY - Math.abs(ridge) * 0.75 + ridge * 0.45;
    };
    const pts = [];
    const step = 32;
    let minRidgeY = H;
    for (let x = 0; x <= tileW; x += step) {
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
      pts.forEach(([x, y], i) =>
        i === 0 ? ctx.moveTo(x, y - cropTopY + 1) : ctx.lineTo(x, y - cropTopY + 1)
      );
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();
    });
    const img = scene.add
      .tileSprite(SPAN_X0, cropTopY, SPAN_W, texH, texKey)
      .setOrigin(0, 0)
      .setScrollFactor(scrollFactor)
      .setDepth(depth);
    bgObjects.push(img);
    mountainImgs.push(img);
    mountainRidges[idKey] = {
      baseY,
      amp,
      freq: f1,
      scrollFactor,
      depth,
      sampleRidgeY: (layerX) => {
        const localX = (((layerX - SPAN_X0) % tileW) + tileW) % tileW;
        return sampleLocalRidgeY(localX);
      },
    };
  };

  const wyRatio = (scene.waterY || WATER_Y) / WATER_Y;
  addMountainLayer('far', 'bg_mtn_far', theme.mountainFar, Math.round(710 * wyRatio), 155, 0.0034, 0.3, 5);
  addMountainLayer('mid', 'bg_mtn_mid', theme.mountainMid, Math.round(825 * wyRatio), 135, 0.0052, 0.48, 8);

  // 8. Modular SVG hanging clouds suspended across full ultrawide sky on pre-baked twine sprites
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
    const scale = (0.72 + Math.random() * 0.34) * 0.8;
    const scrollF = 0.35 + (i % 2) * 0.14;
    const cloudKey = cloudFrames[i % cloudFrames.length] || 'mod_field_cloud_0';
    const stringTopY = -180;
    const stringImg = scene.add
      .image(cx, stringTopY, 'bg_cloud_twine')
      .setOrigin(0.5, 0)
      .setDisplaySize(2, Math.max(12, cy - stringTopY - 22))
      .setScrollFactor(scrollF)
      .setDepth(6);
    const cloudImg = scene.add.image(cx, cy, cloudKey).setScale(scale).setScrollFactor(scrollF).setDepth(7);
    bgObjects.push(stringImg, cloudImg);
    hangingClouds.push({
      baseX: cx,
      baseY: cy,
      img: cloudImg,
      stringImg,
      phase: Math.random() * Math.PI * 2,
      amp: 6 + Math.random() * 6,
    });
  }

  // Smooth Day/Night Lighting & Celestial Arc Controller
  // (Scraps emit ZERO light of their own; spatial night lighting & cast shadows
  //  are driven by LandscapeLightingSystem using Sun direction & landscape fixtures!)
  let lastMtnTint = -1;
  let lastCloudTint = -1;
  let lastWaterTint = -1;
  let starsHidden = false;
  let lastSunsetAlpha = -1;
  let lastNightAlpha = -1;

  const dayNight = {
    lastMeta: {
      ...getTimeOfDayMeta(0.06),
      nightWeight: 0,
      goldenWeight: 0.5,
      sunDirX: -0.75,
      sunDirY: 0.65,
    },
    applyPhase(rawPhase, timeSec, targets = {}) {
      const p = ((rawPhase % 1) + 1) % 1;

      // C1-continuous circular night weight across p = 1.0 -> 0.0 (zero dawn flash!)
      // 0 during bright day (0.10..0.42), 1 during deep night (0.58..0.88), smooth dusk & dawn
      const pWrap = p < 0.12 ? p + 1 : p;
      const nightWeight = clamp01(
        smoothstep(0.42, 0.58, pWrap) * (1 - smoothstep(0.88, 1.09, pWrap))
      );

      // Golden hour glow peaking around sunrise (p ≈ 0.0 / 1.0) and sunset (p ≈ 0.48)
      const dawnDist = Math.min(p, 1 - p);
      const dawnGlow = Math.exp(-Math.pow(dawnDist / 0.095, 2));
      const sunsetGlow = Math.exp(-Math.pow((p - 0.485) / 0.095, 2));
      const goldenWeight = clamp01(Math.max(dawnGlow, sunsetGlow));

      // Sky overlays (hide completely when alpha ~ 0 so daytime skips full-screen alpha quads!)
      const nextSunsetA = goldenWeight * 0.82;
      if (Math.abs(nextSunsetA - lastSunsetAlpha) > 0.002) {
        lastSunsetAlpha = nextSunsetA;
        const vis = nextSunsetA > 0.003;
        sunsetSky.setVisible(vis);
        if (vis) sunsetSky.setAlpha(nextSunsetA);
      }
      const nextNightA = nightWeight * 0.94;
      if (Math.abs(nextNightA - lastNightAlpha) > 0.002) {
        lastNightAlpha = nextNightA;
        const vis = nextNightA > 0.003;
        nightSky.setVisible(vis);
        if (vis) nightSky.setAlpha(nextNightA);
      }

      // Stars fade in during dusk and hide cleanly in daytime (0 per-frame work during daytime!)
      const starBase = smoothstep(0.47, 0.62, pWrap) * (1 - smoothstep(0.89, 1.02, pWrap));
      if (starBase <= 0.005) {
        if (!starsHidden) {
          starsHidden = true;
          for (let i = 0; i < stars.length; i++) {
            stars[i].sprite.setVisible(false);
          }
        }
      } else {
        if (starsHidden) {
          starsHidden = false;
          for (let i = 0; i < stars.length; i++) {
            stars[i].sprite.setVisible(true);
          }
        }
        for (let i = 0; i < stars.length; i++) {
          const st = stars[i];
          const tw = 0.62 + 0.38 * Math.sin(timeSec * st.speed + st.phase);
          st.sprite.setAlpha(starBase * st.maxAlpha * tw);
        }
      }

      // Celestial arc scaled & centered smoothly to the visible viewport (16:9 up to 32:9 ultrawide)
      // so Sun & Moon always rise and set gracefully behind the visible mountain horizon!
      const cam = scene.cameras.main;
      const camZoom = Math.max(0.45, cam?.zoom || 1);
      const visW = cam ? cam.width / camZoom : 1280;
      const arcSpanX = Math.max(920, Math.min(visW * 0.86, 3600));
      const parallaxCenterX = (cam ? (cam.scrollX + cam.width * 0.5) * 0.16 : 640) + (cam ? cam.width * 0.5 * (1 - 0.16) : 0);
      const arcStartX = parallaxCenterX - arcSpanX * 0.5;
      const horizonY = 670;
      const zenithLift = 545;

      // SUN ARC: p in [0.00 .. 0.52] (rises at 0.0, high noon at 0.25, sets behind mountains at 0.50!)
      const sunU = p / 0.5;
      if (sunU >= 0 && sunU <= 1.06) {
        const clampedU = clamp01(sunU);
        const sunX = arcStartX + clampedU * arcSpanX;
        const sunY = horizonY - Math.sin(clampedU * Math.PI) * zenithLift;
        const sunEdgeAlpha =
          smoothstep(0.0, 0.05, clampedU) * (1 - smoothstep(0.94, 1.0, clampedU));
        sunObj.setVisible(true);
        sunObj.setPosition(sunX, sunY);
        sunObj.setAlpha(sunEdgeAlpha);
        sunObj.setRotation(Math.sin(timeSec * 0.35) * 0.06);
        // Warm amber-coral tint when low near the horizon!
        const horizonWarmth = 1 - Math.sin(clampedU * Math.PI);
        sunObj.setTint(lerpRgbHex(0xffffff, 0xffaa70, horizonWarmth * 0.65));
      } else {
        sunObj.setVisible(false);
      }

      // MOON ARC: p in [0.48 .. 1.00] (rises behind mountains at 0.50, midnight zenith at 0.75, sets at 1.0!)
      const moonU = (p - 0.5) / 0.5;
      if (moonU >= -0.04 && moonU <= 1.04) {
        const clampedU = clamp01(moonU);
        const moonX = arcStartX + clampedU * arcSpanX;
        const moonY = horizonY - Math.sin(clampedU * Math.PI) * (zenithLift - 12);
        const moonEdgeAlpha =
          smoothstep(0.0, 0.06, clampedU) * (1 - smoothstep(0.94, 1.0, clampedU));
        moonObj.setVisible(true);
        moonObj.setPosition(moonX, moonY);
        moonObj.setAlpha(moonEdgeAlpha);
        moonObj.setRotation(Math.sin(timeSec * 0.25) * 0.04 - 0.08);
      } else {
        moonObj.setVisible(false);
      }

      // Smooth multi-layer diorama tinting (Day -> Golden Hour -> Moonlit Night)
      const tintWithCycle = (dayCol, goldCol, nightCol) => {
        const mid = lerpRgbHex(dayCol, goldCol, goldenWeight * 0.85);
        return lerpRgbHex(mid, nightCol, nightWeight);
      };

      const mtnTint = tintWithCycle(0xffffff, 0xf2bf9e, 0x566992);
      if (mtnTint !== lastMtnTint) {
        lastMtnTint = mtnTint;
        for (let i = 0; i < mountainImgs.length; i++) mountainImgs[i].setTint(mtnTint);
      }

      const cloudTint = tintWithCycle(0xffffff, 0xfad1b8, 0x7a8eb8);
      if (cloudTint !== lastCloudTint) {
        lastCloudTint = cloudTint;
        for (let i = 0; i < hangingClouds.length; i++) hangingClouds[i].img.setTint(cloudTint);
      }

      const waterTint = tintWithCycle(0xffffff, 0xe4b59e, 0x546a94);
      if (waterTint !== lastWaterTint && targets.waterLayers) {
        lastWaterTint = waterTint;
        for (let i = 0; i < targets.waterLayers.length; i++) targets.waterLayers[i].img.setTint(waterTint);
      }

      // Terrain stays super legible even at midnight while feeling unmistakably moonlit!
      const todMeta = getTimeOfDayMeta(p);
      const terrainTint = tintWithCycle(0xffffff, 0xfce0c5, 0x8ea0c7);
      if (targets.terrainArt && typeof targets.terrainArt.setLightingTint === 'function') {
        targets.terrainArt.setLightingTint(terrainTint, todMeta);
      }
      if (targets.characterDebris && typeof targets.characterDebris.setLightingTint === 'function') {
        targets.characterDebris.setLightingTint(terrainTint);
      }
      if (targets.skyBirds && typeof targets.skyBirds.setLightingState === 'function') {
        targets.skyBirds.setLightingState({
          nearTint: terrainTint,
          midTint: cloudTint,
          farTint: mtnTint,
          nightWeight,
          goldenWeight,
        });
      }

      // Compute normalized Sun direction vector (pointing from Sun -> Terrain) for subtle daytime shadows!
      const sunArcU = clamp01(p / 0.5);
      const sunDirX = Math.cos(sunArcU * Math.PI) * -0.9;
      const sunDirY = Math.max(0.32, Math.sin(sunArcU * Math.PI));
      const sdLen = Math.hypot(sunDirX, sunDirY) || 1;

      this.lastMeta = {
        ...todMeta,
        nightWeight,
        goldenWeight,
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
 * The rear ocean layer (`water_back`) stays opaque behind the island, while the
 * foreground water layers (`water_mid`, `water_front`, `water_glaze`) use translucent
 * paper-vellum shading + crisp sea-foam crests so fish, sharks, dolphins, and submerged
 * bedrock are visibly swimming/receding INSIDE the water rather than pasted on top!
 */
export function buildPaperOceanWaves(scene, theme) {
  const W = scene.worldW || WORLD_W;
  const H = scene.worldH || WORLD_H;
  const wy = scene.waterY || WATER_Y;
  const specs = [
    {
      key: 'water_back',
      color: theme.waterBack,
      yOffset: -12,
      depth: 15,
      speed: 0.85,
      amp: 14,
      bodyAlphaTop: 0.96,
      bodyAlphaBot: 1.0,
      rimAlpha: 0.42,
      causticAlpha: 0.0,
    },
    {
      key: 'water_mid',
      color: theme.waterMid,
      yOffset: 2,
      depth: 36,
      speed: -1.18,
      amp: 18,
      bodyAlphaTop: 0.36,
      bodyAlphaBot: 0.50,
      rimAlpha: 0.70,
      causticAlpha: 0.0,
    },
    {
      key: 'water_front',
      color: theme.waterFront,
      yOffset: 18,
      depth: 40,
      speed: 1.48,
      amp: 22,
      bodyAlphaTop: 0.28,
      bodyAlphaBot: 0.42,
      rimAlpha: 0.64,
      causticAlpha: 0.08,
    },
    {
      key: 'water_glaze',
      color: theme.waterFront,
      yOffset: 34,
      depth: 42,
      speed: -1.72,
      amp: 25,
      bodyAlphaTop: 0.20,
      bodyAlphaBot: 0.34,
      rimAlpha: 0.52,
      causticAlpha: 0.0,
    },
  ];

  const hexToRgba = (hex, a) => {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    const r = (n >> 16) & 0xff;
    const g = (n >> 8) & 0xff;
    const b = n & 0xff;
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
  };

  // Seamlessly periodic 1024px wave tile (16 complete 64px scallops) rendered as a wide
  // tileSprite covering 7,600+ px so 32:9 ultrawide ocean waves never show a hard edge!
  const PAD_X = CAMERA_CONFIG.ULTRAWIDE_ART_PAD_X;
  const tileW = 1024;
  const oceanStartX = -(PAD_X + 200);
  const oceanTotalW = W + (PAD_X + 200) * 2;
  // Tall enough to cover Sudden Death rise without wasting 4-layer GPU fill-rate below world bottom
  const stripH = Math.max(240, Math.round(H - wy + 220));
  const waterLayers = [];

  for (const s of specs) {
    makeCanvasTexture(scene, s.key, tileW, stripH, (ctx) => {
      const scallopW = 64;
      const traceWave = () => {
        ctx.beginPath();
        ctx.moveTo(0, stripH);
        ctx.lineTo(0, 26);
        for (let x = 0; x < tileW; x += scallopW) {
          ctx.quadraticCurveTo(x + scallopW * 0.5, 4, x + scallopW, 26);
        }
        ctx.lineTo(tileW, stripH);
        ctx.closePath();
      };

      // Translucent depth-graded vellum water fill (clearer near crest, richer deeper down)
      ctx.save();
      ctx.shadowColor = `rgba(22, 32, 42, ${(0.22 * s.bodyAlphaTop).toFixed(3)})`;
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = -3;
      traceWave();
      const bodyGrad = ctx.createLinearGradient(0, 6, 0, Math.min(stripH, 165));
      bodyGrad.addColorStop(0, hexToRgba(s.color, s.bodyAlphaTop));
      bodyGrad.addColorStop(1, hexToRgba(s.color, s.bodyAlphaBot));
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.restore();

      // Clip interior details: subtle translucent sunlit underwater caustic ribbons + fine paper grain
      ctx.save();
      traceWave();
      ctx.clip();

      if (s.causticAlpha > 0) {
        // Periodic sunlit underwater light shafts (256px interval = exact divisor of 1024px tile)
        const rayGrad = ctx.createLinearGradient(0, 12, 0, 130);
        rayGrad.addColorStop(0, `rgba(232, 249, 255, ${s.causticAlpha.toFixed(3)})`);
        rayGrad.addColorStop(0.65, `rgba(232, 249, 255, ${(s.causticAlpha * 0.35).toFixed(3)})`);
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
        // Soft sunlit aqua glow tucked right beneath the scalloped wave crest
        const crestGlow = ctx.createLinearGradient(0, 8, 0, 38);
        crestGlow.addColorStop(0, `rgba(225, 248, 255, ${(s.causticAlpha * 1.6).toFixed(3)})`);
        crestGlow.addColorStop(1, 'rgba(225, 248, 255, 0)');
        ctx.fillStyle = crestGlow;
        ctx.fillRect(0, 4, tileW, 38);
      }

      const pat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
      if (pat) {
        ctx.globalAlpha = Math.max(0.28, s.bodyAlphaTop);
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, tileW, stripH);
      }
      ctx.restore();

      // Crisp paper-cutout sea-foam wave crest highlight
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, 26);
      for (let x = 0; x < tileW; x += scallopW) {
        ctx.quadraticCurveTo(x + scallopW * 0.5, 4, x + scallopW, 26);
      }
      ctx.strokeStyle = `rgba(255, 252, 245, ${s.rimAlpha.toFixed(3)})`;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.restore();
    });

    const baseY = wy + s.yOffset;
    const img = scene.add
      .tileSprite(oceanStartX, baseY, oceanTotalW, stripH, s.key)
      .setOrigin(0, 0)
      .setDepth(s.depth);
    waterLayers.push({ img, baseX: oceanStartX, baseY, yOffset: s.yOffset, speed: s.speed, amp: s.amp });
  }

  return waterLayers;
}
