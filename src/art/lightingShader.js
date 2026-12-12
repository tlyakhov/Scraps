'use strict';

/**
 * Shader-Based Landscape Lighting & Cast Shadow System for Scraps (Phaser 4 WebGL).
 *
 * Two coordinated world-space GLSL Fragment Shaders:
 *  1. TerrainLightShadowShader (depth 20.6 — ON terrain & glass, UNDER Scraps):
 *     - Masked strictly to solid terrain (`uTerrainMask`) so shadows NEVER float in empty sky!
 *     - Daytime: casts subtle directional Sun shadows from every Scrap across the terrain.
 *     - Nighttime: casts warm golden/amber (and crystal cyan) light pools across the hills
 *       around every landscape light fixture (streetlamps, tiki torches, lantern posts, beacons)
 *       AND projects subtle directional Scrap shadows away from illuminating lamps onto the terrain!
 *
 *  2. AtmosphericNightBloomShader (depth 37.8 — OVER Scraps & terrain, UNDER HP tags & HUD):
 *     - Replaces flat uniform night darkness with spatial night shading carved cleanly by
 *       the landscape's illuminated fixtures (Scraps NEVER generate light of their own!).
 *     - Renders subtle warm volumetric bulb/flame halos (very subtle in daytime, vivid & clear at night).
 */

const MAX_LIGHTS = 16;
const MAX_SCRAPS = 16;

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
uniform float uTime;
uniform float uNightWeight;
uniform float uGoldenWeight;
uniform vec2 uSunDir;
uniform float uLightCount;
uniform float uScrapCount;
uniform vec4 uLightsPos[${MAX_LIGHTS}]; // x, y, radius, flickerAmp
uniform vec4 uLightsCol[${MAX_LIGHTS}]; // r, g, b, phase
uniform vec4 uScraps[${MAX_SCRAPS}];    // footX, footY, halfW, height

#pragma phaserTemplate(outVariables)
#pragma phaserTemplate(fragmentHeader)

