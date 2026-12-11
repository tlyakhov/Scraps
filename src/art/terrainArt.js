import { WATER_Y } from '../game/constants.js';
import { createSeededRng } from '../game/terrainPhysics.js';
import { getPaperGrainCanvas } from './paperPrimitives.js';
import { modularAssets, ModularFrameAnimator } from './modularAssetLoader.js';

/**
 * Paper-cutout terrain visual renderer using our Modular SVG Asset System:
 *
 * Clear visual separation between SOLID DESTRUCTIBLE TERRAIN vs BACKGROUND SCENERY:
 *  - SOLID DESTRUCTIBLE TERRAIN (depth = 20): high-contrast warm cardboard, crisp torn-white
 *    cut-paper perimeter rim around the entire solid silhouette (islands, overhangs, AND
 *    solid destructible rock outcrops!), rich faceted stone & corrugated textures, deep cast shadow.
 *  - NON-BLOCKING BACKGROUND SCENERY (depth = 17, behind terrain rim & Scraps):
 *    varied modular SVG trees (pine, round, birch), bushes, ferns, toadstool clusters,
 *    detailed multi-petal swaying wildflowers (daisy, tulip, cosmos), wooden signposts,
 *    picket fences, sprouted tree stumps, and swaying tall grass — subtly tinted and softened
 *    so they unmistakably read as non-blocking background diorama paper cutouts!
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

  /**
   * Paints solid destructible rock outcrops right onto the foreground terrain canvas
   * with bold faceted stone cardstock so they unmistakably read as solid, destructible cover!
   */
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
        pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.closePath();
      };

      ctx.save();
      trace();
      ctx.fillStyle = pal.base;
      ctx.fill();

      // Clip stone facets inside the solid outcrop polygon
      trace();
      ctx.clip();

      // Sunlit upper-left stone facet
      ctx.beginPath();
      ctx.moveTo(rock.cx - rock.rx * 1.2, rock.cy + rock.ry * 0.2);
      ctx.lineTo(rock.cx - rock.rx * 0.2, rock.cy - rock.ry * 1.2);
      ctx.lineTo(rock.cx + rock.rx * 0.4, rock.cy - rock.ry * 0.4);
      ctx.lineTo(rock.cx - rock.rx * 0.15, rock.cy + rock.ry * 0.25);
      ctx.closePath();
      ctx.fillStyle = pal.hi;
      ctx.fill();

      // Shaded lower-right stone facet
      ctx.beginPath();
      ctx.moveTo(rock.cx + rock.rx * 0.15, rock.cy - rock.ry * 0.5);
      ctx.lineTo(rock.cx + rock.rx * 1.3, rock.cy - rock.ry * 0.1);
      ctx.lineTo(rock.cx + rock.rx * 1.2, rock.cy + rock.ry * 1.2);
      ctx.lineTo(rock.cx - rock.rx * 0.25, rock.cy + rock.ry * 1.2);
      ctx.closePath();
      ctx.fillStyle = pal.shade;
      ctx.fill();

      // Crisp bevel crease line across the stone
      ctx.strokeStyle = 'rgba(255, 250, 238, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rock.cx - rock.rx * 0.5, rock.cy - rock.ry * 0.2);
      ctx.lineTo(rock.cx + rock.rx * 0.15, rock.cy - rock.ry * 0.55);
      ctx.lineTo(rock.cx + rock.rx * 0.6, rock.cy + rock.ry * 0.25);
      ctx.stroke();

      ctx.restore();

      // Crisp dark contact crease where rock meets cardboard ground
      ctx.save();
      trace();
      ctx.strokeStyle = 'rgba(38, 24, 14, 0.28)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }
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

    // Stronger grounded drop shadow for solid playable cardboard terrain (depth 18)
    this.shadowCtx.clearRect(0, 0, W, H);
    this.shadowCtx.save();
    this.shadowCtx.fillStyle = 'rgba(34, 21, 13, 0.30)';
    this.shadowCtx.drawImage(maskCanvas, 0, 0);
    this.shadowCtx.globalCompositeOperation = 'source-in';
    this.shadowCtx.fillRect(0, 0, W, H);
    this.shadowCtx.restore();
    this.shadowTex.refresh();

    const ctx = this.mainCtx;
    ctx.clearRect(0, 0, W, H);

    // Rich tactile cardboard base gradient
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

    // Diagonal craft-cardboard ribbing texture (distinctive to solid destructible terrain!)
    ctx.strokeStyle = 'rgba(48, 28, 16, 0.065)';
    ctx.lineWidth = 3;
    for (let i = -H; i < W + H; i += 14) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - H * 0.35, H);
      ctx.stroke();
    }

    // Non-overlapping placement for interior corrugated windows, boulders, and fossils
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

    // Scalloped paper grass strip & dangling roots (skipping pixels covered by solid stone outcrops!)
    const isInsideOutcrop = (x, y) => {
      for (const r of this.physics.solidOutcrops) {
        const dx = (x - r.cx) / (r.rx * 1.15);
        const dy = (y - r.cy) / (r.ry * 1.15);
        if (dx * dx + dy * dy < 1.0) return true;
      }
      return false;
    };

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
          if (leftAir && rightAir && leftHasGround && rightHasGround && !isInsideOutcrop(x, y)) {
            topEdges.push([x, y]);
          }
        }
      }
    }

    gCtx.save();
    gCtx.strokeStyle = 'rgba(92, 60, 38, 0.36)';
    gCtx.lineWidth = 2;
    gCtx.lineCap = 'round';
    for (let i = 0; i < topEdges.length; i += 60) {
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

    gCtx.fillStyle = 'rgba(40, 24, 14, 0.24)';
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

    ctx.drawImage(grassCanvas, 0, 0);

    // Paint solid destructible rock outcrops right onto the foreground terrain!
    this._paintSolidOutcrops(ctx);

    // Crisp bright torn-white cut-paper perimeter rim around EVERY solid edge
    // (clearly signals "this is solid, blocking, destructible foreground terrain"!)
    ctx.save();
    ctx.fillStyle = 'rgba(253, 248, 236, 0.88)';
    for (let y = 2; y < H - 2; y += 1) {
      const row = y * W;
      for (let x = 2; x < W - 2; x += 2) {
        if (!solid[row + x]) continue;
        const isEdge =
          !solid[(y - 2) * W + x] ||
          !solid[(y + 2) * W + x] ||
          !solid[row + x - 2] ||
          !solid[row + x + 2];
        if (isEdge) {
          ctx.fillRect(x, y, 2, 2);
        }
      }
    }
    ctx.restore();

    // Cardstock paper grain across the solid terrain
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

    this._spawnBackgroundSceneryProps(createSeededRng(this.physics.seed + 1337));
  }

  /**
   * Spawns rich, varied non-blocking background paper scenery strictly BEHIND
   * the crisp white-rimmed solid terrain (depth 17) with subtle atmospheric paper shading
   * so it clearly distinguishes itself from solid blocking terrain & outcrops!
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
        if (y === null || y > WATER_Y - 34) continue;
        const yL = this.physics.findTopGroundY(x - 14);
        const yR = this.physics.findTopGroundY(x + 14);
        if (yL === null || yR === null || Math.abs(yL - yR) > 13) continue;
        placedXs.push(x);
        return { x, y, slope: Math.atan2(yR - yL, 28) };
      }
      return null;
    };

    // Subtle atmospheric background wash tint matched to the map theme sky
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
        .setDepth(17); // Strictly BEHIND solid terrain shadow (18) & solid terrain (20)!

      let anim = null;
      if (frames && frames.length > 1 && fps > 0) {
        anim = new ModularFrameAnimator(sp, frames, fps, true);
        this.animators.push(anim);
      }
      this.decorations.push({ x, y, sprite: sp, anim, destroyed: false });
    };

    // 1. Background paper trees (Pine, Round Canopy, and Birch!)
    const pines = modularAssets.getFrames('mod_terrain_tree_pine');
    const rounds = modularAssets.getFrames('mod_terrain_tree_round');
    const birches = modularAssets.getFrames('mod_terrain_tree_birch');
    for (let i = 0; i < 15; i++) {
      const pt = pickValidSpot(64);
      if (!pt) continue;
      const roll = rng();
      const key =
        roll < 0.4 ? pines[0] : roll < 0.72 ? rounds[0] : birches[0];
      if (!key) continue;
      addBgProp(key, pt.x, pt.y, 0.74 + rng() * 0.34, pt.slope * 0.18, null, 0, rng() < 0.5);
    }

    // 2. Handcrafted props: wooden signposts, picket fences, sprouted stumps!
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

    // 3. Botanical understory: bushes, feathery ferns, toadstool clusters, swaying tall grass,
    //    and 3 detailed multi-petal swaying flower varieties (daisy, tulip, cosmos)!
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
    ctx.fillStyle = 'rgba(64, 40, 24, 0.26)';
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

    // Cleanly remove any background props within blast radius OR whose ground disappeared!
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
    for (const d of this.decorations) {
      if (!d.destroyed && d.sprite) d.sprite.destroy();
    }
    this.decorations = [];
    this.animators = [];
  }
}
