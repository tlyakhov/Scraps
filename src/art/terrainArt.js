import { WATER_Y } from '../game/constants.js';
import { createSeededRng } from '../game/terrainPhysics.js';
import { getPaperGrainCanvas } from './paperPrimitives.js';
import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';

/**
 * Smooth Anti-Aliased Paper-Cutout Terrain Renderer powered by 2D Marching Squares!
 *
 * Instead of pixelated binary masks, every island, overhang, floating ledge, cavern arch,
 * solid rock outcrop, and dynamically blasted crater is traced from TerrainPhysics.extractContours()
 * using smooth C1 quadratic Bezier midpoint curves:
 *  - Anti-aliased vector clipping over pre-baked cardboard interior art
 *  - Smooth curved scalloped paper grass ribbons along untouched upward-facing terrain runs
 *  - Smooth curved torn-paper bevels along fresh blast craters
 *  - Crisp anti-aliased off-white cut-paper perimeter rim around every solid edge
 *  - Soft recessed non-blocking background scenery props behind the terrain rim (depth 17)
 */
export class TerrainArtRenderer {
  constructor(scene, physics, theme) {
    this.scene = scene;
    this.physics = physics;
    this.theme = theme;
    this.shadowTexKey = 'terrain_shadow';
    this.mainTexKey = 'terrain_main';
    this.shadowSprite = null;
    this.mainSprite = null;
    this.interiorCanvas = null;
    this.decorations = [];
    this.animators = [];

    this._initCanvases();
  }

