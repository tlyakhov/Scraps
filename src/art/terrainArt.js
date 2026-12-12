'use strict';

import { WATER_Y, RENDER_DEPTH } from '../game/constants.js';
import { createSeededRng } from '../game/terrainPhysics.js';
import { EDITOR_PROP_KINDS } from '../game/customLevelStore.js';
import { graphicsSettings } from '../game/graphicsSettings.js';
import { getPaperGrainCanvas } from './paperPrimitives.js';
import {
  modularAssets,
  ModularFrameAnimator,
  computeSpriteWorldPoint,
} from './modularAssetLoader.js';

/**
 * Custom Phaser 4 WebGL GLSL Fragment Shader for Translucent Prismatic Glass Terrain!
 *
 * Samples the anti-aliased Marching-Squares glass terrain canvas (`uGlassTex`) and adds:
 *  - True see-through transparency so parallax mountains, sky, clouds, sun/moon & stars shine through
 *  - Real-time animated diagonal specular light sweeps & shimmering aquatic refraction caustics
 *  - Sobel-like edge normal detection along every glass hill, ledge, and dynamically blasted crater
 *    for sparkling Fresnel rim lighting + subtle RGB prismatic chromatic dispersion!
 *  - Day/Night lighting tint adaptation (`uTint`) so glass catches golden sunset & cool moonlight!
 */
const GLASS_TERRAIN_FRAG = `
#pragma phaserTemplate(shaderName)
#pragma phaserTemplate(extensions)
#pragma phaserTemplate(features)
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
#pragma phaserTemplate(fragmentDefine)

varying vec2 outTexCoord;
uniform sampler2D uGlassTex;
uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uGlassOffset;
uniform vec3 uTint;

#pragma phaserTemplate(outVariables)
#pragma phaserTemplate(fragmentHeader)

void main ()
{
    vec2 uv = outTexCoord;
    vec4 base = texture2D(uGlassTex, uv);
    if (base.a < 0.015) {
        gl_FragColor = vec4(0.0);
        return;
    }

    vec2 px = 1.0 / max(uResolution, vec2(1.0));
    vec2 worldPos = uGlassOffset + uv * uResolution;

    // 1. Edge detection from glass alpha silhouette for automatic Fresnel rim & crater shatter glow!
    // Threshold ignores gentle biome/bedrock alpha crossfades while highlighting crisp edges & craters.
    float aL = texture2D(uGlassTex, uv + vec2(-px.x * 3.5, 0.0)).a;
    float aR = texture2D(uGlassTex, uv + vec2( px.x * 3.5, 0.0)).a;
    float aU = texture2D(uGlassTex, uv + vec2(0.0, -px.y * 3.5)).a;
    float aD = texture2D(uGlassTex, uv + vec2(0.0,  px.y * 3.5)).a;
    vec2 grad = vec2(aR - aL, aD - aU);
    float edgeMask = smoothstep(0.16, 0.88, length(grad) * 1.45);

    // 2. Subtle animated prismatic RGB chromatic dispersion near curved glass edges & craters
    vec2 disp = normalize(grad + vec2(0.0001)) * px * 4.0;
    float rCh = texture2D(uGlassTex, uv + disp).r;
    float gCh = base.g;
    float bCh = texture2D(uGlassTex, uv - disp).b;
    vec3 refracted = mix(base.rgb, vec3(rCh, gCh, bCh), 0.55);

    // 3. Subtle, low-opacity diagonal crystal specular glare beams sweeping across the glass
    float diag = (worldPos.x * 0.0105 + worldPos.y * 0.0155) - uTime * 0.34;
    float sweepA = pow(max(0.0, sin(diag)), 10.0) * 0.09;
    float sweepB = pow(max(0.0, sin(diag * 2.1 + 1.9 + sin(worldPos.y * 0.018) * 0.7)), 14.0) * 0.06;

    // 4. Whisper-soft internal caustics
    float c1 = sin(worldPos.x * 0.026 + uTime * 0.55 + sin(worldPos.y * 0.022) * 1.4);
    float c2 = cos(worldPos.y * 0.031 - uTime * 0.45 + cos(worldPos.x * 0.019) * 1.2);
    float caustic = smoothstep(0.58, 1.0, (c1 * c2) * 0.5 + 0.5) * 0.05;

    // 5. Delicate prismatic iridescence along curved glass bevels
    float prismAngle = worldPos.x * 0.016 - worldPos.y * 0.012 + uTime * 0.35;
    vec3 prism = vec3(
        0.55 + 0.45 * sin(prismAngle),
        0.55 + 0.45 * sin(prismAngle + 2.094),
        0.55 + 0.45 * sin(prismAngle + 4.188)
    );

    // Combine translucent glass body + understated specular + subtle Fresnel rim
    vec3 glassCol = mix(vec3(0.58, 0.88, 0.97), refracted, 0.72);
    glassCol += vec3(0.86, 0.97, 1.0) * (sweepA + sweepB + caustic);
    glassCol += prism * (edgeMask * 0.12 + sweepB * 0.08);
    glassCol += vec3(0.96, 0.99, 1.0) * (edgeMask * 0.28);

    // Blend cleanly with day/night ambient tint
    vec3 nightAwareTint = mix(vec3(1.0), uTint, 0.75);
    glassCol *= nightAwareTint;

    // True semi-transparency: clear glass interior (~0.42), delicate Fresnel rims (~0.76)
    float outAlpha = base.a * clamp(0.42 + edgeMask * 0.34 + (sweepA + sweepB) * 0.10 + caustic * 0.05, 0.0, 0.84);

    // Output premultiplied RGBA for Phaser 4 WebGL normal blending!
    gl_FragColor = vec4(glassCol * outAlpha, outAlpha);
}
`;

/**
 * Multi-Biome Smooth Anti-Aliased Paper-Cutout Terrain Renderer powered by 2D Marching Squares!
 *
 * Renders mixed-biome maps seamlessly:
 *  - Distinct biome interiors (cardboard soil, raw clay dirt, frosty alpine ice, rebar concrete,
 *    staggered brick masonry, damp coastal earth, and translucent faceted prismatic glass)
 *  - Distinct curved surface crusts (grass, bare dirt, high grass, shallow water pools,
 *    snow/ice glaze with icicles, chamfered concrete curb, brick coping)
 *  - Dedicated translucent Prismatic Glass layer with real-time WebGL GLSL refraction/shimmer shader!
 *  - Biome-matched modular SVG background scenery props behind the terrain rim (depth 17)
 */
const TERRAIN_TILE_CONFIG = Object.freeze({
  TILE_W: 480,
  TILE_H: 320,
  MASK_SCALE: 0.5,
  CRATER_DIRTY_PAD_PX: 36,
  GLASS_BOUNDS_PAD_PX: 72,
});

export class TerrainArtRenderer {
  constructor(scene, physics, theme) {
    this.scene = scene;
    this.physics = physics;
    this.theme = theme;
    this.shadowTexKey = 'terrain_shadow';
    this.mainTexKey = 'terrain_main';
    this.glassTexKey = 'terrain_glass';
    this.maskTexKey = 'terrain_solid_mask';
    this.shadowSprite = null;
    this.mainSprite = null;
    this.mainTiles = [];
    this.shadowTiles = [];
    this.mainCanvas = null;
    this.shadowCanvas = null;
    this.maskScale = TERRAIN_TILE_CONFIG.MASK_SCALE;
    this.maskW = 0;
    this.maskH = 0;
    this.glassBounds = null;
    this.glassDisplay = null;
    this.glassIsShader = false;
    this.interiorCanvas = null;
    this.glassBaseCanvas = null;
    this.glassMaskCanvas = null;
    this.bedrockMask = null;
    this.ribbonAccumCanvas = null;
    this.ribbonAccumCtx = null;
    this.surfaceScratchCanvas = null;
    this.surfaceScratchCtx = null;
    this.opaqueBlendZones = [];
    this.biomeBlendHalfW = Math.max(22, Math.min(34, Math.round(this.physics.width * 0.011)));
    this.bedrockPhase = createSeededRng(this.physics.seed + 313)() * Math.PI * 2;
    this.decorations = [];
    this.lights = [];
    this.animators = [];
    this.elapsedTime = 0;
    this.lightingRgb = [1, 1, 1];
    this._lastAppliedTintHex = -1;
    this._lastLightsExtinguishedTint = null;
    this._pendingDirtyRect = null;

    this._initCanvases();
  }

