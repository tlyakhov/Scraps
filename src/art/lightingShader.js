'use strict';

/**
 * Shader-Based Landscape Lighting & Cast Shadow System for Scraps (Phaser 4 WebGL).
 *
 * Performance-optimized two-pass viewport-aligned downscaled GLSL pipeline:
 *  1. TerrainLightShadowShader (depth 20.6 — ON terrain & glass, UNDER Scraps):
 *     - Renders into a half-viewport offscreen FBO texture upscaled with bilinear filtering
 *       (16x-25x fewer fragment invocations on Retina displays, world-size independent!).
 *     - Masked strictly to solid terrain (`uTerrainMask`) so shadows NEVER float in empty sky.
 *     - Daytime: skips the entire lamp loop when extinguished and only evaluates on-screen Scraps.
 *     - Nighttime: casts warm light pools and directional Scrap shadows using CPU-precomputed
 *       flicker factors and camera-frustum-culled lights & Scraps.
 *
 *  2. AtmosphericNightBloomShader (depth 37.8 — OVER Scraps & terrain, UNDER HP tags & HUD):
 *     - Renders into a quarter-viewport offscreen FBO texture (smooth atmospheric veil & halos
 *       are visually indistinguishable when bilinearly upscaled, cutting fill-rate by ~64x!).
 *     - Completely disabled (`visible = false`) during bright daytime when no veil or lamps
 *       are active — zero GPU cost during daytime turns!
 */

import { graphicsSettings } from '../game/graphicsSettings.js';
import { CAMERA_CONFIG } from '../game/constants.js';

const MAX_LIGHTS = 16;
const MAX_CHARACTERS = 16;

const LIGHTING_PERF_CONFIG = Object.freeze({
  TERRAIN_FBO_SCALE: 0.5,
  TERRAIN_FBO_MIN_W: 320,
  TERRAIN_FBO_MIN_H: 180,
  TERRAIN_FBO_MAX_W: 1152,
  TERRAIN_FBO_MAX_H: 480,

  ATMO_FBO_SCALE: 0.25,
  ATMO_FBO_MIN_W: 200,
  ATMO_FBO_MIN_H: 112,
  ATMO_FBO_MAX_W: 640,
  ATMO_FBO_MAX_H: 256,

  LIGHT_CULL_PAD_PX: 96,
  CHARACTER_CULL_PAD_PX: 180,
  ACTIVE_EPSILON: 0.004,
});

