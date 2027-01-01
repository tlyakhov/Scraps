'use strict';

/**
 * Marching Squares Contour & Tile-Grid Terrain Renderer.
 *
 * Owns the real-time terrain tile grid, camera frustum culling, Prismatic Glass WebGL
 * fragment shader display, Marching Squares contour compositing (`redrawFromContours`),
 * and per-biome curved surface ribbon rendering (`drawBiomeSurfaceRibbon`).
 */

import { WATER_Y, RENDER_DEPTH } from '../../game/constants.js';
import { createSeededRng } from '../../game/terrainPhysics.js';
import { graphicsSettings } from '../../game/graphicsSettings.js';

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
export const GLASS_TERRAIN_FRAG = `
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

export const TERRAIN_TILE_CONFIG = Object.freeze({
  TILE_W: 480,
  TILE_H: 320,
  MASK_SCALE: 0.5,
  CRATER_DIRTY_PAD_PX: 36,
  GLASS_BOUNDS_PAD_PX: 72,
});


export function initTileGrid(renderer, W, H) {
  const { TILE_W: tw, TILE_H: th } = TERRAIN_TILE_CONFIG;
  renderer.mainTiles = [];
  renderer.shadowTiles = [];
  const mkTile = (key, x, y, w, h, ox, oy, depth) => {
    if (renderer.scene.textures.exists(key)) renderer.scene.textures.remove(key);
    const tex = renderer.scene.textures.createCanvas(key, w, h);
    const sprite = renderer.scene.add.image(x + ox, y + oy, key).setOrigin(0, 0).setDepth(depth);
    return { key, x, y, w, h, hasSolid: true, tex, ctx: tex.getContext(), sprite };
  };

  let idx = 0;
  for (let y = 0; y < H; y += th) {
    const h = Math.min(th, H - y);
    for (let x = 0; x < W; x += tw) {
      const w = Math.min(tw, W - x);
      renderer.mainTiles.push(mkTile(`${renderer.mainTexKey}_t_${idx}`, x, y, w, h, 0, 0, 20));
      renderer.shadowTiles.push(mkTile(`${renderer.shadowTexKey}_t_${idx}`, x, y, w, h, 8, 10, 18));
      idx++;
    }
  }
}


export function syncTilesFromBackingCanvases(renderer, dirtyRect = null) {
  const hasDirty = !!dirtyRect;
  const dx0 = hasDirty ? dirtyRect.x0 : 0;
  const dy0 = hasDirty ? dirtyRect.y0 : 0;
  const dx1 = hasDirty ? dirtyRect.x1 : renderer.physics.width;
  const dy1 = hasDirty ? dirtyRect.y1 : renderer.physics.height;

  for (let i = 0; i < renderer.mainTiles.length; i++) {
    const mt = renderer.mainTiles[i];
    if (hasDirty && (mt.x + mt.w < dx0 || mt.x > dx1 || mt.y + mt.h < dy0 || mt.y > dy1)) {
      continue;
    }
    // Hide tiles that sit completely in empty air above all solid terrain columns (0 GPU overdraw!)
    const colMinY = renderer.physics.getColumnMinY ? renderer.physics.getColumnMinY(mt.x - 16, mt.x + mt.w + 16) : 0;
    const hasSolid = colMinY <= mt.y + mt.h + 24;
    mt.hasSolid = hasSolid;
    const st = renderer.shadowTiles[i];
    st.hasSolid = hasSolid;

    if (!hasSolid) {
      mt.sprite.setVisible(false);
      st.sprite.setVisible(false);
      continue;
    }

    mt.ctx.clearRect(0, 0, mt.w, mt.h);
    mt.ctx.drawImage(renderer.mainCanvas, mt.x, mt.y, mt.w, mt.h, 0, 0, mt.w, mt.h);
    mt.tex.refresh();
    mt.sprite.setVisible(true);

    st.ctx.clearRect(0, 0, st.w, st.h);
    st.ctx.drawImage(renderer.shadowCanvas, st.x, st.y, st.w, st.h, 0, 0, st.w, st.h);
    st.tex.refresh();
    st.sprite.setVisible(true);
  }
  renderer._updateTileFrustumCulling();
}


export function updateTileFrustumCulling(renderer) {
  // When the zoom-adaptive vector terrain overlay covers the viewport, hide 1x tiles
  // so no blurry low-res edge pixels peek behind the vector contour and zero overdraw occurs!
  if (renderer.hdZoomActive && renderer.hdZoomSprite && renderer.hdZoomSprite.visible) {
    for (let i = 0; i < renderer.mainTiles.length; i++) {
      const mt = renderer.mainTiles[i];
      if (mt.sprite.visible) mt.sprite.setVisible(false);
    }
    return;
  }

  const wv = renderer.scene.cameras?.main?.worldView;
  const hasView = !!(wv && wv.width > 1 && wv.height > 1);
  const vL = hasView ? wv.x - 24 : -Infinity;
  const vR = hasView ? wv.x + wv.width + 24 : Infinity;
  const vT = hasView ? wv.y - 24 : -Infinity;
  const vB = hasView ? wv.y + wv.height + 24 : Infinity;

  for (let i = 0; i < renderer.mainTiles.length; i++) {
    const mt = renderer.mainTiles[i];
    const st = renderer.shadowTiles[i];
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


export function createGlassDisplay(renderer) {
  if (renderer.glassDisplay) {
    renderer.glassDisplay.destroy();
    renderer.glassDisplay = null;
  }
  const gb = renderer.glassBounds || { x0: 0, y0: 0, w: renderer.physics.width, h: renderer.physics.height };
  const isWebGL = renderer.scene.sys?.renderer?.type === Phaser.WEBGL;
  const wantGlassShader = graphicsSettings.getSettings().useGlassShader !== false;
  if (wantGlassShader && isWebGL && typeof renderer.scene.add.shader === 'function') {
    try {
      const resArr = [gb.w, gb.h];
      const offArr = [gb.x0, gb.y0];
      const shader = renderer.scene.add.shader(
        {
          name: 'GlassTerrainShader',
          fragmentSource: GLASS_TERRAIN_FRAG,
          setupUniforms(setUniform) {
            setUniform('uGlassTex', 0);
            setUniform('uTime', renderer.elapsedTime);
            setUniform('uResolution', resArr);
            setUniform('uGlassOffset', offArr);
            setUniform('uTint', renderer.lightingRgb);
          },
        },
        gb.x0,
        gb.y0,
        gb.w,
        gb.h,
        [renderer.glassTexKey]
      );
      shader.setOrigin(0, 0).setDepth(20.2);
      renderer.glassDisplay = shader;
      renderer.glassIsShader = true;
      return;
    } catch (err) {
      console.warn('Glass WebGL shader fallback to translucent canvas:', err);
    }
  }

  renderer.glassDisplay = renderer.scene.add
    .image(gb.x0, gb.y0, renderer.glassTexKey)
    .setOrigin(0, 0)
    .setAlpha(0.62)
    .setDepth(20.2);
  renderer.glassIsShader = false;
}


export function findLedgeAt(renderer, x, y) {
  for (let i = 0; i < renderer.physics.floatingLedges.length; i++) {
    const l = renderer.physics.floatingLedges[i];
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


/**
 * Classifies Marching Squares contour loops intersecting `boundsRect` (or the whole map
 * when null) into contiguous untouched top-surface runs, floating-ledge runs, and crater runs.
 * Shared by both the 1x backing canvas and the zoom-adaptive HD vector terrain overlay.
 */
export function extractVisibleContourRuns(renderer, contours, boundsRect = null) {
  const isOnOutcrop = (x, y) => {
    for (const r of renderer.physics.solidOutcrops) {
      const dx = (x - r.cx) / (r.rx * 1.08);
      const dy = (y - r.cy) / (r.ry * 1.08);
      if (dx * dx + dy * dy < 1.0) return true;
    }
    return false;
  };

  const mainTopRuns = [];
  const ledgeTopRuns = [];
  const craterRuns = [];

  for (const loop of contours) {
    const n = loop.length;
    if (n < 4) continue;

    if (boundsRect) {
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
      if (
        lMaxX < boundsRect.x0 - 32 ||
        lMinX > boundsRect.x1 + 32 ||
        lMaxY < boundsRect.y0 - 32 ||
        lMinY > boundsRect.y1 + 32
      ) {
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

      if (p.y > (renderer.physics.waterY || WATER_Y) + 14) {
        flags[i] = 0;
        continue;
      }
      const initVal = renderer.physics.sampleInitialField(p.x, p.y);
      if (initVal > 5.5) {
        flags[i] = 2;
      } else if (
        ny < -0.34 &&
        Math.abs(initVal) < 7.5 &&
        !isOnOutcrop(p.x, p.y) &&
        !renderer.physics.isPointOnWoodBarrier(p.x, p.y, 8)
      ) {
        flags[i] = 1;
      }
    }

    // Collect contiguous crater runs
    let cStart = -1;
    for (let i = 0; i < n; i++) {
      if (flags[i] !== 2) { cStart = i; break; }
    }
    if (cStart === -1) {
      craterRuns.push(loop.map((p, i) => ({ x: p.x, y: p.y, nx: normals[i].x, ny: normals[i].y })));
    } else {
      let cur = [];
      for (let step = 1; step <= n; step++) {
        const i = (cStart + step) % n;
        if (flags[i] === 2) {
          cur.push({ x: loop[i].x, y: loop[i].y, nx: normals[i].x, ny: normals[i].y });
        } else {
          if (cur.length >= 2) craterRuns.push(cur);
          cur = [];
        }
      }
      if (cur.length >= 2) craterRuns.push(cur);
    }

    // Collect contiguous top-surface runs without chopping at biome seams
    let startTop = -1;
    for (let i = 0; i < n; i++) {
      if (flags[i] !== 1) { startTop = i; break; }
    }
    if (startTop === -1) startTop = 0;
    let curRun = [];
    const pushTopRun = (run) => {
      if (run.length < 2) return;
      const mid = run[Math.floor(run.length * 0.5)];
      const ledge = renderer._findLedgeAt(mid.x, mid.y + 4);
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

  return { mainTopRuns, ledgeTopRuns, craterRuns };
}

/**
 * Renders the 5-layer torn-paper crater scars & biome-specific breakage details on any
 * Canvas2D context (1x backing canvas or HD zoomed vector overlay).
 */
export function paintCraterScars(renderer, ctx, craterRuns) {
  if (!craterRuns || craterRuns.length === 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const run of craterRuns) {
    if (run.length < 2) continue;

    // Layer A: Subtle scorched paper soot smudge radiating softly into terrain
    ctx.beginPath();
    renderer._traceOpenCurve(ctx, run, true);
    ctx.strokeStyle = 'rgba(36, 22, 14, 0.22)';
    ctx.lineWidth = 10.5;
    ctx.stroke();

    // Layer B: Recessed cardboard underside bevel shadow
    ctx.beginPath();
    renderer._traceOpenCurve(ctx, run, true);
    ctx.strokeStyle = 'rgba(48, 28, 16, 0.34)';
    ctx.lineWidth = 5.6;
    ctx.stroke();

    // Layer C: Hand-ripped deckled white-paper core edge
    ctx.beginPath();
    for (let i = 0; i < run.length; i++) {
      const p = run[i];
      const deckle = Math.sin(p.x * 0.43 + p.y * 0.37) * 1.15;
      const dx = p.x + deckle;
      const dy = p.y - deckle * 0.65;
      if (i === 0) ctx.moveTo(dx, dy);
      else ctx.lineTo(dx, dy);
    }
    ctx.strokeStyle = renderer.theme.tornEdge || '#F3E9D6';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Layer D: Crisp warm-cream torn fiber highlight filament
    ctx.beginPath();
    renderer._traceOpenCurve(ctx, run, true);
    ctx.strokeStyle = 'rgba(255, 250, 238, 0.62)';
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Layer E: Deterministic biome-specific breakage details along the torn lip
    for (let i = 2; i < run.length - 2; i += 6) {
      const p = run[i];
      const b = renderer.physics.getBiomeAt ? renderer.physics.getBiomeAt(p.x, p.y + 4) : 'grass';
      const hash = Math.sin(p.x * 12.9898 + p.y * 78.233) * 43758.5453;
      const frac = hash - Math.floor(hash);
      if (b === 'concrete') {
        const ang = (frac - 0.5) * 2.2;
        ctx.strokeStyle = 'rgba(66, 72, 80, 0.72)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + Math.cos(ang) * 7.5, p.y + Math.sin(ang) * 7.5);
        ctx.stroke();
      } else if (b === 'brick') {
        ctx.fillStyle = frac > 0.5 ? '#B65C43' : '#9B4833';
        ctx.fillRect(p.x - 4, p.y - 2.5, 8, 5);
      } else if (b === 'snow_ice') {
        ctx.fillStyle = 'rgba(232, 249, 255, 0.82)';
        ctx.beginPath();
        ctx.moveTo(p.x - 3, p.y);
        ctx.lineTo(p.x + 3, p.y);
        ctx.lineTo(p.x, p.y + 5.5 + frac * 4);
        ctx.closePath();
        ctx.fill();
      } else if (frac > 0.42) {
        ctx.strokeStyle = 'rgba(84, 54, 34, 0.52)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.quadraticCurveTo(p.x + (frac - 0.5) * 8, p.y + 5, p.x + (frac - 0.5) * 10, p.y + 9 + frac * 5);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}


export function redrawFromContours(renderer, dirtyRect = null) {
  const W = renderer.physics.width;
  const H = renderer.physics.height;
  const contours = renderer.physics.extractContours();
  const clipPath = renderer._buildSmoothContourPath(contours);
  renderer._cachedContours = contours;
  renderer._cachedClipPath = clipPath;
  renderer._terrainGeometryVersion = (renderer._terrainGeometryVersion || 0) + 1;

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
  const mCtx = renderer.maskCtx;
  const ms = renderer.maskScale;
  const mx0 = Math.max(0, Math.floor(rx0 * ms) - 1);
  const my0 = Math.max(0, Math.floor(ry0 * ms) - 1);
  const mx1 = Math.min(renderer.maskW, Math.ceil(rx1 * ms) + 1);
  const my1 = Math.min(renderer.maskH, Math.ceil(ry1 * ms) + 1);
  mCtx.save();
  mCtx.beginPath();
  mCtx.rect(mx0, my0, mx1 - mx0, my1 - my0);
  mCtx.clip();
  mCtx.clearRect(mx0, my0, mx1 - mx0, my1 - my0);
  mCtx.scale(ms, ms);
  mCtx.fillStyle = '#FFFFFF';
  mCtx.fill(clipPath, 'nonzero');
  mCtx.restore();
  renderer.maskTex.refresh();

  // 1b. Clipped anti-aliased cast shadow silhouette
  const sCtx = renderer.shadowCtx;
  sCtx.save();
  if (dRect) {
    sCtx.beginPath();
    sCtx.rect(rx0, ry0, rw, rh);
    sCtx.clip();
  }
  sCtx.clearRect(rx0, ry0, rw, rh);
  sCtx.fillStyle = 'rgba(34, 21, 13, 0.28)';
  sCtx.fill(clipPath, 'nonzero');
  if (renderer.glassMaskCanvas) {
    // Smoothly soften opaque cast shadow into a subtle translucent shadow under glass!
    sCtx.globalCompositeOperation = 'destination-out';
    sCtx.globalAlpha = 0.64;
    sCtx.drawImage(renderer.glassMaskCanvas, rx0, ry0, rw, rh, rx0, ry0, rw, rh);
  }
  sCtx.restore();

  // 2. Clipped anti-aliased opaque multi-biome terrain on backing canvas!
  const ctx = renderer.mainCtx;
  ctx.save();
  if (dRect) {
    ctx.beginPath();
    ctx.rect(rx0, ry0, rw, rh);
    ctx.clip();
  }
  ctx.clearRect(rx0, ry0, rw, rh);
  ctx.clip(clipPath, 'nonzero');

  ctx.drawImage(renderer.interiorCanvas, rx0, ry0, rw, rh, rx0, ry0, rw, rh);

  const { mainTopRuns, ledgeTopRuns, craterRuns } = extractVisibleContourRuns(
    renderer,
    contours,
    dRect
  );

  // 3. Multi-layered torn-paper crater scars with biome-specific breakage details
  paintCraterScars(renderer, ctx, craterRuns);

  // 4. Smoothly cross-faded biome top-surface crusts (matching interior S-curve seams pixel-for-pixel!)
  if (mainTopRuns.length > 0) {
    const hasCustomStamps = (renderer.physics.customBiomeStamps?.length || 0) > 0;
    const zones = renderer.opaqueBlendZones;
    if (hasCustomStamps) {
      // Segment each top-surface run by exact custom biome at each point so painted biomes show matching crusts!
      for (const run of mainTopRuns) {
        let segBiome = null;
        let segPts = [];
        const flushSeg = () => {
          if (segPts.length >= 2 && segBiome && segBiome !== 'glass') {
            renderer._drawBiomeSurfaceRibbon(ctx, segPts, segBiome);
          }
        };
        for (const pt of run.pts) {
          const b = renderer.physics.getBiomeAt(pt.x, pt.y + 4);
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
    } else if (zones.length <= 1 || !renderer.ribbonAccumCtx || !renderer.surfaceScratchCtx) {
      const b = zones[0]?.biome || 'grass';
      for (const run of mainTopRuns) {
        renderer._drawBiomeSurfaceRibbon(ctx, run.pts, b);
      }
    } else {
      const aCtx = renderer.ribbonAccumCtx;
      const sCtx = renderer.surfaceScratchCtx;
      const F = renderer.biomeBlendHalfW;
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
              renderer._drawBiomeSurfaceRibbon(aCtx, run.pts, z.biome);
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
              renderer._drawBiomeSurfaceRibbon(sCtx, run.pts, z.biome);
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
          aCtx.drawImage(renderer.surfaceScratchCanvas, ox0, ry0, ow, rh, ox0, ry0, ow, rh);
          aCtx.restore();
        }
      }
      ctx.drawImage(renderer.ribbonAccumCanvas, rx0, ry0, rw, rh, rx0, ry0, rw, rh);
    }
  }

  // Floating ledge surface crusts
  for (const item of ledgeTopRuns) {
    renderer._drawBiomeSurfaceRibbon(ctx, item.pts, item.biome);
  }

  // 5. Smoothly dissolve glass regions out of opaque canvas so background mountains/sky shine through!
  if (renderer.glassMaskCanvas) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(renderer.glassMaskCanvas, rx0, ry0, rw, rh, rx0, ry0, rw, rh);
    ctx.restore();
  }

  ctx.restore();

  // Upload ONLY the 1-4 touched 360x320 terrain & shadow WebGL tiles instead of the entire 2880x1280 map!
  renderer._syncTilesFromBackingCanvases(dRect);

  // 7. Render cropped translucent Prismatic Glass canvas ONLY when dirty rect intersects glass bounds!
  if (renderer.hasGlass && renderer.glassCtx && renderer.glassMaskCanvas && renderer.glassBounds) {
    const gb = renderer.glassBounds;
    const gx0 = Math.max(gb.x0, rx0);
    const gy0 = Math.max(gb.y0, ry0);
    const gx1 = Math.min(gb.x1, rx1);
    const gy1 = Math.min(gb.y1, ry1);

    if (gx1 > gx0 && gy1 > gy0) {
      const gw = gx1 - gx0;
      const gh = gy1 - gy0;
      const lx0 = gx0 - gb.x0;
      const ly0 = gy0 - gb.y0;
      const gCtx = renderer.glassCtx;
      gCtx.save();
      gCtx.beginPath();
      gCtx.rect(lx0, ly0, gw, gh);
      gCtx.clip();
      gCtx.clearRect(lx0, ly0, gw, gh);

      gCtx.translate(-gb.x0, -gb.y0);
      gCtx.clip(clipPath, 'nonzero');
      gCtx.drawImage(renderer.glassBaseCanvas, gx0, gy0, gw, gh, gx0, gy0, gw, gh);

      // Frosted crystalline thickness bevel along glass contours & fractured craters
      gCtx.save();
      gCtx.lineJoin = 'round';
      gCtx.lineCap = 'round';
      gCtx.strokeStyle = 'rgba(230, 252, 255, 0.58)';
      gCtx.lineWidth = 4.6;
      gCtx.stroke(clipPath);

      gCtx.strokeStyle = 'rgba(255, 255, 255, 0.90)';
      gCtx.lineWidth = 1.75;
      gCtx.stroke(clipPath);
      gCtx.restore();

      // Extra fractured crystalline white-cyan rim along freshly blasted craters in glass!
      if (craterRuns.length > 0) {
        gCtx.save();
        gCtx.lineCap = 'round';
        gCtx.lineJoin = 'round';
        for (const run of craterRuns) {
          gCtx.beginPath();
          renderer._traceOpenCurve(gCtx, run, true);
          gCtx.strokeStyle = 'rgba(245, 254, 255, 0.84)';
          gCtx.lineWidth = 3.2;
          gCtx.stroke();
        }
        gCtx.restore();
      }

      // Apply smooth feathered glass mask (horizontal biome crossfades + vertical fade into bedrock!)
      gCtx.globalCompositeOperation = 'destination-in';
      gCtx.drawImage(renderer.glassMaskCanvas, gx0, gy0, gw, gh, gx0, gy0, gw, gh);

      gCtx.restore();
      renderer.glassTex.refresh();
    }
  }
}

/**
 * Renders distinct 2.5D stacked-cardstock surface crusts matching each biome:
 * recessed ambient occlusion strip under overhang + layered biome crust + sunlit top deckle rim.
 */
const BIOME_RIBBON_LAYERS = {
  dirt: [
    [14.5, 2.5, 0.16, 0.4, 'rgba(42, 24, 12, 0.20)'],
    [11, 2.2, 0.16, 0.4, '#C99365'],
    [6, 1.5, 0.2, 1.1, '#DDB086'],
  ],
  shallow_water: [
    [20, 2.6, 0.11, 0, 'rgba(32, 74, 92, 0.34)'],
    [13.5, 2.2, 0.14, 0.5, '#5CA8BF'],
    [8, 1.6, 0.18, 1.2, '#8AD1E3'],
  ],
  snow_ice: [
    [23.5, 4.0, 0.11, 0, 'rgba(44, 78, 108, 0.28)'],
    [17, 3.8, 0.11, 0, '#B8E0F4'],
    [12.5, 3.2, 0.13, 0.5, '#E4F4FC'],
    [7.5, 2.2, 0.15, 1.0, '#FFFFFF'],
  ],
  concrete: [
    [19.5, 0, 0, 0, 'rgba(34, 39, 46, 0.28)'],
    [13.5, 0, 0, 0, '#B9BFC6'],
    [7.5, 0, 0, 0, '#D5DBE0'],
  ],
  brick: [
    [19.5, 0, 0, 0, 'rgba(48, 22, 14, 0.30)'],
    [13, 0, 0, 0, '#C9BEAD'],
    [7, 0, 0, 0, '#E5DDD0'],
  ],
};

export function drawBiomeSurfaceRibbon(renderer, ctx, run, biomeId) {
  if (run.length < 2) return;

  const drawSunlitDeckleRim = (color = 'rgba(255, 252, 244, 0.54)', width = 1.6) => {
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < run.length; i++) {
      const p = run[i];
      const jitter = Math.sin(p.x * 0.29) * 0.55;
      const rx = p.x - p.nx * (1.0 + jitter);
      const ry = p.y - p.ny * (1.0 + jitter);
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  };

  const fillRibbon = (baseDepth, waveAmp, waveFreq, phase, color) => {
    const inner = [];
    for (let i = run.length - 1; i >= 0; i--) {
      const p = run[i];
      const scallop = waveAmp > 0
        ? Math.sin(p.x * waveFreq + phase) * waveAmp + Math.cos(p.x * (waveFreq * 0.38)) * (waveAmp * 0.55)
        : 0;
      const d = Math.max(4, baseDepth + scallop);
      inner.push({ x: p.x - p.nx * d, y: p.y - p.ny * d });
    }
    ctx.beginPath();
    renderer._traceOpenCurve(ctx, run, true);
    ctx.lineTo(inner[0].x, inner[0].y);
    renderer._traceOpenCurve(ctx, inner, false);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };

  ctx.save();
  const layers = BIOME_RIBBON_LAYERS[biomeId];
  if (layers) {
    for (const [d, a, f, ph, col] of layers) fillRibbon(d, a, f, ph, col);
    if (biomeId === 'dirt') {
      for (let i = 2; i < run.length - 2; i += 4) {
        const p = run[i];
        ctx.fillStyle = i % 8 === 0 ? '#7D5132' : '#EED3B6';
        ctx.beginPath();
        ctx.arc(p.x - p.nx * 5, p.y - p.ny * 5, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (biomeId === 'shallow_water') {
      ctx.strokeStyle = 'rgba(248, 253, 255, 0.82)';
      ctx.lineWidth = 1.7;
      ctx.lineCap = 'round';
      for (let i = 2; i < run.length - 3; i += 6) {
        const a = run[i], b = run[i + 2];
        ctx.beginPath();
        ctx.moveTo(a.x - a.nx * 3.5, a.y - a.ny * 3.5);
        ctx.lineTo(b.x - b.nx * 3.5, b.y - b.ny * 3.5);
        ctx.stroke();
      }
    } else if (biomeId === 'snow_ice') {
      ctx.fillStyle = 'rgba(218, 244, 255, 0.85)';
      for (let i = 3; i < run.length - 3; i += 7) {
        const p = run[i], bx = p.x - p.nx * 14, by = p.y - p.ny * 14;
        ctx.beginPath();
        ctx.moveTo(bx - 3.2, by);
        ctx.lineTo(bx + 3.2, by);
        ctx.lineTo(bx, by + 8 + (i % 3) * 4);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      const isBrick = biomeId === 'brick';
      ctx.strokeStyle = isBrick ? 'rgba(116, 84, 64, 0.4)' : 'rgba(72, 78, 86, 0.42)';
      ctx.lineWidth = 1.5;
      const step = isBrick ? 7 : 9, depth = isBrick ? 13 : 13.5;
      for (let i = isBrick ? 3 : 4; i < run.length - 2; i += step) {
        const p = run[i];
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.nx * depth, p.y - p.ny * depth);
        ctx.stroke();
      }
    }
    const rimCol =
      biomeId === 'snow_ice'
        ? 'rgba(255, 255, 255, 0.80)'
        : biomeId === 'shallow_water'
          ? 'rgba(235, 252, 255, 0.65)'
          : 'rgba(255, 250, 238, 0.48)';
    drawSunlitDeckleRim(rimCol, biomeId === 'snow_ice' ? 2.0 : 1.5);
    ctx.restore();
    return;
  }

  // Lush Grass & High Grass (roots + 2.5D stacked scalloped paper grass + sunlit top cut rim)
  const isHigh = biomeId === 'high_grass';
  const depthBoost = isHigh ? 5 : 0;
  ctx.strokeStyle = 'rgba(92, 60, 38, 0.30)';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (let i = 4; i < run.length - 4; i += 10) {
    const p = run[i];
    const h = Math.sin(p.x * 0.17) * 0.5 + 0.5;
    if (h < 0.48) continue;
    const len = 14 + h * 18, sx = p.x - p.nx * 12, sy = p.y - p.ny * 12, sway = Math.sin(p.x * 0.09) * 10;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + sway * 0.6, sy + len * 0.5, sx + sway, sy + len);
    ctx.stroke();
  }
  fillRibbon(19.5 + depthBoost, 3.4, 0.13, 0, 'rgba(34, 20, 12, 0.26)');
  fillRibbon(14.8 + depthBoost, 3.2, 0.13, 0, renderer.theme.tornEdge);
  fillRibbon(13.2 + depthBoost, 3.2, 0.13, 0.2, isHigh ? '#3C6E36' : renderer.theme.grassShade);
  fillRibbon(8.5 + depthBoost * 0.6, 2.4, 0.16, 1.0, isHigh ? '#528A48' : renderer.theme.grassTop);
  drawSunlitDeckleRim('rgba(255, 253, 242, 0.56)', 1.65);
  ctx.restore();
}

/**
 * Spawns biome-matched non-blocking background paper scenery strictly BEHIND
 * the terrain rim (depth 17)! Each biome receives authentic thematic props.
 */