  _addSmoothstepStops(grad, fromAlpha, toAlpha) {
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const s = t * t * (3 - 2 * t);
      const a = fromAlpha + (toAlpha - fromAlpha) * s;
      grad.addColorStop(t, `rgba(255, 255, 255, ${a.toFixed(4)})`);
    }
  }

  /**
   * Organic geological bedrock top horizon undulating just above the waterline.
   */
  getBedrockTopY(x) {
    const wy = this.physics.waterY || WATER_Y;
    const bandH = Math.max(42, Math.min(64, Math.round(52 * (this.physics.height / 1280))));
    const p = this.bedrockPhase;
    return (
      wy -
      bandH +
      Math.sin(x * 0.0046 + p) * 18 +
      Math.cos(x * 0.0112 - p * 0.7) * 9 +
      Math.sin(x * 0.023 + p * 1.4) * 4
    );
  }

  /**
   * Pre-bakes a crisp, hard-edged organic silhouette mask for the bedrock layer right above the water.
   */
  _bakeBedrockMask() {
    const W = this.physics.width;
    const H = this.physics.height;
    const wy = this.physics.waterY || WATER_Y;
    const bandH = Math.max(42, Math.min(64, Math.round(52 * (H / 1280))));
    const offsetY = Math.max(0, Math.floor(wy - bandH - 42));
    const h = Math.max(1, H - offsetY);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, this.getBedrockTopY(0) - offsetY);
    const step = 10;
    for (let x = step; x < W; x += step) {
      ctx.lineTo(x, this.getBedrockTopY(x) - offsetY);
    }
    ctx.lineTo(W, this.getBedrockTopY(W) - offsetY);
    ctx.lineTo(W, h);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    return { canvas, offsetY, height: h };
  }

  /**
   * Builds a smooth left-edge feathered alpha mask along the organic biome seam `seamLeftX`
   * covering `[offsetX, offsetX + width]` so adjacent biomes cross-fade cleanly with zero hard lines.
   */
  _bakeLeftSeamMask(seamLeftX, rightEndX, featherL) {
    const W = this.physics.width;
    const H = this.physics.height;
    const seamPad = 56;
    const offsetX = Math.max(0, Math.floor(seamLeftX - seamPad - featherL));
    const endX = Math.min(W, Math.ceil(rightEndX));
    const width = Math.max(1, endX - offsetX);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const rowStep = 6;
    for (let y = 0; y < H; y += rowStep) {
      const rh = Math.min(rowStep, H - y);
      const sx = seamLeftX - this.physics.getBiomeSeamOffset(y + rh * 0.5) - offsetX;
      const x0 = sx - featherL;
      const x1 = sx + featherL;

      if (x1 > 0 && x0 < width) {
        const g = ctx.createLinearGradient(x0, 0, x1, 0);
        this._addSmoothstepStops(g, 0, 1);
        ctx.fillStyle = g;
        const drawX0 = Math.max(0, x0);
        const drawX1 = Math.min(width, x1);
        if (drawX1 > drawX0) ctx.fillRect(drawX0, y, drawX1 - drawX0, rh);
      }
      if (x1 < width) {
        const solidX = Math.max(0, x1 - 0.5);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(solidX, y, width - solidX, rh);
      }
    }

    return { canvas, offsetX, width };
  }

  /**
   * Computes ordered opaque biome zones with shared smooth seams (extending seamlessly beneath
   * any adjacent glass transitions) and pre-bakes their feathered masks once per map.
   */
  _prepareBiomeBlendData() {
    const W = this.physics.width;
    const F = this.biomeBlendHalfW;
    const rawOpaque = this.physics.biomeZones.filter((z) => z.biome !== 'glass');

    if (rawOpaque.length === 0) {
      this.opaqueBlendZones = [
        { biome: 'grass', x0: 0, x1: W, seamLeftX: 0, featherL: 0, leftMask: null },
      ];
      return;
    }

    // Merge consecutive identical opaque biomes and expand across any sandwiched glass regions
    const merged = [];
    for (const z of rawOpaque) {
      const prev = merged[merged.length - 1];
      if (prev && prev.biome === z.biome) {
        prev.x1 = z.x1;
      } else {
        merged.push({ biome: z.biome, x0: z.x0, x1: z.x1 });
      }
    }

    merged[0].x0 = 0;
    merged[merged.length - 1].x1 = W;
    for (let i = 1; i < merged.length; i++) {
      const prev = merged[i - 1];
      const curr = merged[i];
      if (prev.x1 < curr.x0) {
        // Glass zone sat between prev and curr: put the hidden opaque handoff right at glass center!
        const mid = (prev.x1 + curr.x0) * 0.5;
        prev.x1 = mid;
        curr.x0 = mid;
      }
    }

    this.opaqueBlendZones = merged.map((z, idx) => {
      if (idx === 0) {
        return {
          biome: z.biome,
          x0: z.x0,
          x1: z.x1,
          seamLeftX: 0,
          featherL: 0,
          leftMask: null,
        };
      }
      const prev = merged[idx - 1];
      const featherL = Math.max(
        14,
        Math.min(F, (prev.x1 - prev.x0) * 0.42, (z.x1 - z.x0) * 0.42)
      );
      const nextRightPad = idx < merged.length - 1 ? F + 56 : 0;
      const rightEndX = Math.min(W, z.x1 + nextRightPad);
      const leftMask = this._bakeLeftSeamMask(z.x0, rightEndX, featherL);
      return {
        biome: z.biome,
        x0: z.x0,
        x1: z.x1,
        seamLeftX: z.x0,
        featherL,
        leftMask,
      };
    });
  }

  /**
   * Pre-bakes a smooth feathered alpha mask for translucent Prismatic Glass regions:
   *  - Smooth S-curve horizontal crossfade where glass meets neighboring biomes
   *  - Smooth vertical fade into solid rocky Bedrock just above the water
   *  - Crisp inclusion of glass floating ledges & protection of opaque floating ledges
   */
  _bakeGlassMaskCanvas() {
    if (!this.hasGlass) return null;
    const W = this.physics.width;
    const H = this.physics.height;
    const F = this.biomeBlendHalfW;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const zones = this.physics.biomeZones;
    const rowStep = 6;

    for (let zi = 0; zi < zones.length; zi++) {
      const z = zones[zi];
      if (z.biome !== 'glass') continue;

      const leftIsOther = zi > 0 && zones[zi - 1].biome !== 'glass';
      const rightIsOther = zi < zones.length - 1 && zones[zi + 1].biome !== 'glass';
      const featherL = leftIsOther
        ? Math.max(14, Math.min(F, (z.x1 - z.x0) * 0.4, (zones[zi - 1].x1 - zones[zi - 1].x0) * 0.4))
        : 0;
      const featherR = rightIsOther
        ? Math.max(14, Math.min(F, (z.x1 - z.x0) * 0.4, (zones[zi + 1].x1 - zones[zi + 1].x0) * 0.4))
        : 0;

      for (let y = 0; y < H; y += rowStep) {
        const rh = Math.min(rowStep, H - y);
        const off = this.physics.getBiomeSeamOffset(y + rh * 0.5);
        const lx = leftIsOther ? z.x0 - off : 0;
        const rx = rightIsOther ? z.x1 - off : W;

        const solidL = leftIsOther ? lx + featherL : 0;
        const solidR = rightIsOther ? rx - featherR : W;

        if (leftIsOther && featherL > 0) {
          const gL = ctx.createLinearGradient(lx - featherL, 0, lx + featherL, 0);
          this._addSmoothstepStops(gL, 0, 1);
          ctx.fillStyle = gL;
          const dx0 = Math.max(0, lx - featherL);
          const dx1 = Math.min(W, Math.min(solidR, lx + featherL));
          if (dx1 > dx0) ctx.fillRect(dx0, y, dx1 - dx0, rh);
        }

        if (solidR > solidL) {
          ctx.fillStyle = '#FFFFFF';
          const sx0 = Math.max(0, solidL - (leftIsOther ? 0.5 : 0));
          const sx1 = Math.min(W, solidR + (rightIsOther ? 0.5 : 0));
          if (sx1 > sx0) ctx.fillRect(sx0, y, sx1 - sx0, rh);
        }

        if (rightIsOther && featherR > 0) {
          const gR = ctx.createLinearGradient(rx - featherR, 0, rx + featherR, 0);
          this._addSmoothstepStops(gR, 1, 0);
          ctx.fillStyle = gR;
          const dx0 = Math.max(0, Math.max(solidL, rx - featherR));
          const dx1 = Math.min(W, rx + featherR);
          if (dx1 > dx0) ctx.fillRect(dx0, y, dx1 - dx0, rh);
        }
      }
    }

    // Smoothly dissolve glass into solid rocky bedrock just above the waterline!
    if (this.bedrockMask) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(this.bedrockMask.canvas, 0, this.bedrockMask.offsetY);
      ctx.restore();
    }

    // Floating ledges retain crisp per-ledge glass vs opaque identity
    for (const l of this.physics.floatingLedges) {
      const box = this._buildLedgeBoxPath(l);
      ctx.save();
      if (l.biome === 'glass') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#FFFFFF';
        ctx.fill(box);
      } else if (l.biome) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fill(box);
      }
      ctx.restore();
    }

    // Apply player-painted custom biome stamps (glass adds to mask, opaque biomes carve out of glass mask)
    for (const st of this.physics.customBiomeStamps || []) {
      const p = this._buildCustomStampPath(st, 8);
      ctx.save();
      if (st.biome === 'glass') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#FFFFFF';
        ctx.fill(p);
      } else if (st.biome) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fill(p);
      }
      ctx.restore();
    }

    return canvas;
  }

  _buildCustomStampPath(st, pad = 6) {
    const p = new Path2D();
    if (st.shape === 'rect') {
      const hw = st.w * 0.5 + pad;
      const hh = st.h * 0.5 + pad;
      const cos = Math.cos(st.angle || 0);
      const sin = Math.sin(st.angle || 0);
      const pts = [
        [st.x + (-hw * cos - -hh * sin), st.y + (-hw * sin + -hh * cos)],
        [st.x + (hw * cos - -hh * sin), st.y + (hw * sin + -hh * cos)],
        [st.x + (hw * cos - hh * sin), st.y + (hw * sin + hh * cos)],
        [st.x + (-hw * cos - hh * sin), st.y + (-hw * sin + hh * cos)],
      ];
      p.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]);
      p.closePath();
    } else {
      p.arc(st.x, st.y, (st.r || 48) + pad, 0, Math.PI * 2);
    }
    return p;
  }

  /**
   * Builds a smooth curved CLOCKWISE Path2D matching TerrainPhysics's organic biome zone seam!
   * (CW winding matches Path2D.rect() so overlapping zones & ledges always add positively under nonzero fill.)
   */
  _buildBiomeZonePath(zone) {
    const H = this.physics.height;
    const step = 28;
    const p = new Path2D();
    p.moveTo(zone.x0 - this.physics.getBiomeSeamOffset(0), 0);
    p.lineTo(zone.x1 - this.physics.getBiomeSeamOffset(0), 0);
    for (let y = step; y <= H + step; y += step) {
      const cy = Math.min(H, y);
      p.lineTo(zone.x1 - this.physics.getBiomeSeamOffset(cy), cy);
    }
    for (let y = H; y >= 0; y -= step) {
      p.lineTo(zone.x0 - this.physics.getBiomeSeamOffset(y), y);
    }
    p.closePath();
    return p;
  }

  _buildLedgeBoxPath(ledge) {
    const p = new Path2D();
    p.rect(
      ledge.lx - ledge.lw - 14,
      ledge.ly - 26,
      (ledge.lw + 14) * 2,
      ledge.lh + 64
    );
    return p;
  }

  /**
   * Returns a single Path2D covering every `glass` biome zone & `glass` floating ledge, or null.
   */
  _buildGlassMaskPath() {
    if (!this.physics.hasGlassBiome()) return null;
    const path = new Path2D();
    for (const z of this.physics.biomeZones) {
      if (z.biome === 'glass') path.addPath(this._buildBiomeZonePath(z));
    }
    for (const l of this.physics.floatingLedges) {
      if (l.biome === 'glass') path.addPath(this._buildLedgeBoxPath(l));
    }
    return path;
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
    ctx.strokeStyle = 'rgba(244, 236, 221, 0.52)';
    ctx.lineWidth = 2.2;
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
    ctx.lineWidth = 3.2;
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
   * Classic warm paper-cardboard soil texture (used by `grass`, `high_grass`, and fallback)
   * painted in world coordinates so cross-faded strips align seamlessly.
   */
  _paintSoilInterior(ctx, minX, maxX, H) {
    const spanW = maxX - minX;
    if (spanW <= 0) return;

    const soilGrad = ctx.createLinearGradient(0, 320, 0, H);
    soilGrad.addColorStop(0, this.theme.soilBase);
    soilGrad.addColorStop(0.52, this.theme.soilStripe);
    soilGrad.addColorStop(1, this.theme.soilDeep);
    ctx.fillStyle = soilGrad;
    ctx.fillRect(minX, 0, spanW, H);

    ctx.save();
    for (let band = 0; band < 5; band++) {
      const yBase = 560 + band * 135;
      ctx.beginPath();
      ctx.moveTo(minX, H);
      for (let x = Math.floor(minX / 28) * 28; x <= maxX + 28; x += 28) {
        const y = yBase + Math.sin(x * 0.004 + band * 1.7) * 34 + Math.cos(x * 0.011 - band) * 14;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(maxX, H);
      ctx.closePath();
      ctx.fillStyle = band % 2 === 0 ? 'rgba(54, 33, 18, 0.12)' : 'rgba(255, 245, 225, 0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 248, 232, 0.16)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(48, 28, 16, 0.065)';
    ctx.lineWidth = 3;
    const startI = Math.floor((minX - H * 0.35) / 14) * 14;
    const endI = Math.ceil((maxX + H * 0.45) / 14) * 14;
    for (let i = startI; i <= endI; i += 14) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - H * 0.35, H);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Paints specialized biome interior cardstock textures (grass/soil, dirt, shallow_water,
   * snow/ice, concrete, brick) in world coordinates across `[x0, x1]`.
   */
  _paintBiomeInteriorStyle(ctx, biome, clipPath, x0, x1, rng) {
    const H = this.physics.height;
    const minX = Math.max(0, Math.floor(x0));
    const maxX = Math.min(this.physics.width, Math.ceil(x1));
    const spanW = maxX - minX;
    if (spanW <= 0) return;

    ctx.save();
    if (clipPath) ctx.clip(clipPath);

    switch (biome) {
      case 'grass':
      case 'high_grass':
        this._paintSoilInterior(ctx, minX, maxX, H);
        break;

      case 'dirt': {
        const g = ctx.createLinearGradient(0, 260, 0, H);
        g.addColorStop(0, '#B57B4E');
        g.addColorStop(0.55, '#9A633C');
        g.addColorStop(1, '#7D4E2E');
        ctx.fillStyle = g;
        ctx.fillRect(minX, 0, spanW, H);

        for (let b = 0; b < 5; b++) {
          const yb = 420 + b * 145;
          ctx.fillStyle = b % 2 === 0 ? 'rgba(84, 42, 18, 0.14)' : 'rgba(246, 224, 194, 0.08)';
          ctx.beginPath();
          ctx.moveTo(minX, H);
          for (let x = minX; x <= maxX; x += 28) {
            ctx.lineTo(x, yb + Math.sin(x * 0.009 + b) * 22);
          }
          ctx.lineTo(maxX, H);
          ctx.closePath();
          ctx.fill();
        }
        for (let i = 0; i < Math.round(spanW * 0.4); i++) {
          const px = minX + rng() * spanW;
          const py = 220 + rng() * (H - 220);
          ctx.fillStyle = rng() < 0.5 ? 'rgba(65, 36, 18, 0.22)' : 'rgba(235, 206, 174, 0.22)';
          ctx.beginPath();
          ctx.ellipse(px, py, 2 + rng() * 3.5, 1.5 + rng() * 2.2, rng() * 3, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }

      case 'shallow_water': {
        const g = ctx.createLinearGradient(0, 280, 0, H);
        g.addColorStop(0, '#7E725E');
        g.addColorStop(0.45, '#665C4C');
        g.addColorStop(1, '#52493D');
        ctx.fillStyle = g;
        ctx.fillRect(minX, 0, spanW, H);
        ctx.strokeStyle = 'rgba(110, 178, 194, 0.16)';
        ctx.lineWidth = 4;
        for (let x = minX; x < maxX; x += 36) {
          ctx.beginPath();
          ctx.moveTo(x, 220);
          ctx.quadraticCurveTo(x + 14, H * 0.55, x - 8, H);
          ctx.stroke();
        }
        break;
      }

      case 'snow_ice': {
        const g = ctx.createLinearGradient(0, 240, 0, H);
        g.addColorStop(0, '#B9D6E6');
        g.addColorStop(0.35, '#8FB5CA');
        g.addColorStop(0.75, '#7195AD');
        g.addColorStop(1, '#5A7B93');
        ctx.fillStyle = g;
        ctx.fillRect(minX, 0, spanW, H);

        for (let x = minX - 240; x < maxX + 240; x += 72) {
          ctx.beginPath();
          ctx.moveTo(x, 140);
          ctx.lineTo(x + 42, 140);
          ctx.lineTo(x - 160, H);
          ctx.lineTo(x - 200, H);
          ctx.closePath();
          ctx.fillStyle = 'rgba(240, 250, 255, 0.15)';
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
        ctx.lineWidth = 1.6;
        for (let i = 0; i < Math.round(spanW * 0.04); i++) {
          const cx = minX + rng() * spanW;
          const cy = 240 + rng() * (H - 300);
          ctx.beginPath();
          ctx.moveTo(cx - 24, cy - 10);
          ctx.lineTo(cx, cy + 4);
          ctx.lineTo(cx + 22, cy - 14);
          ctx.stroke();
        }
        break;
      }

      case 'concrete': {
        const g = ctx.createLinearGradient(0, 240, 0, H);
        g.addColorStop(0, '#A5ABB2');
        g.addColorStop(0.5, '#8D949C');
        g.addColorStop(1, '#727982');
        ctx.fillStyle = g;
        ctx.fillRect(minX, 0, spanW, H);

        const panelW = 110;
        const panelH = 74;
        ctx.strokeStyle = 'rgba(54, 60, 68, 0.26)';
        ctx.lineWidth = 2;
        for (let y = 160; y < H; y += panelH) {
          ctx.beginPath();
          ctx.moveTo(minX, y);
          ctx.lineTo(maxX, y);
          ctx.stroke();
          const rowShift = Math.floor(y / panelH) % 2 === 0 ? 0 : panelW * 0.5;
          for (let x = Math.floor(minX / panelW) * panelW - panelW + rowShift; x < maxX + panelW; x += panelW) {
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, y + panelH);
            ctx.stroke();
            ctx.fillStyle = 'rgba(48, 54, 62, 0.34)';
            ctx.beginPath();
            ctx.arc(x + 14, y + 14, 2.2, 0, Math.PI * 2);
            ctx.arc(x + panelW - 14, y + 14, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        for (let i = 0; i < Math.round(spanW * 0.45); i++) {
          const px = minX + rng() * spanW;
          const py = 180 + rng() * (H - 180);
          ctx.fillStyle = rng() < 0.5 ? 'rgba(245, 248, 250, 0.16)' : 'rgba(42, 47, 54, 0.16)';
          ctx.fillRect(px, py, 2.2, 2.2);
        }
        break;
      }

      case 'brick': {
        ctx.fillStyle = '#E5D8C5';
        ctx.fillRect(minX, 0, spanW, H);

        const brickW = 46;
        const brickH = 20;
        const mortar = 3;
        const brickTones = ['#BA5C43', '#AD523B', '#C4684D', '#9F4934', '#C06348'];

        for (let row = 0; row * brickH < H; row++) {
          const y = row * brickH;
          const offset = (row % 2) * (brickW * 0.5);
          const startCol = Math.floor((minX - offset) / brickW) - 1;
          const endCol = Math.ceil((maxX - offset) / brickW) + 1;
          for (let col = startCol; col <= endCol; col++) {
            const x = col * brickW + offset;
            const toneIdx = Math.abs((row * 17 + col * 31) % brickTones.length);
            ctx.fillStyle = brickTones[toneIdx];
            ctx.fillRect(x + mortar * 0.5, y + mortar * 0.5, brickW - mortar, brickH - mortar);
            ctx.fillStyle = 'rgba(255, 244, 228, 0.14)';
            ctx.fillRect(x + mortar * 0.5, y + mortar * 0.5, brickW - mortar, 3);
          }
        }
        const shade = ctx.createLinearGradient(0, 320, 0, H);
        shade.addColorStop(0, 'rgba(30, 14, 8, 0.0)');
        shade.addColorStop(1, 'rgba(30, 14, 8, 0.24)');
        ctx.fillStyle = shade;
        ctx.fillRect(minX, 0, spanW, H);
        break;
      }

      default:
        this._paintSoilInterior(ctx, minX, maxX, H);
        break;
    }

    ctx.restore();
  }

  /**
   * Pre-renders the sculpted origami basalt/slate Bedrock layer sitting just above the water
   * and smoothly fading upward into whatever biome pattern lies above it!
   */
  _bakeBedrockCanvas(rng) {
    const W = this.physics.width;
    const H = this.physics.height;
    const wy = this.physics.waterY || WATER_Y;
    const { canvas: maskCanvas, offsetY, height: h } = this.bedrockMask;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    // Theme-harmonized deep volcanic basalt / coastal slate tones
    const isAlpine = this.theme.id === 'alpine' || this.theme.id === 'coastal';
    const isAutumn = this.theme.id === 'autumn';
    const colTop = isAlpine ? '#516072' : isAutumn ? '#5D524E' : '#555863';
    const colMid = isAlpine ? '#3B4858' : isAutumn ? '#453C39' : '#3E414B';
    const colDeep = isAlpine ? '#252F3B' : isAutumn ? '#2E2726' : '#292C34';

    const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
    baseGrad.addColorStop(0, colTop);
    baseGrad.addColorStop(0.55, colMid);
    baseGrad.addColorStop(1, colDeep);
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, W, h);

    // 1. Undulating layered shale/slate strata shelves following the hard bedrock horizon wave!
    ctx.save();
    for (let s = 0; s < 4; s++) {
      const strataDepth = 12 + s * 38;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= W; x += 24) {
        const ridge =
          this.getBedrockTopY(x) -
          offsetY +
          strataDepth +
          Math.sin(x * 0.0075 + s * 1.8 + this.bedrockPhase) * 10 +
          Math.cos(x * 0.019 - s * 1.1) * 4;
        ctx.lineTo(x, ridge);
      }
      ctx.lineTo(W, h);
      ctx.closePath();
      ctx.fillStyle = s % 2 === 0 ? 'rgba(14, 16, 22, 0.22)' : 'rgba(220, 230, 245, 0.06)';
      ctx.fill();
      ctx.strokeStyle = s % 2 === 0 ? 'rgba(232, 240, 252, 0.12)' : 'rgba(16, 18, 26, 0.24)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.restore();

    // 2. Interlocking folded-paper angular basalt rock slabs undulating organically with bedrockTopY(x)!
    ctx.save();
    const rowOffsets = [16, 58, 102, 146];
    for (let r = 0; r < rowOffsets.length; r++) {
      let cx = -30 + (r % 2) * 46;
      const depthAlpha = 1.0;
      while (cx < W + 70) {
        const bw = 62 + rng() * 62;
        const bh = 42 + rng() * 20;
        const midX = cx + bw * 0.5;
        const localHorizon = this.getBedrockTopY(midX) - offsetY;
        const midY = localHorizon + rowOffsets[r] + (rng() - 0.5) * 16;
        if (midY - bh > h + 20) {
          cx += bw - 6;
          continue;
        }
        const tilt = (rng() - 0.5) * 8;
        const pts = [
          [cx + rng() * 10, midY - bh * 0.40 + tilt],
          [midX - bw * 0.12 + rng() * 16, midY - bh * 0.54],
          [cx + bw - rng() * 10, midY - bh * 0.36 - tilt],
          [cx + bw - rng() * 6, midY + bh * 0.36 - tilt * 0.5],
          [midX + bw * 0.08 - rng() * 16, midY + bh * 0.52],
          [cx + rng() * 8, midY + bh * 0.38 + tilt * 0.5],
        ];

        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
        const shadeVar = rng();
        ctx.fillStyle =
          shadeVar < 0.33
            ? `rgba(22, 24, 32, ${(0.22 * depthAlpha).toFixed(3)})`
            : shadeVar < 0.66
              ? `rgba(195, 206, 224, ${(0.08 * depthAlpha).toFixed(3)})`
              : `rgba(60, 66, 78, ${(0.18 * depthAlpha).toFixed(3)})`;
        ctx.fill();

        // Sunlit top-left origami planar facet
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        ctx.lineTo(pts[1][0], pts[1][1]);
        ctx.lineTo(pts[2][0], pts[2][1]);
        ctx.lineTo(midX, midY + 2);
        ctx.closePath();
        ctx.fillStyle = `rgba(232, 240, 252, ${(0.11 * depthAlpha).toFixed(3)})`;
        ctx.fill();

        // Crisp dark geological fissure crack (softer in upper transition zone!)
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
        ctx.strokeStyle = `rgba(12, 14, 20, ${(0.32 * depthAlpha).toFixed(3)})`;
        ctx.lineWidth = 2.0;
        ctx.stroke();

        // Fold ridge crease across rock face
        ctx.beginPath();
        ctx.moveTo(pts[0][0] + 5, midY);
        ctx.lineTo(midX, midY + 2);
        ctx.lineTo(pts[2][0] - 5, midY - 2);
        ctx.strokeStyle = `rgba(240, 246, 255, ${(0.12 * depthAlpha).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        cx += bw - 6;
      }
    }

    // 3. Mineral quartz / obsidian rock speckles
    const speckCount = Math.round(W * 0.42);
    for (let i = 0; i < speckCount; i++) {
      const px = rng() * W;
      const py = rng() * h;
      const isQuartz = rng() < 0.48;
      ctx.fillStyle = isQuartz ? 'rgba(226, 236, 248, 0.24)' : 'rgba(12, 14, 18, 0.30)';
      ctx.beginPath();
      ctx.ellipse(px, py, 1.3 + rng() * 2.4, 1.0 + rng() * 1.6, rng() * 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Damp coastal tide-line darkening right near waterY + subtle mossy/mineral edge
    const waterLocalY = wy - offsetY;
    if (waterLocalY > 0 && waterLocalY < h) {
      const dampG = ctx.createLinearGradient(0, Math.max(0, waterLocalY - 34), 0, Math.min(h, waterLocalY + 26));
      dampG.addColorStop(0, 'rgba(14, 22, 30, 0)');
      dampG.addColorStop(0.55, 'rgba(12, 22, 30, 0.34)');
      dampG.addColorStop(1, 'rgba(10, 18, 26, 0.52)');
      ctx.fillStyle = dampG;
      ctx.fillRect(0, Math.max(0, waterLocalY - 34), W, 62);

      // Subtle mineral sea-foam / coastal moss specks just above the waterline
      for (let i = 0; i < Math.round(W * 0.08); i++) {
        const px = rng() * W;
        const py = waterLocalY - 4 - rng() * 24;
        ctx.fillStyle = isAlpine ? 'rgba(216, 240, 252, 0.26)' : 'rgba(120, 152, 114, 0.24)';
        ctx.beginPath();
        ctx.ellipse(px, py, 3 + rng() * 6, 1.5 + rng() * 2.4, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Apply hard-edged bedrock silhouette mask
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(maskCanvas, 0, 0);
    ctx.restore();

    // Crisp cut-paper geological seam highlight & bevel along the hard top edge of the bedrock
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, this.getBedrockTopY(0) - offsetY + 2.2);
    for (let x = 10; x <= W; x += 10) {
      ctx.lineTo(x, this.getBedrockTopY(x) - offsetY + 2.2);
    }
    ctx.strokeStyle = 'rgba(226, 234, 246, 0.34)';
    ctx.lineWidth = 2.0;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, this.getBedrockTopY(0) - offsetY);
    for (let x = 10; x <= W; x += 10) {
      ctx.lineTo(x, this.getBedrockTopY(x) - offsetY);
    }
    ctx.strokeStyle = 'rgba(16, 18, 26, 0.62)';
    ctx.lineWidth = 2.8;
    ctx.stroke();
    ctx.restore();

    return canvas;
  }

  /**
   * Pre-renders the opaque multi-biome interior texture once per map into an offscreen canvas
   * with silky feathered biome crossfades (no hard lines!) and a smooth Bedrock layer above water.
   */
  _bakeInteriorCanvas() {
    const W = this.physics.width;
    const H = this.physics.height;
    const artRng = createSeededRng(this.physics.seed + 77);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // 1. Progressive left-to-right smooth S-curve crossfade across every opaque biome zone!
    const zones = this.opaqueBlendZones;
    const F = this.biomeBlendHalfW;

    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (i === 0) {
        const rightEnd = zones.length > 1 ? Math.min(W, Math.ceil(z.x1 + F + 58)) : W;
        this._paintBiomeInteriorStyle(ctx, z.biome, null, 0, rightEnd, artRng);
      } else {
        const { canvas: maskCanvas, offsetX, width } = z.leftMask;
        const strip = document.createElement('canvas');
        strip.width = width;
        strip.height = H;
        const sCtx = strip.getContext('2d');

        sCtx.save();
        sCtx.translate(-offsetX, 0);
        this._paintBiomeInteriorStyle(sCtx, z.biome, null, offsetX, offsetX + width, artRng);
        sCtx.restore();

        sCtx.save();
        sCtx.globalCompositeOperation = 'destination-in';
        sCtx.drawImage(maskCanvas, 0, 0);
        sCtx.restore();

        ctx.drawImage(strip, offsetX, 0);
      }
    }

    // 2. Corrugated peek windows, boulders & fossils inside organic earthen biomes (kept above bedrock!)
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

    const tryPlaceInterior = (minX, maxX, minDepthBelowTop, boundRadius, padding = 16, earthyOnly = false, aboveBedrock = true) => {
      const wySurf = this.physics.waterY || WATER_Y;
      const clearR = boundRadius + padding;
      for (let attempt = 0; attempt < 30; attempt++) {
        const cx = minX + artRng() * (maxX - minX);
        const topY = this.physics.findTopGroundY(cx);
        const bedLimit = aboveBedrock ? this.getBedrockTopY(cx) - 18 : wySurf - 12;
        if (topY === null || topY > bedLimit - minDepthBelowTop - boundRadius - 10) continue;
        const minY = topY + minDepthBelowTop + boundRadius;
        const maxY = Math.min(wySurf - boundRadius - 12, bedLimit - boundRadius);
        if (maxY <= minY) continue;
        const cy = minY + artRng() * (maxY - minY);
        const b = this.physics.getBiomeAt(cx, cy);
        if (b === 'glass') continue;
        if (earthyOnly && (b === 'concrete' || b === 'brick')) continue;
        if (!isInsideSolidWithMargin(cx, cy, boundRadius)) continue;
        if (placedInterior.some((p) => Math.hypot(cx - p.x, cy - p.y) < clearR + p.r)) continue;
        placedInterior.push({ x: cx, y: cy, r: clearR });
        return { x: cx, y: cy };
      }
      return null;
    };

    const scaleCount = Math.max(0.7, W / 2880);
    for (let i = 0; i < Math.round(14 * scaleCount); i++) {
      const rx = 30 + artRng() * 30;
      const ry = 18 + artRng() * 18;
      const pt = tryPlaceInterior(180, W - 180, 48, Math.max(rx, ry) * 1.18, 20, true, true);
      if (pt) this._drawCorrugatedPeekWindow(ctx, pt.x, pt.y, rx, ry, artRng);
    }

    const boulderFrames = modularAssets.getFrames('mod_terrain_boulder');
    for (let i = 0; i < Math.round(44 * scaleCount); i++) {
      const isLarge = i < 14;
      const scale = isLarge ? 0.65 + artRng() * 0.45 : 0.28 + artRng() * 0.3;
      const boundR = 30 * scale;
      const pt = tryPlaceInterior(140, W - 140, 34, boundR, 14, true, false);
      if (pt && boulderFrames.length) {
        const key = boulderFrames[Math.floor(artRng() * boulderFrames.length)];
        this._stampModularSvg(ctx, key, pt.x, pt.y, scale, (artRng() - 0.5) * 1.1);
      }
    }

    const fossilFrames = modularAssets.getFrames('mod_terrain_fossil');
    for (let i = 0; i < Math.round(10 * scaleCount); i++) {
      const scale = 0.75 + artRng() * 0.45;
      const pt = tryPlaceInterior(200, W - 200, 85, 19 * scale, 22, true, true);
      if (pt && fossilFrames.length) {
        this._stampModularSvg(ctx, fossilFrames[0], pt.x, pt.y, scale, artRng() * Math.PI * 2);
      }
    }

    // 3. Sculpted Bedrock layer just above the water smoothly fading upward into the biome patterns!
    const bedrockCanvas = this._bakeBedrockCanvas(createSeededRng(this.physics.seed + 515));
    ctx.drawImage(bedrockCanvas, 0, this.bedrockMask.offsetY);

    // 4. Floating island ledges keep their own clean per-ledge biome interior (well above bedrock!)
    for (const l of this.physics.floatingLedges) {
      if (l.biome && l.biome !== 'glass') {
        this._paintBiomeInteriorStyle(
          ctx,
          l.biome,
          this._buildLedgeBoxPath(l),
          l.lx - l.lw - 14,
          l.lx + l.lw + 14,
          artRng
        );
      }
    }

    // 4b. Custom-level painted biome stamps
    for (const st of this.physics.customBiomeStamps || []) {
      if (st.biome && st.biome !== 'glass') {
        const halfSpan = st.shape === 'rect' ? Math.hypot(st.w, st.h) * 0.5 + 12 : (st.r || 48) + 12;
        this._paintBiomeInteriorStyle(
          ctx,
          st.biome,
          this._buildCustomStampPath(st, 8),
          st.x - halfSpan,
          st.x + halfSpan,
          artRng
        );
      }
    }

    this._paintSolidOutcrops(ctx);

    const grainPat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
    if (grainPat) {
      ctx.fillStyle = grainPat;
      ctx.fillRect(0, 0, W, H);
    }

    return canvas;
  }

  /**
   * Pre-renders the faceted translucent crystal-glass interior fed into our WebGL Glass Shader!
   */
  _bakeGlassBaseCanvas() {
    const W = this.physics.width;
    const H = this.physics.height;
    const rng = createSeededRng(this.physics.seed + 909);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 200, 0, H);
    grad.addColorStop(0, '#CCF4FF');
    grad.addColorStop(0.45, '#89D8EE');
    grad.addColorStop(1, '#4EAAC9');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Geometric faceted crystal glass planes
    for (let x = -180; x < W + 240; x += 86) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 48, 0);
      ctx.lineTo(x - 190, H);
      ctx.lineTo(x - 245, H);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(x + 48, 0);
      ctx.lineTo(x + 86, 0);
      ctx.lineTo(x + 260, H);
      ctx.lineTo(x + 220, H);
      ctx.closePath();
      ctx.fillStyle = 'rgba(195, 232, 255, 0.14)';
      ctx.fill();
    }

    // Crisp etched facet hairline cracks & specular stars
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < Math.round((W / 2880) * 65); i++) {
      const cx = rng() * W;
      const cy = 180 + rng() * (H - 220);
      const r = 24 + rng() * 54;
      const a = rng() * Math.PI;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * r, cy - Math.sin(a) * r);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.stroke();
    }

    return canvas;
  }

  _computeGlassBounds(W, H) {
    // Custom levels may paint glass anywhere interactively in the editor
    if (this.physics.customLevel) {
      return { x0: 0, y0: 0, x1: W, y1: H, w: W, h: H };
    }
    const pad = this.biomeBlendHalfW + TERRAIN_TILE_CONFIG.GLASS_BOUNDS_PAD_PX;
    let minX = W;
    let maxX = 0;
    for (const z of this.physics.biomeZones || []) {
      if (z.biome === 'glass') {
        if (z.x0 - pad < minX) minX = z.x0 - pad;
        if (z.x1 + pad > maxX) maxX = z.x1 + pad;
      }
    }
    for (const l of this.physics.floatingLedges || []) {
      if (l.biome === 'glass') {
        if (l.lx - l.lw - pad < minX) minX = l.lx - l.lw - pad;
        if (l.lx + l.lw + pad > maxX) maxX = l.lx + l.lw + pad;
      }
    }
    for (const st of this.physics.customBiomeStamps || []) {
      if (st.biome === 'glass') {
        const span = st.shape === 'rect' ? Math.hypot(st.w, st.h) * 0.5 : st.r || 48;
        if (st.x - span - pad < minX) minX = st.x - span - pad;
        if (st.x + span + pad > maxX) maxX = st.x + span + pad;
      }
    }
    const x0 = Math.max(0, Math.floor(minX));
    const x1 = Math.min(W, Math.ceil(maxX));
    if (x1 <= x0 + 8) {
      return { x0: 0, y0: 0, x1: W, y1: H, w: W, h: H };
    }
    // Also crop vertically above the highest solid terrain in [x0..x1] so empty sky never runs GlassShader!
    const topSolidY = this.physics.getColumnMinY ? this.physics.getColumnMinY(x0, x1) : 0;
    const y0 = Math.max(0, Math.min(H - 64, Math.floor(topSolidY - 32)));
    return { x0, y0, x1, y1: H, w: x1 - x0, h: H - y0 };
  }

  _initTileGrid(W, H) {
    const tw = TERRAIN_TILE_CONFIG.TILE_W;
    const th = TERRAIN_TILE_CONFIG.TILE_H;
    this.mainTiles = [];
    this.shadowTiles = [];

    let idx = 0;
    for (let y = 0; y < H; y += th) {
      const h = Math.min(th, H - y);
      for (let x = 0; x < W; x += tw) {
        const w = Math.min(tw, W - x);
        const mKey = `${this.mainTexKey}_t_${idx}`;
        const sKey = `${this.shadowTexKey}_t_${idx}`;
        if (this.scene.textures.exists(mKey)) this.scene.textures.remove(mKey);
        if (this.scene.textures.exists(sKey)) this.scene.textures.remove(sKey);

        const mTex = this.scene.textures.createCanvas(mKey, w, h);
        const sTex = this.scene.textures.createCanvas(sKey, w, h);
        const mSprite = this.scene.add.image(x, y, mKey).setOrigin(0, 0).setDepth(20);
        const sSprite = this.scene.add.image(x + 8, y + 10, sKey).setOrigin(0, 0).setDepth(18);

        this.mainTiles.push({
          key: mKey,
          x,
          y,
          w,
          h,
          hasSolid: true,
          tex: mTex,
          ctx: mTex.getContext(),
          sprite: mSprite,
        });
        this.shadowTiles.push({
          key: sKey,
          x,
          y,
          w,
          h,
          hasSolid: true,
          tex: sTex,
          ctx: sTex.getContext(),
          sprite: sSprite,
        });
        idx++;
      }
    }
  }

  _syncTilesFromBackingCanvases(dirtyRect = null) {
    const hasDirty = !!dirtyRect;
    const dx0 = hasDirty ? dirtyRect.x0 : 0;
    const dy0 = hasDirty ? dirtyRect.y0 : 0;
    const dx1 = hasDirty ? dirtyRect.x1 : this.physics.width;
    const dy1 = hasDirty ? dirtyRect.y1 : this.physics.height;

    for (let i = 0; i < this.mainTiles.length; i++) {
      const mt = this.mainTiles[i];
      if (hasDirty && (mt.x + mt.w < dx0 || mt.x > dx1 || mt.y + mt.h < dy0 || mt.y > dy1)) {
        continue;
      }
      // Hide tiles that sit completely in empty air above all solid terrain columns (0 GPU overdraw!)
      const colMinY = this.physics.getColumnMinY ? this.physics.getColumnMinY(mt.x - 16, mt.x + mt.w + 16) : 0;
      const hasSolid = colMinY <= mt.y + mt.h + 24;
      mt.hasSolid = hasSolid;
      const st = this.shadowTiles[i];
      st.hasSolid = hasSolid;

      if (!hasSolid) {
        mt.sprite.setVisible(false);
        st.sprite.setVisible(false);
        continue;
      }

      mt.ctx.clearRect(0, 0, mt.w, mt.h);
      mt.ctx.drawImage(this.mainCanvas, mt.x, mt.y, mt.w, mt.h, 0, 0, mt.w, mt.h);
      mt.tex.refresh();
      mt.sprite.setVisible(true);

      st.ctx.clearRect(0, 0, st.w, st.h);
      st.ctx.drawImage(this.shadowCanvas, st.x, st.y, st.w, st.h, 0, 0, st.w, st.h);
      st.tex.refresh();
      st.sprite.setVisible(true);
    }
    this._updateTileFrustumCulling();
  }

  _updateTileFrustumCulling() {
    const wv = this.scene.cameras?.main?.worldView;
    const hasView = !!(wv && wv.width > 1 && wv.height > 1);
    const vL = hasView ? wv.x - 24 : -Infinity;
    const vR = hasView ? wv.x + wv.width + 24 : Infinity;
    const vT = hasView ? wv.y - 24 : -Infinity;
    const vB = hasView ? wv.y + wv.height + 24 : Infinity;

    for (let i = 0; i < this.mainTiles.length; i++) {
      const mt = this.mainTiles[i];
      const st = this.shadowTiles[i];
      const vis =
        mt.hasSolid &&
        mt.x + mt.w >= vL &&
        mt.x <= vR &&
        mt.y + mt.h >= vT &&
        mt.y <= vB;
      if (mt.sprite.visible !== vis) mt.sprite.setVisible(vis);
      if (st.sprite.visible !== vis) st.sprite.setVisible(vis);
    }
  }

  _initCanvases() {
    const W = this.physics.width;
    const H = this.physics.height;

    if (this.scene.textures.exists(this.mainTexKey)) this.scene.textures.remove(this.mainTexKey);
    if (this.scene.textures.exists(this.shadowTexKey)) this.scene.textures.remove(this.shadowTexKey);
    if (this.scene.textures.exists(this.glassTexKey)) this.scene.textures.remove(this.glassTexKey);
    if (this.scene.textures.exists(this.maskTexKey)) this.scene.textures.remove(this.maskTexKey);

    // Offscreen backing canvases for clipped dirty-rect redraws + chunked WebGL tile uploads
    this.mainCanvas = document.createElement('canvas');
    this.mainCanvas.width = W;
    this.mainCanvas.height = H;
    this.mainCtx = this.mainCanvas.getContext('2d');

    this.shadowCanvas = document.createElement('canvas');
    this.shadowCanvas.width = W;
    this.shadowCanvas.height = H;
    this.shadowCtx = this.shadowCanvas.getContext('2d');

    // Half-resolution terrain solid mask for the downscaled WebGL lighting/shadow shader (4x smaller upload!)
    this.maskW = Math.max(64, Math.ceil(W * this.maskScale));
    this.maskH = Math.max(64, Math.ceil(H * this.maskScale));
    this.maskTex = this.scene.textures.createCanvas(this.maskTexKey, this.maskW, this.maskH);
    this.maskCtx = this.maskTex.getContext();

    this._initTileGrid(W, H);

    this.bedrockMask = this._bakeBedrockMask();
    this._prepareBiomeBlendData();

    this.hasGlass = this.physics.hasGlassBiome();
    if (this.hasGlass) {
      this.glassBounds = this._computeGlassBounds(W, H);
      this.glassTex = this.scene.textures.createCanvas(
        this.glassTexKey,
        this.glassBounds.w,
        this.glassBounds.h
      );
      this.glassCtx = this.glassTex.getContext();
      this.glassBaseCanvas = this._bakeGlassBaseCanvas();
      this.glassMaskCanvas = this._bakeGlassMaskCanvas();
    } else {
      this.glassBounds = null;
      this.glassTex = null;
      this.glassCtx = null;
      this.glassBaseCanvas = null;
      this.glassMaskCanvas = null;
    }

    if (this.opaqueBlendZones.length > 1) {
      this.ribbonAccumCanvas = document.createElement('canvas');
      this.ribbonAccumCanvas.width = W;
      this.ribbonAccumCanvas.height = H;
      this.ribbonAccumCtx = this.ribbonAccumCanvas.getContext('2d');

      this.surfaceScratchCanvas = document.createElement('canvas');
      this.surfaceScratchCanvas.width = W;
      this.surfaceScratchCanvas.height = H;
      this.surfaceScratchCtx = this.surfaceScratchCanvas.getContext('2d');
    } else {
      this.ribbonAccumCanvas = null;
      this.ribbonAccumCtx = null;
      this.surfaceScratchCanvas = null;
      this.surfaceScratchCtx = null;
    }

    this.interiorCanvas = this._bakeInteriorCanvas();
    this._redrawFromContours(null);

    if (this.hasGlass) {
      this._createGlassDisplay();
    }

    this._spawnBackgroundSceneryProps(createSeededRng(this.physics.seed + 1337));
    this._spawnLandscapeLights(createSeededRng(this.physics.seed + 4242));
  }

  /**
   * Attaches the live WebGL Transparent Prismatic Glass Shader cropped strictly to the
   * glass biome's world bounding box (with automatic Canvas fallback & Fast-mode toggle).
   */
  _createGlassDisplay() {
    if (this.glassDisplay) {
      this.glassDisplay.destroy();
      this.glassDisplay = null;
    }
    const gb = this.glassBounds || { x0: 0, y0: 0, w: this.physics.width, h: this.physics.height };
    const isWebGL = this.scene.sys?.renderer?.type === Phaser.WEBGL;
    const wantGlassShader = graphicsSettings.getSettings().useGlassShader !== false;
    if (wantGlassShader && isWebGL && typeof this.scene.add.shader === 'function') {
      try {
        const self = this;
        const resArr = [gb.w, gb.h];
        const offArr = [gb.x0, gb.y0];
        const shader = this.scene.add.shader(
          {
            name: 'GlassTerrainShader',
            fragmentSource: GLASS_TERRAIN_FRAG,
            setupUniforms(setUniform) {
              setUniform('uGlassTex', 0);
              setUniform('uTime', self.elapsedTime);
              setUniform('uResolution', resArr);
              setUniform('uGlassOffset', offArr);
              setUniform('uTint', self.lightingRgb);
            },
          },
          gb.x0,
          gb.y0,
          gb.w,
          gb.h,
          [this.glassTexKey]
        );
        shader.setOrigin(0, 0).setDepth(20.2);
        this.glassDisplay = shader;
        this.glassIsShader = true;
        return;
      } catch (err) {
        console.warn('Glass WebGL shader fallback to translucent canvas:', err);
      }
    }

    this.glassDisplay = this.scene.add
      .image(gb.x0, gb.y0, this.glassTexKey)
      .setOrigin(0, 0)
      .setAlpha(0.62)
      .setDepth(20.2);
    this.glassIsShader = false;
  }

  setGlassShaderEnabled(enabled) {
    if (!this.hasGlass) return;
    const want = !!enabled;
    if (want === this.glassIsShader) return;
    this._createGlassDisplay();
  }

  _findLedgeAt(x, y) {
    for (let i = 0; i < this.physics.floatingLedges.length; i++) {
      const l = this.physics.floatingLedges[i];
      if (
        x >= l.lx - l.lw - 14 &&
        x <= l.lx + l.lw + 14 &&
        y >= l.ly - 26 &&
        y <= l.ly + l.lh + 22
      ) {
        return l;
      }
    }
    return null;
  }

  _redrawFromContours(dirtyRect = null) {
    const W = this.physics.width;
    const H = this.physics.height;
    const contours = this.physics.extractContours();
    const clipPath = this._buildSmoothContourPath(contours);

    // Clamp optional dirty rect to valid pixel bounds
    let dRect = null;
    if (dirtyRect) {
      const x0 = Math.max(0, Math.floor(dirtyRect.x0));
      const y0 = Math.max(0, Math.floor(dirtyRect.y0));
      const x1 = Math.min(W, Math.ceil(dirtyRect.x1));
      const y1 = Math.min(H, Math.ceil(dirtyRect.y1));
      if (x1 <= x0 || y1 <= y0) return;
      dRect = { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
    }

    const rx0 = dRect ? dRect.x0 : 0;
    const ry0 = dRect ? dRect.y0 : 0;
    const rx1 = dRect ? dRect.x1 : W;
    const ry1 = dRect ? dRect.y1 : H;
    const rw = rx1 - rx0;
    const rh = ry1 - ry0;

    // 1. Half-resolution unified solid-terrain mask for the downscaled WebGL lighting/shadow shader!
    const mCtx = this.maskCtx;
    const ms = this.maskScale;
    const mx0 = Math.max(0, Math.floor(rx0 * ms) - 1);
    const my0 = Math.max(0, Math.floor(ry0 * ms) - 1);
    const mx1 = Math.min(this.maskW, Math.ceil(rx1 * ms) + 1);
    const my1 = Math.min(this.maskH, Math.ceil(ry1 * ms) + 1);
    mCtx.save();
    mCtx.beginPath();
    mCtx.rect(mx0, my0, mx1 - mx0, my1 - my0);
    mCtx.clip();
    mCtx.clearRect(mx0, my0, mx1 - mx0, my1 - my0);
    mCtx.scale(ms, ms);
    mCtx.fillStyle = '#FFFFFF';
    mCtx.fill(clipPath, 'nonzero');
    mCtx.restore();
    this.maskTex.refresh();

    // 1b. Clipped anti-aliased cast shadow silhouette
    const sCtx = this.shadowCtx;
    sCtx.save();
    if (dRect) {
      sCtx.beginPath();
      sCtx.rect(rx0, ry0, rw, rh);
      sCtx.clip();
    }
    sCtx.clearRect(rx0, ry0, rw, rh);
    sCtx.fillStyle = 'rgba(34, 21, 13, 0.28)';
    sCtx.fill(clipPath, 'nonzero');
    if (this.glassMaskCanvas) {
      // Smoothly soften opaque cast shadow into a subtle translucent shadow under glass!
      sCtx.globalCompositeOperation = 'destination-out';
      sCtx.globalAlpha = 0.64;
      sCtx.drawImage(this.glassMaskCanvas, rx0, ry0, rw, rh, rx0, ry0, rw, rh);
    }
    sCtx.restore();

    // 2. Clipped anti-aliased opaque multi-biome terrain on backing canvas!
    const ctx = this.mainCtx;
    ctx.save();
    if (dRect) {
      ctx.beginPath();
      ctx.rect(rx0, ry0, rw, rh);
      ctx.clip();
    }
    ctx.clearRect(rx0, ry0, rw, rh);
    ctx.clip(clipPath, 'nonzero');

    ctx.drawImage(this.interiorCanvas, rx0, ry0, rw, rh, rx0, ry0, rw, rh);

    const isOnOutcrop = (x, y) => {
      for (const r of this.physics.solidOutcrops) {
        const dx = (x - r.cx) / (r.rx * 1.08);
        const dy = (y - r.cy) / (r.ry * 1.08);
        if (dx * dx + dy * dy < 1.0) return true;
      }
      return false;
    };

    const mainTopRuns = []; // unified contiguous untouched top-surface runs (NOT split at biome seams!)
    const ledgeTopRuns = []; // { biome, pts }
    const craterRuns = [];

    for (const loop of contours) {
      const n = loop.length;
      if (n < 4) continue;

      // Skip contour loops completely outside the dirty rect on incremental crater redraws!
      if (dRect) {
        let lMinX = Infinity;
        let lMaxX = -Infinity;
        let lMinY = Infinity;
        let lMaxY = -Infinity;
        for (let i = 0; i < n; i++) {
          const p = loop[i];
          if (p.x < lMinX) lMinX = p.x;
          if (p.x > lMaxX) lMaxX = p.x;
          if (p.y < lMinY) lMinY = p.y;
          if (p.y > lMaxY) lMaxY = p.y;
        }
        if (lMaxX < rx0 - 32 || lMinX > rx1 + 32 || lMaxY < ry0 - 32 || lMinY > ry1 + 32) {
          continue;
        }
      }

      const flags = new Uint8Array(n); // 0 = cliff, 1 = untouched top surface, 2 = blasted crater
      const normals = new Array(n);

      for (let i = 0; i < n; i++) {
        const prev = loop[(i - 1 + n) % n];
        const next = loop[(i + 1) % n];
        const p = loop[i];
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
          flags[i] = 2;
        } else if (
          ny < -0.34 &&
          Math.abs(initVal) < 7.5 &&
          !isOnOutcrop(p.x, p.y) &&
          !this.physics.isPointOnWoodBarrier(p.x, p.y, 8)
        ) {
          flags[i] = 1;
        }
      }

      // Collect contiguous crater runs
      const collectCraterRuns = () => {
        let startIdx = -1;
        for (let i = 0; i < n; i++) {
          if (flags[i] !== 2) { startIdx = i; break; }
        }
        if (startIdx === -1) {
          craterRuns.push(loop.map((p, i) => ({ x: p.x, y: p.y, nx: normals[i].x, ny: normals[i].y })));
          return;
        }
        let cur = [];
        for (let step = 1; step <= n; step++) {
          const i = (startIdx + step) % n;
          if (flags[i] === 2) {
            cur.push({ x: loop[i].x, y: loop[i].y, nx: normals[i].x, ny: normals[i].y });
          } else {
            if (cur.length >= 2) craterRuns.push(cur);
            cur = [];
          }
        }
        if (cur.length >= 2) craterRuns.push(cur);
      };
      collectCraterRuns();

      // Collect contiguous top-surface runs without hard-chopping them at biome seams!
      let startTop = -1;
      for (let i = 0; i < n; i++) {
        if (flags[i] !== 1) { startTop = i; break; }
      }
      if (startTop === -1) startTop = 0;
      let curRun = [];
      const pushTopRun = (run) => {
        if (run.length < 2) return;
        const mid = run[Math.floor(run.length * 0.5)];
        const ledge = this._findLedgeAt(mid.x, mid.y + 4);
        if (ledge) {
          if (ledge.biome !== 'glass') {
            ledgeTopRuns.push({ biome: ledge.biome || 'grass', pts: run });
          }
        } else {
          let minX = Infinity;
          let maxX = -Infinity;
          for (let k = 0; k < run.length; k++) {
            if (run[k].x < minX) minX = run[k].x;
            if (run[k].x > maxX) maxX = run[k].x;
          }
          mainTopRuns.push({ pts: run, minX, maxX });
        }
      };

      for (let step = 1; step <= n; step++) {
        const i = (startTop + step) % n;
        if (flags[i] === 1) {
          curRun.push({ x: loop[i].x, y: loop[i].y, nx: normals[i].x, ny: normals[i].y });
        } else {
          pushTopRun(curRun);
          curRun = [];
        }
      }
      pushTopRun(curRun);
    }

    // 3. Torn-paper crater edges on opaque biomes
    if (craterRuns.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const run of craterRuns) {
        ctx.beginPath();
        this._traceOpenCurve(ctx, run, true);
        ctx.strokeStyle = 'rgba(56, 34, 18, 0.26)';
        ctx.lineWidth = 7.5;
        ctx.stroke();

        ctx.strokeStyle = this.theme.tornEdge;
        ctx.lineWidth = 3.8;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Smoothly cross-faded biome top-surface crusts (matching interior S-curve seams pixel-for-pixel!)
    if (mainTopRuns.length > 0) {
      const hasCustomStamps = (this.physics.customBiomeStamps?.length || 0) > 0;
      const zones = this.opaqueBlendZones;
      if (hasCustomStamps) {
        // Segment each top-surface run by exact custom biome at each point so painted biomes show matching crusts!
        for (const run of mainTopRuns) {
          let segBiome = null;
          let segPts = [];
          const flushSeg = () => {
            if (segPts.length >= 2 && segBiome && segBiome !== 'glass') {
              this._drawBiomeSurfaceRibbon(ctx, segPts, segBiome);
            }
          };
          for (const pt of run.pts) {
            const b = this.physics.getBiomeAt(pt.x, pt.y + 4);
            if (segBiome !== null && b !== segBiome) {
              segPts.push(pt);
              flushSeg();
              segPts = [pt];
            } else {
              segPts.push(pt);
            }
            segBiome = b;
          }
          flushSeg();
        }
      } else if (zones.length <= 1 || !this.ribbonAccumCtx || !this.surfaceScratchCtx) {
        const b = zones[0]?.biome || 'grass';
        for (const run of mainTopRuns) {
          this._drawBiomeSurfaceRibbon(ctx, run.pts, b);
        }
      } else {
        const aCtx = this.ribbonAccumCtx;
        const sCtx = this.surfaceScratchCtx;
        const F = this.biomeBlendHalfW;
        aCtx.clearRect(rx0, ry0, rw, rh);

        for (let zi = 0; zi < zones.length; zi++) {
          const z = zones[zi];
          if (zi === 0) {
            const rightEnd = Math.min(W, Math.ceil(z.x1 + F + 64));
            if (dRect && rx0 > rightEnd) continue;
            const clipX0 = Math.max(0, rx0);
            const clipX1 = Math.min(rightEnd, rx1);
            if (clipX1 <= clipX0) continue;
            aCtx.save();
            aCtx.beginPath();
            aCtx.rect(clipX0, ry0, clipX1 - clipX0, rh);
            aCtx.clip();
            for (const run of mainTopRuns) {
              if (run.minX <= clipX1 + 24 && run.maxX >= clipX0 - 24) {
                this._drawBiomeSurfaceRibbon(aCtx, run.pts, z.biome);
              }
            }
            aCtx.restore();
          } else {
            const { canvas: maskCanvas, offsetX, width } = z.leftMask;
            const ox0 = Math.max(offsetX, rx0);
            const ox1 = Math.min(offsetX + width, rx1);
            if (ox1 <= ox0) continue;
            const ow = ox1 - ox0;

            sCtx.clearRect(ox0, ry0, ow, rh);
            sCtx.save();
            sCtx.beginPath();
            sCtx.rect(ox0, ry0, ow, rh);
            sCtx.clip();
            for (const run of mainTopRuns) {
              if (run.maxX >= ox0 - 24 && run.minX <= ox1 + 24) {
                this._drawBiomeSurfaceRibbon(sCtx, run.pts, z.biome);
              }
            }
            sCtx.restore();

            // Pre-multiply new biome's surface ribbon by smoothstep t (0 -> 1)
            sCtx.save();
            sCtx.globalCompositeOperation = 'destination-in';
            sCtx.drawImage(maskCanvas, ox0 - offsetX, ry0, ow, rh, ox0, ry0, ow, rh);
            sCtx.restore();

            // Fade out previous biome's surface ribbon by (1 - t) so thicker ribbons never poke under thinner ones!
            aCtx.save();
            aCtx.globalCompositeOperation = 'destination-out';
            aCtx.drawImage(maskCanvas, ox0 - offsetX, ry0, ow, rh, ox0, ry0, ow, rh);
            aCtx.restore();

            // Exact premultiplied crossfade: (1 - t) * PrevRibbon + t * NextRibbon
            aCtx.save();
            aCtx.globalCompositeOperation = 'lighter';
            aCtx.drawImage(this.surfaceScratchCanvas, ox0, ry0, ow, rh, ox0, ry0, ow, rh);
            aCtx.restore();
          }
        }
        ctx.drawImage(this.ribbonAccumCanvas, rx0, ry0, rw, rh, rx0, ry0, rw, rh);
      }
    }

    // Floating ledge surface crusts
    for (const item of ledgeTopRuns) {
      this._drawBiomeSurfaceRibbon(ctx, item.pts, item.biome);
    }

    // 5. Fine anti-aliased torn-white cut-paper perimeter rim (scaled to match Scrap detail!)
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(253, 248, 236, 0.86)';
    ctx.lineWidth = 2.0;
    ctx.stroke(clipPath);
    ctx.restore();

    // 6. Smoothly dissolve glass regions out of opaque canvas so background mountains/sky shine through!
    if (this.glassMaskCanvas) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(this.glassMaskCanvas, rx0, ry0, rw, rh, rx0, ry0, rw, rh);
      ctx.restore();
    }

    ctx.restore();

    // Upload ONLY the 1-4 touched 360x320 terrain & shadow WebGL tiles instead of the entire 2880x1280 map!
    this._syncTilesFromBackingCanvases(dRect);

    // 7. Render cropped translucent Prismatic Glass canvas ONLY when dirty rect intersects glass bounds!
    if (this.hasGlass && this.glassCtx && this.glassMaskCanvas && this.glassBounds) {
      const gb = this.glassBounds;
      const gx0 = Math.max(gb.x0, rx0);
      const gy0 = Math.max(gb.y0, ry0);
      const gx1 = Math.min(gb.x1, rx1);
      const gy1 = Math.min(gb.y1, ry1);

      if (gx1 > gx0 && gy1 > gy0) {
        const gw = gx1 - gx0;
        const gh = gy1 - gy0;
        const lx0 = gx0 - gb.x0;
        const ly0 = gy0 - gb.y0;
        const gCtx = this.glassCtx;
        gCtx.save();
        gCtx.beginPath();
        gCtx.rect(lx0, ly0, gw, gh);
        gCtx.clip();
        gCtx.clearRect(lx0, ly0, gw, gh);

        gCtx.translate(-gb.x0, -gb.y0);
        gCtx.clip(clipPath, 'nonzero');
        gCtx.drawImage(this.glassBaseCanvas, gx0, gy0, gw, gh, gx0, gy0, gw, gh);

        // Frosted crystalline thickness bevel along glass contours & fractured craters
        gCtx.save();
        gCtx.lineJoin = 'round';
        gCtx.lineCap = 'round';
        gCtx.strokeStyle = 'rgba(230, 252, 255, 0.62)';
        gCtx.lineWidth = 6.0;
        gCtx.stroke(clipPath);

        gCtx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        gCtx.lineWidth = 2.0;
        gCtx.stroke(clipPath);
        gCtx.restore();

        // Extra fractured crystalline white-cyan rim along freshly blasted craters in glass!
        if (craterRuns.length > 0) {
          gCtx.save();
          gCtx.lineCap = 'round';
          gCtx.lineJoin = 'round';
          for (const run of craterRuns) {
            gCtx.beginPath();
            this._traceOpenCurve(gCtx, run, true);
            gCtx.strokeStyle = 'rgba(245, 254, 255, 0.86)';
            gCtx.lineWidth = 4.2;
            gCtx.stroke();
          }
          gCtx.restore();
        }

        // Apply smooth feathered glass mask (horizontal biome crossfades + vertical fade into bedrock!)
        gCtx.globalCompositeOperation = 'destination-in';
        gCtx.drawImage(this.glassMaskCanvas, gx0, gy0, gw, gh, gx0, gy0, gw, gh);

        gCtx.restore();
        this.glassTex.refresh();
      }
    }
  }

  /**
   * Renders distinct tactile surface crusts matching each biome!
   */
  _drawBiomeSurfaceRibbon(ctx, run, biomeId) {
    if (run.length < 2) return;

    const buildRibbonPath = (baseDepth, waveAmp, waveFreq, phase) => {
      const inner = [];
      for (let i = run.length - 1; i >= 0; i--) {
        const p = run[i];
        const scallop =
          waveAmp > 0
            ? Math.sin(p.x * waveFreq + phase) * waveAmp +
              Math.cos(p.x * (waveFreq * 0.38)) * (waveAmp * 0.55)
            : 0;
        const d = Math.max(4, baseDepth + scallop);
        inner.push({ x: p.x - p.nx * d, y: p.y - p.ny * d });
      }
      ctx.beginPath();
      this._traceOpenCurve(ctx, run, true);
      ctx.lineTo(inner[0].x, inner[0].y);
      this._traceOpenCurve(ctx, inner, false);
      ctx.closePath();
    };

    switch (biomeId) {
      case 'dirt': {
        ctx.save();
        buildRibbonPath(11, 2.2, 0.16, 0.4);
        ctx.fillStyle = '#C99365';
        ctx.fill();
        buildRibbonPath(6, 1.5, 0.2, 1.1);
        ctx.fillStyle = '#DDB086';
        ctx.fill();
        for (let i = 2; i < run.length - 2; i += 4) {
          const p = run[i];
          ctx.fillStyle = i % 8 === 0 ? '#7D5132' : '#EED3B6';
          ctx.beginPath();
          ctx.arc(p.x - p.nx * 5, p.y - p.ny * 5, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        return;
      }

      case 'shallow_water': {
        ctx.save();
        buildRibbonPath(18, 2.5, 0.11, 0);
        ctx.fillStyle = 'rgba(46, 108, 130, 0.46)';
        ctx.fill();
        buildRibbonPath(13, 2.2, 0.14, 0.5);
        ctx.fillStyle = '#5CA8BF';
        ctx.fill();
        buildRibbonPath(8, 1.6, 0.18, 1.2);
        ctx.fillStyle = '#8AD1E3';
        ctx.fill();
        ctx.strokeStyle = 'rgba(248, 253, 255, 0.82)';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        for (let i = 2; i < run.length - 3; i += 6) {
          const a = run[i];
          const b = run[i + 2];
          ctx.beginPath();
          ctx.moveTo(a.x - a.nx * 3.5, a.y - a.ny * 3.5);
          ctx.lineTo(b.x - b.nx * 3.5, b.y - b.ny * 3.5);
          ctx.stroke();
        }
        ctx.restore();
        return;
      }

      case 'snow_ice': {
        ctx.save();
        buildRibbonPath(22, 4.0, 0.11, 0);
        ctx.fillStyle = 'rgba(54, 96, 128, 0.25)';
        ctx.fill();
        buildRibbonPath(17, 3.8, 0.11, 0);
        ctx.fillStyle = '#B8E0F4';
        ctx.fill();
        buildRibbonPath(12.5, 3.2, 0.13, 0.5);
        ctx.fillStyle = '#E4F4FC';
        ctx.fill();
        buildRibbonPath(7.5, 2.2, 0.15, 1.0);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.fillStyle = 'rgba(218, 244, 255, 0.85)';
        for (let i = 3; i < run.length - 3; i += 7) {
          const p = run[i];
          const bx = p.x - p.nx * 14;
          const by = p.y - p.ny * 14;
          const len = 8 + (i % 3) * 4;
          ctx.beginPath();
          ctx.moveTo(bx - 3.2, by);
          ctx.lineTo(bx + 3.2, by);
          ctx.lineTo(bx, by + len);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
        return;
      }

      case 'concrete': {
        ctx.save();
        buildRibbonPath(17, 0, 0, 0);
        ctx.fillStyle = 'rgba(42, 47, 54, 0.24)';
        ctx.fill();
        buildRibbonPath(13.5, 0, 0, 0);
        ctx.fillStyle = '#B9BFC6';
        ctx.fill();
        buildRibbonPath(7.5, 0, 0, 0);
        ctx.fillStyle = '#D5DBE0';
        ctx.fill();
        ctx.strokeStyle = 'rgba(72, 78, 86, 0.42)';
        ctx.lineWidth = 1.8;
        for (let i = 4; i < run.length - 2; i += 9) {
          const p = run[i];
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.nx * 13.5, p.y - p.ny * 13.5);
          ctx.stroke();
        }
        ctx.restore();
        return;
      }

      case 'brick': {
        ctx.save();
        buildRibbonPath(17, 0, 0, 0);
        ctx.fillStyle = 'rgba(54, 28, 18, 0.26)';
        ctx.fill();
        buildRibbonPath(13, 0, 0, 0);
        ctx.fillStyle = '#C9BEAD';
        ctx.fill();
        buildRibbonPath(7, 0, 0, 0);
        ctx.fillStyle = '#E5DDD0';
        ctx.fill();
        ctx.strokeStyle = 'rgba(116, 84, 64, 0.4)';
        ctx.lineWidth = 1.6;
        for (let i = 3; i < run.length - 2; i += 7) {
          const p = run[i];
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.nx * 13, p.y - p.ny * 13);
          ctx.stroke();
        }
        ctx.restore();
        return;
      }

      default: {
        // Lush Grass & High Grass (rich layered scalloped paper grass + roots)
        const isHigh = biomeId === 'high_grass';
        const topCol = isHigh ? '#528A48' : this.theme.grassTop;
        const shadeCol = isHigh ? '#3C6E36' : this.theme.grassShade;
        const depthBoost = isHigh ? 5 : 0;

        ctx.save();
        ctx.strokeStyle = 'rgba(92, 60, 38, 0.32)';
        ctx.lineWidth = 1.9;
        ctx.lineCap = 'round';
        for (let i = 4; i < run.length - 4; i += 10) {
          const p = run[i];
          const h = Math.sin(p.x * 0.17) * 0.5 + 0.5;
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

        ctx.save();
        buildRibbonPath(17.5 + depthBoost, 3.3, 0.13, 0);
        ctx.fillStyle = 'rgba(40, 24, 14, 0.2)';
        ctx.fill();

        buildRibbonPath(14.4 + depthBoost, 3.2, 0.13, 0);
        ctx.fillStyle = this.theme.tornEdge;
        ctx.fill();

        buildRibbonPath(13 + depthBoost, 3.2, 0.13, 0.2);
        ctx.fillStyle = shadeCol;
        ctx.fill();

        buildRibbonPath(8.5 + depthBoost * 0.6, 2.4, 0.16, 1.0);
        ctx.fillStyle = topCol;
        ctx.fill();
        ctx.restore();
        return;
      }
    }
  }

  /**
   * Spawns biome-matched non-blocking background paper scenery strictly BEHIND
   * the terrain rim (depth 17)! Each biome receives authentic thematic props.
   */
  _spawnBackgroundSceneryProps(rng) {
    const W = this.physics.width;
    const scaleCount = Math.max(0.7, W / 2880);
    const placedXs = [];

    const nearOutcrop = (x) =>
      this.physics.solidOutcrops.some((r) => Math.abs(r.cx - x) < r.rx + 26);

    const pickValidSpot = (minGap = 38) => {
      for (let tries = 0; tries < 28; tries++) {
        const x = Math.floor(150 + rng() * Math.max(200, W - 300));
        if (nearOutcrop(x)) continue;
        if (placedXs.some((px) => Math.abs(px - x) < minGap)) continue;
        const y = this.physics.findTopGroundY(x);
        if (y === null || y > (this.physics.waterY || WATER_Y) - 34) continue;
        const yL = this.physics.findTopGroundY(x - 14);
        const yR = this.physics.findTopGroundY(x + 14);
        if (yL === null || yR === null || Math.abs(yL - yR) > 13) continue;
        placedXs.push(x);
        const biome = this.physics.getBiomeAt(x, y + 4);
        return { x, y, slope: Math.atan2(yR - yL, 28), biome };
      }
      return null;
    };

    const bgTint = this.theme.id === 'alpine' || this.theme.id === 'coastal'
      ? 0xeaf0f5
      : this.theme.id === 'autumn'
        ? 0xf6ede2
        : 0xf2f4ec;

    const addBgProp = (texKey, x, y, scale, rot = 0, frames = null, fps = 0, flipX = false, alpha = 0.88) => {
      if (!texKey) return;
      const sp = this.scene.add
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
        this.animators.push(anim);
      }
      const perchNorm = modularAssets.getTexturePerchPoint(texKey);
      const perchPt = computeSpriteWorldPoint(sp, perchNorm.normX, perchNorm.normY);
      this.decorations.push({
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
    if (this.physics.customLevel) {
      const list = Array.isArray(this.physics.customLevel.props)
        ? this.physics.customLevel.props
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
    };

    // 1. Large landmark biome props (trees, snow pines, streetlamps, brick pillars, glass spires, cattails)
    const largeCount = Math.round(24 * scaleCount);
    for (let i = 0; i < largeCount; i++) {
      const pt = pickValidSpot(58);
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
    const smallCount = Math.round(42 * scaleCount);
    for (let i = 0; i < smallCount; i++) {
      const pt = pickValidSpot(30);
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
  }

  /**
   * Distributes illuminated paper-craft landscape light fixtures (old-timey streetlamps,
   * flickering tiki torches, wooden hanging lanterns, and crystal beacons) randomly yet
   * evenly across the entire terrain & floating ledges so the battlefield stays clearly
   * illuminated at night without Scraps ever emitting light themselves!
   */
  _spawnLandscapeLights(rng) {
    this.lights = [];
    this.lightsExtinguished = false;
    this.lightAnimators = [];
    const W = this.physics.width;
    const wy = this.physics.waterY || WATER_Y;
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
      if (this.lights.length >= 16) return;
      const kind = forcedKind || pickLightKind(biome);
      const frames = lampFrames[kind];
      if (!frames || !frames.length) return;

      const scale = kind === 'streetlamp' ? 0.96 : kind === 'lantern' ? 0.92 : 0.88;
      const flipX = forcedFlip !== null ? !!forcedFlip : rng() < 0.5;
      const sp = this.scene.add
        .image(x, y + 5, frames[0])
        .setOrigin(0.5, 0.95)
        .setScale(scale / 1.5)
        .setFlipX(flipX)
        .setRotation(slope * 0.14)
        .setDepth(RENDER_DEPTH.FOREGROUND_LIGHTS);

      const fps = kind === 'tiki' ? 6.0 + rng() * 2.0 : 2.2 + rng() * 0.8;
      const anim = frames.length > 1 ? new ModularFrameAnimator(sp, frames, fps, true) : null;
      if (anim) this.lightAnimators.push(anim);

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

      this.lights.push({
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
    if (this.physics.customLevel) {
      const list = Array.isArray(this.physics.customLevel.lights)
        ? this.physics.customLevel.lights
        : [];
      for (const lt of list) {
        placeFixtureAt(lt.x, lt.y, 0, 'grass', lt.kind, !!lt.flipX);
      }
      return;
    }

    // WFC-generated maps place the exact light fixtures resolved by Wave Function Collapse!
    if (Array.isArray(this.physics.wfcLights) && this.physics.wfcLights.length > 0) {
      for (const lt of this.physics.wfcLights) {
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
        const y = this.physics.findTopGroundY(x);
        if (y === null || y > wy - 36 || y < 130) continue;
        const yL = this.physics.findTopGroundY(x - 12);
        const yR = this.physics.findTopGroundY(x + 12);
        if (yL === null || yR === null || Math.abs(yL - yR) > 16) continue;
        const biome = this.physics.getBiomeAt(x, y + 4);
        placeFixtureAt(x, y, Math.atan2(yR - yL, 24), biome);
        placed = true;
        break;
      }
      if (!placed) {
        const cx = Math.round(sx0 + sectorW * 0.5);
        const cy = this.physics.findTopGroundY(cx);
        if (cy !== null && cy < wy - 28) {
          placeFixtureAt(cx, cy, 0, this.physics.getBiomeAt(cx, cy + 4));
        }
      }
    }

    // 2. Add a light fixture on each elevated floating ledge not already closely lit!
    for (const ledge of this.physics.floatingLedges) {
      if (this.lights.length >= 16) break;
      const lx = Math.round(ledge.lx + (rng() - 0.5) * ledge.lw * 0.55);
      // Scan specifically around the ledge's height rather than the ground far below
      let ly = null;
      for (let sy = Math.max(80, Math.round(ledge.ly - 26)); sy < Math.round(ledge.ly + 24); sy++) {
        if (this.physics.isSolid(lx, sy)) {
          ly = sy;
          break;
        }
      }
      if (ly === null) continue;
      if (this.lights.some((lt) => Math.hypot(lt.x - lx, lt.y - ly) < 170)) continue;
      const biome = ledge.biome || this.physics.getBiomeAt(lx, ly + 4);
      placeFixtureAt(lx, ly, 0, biome);
    }
  }

  getActiveLights() {
    if (this.lightsExtinguished) return [];
    return this.lights.filter((l) => !l.destroyed);
  }

  setLightsExtinguished(extinguished, emitWisp = false) {
    const next = !!extinguished;
    if (next === this.lightsExtinguished) return;
    this.lightsExtinguished = next;

    const bgLampOffKey = modularAssets.getFrames('mod_terrain_streetlamp_off')[0] || null;
    const bgLampOnKey = modularAssets.getFrames('mod_terrain_streetlamp')[0] || null;

    for (const lt of this.lights) {
      if (lt.destroyed || !lt.sprite) continue;
      if (next) {
        if (lt.offKey) lt.sprite.setTexture(lt.offKey);
        if (emitWisp && lt.kind === 'tiki' && this.scene?.spawnSmokePuff) {
          this.scene.spawnSmokePuff(lt.lightX, lt.lightY, 0.24, 0xdfe4e8);
        }
      } else if (lt.litFrames && lt.litFrames[0]) {
        lt.sprite.setTexture(lt.litFrames[0]);
      }
    }

    if (bgLampOffKey && bgLampOnKey) {
      for (const d of this.decorations) {
        if (d.destroyed || !d.sprite) continue;
        if (d.texKey === bgLampOnKey) {
          d.sprite.setTexture(next ? bgLampOffKey : bgLampOnKey);
        }
      }
    }
  }

  setLightingTint(tintHex, timeOfDayMeta = null) {
    if (timeOfDayMeta && typeof timeOfDayMeta.tone === 'string') {
      const shouldExtinguish = timeOfDayMeta.tone === 'day';
      const hadPrevState = this._hasAppliedTodState;
      this._hasAppliedTodState = true;
      this.setLightsExtinguished(shouldExtinguish, hadPrevState);
    }

    // Dirty-check: skip touching 100+ terrain tiles, props, and lights when quantized tint is unchanged!
    if (
      tintHex === this._lastAppliedTintHex &&
      this.lightsExtinguished === this._lastLightsExtinguishedTint
    ) {
      return;
    }
    this._lastAppliedTintHex = tintHex;
    this._lastLightsExtinguishedTint = this.lightsExtinguished;

    const tr = ((tintHex >> 16) & 0xff) / 255;
    const tg = ((tintHex >> 8) & 0xff) / 255;
    const tb = (tintHex & 0xff) / 255;
    this.lightingRgb[0] = tr;
    this.lightingRgb[1] = tg;
    this.lightingRgb[2] = tb;

    for (let i = 0; i < this.mainTiles.length; i++) {
      this.mainTiles[i].sprite.setTint(tintHex);
    }
    if (this.glassDisplay && !this.glassIsShader && typeof this.glassDisplay.setTint === 'function') {
      this.glassDisplay.setTint(tintHex);
    }

    const baseTint =
      this.theme.id === 'alpine' || this.theme.id === 'coastal'
        ? 0xeaf0f5
        : this.theme.id === 'autumn'
          ? 0xf6ede2
          : 0xf2f4ec;
    const r = Math.round(((baseTint >> 16) & 0xff) * tr);
    const g = Math.round(((baseTint >> 8) & 0xff) * tg);
    const b = Math.round((baseTint & 0xff) * tb);
    const combined = (r << 16) | (g << 8) | b;
    for (let i = 0; i < this.decorations.length; i++) {
      const d = this.decorations[i];
      if (!d.destroyed && d.sprite) {
        d.sprite.setTint(combined);
      }
    }

    // Lit fixtures glow warmly in low light; extinguished daytime fixtures use natural ambient tint!
    const lampTint = this.lightsExtinguished
      ? tintHex
      : (Math.round(255 * (0.72 + 0.28 * tr)) << 16) |
        (Math.round(255 * (0.72 + 0.28 * tg)) << 8) |
        Math.round(255 * (0.72 + 0.28 * tb));
    for (let i = 0; i < this.lights.length; i++) {
      const lt = this.lights[i];
      if (!lt.destroyed && lt.sprite) {
        lt.sprite.setTint(lampTint);
      }
    }
  }

  /**
   * Returns live elevated background scenery spots (trees, signposts, lamps, pillars, fences,
   * bushes, stumps) where foreground-sky paper birds can land, rest, and take off!
   */
  getBirdPerches() {
    const perches = [];
    const perchablePattern =
      /tree_|streetlamp|brick_pillar|signpost|fence|stump|bush|dry_shrub|ice_crystal|glass_prism/;
    for (let i = 0; i < this.decorations.length; i++) {
      const d = this.decorations[i];
      if (d.destroyed || !d.sprite || !d.texKey || !perchablePattern.test(d.texKey)) continue;
      // Only perch if the landing spot above the prop is clear air (not buried under an overhang)
      const px = d.perchX ?? d.x;
      const py = d.perchY ?? d.y - 36;
      if (this.physics.isSolid(px, py - 6)) continue;
      perches.push({
        id: `dec_${i}`,
        x: px,
        y: py,
        depth: d.sprite.depth,
        isLight: false,
        ref: d,
      });
    }
    for (let i = 0; i < this.lights.length; i++) {
      const lt = this.lights[i];
      if (lt.destroyed || !lt.sprite || lt.kind === 'tiki') continue;
      const texKey = lt.litFrames?.[0] || lt.sprite.texture?.key;
      const perchNorm = modularAssets.getTexturePerchPoint(texKey);
      const perchPt = computeSpriteWorldPoint(lt.sprite, perchNorm.normX, perchNorm.normY);
      if (this.physics.isSolid(perchPt.x, perchPt.y - 6)) continue;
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

  update(dt) {
    this.elapsedTime += dt;
    for (let i = 0; i < this.animators.length; i++) {
      this.animators[i].update(dt);
    }
    if (!this.lightsExtinguished && this.lightAnimators) {
      for (let i = 0; i < this.lightAnimators.length; i++) {
        this.lightAnimators[i].update(dt);
      }
    }
    this._updateTileFrustumCulling();
    // Frustum-cull the cropped GlassTerrainShader whenever the glass strip is off-screen
    if (this.glassDisplay && this.glassBounds) {
      const wv = this.scene.cameras?.main?.worldView;
      if (wv && wv.width > 1) {
        const vis =
          this.glassBounds.x1 >= wv.x - 16 &&
          this.glassBounds.x0 <= wv.x + wv.width + 16 &&
          this.glassBounds.y1 >= wv.y - 16 &&
          this.glassBounds.y0 <= wv.y + wv.height + 16;
        if (this.glassDisplay.visible !== vis) {
          this.glassDisplay.setVisible(vis);
        }
      }
    }
  }

  /**
   * Paints a tactile paper-cutout wooden plank barrier directly onto the terrain
   * interior canvas (so craters blast chunks out of it naturally!) and refreshes contours.
   */
  paintWoodenBarrier(barrier) {
    if (!barrier || !this.interiorCanvas) return;
    const { cx, cy, angle, length, thickness } = barrier;
    const ctx = this.interiorCanvas.getContext('2d');
    const pad = 6;
    const hw = length * 0.5 + pad;
    const hh = thickness * 0.5 + pad;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Base warm cedar timber fill
    ctx.fillStyle = '#B87C47';
    ctx.fillRect(-hw, -hh, hw * 2, hh * 2);

    // Upper & lower plank tone split for tactile folded wood-cutout depth
    ctx.fillStyle = '#C78B54';
    ctx.fillRect(-hw, -hh, hw * 2, hh);
    ctx.fillStyle = '#9E6536';
    ctx.fillRect(-hw, 0, hw * 2, hh);

    // Subtle wood-grain striations
    ctx.strokeStyle = 'rgba(72, 42, 18, 0.22)';
    ctx.lineWidth = 1.2;
    for (let gy = -hh + 3; gy < hh; gy += 4.2) {
      ctx.beginPath();
      ctx.moveTo(-hw, gy);
      ctx.bezierCurveTo(-hw * 0.35, gy + 1.2, hw * 0.35, gy - 1.2, hw, gy);
      ctx.stroke();
    }

    // Center plank seam line
    ctx.strokeStyle = 'rgba(64, 38, 18, 0.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-hw, 0);
    ctx.lineTo(hw, 0);
    ctx.stroke();

    // Vertical wooden end & mid cleats + brass paper-brads
    const cleatXs = [-length * 0.34, 0, length * 0.34];
    for (const bx of cleatXs) {
      ctx.fillStyle = '#855129';
      ctx.fillRect(bx - 5.5, -hh, 11, hh * 2);
      ctx.strokeStyle = 'rgba(250, 240, 222, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx - 5, -hh + 1, 10, hh * 2 - 2);

      for (const ny of [-thickness * 0.24, thickness * 0.24]) {
        ctx.fillStyle = '#EBD082';
        ctx.beginPath();
        ctx.arc(bx, ny, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#6A421F';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    ctx.restore();

    // If built overlapping a translucent glass biome, carve the glass mask out so the wood stays opaque!
    if (this.glassMaskCanvas) {
      const gmCtx = this.glassMaskCanvas.getContext('2d');
      gmCtx.save();
      gmCtx.globalCompositeOperation = 'destination-out';
      gmCtx.translate(cx, cy);
      gmCtx.rotate(angle);
      gmCtx.fillStyle = '#FFFFFF';
      gmCtx.fillRect(-hw, -hh, hw * 2, hh * 2);
      gmCtx.restore();
    }

    const span = Math.hypot(hw, hh) + 28;
    this._redrawFromContours({
      x0: cx - span,
      y0: cy - span,
      x1: cx + span,
      y1: cy + span,
    });
  }

  /**
   * Fast incremental visual refresh for live Level Editor brush sculpting.
   */
  applyCustomStrokeVisual(stroke) {
    if (!stroke) return;
    let dirty = null;
    if (stroke.tool === 'rect') {
      const span = Math.hypot(stroke.w || 160, stroke.h || 36) * 0.5 + 36;
      dirty = { x0: stroke.x - span, y0: stroke.y - span, x1: stroke.x + span, y1: stroke.y + span };
    } else {
      const span = (stroke.r || 52) + 36;
      dirty = { x0: stroke.x - span, y0: stroke.y - span, x1: stroke.x + span, y1: stroke.y + span };
    }
    if (stroke.tool !== 'erase' && stroke.biome) {
      const stamp =
        stroke.tool === 'rect'
          ? { shape: 'rect', x: stroke.x, y: stroke.y, w: stroke.w, h: stroke.h, angle: stroke.angle || 0, biome: stroke.biome }
          : { shape: 'circle', x: stroke.x, y: stroke.y, r: stroke.r || 52, biome: stroke.biome };
      const clipPath = this._buildCustomStampPath(stamp, 8);
      if (stroke.biome !== 'glass' && this.interiorCanvas) {
        const ctx = this.interiorCanvas.getContext('2d');
        const halfSpan = stamp.shape === 'rect' ? Math.hypot(stamp.w, stamp.h) * 0.5 + 12 : (stamp.r || 52) + 12;
        this._paintBiomeInteriorStyle(
          ctx,
          stroke.biome,
          clipPath,
          stamp.x - halfSpan,
          stamp.x + halfSpan,
          createSeededRng((Math.round(stamp.x) * 31 + Math.round(stamp.y) * 17) >>> 0)
        );
      }
      if (this.glassMaskCanvas) {
        const gmCtx = this.glassMaskCanvas.getContext('2d');
        gmCtx.save();
        gmCtx.globalCompositeOperation = stroke.biome === 'glass' ? 'source-over' : 'destination-out';
        gmCtx.fillStyle = '#FFFFFF';
        gmCtx.fill(clipPath);
        gmCtx.restore();
      }
    }
    this._redrawFromContours(dirty);
  }

  /**
   * Re-renders the Marching Squares terrain contours & masks from the current `physics.field`.
   */
  refreshContours() {
    this._pendingDirtyRect = null;
    this.physics?.rebuildColumnTopCache?.();
    this._redrawFromContours(null);
  }

  /**
   * Queues a dirty rectangle so multiple craters on the same tick (cluster bombs, shovel scoops)
   * coalesce into ONE fast clipped redraw + minimal tile upload right before rendering!
   */
  queueDirtyRect(x0, y0, x1, y1) {
    if (!this._pendingDirtyRect) {
      this._pendingDirtyRect = { x0, y0, x1, y1 };
    } else {
      const d = this._pendingDirtyRect;
      if (x0 < d.x0) d.x0 = x0;
      if (y0 < d.y0) d.y0 = y0;
      if (x1 > d.x1) d.x1 = x1;
      if (y1 > d.y1) d.y1 = y1;
    }
  }

  flushDirtyRedraw() {
    if (!this._pendingDirtyRect) return false;
    const dirty = this._pendingDirtyRect;
    this._pendingDirtyRect = null;
    this._redrawFromContours(dirty);
    return true;
  }

  paintCrater({ cx, cy, r }) {
    const pad = Math.max(24, r * 1.25 + TERRAIN_TILE_CONFIG.CRATER_DIRTY_PAD_PX);
    this.queueDirtyRect(cx - pad, cy - pad, cx + pad, cy + pad);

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
    for (const lt of this.lights) {
      if (lt.destroyed) continue;
      const inBlast = Math.hypot(lt.x - cx, lt.y - cy) < r + 20;
      const lostGround = !this.physics.isSolid(lt.x, lt.y + 4) && !this.physics.isSolid(lt.x, lt.y + 10);
      if (inBlast || lostGround) {
        lt.destroyed = true;
        if (lt.sprite) {
          this.scene.tweens.add({
            targets: lt.sprite,
            y: lt.sprite.y + 22,
            alpha: 0,
            rotation: lt.sprite.rotation + (Math.random() < 0.5 ? -0.9 : 0.9),
            duration: 280,
            ease: 'Quad.easeIn',
            onComplete: () => lt.sprite.destroy(),
          });
        }
      }
    }
  }

  destroy() {
    this._pendingDirtyRect = null;
    if (this.shadowSprite) this.shadowSprite.destroy();
    if (this.mainSprite) this.mainSprite.destroy();
    for (let i = 0; i < this.mainTiles.length; i++) {
      const mt = this.mainTiles[i];
      mt.sprite?.destroy();
      if (this.scene?.textures?.exists(mt.key)) this.scene.textures.remove(mt.key);
    }
    for (let i = 0; i < this.shadowTiles.length; i++) {
      const st = this.shadowTiles[i];
      st.sprite?.destroy();
      if (this.scene?.textures?.exists(st.key)) this.scene.textures.remove(st.key);
    }
    this.mainTiles = [];
    this.shadowTiles = [];
    this.mainCanvas = null;
    this.shadowCanvas = null;
    if (this.glassDisplay) this.glassDisplay.destroy();
    this.interiorCanvas = null;
    this.glassBaseCanvas = null;
    this.glassMaskCanvas = null;
    this.bedrockMask = null;
    this.ribbonAccumCanvas = null;
    this.ribbonAccumCtx = null;
    this.surfaceScratchCanvas = null;
    this.surfaceScratchCtx = null;
    this.opaqueBlendZones = [];
    for (const d of this.decorations) {
      if (!d.destroyed && d.sprite) d.sprite.destroy();
    }
    for (const lt of this.lights) {
      if (!lt.destroyed && lt.sprite) lt.sprite.destroy();
    }
    this.decorations = [];
    this.lights = [];
    this.animators = [];
    this.lightAnimators = [];
  }
}
