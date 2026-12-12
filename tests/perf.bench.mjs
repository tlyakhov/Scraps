'use strict';

/**
 * Headless Quantitative Performance Benchmark Suite for Scraps.
 *
 * Run with JavaScriptCore (macOS):
 *   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/perf.bench.mjs
 *
 * Benchmarks real unmodified simulation, terrain, replay, and theoretical WebGL shader
 * fragment workloads so optimization priorities are driven by hard numbers.
 */

import {
  PhysicsWorld,
  RigidBody,
  CircleShape,
  BoxShape,
  CapsuleShape,
  createHumanoidRagdoll,
  CAT_DEBRIS,
  CAT_PROJECTILE,
  CAT_TERRAIN,
} from '../src/physics/index.js';
import { TerrainPhysics } from '../src/game/terrainPhysics.js';
import { ActionReplayRecorder } from '../src/game/actionReplay.js';
import { WORLD_W, WORLD_H, WATER_Y, GRAVITY } from '../src/game/constants.js';

const log = typeof console !== 'undefined' && console.log ? console.log.bind(console) : print;

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function stats(samples) {
  const sorted = samples.slice().sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < sorted.length; i++) sum += sorted[i];
  return {
    avg: sum / sorted.length,
    p50: sorted[Math.floor(sorted.length * 0.5)],
    p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
    max: sorted[sorted.length - 1],
    total: sum,
  };
}

function makeFakeCharacter(id, x, y, teamId = 'teamA', walking = false) {
  return {
    id,
    teamId,
    alive: true,
    isActive: walking,
    isRagdoll: false,
    x,
    y,
    vx: 0,
    vy: 0,
    facing: id % 2 === 0 ? 1 : -1,
    grounded: true,
    isKnocked: false,
    isTumbling: false,
    isSliding: false,
    isBackflipping: false,
    groundAngle: 0,
    currentRotation: 0,
    tumbleAnimTimer: 0,
    walkAnimTimer: 0,
    fallStartY: y,
    fallPeakSpeed: 0,
    slideDist: 0,
    hull: {
      halfW: 19,
      height: 44,
      centerOffsetY: 22,
    },
    _walkDir: walking ? 1 : 0,
  };
}

log('========================================================================');
log('  SCRAPS QUANTITATIVE PERFORMANCE BENCHMARK (Headless CPU + GPU Model)');
log('========================================================================\n');

// -----------------------------------------------------------------------------
// 1. Terrain Generation + Marching Squares Contour Extraction (2880 x 1280)
// -----------------------------------------------------------------------------
const tGen0 = nowMs();
const terrain = new TerrainPhysics(424242, {
  layout: 'random',
  worldW: WORLD_W,
  worldH: WORLD_H,
  waterY: WATER_Y,
  themeId: 'meadow',
  biomeMix: 'mixed',
});
const terrainGenMs = nowMs() - tGen0;

const contourSamples = [];
let lastLoops = 0;
let lastVerts = 0;
for (let i = 0; i < 10; i++) {
  const t0 = nowMs();
  const loops = terrain.extractContours();
  contourSamples.push(nowMs() - t0);
  lastLoops = loops.length;
  let v = 0;
  for (const l of loops) v += l.length;
  lastVerts = v;
}
const contourSt = stats(contourSamples);

log('[1] Terrain Generation & Marching Squares (2880x1280, cell=8px)');
log(`    Field size: ${terrain.cols}x${terrain.rows} = ${terrain.field.length} floats (${(terrain.field.byteLength / 1024).toFixed(1)} KB)`);
log(`    Initial generate:     ${terrainGenMs.toFixed(2)} ms`);
log(`    extractContours():    avg ${contourSt.avg.toFixed(2)} ms | p95 ${contourSt.p95.toFixed(2)} ms | max ${contourSt.max.toFixed(2)} ms (${lastLoops} loops, ${lastVerts} verts)`);

// -----------------------------------------------------------------------------
// 2. Explosion Crater Spike (CPU portion only: carve + extractContours + field copy)
// -----------------------------------------------------------------------------
const carveSamples = [];
const fullCraterCpuSamples = [];
const fieldCopySamples = [];
for (let i = 0; i < 15; i++) {
  const cx = 600 + i * 110;
  const cy = terrain.findTopGroundY(cx) ?? 720;
  const t0 = nowMs();
  terrain.carveCraterMask(cx, cy, 46);
  const t1 = nowMs();
  terrain.extractContours();
  const t2 = nowMs();
  const copy = new Float32Array(terrain.field);
  const t3 = nowMs();
  if (copy.length === 0) throw new Error('unreachable');
  carveSamples.push(t1 - t0);
  fieldCopySamples.push(t3 - t2);
  fullCraterCpuSamples.push(t3 - t0);
}
const carveSt = stats(carveSamples);
const copySt = stats(fieldCopySamples);
const craterCpuSt = stats(fullCraterCpuSamples);