const TERRAIN_LIGHT_SHADOW_FRAG = `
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
uniform sampler2D uTerrainMask;
uniform vec2 uWorldSize;
uniform vec4 uViewRect; // vx, vy, vw, vh in world coords
uniform float uNightWeight;
uniform float uGoldenWeight;
uniform vec2 uSunDir;
uniform float uLightCount;
uniform float uCharacterCount;
uniform vec4 uLightsPos[${MAX_LIGHTS}]; // x, y, radius, invRadius
uniform vec4 uLightsCol[${MAX_LIGHTS}]; // r, g, b, precomputedFlicker
uniform vec4 uCharacters[${MAX_CHARACTERS}];    // footX, footY, halfW, height

#pragma phaserTemplate(outVariables)
#pragma phaserTemplate(fragmentHeader)

void main ()
{
    vec2 worldPos = vec2(
        uViewRect.x + outTexCoord.x * uViewRect.z,
        uViewRect.y + (1.0 - outTexCoord.y) * uViewRect.w
    );

    vec2 maskUv = vec2(worldPos.x / uWorldSize.x, 1.0 - (worldPos.y / uWorldSize.y));
    if (maskUv.x < 0.0 || maskUv.x > 1.0 || maskUv.y < 0.0 || maskUv.y > 1.0) {
        gl_FragColor = vec4(0.0);
        return;
    }

    float terrainAlpha = texture2D(uTerrainMask, maskUv).a;
    if (terrainAlpha < 0.04) {
        gl_FragColor = vec4(0.0);
        return;
    }

    // 1. Subtle Daytime Sun-Cast Shadows grounded directly on the landscape under/beside each Scrap
    float dayWeight = clamp(1.0 - uNightWeight * 0.85, 0.0, 1.0);
    float sunShadow = 0.0;
    float sunShiftX = clamp(-uSunDir.x * 26.0, -28.0, 28.0);
    float sunLenScale = 1.25 + abs(uSunDir.x) * 0.85;

    for (int i = 0; i < ${MAX_CHARACTERS}; i++) {
        if (float(i) >= uCharacterCount) break;
        vec4 sc = uCharacters[i];
        vec2 foot = sc.xy;
        float dyFoot = worldPos.y - (foot.y + 4.0);
        if (abs(dyFoot) > 22.0) continue;

        float hw = max(12.0, sc.z);
        if (abs(worldPos.x - foot.x) > hw * 3.2 + 28.0) continue;

        // Contact shadow right under the Scrap's feet
        vec2 dContact = worldPos - vec2(foot.x, foot.y + 3.0);
        float cDist = length(vec2(dContact.x / (hw * 1.15), dContact.y / 9.5));
        float contact = (1.0 - smoothstep(0.15, 1.05, cDist)) * 0.24;

        // Directional Sun-cast shadow stretched smoothly opposite the Sun along the surface
        vec2 dSun = worldPos - vec2(foot.x + sunShiftX * 0.65, foot.y + 5.0);
        float sLen = hw * sunLenScale;
        float sDist = length(vec2(dSun.x / sLen, dSun.y / 14.0));
        float dirShadow = (1.0 - smoothstep(0.12, 1.05, sDist)) * 0.22 * dayWeight;

        sunShadow = max(sunShadow, max(contact, dirShadow));
    }

    // 2. Landscape Light Pools & Directional Lamp-Cast Scrap Shadows (skipped entirely in bright day!)
    float lampPower = mix(0.0, 1.0, smoothstep(0.04, 0.68, uNightWeight + uGoldenWeight * 0.55));
    vec3 lightPool = vec3(0.0);
    float lampCastShadow = 0.0;

    if (lampPower > 0.002 && uLightCount > 0.5) {
        for (int l = 0; l < ${MAX_LIGHTS}; l++) {
            if (float(l) >= uLightCount) break;
            vec4 lp = uLightsPos[l];
            vec2 toPix = worldPos - lp.xy;
            float rad = lp.z;
            float distSq = dot(toPix, toPix);
            if (distSq > rad * rad) continue;

            float dist = sqrt(distSq);
            vec4 lc = uLightsCol[l];
            float flick = lc.w;

            float atten = 1.0 - (dist * lp.w);
            atten = atten * atten * (0.65 + 0.35 * atten);

            // Check if any on-screen Scrap stands between this light and this ground pixel
            float occ = 0.0;
            for (int s = 0; s < ${MAX_CHARACTERS}; s++) {
                if (float(s) >= uCharacterCount) break;
                vec4 sc = uCharacters[s];
                float vertDist = abs(worldPos.y - (sc.y + 5.0));
                if (vertDist > 26.0) continue;

                vec2 scCenter = vec2(sc.x, sc.y - sc.w * 0.38);
                vec2 LtoS = scCenter - lp.xy;
                float dLS2 = dot(LtoS, LtoS);
                float maxLS = rad * 0.92;
                if (dLS2 < 64.0 || dLS2 > maxLS * maxLS) continue;

                float dLS = sqrt(dLS2);
                if (dist < dLS - 6.0) continue;

                vec2 dir = LtoS / dLS;
                vec2 SToP = worldPos - vec2(sc.x, sc.y + 3.0);
                float along = dot(SToP, dir);
                float maxShadowLen = clamp(32.0 + abs(LtoS.x) * 0.48, 36.0, 128.0);

                if (along > -6.0 && along < maxShadowLen) {
                    float perp = abs(SToP.x * (-dir.y) + SToP.y * dir.x);
                    float width = max(13.0, sc.z * (1.1 + along / maxShadowLen * 0.7));
                    float edge = 1.0 - smoothstep(width * 0.28, width * 1.15, perp);
                    float lenFade = (1.0 - smoothstep(maxShadowLen * 0.35, maxShadowLen, along)) * smoothstep(-6.0, 5.0, along);
                    float vertFade = 1.0 - smoothstep(6.0, 26.0, vertDist);
                    occ = max(occ, edge * lenFade * vertFade);
                }
            }

            float lightVis = 1.0 - occ * 0.78;
            lightPool += lc.rgb * (atten * flick * lampPower * lightVis * 0.42);
            lampCastShadow = max(lampCastShadow, occ * atten * lampPower * 0.36);
        }
    }

    float totalShadow = clamp(sunShadow + lampCastShadow, 0.0, 0.48);
    vec3 shadowRgb = vec3(0.08, 0.06, 0.12) * totalShadow;
    float lightLum = max(lightPool.r, max(lightPool.g, lightPool.b));

    vec3 outRgb = mix(shadowRgb, lightPool * 0.85, clamp(lightLum / (lightLum + totalShadow + 0.001), 0.0, 1.0));
    float outAlpha = clamp(max(totalShadow, lightLum * 0.65), 0.0, 0.62) * terrainAlpha;

    gl_FragColor = vec4(outRgb * terrainAlpha, outAlpha);
}
`;

