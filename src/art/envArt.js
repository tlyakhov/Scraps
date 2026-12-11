import { makeCanvasTexture, getPaperGrainCanvas } from './paperPrimitives.js';
import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';
import { WORLD_W, WORLD_H, WATER_Y } from '../game/constants.js';

/**
 * Builds the layered parallax paper-cutout sky, modular animated SVG sun,
 * modular SVG hanging clouds, and cut-paper mountain ridges.
 */
export function buildDioramaBackdrop(scene, theme) {
  const bgObjects = [];
  const hangingClouds = [];
  const fieldAnimators = [];

  // Oversized cardstock sky board
  const skyKey = 'bg_sky_board';
  makeCanvasTexture(scene, skyKey, WORLD_W + 200, WORLD_H + 200, (sCtx, w, h) => {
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
  const skyImg = scene.add.image(-100, -100, skyKey).setOrigin(0, 0).setScrollFactor(0.12).setDepth(1);
  bgObjects.push(skyImg);

  // Modular multi-frame animated SVG Sun!
  const sunFrames = modularAssets.getFrames('mod_field_sun');
  const sunObj = scene.add
    .image(330, 155, sunFrames[0] || 'mod_field_sun_0')
    .setScale(0.68)
    .setScrollFactor(0.18)
    .setDepth(3);
  bgObjects.push(sunObj);
  if (sunFrames.length > 1) {
    fieldAnimators.push(new ModularFrameAnimator(sunObj, sunFrames, 1.8, true));
  }

  // Parallax cut-paper mountains
  const addMountainLayer = (texKey, color, baseY, amp, freq, scrollFactor, depth) => {
    const texW = WORLD_W + 300;
    makeCanvasTexture(scene, texKey, texW, WORLD_H, (ctx) => {
      const pts = [];
      const step = 48;
      for (let x = -step; x <= texW + step; x += step) {
        const ridge = Math.sin(x * freq + depth) * amp * 0.65 + Math.cos(x * freq * 2.1 - depth) * amp * 0.35;
        pts.push([x, baseY - Math.abs(ridge) * 0.75 + ridge * 0.45]);
      }
      const trace = () => {
        ctx.beginPath();
        ctx.moveTo(-step, WORLD_H);
        for (const [x, y] of pts) ctx.lineTo(x, y);
        ctx.lineTo(texW + step, WORLD_H);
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
        ctx.fillRect(0, 0, texW, WORLD_H);
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y + 1) : ctx.lineTo(x, y + 1)));
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.32)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    });
    const img = scene.add.image(-150, 0, texKey).setOrigin(0, 0).setScrollFactor(scrollFactor).setDepth(depth);
    bgObjects.push(img);
  };

  addMountainLayer('bg_mtn_far', theme.mountainFar, 710, 155, 0.0034, 0.3, 5);
  addMountainLayer('bg_mtn_mid', theme.mountainMid, 825, 135, 0.0052, 0.48, 8);

  // Modular SVG hanging clouds suspended on twine!
  const cloudFrames = modularAssets.getFrames('mod_field_cloud');
  const cloudXs = [210, 560, 920, 1300, 1680, 2040, 2390, 2710];
  for (let i = 0; i < cloudXs.length; i++) {
    const cx = cloudXs[i] + (Math.random() - 0.5) * 80;
    const cy = 125 + (i % 3) * 52 + Math.random() * 24;
    const scale = (0.72 + Math.random() * 0.34) * 0.8;
    const scrollF = 0.35 + (i % 2) * 0.14;
    const cloudKey = cloudFrames[i % cloudFrames.length] || 'mod_field_cloud_0';
    const stringGfx = scene.add.graphics().setScrollFactor(scrollF).setDepth(6);
    const cloudImg = scene.add.image(cx, cy, cloudKey).setScale(scale).setScrollFactor(scrollF).setDepth(7);
    bgObjects.push(stringGfx, cloudImg);
    hangingClouds.push({
      baseX: cx,
      baseY: cy,
      img: cloudImg,
      stringGfx,
      phase: Math.random() * Math.PI * 2,
      amp: 6 + Math.random() * 6,
    });
  }

  return { bgObjects, sunObj, hangingClouds, fieldAnimators };
}

/**
 * Builds the 3 scrolling scalloped paper-cutout ocean wave strips.
 */
export function buildPaperOceanWaves(scene, theme) {
  const specs = [
    { key: 'water_back', color: theme.waterBack, y: WATER_Y - 12, depth: 15, speed: 0.9, amp: 14 },
    { key: 'water_mid', color: theme.waterMid, y: WATER_Y + 4, depth: 36, speed: -1.25, amp: 18 },
    { key: 'water_front', color: theme.waterFront, y: WATER_Y + 24, depth: 40, speed: 1.55, amp: 22 },
  ];

  const stripW = WORLD_W + 320;
  const stripH = 180;
  const waterLayers = [];

  for (const s of specs) {
    makeCanvasTexture(scene, s.key, stripW, stripH, (ctx) => {
      const scallopW = 64;
      const traceWave = () => {
        ctx.beginPath();
        ctx.moveTo(0, stripH);
        ctx.lineTo(0, 26);
        for (let x = 0; x < stripW; x += scallopW) {
          ctx.quadraticCurveTo(x + scallopW * 0.5, 4, x + scallopW, 26);
        }
        ctx.lineTo(stripW, stripH);
        ctx.closePath();
      };
      ctx.save();
      ctx.shadowColor = 'rgba(28, 22, 18, 0.24)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = -4;
      traceWave();
      ctx.fillStyle = s.color;
      ctx.fill();
      ctx.restore();

      ctx.save();
      traceWave();
      ctx.clip();
      const pat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, stripW, stripH);
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, 26);
      for (let x = 0; x < stripW; x += scallopW) {
        ctx.quadraticCurveTo(x + scallopW * 0.5, 4, x + scallopW, 26);
      }
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.36)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    });

    const img = scene.add.image(-160, s.y, s.key).setOrigin(0, 0).setDepth(s.depth);
    waterLayers.push({ img, baseX: -160, baseY: s.y, speed: s.speed, amp: s.amp });
  }

  return waterLayers;
}