void main ()
{
    float terrainAlpha = texture2D(uTerrainMask, outTexCoord).a;
    if (terrainAlpha < 0.04) {
        gl_FragColor = vec4(0.0);
        return;
    }

    vec2 worldPos = vec2(outTexCoord.x * uWorldSize.x, (1.0 - outTexCoord.y) * uWorldSize.y);

    // 1. Subtle Daytime Sun-Cast Shadows grounded directly on the landscape under/beside each Scrap!
    float dayWeight = clamp(1.0 - uNightWeight * 0.85, 0.0, 1.0);
    float sunShadow = 0.0;
    float sunShiftX = clamp(-uSunDir.x * 26.0, -28.0, 28.0);

    for (int i = 0; i < ${MAX_SCRAPS}; i++) {
        if (float(i) >= uScrapCount) break;
        vec4 sc = uScraps[i];
        vec2 foot = sc.xy;
        float hw = max(12.0, sc.z);

        // Contact shadow right under the Scrap's feet
        vec2 dContact = worldPos - vec2(foot.x, foot.y + 3.0);
        float cDist = length(vec2(dContact.x / (hw * 1.15), dContact.y / 9.5));
        float contact = (1.0 - smoothstep(0.15, 1.05, cDist)) * 0.24;

        // Directional Sun-cast shadow stretched smoothly opposite the Sun along the surface!
        vec2 dSun = worldPos - vec2(foot.x + sunShiftX * 0.65, foot.y + 5.0);
        float sLen = hw * (1.25 + abs(uSunDir.x) * 0.85);
        float sDist = length(vec2(dSun.x / sLen, dSun.y / 14.0));
        float dirShadow = (1.0 - smoothstep(0.12, 1.05, sDist)) * 0.22 * dayWeight;

        sunShadow = max(sunShadow, max(contact, dirShadow));
    }

    // 2. Landscape Light Pools & Directional Lamp-Cast Scrap Shadows on the terrain!
    // Extinguished during bright daytime, vivid and dramatic at sunrise, sunset & midnight!
    float lampPower = mix(0.0, 1.0, smoothstep(0.04, 0.68, uNightWeight + uGoldenWeight * 0.55));
    vec3 lightPool = vec3(0.0);
    float lampCastShadow = 0.0;

    for (int l = 0; l < ${MAX_LIGHTS}; l++) {
        if (float(l) >= uLightCount) break;
        vec4 lp = uLightsPos[l];
        vec4 lc = uLightsCol[l];

        vec2 toPix = worldPos - lp.xy;
        float dist = length(toPix);
        float rad = max(40.0, lp.z);
        if (dist > rad) continue;

        float flick = 1.0
            + sin(uTime * 5.6 + lc.w) * lp.w
            + cos(uTime * 11.3 + lc.w * 2.1) * (lp.w * 0.5);

        float atten = 1.0 - (dist / rad);
        atten = atten * atten * (0.65 + 0.35 * atten);

        // Check if any Scrap stands between this landscape light and this ground pixel!
        float occ = 0.0;
        for (int s = 0; s < ${MAX_SCRAPS}; s++) {
            if (float(s) >= uScrapCount) break;
            vec4 sc = uScraps[s];
            vec2 scCenter = vec2(sc.x, sc.y - sc.w * 0.38);
            vec2 LtoS = scCenter - lp.xy;
            float dLS = length(LtoS);
            if (dLS < 8.0 || dLS > rad * 0.92 || dist < dLS - 6.0) continue;

            // Project pixel along ray from light -> Scrap onto the ground behind the Scrap!
            vec2 dir = LtoS / dLS;
            vec2 SToP = worldPos - vec2(sc.x, sc.y + 3.0);
            float along = dot(SToP, dir);
            float maxShadowLen = clamp(32.0 + abs(LtoS.x) * 0.48, 36.0, 128.0);

            if (along > -6.0 && along < maxShadowLen) {
                float perp = abs(SToP.x * (-dir.y) + SToP.y * dir.x);
                // Keep lamp-cast shadow grounded near the Scrap's terrain level
                float vertDist = abs(worldPos.y - (sc.y + 5.0));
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

    // Combine subtle cast shadow darkening + warm glowing terrain light pools (premultiplied RGBA)
    float totalShadow = clamp(sunShadow + lampCastShadow, 0.0, 0.48);
    vec3 shadowRgb = vec3(0.08, 0.06, 0.12) * totalShadow;
    float lightLum = max(lightPool.r, max(lightPool.g, lightPool.b));

    // Blend smoothly: shadow darkens terrain, light pools gently warm & illuminate terrain!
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
uniform vec2 uWorldSize;
uniform float uTime;
uniform float uNightWeight;
uniform float uGoldenWeight;
uniform float uLightCount;
uniform vec4 uLightsPos[${MAX_LIGHTS}]; // x, y, radius, flickerAmp
uniform vec4 uLightsCol[${MAX_LIGHTS}]; // r, g, b, phase

#pragma phaserTemplate(outVariables)
#pragma phaserTemplate(fragmentHeader)

void main ()
{
    vec2 worldPos = vec2(outTexCoord.x * uWorldSize.x, (1.0 - outTexCoord.y) * uWorldSize.y);

    // Light visibility scales cleanly with the day-night cycle:
    //  - Daytime: very subtle bulb shimmer only
    //  - Sunset/Dawn: warm cozy glow
    //  - Night: clear luminous illumination pools carving through twilight darkness!
    float nightGlow = smoothstep(0.04, 0.72, uNightWeight + uGoldenWeight * 0.35);
    float carveSum = 0.0;
    vec3 haloRgb = vec3(0.0);

    for (int l = 0; l < ${MAX_LIGHTS}; l++) {
        if (float(l) >= uLightCount) break;
        vec4 lp = uLightsPos[l];
        vec4 lc = uLightsCol[l];

        float dist = length(worldPos - lp.xy);
        float rad = max(40.0, lp.z);
        if (dist > rad * 1.15) continue;

        float flick = 1.0
            + sin(uTime * 5.6 + lc.w) * lp.w
            + cos(uTime * 11.3 + lc.w * 2.1) * (lp.w * 0.5);

        // Wide smooth illumination pool carving away night darkness so Scraps & hills stay readable!
        float pool = 1.0 - smoothstep(0.0, rad * 1.08, dist);
        pool = pool * pool;
        carveSum += pool * flick;

        // Focused warm volumetric bloom right around the lamp cage / flame!
        float core = exp(-pow(dist / (rad * 0.16), 2.0));
        float softHalo = exp(-pow(dist / (rad * 0.42), 2.0));
        float bloomAmt = (core * mix(0.0, 0.46, nightGlow) + softHalo * mix(0.0, 0.24, nightGlow)) * flick;
        haloRgb += lc.rgb * bloomAmt;
    }

    float litFactor = clamp(carveSum * 0.92, 0.0, 0.92);

    // Base twilight/midnight atmosphere (replaces uniform flat scrim so lamps visibly brighten their zones!)
    vec3 nightCol = vec3(0.075, 0.125, 0.275);
    vec3 goldCol = vec3(0.96, 0.56, 0.30);

    float nightAlpha = uNightWeight * 0.46 * (1.0 - litFactor * 0.84);
    float goldAlpha = uGoldenWeight * 0.10 * (1.0 - uNightWeight * 0.65);

    vec3 veilRgb = nightCol * nightAlpha + goldCol * goldAlpha;
    float veilAlpha = clamp(nightAlpha + goldAlpha, 0.0, 0.50);

    // Add luminous lamp bloom (premultiplied RGBA; brightens cleanly like soft additive glow!)
    float haloAlpha = clamp(max(haloRgb.r, max(haloRgb.g, haloRgb.b)) * 0.55, 0.0, 0.42);
    vec3 finalRgb = veilRgb + haloRgb * (1.0 - veilAlpha * 0.35);
    float finalAlpha = clamp(veilAlpha + haloAlpha * 0.42, 0.0, 0.62);

    gl_FragColor = vec4(finalRgb, finalAlpha);
}
`;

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
    this.lightCount = 0;
    this.scrapCount = 0;

    this.lightsPosBuf = new Float32Array(MAX_LIGHTS * 4);
    this.lightsColBuf = new Float32Array(MAX_LIGHTS * 4);
    this.scrapsBuf = new Float32Array(MAX_SCRAPS * 4);

    this.terrainShader = null;
    this.atmosphereShader = null;
    this.isWebGL = false;
    this.fallbackScrim = null;

    this._initShaders();
  }

  _initShaders() {
    const isWebGL = this.scene.sys?.renderer?.type === Phaser.WEBGL;
    if (isWebGL && typeof this.scene.add.shader === 'function') {
      try {
        const self = this;
        const W = this.worldW;
        const H = this.worldH;

        // Pass 1: Terrain-masked directional Sun & Landscape-Light Cast Shadows + Terrain Light Pools
        this.terrainShader = this.scene.add.shader(
          {
            name: 'TerrainLightShadowShader',
            fragmentSource: TERRAIN_LIGHT_SHADOW_FRAG,
            setupUniforms(setUniform) {
              setUniform('uTerrainMask', 0);
              setUniform('uWorldSize', [W, H]);
              setUniform('uTime', self.elapsedTime);
              setUniform('uNightWeight', self.nightWeight);
              setUniform('uGoldenWeight', self.goldenWeight);
              setUniform('uSunDir', self.sunDir);
              setUniform('uLightCount', self.lightCount);
              setUniform('uScrapCount', self.scrapCount);
              setUniform('uLightsPos[0]', self.lightsPosBuf);
              setUniform('uLightsCol[0]', self.lightsColBuf);
              setUniform('uScraps[0]', self.scrapsBuf);
            },
          },
          0,
          0,
          W,
          H,
          [this.terrainArt.maskTexKey]
        );
        this.terrainShader.setOrigin(0, 0).setDepth(20.6);

        // Pass 2: Spatial Day/Night Atmospheric Veil carved by Illuminated Landscape Lamps + Volumetric Bloom
        this.atmosphereShader = this.scene.add.shader(
          {
            name: 'AtmosphericNightBloomShader',
            fragmentSource: ATMOSPHERIC_NIGHT_BLOOM_FRAG,
            setupUniforms(setUniform) {
              setUniform('uWorldSize', [W, H]);
              setUniform('uTime', self.elapsedTime);
              setUniform('uNightWeight', self.nightWeight);
              setUniform('uGoldenWeight', self.goldenWeight);
              setUniform('uLightCount', self.lightCount);
              setUniform('uLightsPos[0]', self.lightsPosBuf);
              setUniform('uLightsCol[0]', self.lightsColBuf);
            },
          },
          0,
          0,
          W,
          H
        );
        this.atmosphereShader.setOrigin(0, 0).setDepth(37.8);
        this.isWebGL = true;
        return;
      } catch (err) {
        console.warn('Landscape lighting WebGL shader fallback:', err);
      }
    }

    // Graceful Canvas fallback if WebGL is disabled
    this.fallbackScrim = this.scene.add
      .rectangle(0, 0, this.worldW, this.worldH, 0x132046, 0)
      .setOrigin(0, 0)
      .setDepth(37.8);
    this.isWebGL = false;
  }

  update(dt, dayNightMeta, scraps) {
    this.elapsedTime += dt;
    this.nightWeight = dayNightMeta?.nightWeight ?? 0;
    this.goldenWeight = dayNightMeta?.goldenWeight ?? 0;
    this.sunDir[0] = dayNightMeta?.sunDirX ?? 0.25;
    this.sunDir[1] = dayNightMeta?.sunDirY ?? 0.96;

    const lights = this.terrainArt ? this.terrainArt.getActiveLights() : [];
    const lCount = Math.min(MAX_LIGHTS, lights.length);
    this.lightCount = lCount;
    for (let i = 0; i < lCount; i++) {
      const lt = lights[i];
      const o = i * 4;
      this.lightsPosBuf[o] = lt.lightX;
      this.lightsPosBuf[o + 1] = lt.lightY;
      this.lightsPosBuf[o + 2] = lt.radius;
      this.lightsPosBuf[o + 3] = lt.flickerAmp;

      this.lightsColBuf[o] = lt.color[0];
      this.lightsColBuf[o + 1] = lt.color[1];
      this.lightsColBuf[o + 2] = lt.color[2];
      this.lightsColBuf[o + 3] = lt.phase;
    }

    let sCount = 0;
    if (Array.isArray(scraps)) {
      for (let i = 0; i < scraps.length && sCount < MAX_SCRAPS; i++) {
        const sc = scraps[i];
        if (!sc.alive) continue;
        const o = sCount * 4;
        this.scrapsBuf[o] = sc.x;
        this.scrapsBuf[o + 1] = sc.y;
        this.scrapsBuf[o + 2] = sc.hull?.halfW || 15;
        this.scrapsBuf[o + 3] = sc.hull?.height || 44;
        sCount++;
      }
    }
    this.scrapCount = sCount;

    if (this.fallbackScrim) {
      if (this.nightWeight > this.goldenWeight * 0.65) {
        this.fallbackScrim.setFillStyle(0x132046, this.nightWeight * 0.25);
      } else {
        this.fallbackScrim.setFillStyle(0xf58e4c, this.goldenWeight * 0.11);
      }
    }
  }

  destroy() {
    if (this.terrainShader) {
      this.terrainShader.destroy();
      this.terrainShader = null;
    }
    if (this.atmosphereShader) {
      this.atmosphereShader.destroy();
      this.atmosphereShader = null;
    }
    if (this.fallbackScrim) {
      this.fallbackScrim.destroy();
      this.fallbackScrim = null;
    }
  }
}