const ATMOSPHERIC_NIGHT_BLOOM_FRAG = `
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
uniform vec4 uViewRect; // vx, vy, vw, vh in world coords
uniform float uNightWeight;
uniform float uGoldenWeight;
uniform float uLightCount;
uniform vec4 uLightsPos[${MAX_LIGHTS}]; // x, y, radius, invRadius
uniform vec4 uLightsCol[${MAX_LIGHTS}]; // r, g, b, precomputedFlicker

#pragma phaserTemplate(outVariables)
#pragma phaserTemplate(fragmentHeader)

void main ()
{
    vec2 worldPos = vec2(
        uViewRect.x + outTexCoord.x * uViewRect.z,
        uViewRect.y + (1.0 - outTexCoord.y) * uViewRect.w
    );

    float nightGlow = smoothstep(0.04, 0.72, uNightWeight + uGoldenWeight * 0.35);
    float carveSum = 0.0;
    vec3 haloRgb = vec3(0.0);

    if (uLightCount > 0.5) {
        float coreWeight = mix(0.0, 0.46, nightGlow);
        float haloWeight = mix(0.0, 0.24, nightGlow);
        for (int l = 0; l < ${MAX_LIGHTS}; l++) {
            if (float(l) >= uLightCount) break;
            vec4 lp = uLightsPos[l];
            vec2 toPix = worldPos - lp.xy;
            float rad = lp.z;
            float maxRad = rad * 1.15;
            float distSq = dot(toPix, toPix);
            if (distSq > maxRad * maxRad) continue;

            float dist = sqrt(distSq);
            vec4 lc = uLightsCol[l];
            float flick = lc.w;

            // Wide smooth illumination pool carving away night darkness
            float pool = 1.0 - smoothstep(0.0, rad * 1.08, dist);
            pool = pool * pool;
            carveSum += pool * flick;

            // Focused warm volumetric bloom right around the lamp cage / flame (no pow())
            float invRad = lp.w;
            float normD2 = distSq * invRad * invRad;
            float core = exp(-normD2 * 39.0625);    // 1 / (0.16^2)
            float softHalo = exp(-normD2 * 5.6689); // 1 / (0.42^2)
            float bloomAmt = (core * coreWeight + softHalo * haloWeight) * flick;
            haloRgb += lc.rgb * bloomAmt;
        }
    }

    float litFactor = clamp(carveSum * 0.92, 0.0, 0.92);

    vec3 nightCol = vec3(0.075, 0.125, 0.275);
    vec3 goldCol = vec3(0.96, 0.56, 0.30);

    float nightAlpha = uNightWeight * 0.46 * (1.0 - litFactor * 0.84);
    float goldAlpha = uGoldenWeight * 0.10 * (1.0 - uNightWeight * 0.65);

    vec3 veilRgb = nightCol * nightAlpha + goldCol * goldAlpha;
    float veilAlpha = clamp(nightAlpha + goldAlpha, 0.0, 0.50);

    float haloAlpha = clamp(max(haloRgb.r, max(haloRgb.g, haloRgb.b)) * 0.55, 0.0, 0.42);
    vec3 finalRgb = veilRgb + haloRgb * (1.0 - veilAlpha * 0.35);
    float finalAlpha = clamp(veilAlpha + haloAlpha * 0.42, 0.0, 0.62);

    gl_FragColor = vec4(finalRgb, finalAlpha);
}
`;