  _drawCorrugatedPeekWindow(ctx, cx, cy, rx, ry, rng) {
    const steps = 14;
    const pts = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const r = 0.8 + rng() * 0.36;
      pts.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]);
    }
    const trace = () => {
      ctx.beginPath();
      const n = pts.length;
      const last = pts[n - 1];
      const first = pts[0];
      ctx.moveTo((last[0] + first[0]) * 0.5, (last[1] + first[1]) * 0.5);
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        const next = pts[(i + 1) % n];
        ctx.quadraticCurveTo(p[0], p[1], (p[0] + next[0]) * 0.5, (p[1] + next[1]) * 0.5);
      }
      ctx.closePath();
    };

    ctx.save();
    trace();
    ctx.strokeStyle = 'rgba(244, 236, 221, 0.58)';
    ctx.lineWidth = 5;
    ctx.stroke();

    trace();
    ctx.clip();
    ctx.fillStyle = this.theme.soilDeep;
    ctx.fillRect(cx - rx * 1.4, cy - ry * 1.4, rx * 2.8, ry * 2.8);

    for (let x = cx - rx * 1.4; x < cx + rx * 1.4; x += 8) {
      ctx.fillStyle = 'rgba(32, 18, 10, 0.24)';
      ctx.fillRect(x, cy - ry * 1.4, 3.5, ry * 2.8);
      ctx.fillStyle = 'rgba(255, 242, 220, 0.1)';
      ctx.fillRect(x + 3.5, cy - ry * 1.4, 2, ry * 2.8);
    }

    ctx.strokeStyle = 'rgba(30, 18, 10, 0.35)';
    ctx.lineWidth = 6;
    ctx.save();
    ctx.translate(2, 3);
    trace();
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  _stampModularSvg(ctx, texKey, cx, cy, scale, rot) {
    const src = modularAssets.getCanvas(texKey);
    if (!src) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    const dw = (src.width / 1.5) * scale;
    const dh = (src.height / 1.5) * scale;
    ctx.drawImage(src, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }

  _paintSolidOutcrops(ctx) {
    const palettes = [
      { base: '#85807A', hi: '#A7A198', shade: '#625E58' },
      { base: '#80766F', hi: '#A0948B', shade: '#5D544E' },
      { base: '#757E87', hi: '#96A0AA', shade: '#545D66' },
    ];

    for (const rock of this.physics.solidOutcrops) {
      const pal = palettes[rock.variant % palettes.length];
      const pts = rock.poly;
      const trace = () => {
        ctx.beginPath();
        const n = pts.length;
        const last = pts[n - 1];
        const first = pts[0];
        ctx.moveTo((last[0] + first[0]) * 0.5, (last[1] + first[1]) * 0.5);
        for (let i = 0; i < n; i++) {
          const p = pts[i];
          const next = pts[(i + 1) % n];
          ctx.quadraticCurveTo(p[0], p[1], (p[0] + next[0]) * 0.5, (p[1] + next[1]) * 0.5);
        }
        ctx.closePath();
      };

      ctx.save();
      trace();
      ctx.fillStyle = pal.base;
      ctx.fill();

      trace();
      ctx.clip();

      ctx.beginPath();
      ctx.moveTo(rock.cx - rock.rx * 1.2, rock.cy + rock.ry * 0.2);
      ctx.lineTo(rock.cx - rock.rx * 0.2, rock.cy - rock.ry * 1.2);
      ctx.lineTo(rock.cx + rock.rx * 0.4, rock.cy - rock.ry * 0.4);
      ctx.lineTo(rock.cx - rock.rx * 0.15, rock.cy + rock.ry * 0.25);
      ctx.closePath();
      ctx.fillStyle = pal.hi;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(rock.cx + rock.rx * 0.15, rock.cy - rock.ry * 0.5);
      ctx.lineTo(rock.cx + rock.rx * 1.3, rock.cy - rock.ry * 0.1);
      ctx.lineTo(rock.cx + rock.rx * 1.2, rock.cy + rock.ry * 1.2);
      ctx.lineTo(rock.cx - rock.rx * 0.25, rock.cy + rock.ry * 1.2);
      ctx.closePath();
      ctx.fillStyle = pal.shade;
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 250, 238, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rock.cx - rock.rx * 0.5, rock.cy - rock.ry * 0.2);
      ctx.lineTo(rock.cx + rock.rx * 0.15, rock.cy - rock.ry * 0.55);
      ctx.lineTo(rock.cx + rock.rx * 0.6, rock.cy + rock.ry * 0.25);
      ctx.stroke();

      ctx.restore();

      ctx.save();
      trace();
      ctx.strokeStyle = 'rgba(38, 24, 14, 0.28)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }
  }

  /**
   * Builds a single Path2D from all closed Marching-Squares contour loops using
   * smooth C1 quadratic Bezier midpoint curves!
   */
  _buildSmoothContourPath(contours) {
    const path = new Path2D();
    for (const loop of contours) {
      const n = loop.length;
      if (n < 3) continue;
      const last = loop[n - 1];
      const first = loop[0];
      path.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
      for (let i = 0; i < n; i++) {
        const p = loop[i];
        const next = loop[(i + 1) % n];
        path.quadraticCurveTo(p.x, p.y, (p.x + next.x) * 0.5, (p.y + next.y) * 0.5);
      }
      path.closePath();
    }
    return path;
  }

  /**
   * Traces an open polyline as a smooth quadratic Bezier curve into ctx.
   */
  _traceOpenCurve(ctx, pts, moveToStart = true) {
    const n = pts.length;
    if (n < 2) return;
    if (moveToStart) ctx.moveTo(pts[0].x, pts[0].y);
    else ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 1; i < n - 1; i++) {
      const p = pts[i];
      const next = pts[i + 1];
      ctx.quadraticCurveTo(p.x, p.y, (p.x + next.x) * 0.5, (p.y + next.y) * 0.5);
    }
    ctx.lineTo(pts[n - 1].x, pts[n - 1].y);
  }

  /**
   * Pre-renders the rich cardboard interior texture (strata, corrugation, peek windows,
   * interior boulders, fossils, outcrops, cardstock grain) ONCE into an offscreen canvas.
   */
  _bakeInteriorCanvas() {
    const W = this.physics.width;
    const H = this.physics.height;
    const artRng = createSeededRng(this.physics.seed + 77);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const soilGrad = ctx.createLinearGradient(0, 320, 0, H);
    soilGrad.addColorStop(0, this.theme.soilBase);
    soilGrad.addColorStop(0.52, this.theme.soilStripe);
    soilGrad.addColorStop(1, this.theme.soilDeep);
    ctx.fillStyle = soilGrad;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    for (let band = 0; band < 5; band++) {
      const yBase = 560 + band * 135;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 28) {
        const y = yBase + Math.sin(x * 0.004 + band * 1.7) * 34 + Math.cos(x * 0.011 - band) * 14;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fillStyle = band % 2 === 0 ? 'rgba(54, 33, 18, 0.12)' : 'rgba(255, 245, 225, 0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 248, 232, 0.16)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(48, 28, 16, 0.065)';
    ctx.lineWidth = 3;
    for (let i = -H; i < W + H; i += 14) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - H * 0.35, H);
      ctx.stroke();
    }

    const placedInterior = [];
    const isInsideSolidWithMargin = (cx, cy, radius) => {
      if (!this.physics.isSolid(cx, cy)) return false;
      const checkR = radius + 6;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        if (!this.physics.isSolid(cx + Math.cos(a) * checkR, cy + Math.sin(a) * checkR)) return false;
      }
      return true;
    };

    const tryPlaceInterior = (minX, maxX, minDepthBelowTop, boundRadius, padding = 16) => {
      const wySurf = this.physics.waterY || WATER_Y;
      const clearR = boundRadius + padding;
      for (let attempt = 0; attempt < 30; attempt++) {
        const cx = minX + artRng() * (maxX - minX);
        const topY = this.physics.findTopGroundY(cx);
        if (topY === null || topY > wySurf - minDepthBelowTop - boundRadius - 20) continue;
        const minY = topY + minDepthBelowTop + boundRadius;
        const maxY = wySurf - boundRadius - 12;
        if (maxY <= minY) continue;
        const cy = minY + artRng() * (maxY - minY);
        if (!isInsideSolidWithMargin(cx, cy, boundRadius)) continue;
        if (placedInterior.some((p) => Math.hypot(cx - p.x, cy - p.y) < clearR + p.r)) continue;
        placedInterior.push({ x: cx, y: cy, r: clearR });
        return { x: cx, y: cy };
      }
      return null;
    };

    for (let i = 0; i < 14; i++) {
      const rx = 30 + artRng() * 30;
      const ry = 18 + artRng() * 18;
      const pt = tryPlaceInterior(200, W - 200, 48, Math.max(rx, ry) * 1.18, 20);
      if (pt) this._drawCorrugatedPeekWindow(ctx, pt.x, pt.y, rx, ry, artRng);
    }

    const boulderFrames = modularAssets.getFrames('mod_terrain_boulder');
    for (let i = 0; i < 48; i++) {
      const isLarge = i < 16;
      const scale = isLarge ? 0.65 + artRng() * 0.48 : 0.28 + artRng() * 0.3;
      const boundR = 30 * scale;
      const pt = tryPlaceInterior(140, W - 140, 34, boundR, 14);
      if (pt && boulderFrames.length) {
        const key = boulderFrames[Math.floor(artRng() * boulderFrames.length)];
        this._stampModularSvg(ctx, key, pt.x, pt.y, scale, (artRng() - 0.5) * 1.1);
      }
    }

    const fossilFrames = modularAssets.getFrames('mod_terrain_fossil');
    for (let i = 0; i < 10; i++) {
      const scale = 0.75 + artRng() * 0.45;
      const pt = tryPlaceInterior(220, W - 220, 85, 19 * scale, 22);
      if (pt && fossilFrames.length) {
        this._stampModularSvg(ctx, fossilFrames[0], pt.x, pt.y, scale, artRng() * Math.PI * 2);
      }
    }

    for (let i = 0; i < 1100; i++) {
      const fx = artRng() * W;
      const fy = 280 + artRng() * (H - 280);
      ctx.fillStyle = artRng() > 0.5 ? 'rgba(252, 244, 228, 0.13)' : 'rgba(45, 26, 14, 0.12)';
      ctx.fillRect(fx, fy, 2 + artRng() * 4, 1.5 + artRng() * 2.5);
    }
    ctx.restore();

    // Paint solid destructible rock outcrops onto interior canvas
    this._paintSolidOutcrops(ctx);

    // Subtle cardstock paper grain across the entire interior
    const grainPat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
    if (grainPat) {
      ctx.fillStyle = grainPat;
      ctx.fillRect(0, 0, W, H);
    }

    return canvas;
  }

  _initCanvases() {
    const W = this.physics.width;
    const H = this.physics.height;

    if (this.scene.textures.exists(this.mainTexKey)) this.scene.textures.remove(this.mainTexKey);
    if (this.scene.textures.exists(this.shadowTexKey)) this.scene.textures.remove(this.shadowTexKey);

    this.mainTex = this.scene.textures.createCanvas(this.mainTexKey, W, H);
    this.shadowTex = this.scene.textures.createCanvas(this.shadowTexKey, W, H);
    this.mainCtx = this.mainTex.getContext();
    this.shadowCtx = this.shadowTex.getContext();

    this.interiorCanvas = this._bakeInteriorCanvas();
    this._redrawFromContours();

    this.shadowSprite = this.scene.add.image(8, 10, this.shadowTexKey).setOrigin(0, 0).setDepth(18);
    this.mainSprite = this.scene.add.image(0, 0, this.mainTexKey).setOrigin(0, 0).setDepth(20);

    this._spawnBackgroundSceneryProps(createSeededRng(this.physics.seed + 1337));
  }

  /**
   * Re-extracts smooth 2D Marching-Squares contours and renders the entire terrain
   * with silky anti-aliased curved edges, scalloped grass ribbons, crater tear bevels,
   * and crisp torn-white cut-paper perimeter rims!
   */
  _redrawFromContours() {
    const W = this.physics.width;
    const H = this.physics.height;
    const contours = this.physics.extractContours();
    const clipPath = this._buildSmoothContourPath(contours);

    // 1. Anti-aliased cast shadow silhouette
    const sCtx = this.shadowCtx;
    sCtx.clearRect(0, 0, W, H);
    sCtx.save();
    sCtx.fillStyle = 'rgba(34, 21, 13, 0.28)';
    sCtx.fill(clipPath, 'nonzero');
    sCtx.restore();
    this.shadowTex.refresh();

    // 2. Anti-aliased main cardboard terrain clipped to smooth curved Marching-Squares Path2D!
    const ctx = this.mainCtx;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.clip(clipPath, 'nonzero');

    // Blit pre-baked cardboard interior
    ctx.drawImage(this.interiorCanvas, 0, 0);

    // Helper: check if contour point is on a solid stone outcrop (so grass stops cleanly at rocks!)
    const isOnOutcrop = (x, y) => {
      for (const r of this.physics.solidOutcrops) {
        const dx = (x - r.cx) / (r.rx * 1.08);
        const dy = (y - r.cy) / (r.ry * 1.08);
        if (dx * dx + dy * dy < 1.0) return true;
      }
      return false;
    };

    // Split each contour into smooth contiguous runs:
    //  - GRASS runs: upward-facing & untouched original surface & not on stone outcrop
    //  - CRATER runs: newly exposed interior edges carved by blasts (initialField > 5.5)
    const grassRuns = [];
    const craterRuns = [];

    for (const loop of contours) {
      const n = loop.length;
      if (n < 4) continue;

      const flags = new Uint8Array(n); // 0 = plain/cliff, 1 = grass, 2 = blasted crater
      const normals = new Array(n);

      for (let i = 0; i < n; i++) {
        const prev = loop[(i - 1 + n) % n];
        const next = loop[(i + 1) % n];
        const p = loop[i];
        // Since solid is on RIGHT of tangent (tx, ty), outward normal (to air) is (ty, -tx)!
        const tx = next.x - prev.x;
        const ty = next.y - prev.y;
        const tLen = Math.hypot(tx, ty) || 1;
        const nx = ty / tLen;
        const ny = -tx / tLen;
        normals[i] = { x: nx, y: ny };

        if (p.y > (this.physics.waterY || WATER_Y) + 14) {
          flags[i] = 0;
          continue;
        }
        const initVal = this.physics.sampleInitialField(p.x, p.y);
        if (initVal > 5.5) {
          flags[i] = 2; // Freshly carved blast crater edge!
        } else if (ny < -0.34 && Math.abs(initVal) < 7.5 && !isOnOutcrop(p.x, p.y)) {
          flags[i] = 1; // Original untouched grassy top!
        }
      }

      const collectRuns = (targetFlag, outList) => {
        // Find an index that is NOT targetFlag so we don't split a wraparound run arbitrarily
        let startIdx = -1;
        for (let i = 0; i < n; i++) {
          if (flags[i] !== targetFlag) {
            startIdx = i;
            break;
          }
        }
        if (startIdx === -1) {
          // Entire loop has targetFlag
          outList.push(loop.map((p, i) => ({ x: p.x, y: p.y, nx: normals[i].x, ny: normals[i].y })));
          return;
        }
        let cur = [];
        for (let step = 1; step <= n; step++) {
          const i = (startIdx + step) % n;
          if (flags[i] === targetFlag) {
            cur.push({ x: loop[i].x, y: loop[i].y, nx: normals[i].x, ny: normals[i].y });
          } else {
            if (cur.length >= 2) outList.push(cur);
            cur = [];
          }
        }
        if (cur.length >= 2) outList.push(cur);
      };

      collectRuns(1, grassRuns);
      collectRuns(2, craterRuns);
    }

    // 3. Draw smooth curved torn-paper bevel & subtle scorch shade along blasted crater runs!
    if (craterRuns.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const run of craterRuns) {
        ctx.beginPath();
        this._traceOpenCurve(ctx, run, true);
        ctx.strokeStyle = 'rgba(56, 34, 18, 0.28)';
        ctx.lineWidth = 17;
        ctx.stroke();

        ctx.strokeStyle = this.theme.tornEdge;
        ctx.lineWidth = 9.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Draw smooth curved scalloped paper grass ribbons along untouched top terrain!
    for (const run of grassRuns) {
      this._drawSmoothGrassRibbon(ctx, run);
    }

    // 5. Crisp anti-aliased torn-white cut-paper perimeter rim around EVERY solid silhouette!
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(253, 248, 236, 0.92)';
    ctx.lineWidth = 4.6; // Clipped inside clipPath -> crisp ~2.3px anti-aliased paper rim!
    ctx.stroke(clipPath);
    ctx.restore();

    ctx.restore();
    this.mainTex.refresh();
  }

  /**
   * Renders a smooth, anti-aliased scalloped layered paper grass crust along a curved contour run.
   */
  _drawSmoothGrassRibbon(ctx, run) {
    if (run.length < 2) return;

    const buildRibbonPath = (baseDepth, waveAmp, waveFreq, phase) => {
      const inner = [];
      for (let i = run.length - 1; i >= 0; i--) {
        const p = run[i];
        const scallop =
          Math.sin(p.x * waveFreq + phase) * waveAmp +
          Math.cos(p.x * (waveFreq * 0.38)) * (waveAmp * 0.55);
        const d = Math.max(4, baseDepth + scallop);
        // Offset inward along -normal (into solid terrain)
        inner.push({ x: p.x - p.nx * d, y: p.y - p.ny * d });
      }
      ctx.beginPath();
      this._traceOpenCurve(ctx, run, true);
      ctx.lineTo(inner[0].x, inner[0].y);
      this._traceOpenCurve(ctx, inner, false);
      ctx.closePath();
    };

    // Subtle dangling paper roots beneath the grass lip
    ctx.save();
    ctx.strokeStyle = 'rgba(92, 60, 38, 0.32)';
    ctx.lineWidth = 1.9;
    ctx.lineCap = 'round';
    for (let i = 4; i < run.length - 4; i += 10) {
      const p = run[i];
      const h = (Math.sin(p.x * 0.17) * 0.5 + 0.5);
      if (h < 0.48) continue;
      const len = 14 + h * 18;
      const sx = p.x - p.nx * 12;
      const sy = p.y - p.ny * 12;
      const sway = Math.sin(p.x * 0.09) * 10;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + sway * 0.6, sy + len * 0.5, sx + sway, sy + len);
      ctx.stroke();
    }
    ctx.restore();

    // Layered scalloped paper strips: cast shadow -> warm torn lip -> grass shade -> sunlit top!
    ctx.save();
    buildRibbonPath(21, 3.6, 0.13, 0);
    ctx.fillStyle = 'rgba(40, 24, 14, 0.22)';
    ctx.fill();

    buildRibbonPath(16.5, 3.4, 0.13, 0);
    ctx.fillStyle = this.theme.tornEdge;
    ctx.fill();

    buildRibbonPath(13, 3.2, 0.13, 0.2);
    ctx.fillStyle = this.theme.grassShade;
    ctx.fill();

    buildRibbonPath(8.5, 2.4, 0.16, 1.0);
    ctx.fillStyle = this.theme.grassTop;
    ctx.fill();
    ctx.restore();
  }

  /**
   * Spawns rich, varied non-blocking background paper scenery strictly BEHIND
   * the crisp white-rimmed solid terrain (depth 17) with subtle atmospheric paper shading!
   */
  _spawnBackgroundSceneryProps(rng) {
    const W = this.physics.width;
    const placedXs = [];

    const nearOutcrop = (x) =>
      this.physics.solidOutcrops.some((r) => Math.abs(r.cx - x) < r.rx + 26);

    const pickValidSpot = (minGap = 40) => {
      for (let tries = 0; tries < 28; tries++) {
        const x = Math.floor(170 + rng() * (W - 340));
        if (nearOutcrop(x)) continue;
        if (placedXs.some((px) => Math.abs(px - x) < minGap)) continue;
        const y = this.physics.findTopGroundY(x);
        if (y === null || y > (this.physics.waterY || WATER_Y) - 34) continue;
        const yL = this.physics.findTopGroundY(x - 14);
        const yR = this.physics.findTopGroundY(x + 14);
        if (yL === null || yR === null || Math.abs(yL - yR) > 13) continue;
        placedXs.push(x);
        return { x, y, slope: Math.atan2(yR - yL, 28) };
      }
      return null;
    };

    const bgTint = this.theme.id === 'alpine' ? 0xeaf0f5 : this.theme.id === 'autumn' ? 0xf6ede2 : 0xf2f4ec;

    const addBgProp = (texKey, x, y, scale, rot = 0, frames = null, fps = 0, flipX = false) => {
      const sp = this.scene.add
        .image(x, y + 6, texKey)
        .setOrigin(0.5, 0.94)
        .setScale(scale / 1.5)
        .setFlipX(flipX)
        .setRotation(rot)
        .setTint(bgTint)
        .setAlpha(0.86)
        .setDepth(17);

      let anim = null;
      if (frames && frames.length > 1 && fps > 0) {
        anim = new ModularFrameAnimator(sp, frames, fps, true);
        this.animators.push(anim);
      }
      this.decorations.push({ x, y, sprite: sp, anim, destroyed: false });
    };

    const pines = modularAssets.getFrames('mod_terrain_tree_pine');
    const rounds = modularAssets.getFrames('mod_terrain_tree_round');
    const birches = modularAssets.getFrames('mod_terrain_tree_birch');
    for (let i = 0; i < 15; i++) {
      const pt = pickValidSpot(64);
      if (!pt) continue;
      const roll = rng();
      const key = roll < 0.4 ? pines[0] : roll < 0.72 ? rounds[0] : birches[0];
      if (!key) continue;
      addBgProp(key, pt.x, pt.y, 0.74 + rng() * 0.34, pt.slope * 0.18, null, 0, rng() < 0.5);
    }

    const signposts = modularAssets.getFrames('mod_terrain_signpost');
    const fences = modularAssets.getFrames('mod_terrain_fence');
    const stumps = modularAssets.getFrames('mod_terrain_stump');
    for (let i = 0; i < 10; i++) {
      const pt = pickValidSpot(52);
      if (!pt) continue;
      const roll = rng();
      if (roll < 0.33 && signposts.length) {
        addBgProp(signposts[0], pt.x, pt.y, 0.75 + rng() * 0.18, pt.slope * 0.25, null, 0, rng() < 0.5);
      } else if (roll < 0.66 && fences.length) {
        addBgProp(fences[0], pt.x, pt.y, 0.75 + rng() * 0.2, pt.slope * 0.6);
      } else if (stumps.length) {
        addBgProp(stumps[0], pt.x, pt.y, 0.72 + rng() * 0.22, pt.slope * 0.45, null, 0, rng() < 0.5);
      }
    }

    const bushes = modularAssets.getFrames('mod_terrain_bush');
    const ferns = modularAssets.getFrames('mod_terrain_fern');
    const mushrooms = modularAssets.getFrames('mod_terrain_mushroom');
    const tallGrass = modularAssets.getFrames('mod_terrain_tall_grass');
    const daisies = modularAssets.getFrames('mod_terrain_flower_daisy');
    const tulips = modularAssets.getFrames('mod_terrain_flower_tulip');
    const cosmos = modularAssets.getFrames('mod_terrain_flower_cosmos');

    for (let i = 0; i < 36; i++) {
      const pt = pickValidSpot(32);
      if (!pt) continue;
      const roll = rng();
      if (roll < 0.16 && bushes.length) {
        addBgProp(bushes[0], pt.x, pt.y, 0.68 + rng() * 0.28, pt.slope * 0.4, null, 0, rng() < 0.5);
      } else if (roll < 0.30 && ferns.length) {
        addBgProp(ferns[0], pt.x, pt.y, 0.72 + rng() * 0.28, pt.slope * 0.35, null, 0, rng() < 0.5);
      } else if (roll < 0.44 && mushrooms.length) {
        addBgProp(mushrooms[0], pt.x, pt.y, 0.72 + rng() * 0.25, pt.slope * 0.3, null, 0, rng() < 0.5);
      } else if (roll < 0.60 && tallGrass.length) {
        addBgProp(tallGrass[0], pt.x, pt.y, 0.75 + rng() * 0.28, pt.slope * 0.3, tallGrass, 1.8 + rng() * 0.9, rng() < 0.5);
      } else if (roll < 0.74 && daisies.length) {
        addBgProp(daisies[0], pt.x, pt.y, 0.8 + rng() * 0.24, pt.slope * 0.22, daisies, 1.5 + rng() * 0.7, rng() < 0.5);
      } else if (roll < 0.87 && tulips.length) {
        addBgProp(tulips[0], pt.x, pt.y, 0.78 + rng() * 0.24, pt.slope * 0.22, tulips, 1.4 + rng() * 0.7, rng() < 0.5);
      } else if (cosmos.length) {
        addBgProp(cosmos[0], pt.x, pt.y, 0.8 + rng() * 0.24, pt.slope * 0.22, cosmos, 1.6 + rng() * 0.7, rng() < 0.5);
      }
    }
  }

  setLightingTint(tintHex) {
    if (this.mainSprite) {
      this.mainSprite.setTint(tintHex);
    }
    const baseTint =
      this.theme.id === 'alpine' ? 0xeaf0f5 : this.theme.id === 'autumn' ? 0xf6ede2 : 0xf2f4ec;
    // Multiply base atmospheric prop tint with current day/night lighting tint
    const r = Math.round((((baseTint >> 16) & 0xff) * ((tintHex >> 16) & 0xff)) / 255);
    const g = Math.round((((baseTint >> 8) & 0xff) * ((tintHex >> 8) & 0xff)) / 255);
    const b = Math.round(((baseTint & 0xff) * (tintHex & 0xff)) / 255);
    const combined = (r << 16) | (g << 8) | b;
    for (const d of this.decorations) {
      if (!d.destroyed && d.sprite) {
        d.sprite.setTint(combined);
      }
    }
  }

  update(dt) {
    for (const anim of this.animators) {
      anim.update(dt);
    }
  }

  /**
   * Called after TerrainPhysics.carveCraterMask updates the scalar field:
   * re-extracts smooth curved Marching-Squares contours so even blast craters
   * have silky anti-aliased curved torn-paper edges!
   */
  paintCrater({ cx, cy, r }) {
    this._redrawFromContours();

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
  }

  destroy() {
    if (this.shadowSprite) this.shadowSprite.destroy();
    if (this.mainSprite) this.mainSprite.destroy();
    this.interiorCanvas = null;
    for (const d of this.decorations) {
      if (!d.destroyed && d.sprite) d.sprite.destroy();
    }
    this.decorations = [];
    this.animators = [];
  }
}