log('\n[2] Explosion Crater Spike (CPU portion; excludes Canvas2D 2880x1280 redraw + WebGL tex upload)');
log(`    carveCraterMask():    avg ${carveSt.avg.toFixed(3)} ms | max ${carveSt.max.toFixed(3)} ms`);
log(`    Float32Array copy:    avg ${copySt.avg.toFixed(3)} ms | max ${copySt.max.toFixed(3)} ms (for Action Replay)`);
log(`    Total CPU w/ contours:avg ${craterCpuSt.avg.toFixed(2)} ms | p95 ${craterCpuSt.p95.toFixed(2)} ms`);
log(`    NOTE: In browser, paintCrater() ALSO redraws 3-4 full 2880x1280 Canvas2D textures`);
log(`          (mainTex, shadowTex, maskTex, glassTex = ${(2880 * 1280 * 4 * 4 / (1024 * 1024)).toFixed(1)} MB RGBA) + WebGL upload!`);

// -----------------------------------------------------------------------------
// 3. Terrain Scalar Field Query Throughput (10,000 queries)
// -----------------------------------------------------------------------------
const QN = 10000;
const tIs0 = nowMs();
let solidHits = 0;
for (let i = 0; i < QN; i++) {
  if (terrain.isSolid((i * 197) % WORLD_W, 400 + ((i * 89) % 700))) solidHits++;
}
const isSolidMs = nowMs() - tIs0;

const tFg0 = nowMs();
let fgHits = 0;
for (let i = 0; i < 2000; i++) {
  if (terrain.findGroundNear(400 + ((i * 131) % 2000), 680, 40, 40) !== null) fgHits++;
}
const findGroundMs = nowMs() - tFg0;

const tBio0 = nowMs();
let bioHits = 0;
for (let i = 0; i < QN; i++) {
  if (terrain.getBiomeDefAt((i * 197) % WORLD_W, 700)) bioHits++;
}
const biomeMs = nowMs() - tBio0;

log('\n[3] Terrain Query Costs');
log(`    isSolid() x${QN}:       ${isSolidMs.toFixed(2)} ms (${((isSolidMs / QN) * 1000).toFixed(2)} us/call, hits=${solidHits})`);
log(`    findGroundNear() x2k: ${findGroundMs.toFixed(2)} ms (${((findGroundMs / 2000) * 1000).toFixed(2)} us/call, hits=${fgHits})`);
log(`    getBiomeDefAt() x${QN}: ${biomeMs.toFixed(2)} ms (${((biomeMs / QN) * 1000).toFixed(2)} us/call, hits=${bioHits})`);

// -----------------------------------------------------------------------------
// 4. CharacterController.stepCharacter + Inter-Scrap Collisions (8 vs 16 Scraps)
// -----------------------------------------------------------------------------
function benchCharacters(scrapCount, walkActive) {
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: WATER_Y, terrain });
  const chars = [];
  for (let i = 0; i < scrapCount; i++) {
    const x = 420 + (i / Math.max(1, scrapCount - 1)) * (WORLD_W - 840);
    const y = terrain.findTopGroundY(x) ?? 680;
    const ch = makeFakeCharacter(i, x, y, i % 2 === 0 ? 'teamA' : 'teamB', walkActive && i === 0);
    chars.push(ch);
    world.registerCharacter(ch);
  }

  const tickSamples = [];
  const TICKS = 300;
  for (let t = 0; t < TICKS; t++) {
    const t0 = nowMs();
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (walkActive && i === 0) {
        world.characterController.walkCharacter(ch, ch.facing, 1 / 60, chars);
      }
      world.characterController.stepCharacter(ch, 1 / 60, {});
    }
    world.characterController.resolveCharacterCollisions(chars, () => {});
    tickSamples.push(nowMs() - t0);
  }
  return stats(tickSamples);
}

const char8Idle = benchCharacters(8, false);
const char16Idle = benchCharacters(16, false);
const char16Walk = benchCharacters(16, true);

log('\n[4] CharacterController (per 60Hz fixed tick)');
log(`    8 Scraps (idle):      avg ${char8Idle.avg.toFixed(3)} ms | p95 ${char8Idle.p95.toFixed(3)} ms | max ${char8Idle.max.toFixed(3)} ms`);
log(`    16 Scraps (idle):     avg ${char16Idle.avg.toFixed(3)} ms | p95 ${char16Idle.p95.toFixed(3)} ms | max ${char16Idle.max.toFixed(3)} ms`);
log(`    16 Scraps (1 walking):avg ${char16Walk.avg.toFixed(3)} ms | p95 ${char16Walk.p95.toFixed(3)} ms | max ${char16Walk.max.toFixed(3)} ms`);