let _lightingTexSeq = 0;

export class LandscapeLightingSystem {
  constructor(scene, terrainArt) {
    this.scene = scene;
    this.terrainArt = terrainArt;
    this.worldW = terrainArt.physics.width;
    this.worldH = terrainArt.physics.height;
    this.elapsedTime = 0;

    this.nightWeight = 0;
    this.goldenWeight = 0;
    this.sunDir = [0.25, 0.96];
    this.viewRect = [0, 0, this.worldW, this.worldH];
    this.worldSizeArr = [this.worldW, this.worldH];
    this.lightCount = 0;
    this.characterCount = 0;

    this.lightsPosBuf = new Float32Array(MAX_LIGHTS * 4);
    this.lightsColBuf = new Float32Array(MAX_LIGHTS * 4);
    this.charactersBuf = new Float32Array(MAX_CHARACTERS * 4);

    this.terrainShader = null;
    this.terrainDisplay = null;
    this.terrainTexKey = null;
    this.terrainFboW = 0;
    this.terrainFboH = 0;

    this.atmosphereShader = null;
    this.atmosphereDisplay = null;
    this.atmosphereTexKey = null;
    this.atmoFboW = 0;
    this.atmoFboH = 0;

    this.isWebGL = false;
    this.usesDownscaledFbo = false;
    this.shadersEnabled = graphicsSettings.getSettings().useLightingShaders !== false;
    this.fallbackScrim = null;

    this._onPreRenderBound = () => this._syncViewportToCamera();
    this._initShaders();
  }

  setShadersEnabled(enabled) {
    const next = !!enabled;
    if (next === this.shadersEnabled) return;
    this.shadersEnabled = next;
    this._cleanupShaders();
    if (this.fallbackScrim) {
      this.fallbackScrim.destroy();
      this.fallbackScrim = null;
    }
    this._initShaders();
  }

  _computeFboSize(scale, minW, minH, maxW, maxH) {
    const camW = this.scene.scale?.width || 1280;
    const camH = this.scene.scale?.height || 720;
    const w = Math.max(minW, Math.min(maxW, Math.round(camW * scale)));
    const h = Math.max(minH, Math.min(maxH, Math.round(camH * scale)));
    return { w, h };
  }

