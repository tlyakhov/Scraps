import {
  fillPaperShape,
  roundedRectPath,
  polyPath,
  ellipsePath,
  makeCanvasTexture,
  getPaperGrainCanvas,
} from './paperPrimitives.js';
import { WORLD_W, WORLD_H, WATER_Y } from '../game/constants.js';

/**
 * Generates shared procedural paper-cutout environment, FX, UI pointer,
 * memorial crane, and marine life textures into Phaser's TextureManager.
 */
export function generateEnvironmentAndFxTextures(scene) {
  // Origami memorial crane
  makeCanvasTexture(scene, 'origami_crane', 64, 64, (ctx) => {
    fillPaperShape(ctx, (c) => polyPath(c, [[10, 44], [32, 30], [54, 44], [32, 54]]), '#F5EDE0', {
      shadowBlur: 4,
    });
    fillPaperShape(ctx, (c) => polyPath(c, [[24, 38], [12, 16], [36, 32]]), '#EBE0CE', {
      shadowBlur: 3,
    });
    fillPaperShape(ctx, (c) => polyPath(c, [[36, 38], [50, 12], [42, 42]]), '#FBF6EC', {
      shadowBlur: 3,
    });
    fillPaperShape(ctx, (c) => polyPath(c, [[48, 14], [58, 18], [49, 20]]), '#E29E63', {
      shadowBlur: 2,
    });
  });

  // Paper starburst explosion
  makeCanvasTexture(scene, 'fx_starburst', 128, 128, (ctx) => {
    const drawStar = (cx, cy, spikes, rOut, rIn, color) => {
      fillPaperShape(
        ctx,
        (c) => {
          for (let i = 0; i < spikes * 2; i++) {
            const r = i % 2 === 0 ? rOut : rIn;
            const a = (i * Math.PI) / spikes - Math.PI / 2;
            const x = cx + Math.cos(a) * r;
            const y = cy + Math.sin(a) * r;
            if (i === 0) c.moveTo(x, y);
            else c.lineTo(x, y);
          }
          c.closePath();
        },
        color,
        { shadowBlur: 5, shadowX: 2, shadowY: 3 }
      );
    };
    drawStar(64, 64, 11, 58, 32, '#E0674C');
    drawStar(64, 64, 9, 43, 23, '#F2B44E');
    drawStar(64, 64, 7, 25, 13, '#FBF3DF');
  });

  makeCanvasTexture(scene, 'fx_puff', 48, 48, (ctx) => {
    fillPaperShape(
      ctx,
      (c) => {
        c.arc(24, 24, 15, 0, Math.PI * 2);
        c.arc(16, 27, 10, 0, Math.PI * 2);
        c.arc(32, 26, 10, 0, Math.PI * 2);
        c.arc(24, 16, 11, 0, Math.PI * 2);
      },
      '#F5EFE2',
      { shadowBlur: 4, shadowX: 1.5, shadowY: 2.5 }
    );
  });

  makeCanvasTexture(scene, 'fx_confetti', 16, 12, (ctx) => {
    fillPaperShape(ctx, (c) => polyPath(c, [[2, 2], [14, 1], [13, 10], [1, 11]]), '#FFFFFF', {
      shadowBlur: 1.5,
      shadowX: 1,
      shadowY: 1,
    });
  });

  makeCanvasTexture(scene, 'prop_cloud', 180, 96, (ctx) => {
    fillPaperShape(
      ctx,
      (c) => {
        c.moveTo(28, 74);
        c.quadraticCurveTo(14, 74, 16, 56);
        c.quadraticCurveTo(18, 36, 42, 38);
        c.quadraticCurveTo(54, 14, 88, 16);
        c.quadraticCurveTo(120, 16, 130, 38);
        c.quadraticCurveTo(162, 36, 164, 58);
        c.quadraticCurveTo(164, 74, 144, 74);
        c.closePath();
      },
      '#FAF6EC',
      { shadowBlur: 8, shadowX: 3, shadowY: 5, shadowAlpha: 0.2 }
    );
  });

  makeCanvasTexture(scene, 'prop_sun', 148, 148, (ctx) => {
    fillPaperShape(
      ctx,
      (c) => {
        const spikes = 12;
        for (let i = 0; i < spikes * 2; i++) {
          const r = i % 2 === 0 ? 68 : 50;
          const a = (i * Math.PI) / spikes;
          const x = 74 + Math.cos(a) * r;
          const y = 74 + Math.sin(a) * r;
          if (i === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.closePath();
      },
      '#F2C36B',
      { shadowBlur: 7, shadowX: 3, shadowY: 4, shadowAlpha: 0.22 }
    );
    fillPaperShape(ctx, (c) => ellipsePath(c, 74, 74, 42, 42), '#FAE09E', {
      shadowBlur: 4,
      shadowX: 2,
      shadowY: 3,
      shadowAlpha: 0.18,
    });
  });

  makeCanvasTexture(scene, 'ui_pointer', 36, 36, (ctx) => {
    fillPaperShape(
      ctx,
      (c) => polyPath(c, [[11, 4], [25, 4], [25, 17], [32, 17], [18, 33], [4, 17], [11, 17]]),
      '#F7F1E3',
      { shadowBlur: 4, shadowX: 1.5, shadowY: 2.5 }
    );
  });

  // Decorative marine life (fish, dolphin, shark)
  const fishPalettes = [
    { key: 'sea_fish_coral', body: '#E98569', fin: '#D45D47', stripe: '#F9D6B5' },
    { key: 'sea_fish_gold', body: '#F0BD54', fin: '#D99634', stripe: '#FBF0C9' },
    { key: 'sea_fish_mint', body: '#79B8A4', fin: '#529380', stripe: '#D6EFE6' },
    { key: 'sea_fish_lilac', body: '#B98EC4', fin: '#8E649B', stripe: '#EBD9F0' },
  ];
  for (const fp of fishPalettes) {
    makeCanvasTexture(scene, fp.key, 44, 28, (ctx) => {
      fillPaperShape(ctx, (c) => polyPath(c, [[13, 14], [3, 6], [6, 14], [3, 22]]), fp.fin, {
        shadowBlur: 2,
        shadowX: 1,
        shadowY: 1.5,
      });
      fillPaperShape(ctx, (c) => polyPath(c, [[18, 8], [25, 3], [27, 9]]), fp.fin, { shadowBlur: 1.5 });
      fillPaperShape(
        ctx,
        (c) => {
          c.moveTo(11, 14);
          c.quadraticCurveTo(22, 4, 37, 13);
          c.quadraticCurveTo(39, 14, 37, 15);
          c.quadraticCurveTo(22, 24, 11, 14);
          c.closePath();
        },
        fp.body,
        { shadowBlur: 3, shadowX: 1.5, shadowY: 2 }
      );
      fillPaperShape(ctx, (c) => roundedRectPath(c, 21, 9, 4, 10, 2), fp.stripe, {
        shadow: false,
        bevel: false,
      });
      fillPaperShape(ctx, (c) => ellipsePath(c, 31, 12.5, 2.1, 2.1), '#2E231D', {
        shadow: false,
        bevel: false,
        grain: false,
      });
      fillPaperShape(ctx, (c) => ellipsePath(c, 31.6, 11.9, 0.75, 0.75), '#FAF5EA', {
        shadow: false,
        bevel: false,
        grain: false,
      });
    });
  }

  makeCanvasTexture(scene, 'sea_dolphin', 112, 62, (ctx) => {
    fillPaperShape(
      ctx,
      (c) => polyPath(c, [[22, 34], [6, 22], [13, 35], [7, 48], [24, 39]]),
      '#5C91AE',
      { shadowBlur: 3 }
    );
    fillPaperShape(
      ctx,
      (c) => {
        c.moveTo(46, 22);
        c.quadraticCurveTo(51, 5, 65, 11);
        c.quadraticCurveTo(59, 19, 62, 23);
        c.closePath();
      },
      '#5C91AE',
      { shadowBlur: 2.5 }
    );
    fillPaperShape(
      ctx,
      (c) => {
        c.moveTo(18, 36);
        c.quadraticCurveTo(42, 12, 78, 19);
        c.quadraticCurveTo(92, 22, 104, 31);
        c.quadraticCurveTo(106, 36, 94, 37);
        c.quadraticCurveTo(72, 44, 44, 41);
        c.quadraticCurveTo(28, 40, 18, 36);
        c.closePath();
      },
      '#77ADC8',
      { shadowBlur: 4, foldLine: { x1: 30, y1: 31, x2: 88, y2: 29 } }
    );
    fillPaperShape(
      ctx,
      (c) => {
        c.moveTo(34, 39);
        c.quadraticCurveTo(60, 32, 92, 35);
        c.quadraticCurveTo(68, 44, 34, 39);
        c.closePath();
      },
      '#DCEBF2',
      { shadow: false, bevel: false }
    );
    fillPaperShape(ctx, (c) => polyPath(c, [[62, 36], [52, 51], [71, 42]]), '#5C91AE', {
      shadowBlur: 2,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, 83, 28, 2.5, 2.5), '#2B2420', {
      shadow: false,
      bevel: false,
      grain: false,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, 83.7, 27.2, 0.9, 0.9), '#FAF5EA', {
      shadow: false,
      bevel: false,
      grain: false,
    });
  });

  makeCanvasTexture(scene, 'sea_shark', 124, 66, (ctx) => {
    fillPaperShape(
      ctx,
      (c) => polyPath(c, [[24, 34], [4, 14], [16, 35], [9, 53], [28, 40]]),
      '#5B6E7A',
      { shadowBlur: 3 }
    );
    fillPaperShape(ctx, (c) => polyPath(c, [[50, 26], [60, 4], [74, 24]]), '#5B6E7A', {
      shadowBlur: 3,
    });
    fillPaperShape(
      ctx,
      (c) => {
        c.moveTo(20, 36);
        c.quadraticCurveTo(56, 16, 98, 24);
        c.lineTo(118, 33);
        c.quadraticCurveTo(106, 43, 86, 44);
        c.quadraticCurveTo(52, 47, 20, 36);
        c.closePath();
      },
      '#738896',
      { shadowBlur: 4, foldLine: { x1: 30, y1: 34, x2: 106, y2: 33 } }
    );
    fillPaperShape(
      ctx,
      (c) => {
        c.moveTo(34, 40);
        c.quadraticCurveTo(68, 35, 108, 36);
        c.quadraticCurveTo(96, 45, 62, 45);
        c.closePath();
      },
      '#EAE7DF',
      { shadow: false, bevel: false }
    );
    fillPaperShape(ctx, (c) => polyPath(c, [[66, 39], [54, 57], [78, 44]]), '#5B6E7A', {
      shadowBlur: 2.5,
    });
    ctx.save();
    ctx.strokeStyle = 'rgba(46, 56, 64, 0.45)';
    ctx.lineWidth = 1.8;
    for (const gx of [77, 81, 85]) {
      ctx.beginPath();
      ctx.moveTo(gx, 31);
      ctx.lineTo(gx - 1, 38);
      ctx.stroke();
    }
    ctx.restore();
    fillPaperShape(ctx, (c) => ellipsePath(c, 98, 30, 2.4, 2.4), '#2B2420', {
      shadow: false,
      bevel: false,
      grain: false,
    });
    fillPaperShape(
      ctx,
      (c) => polyPath(c, [[94, 38], [104, 39], [100, 42], [97, 39], [95, 42]]),
      '#FAF6EC',
      { shadow: false, bevel: false }
    );
  });
}

/**
 * Builds the layered parallax paper-cutout sky, sun, mountain ridges, and hanging clouds.
 */
export function buildDioramaBackdrop(scene, theme) {
  const bgObjects = [];
  const hangingClouds = [];

  // Oversized sky board so zooming out never shows bare borders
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

  const sunObj = scene.add.image(330, 155, 'prop_sun').setScrollFactor(0.18).setDepth(3);
  bgObjects.push(sunObj);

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

  const cloudXs = [210, 560, 920, 1300, 1680, 2040, 2390, 2710];
  for (let i = 0; i < cloudXs.length; i++) {
    const cx = cloudXs[i] + (Math.random() - 0.5) * 80;
    const cy = 125 + (i % 3) * 52 + Math.random() * 24;
    const scale = 0.72 + Math.random() * 0.34;
    const scrollF = 0.35 + (i % 2) * 0.14;
    const stringGfx = scene.add.graphics().setScrollFactor(scrollF).setDepth(6);
    const cloudImg = scene.add.image(cx, cy, 'prop_cloud').setScale(scale).setScrollFactor(scrollF).setDepth(7);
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

  return { bgObjects, sunObj, hangingClouds };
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
