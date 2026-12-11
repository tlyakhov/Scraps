import { WATER_Y } from '../game/constants.js';
import { createSeededRng } from '../game/terrainPhysics.js';
import { getPaperGrainCanvas } from './paperPrimitives.js';

/**
 * Pure procedural paper-cutout terrain visual renderer.
 * Consumes a functional TerrainPhysics instance and paints layered kraft cardboard,
 * non-overlapping boulders/corrugated peek-throughs/fossils, grass strips,
 * surface props, drop shadows, and torn-paper blast craters.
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

    this._renderInitialCanvases();
  }

  _drawInteriorCutoutBoulder(ctx, cx, cy, rx, ry, rot, rng) {
    const sides = 6 + Math.floor(rng() * 3);
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const jitter = 0.78 + rng() * 0.36;
      pts.push([Math.cos(a) * rx * jitter, Math.sin(a) * ry * jitter]);
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);

    ctx.save();
    ctx.shadowColor = 'rgba(38, 24, 14, 0.25)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetX = 2.5;
    ctx.shadowOffsetY = 3.5;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = this.theme.rockBase;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.clip();

    ctx.fillStyle = this.theme.rockLight;
    ctx.beginPath();
    ctx.moveTo(-rx * 1.4, -ry * 1.4);
    ctx.lineTo(rx * 1.2, -ry * 1.2);
    ctx.lineTo(-rx * 0.2, ry * 0.3);
    ctx.lineTo(-rx * 1.4, ry * 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = this.theme.rockDark;
    ctx.beginPath();
    ctx.moveTo(rx * 1.4, ry * 1.4);
    ctx.lineTo(-rx * 0.4, ry * 1.4);
    ctx.lineTo(rx * 0.2, -ry * 0.1);
    ctx.lineTo(rx * 1.4, -ry * 0.3);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 250, 240, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px + 1, py + 1) : ctx.lineTo(px + 1, py + 1)));
    ctx.closePath();
    ctx.stroke();

    ctx.restore();
    ctx.restore();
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

  _drawBuriedAmmonite(ctx, cx, cy, size, rng) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rng() * Math.PI * 2);
    ctx.fillStyle = 'rgba(244, 234, 214, 0.34)';
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(84, 54, 34, 0.32)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let t = 0; t < Math.PI * 4.2; t += 0.25) {
      const r = (t / (Math.PI * 4.2)) * (size * 0.85);
      const px = Math.cos(t) * r;
      const py = Math.sin(t) * r;
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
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

    // 1. Alpha mask canvas from functional solidity bitmap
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

    // 2. Drop shadow layer
    this.shadowCtx.clearRect(0, 0, W, H);
    this.shadowCtx.save();
    this.shadowCtx.fillStyle = 'rgba(40, 26, 18, 0.24)';
    this.shadowCtx.drawImage(maskCanvas, 0, 0);
    this.shadowCtx.globalCompositeOperation = 'source-in';
    this.shadowCtx.fillRect(0, 0, W, H);
    this.shadowCtx.restore();
    this.shadowTex.refresh();

    // 3. Cardboard earth fill & strata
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

    // Strictly non-overlapping placement for interior elements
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

    for (let i = 0; i < 52; i++) {
      const isLarge = i < 18;
      const radX = isLarge ? 20 + artRng() * 20 : 9 + artRng() * 11;
      const radY = radX * (0.62 + artRng() * 0.34);
      const pt = tryPlaceInterior(140, W - 140, 34, Math.max(radX, radY) * 1.15, 14);
      if (pt) this._drawInteriorCutoutBoulder(ctx, pt.x, pt.y, radX, radY, (artRng() - 0.5) * 0.8, artRng);
    }

    for (let i = 0; i < 10; i++) {
      const size = 12 + artRng() * 9;
      const pt = tryPlaceInterior(220, W - 220, 85, size, 22);
      if (pt) this._drawBuriedAmmonite(ctx, pt.x, pt.y, size, artRng);
    }

    for (let i = 0; i < 1100; i++) {
      const fx = artRng() * W;
      const fy = 280 + artRng() * (H - 280);
      ctx.fillStyle = artRng() > 0.5 ? 'rgba(252, 244, 228, 0.12)' : 'rgba(45, 26, 14, 0.11)';
      ctx.fillRect(fx, fy, 2 + artRng() * 4, 1.5 + artRng() * 2.5);
    }
    ctx.restore();

    // Scalloped paper grass strip & roots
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

    this._spawnSurfaceDecor(createSeededRng(this.physics.seed + 1337));
  }

  _spawnSurfaceDecor(rng) {
    const W = this.physics.width;
    const placedXs = [];
    const pickValidSpot = () => {
      for (let tries = 0; tries < 25; tries++) {
        const x = Math.floor(170 + rng() * (W - 340));
        if (placedXs.some((px) => Math.abs(px - x) < 42)) continue;
        const y = this.physics.findTopGroundY(x);
        if (y === null || y > WATER_Y - 30) continue;
        const yL = this.physics.findTopGroundY(x - 12);
        const yR = this.physics.findTopGroundY(x + 12);
        if (yL === null || yR === null || Math.abs(yL - yR) > 12) continue;
        placedXs.push(x);
        return { x, y };
      }
      return null;
    };

    const hexToInt = (hex) => Phaser.Display.Color.HexStringToColor(hex).color;
    const cRockBase = hexToInt(this.theme.rockBase);
    const cRockLight = hexToInt(this.theme.rockLight);
    const cRockDark = hexToInt(this.theme.rockDark);
    const cGrassTop = hexToInt(this.theme.grassTop);
    const cGrassShade = hexToInt(this.theme.grassShade);

    for (let i = 0; i < 14; i++) {
      const pt = pickValidSpot();
      if (!pt) continue;
      const { x, y } = pt;
      const g = this.scene.add.graphics().setDepth(21);
      const bw = 20 + rng() * 18;
      const bh = 14 + rng() * 14;
      g.fillStyle(0x2b1c12, 0.2);
      g.fillPoints(
        [
          { x: x - bw * 0.5 + 3, y: y + 3 },
          { x: x - bw * 0.38 + 3, y: y - bh * 0.72 + 3 },
          { x: x + bw * 0.08 + 3, y: y - bh + 3 },
          { x: x + bw * 0.48 + 3, y: y - bh * 0.52 + 3 },
          { x: x + bw * 0.55 + 3, y: y + 3 },
        ],
        true
      );
      g.fillStyle(cRockBase, 1);
      g.fillPoints(
        [
          { x: x - bw * 0.5, y: y + 2 },
          { x: x - bw * 0.38, y: y - bh * 0.72 },
          { x: x + bw * 0.08, y: y - bh },
          { x: x + bw * 0.48, y: y - bh * 0.52 },
          { x: x + bw * 0.55, y: y + 2 },
        ],
        true
      );
      g.fillStyle(cRockLight, 1);
      g.fillPoints(
        [
          { x: x - bw * 0.5, y: y + 2 },
          { x: x - bw * 0.38, y: y - bh * 0.72 },
          { x: x + bw * 0.08, y: y - bh },
          { x: x - bw * 0.04, y: y - bh * 0.25 },
        ],
        true
      );
      g.fillStyle(cRockDark, 0.8);
      g.fillPoints(
        [
          { x: x + bw * 0.08, y: y - bh },
          { x: x + bw * 0.48, y: y - bh * 0.52 },
          { x: x + bw * 0.55, y: y + 2 },
          { x: x + bw * 0.02, y: y + 2 },
        ],
        true
      );
      const side = rng() > 0.5 ? 1 : -1;
      const sx = x + side * (bw * 0.52);
      const sw = 9 + rng() * 6;
      const sh = 7 + rng() * 5;
      g.fillStyle(cRockLight, 1);
      g.fillPoints(
        [
          { x: sx - sw * 0.5, y: y + 2 },
          { x: sx - sw * 0.2, y: y - sh },
          { x: sx + sw * 0.45, y: y - sh * 0.45 },
          { x: sx + sw * 0.5, y: y + 2 },
        ],
        true
      );
      this.decorations.push({ x, y, gfx: g, destroyed: false });
    }

    for (let i = 0; i < 12; i++) {
      const pt = pickValidSpot();
      if (!pt) continue;
      const { x, y } = pt;
      const g = this.scene.add.graphics().setDepth(19);
      if (i % 3 === 0) {
        const trunkH = 22 + rng() * 14;
        const crownR = 16 + rng() * 10;
        g.fillStyle(0x2e1e14, 0.18);
        g.fillCircle(x + 3, y - trunkH - crownR * 0.5 + 3, crownR);
        g.fillStyle(0x7c5338, 1);
        g.fillRect(x - 3.5, y - trunkH, 7, trunkH + 2);
        g.fillStyle(cGrassShade, 1);
        g.fillCircle(x + 5, y - trunkH - crownR * 0.4, crownR * 0.82);
        g.fillStyle(cGrassTop, 1);
        g.fillCircle(x - 3, y - trunkH - crownR * 0.58, crownR * 0.92);
      } else {
        const h = 42 + rng() * 28;
        const w = 24 + rng() * 14;
        g.fillStyle(0x2e1e14, 0.18);
        g.fillTriangle(x + 3, y - h + 3, x - w / 2 + 3, y - 7, x + w / 2 + 3, y - 7);
        g.fillStyle(0x7c5338, 1);
        g.fillRect(x - 3, y - 14, 6, 15);
        g.fillStyle(cGrassTop, 1);
        g.fillTriangle(x, y - h, x - w / 2, y - 10, x, y - 10);
        g.fillStyle(cGrassShade, 1);
        g.fillTriangle(x, y - h, x + w / 2, y - 10, x, y - 10);
      }
      this.decorations.push({ x, y, gfx: g, destroyed: false });
    }

    for (let i = 0; i < 26; i++) {
      const pt = pickValidSpot();
      if (!pt) continue;
      const { x, y } = pt;
      const g = this.scene.add.graphics().setDepth(19);
      const roll = rng();
      if (roll < 0.35) {
        const r = 8 + rng() * 6;
        g.fillStyle(0x2e1e14, 0.16);
        g.fillCircle(x + 2, y - r * 0.5 + 2, r);
        g.fillStyle(cGrassShade, 1);
        g.fillCircle(x + r * 0.55, y - r * 0.45, r * 0.78);
        g.fillStyle(cGrassTop, 1);
        g.fillCircle(x - r * 0.25, y - r * 0.62, r * 0.95);
        g.fillStyle(hexToInt(this.theme.flowerColors[0]), 1);
        g.fillCircle(x - 3, y - r * 0.7, 2);
        g.fillCircle(x + 4, y - r * 0.45, 2);
      } else if (roll < 0.6) {
        const sh = 10 + rng() * 6;
        g.fillStyle(0xf5ecdc, 1);
        g.fillRoundedRect(x - 2.5, y - sh, 5, sh + 1, 2);
        g.fillStyle(0xd65a47, 1);
        g.fillEllipse(x, y - sh, 14, 9);
        g.fillStyle(0xfaf4e6, 1);
        g.fillCircle(x - 3, y - sh - 1, 1.6);
        g.fillCircle(x + 2.5, y - sh + 0.5, 1.4);
      } else {
        const fcHex = this.theme.flowerColors[Math.floor(rng() * this.theme.flowerColors.length)];
        const stemH = 10 + rng() * 9;
        g.fillStyle(0x5b894d, 1);
        g.fillRect(x - 1, y - stemH, 2, stemH + 1);
        g.fillStyle(hexToInt(fcHex), 1);
        g.fillCircle(x, y - stemH - 2, 4.5);
        g.fillStyle(0xf8e7a8, 1);
        g.fillCircle(x, y - stemH - 2, 1.7);
      }
      this.decorations.push({ x, y, gfx: g, destroyed: false });
    }
  }

  /**
   * Paints a torn-paper pulp rim & cuts out the crater polygon returned by TerrainPhysics.
   */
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
        d.gfx.destroy();
      }
    }
  }

  destroy() {
    if (this.shadowSprite) this.shadowSprite.destroy();
    if (this.mainSprite) this.mainSprite.destroy();
    for (const d of this.decorations) {
      if (!d.destroyed && d.gfx) d.gfx.destroy();
    }
    this.decorations = [];
  }
}