  _initShaders() {
    const isWebGL = this.scene.sys?.renderer?.type === Phaser.WEBGL;
    if (this.shadersEnabled && isWebGL && typeof this.scene.add.shader === 'function') {
      try {
        const self = this;
        const seq = ++_lightingTexSeq;
        this.terrainTexKey = `__lighting_terrain_fbo_${seq}`;
        this.atmosphereTexKey = `__lighting_atmo_fbo_${seq}`;

        const tSize = this._computeFboSize(
          LIGHTING_PERF_CONFIG.TERRAIN_FBO_SCALE,
          LIGHTING_PERF_CONFIG.TERRAIN_FBO_MIN_W,
          LIGHTING_PERF_CONFIG.TERRAIN_FBO_MIN_H,
          LIGHTING_PERF_CONFIG.TERRAIN_FBO_MAX_W,
          LIGHTING_PERF_CONFIG.TERRAIN_FBO_MAX_H
        );
        this.terrainFboW = tSize.w;
        this.terrainFboH = tSize.h;

        const aSize = this._computeFboSize(
          LIGHTING_PERF_CONFIG.ATMO_FBO_SCALE,
          LIGHTING_PERF_CONFIG.ATMO_FBO_MIN_W,
          LIGHTING_PERF_CONFIG.ATMO_FBO_MIN_H,
          LIGHTING_PERF_CONFIG.ATMO_FBO_MAX_W,
          LIGHTING_PERF_CONFIG.ATMO_FBO_MAX_H
        );
        this.atmoFboW = aSize.w;
        this.atmoFboH = aSize.h;

        // Pass 1: Downscaled half-viewport terrain-masked cast shadows & light pools
        this.terrainShader = this.scene.add.shader(
          {
            name: 'TerrainLightShadowShader',
            fragmentSource: TERRAIN_LIGHT_SHADOW_FRAG,
            setupUniforms(setUniform) {
              setUniform('uTerrainMask', 0);
              setUniform('uWorldSize', self.worldSizeArr);
              setUniform('uViewRect', self.viewRect);
              setUniform('uNightWeight', self.nightWeight);
              setUniform('uGoldenWeight', self.goldenWeight);
              setUniform('uSunDir', self.sunDir);
              setUniform('uLightCount', self.lightCount);
              setUniform('uCharacterCount', self.characterCount);
              setUniform('uLightsPos[0]', self.lightsPosBuf);
              setUniform('uLightsCol[0]', self.lightsColBuf);
              setUniform('uCharacters[0]', self.charactersBuf);
            },
          },
          0,
          0,
          tSize.w,
          tSize.h,
          [this.terrainArt.maskTexKey]
        );
        this.terrainShader.setOrigin(0, 0).setScrollFactor(0).setDepth(20.55);

        // Pass 2: Downscaled quarter-viewport atmospheric night veil & volumetric bulb bloom
        this.atmosphereShader = this.scene.add.shader(
          {
            name: 'AtmosphericNightBloomShader',
            fragmentSource: ATMOSPHERIC_NIGHT_BLOOM_FRAG,
            setupUniforms(setUniform) {
              setUniform('uViewRect', self.viewRect);
              setUniform('uNightWeight', self.nightWeight);
              setUniform('uGoldenWeight', self.goldenWeight);
              setUniform('uLightCount', self.lightCount);
              setUniform('uLightsPos[0]', self.lightsPosBuf);
              setUniform('uLightsCol[0]', self.lightsColBuf);
            },
          },
          0,
          0,
          aSize.w,
          aSize.h
        );
        this.atmosphereShader.setOrigin(0, 0).setScrollFactor(0).setDepth(37.75);

        // Prefer downscaled render-to-texture FBOs for massive Retina/4K GPU fill-rate savings
        if (typeof this.terrainShader.setRenderToTexture === 'function') {
          this.terrainShader.setRenderToTexture(this.terrainTexKey);
          this.terrainDisplay = this.scene.add
            .image(0, 0, this.terrainTexKey)
            .setOrigin(0, 0)
            .setDepth(20.6);

          this.atmosphereShader.setRenderToTexture(this.atmosphereTexKey);
          this.atmosphereDisplay = this.scene.add
            .image(0, 0, this.atmosphereTexKey)
            .setOrigin(0, 0)
            .setDepth(37.8);

          this.usesDownscaledFbo = true;
        } else {
          // Graceful fallback to direct full-world quad if render-to-texture unavailable
          this.terrainShader.setSize(this.worldW, this.worldH).setScrollFactor(1).setDepth(20.6);
          this.atmosphereShader.setSize(this.worldW, this.worldH).setScrollFactor(1).setDepth(37.8);
          this.usesDownscaledFbo = false;
        }

        this.scene.events.on('prerender', this._onPreRenderBound);
        this.isWebGL = true;
        this._syncViewportToCamera();
        return;
      } catch (err) {
        console.warn('Landscape lighting WebGL shader fallback:', err);
        this._cleanupShaders();
      }
    }

    // Graceful Canvas fallback if WebGL is disabled (extended across full 32:9 ultrawide span)
    const padX = CAMERA_CONFIG.ULTRAWIDE_ART_PAD_X;
    this.fallbackScrim = this.scene.add
      .rectangle(-padX, -260, this.worldW + padX * 2, this.worldH + 520, 0x132046, 0)
      .setOrigin(0, 0)
      .setDepth(37.8);
    this.isWebGL = false;
  }

