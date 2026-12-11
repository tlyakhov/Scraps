import { WATER_Y } from '../game/constants.js';
import { createSeededRng } from '../game/terrainPhysics.js';
import { getPaperGrainCanvas } from './paperPrimitives.js';
import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';

/**
 * Paper-cutout terrain visual renderer using our Modular SVG Asset System:
 * - Stamps loaded modular boulder & fossil SVGs non-overlapping into the cardboard interior
 * - Spawns modular SVG surface field objects (boulders, origami pine & round trees,
 *   bushes, toadstool mushrooms, and 2-frame swaying wildflowers)
 * - Paints torn-paper blast craters cleanly when explosions carve the TerrainPhysics mask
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
    this.decorations = [];
    this.animators = [];

    this._renderInitialCanvases();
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
      pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.closePath();
    };

    ctx.save();
    trace();
    ctx.strokeStyle = 'rgba(244, 236, 221, 0.55)';
    ctx.lineWidth = 5;
    ctx.stroke();

    trace();
    ctx.clip();
    ctx.fillStyle = this.theme.soilDeep;
    ctx.fillRect(cx - rx * 1.4, cy - ry * 1.4, rx * 2.8, ry * 2.8);

    for (let x = cx - rx * 1.4; x < cx + rx * 1.4; x += 8) {
      ctx.fillStyle = 'rgba(32, 18, 10, 0.22)';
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

  _renderInitialCanvases() {
    const W = this.physics.width;
    const H = this.physics.height;
    const solid = this.physics.solid;
    const artRng = createSeededRng(this.physics.seed + 77);

    if (this.scene.textures.exists(this.mainTexKey)) this.scene.textures.remove(this.mainTexKey);
    if (this.scene.textures.exists(this.shadowTexKey)) this.scene.textures.remove(this.shadowTexKey);

    this.mainTex = this.scene.textures.createCanvas(this.mainTexKey, W, H);
    this.shadowTex = this.scene.textures.createCanvas(this.shadowTexKey, W, H);
    this.mainCtx = this.mainTex.getContext();
    this.shadowCtx = this.shadowTex.getContext();

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = W;
    maskCanvas.height = H;
    const mCtx = maskCanvas.getContext('2d');
    const img = mCtx.createImageData(W, H);
    const data = img.data;
    for (let i = 0; i < solid.length; i++) {
      if (solid[i]) {
        const p = i * 4;
        data[p] = 255;
        data[p + 1] = 255;
        data[p + 2] = 255;
        data[p + 3] = 255;
      }
    }
    mCtx.putImageData(img, 0, 0);

    this.shadowCtx.clearRect(0, 0, W, H);
    this.shadowCtx.save();
    this.shadowCtx.fillStyle = 'rgba(40, 26, 18, 0.24)';
    this.shadowCtx.drawImage(maskCanvas, 0, 0);
    this.shadowCtx.globalCompositeOperation = 'source-in';
    this.shadowCtx.fillRect(0, 0, W, H);
    this.shadowCtx.restore();
    this.shadowTex.refresh();

    const ctx = this.mainCtx;
    ctx.clearRect(0, 0, W, H);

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
      ctx.fillStyle = band % 2 === 0 ? 'rgba(54, 33, 18, 0.1)' : 'rgba(255, 245, 225, 0.055)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 248, 232, 0.14)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(48, 28, 16, 0.055)';
    ctx.lineWidth = 3;
    for (let i = -H; i < W + H; i += 14) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - H * 0.35, H);
      ctx.stroke();
    }

    // Non-overlapping placement for interior modular SVGs & corrugated patches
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
      const clearR = boundRadius + padding;
      for (let attempt = 0; attempt < 30; attempt++) {
        const cx = minX + artRng() * (maxX - minX);
        const topY = this.physics.findTopGroundY(cx);
        if (topY === null || topY > WATER_Y - minDepthBelowTop - boundRadius - 20) continue;
        const minY = topY + minDepthBelowTop + boundRadius;
        const maxY = WATER_Y - boundRadius - 12;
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

    // Stamp modular boulder SVGs into cardboard interior!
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

    // Stamp modular ammonite fossil SVGs deep inside cardboard interior!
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
      ctx.fillStyle = artRng() > 0.5 ? 'rgba(252, 244, 228, 0.12)' : 'rgba(45, 26, 14, 0.11)';
      ctx.fillRect(fx, fy, 2 + artRng() * 4, 1.5 + artRng() * 2.5);
    }
    ctx.restore();

    // Scalloped paper grass strip & dangling roots
    const grassCanvas = document.createElement('canvas');
    grassCanvas.width = W;
    grassCanvas.height = H;
    const gCtx = grassCanvas.getContext('2d');

    const topEdges = [];
    for (let x = 2; x < W - 2; x++) {
      for (let y = 2; y < H - 1; y++) {
        if (solid[y * W + x] && !solid[(y - 1) * W + x]) {
          const leftAir = !solid[Math.max(0, y - 6) * W + (x - 2)];
          const rightAir = !solid[Math.max(0, y - 6) * W + (x + 2)];
          const leftHasGround = solid[Math.min(H - 1, y + 6) * W + (x - 2)];
          const rightHasGround = solid[Math.min(H - 1, y + 6) * W + (x + 2)];
          if (leftAir && rightAir && leftHasGround && rightHasGround) topEdges.push([x, y]);
        }
      }
    }

    gCtx.save();
    gCtx.strokeStyle = 'rgba(92, 60, 38, 0.34)';
    gCtx.lineWidth = 2;
    gCtx.lineCap = 'round';
    for (let i = 0; i < topEdges.length; i += 65) {
      const [rx, ry] = topEdges[i];
      if (artRng() > 0.55) continue;
      const len = 18 + artRng() * 26;
      gCtx.beginPath();
      gCtx.moveTo(rx, ry + 14);
      gCtx.quadraticCurveTo(
        rx + (artRng() - 0.5) * 16,
        ry + 14 + len * 0.5,
        rx + (artRng() - 0.5) * 18,
        ry + 14 + len
      );
      gCtx.stroke();
    }
    gCtx.restore();

    gCtx.fillStyle = 'rgba(40, 24, 14, 0.22)';
    for (const [x, y] of topEdges) {
      const scallop = Math.sin(x * 0.14) * 3.5 + Math.cos(x * 0.05) * 2.5;
      gCtx.fillRect(x, y + 12 + scallop, 2, 12);
    }
    gCtx.fillStyle = this.theme.tornEdge;
    for (const [x, y] of topEdges) {
      const scallop = Math.sin(x * 0.14) * 3.5 + Math.cos(x * 0.05) * 2.5;
      gCtx.fillRect(x, y + 10 + scallop, 2, 6);
    }
    gCtx.fillStyle = this.theme.grassShade;
    for (const [x, y] of topEdges) {
      const scallop = Math.sin(x * 0.14) * 3.5 + Math.cos(x * 0.05) * 2.5;
      gCtx.fillRect(x, y + 4, 2, Math.max(6, 9 + scallop));
    }
    gCtx.fillStyle = this.theme.grassTop;
    for (const [x, y] of topEdges) {
      const scallop = Math.sin(x * 0.18 + 1) * 2.5;
      gCtx.fillRect(x, y, 2, Math.max(5, 8 + scallop));
    }
    gCtx.fillStyle = 'rgba(255, 252, 240, 0.42)';
    for (const [x, y] of topEdges) {
      gCtx.fillRect(x, y, 2, 2);
    }

    ctx.drawImage(grassCanvas, 0, 0);

    const grainPat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
    if (grainPat) {
      ctx.fillStyle = grainPat;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(maskCanvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    this.mainTex.refresh();

    this.shadowSprite = this.scene.add.image(8, 10, this.shadowTexKey).setOrigin(0, 0).setDepth(18);
    this.mainSprite = this.scene.add.image(0, 0, this.mainTexKey).setOrigin(0, 0).setDepth(20);

    this._spawnModularSurfaceProps(createSeededRng(this.physics.seed + 1337));
  }

  _spawnModularSurfaceProps(rng) {
    const W = this.physics.width;
    const placedXs = [];
    const pickValidSpot = () => {
      for (let tries = 0; tries < 25; tries++) {
        const x = Math.floor(170 + rng() * (W - 340));
        if (placedXs.some((px) => Math.abs(px - x) < 44)) continue;
        const y = this.physics.findTopGroundY(x);
        if (y === null || y > WATER_Y - 30) continue;
        const yL = this.physics.findTopGroundY(x - 12);
        const yR = this.physics.findTopGroundY(x + 12);
        if (yL === null || yR === null || Math.abs(yL - yR) > 13) continue;
        placedXs.push(x);
        return { x, y, slope: Math.atan2(yR - yL, 24) };
      }
      return null;
    };

    const addProp = (texKey, x, y, scale, depth, rot = 0, frames = null, fps = 0) => {
      const sp = this.scene.add
        .image(x, y + 3, texKey)
        .setOrigin(0.5, 0.94)
        .setScale(scale / 1.5)
        .setRotation(rot)
        .setDepth(depth);
      let anim = null;
      if (frames && frames.length > 1 && fps > 0) {
        anim = new ModularFrameAnimator(sp, frames, fps, true);
        this.animators.push(anim);
      }
      this.decorations.push({ x, y, sprite: sp, anim, destroyed: false });
    };

    // 1. Modular SVG surface boulders
    const boulders = modularAssets.getFrames('mod_terrain_boulder');
    for (let i = 0; i < 14; i++) {
      const pt = pickValidSpot();
      if (!pt || !boulders.length) continue;
      const key = boulders[Math.floor(rng() * boulders.length)];
      addProp(key, pt.x, pt.y, 0.52 + rng() * 0.34, 21, pt.slope * 0.65);
    }

    // 2. Modular SVG origami pine & round canopy trees
    const pines = modularAssets.getFrames('mod_terrain_tree_pine');
    const rounds = modularAssets.getFrames('mod_terrain_tree_round');
    for (let i = 0; i < 12; i++) {
      const pt = pickValidSpot();
      if (!pt) continue;
      const isRound = i % 3 === 0;
      const key = isRound ? rounds[0] : pines[0];
      if (!key) continue;
      addProp(key, pt.x, pt.y, 0.7 + rng() * 0.32, 19, pt.slope * 0.2);
    }

    // 3. Modular SVG shrubs, spotted toadstools & 2-frame swaying wildflowers!
    const bushes = modularAssets.getFrames('mod_terrain_bush');
    const mushrooms = modularAssets.getFrames('mod_terrain_mushroom');
    const flowers = modularAssets.getFrames('mod_terrain_flower');
    for (let i = 0; i < 24; i++) {
      const pt = pickValidSpot();
      if (!pt) continue;
      const roll = rng();
      if (roll < 0.35 && bushes.length) {
        addProp(bushes[0], pt.x, pt.y, 0.65 + rng() * 0.3, 19, pt.slope * 0.4);
      } else if (roll < 0.6 && mushrooms.length) {
        addProp(mushrooms[0], pt.x, pt.y, 0.65 + rng() * 0.25, 19, pt.slope * 0.3);
      } else if (flowers.length) {
        addProp(flowers[0], pt.x, pt.y, 0.72 + rng() * 0.25, 19, pt.slope * 0.2, flowers, 1.4 + rng() * 0.8);
      }
    }
  }

  update(dt) {
    for (const anim of this.animators) {
      anim.update(dt);
    }
  }

  paintCrater({ cx, cy, r, steps, radii }) {
    const traceTearPoly = (ctx, scale) => {
      ctx.beginPath();
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const rr = radii[i] * scale;
        const px = cx + Math.cos(a) * rr;
        const py = cy + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };

    const ctx = this.mainCtx;
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    traceTearPoly(ctx, 1.18);
    ctx.fillStyle = 'rgba(64, 40, 24, 0.24)';
    ctx.fill();
    traceTearPoly(ctx, 1.09);
    ctx.fillStyle = this.theme.tornEdge;
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    traceTearPoly(ctx, 1.0);
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.restore();
    this.mainTex.refresh();

    const sCtx = this.shadowCtx;
    sCtx.save();
    sCtx.globalCompositeOperation = 'destination-out';
    traceTearPoly(sCtx, 1.0);
    sCtx.fillStyle = '#000000';
    sCtx.fill();
    sCtx.restore();
    this.shadowTex.refresh();

    for (const d of this.decorations) {
      if (d.destroyed) continue;
      if (Math.hypot(d.x - cx, d.y - cy) < r + 18) {
        d.destroyed = true;
        if (d.sprite) d.sprite.destroy();
      }
    }
  }

  destroy() {
    if (this.shadowSprite) this.shadowSprite.destroy();
    if (this.mainSprite) this.mainSprite.destroy();
    for (const d of this.decorations) {
      if (!d.destroyed && d.sprite) d.sprite.destroy();
    }
    this.decorations = [];
    this.animators = [];
  }
}