// -----------------------------------------------------------------------------
// 5. PhysicsWorld.stepFixed (Debris + Ragdolls + Projectiles)
// -----------------------------------------------------------------------------
function benchPhysicsWorld(debrisCount, ragdollCount, bulletCount) {
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: WATER_Y, terrain });
  for (let i = 0; i < debrisCount; i++) {
    const x = 650 + (i % 12) * 120;
    const y = (terrain.findTopGroundY(x) ?? 680) - 30 - Math.floor(i / 12) * 26;
    world.addBody(
      new RigidBody({
        x,
        y,
        vx: (i % 3 - 1) * 45,
        vy: -30,
        omega: 2.5,
        mass: 1.0,
        shape: i % 3 === 0 ? new CircleShape(9) : i % 3 === 1 ? new BoxShape(16, 12) : new CapsuleShape(5, 10),
        category: CAT_DEBRIS,
        mask: CAT_DEBRIS | CAT_TERRAIN,
      })
    );
  }
  for (let r = 0; r < ragdollCount; r++) {
    const rx = 900 + r * 350;
    const ry = (terrain.findTopGroundY(rx) ?? 660) - 90;
    createHumanoidRagdoll(world, rx, ry, { vx: 60, vy: -90, scale: 1.0 });
  }
  for (let b = 0; b < bulletCount; b++) {
    world.addBody(
      new RigidBody({
        x: 500 + b * 400,
        y: 260,
        vx: 380,
        vy: -140,
        bullet: true,
        shape: new CircleShape(4.5),
        category: CAT_PROJECTILE,
        collideTerrain: true,
        onTerrainContact: () => false,
      })
    );
  }

  const early = [];
  const settled = [];
  for (let t = 0; t < 300; t++) {
    const t0 = nowMs();
    world.stepFixed(1 / 60);
    const dt = nowMs() - t0;
    if (t < 120) early.push(dt);
    else settled.push(dt);
  }
  return {
    bodies: world.bodies.length,
    joints: world.joints.length,
    early: stats(early),
    settled: stats(settled),
  };
}

const physHeavy = benchPhysicsWorld(30, 2, 3);
log('\n[5] PhysicsWorld.stepFixed (30 debris + 2 ragdolls + 3 CCD bullets)');
log(`    Total: ${physHeavy.bodies} rigid bodies, ${physHeavy.joints} joints`);
log(`    Active chaos (t=0..2s): avg ${physHeavy.early.avg.toFixed(3)} ms | p95 ${physHeavy.early.p95.toFixed(3)} ms | max ${physHeavy.early.max.toFixed(3)} ms`);
log(`    Settling (t=2..5s):     avg ${physHeavy.settled.avg.toFixed(3)} ms | p95 ${physHeavy.settled.p95.toFixed(3)} ms | max ${physHeavy.settled.max.toFixed(3)} ms`);

// -----------------------------------------------------------------------------
// 6. ActionReplayRecorder Rolling Window (1200 ticks = 20s @ 60Hz)
// -----------------------------------------------------------------------------
const recorder = new ActionReplayRecorder();
recorder.beginTurn(terrain.field);