  _syncViewportToCamera() {
    if (!this.isWebGL) return;
    const cam = this.scene.cameras?.main;
    if (!cam) return;

    if (this.usesDownscaledFbo) {
      const wv = cam.worldView;
      const vx = wv && wv.width > 1 ? wv.x : cam.scrollX;
      const vy = wv && wv.height > 1 ? wv.y : cam.scrollY;
      const vw = wv && wv.width > 1 ? wv.width : cam.width / Math.max(0.05, cam.zoom || 1);
      const vh = wv && wv.height > 1 ? wv.height : cam.height / Math.max(0.05, cam.zoom || 1);

      this.viewRect[0] = vx;
      this.viewRect[1] = vy;
      this.viewRect[2] = vw;
      this.viewRect[3] = vh;

      if (this.terrainDisplay) {
        this.terrainDisplay.setPosition(vx, vy).setDisplaySize(vw, vh);
      }
      if (this.atmosphereDisplay) {
        this.atmosphereDisplay.setPosition(vx, vy).setDisplaySize(vw, vh);
      }
    } else {
      this.viewRect[0] = 0;
      this.viewRect[1] = 0;
      this.viewRect[2] = this.worldW;
      this.viewRect[3] = this.worldH;
    }
  }

  update(dt, dayNightMeta, characters) {
    this.elapsedTime += dt;
    this.nightWeight = dayNightMeta?.nightWeight ?? 0;
    this.goldenWeight = dayNightMeta?.goldenWeight ?? 0;
    this.sunDir[0] = dayNightMeta?.sunDirX ?? 0.25;
    this.sunDir[1] = dayNightMeta?.sunDirY ?? 0.96;

    // Camera frustum bounds (with generous padding for light radii & cast shadows)
    const cam = this.scene.cameras?.main;
    const wv = cam?.worldView;
    const hasView = !!(wv && wv.width > 1 && wv.height > 1);
    const vLeft = hasView ? wv.x : 0;
    const vRight = hasView ? wv.x + wv.width : this.worldW;
    const vTop = hasView ? wv.y : 0;
    const vBottom = hasView ? wv.y + wv.height : this.worldH;

    // 1. Frustum-cull lights & precompute per-light flicker ONCE on CPU (0 sin/cos in fragment shader!)
    const lights = this.terrainArt ? this.terrainArt.getActiveLights() : [];
    const lightPad = LIGHTING_PERF_CONFIG.LIGHT_CULL_PAD_PX;
    const t = this.elapsedTime;
    let lCount = 0;
    for (let i = 0; i < lights.length && lCount < MAX_LIGHTS; i++) {
      const lt = lights[i];
      const rad = Math.max(40, lt.radius || 320);
      if (hasView) {
        const reach = rad * 1.18 + lightPad;
        if (
          lt.lightX + reach < vLeft ||
          lt.lightX - reach > vRight ||
          lt.lightY + reach < vTop ||
          lt.lightY - reach > vBottom
        ) {
          continue;
        }
      }
      const flick =
        1.0 +
        Math.sin(t * 5.6 + lt.phase) * lt.flickerAmp +
        Math.cos(t * 11.3 + lt.phase * 2.1) * (lt.flickerAmp * 0.5);

      const o = lCount * 4;
      this.lightsPosBuf[o] = lt.lightX;
      this.lightsPosBuf[o + 1] = lt.lightY;
      this.lightsPosBuf[o + 2] = rad;
      this.lightsPosBuf[o + 3] = 1.0 / rad;

      this.lightsColBuf[o] = lt.color[0];
      this.lightsColBuf[o + 1] = lt.color[1];
      this.lightsColBuf[o + 2] = lt.color[2];
      this.lightsColBuf[o + 3] = flick;
      lCount++;
    }
    this.lightCount = lCount;

    // 2. Frustum-cull live Scraps so off-screen characters never burn shadow-loop cycles
    const characterPad = LIGHTING_PERF_CONFIG.CHARACTER_CULL_PAD_PX;
    let sCount = 0;
    if (Array.isArray(characters)) {
      for (let i = 0; i < characters.length && sCount < MAX_CHARACTERS; i++) {
        const sc = characters[i];
        if (!sc.alive) continue;
        if (hasView) {
          if (
            sc.x + characterPad < vLeft ||
            sc.x - characterPad > vRight ||
            sc.y + characterPad < vTop ||
            sc.y - characterPad > vBottom
          ) {
            continue;
          }
        }
        const o = sCount * 4;
        this.charactersBuf[o] = sc.x;
        this.charactersBuf[o + 1] = sc.y;
        this.charactersBuf[o + 2] = sc.hull?.halfW || 15;
        this.charactersBuf[o + 3] = sc.hull?.height || 44;
        sCount++;
      }
    }
    this.characterCount = sCount;

    // 3. Toggle shader passes completely off whenever they contribute zero visible pixels!
    if (this.isWebGL) {
      const eps = LIGHTING_PERF_CONFIG.ACTIVE_EPSILON;
      const needAtmo = this.nightWeight > eps || this.goldenWeight > eps || lCount > 0;
      const needTerrainPass = sCount > 0 || (lCount > 0 && (this.nightWeight > eps || this.goldenWeight > eps));

      if (this.atmosphereShader) this.atmosphereShader.setVisible(needAtmo);
      if (this.atmosphereDisplay) this.atmosphereDisplay.setVisible(needAtmo);
      if (this.terrainShader) this.terrainShader.setVisible(needTerrainPass);
      if (this.terrainDisplay) this.terrainDisplay.setVisible(needTerrainPass);
    }

    if (this.fallbackScrim) {
      if (this.nightWeight > this.goldenWeight * 0.65) {
        this.fallbackScrim.setFillStyle(0x132046, this.nightWeight * 0.25);
      } else {
        this.fallbackScrim.setFillStyle(0xf58e4c, this.goldenWeight * 0.11);
      }
    }
  }

  _cleanupShaders() {
    if (this.scene?.events) {
      this.scene.events.off('prerender', this._onPreRenderBound);
    }
    if (this.terrainDisplay) {
      this.terrainDisplay.destroy();
      this.terrainDisplay = null;
    }
    if (this.atmosphereDisplay) {
      this.atmosphereDisplay.destroy();
      this.atmosphereDisplay = null;
    }
    if (this.terrainShader) {
      this.terrainShader.destroy();
      this.terrainShader = null;
    }
    if (this.atmosphereShader) {
      this.atmosphereShader.destroy();
      this.atmosphereShader = null;
    }
    this.usesDownscaledFbo = false;
  }

  destroy() {
    this._cleanupShaders();
    if (this.fallbackScrim) {
      this.fallbackScrim.destroy();
      this.fallbackScrim = null;
    }
  }
}