const fillSamples = [];
const shiftSamples = [];
for (let tick = 0; tick < 1200; tick++) {
  const t0 = nowMs();
  // Mirror ActionReplayController.captureTick allocation shape for 16 Scraps + 20 debris + 2 projectiles
  const scraps = [];
  for (let i = 0; i < 16; i++) {
    scraps.push({
      id: `s_${i}`,
      alive: i < 12,
      x: 500 + i * 90,
      y: 680,
      facing: 1,
      groundAngle: 0.05,
      rot: 0,
      hp: 85,
      maxHp: 100,
      isActive: i === 0,
      isRagdoll: false,
      grounded: true,
      isSliding: false,
      isWalking: i === 0,
      isKnocked: false,
      isTumbling: false,
      isBackflipping: false,
      shootPose: false,
      hurtActive: false,
      walkPhase: tick * 0.1,
      tumblePhase: 0,
      aimAngle: 0.2,
      weaponId: 'rocket',
      weaponVisible: true,
      isCharging: false,
      chargeRatio: 0,
      ragdollParts: null,
    });
  }
  const projectiles = [
    { id: 'proj_1', texKey: 'wpn_rocket', x: 900, y: 400, rot: 0.3, scaleX: 1, scaleY: 1, flipX: false, fuseLabel: null },
    { id: 'mine_2', texKey: 'wpn_mine', x: 1400, y: 700, rot: 0, scaleX: 1, scaleY: 1, flipX: false, fuseLabel: null },
  ];
  const debris = [];
  for (let d = 0; d < 20; d++) {
    debris.push({
      id: `deb_${d}`,
      texKey: 'mod_body_0',
      x: 800 + d * 15,
      y: 720,
      angle: 0.4,
      scaleX: 0.5,
      scaleY: 0.5,
      flipX: false,
      inWater: false,
      tint: 0xffffff,
    });
  }
  recorder.recordFrame({
    tick,
    simTime: tick / 60,
    dayPhase: (tick * 0.0005) % 1,
    waterY: WATER_Y,
    camX: 1440,
    camY: 640,
    camZoom: 1,
    scraps,
    projectiles,
    grapple: null,
    debris,
  });
  const dt = nowMs() - t0;
  if (tick < 600) fillSamples.push(dt);
  else shiftSamples.push(dt);
}
const recFillSt = stats(fillSamples);
const recShiftSt = stats(shiftSamples);

log('\n[6] ActionReplayRecorder (16 Scraps + 20 debris + 2 proj @ 60Hz)');
log(`    Fill phase (ticks 0..599):   avg ${recFillSt.avg.toFixed(3)} ms | p95 ${recFillSt.p95.toFixed(3)} ms`);
log(`    Rolling shift (600..1199):   avg ${recShiftSt.avg.toFixed(3)} ms | p95 ${recShiftSt.p95.toFixed(3)} ms | max ${recShiftSt.max.toFixed(3)} ms`);
log(`    Allocations/sec @ 60Hz:      ~${(16 + 20 + 2 + 4) * 60} short-lived objects/sec + O(600) Array.shift() 60x/sec`);

// -----------------------------------------------------------------------------
// 7. Theoretical GPU WebGL Fragment Shader Fill-Rate Model
// -----------------------------------------------------------------------------
log('\n[7] WebGL Full-World Fragment Shader Workload Analysis (Per Frame @ 60 FPS)');
const viewports = [
  { label: '1440x900 @ 1x DPR (Standard)', w: 1440, h: 900, dpr: 1 },
  { label: '1440x900 @ 2x DPR (Mac Retina)', w: 1440, h: 900, dpr: 2 },
  { label: '1920x1080 @ 2x DPR (Retina/4K)', w: 1920, h: 1080, dpr: 2 },
];
const LIGHTS = 14; // typical lights on a 2880px map (sectorCount=9 + floating ledges)
const SCRAPS = 16; // 4 teams x 4 Scraps
for (const vp of viewports) {
  const px = vp.w * vp.dpr * vp.h * vp.dpr;
  const terrainSolidPx = Math.round(px * 0.45); // ~45% viewport is solid terrain
  // Pass 1: TerrainLightShadowShader:
  //   Every viewport pixel executes texture2D(uTerrainMask); solid pixels run:
  //   - 16 sun-shadow iterations + up to 14 lights x 16 scraps nested loop = up to 240 inner shadow checks!
  // Pass 2: AtmosphericNightBloomShader:
  //   100% of viewport pixels (NO mask discard!) execute 14-light loop with sin/cos/exp/pow!
  // Pass 3: GlassTerrainShader (when glass biome is present):
  //   100% of viewport pixels sample uGlassTex; glass pixels run 7 texture2D taps + trig!
  const p1InnerWorst = terrainSolidPx * (SCRAPS + LIGHTS * SCRAPS);
  const p2LightEvals = px * LIGHTS;
  log(`    ${vp.label}: ${(px / 1e6).toFixed(2)}M physical px/frame`);
  log(`      - Pass 1 (TerrainLightShadowShader):    ${(terrainSolidPx / 1e6).toFixed(2)}M solid px × up to ${SCRAPS + LIGHTS * SCRAPS} loop iters (worst ${(p1InnerWorst / 1e6).toFixed(0)}M ops/f)`);
  log(`      - Pass 2 (AtmosphericNightBloomShader): ${(px / 1e6).toFixed(2)}M px (100% screen, no discard) × ${LIGHTS} lights = ${(p2LightEvals / 1e6).toFixed(1)}M exp/trig light evals/f`);
  log(`      - Pass 3 (GlassTerrainShader):          ${(px / 1e6).toFixed(2)}M px full-world quad + 7-tap Sobel/dispersion on glass pixels`);
}
log('\n========================================================================');
