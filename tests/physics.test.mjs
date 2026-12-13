'use strict';

import {
  PhysicsWorld,
  RigidBody,
  CircleShape,
  BoxShape,
  CapsuleShape,
  ConvexPolygonShape,
  SpatialHashGrid,
  collideBodies,
  RevoluteJoint,
  DistanceJoint,
  createHumanoidRagdoll,
  createCharacterRagdoll,
  CAT_DEBRIS,
  CAT_RAGDOLL,
  CAT_PROJECTILE,
  CAT_ALL,
  resetBodyIdCounter,
  FixedTimestepLoop,
  FIXED_TIMESTEP_DT,
  lerp,
  lerpAngle,
} from '../src/physics/index.js';
import { ActionReplayRecorder, sampleReplayClip, REPLAY_CONFIG } from '../src/game/actionReplay.js';
import { PerfProfiler } from '../src/game/perfProfiler.js';
import {
  computeRenderBufferSize,
  GRAPHICS_PRESETS,
  graphicsSettings,
} from '../src/game/graphicsSettings.js';
import { sfx } from '../src/audio/sfx.js';
import { lofiMusic } from '../src/audio/lofiMusic.js';
import { TerrainPhysics } from '../src/game/terrainPhysics.js';
import {
  ALL_SPECIES_IDS,
  SHARED_WEAPONS,
  SPECIES_CONFIG,
  COMBAT_CONFIG,
  RAGDOLL_CONFIG,
  getRagdollRecoveryPartTiming,
  computeRagdollRecoveryPartPose,
  CHARACTER_HULL_CONFIG,
  QUADRUPED_SIT_CONFIG,
  computeGroundedRigCenterY,
  RETREAT_DURATION,
  TURN_CONFIG,
  GRAVITY,
  WORLD_W,
  stepDayNightPhase,
  CHARACTER_WALK_SPEED,
  CHARACTER_JUMP_VX,
  CHARACTER_JUMP_VY,
  CHARACTER_BACKFLIP_VX,
  CHARACTER_BACKFLIP_VY,
  UTILITY_CONFIG,
  getWeaponsForSpecies,
  computeChargedWeaponSpeed,
  computeBoomerangAccel,
} from '../src/game/constants.js';
import { WeaponSystem } from '../src/game/projectiles.js';
import {
  measurePerchPointFromPixels,
  measureFootOriginYFromPixels,
  computeSpriteWorldPoint,
} from '../src/art/modularAssetLoader.js';
import {
  parseSvgSize,
  scaleSvgDimensions,
  buildAssetManifestPlan,
} from '../src/art/assetPixelUtils.js';
import { stepWeaponHolsterState, WEAPON_STOW_CONFIG } from '../src/art/characterView.js';
import { BIOME_DEFINITIONS } from '../src/game/biomes.js';
import {
  TRAINING_SCENARIOS,
  resolveTrainingWeaponIndex,
} from '../src/game/trainingScenarios.js';
import {
  LOFI_THEMES,
  LOFI_MOOD_CONFIG,
  LOFI_SONG_ARRANGEMENT,
  TOTAL_SONG_BARS,
  getLofiSongDurationSec,
  resolveSongPosition,
  createInitialLofiMoodState,
  applyDamageToLofiSurge,
  stepLofiMoodState,
  selectChordForBar,
} from '../src/audio/lofiMood.js';
import {
  TROPHY_TIERS,
  TROPHY_DEFINITIONS,
  AchievementStore,
  getTrophyMedalSvg,
} from '../src/game/achievements.js';
import {
  CustomLevelStore,
  SAMPLE_CUSTOM_LEVEL,
} from '../src/game/customLevelStore.js';

// =============================================================================
// Lightweight Zero-Dependency Assertion Harness (works in JSC, Node, & Browser)
// =============================================================================
let passed = 0;
let failed = 0;
const failures = [];

function log(msg) {
  if (typeof print === 'function') print(msg);
  else console.log(msg);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'Assertion failed');
}

function assertNear(actual, expected, tol, msg) {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > tol) {
    throw new Error(`${msg || 'Expected near'}: got ${actual}, expected ${expected} (±${tol})`);
  }
}

function test(name, fn) {
  resetBodyIdCounter();
  try {
    fn();
    passed++;
    log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    log(`  FAIL  ${name}\n        ${err.message}`);
  }
}

/**
 * Helper: Creates an analytic flat or sloped continuous SDF terrain mock with configurable biome!
 */
function makeAnalyticTerrain({
  floorY = 500,
  slope = 0, // dy/dx
  pivotX = 500,
  biome = BIOME_DEFINITIONS.grass,
  wallX = null,
  wallThickness = 12,
  crater = null,
} = {}) {
  const sampleField = (x, y) => {
    let sdf = -999;
    if (wallX !== null) {
      // Vertical thin wall of thickness `wallThickness` centered at wallX
      const distWall = wallThickness * 0.5 - Math.abs(x - wallX);
      if (distWall > sdf) sdf = distWall;
    } else {
      const surfaceY = floorY + (x - pivotX) * slope;
      const cosA = 1 / Math.hypot(1, slope);
      sdf = (y - surfaceY) * cosA;
    }
    if (crater) {
      const d = Math.hypot(x - crater.cx, y - crater.cy) - crater.r;
      if (d < sdf) sdf = d;
    }
    return sdf;
  };
  return {
    width: 2000,
    height: 1000,
    waterY: 920,
    sampleField,
    isSolid: (x, y) => sampleField(x, y) >= 0,
    getSurfaceNormal: (x, y) => {
      const h = 1.5;
      const gx = sampleField(x + h, y) - sampleField(x - h, y);
      const gy = sampleField(x, y + h) - sampleField(x, y - h);
      const len = Math.hypot(gx, gy) || 1;
      return { x: -gx / len, y: -gy / len };
    },
    getBiomeDefAt: () => biome,
    findGroundNear: (x, refY, maxUp = 16, maxDown = 16) => {
      const surfaceY = Math.round(floorY + (x - pivotX) * slope);
      if (surfaceY >= refY - maxUp && surfaceY <= refY + maxDown) return surfaceY;
      return null;
    },
  };
}

log('=== Scraps 2D Physics Engine Unit Tests ===\n');

// -----------------------------------------------------------------------------
// 1. Shapes & Inertia Tensors
// -----------------------------------------------------------------------------
test('Shapes compute accurate area, centroid, inertia, and rotated AABB', () => {
  const circle = new CircleShape(10);
  assertNear(circle.computeArea(), Math.PI * 100, 0.01, 'circle area');
  assertNear(circle.computeInertia(2), 100, 0.01, 'circle inertia = 0.5*m*r^2');

  const box = new BoxShape(20, 10);
  assertNear(box.computeArea(), 200, 0.01, 'box area');
  assertNear(box.computeInertia(3), (3 * (400 + 100)) / 12, 0.01, 'box inertia');

  const aabb = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  box.computeAABB(100, 50, Math.cos(Math.PI / 2), Math.sin(Math.PI / 2), aabb);
  assertNear(aabb.maxX - aabb.minX, 10, 0.01, '90-deg rotated box width');
  assertNear(aabb.maxY - aabb.minY, 20, 0.01, '90-deg rotated box height');

  const tri = new ConvexPolygonShape([
    [10, 10],
    [40, 10],
    [25, 40],
  ]);
  assertNear(tri.computeArea(), 450, 0.01, 'triangle area');
  assert(tri.computeInertia(2) > 50, 'triangle inertia positive');

  const cap = new CapsuleShape(6, 12);
  assert(cap.computeArea() > 350, 'capsule area positive');
  assert(cap.computeInertia(1.5) > 20, 'capsule inertia positive');
});

// -----------------------------------------------------------------------------
// 2. Spatial Hash Broadphase
// -----------------------------------------------------------------------------
test('SpatialHashGrid finds overlapping pairs without duplicates and respects masks', () => {
  const grid = new SpatialHashGrid(64);
  const a = new RigidBody({ x: 100, y: 100, shape: new CircleShape(20), category: CAT_DEBRIS, mask: CAT_ALL });
  const b = new RigidBody({ x: 125, y: 105, shape: new CircleShape(20), category: CAT_DEBRIS, mask: CAT_ALL });
  const c = new RigidBody({ x: 500, y: 500, shape: new CircleShape(20), category: CAT_DEBRIS, mask: CAT_ALL });
  const d = new RigidBody({ x: 110, y: 105, shape: new CircleShape(20), category: CAT_PROJECTILE, mask: 0 });

  grid.rebuild([a, b, c, d]);
  const pairs = grid.getCandidatePairs();
  assert(pairs.length === 1, `Expected exactly 1 pair (a,b), got ${pairs.length}`);
  assert((pairs[0][0] === a && pairs[0][1] === b) || (pairs[0][0] === b && pairs[0][1] === a), 'pair should be a & b');

  const near = grid.queryRadius(110, 100, 40, CAT_DEBRIS);
  assert(near.length === 2, `Expected 2 debris bodies in radius query, got ${near.length}`);
});

// -----------------------------------------------------------------------------
// 3. Free-Fall Kinematics, Wind & Off-Center Torque
// -----------------------------------------------------------------------------
test('Rigid body obeys free-fall kinematics, wind acceleration, and off-center impulse spin', () => {
  const world = new PhysicsWorld({ gravity: 500, wind: 40, waterY: 5000 });
  const b = world.addBody(
    new RigidBody({
      x: 100,
      y: 100,
      shape: new BoxShape(24, 24),
      mass: 2,
      linearDamping: 0,
      angularDamping: 0,
      windScale: 1,
      collideTerrain: false,
      respondToWater: false,
    })
  );

  // Step exactly 1.0 second (60 fixed steps)
  for (let i = 0; i < 60; i++) world.stepFixed(1 / 60);
  // Analytic: y = 100 + 0.5 * 500 * 1^2 = 350 (semi-implicit Euler has tiny +0.5*g*dt offset ≈ +4.17px)
  assertNear(b.vy, 500, 1.0, 'vertical velocity after 1s');
  assertNear(b.vx, 40, 1.0, 'wind horizontal velocity after 1s');
  assertNear(b.y, 350, 5.0, 'vertical position after 1s free-fall');

  // Off-center impulse induces rotational angular velocity
  const beforeOmega = b.omega;
  b.applyImpulseAtPoint(120, 0, b.x, b.y - 10);
  assert(b.omega > beforeOmega + 1.0, `Expected positive spin from top-edge rightward impulse, got ${b.omega}`);
});

// -----------------------------------------------------------------------------
// 4. Narrowphase Collision Detection & Elastic Momentum Conservation
// -----------------------------------------------------------------------------
test('Narrowphase detects Circle, Box (2-point SAT), and Capsule contacts accurately', () => {
  const b1 = new RigidBody({ x: 100, y: 100, shape: new BoxShape(30, 30) });
  const b2 = new RigidBody({ x: 100, y: 128, shape: new BoxShape(30, 30) });
  const mBox = collideBodies(b1, b2);
  assert(mBox !== null, 'Overlapping boxes must generate manifold');
  assert(mBox.contacts.length === 2, `Stacked boxes should generate 2 clipped contacts, got ${mBox.contacts.length}`);
  assertNear(mBox.normalY, 1, 0.01, 'Normal A->B should point +Y');
  assertNear(mBox.contacts[0].penetration, 2, 0.05, 'Penetration depth should be 2px');

  const c1 = new RigidBody({ x: 100, y: 100, shape: new CircleShape(12) });
  const b3 = new RigidBody({ x: 122, y: 100, shape: new BoxShape(24, 24) });
  const mCB = collideBodies(c1, b3);
  assert(mCB !== null, 'Circle vs Box overlap detected');
  assertNear(mCB.normalX, 1, 0.01, 'Circle->Box normal points +X');

  const cap = new RigidBody({ x: 100, y: 100, shape: new CapsuleShape(8, 12) });
  const b4 = new RigidBody({ x: 100, y: 130, shape: new BoxShape(40, 24) });
  const mCap = collideBodies(cap, b4);
  assert(mCap !== null, 'Capsule vs Box overlap detected');
});

test('Head-on elastic Circle-Circle collision conserves linear momentum', () => {
  const world = new PhysicsWorld({ gravity: 0, waterY: 5000 });
  const a = world.addBody(
    new RigidBody({
      x: 100,
      y: 200,
      vx: 200,
      vy: 0,
      mass: 2,
      restitution: 1.0,
      staticFriction: 0,
      dynamicFriction: 0,
      linearDamping: 0,
      shape: new CircleShape(15),
      collideTerrain: false,
      respondToWater: false,
    })
  );
  const b = world.addBody(
    new RigidBody({
      x: 150,
      y: 200,
      vx: -100,
      vy: 0,
      mass: 1,
      restitution: 1.0,
      staticFriction: 0,
      dynamicFriction: 0,
      linearDamping: 0,
      shape: new CircleShape(15),
      collideTerrain: false,
      respondToWater: false,
    })
  );

  const pBefore = a.mass * a.vx + b.mass * b.vx;
  for (let i = 0; i < 30; i++) world.stepFixed(1 / 60);
  const pAfter = a.mass * a.vx + b.mass * b.vx;

  assertNear(pAfter, pBefore, 2.0, 'Total momentum conserved');
  assert(b.vx > 150 && a.vx < 100, `Bodies should rebound cleanly (a.vx=${a.vx.toFixed(1)}, b.vx=${b.vx.toFixed(1)})`);
});

// -----------------------------------------------------------------------------
// 5. Bouncing (Restitution) & Biome Bounce Differences
// -----------------------------------------------------------------------------
test('Bouncing obeys restitution and biome bounce multipliers, then settles cleanly', () => {
  const runDrop = (biome, restitution = 0.72) => {
    const world = new PhysicsWorld({
      gravity: 520,
      waterY: 5000,
      terrain: makeAnalyticTerrain({ floorY: 500, biome }),
    });
    const ball = world.addBody(
      new RigidBody({
        x: 300,
        y: 300,
        shape: new CircleShape(12),
        restitution,
        linearDamping: 0,
        respondToWater: false,
      })
    );
    let hitFloor = false;
    let peakYAfterFirstBounce = 500;
    for (let i = 0; i < 300; i++) {
      world.stepFixed(1 / 60);
      if (ball.y > 480) hitFloor = true;
      if (hitFloor && ball.vy < 0 && ball.y < peakYAfterFirstBounce) {
        peakYAfterFirstBounce = ball.y;
      }
    }
    return { bounceHeight: 488 - peakYAfterFirstBounce, finalVy: Math.abs(ball.vy), sleeping: ball.sleeping };
  };

  const concreteRes = runDrop(BIOME_DEFINITIONS.concrete, 0.7);
  const dirtRes = runDrop(BIOME_DEFINITIONS.dirt, 0.7);

  assert(
    concreteRes.bounceHeight > dirtRes.bounceHeight * 1.45,
    `Concrete bounce (${concreteRes.bounceHeight.toFixed(1)}px) should significantly exceed Dirt bounce (${dirtRes.bounceHeight.toFixed(1)}px)`
  );
  assert(dirtRes.finalVy < 5, `Settled ball should not micro-bounce (finalVy=${dirtRes.finalVy})`);
});

// -----------------------------------------------------------------------------
// 6. Friction & Slipping (Ice vs High-Friction Grass on Flat & Inclined Slopes!)
// -----------------------------------------------------------------------------
test('Low-friction Snow/Ice slips far and slides downhill while High-Friction Grass grips & sticks', () => {
  const slideOnFlat = (biome) => {
    const world = new PhysicsWorld({
      gravity: 520,
      waterY: 5000,
      terrain: makeAnalyticTerrain({ floorY: 500, slope: 0, biome }),
    });
    const box = world.addBody(
      new RigidBody({
        x: 200,
        y: 488,
        vx: 260,
        vy: 0,
        shape: new BoxShape(24, 24),
        staticFriction: 0.75,
        dynamicFriction: 0.6,
        restitution: 0.0,
        linearDamping: 0.02,
        respondToWater: false,
      })
    );
    for (let i = 0; i < 150; i++) world.stepFixed(1 / 60);
    return box.x - 200;
  };

  const iceDist = slideOnFlat(BIOME_DEFINITIONS.snow_ice);
  const grassDist = slideOnFlat(BIOME_DEFINITIONS.grass);
  assert(
    iceDist > grassDist * 2.0,
    `Ice slide distance (${iceDist.toFixed(1)}px) should be >2x Grass (${grassDist.toFixed(1)}px)`
  );

  // Slope test (~22 degree incline, tan(22°) ≈ 0.40): ice slips downhill while grass sticks!
  const testSlope = (biome) => {
    const slope = 0.4;
    const world = new PhysicsWorld({
      gravity: 520,
      waterY: 5000,
      terrain: makeAnalyticTerrain({ floorY: 400, slope, pivotX: 300, biome }),
    });
    const box = world.addBody(
      new RigidBody({
        x: 300,
        y: 386,
        angle: Math.atan(slope),
        shape: new BoxShape(26, 20),
        staticFriction: 0.85,
        dynamicFriction: 0.7,
        restitution: 0.0,
        linearDamping: 0.02,
        respondToWater: false,
      })
    );
    for (let i = 0; i < 120; i++) world.stepFixed(1 / 60);
    return box.x - 300;
  };

  const iceSlopeDrift = testSlope(BIOME_DEFINITIONS.snow_ice);
  const grassSlopeDrift = testSlope(BIOME_DEFINITIONS.grass);
  assert(
    iceSlopeDrift > 55 && grassSlopeDrift < 12,
    `Expected ice to slip downhill (${iceSlopeDrift.toFixed(1)}px) and grass to grip (${grassSlopeDrift.toFixed(1)}px)`
  );
});

// -----------------------------------------------------------------------------
// 7. Realistic Jitter-Free Stacking (5-Box Tower + Crater Wakeup!)
// -----------------------------------------------------------------------------
test('5-box tower stacks stably without jitter, goes to sleep, and wakes when disturbed', () => {
  const world = new PhysicsWorld({ gravity: 520, waterY: 5000, velocityIterations: 12, positionIterations: 5 });

  // Static floor
  world.addBody(
    new RigidBody({
      x: 500,
      y: 620,
      isStatic: true,
      shape: new BoxShape(600, 40),
      staticFriction: 0.85,
      dynamicFriction: 0.7,
      restitution: 0.0,
    })
  );

  const boxH = 26;
  const boxes = [];
  for (let i = 0; i < 5; i++) {
    boxes.push(
      world.addBody(
        new RigidBody({
          label: `stack_${i}`,
          x: 500,
          y: 600 - boxH * 0.5 - i * (boxH + 0.5),
          shape: new BoxShape(36, boxH),
          mass: 1.5,
          restitution: 0.0,
          staticFriction: 0.85,
          dynamicFriction: 0.7,
          linearDamping: 0.06,
          angularDamping: 0.25,
          collideTerrain: false,
          respondToWater: false,
        })
      )
    );
  }

  // Let stack settle for 3.5 seconds
  for (let i = 0; i < 210; i++) world.stepFixed(1 / 60);

  // Measure jitter over 60 frames (1 full second!)
  const baseYs = boxes.map((b) => b.y);
  let maxDy = 0;
  let maxVy = 0;
  for (let f = 0; f < 60; f++) {
    world.stepFixed(1 / 60);
    for (let i = 0; i < boxes.length; i++) {
      maxDy = Math.max(maxDy, Math.abs(boxes[i].y - baseYs[i]));
      maxVy = Math.max(maxVy, Math.abs(boxes[i].vy));
    }
  }

  // Verify stack order, uprightness, sleep, and near-zero jitter!
  for (let i = 0; i < boxes.length; i++) {
    assert(Math.abs(boxes[i].angle) < 0.06, `Box ${i} stayed upright (angle=${boxes[i].angle.toFixed(3)})`);
    assert(boxes[i].sleeping, `Box ${i} should sleep cleanly when settled`);
    if (i > 0) {
      assert(boxes[i].y < boxes[i - 1].y - boxH * 0.8, `Box ${i} stayed cleanly above Box ${i - 1} (no collapse)`);
    }
  }
  assert(maxDy < 0.25 && maxVy < 1.5, `Stack jitter must be negligible (maxDy=${maxDy.toFixed(3)}, maxVy=${maxVy.toFixed(3)})`);

  // Verify explosion wakes & scatters the sleeping stack!
  world.applyExplosion(500, 595, 180, { force: 420, upwardBias: 200 });
  assert(boxes.some((b) => !b.sleeping && Math.hypot(b.vx, b.vy) > 60), 'Explosion wakes and launches sleeping stack');
});

test('Boxes resting on SDF terrain settle cleanly and fall when a crater is carved beneath them', () => {
  const craterRef = { current: null };
  const baseTerrain = makeAnalyticTerrain({ floorY: 500, biome: BIOME_DEFINITIONS.grass });
  const dynamicTerrain = {
    ...baseTerrain,
    sampleField: (x, y) => {
      let sdf = baseTerrain.sampleField(x, y);
      if (craterRef.current) {
        const d = Math.hypot(x - craterRef.current.cx, y - craterRef.current.cy) - craterRef.current.r;
        if (d < sdf) sdf = d;
      }
      return sdf;
    },
    isSolid: (x, y) => dynamicTerrain.sampleField(x, y) >= 0,
    getSurfaceNormal: (x, y) => {
      const h = 1.5;
      const gx = dynamicTerrain.sampleField(x + h, y) - dynamicTerrain.sampleField(x - h, y);
      const gy = dynamicTerrain.sampleField(x, y + h) - dynamicTerrain.sampleField(x, y - h);
      const len = Math.hypot(gx, gy) || 1;
      return { x: -gx / len, y: -gy / len };
    },
  };

  const world = new PhysicsWorld({ gravity: 520, waterY: 5000, terrain: dynamicTerrain });
  const box = world.addBody(
    new RigidBody({
      x: 400,
      y: 470,
      shape: new BoxShape(24, 24),
      restitution: 0.05,
      respondToWater: false,
    })
  );

  for (let i = 0; i < 150; i++) world.stepFixed(1 / 60);
  assert(box.sleeping, 'Box on flat SDF terrain sleeps cleanly');
  const restedY = box.y;
  assertNear(restedY, 488, 2.5, 'Box rests on surface y=500');

  // Carve a deep 70px crater directly underneath the sleeping box!
  craterRef.current = { cx: 400, cy: 500, r: 70 };
  for (let i = 0; i < 45; i++) world.stepFixed(1 / 60);

  assert(!box.sleeping || box.y > restedY + 35, `Box must wake and fall into newly carved crater (y=${box.y.toFixed(1)} vs ${restedY.toFixed(1)})`);
});

// -----------------------------------------------------------------------------
// 8. Continuous Collision Detection (CCD Bullet Anti-Tunneling)
// -----------------------------------------------------------------------------
test('Fast bullet projectile (1600 px/s) does NOT tunnel through a thin 12px terrain wall', () => {
  const wallTerrain = makeAnalyticTerrain({ wallX: 400, wallThickness: 12 });
  const world = new PhysicsWorld({ gravity: 0, waterY: 5000, terrain: wallTerrain });
  let hitEvent = null;

  const dart = world.addBody(
    new RigidBody({
      x: 340,
      y: 250,
      vx: 1600,
      vy: 0,
      bullet: true,
      gravityScale: 0,
      shape: new CircleShape(4),
      respondToWater: false,
      onTerrainContact: (info) => {
        hitEvent = info;
        dart._destroyed = true;
        return true;
      },
    })
  );

  for (let i = 0; i < 10; i++) world.stepFixed(1 / 60);
  assert(hitEvent !== null, 'Fast 1600 px/s bullet must detect thin 12px wall via swept CCD');
  assert(hitEvent.x >= 390 && hitEvent.x <= 408, `Impact X (${hitEvent.x.toFixed(1)}) should occur at the wall`);
});

// -----------------------------------------------------------------------------
// 9. Articulated Ragdoll Simulation (Joints, Angle Limits, & Breakable Joints)
// -----------------------------------------------------------------------------
test('Humanoid ragdoll stays connected on impact, respects joint angle limits, and settles', () => {
  const world = new PhysicsWorld({
    gravity: 520,
    waterY: 5000,
    terrain: makeAnalyticTerrain({ floorY: 520, biome: BIOME_DEFINITIONS.grass }),
    velocityIterations: 12,
    positionIterations: 6,
  });

  const ragdoll = createHumanoidRagdoll(world, 400, 360, { scale: 1.0 });
  ragdoll.applyImpulse(160, -40);

  for (let i = 0; i < 240; i++) world.stepFixed(1 / 60);

  // Check every revolute joint kept its anchors tightly connected & within angle limits!
  for (const j of ragdoll.joints) {
    const anchors = j.getWorldAnchors();
    const err = Math.hypot(anchors.b.x - anchors.a.x, anchors.b.y - anchors.a.y);
    assert(err < 4.0, `Ragdoll joint anchor error (${err.toFixed(2)}px) stayed tight`);
    const rel = j.getRelativeAngle();
    assert(
      rel >= j.lowerAngle - 0.25 && rel <= j.upperAngle + 0.25,
      `Joint angle (${rel.toFixed(2)}) respected limits [${j.lowerAngle}, ${j.upperAngle}]`
    );
  }

  const torso = ragdoll.getPart('torso');
  assert(torso.y > 460 && torso.y < 525, `Ragdoll settled cleanly on ground (torso.y=${torso.y.toFixed(1)})`);
});

test('Breakable ragdoll joints snap under high explosive impulse and detach limbs', () => {
  const world = new PhysicsWorld({
    gravity: 520,
    waterY: 5000,
    terrain: makeAnalyticTerrain({ floorY: 560, biome: BIOME_DEFINITIONS.grass }),
  });

  const ragdoll = createHumanoidRagdoll(world, 400, 460, { breakForce: 900 });
  const initialJoints = ragdoll.getActiveJointCount();
  assert(initialJoints === 5, 'Humanoid ragdoll starts with 5 joints');

  // Blast right on the torso/head junction to exceed breakForce!
  const head = ragdoll.getPart('head');
  head.applyImpulse(620, -480);
  world.applyExplosion(400, 455, 160, { force: 680, upwardBias: 260 });

  for (let i = 0; i < 40; i++) world.stepFixed(1 / 60);

  assert(
    ragdoll.getActiveJointCount() < initialJoints,
    `Expected explosive blast to break ragdoll joints (active=${ragdoll.getActiveJointCount()} / ${initialJoints})`
  );
});

// -----------------------------------------------------------------------------
// 10. Water Drag, Buoyancy & DistanceJoint
// -----------------------------------------------------------------------------
test('Water entry triggers callback, dampens velocity with drag, and sinks smoothly', () => {
  const world = new PhysicsWorld({ gravity: 520, waterY: 400, worldH: 900 });
  let enteredWater = false;

  const piece = world.addBody(
    new RigidBody({
      x: 200,
      y: 350,
      vy: 380,
      shape: new CircleShape(8),
      collideTerrain: false,
      waterDrag: 5.0,
      waterSinkSpeed: 28,
      onWaterEnter: () => {
        enteredWater = true;
      },
    })
  );

  for (let i = 0; i < 90; i++) world.stepFixed(1 / 60);
  assert(enteredWater && piece.inWater, 'Body detected water entry');
  assert(piece.vy < 80 && piece.vy > 0, `Underwater velocity damped smoothly toward sink speed (vy=${piece.vy.toFixed(1)})`);
});

test('DistanceJoint maintains fixed separation between two bodies under gravity', () => {
  const world = new PhysicsWorld({ gravity: 500, waterY: 5000 });
  const anchor = world.addBody(new RigidBody({ x: 300, y: 100, isStatic: true, shape: new CircleShape(6), collideTerrain: false }));
  const bob = world.addBody(new RigidBody({ x: 380, y: 100, mass: 1, shape: new CircleShape(10), collideTerrain: false, respondToWater: false }));
  world.addJoint(new DistanceJoint(anchor, bob, { length: 80 }));

  for (let i = 0; i < 90; i++) world.stepFixed(1 / 60);
  const dist = Math.hypot(bob.x - anchor.x, bob.y - anchor.y);
  assertNear(dist, 80, 3.0, 'Pendulum bob stayed at target DistanceJoint length');
});

// -----------------------------------------------------------------------------
// 11. Character Controller, Non-Pushing Rule, Domino Knockback & Real TerrainPhysics
// -----------------------------------------------------------------------------
test('CharacterController blocks active walking without pushing, and transfers elastic domino knockback', () => {
  const terrain = new TerrainPhysics(42, { layout: 'flat_cliff', worldW: 1920, worldH: 1080, waterY: 940 });
  const world = new PhysicsWorld({ gravity: 520, terrain });

  const hull = {
    halfW: 18,
    stanceHalfW: 12,
    height: 36,
    centerYOffset: 18,
    slices: [
      { yFromFeet: 8, left: -14, right: 14 },
      { yFromFeet: 20, left: -16, right: 16 },
      { yFromFeet: 32, left: -13, right: 13 },
    ],
  };

  const makeChar = (x) => {
    const gy = terrain.findTopGroundY(x);
    return {
      alive: true,
      x,
      y: gy,
      vx: 0,
      vy: 0,
      facing: 1,
      grounded: true,
      isKnocked: false,
      isBackflipping: false,
      isWalkingNow: false,
      slideVx: 0,
      groundAngle: 0,
      fallStartY: gy,
      launchGraceTimer: 0,
      characterCollisionCooldown: 0,
      hull,
      get centerX() { return this.x; },
      get centerY() { return this.y - this.hull.centerYOffset; },
    };
  };

  const walker = makeChar(900);
  const bystander = makeChar(930);
  const startBystanderX = bystander.x;
  world.registerCharacter(walker);
  world.registerCharacter(bystander);

  // Active turn walk toward bystander MUST NOT push bystander!
  for (let i = 0; i < 30; i++) {
    world.characterController.walkCharacter(walker, 1, 1 / 60);
    world.characterController.resolveCharacterCollisions([walker, bystander]);
  }
  assertNear(bystander.x, startBystanderX, 0.5, 'Active walking Scrap must never push a standing Scrap');

  // Now weapon-knock walker into bystander -> elastic domino launch!
  walker.isKnocked = true;
  walker.grounded = false;
  walker.vx = 320;
  walker.vy = -20;
  walker.x = bystander.x - 16;

  let dominoFired = false;
  world.characterController.resolveCharacterCollisions([walker, bystander], () => {
    dominoFired = true;
  });
  assert(dominoFired, 'Knocked Scrap colliding with bystander triggers domino impact');
  assert(bystander.isKnocked && !bystander.grounded && bystander.vx > 80, 'Bystander gets launched airborne by domino knockback');

  // Raycast & Trajectory prediction work directly against TerrainPhysics
  const clearRay = world.raycastTerrain(800, walker.y - 60, 1000, walker.y - 60);
  assert(!clearRay.hit, 'Open air raycast above plateau should not hit terrain');
  const groundRay = world.raycastTerrain(900, walker.y - 80, 900, walker.y + 80);
  assert(groundRay.hit, 'Downward raycast into plateau must hit terrain');

  const traj = world.simulateTrajectory({
    x: 860,
    y: walker.y - 25,
    vx: 260,
    vy: -260,
    targetX: 1020,
    targetY: walker.y - 18,
  });
  assert(traj.hitTerrain && traj.minDist < 120, `Trajectory simulation accurately predicts parabolic hit (minDist=${traj.minDist.toFixed(1)})`);
});

test('Backflip climbs cleanly up onto a tall ledge behind the Scrap and vaults over adjacent Scraps', () => {
  const hull = {
    halfW: 16,
    stanceHalfW: 11,
    height: 38,
    centerYOffset: 19,
    slices: [
      { yFromFeet: 8, left: -13, right: 13 },
      { yFromFeet: 20, left: -15, right: 15 },
      { yFromFeet: 34, left: -12, right: 12 },
    ],
  };

  // Scenario A: 80px tall vertical cliff step directly behind a right-facing Scrap
  const stepTerrain = {
    width: 1200,
    height: 800,
    waterY: 740,
    sampleField(x, y) {
      const surfY = x <= 480 ? 420 : 500;
      return y - surfY;
    },
    isSolid(x, y) {
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
      return this.sampleField(x, y) >= 0;
    },
    findGroundNear(x, y, maxStepUp = 12, maxDropDown = 16) {
      const surfY = x <= 480 ? 420 : 500;
      if (y - surfY <= maxStepUp && surfY - y <= maxDropDown) return surfY;
      return null;
    },
    getSurfaceNormal() {
      return { x: 0, y: -1 };
    },
    getBiomeDefAt() {
      return BIOME_DEFINITIONS.grass;
    },
  };

  const worldA = new PhysicsWorld({ gravity: 520, waterY: 740, terrain: stepTerrain });
  const climber = {
    alive: true,
    x: 500,
    y: 497,
    vx: 1 * CHARACTER_BACKFLIP_VX,
    vy: CHARACTER_BACKFLIP_VY,
    facing: 1,
    grounded: false,
    isKnocked: false,
    isBackflipping: true,
    isWalkingNow: false,
    slideVx: 0,
    groundAngle: 0,
    fallStartY: 500,
    launchGraceTimer: 0,
    characterCollisionCooldown: 0,
    hull,
    get centerX() { return this.x; },
    get centerY() { return this.y - this.hull.centerYOffset; },
  };
  for (let i = 0; i < 120; i++) {
    worldA.characterController.stepCharacter(climber, 1 / 60, { characters: [climber] });
    if (climber.grounded) break;
  }
  assert(
    climber.grounded && climber.x < 480 && climber.y <= 425,
    `Expected backflip to land up on the 80px ledge behind Scrap (x=${climber.x.toFixed(1)}, y=${climber.y.toFixed(1)}, grounded=${climber.grounded})`
  );

  // Scenario B: Another Scrap standing directly behind a right-facing Scrap on flat ground
  const flatTerrain = makeAnalyticTerrain({ floorY: 500, biome: BIOME_DEFINITIONS.grass });
  const worldB = new PhysicsWorld({ gravity: 520, waterY: 740, terrain: flatTerrain });
  const vaulter = {
    alive: true,
    x: 500,
    y: 497,
    vx: 1 * CHARACTER_BACKFLIP_VX,
    vy: CHARACTER_BACKFLIP_VY,
    facing: 1,
    grounded: false,
    isKnocked: false,
    isBackflipping: true,
    isWalkingNow: false,
    slideVx: 0,
    groundAngle: 0,
    fallStartY: 500,
    launchGraceTimer: 0,
    characterCollisionCooldown: 0,
    hull,
    get centerX() { return this.x; },
    get centerY() { return this.y - this.hull.centerYOffset; },
  };
  const blocker = {
    alive: true,
    x: 470,
    y: 500,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: true,
    isKnocked: false,
    isBackflipping: false,
    isWalkingNow: false,
    slideVx: 0,
    groundAngle: 0,
    fallStartY: 500,
    launchGraceTimer: 0,
    characterCollisionCooldown: 0,
    hull,
    get centerX() { return this.x; },
    get centerY() { return this.y - this.hull.centerYOffset; },
  };
  for (let i = 0; i < 120; i++) {
    worldB.characterController.stepCharacter(vaulter, 1 / 60, { characters: [vaulter, blocker] });
    worldB.characterController.resolveCharacterCollisions([vaulter, blocker]);
    if (vaulter.grounded) break;
  }
  assert(
    vaulter.grounded && vaulter.x < blocker.x - 15,
    `Expected backflip to vault cleanly over adjacent Scrap (vaulter.x=${vaulter.x.toFixed(1)}, blocker.x=${blocker.x.toFixed(1)})`
  );
  assertNear(blocker.x, 470, 0.5, 'Vaulted Scrap must remain undisturbed');
});

test('Scraps hold gentle slopes, lose traction & slide on steep slopes, and tumble on extremely steep slopes', () => {
  const hull = {
    halfW: 15,
    stanceHalfW: 10,
    height: 36,
    centerYOffset: 18,
    slices: [
      { yFromFeet: 8, left: -12, right: 12 },
      { yFromFeet: 20, left: -14, right: 14 },
      { yFromFeet: 32, left: -11, right: 11 },
    ],
  };

  const makeRampTerrain = (tanSlope, rampStartX = 200, rampEndX = 520, topY = 220) => {
    const floorY = topY + (rampEndX - rampStartX) * tanSlope;
    const surfYAt = (x) => {
      if (x <= rampStartX) return topY;
      if (x >= rampEndX) return floorY;
      return topY + (x - rampStartX) * tanSlope;
    };
    const normLen = Math.hypot(tanSlope, 1);
    return {
      width: 1200,
      height: Math.max(900, Math.ceil(floorY + 260)),
      waterY: Math.max(840, Math.ceil(floorY + 200)),
      floorY,
      sampleField(x, y) {
        return y - surfYAt(x);
      },
      isSolid(x, y) {
        if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
        return this.sampleField(x, y) >= 0;
      },
      findGroundNear(x, y, maxStepUp = 14, maxDropDown = 18) {
        const sy = surfYAt(x);
        if (y - sy <= maxStepUp && sy - y <= maxDropDown) return sy;
        return null;
      },
      getSurfaceNormal(x) {
        if (x > rampStartX && x < rampEndX) {
          return { x: tanSlope / normLen, y: -1 / normLen };
        }
        return { x: 0, y: -1 };
      },
      getBiomeDefAt() {
        return BIOME_DEFINITIONS.grass;
      },
    };
  };

  const makeChar = (x, y) => ({
    alive: true,
    x,
    y,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: true,
    isKnocked: false,
    isSliding: false,
    isTumbling: false,
    isBackflipping: false,
    isWalkingNow: false,
    slideVx: 0,
    groundAngle: 0,
    fallStartY: y,
    launchGraceTimer: 0,
    characterCollisionCooldown: 0,
    hull,
    get centerX() { return this.x; },
    get centerY() { return this.y - this.hull.centerYOffset; },
  });

  // 1. Steep 65° grass slope (tan 65° ≈ 2.14): holds traction cleanly and sticks without sliding!
  const steep65 = makeRampTerrain(Math.tan((65 * Math.PI) / 180), 200, 380, 260);
  const world65 = new PhysicsWorld({ gravity: 520, waterY: steep65.waterY, terrain: steep65 });
  const start65Y = 260 + 80 * Math.tan((65 * Math.PI) / 180);
  const steadyCharacter = makeChar(280, start65Y);
  for (let i = 0; i < 60; i++) {
    world65.characterController.stepCharacter(steadyCharacter, 1 / 60, { characters: [steadyCharacter] });
  }
  assertNear(steadyCharacter.x, 280, 1.5, 'Scrap sticks firmly to a steep 65° grass slope');
  assert(!steadyCharacter.isSliding && !steadyCharacter.isTumbling, 'No unwanted slide or tumble on 65° slope');

  // 2. Very steep 75° grass slope (tan 75° ≈ 3.73): climbs UP smoothly AND walks DOWN while sticking!
  const slope75 = Math.tan((75 * Math.PI) / 180);
  const steep75 = makeRampTerrain(slope75, 200, 320, 220);
  const world75 = new PhysicsWorld({ gravity: 520, waterY: steep75.waterY, terrain: steep75 });
  const climber = makeChar(300, 220 + 100 * slope75);
  for (let i = 0; i < 120; i++) {
    const res = world75.characterController.walkCharacter(climber, -1, 1 / 60, {
      walkSpeed: CHARACTER_WALK_SPEED,
      characters: [climber],
    });
    climber.isWalkingNow = res.moved;
    world75.characterController.stepCharacter(climber, 1 / 60, { characters: [climber] });
  }
  assert(
    climber.grounded && climber.x < 260 && climber.y < 220 + 60 * slope75,
    `Scrap climbs cleanly up a very steep 75° slope (reached x=${climber.x.toFixed(1)}, y=${climber.y.toFixed(1)})`
  );
  const summitX = climber.x;
  const summitY = climber.y;
  let stayedGroundedDown = true;
  for (let i = 0; i < 60; i++) {
    const res = world75.characterController.walkCharacter(climber, 1, 1 / 60, {
      walkSpeed: CHARACTER_WALK_SPEED,
      characters: [climber],
    });
    climber.isWalkingNow = res.moved;
    world75.characterController.stepCharacter(climber, 1 / 60, { characters: [climber] });
    if (!climber.grounded) stayedGroundedDown = false;
  }
  assert(
    stayedGroundedDown && climber.x > summitX + 25 && climber.y > summitY + 15,
    `Scrap walks cleanly down a 75° slope while sticking to terrain (from x=${summitX.toFixed(1)} to x=${climber.x.toFixed(1)}, y=${climber.y.toFixed(1)})`
  );

  // 3. Completely vertical 87° sheer cliff face (tan 87° ≈ 19.1): loses footing & tumbles downhill!
  const slope87 = Math.tan((87 * Math.PI) / 180);
  const cliffTerrain = makeRampTerrain(slope87, 240, 260, 200);
  const worldCliff = new PhysicsWorld({ gravity: 520, waterY: cliffTerrain.waterY, terrain: cliffTerrain });
  const tumbler = makeChar(250, 200 + 10 * slope87);
  let startedTumble = false;
  let wasAirborneTumbling = false;
  for (let i = 0; i < 240; i++) {
    const ev = worldCliff.characterController.stepCharacter(tumbler, 1 / 60, { characters: [tumbler] });
    if (ev.startedTumble) startedTumble = true;
    if (!tumbler.grounded && tumbler.isTumbling) wasAirborneTumbling = true;
  }
  assert(startedTumble && wasAirborneTumbling, 'Sheer 87° vertical cliff triggers airborne slope tumble');
  assert(
    tumbler.grounded && !tumbler.isTumbling && tumbler.x > 260,
    `Tumbler tumbled off vertical cliff and settled cleanly on flat ground (x=${tumbler.x.toFixed(1)}, grounded=${tumbler.grounded}, isTumbling=${tumbler.isTumbling})`
  );
});

// -----------------------------------------------------------------------------
// 12. Mixed Scrap-Debris Pile Stacking & Mid-Step Explosion Spawn Safety
// -----------------------------------------------------------------------------
test('Mixed Box/Circle/Capsule debris pile collides, settles stably, and survives mid-step explosion spawn', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, biome: BIOME_DEFINITIONS.grass });
  const world = new PhysicsWorld({ gravity: 520, waterY: 920, terrain });

  let spawnedPieces = [];
  const rocket = world.addBody(
    new RigidBody({
      x: 400,
      y: 440,
      vx: 0,
      vy: 420,
      bullet: true,
      shape: new CircleShape(5),
      onTerrainContact: (info) => {
        rocket._destroyed = true;
        world.removeBody(rocket);
        // Simulate Scrap shattering mid-step into mixed Box (torso), Circle (head), & Capsule (limbs)!
        const specs = [
          { shape: new BoxShape(24, 18), dx: 0, dy: -16, mass: 2.2 },
          { shape: new CircleShape(10), dx: 6, dy: -32, mass: 1.6 },
          { shape: new CapsuleShape(4.5, 8), dx: -10, dy: -12, mass: 0.9 },
          { shape: new CapsuleShape(4.5, 8), dx: 10, dy: -12, mass: 0.9 },
          { shape: new BoxShape(14, 10), dx: 4, dy: -44, mass: 0.6 },
        ];
        for (const sp of specs) {
          const b = world.addBody(
            new RigidBody({
              x: info.x + sp.dx,
              y: info.y + sp.dy,
              vx: sp.dx * 8,
              vy: -120 - Math.abs(sp.dx) * 3,
              omega: sp.dx * 0.25,
              mass: sp.mass,
              shape: sp.shape,
              restitution: 0.3,
              staticFriction: 0.78,
              dynamicFriction: 0.56,
              respondToWater: false,
            })
          );
          spawnedPieces.push(b);
        }
        return true;
      },
    })
  );

  for (let i = 0; i < 240; i++) world.stepFixed(1 / 60);
  assert(spawnedPieces.length === 5, 'All 5 mixed debris shapes spawned cleanly during CCD callback');
  for (const p of spawnedPieces) {
    assert(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.angle), 'Piece state finite');
    assert(p.y <= 505 && p.y > 420, `Piece settled cleanly on terrain (y=${p.y.toFixed(1)})`);
    assert(p.sleeping || Math.hypot(p.vx, p.vy) < 15, 'Piece came to rest cleanly');
  }
});

// -----------------------------------------------------------------------------
// 13. Fixed-Timestep Accumulator Determinism Across Frame Rates (30fps vs 120fps)
// -----------------------------------------------------------------------------
test('Fixed-timestep accumulator yields identical results at 30fps and 120fps', () => {
  const runAtFps = (fps) => {
    const world = new PhysicsWorld({ gravity: 520, waterY: 5000, fixedDt: 1 / 60 });
    const b = world.addBody(
      new RigidBody({
        x: 100,
        y: 100,
        vx: 140,
        vy: -200,
        shape: new CircleShape(10),
        linearDamping: 0,
        collideTerrain: false,
        respondToWater: false,
      })
    );
    const frames = fps; // 1.0 full second
    for (let i = 0; i < frames; i++) world.step(1 / fps);
    return { x: b.x, y: b.y, vx: b.vx, vy: b.vy };
  };

  const r30 = runAtFps(30);
  const r120 = runAtFps(120);
  assertNear(r30.x, r120.x, 0.01, 'x invariant across 30fps vs 120fps');
  assertNear(r30.y, r120.y, 0.01, 'y invariant across 30fps vs 120fps');
  assertNear(r30.vx, r120.vx, 0.01, 'vx invariant across 30fps vs 120fps');
  assertNear(r30.vy, r120.vy, 0.01, 'vy invariant across 30fps vs 120fps');
});

// -----------------------------------------------------------------------------
// 14. Utility Weapons: Arsenal, Wooden Barrier, Shovel Tunnel & Parabolic Grapple
// -----------------------------------------------------------------------------
test('All species receive 9 weapons including Slingshot, Shovel, Grappling Hook, and Wooden Barrier', () => {
  for (const sp of ALL_SPECIES_IDS) {
    const weapons = getWeaponsForSpecies(sp);
    assert(weapons.length === 9, `${sp} should have 9 weapons (got ${weapons.length})`);
    assert(
      weapons[0].id === 'rocket' && weapons[1].id === 'grenade' && weapons[2].id === 'slingshot',
      `${sp} slots 1-3 are Rocket, Grenade & Slingshot`
    );
    const utilIds = weapons.slice(6).map((w) => w.id);
    assert(
      utilIds[0] === 'shovel' && utilIds[1] === 'grappling_hook' && utilIds[2] === 'wood_barrier',
      `${sp} slots 7-9 are utility tools (got ${utilIds.join(', ')})`
    );
    for (const u of weapons.slice(6)) {
      assert(u.utility === true && u.shared === true && u.keepTurn === false, `${u.id} flagged as shared turn-ending utility`);
    }
  }
});

test('Wooden Barrier unions solid cover that blocks projectiles and is destructible by blasts', () => {
  const terrain = new TerrainPhysics(4242, { layout: 'flat_cliff', themeId: 'meadow' });
  const groundY = terrain.findTopGroundY(1200);
  assert(groundY !== null, 'Found flat_cliff ground');

  const bx = 1280;
  const by = groundY - 56;
  assert(!terrain.isSolid(bx, by), 'Air above ground starts clear before barrier build');

  // Build a vertical wooden shield wall (angle = PI/2)
  const barrier = terrain.addWoodenBarrier(
    bx,
    by,
    Math.PI * 0.5,
    UTILITY_CONFIG.BARRIER_LENGTH_PX,
    UTILITY_CONFIG.BARRIER_THICKNESS_PX
  );
  assert(terrain.isSolid(bx, by), 'Barrier center becomes solid terrain');
  assert(terrain.isPointOnWoodBarrier(bx, by, 2), 'Barrier metadata tracks constructed wood');
  assert(barrier.poly.length === 4, 'Barrier polygon has 4 corners');

  // Fire a fast rocket straight toward the wooden shield wall and verify CCD stops it!
  const world = new PhysicsWorld({ gravity: 0, waterY: terrain.waterY, terrain });
  let hitX = null;
  const rocket = world.addBody(
    new RigidBody({
      x: bx - 120,
      y: by,
      vx: 620,
      vy: 0,
      bullet: true,
      gravityScale: 0,
      shape: new CircleShape(4.5),
      category: CAT_PROJECTILE,
      onTerrainContact: (info) => {
        hitX = info.x;
        rocket._destroyed = true;
        return true;
      },
    })
  );
  for (let i = 0; i < 40; i++) world.stepFixed(1 / 60);
  assert(
    hitX !== null && hitX < bx + 6 && hitX > bx - 24,
    `Rocket impacted the wooden shield barrier cleanly (hitX=${hitX})`
  );

  // Blasting a crater right at the barrier center destroys the wood cleanly!
  terrain.carveCraterMask(bx, by, 34);
  assert(!terrain.isSolid(bx, by), 'Explosion blasts a clean hole through the wooden barrier');
});

test('Shovel tunnel carving and parabolic Grappling Hook arc climb onto high ground', () => {
  const terrain = new TerrainPhysics(7777, { layout: 'flat_cliff', themeId: 'meadow' });
  const groundY = terrain.findTopGroundY(1180);
  assert(groundY !== null, 'Found ground for shovel dig');

  // 1. Shovel digs 3 overlapping scoops downward-right at 35° into solid earth
  const digAngle = 0.6;
  const startX = 1180;
  const startY = groundY - 12;
  for (let i = 0; i < UTILITY_CONFIG.SHOVEL_DIG_STEPS; i++) {
    const d = UTILITY_CONFIG.SHOVEL_DIG_START_DIST_PX + i * UTILITY_CONFIG.SHOVEL_DIG_STEP_DIST_PX;
    terrain.carveCraterMask(
      startX + Math.cos(digAngle) * d,
      startY + Math.sin(digAngle) * d,
      UTILITY_CONFIG.SHOVEL_DIG_RADIUS_PX
    );
  }
  const midDigX = startX + Math.cos(digAngle) * 34;
  const midDigY = startY + Math.sin(digAngle) * 34;
  assert(!terrain.isSolid(midDigX, midDigY), 'Shovel carved a clear tunnel interior into solid ground');

  // 2. Parabolic Grappling Hook: launch hook from low floor onto a 160px tall cliff ledge!
  const cliffTerrain = {
    width: 1400,
    height: 900,
    waterY: 840,
    sampleField(x, y) {
      const surfY = x >= 600 ? 440 : 600;
      return y - surfY;
    },
    isSolid(x, y) {
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
      return this.sampleField(x, y) >= 0;
    },
    findGroundNear(x, y, maxStepUp = 12, maxDropDown = 16) {
      const surfY = x >= 600 ? 440 : 600;
      if (y - surfY <= maxStepUp && surfY - y <= maxDropDown) return surfY;
      return null;
    },
    getSurfaceNormal() {
      return { x: 0, y: -1 };
    },
    getBiomeDefAt() {
      return BIOME_DEFINITIONS.grass;
    },
  };

  const world = new PhysicsWorld({ gravity: 520, wind: 140, waterY: 840, terrain: cliffTerrain });
  let anchor = null;
  let peakY = Infinity;
  const launchAngle = -1.12; // ~64° upward-right parabolic arc
  const launchSpeed = 620;
  const hook = world.addBody(
    new RigidBody({
      x: 470,
      y: 575,
      vx: Math.cos(launchAngle) * launchSpeed,
      vy: Math.sin(launchAngle) * launchSpeed,
      bullet: true,
      gravityScale: 1.0,
      windScale: 0.0,
      shape: new CircleShape(4),
      category: CAT_PROJECTILE,
      onTerrainContact: (info) => {
        anchor = { x: info.x, y: info.y };
        hook._destroyed = true;
        return true;
      },
    })
  );

  for (let i = 0; i < 120 && !anchor; i++) {
    world.stepFixed(1 / 60);
    if (hook.y < peakY) peakY = hook.y;
  }
  assert(anchor !== null, 'Parabolic grappling hook anchored cleanly onto the high cliff');
  assert(peakY < anchor.y - 25, `Hook followed a true parabolic arc peaking above anchor (peakY=${peakY.toFixed(1)}, anchorY=${anchor.y.toFixed(1)})`);
  assert(anchor.x >= 596 && anchor.y <= 450, `Hook landed on top of the high cliff ledge (x=${anchor.x.toFixed(1)}, y=${anchor.y.toFixed(1)})`);
});

// -----------------------------------------------------------------------------
// 15. Training Mode Scenarios & Easily Traversable Landscapes
// -----------------------------------------------------------------------------
test('All 17 training scenarios have valid weapons, complete guides, and accessible terrain spawns', () => {
  assert(TRAINING_SCENARIOS.length === 17, `Expected 17 training scenarios (got ${TRAINING_SCENARIOS.length})`);
  const layoutsTested = new Set();

  for (const sc of TRAINING_SCENARIOS) {
    const weapons = getWeaponsForSpecies(sc.species);
    const idx = resolveTrainingWeaponIndex(sc);
    assert(
      weapons[idx] && weapons[idx].id === sc.weaponId,
      `${sc.id}: resolved weapon index ${idx} does not match ${sc.weaponId}`
    );
    assert(
      sc.guide?.howToUse?.length > 15 &&
        sc.guide?.aimingTips?.length > 15 &&
        sc.guide?.whenToUse?.length > 15,
      `${sc.id}: training guide must include howToUse, aimingTips, and whenToUse`
    );

    const terrain = new TerrainPhysics(sc.seed, {
      layout: sc.layout,
      themeId: sc.themeId,
      biomeMix: sc.biomeMix || 'meadow_classic',
    });
    const py = terrain.findTopGroundY(sc.player.x);
    const dy = terrain.findTopGroundY(sc.dummy.x);
    assert(
      py !== null && py < terrain.waterY - 80,
      `${sc.id} (${sc.layout}): player spawn x=${sc.player.x} must sit safely above water (y=${py})`
    );
    assert(
      dy !== null && dy < terrain.waterY - 80,
      `${sc.id} (${sc.layout}): dummy spawn x=${sc.dummy.x} must sit safely above water (y=${dy})`
    );
    layoutsTested.add(sc.layout);

    if (sc.layout === 'training_cliff') {
      assert(
        py - dy > 100,
        `${sc.id}: training_cliff dummy must sit elevated on the high ledge above player (dy=${dy}, py=${py})`
      );
    }
    if (sc.layout === 'training_range') {
      // Every x between player and dummy must have smooth, continuous walkable ground
      for (let x = Math.min(sc.player.x, sc.dummy.x); x <= Math.max(sc.player.x, sc.dummy.x); x += 24) {
        const gy = terrain.findTopGroundY(x);
        assert(gy !== null && gy < terrain.waterY - 120, `training_range continuous ground at x=${x}`);
      }
    }
  }

  for (const l of ['training_range', 'training_bunker', 'training_cliff', 'training_step']) {
    assert(layoutsTested.has(l), `Training layout ${l} covered by scenarios`);
  }
});

// -----------------------------------------------------------------------------
// 16. Global Achievements & Trophy System (20 Trophies, 5 Tiers, Live Encore)
// -----------------------------------------------------------------------------
test('Achievements define 20 trophies across 5 paper-pun tiers with global persistence and high-tier live repeats', () => {
  assert(TROPHY_TIERS.length === 5, `Expected 5 difficulty tiers (got ${TROPHY_TIERS.length})`);
  assert(TROPHY_DEFINITIONS.length === 20, `Expected 20 trophies (got ${TROPHY_DEFINITIONS.length})`);

  const countsByTier = {};
  const ids = new Set();
  for (const t of TROPHY_DEFINITIONS) {
    assert(!ids.has(t.id), `Duplicate trophy id: ${t.id}`);
    ids.add(t.id);
    countsByTier[t.tier] = (countsByTier[t.tier] || 0) + 1;
    const svg = getTrophyMedalSvg(t, true);
    assert(svg.includes('<svg') && svg.includes('</svg>'), `Valid medal SVG for ${t.id}`);
  }
  for (const tier of TROPHY_TIERS) {
    assert(countsByTier[tier.id] === 4, `Tier ${tier.label} should have 4 trophies (got ${countsByTier[tier.id]})`);
  }

  // Mock persistent storage
  const mem = {};
  const mockStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem(k, v) { mem[k] = String(v); },
  };

  const store = new AchievementStore(mockStorage);
  const events = [];
  store.onTrophyEvent((ev) => events.push(ev));

  // Match 1: Human (teamA, 1 Capybara) vs Hard CPU (teamB, 2 Scraps) + CPU (teamC, 1 Scrap)
  const capyWeapons = getWeaponsForSpecies('capybara');
  const humanCharacter = { id: 'p1', teamId: 'teamA', species: 'capybara', alive: true, hp: 100, weapons: capyWeapons };
  const enemy1 = { id: 'e1', teamId: 'teamB', species: 'bear', alive: true, hp: 100 };
  const enemy2 = { id: 'e2', teamId: 'teamB', species: 'fox', alive: true, hp: 100 };
  const enemy3 = { id: 'e3', teamId: 'teamC', species: 'dog', alive: true, hp: 100 };

  store.startMatch({
    enabled: true,
    activeSlotIds: ['teamA', 'teamB', 'teamC'],
    slotConfigs: {
      teamA: { isAI: false },
      teamB: { isAI: true, aiSkill: 'hard' },
      teamC: { isAI: true, aiSkill: 'easy' },
    },
    characters: [humanCharacter, enemy1, enemy2, enemy3],
    initialTeamCounts: { teamA: 1, teamB: 2, teamC: 1 },
  });

  // Turn 1: Grapple + Shovel + high-wind Rocket + all 5 offensive Capybara weapons + wipe entire teamB + triple kill!
  store.onTurnStart('teamA');
  store.recordUtilityUsed('teamA', 'grapple');
  store.recordUtilityUsed('teamA', 'shovel');
  for (const w of capyWeapons.filter((x) => !x.utility)) {
    store.recordDamageDealt({
      attackerTeamId: 'teamA',
      victimTeamId: 'teamB',
      weaponId: w.id,
      windFactor: w.windFactor || 0,
      wind: 135,
      amount: 20,
    });
  }
  enemy1.alive = false;
  store.recordElimination({
    attackerTeamId: 'teamA',
    attackerCharacterId: 'p1',
    victimTeamId: 'teamB',
    victimTeamRemainingAlive: 1,
    fromWater: true,
    weaponId: 'hot_spring',
    weaponKind: 'geyser',
    bounces: false,
  });
  enemy2.alive = false;
  store.recordElimination({
    attackerTeamId: 'teamA',
    attackerCharacterId: 'p1',
    victimTeamId: 'teamB',
    victimTeamRemainingAlive: 0,
    fromWater: false,
    weaponId: 'grenade',
    weaponKind: 'projectile',
    bounces: true,
  });
  enemy3.alive = false;
  store.recordElimination({
    attackerTeamId: 'teamA',
    attackerCharacterId: 'p1',
    victimTeamId: 'teamC',
    victimTeamRemainingAlive: 0,
    fromWater: false,
    weaponId: 'rocket',
    weaponKind: 'projectile',
    bounces: false,
  });
  store.recordMatchEnd({ winnerSlot: 'teamA', characters: [humanCharacter, enemy1, enemy2, enemy3] });

  const unlockedIds = new Set(events.map((e) => e.trophy.id));
  for (const mustHave of [
    'first_cut',
    'splash_zone',
    'crafty_builder',
    'first_victory',
    'heavy_hitter',
    'billiard_bank',
    'high_ground_hero',
    'tunnel_rat',
    'double_fold',
    'clean_sweep',
    'wind_whisperer',
    'hard_boiled',
    'domino_dunk',
    'full_arsenal',
    'four_way_crown',
    'one_turn_wipe',
    'untouchable',
    'triple_kill',
  ]) {
    assert(unlockedIds.has(mustHave), `Expected trophy '${mustHave}' to unlock in Match 1`);
  }

  // Match 2 (fresh store loaded from global persistence): verify lower tiers do NOT re-toast,
  // while Heavy Cardstock+ (e.g. double_fold, one_turn_wipe) DO re-toast with timesEarned === 2!
  const store2 = new AchievementStore(mockStorage);
  assert(store2.getSummary().unlocked === unlockedIds.size, 'Global trophy progress persisted across store reload');
  const events2 = [];
  store2.onTrophyEvent((ev) => events2.push(ev));

  store2.startMatch({
    enabled: true,
    activeSlotIds: ['teamA', 'teamB'],
    slotConfigs: { teamA: { isAI: false }, teamB: { isAI: true, aiSkill: 'medium' } },
    characters: [
      { id: 'p2', teamId: 'teamA', species: 'capybara', alive: true, hp: 12, weapons: capyWeapons },
      { id: 'b1', teamId: 'teamB', species: 'dog', alive: true, hp: 100 },
      { id: 'b2', teamId: 'teamB', species: 'cat', alive: true, hp: 100 },
    ],
    initialTeamCounts: { teamA: 1, teamB: 2 },
  });
  store2.onTurnStart('teamA');
  store2.recordElimination({
    attackerTeamId: 'teamA',
    attackerCharacterId: 'p2',
    victimTeamId: 'teamB',
    victimTeamRemainingAlive: 1,
    fromWater: false,
    weaponId: 'rocket',
  });
  store2.recordElimination({
    attackerTeamId: 'teamA',
    attackerCharacterId: 'p2',
    victimTeamId: 'teamB',
    victimTeamRemainingAlive: 0,
    fromWater: false,
    weaponId: 'rocket',
  });
  store2.recordMatchEnd({
    winnerSlot: 'teamA',
    characters: [{ id: 'p2', teamId: 'teamA', alive: true, hp: 12 }],
  });

  const ids2 = new Set(events2.map((e) => e.trophy.id));
  assert(!ids2.has('first_cut'), 'Tissue Paper trophy first_cut must NOT re-display once already unlocked');
  assert(!ids2.has('first_victory'), 'Tissue Paper trophy first_victory must NOT re-display once already unlocked');
  assert(ids2.has('double_fold'), 'Heavy Cardstock trophy double_fold MUST re-display as Encore Feat');
  assert(ids2.has('one_turn_wipe'), 'Unfoldable Legend trophy one_turn_wipe MUST re-display as Encore Feat');
  assert(ids2.has('close_call'), 'Close Call (<=15 HP win) unlocked on Match 2');

  const repeatWipe = events2.find((e) => e.trophy.id === 'one_turn_wipe');
  assert(repeatWipe && !repeatWipe.isFirstUnlock && repeatWipe.timesEarned === 2, 'Encore Feat increments timesEarned to 2');
});

// -----------------------------------------------------------------------------
// 17. Vertical Swiss-Cheese Terrain Generation & Underground Pocket Spawning
// -----------------------------------------------------------------------------
test('Random terrains frequently generate swiss-cheese caverns and safely spawn Scraps inside them', () => {
  let mapsWithPockets = 0;
  let mapsWithUndergroundSpawns = 0;
  let totalUndergroundSpawns = 0;

  for (let i = 0; i < 16; i++) {
    const seed = 5000 + i * 137;
    const terrain = new TerrainPhysics(seed, { layout: 'random', themeId: 'meadow' });
    if (terrain.cavernPockets.length >= 2) mapsWithPockets++;

    const spawns = terrain.findMultiTeamSpawnPoints(
      [
        { slotId: 'teamA', count: 4, spread: 0.85 },
        { slotId: 'teamB', count: 4, spread: 0.85 },
      ],
      { spawnLayout: 'mixed' }
    );
    const allPts = [...spawns.teamA, ...spawns.teamB];
    assert(allPts.length === 8, `Seed ${seed}: expected 8 spawn points`);

    let ugCount = 0;
    for (const pt of allPts) {
      assert(pt.y < terrain.waterY - 40, `Seed ${seed}: spawn above water (y=${pt.y})`);
      // Verify clear headroom above every spawned Scrap (never clipped into cavern ceiling!)
      for (let h = 10; h <= 50; h += 10) {
        assert(
          !terrain.isSolid(pt.x, pt.y - h),
          `Seed ${seed}: spawn (${pt.x}, ${pt.y}) clipped ceiling at h=${h}`
        );
      }
      if (pt.isUnderground) ugCount++;
    }
    if (ugCount > 0) mapsWithUndergroundSpawns++;
    totalUndergroundSpawns += ugCount;
  }

  assert(
    mapsWithPockets >= 14,
    `Expected >= 14/16 random maps to have >= 2 swiss-cheese caverns (got ${mapsWithPockets}/16)`
  );
  assert(
    mapsWithUndergroundSpawns >= 13,
    `Expected >= 13/16 random maps to spawn Scraps inside swiss-cheese pockets (got ${mapsWithUndergroundSpawns}/16, total=${totalUndergroundSpawns})`
  );

  // Also verify explicit 'swiss_cheese' archetype produces rich vertical caverns + spawns
  const swiss = new TerrainPhysics(9991, {
    layout: 'random',
    archetype: 'swiss_cheese',
    themeId: 'meadow',
  });
  assert(swiss.cavernPockets.length >= 5, `swiss_cheese archetype should carve >= 5 caverns (got ${swiss.cavernPockets.length})`);
  const swissSpawns = swiss.findMultiTeamSpawnPoints([
    { slotId: 'teamA', count: 4, spread: 0.85 },
    { slotId: 'teamB', count: 4, spread: 0.85 },
  ]);
  const swissUg = [...swissSpawns.teamA, ...swissSpawns.teamB].filter((p) => p.isUnderground).length;
  assert(swissUg >= 2, `swiss_cheese archetype should spawn >= 2 Scraps inside holes (got ${swissUg})`);
});

// -----------------------------------------------------------------------------
// 18. Exhaustive Close-Range Self-Splash Verification (All 29 Splash Weapons)
// -----------------------------------------------------------------------------
test('All 30 splash-damage weapons hurt the firing Scrap when detonated at close range', () => {
  const seen = new Set();
  const splashWeapons = [];
  for (const w of SHARED_WEAPONS) {
    if (w.blastRadius > 0 && !seen.has(w.id)) { seen.add(w.id); splashWeapons.push(w); }
  }
  for (const sp of Object.values(SPECIES_CONFIG)) {
    for (const w of sp.uniqueWeapons) {
      if (w.blastRadius > 0 && !seen.has(w.id)) { seen.add(w.id); splashWeapons.push(w); }
    }
  }
  assert(splashWeapons.length === 30, `Expected 30 splash weapons, found ${splashWeapons.length}`);

  const noopObj = () => ({
    x: 0, y: 0, rotation: 0,
    setDepth() { return this; },
    setScale() { return this; },
    setFlipX() { return this; },
    setOrigin() { return this; },
    setPosition(x, y) { this.x = x; this.y = y; return this; },
    setRotation(r) { this.rotation = r; return this; },
    setText() { return this; },
    clear() { return this; },
    lineStyle() { return this; },
    fillStyle() { return this; },
    beginPath() { return this; },
    moveTo() { return this; },
    lineTo() { return this; },
    arc() { return this; },
    strokePath() { return this; },
    fillPath() { return this; },
    fillCircle() { return this; },
    strokeCircle() { return this; },
    destroy() {},
  });

  for (const weapon of splashWeapons) {
    const terrain = new TerrainPhysics(2026, { layout: 'training_range', themeId: 'meadow' });
    const groundY = terrain.findTopGroundY(1300);
    terrain.addWoodenBarrier(1322, groundY - 30, Math.PI * 0.5, 90, 18);

    const world = new PhysicsWorld({ gravity: 520, wind: 0, waterY: terrain.waterY, terrain });
    let totalSelfDamage = 0;
    const shooter = {
      id: 'self_tester',
      teamId: 'teamA',
      alive: true,
      x: 1300,
      y: groundY,
      vx: 0,
      vy: 0,
      facing: 1,
      aimAngle: weapon.bounces ? 0.65 : 0.05,
      hull: { centerYOffset: 16 },
      get centerX() { return this.x; },
      get centerY() { return this.y - this.hull.centerYOffset; },
      getWorldAimAngle() { return this.facing === 1 ? this.aimAngle : Math.PI - this.aimAngle; },
      getSelectedWeapon() { return { ...weapon }; },
      playShootAnim() {},
      consumeSelectedAmmo() {},
      applyDamage(dmg) { totalSelfDamage += dmg; },
    };

    const scene = {
      worldW: terrain.width,
      worldH: terrain.height,
      waterY: terrain.waterY,
      gravity: 520,
      wind: 0,
      terrainPhysics: terrain,
      physicsWorld: world,
      characters: [shooter],
      add: { graphics: noopObj, image: noopObj, text: noopObj },
      tweens: { add() {} },
      cameras: { main: { shake() {} } },
      spawnPaperConfetti() {},
      spawnSmokePuff() {},
      spawnWaterSplash() {},
      createExplosion(ex, ey, opts) {
        terrain.carveCraterMask(ex, ey, opts.craterRadius || 30);
        const effRad = (opts.blastRadius || 40) + COMBAT_CONFIG.BLAST_CHARACTER_RADIUS_PAD_PX;
        for (const s of this.characters) {
          if (!s.alive) continue;
          const dist = Math.hypot(s.centerX - ex, s.centerY - ey);
          if (dist < effRad) {
            const falloff = 1 - Math.pow(dist / effRad, COMBAT_CONFIG.BLAST_FALLOFF_EXPONENT);
            const dmg = Math.max(1, Math.round((opts.damage || 30) * falloff));
            s.applyDamage(dmg);
          }
        }
      },
    };

    const ws = new WeaponSystem(scene);
    const targetPoint = weapon.kind === 'airstrike' ? { x: shooter.x, y: shooter.y } : null;
    const res = ws.fireWeapon(shooter, weapon.bounces ? 0.08 : 0.5, targetPoint);
    assert(res.fired, `${weapon.id} failed to fire`);
    if (weapon.kind === 'mine') {
      assert(
        RETREAT_DURATION === 3.0 && ws.mines[0] && ws.mines[0].armTimer === RETREAT_DURATION,
        `Mine arm timer matches ${RETREAT_DURATION}s retreat window (got ${ws.mines[0]?.armTimer})`
      );
    }

    let triggeredWalker = false;
    for (let step = 0; step < 450; step++) {
      world.stepFixed(1 / 60);
      ws.update(1 / 60, terrain, 0);
      if (weapon.kind === 'walker' && !triggeredWalker && step >= 18) {
        triggeredWalker = ws.triggerActiveWalker();
      }
      if (totalSelfDamage > 0 && !ws.hasActiveProjectiles()) break;
    }

    assert(
      totalSelfDamage > 0,
      `Splash weapon '${weapon.id}' (kind=${weapon.kind}) must damage own Scrap at close range`
    );
  }
});

// -----------------------------------------------------------------------------
// 19. Custom Level Editor Store, SDF Sculpting, Painted Biomes & Spawning
// -----------------------------------------------------------------------------
test('CustomLevelStore saves/loads custom landscapes and TerrainPhysics replays strokes, biomes, and boulders', () => {
  const mem = {};
  const mockStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem(k, v) { mem[k] = String(v); },
  };

  const store = new CustomLevelStore(mockStorage);
  assert(store.getAll().length === 1 && store.getById(SAMPLE_CUSTOM_LEVEL.id), 'Sample custom level included by default');
  assert(!store.delete(SAMPLE_CUSTOM_LEVEL.id), 'Built-in sample level cannot be deleted');

  const draft = store.createBlank('blank', 'autumn');
  draft.name = 'Sky Bridge Citadel';
  draft.strokes.push(
    { tool: 'rect', x: 1100, y: 780, w: 320, h: 120, angle: 0, biome: 'brick' },
    { tool: 'rect', x: 1500, y: 740, w: 260, h: 40, angle: 0, biome: 'glass' },
    { tool: 'add', x: 1820, y: 780, r: 95, biome: 'snow_ice' },
    { tool: 'erase', x: 1100, y: 790, r: 44 }
  );
  draft.boulders.push({ x: 1180, y: 710, rx: 28, ry: 22, variant: 1, seed: 555 });
  draft.lights.push({ kind: 'tiki', x: 1820, y: 685, flipX: false });
  draft.props.push({ propId: 'tree_snow_pine', x: 1860, y: 690, scale: 0.9, flipX: false });

  const saved = store.save(draft);
  const store2 = new CustomLevelStore(mockStorage);
  const reloaded = store2.getById(saved.id);
  assert(reloaded && reloaded.name === 'Sky Bridge Citadel', 'Custom level persists across store reload');
  assert(reloaded.strokes.length === 4 && reloaded.boulders.length === 1 && reloaded.lights.length === 1, 'All custom strokes, boulders & lights persisted');

  // Build real TerrainPhysics from the reloaded custom level!
  const terrain = new TerrainPhysics(4242, {
    layout: 'custom_level',
    customLevel: reloaded,
    themeId: reloaded.themeId,
    biomeMix: 'meadow_classic',
  });
  assert(terrain.isSolid(1000, 780), 'Painted brick platform is solid');
  assert(!terrain.isSolid(1100, 790), 'Erased swiss-cheese hole inside platform is open air');
  assert(terrain.isSolid(1500, 740) && terrain.getBiomeAt(1500, 740) === 'glass', 'Painted glass bridge is solid and tagged glass');
  assert(terrain.hasGlassBiome(), 'hasGlassBiome detects painted glass');
  assert(terrain.getBiomeAt(1820, 780) === 'snow_ice', 'Painted snow_ice brush sets biome accurately');
  assert(terrain.isSolid(1180, 710) && terrain.solidOutcrops.length === 1, 'Placed boulder is solid and destructible');

  // Verify teams spawn safely on the custom sculpted terrain!
  const spawns = terrain.findMultiTeamSpawnPoints([
    { slotId: 'teamA', count: 2, spread: 0.85 },
    { slotId: 'teamB', count: 2, spread: 0.85 },
  ]);
  assert(spawns.teamA.length === 2 && spawns.teamB.length === 2, 'Teams spawn cleanly on custom level');
  assert(store2.delete(saved.id) && !store2.getById(saved.id), 'Saved custom level deletes cleanly');
});

// -----------------------------------------------------------------------------
// 20. Live Scrap Physics Ragdoll on Tumble / Fall Collisions
// -----------------------------------------------------------------------------
test('createScrapRagdoll simulates articulated terrain impacts, slope flops, explosion filtering, and clean settling', () => {
  const flatGroundY = 560;
  const terrain = makeAnalyticTerrain({ floorY: flatGroundY });
  const world = new PhysicsWorld({ gravity: 520, waterY: 900, terrain });

  const startX = 480;
  const startY = 470;
  const blueprint = {
    species: 'capybara',
    locomotion: 'quadruped',
    parts: [
      { name: 'body', kind: 'body', x: startX, y: startY, rotation: 0.2, worldW: 28, worldH: 20, mass: 2.4 },
      { name: 'head', kind: 'head', x: startX + 16, y: startY - 12, rotation: 0.2, worldW: 20, worldH: 18, mass: 1.5 },
      { name: 'tail', kind: 'tail', x: startX - 15, y: startY - 2, rotation: 0.1, worldW: 10, worldH: 8, mass: 0.5 },
      { name: 'bBackLeg', kind: 'limb', x: startX - 9, y: startY + 13, rotation: 0, worldW: 8, worldH: 14, mass: 0.8 },
      { name: 'fFrontLeg', kind: 'limb', x: startX + 9, y: startY + 13, rotation: 0, worldW: 8, worldH: 14, mass: 0.8 },
    ],
    joints: [
      { bodyA: 'body', bodyB: 'head', kind: 'neck', worldAnchor: { x: startX + 10, y: startY - 6 } },
      { bodyA: 'body', bodyB: 'tail', kind: 'tail', worldAnchor: { x: startX - 12, y: startY - 1 } },
      { bodyA: 'body', bodyB: 'bBackLeg', kind: 'limb', worldAnchor: { x: startX - 9, y: startY + 8 } },
      { bodyA: 'body', bodyB: 'fFrontLeg', kind: 'limb', worldAnchor: { x: startX + 9, y: startY + 8 } },
    ],
  };

  let terrainImpacts = 0;
  let maxImpactSpeed = 0;
  const ragdoll = createCharacterRagdoll(world, blueprint, {
    vx: 165,
    vy: 260,
    omega: 4.5,
    characterId: 'test_character_1',
    onTerrainImpact: (_name, _body, info) => {
      terrainImpacts++;
      if (info.impactSpeed > maxImpactSpeed) maxImpactSpeed = info.impactSpeed;
    },
  });

  assert(ragdoll && ragdoll.parts.length === 5 && ragdoll.joints.length === 4, 'Scrap ragdoll created with all articulated parts & revolute joints');
  const root = ragdoll.getRootBody();
  assert(root && root.label === 'body' && root.userData?.isLiveCharacterRagdoll, 'Root torso tagged as live Scrap ragdoll');

  // Verify explosion filter skips live ragdoll bodies when requested while still blasting normal debris!
  const debris = world.addBody(
    new RigidBody({
      x: startX + 12,
      y: startY,
      vx: 0,
      vy: 0,
      mass: 1.0,
      shape: new CircleShape(6),
      category: CAT_DEBRIS,
    })
  );
  const rootVxBefore = root.vx;
  world.applyExplosion(startX, startY + 10, 90, {
    force: 220,
    upwardBias: 80,
    filter: (b) => !b.userData?.isLiveCharacterRagdoll,
  });
  assert(Math.abs(root.vx - rootVxBefore) < 0.01, 'Explosion filter cleanly excludes live Scrap ragdoll from double impulse');
  assert(Math.hypot(debris.vx, debris.vy) > 40, 'Non-ragdoll debris still receives explosion blast');
  world.removeBody(debris);

  // Simulate falling impact, tumbling across floor, and settling to rest
  for (let i = 0; i < 360; i++) {
    world.stepFixed(1 / 60);
  }

  assert(terrainImpacts > 0 && maxImpactSpeed > 80, `Ragdoll registered terrain impact(s) (count=${terrainImpacts}, maxSpeed=${maxImpactSpeed.toFixed(1)})`);
  assert(ragdoll.getActiveJointCount() === 4, 'Live Scrap ragdoll joints stay intact without breaking');
  assert(ragdoll.isRestingOnTerrain(terrain), 'Ragdoll comes to rest on terrain');
  assert(root.y < flatGroundY && root.y > flatGroundY - 45, `Ragdoll torso rests cleanly above floor (y=${root.y.toFixed(1)})`);

  // Verify head remains tightly anchored to body via neck joint (no drift/explosion)
  const head = ragdoll.getPart('head');
  const headBodyDist = Math.hypot(head.x - root.x, head.y - root.y);
  assert(headBodyDist < 34, `Head stays cleanly connected to torso after tumble (dist=${headBodyDist.toFixed(1)})`);

  const { linear } = ragdoll.getMaxPartSpeed();
  assert(linear < RAGDOLL_CONFIG.SETTLE_SPEED_EPS, `Ragdoll settled below recovery threshold (linear=${linear.toFixed(1)})`);

  // Blast velocity helper wakes ragdoll cleanly if struck again mid-ragdoll
  ragdoll.applyBlastVelocity(180, -240, 4.0);
  assert(!root.sleeping && root.vy < -180, 'applyBlastVelocity wakes and launches live ragdoll');
  ragdoll.destroy();
  assert(world.bodies.length === 0 && world.joints.length === 0, 'Ragdoll destroy cleanly removes all bodies and joints');
});

test('CharacterController emits wall, ceiling, and fall impact telemetry for ragdoll triggers without false-triggering normal jumps', () => {
  const wallX = 520;
  const floorY = 600;
  const ceilY = 300;
  const boxTerrain = {
    width: 1200,
    height: 900,
    waterY: 850,
    sampleField(x, y) {
      const dFloor = y - floorY;
      const dWall = x - wallX;
      const dCeil = ceilY - y;
      return Math.max(dFloor, dWall, dCeil);
    },
    isSolid(x, y) {
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
      return y >= floorY || x >= wallX || y <= ceilY;
    },
    findGroundNear(x, y, maxStepUp = 12, maxDropDown = 16) {
      if (x >= wallX) return null;
      if (y - floorY <= maxStepUp && floorY - y <= maxDropDown) return floorY;
      return null;
    },
    getSurfaceNormal(x, y) {
      if (x >= wallX - 2) return { x: -1, y: 0 };
      if (y <= ceilY + 2) return { x: 0, y: 1 };
      return { x: 0, y: -1 };
    },
    getBiomeDefAt() {
      return BIOME_DEFINITIONS.grass;
    },
  };

  const world = new PhysicsWorld({ gravity: 520, waterY: 850, terrain: boxTerrain });
  const ctrl = world.characterController;
  const hull = {
    halfW: 12,
    stanceHalfW: 10,
    height: 36,
    centerYOffset: 18,
    slices: [
      { yFromFeet: 10, left: -10, right: 10 },
      { yFromFeet: 24, left: -11, right: 11 },
    ],
  };

  // 1. Tumbling Scrap flying horizontally into a vertical wall -> hitWall = true!
  const wallCh = {
    x: 470,
    y: 520,
    vx: 280,
    vy: 20,
    facing: 1,
    alive: true,
    grounded: false,
    isKnocked: true,
    isTumbling: false,
    fallStartY: 520,
    hull,
  };
  let wallEvent = null;
  for (let i = 0; i < 30 && !wallEvent; i++) {
    const ev = ctrl.stepCharacter(wallCh, 1 / 60, { characters: [wallCh] });
    if (ev.hitWall) wallEvent = ev;
  }
  assert(wallEvent && wallEvent.impactSpeed > 180 && wallEvent.impactNormalX === -1, 'Tumbling wall collision emits hitWall telemetry');

  // 2. Normal flat-ground jump lands below ragdoll fall threshold (no false ragdoll!) and covers 2x horizontal distance
  const jumpStartX = 150;
  const jumpCh = {
    x: jumpStartX,
    y: floorY - 3,
    vx: CHARACTER_JUMP_VX,
    vy: CHARACTER_JUMP_VY,
    facing: 1,
    alive: true,
    grounded: false,
    isKnocked: false,
    isTumbling: false,
    fallStartY: floorY,
    hull,
  };
  let jumpLand = null;
  for (let i = 0; i < 120 && !jumpLand; i++) {
    const ev = ctrl.stepCharacter(jumpCh, 1 / 60, { characters: [jumpCh] });
    if (ev.landed) jumpLand = ev;
  }
  assert(
    jumpLand &&
      jumpLand.fallDist < RAGDOLL_CONFIG.FALL_DIST_TRIGGER_PX &&
      jumpLand.impactVy < RAGDOLL_CONFIG.FALL_IMPACT_VY_TRIGGER,
    `Normal jump stays below ragdoll trigger (fallDist=${jumpLand?.fallDist?.toFixed(1)}, impactVy=${jumpLand?.impactVy?.toFixed(1)})`
  );
  const jumpHorizDist = jumpCh.x - jumpStartX;
  assert(
    jumpHorizDist >= 220 && jumpHorizDist <= 265,
    `Regular jump covers doubled horizontal distance (~234px, got ${jumpHorizDist.toFixed(1)}px)`
  );

  // 3. Falling from a 120px high ledge triggers fallDist >= FALL_DIST_TRIGGER_PX!
  const fallCh = {
    x: 300,
    y: floorY - 120,
    vx: 40,
    vy: 10,
    facing: 1,
    alive: true,
    grounded: false,
    isKnocked: false,
    isTumbling: false,
    fallStartY: floorY - 120,
    hull,
  };
  let fallLand = null;
  for (let i = 0; i < 120 && !fallLand; i++) {
    const ev = ctrl.stepCharacter(fallCh, 1 / 60, { characters: [fallCh] });
    if (ev.landed) fallLand = ev;
  }
  assert(
    fallLand && fallLand.fallDist >= RAGDOLL_CONFIG.FALL_DIST_TRIGGER_PX && fallLand.impactVy > 300,
    `Cliff fall triggers ragdoll impact criteria (fallDist=${fallLand?.fallDist?.toFixed(1)}, impactVy=${fallLand?.impactVy?.toFixed(1)})`
  );
});

// -----------------------------------------------------------------------------
// 21. Uniform Roughly-Square Scrap Collision Hull Configuration
// -----------------------------------------------------------------------------
test('SCRAP_HULL_CONFIG defines a uniform roughly-square collision envelope across all species', () => {
  const width = CHARACTER_HULL_CONFIG.HALF_W * 2;
  const height = CHARACTER_HULL_CONFIG.HEIGHT;
  const aspect = width / height;
  assert(
    aspect >= 0.9 && aspect <= 1.1,
    `Uniform Scrap hull is roughly square (width=${width}, height=${height}, aspect=${aspect.toFixed(2)})`
  );
  assert(
    CHARACTER_HULL_CONFIG.STANCE_HALF_W >= 10 && CHARACTER_HULL_CONFIG.STANCE_HALF_W <= CHARACTER_HULL_CONFIG.HALF_W,
    'Stance width sits cleanly inside collision half-width'
  );
  assert(
    CHARACTER_HULL_CONFIG.SLICE_SPECS.length >= 4 &&
      CHARACTER_HULL_CONFIG.SLICE_SPECS.every((s) => s.yFromFeet > 0 && s.yFromFeet < height && s.halfW <= CHARACTER_HULL_CONFIG.HALF_W),
    'All horizontal hull slices stay within the uniform square envelope'
  );
});

test('Walking traverses sharp bumps and steep 72° slopes cleanly, blocking only completely vertical walls', () => {
  const uniformHull = {
    halfW: CHARACTER_HULL_CONFIG.HALF_W,
    stanceHalfW: CHARACTER_HULL_CONFIG.STANCE_HALF_W,
    height: CHARACTER_HULL_CONFIG.HEIGHT,
    centerYOffset: CHARACTER_HULL_CONFIG.CENTER_Y_OFFSET,
    slices: CHARACTER_HULL_CONFIG.SLICE_SPECS.map((s) => ({
      yFromFeet: s.yFromFeet,
      left: -s.halfW,
      right: s.halfW,
    })),
  };

  // Terrain with:
  //  - Sharp 10px bump at x=340
  //  - Steep 72° ramp (tan 72° ≈ 3.08) from x=430..475 (climbs 138px vertically!)
  //  - Flat plateau x=475..560
  //  - Completely vertical 90° wall rising 120px at x=560!
  const surfaceYAt = (x) => {
    const distBump = Math.abs(x - 340);
    const bump = distBump < 8 ? 10 * (1 - distBump / 8) : 0;
    const ramp = x > 430 ? Math.min(138, (x - 430) * 3.08) : 0;
    const wall = x >= 560 ? 120 : 0;
    return 560 - bump - ramp - wall;
  };

  const bumpyTerrain = {
    width: 1200,
    height: 900,
    waterY: 850,
    sampleField(x, y) {
      return y - surfaceYAt(x);
    },
    isSolid(x, y) {
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
      return y >= surfaceYAt(x);
    },
    findGroundNear(x, y, maxStepUp = 13, maxDropDown = 16) {
      const sy = surfaceYAt(x);
      if (y - sy <= maxStepUp && sy - y <= maxDropDown) return sy;
      return null;
    },
    getSurfaceNormal(x) {
      const dy = surfaceYAt(x + 1) - surfaceYAt(x - 1);
      const len = Math.hypot(dy, 2) || 1;
      return { x: dy / len, y: -2 / len };
    },
    getBiomeDefAt() {
      return BIOME_DEFINITIONS.grass;
    },
  };

  const world = new PhysicsWorld({ gravity: 520, waterY: 850, terrain: bumpyTerrain });
  const ctrl = world.characterController;

  const ch = {
    x: 280,
    y: surfaceYAt(280),
    vx: 0,
    vy: 0,
    slideVx: 0,
    facing: 1,
    alive: true,
    grounded: true,
    isKnocked: false,
    isTumbling: false,
    isSliding: false,
    isWalkingNow: false,
    fallStartY: surfaceYAt(280),
    hull: uniformHull,
  };

  // Walk right for 3.2s — must clear the bump at x=340, climb the entire 72° slope (430..475),
  // traverse the top plateau, and stop cleanly at the completely vertical 90° wall at x=560!
  for (let i = 0; i < 192; i++) {
    const res = ctrl.walkCharacter(ch, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, maxStep: 12, characters: [ch] });
    ch.isWalkingNow = res.moved;
    ctrl.stepCharacter(ch, 1 / 60, { maxStep: 12, characters: [ch] });
  }
  assert(
    ch.x > 520 && ch.y < 430,
    `Character cleared bump and climbed steep 72° slope onto plateau (reached x=${ch.x.toFixed(1)}, y=${ch.y.toFixed(1)})`
  );
  assert(
    ch.x <= 562,
    `Character is cleanly blocked by the completely vertical 90° cliff wall at x=560 (stopped at x=${ch.x.toFixed(1)})`
  );
});

// -----------------------------------------------------------------------------
// 22. Frame-Rate-Independent Day/Night Cycle Timing
// -----------------------------------------------------------------------------
test('stepDayNightPhase advances identically across 15 FPS, 60 FPS, and 144 FPS with constant bounded speed', () => {
  const simulate = (fps, totalSec, opts) => {
    const dt = 1 / fps;
    const steps = Math.round(totalSec * fps);
    let state = { dayPhase: opts.startPhase, targetDayPhase: opts.targetPhase };
    for (let i = 0; i < steps; i++) {
      state = stepDayNightPhase({
        ...opts,
        dayPhase: state.dayPhase,
        targetDayPhase: state.targetDayPhase,
        rawDt: dt,
      });
    }
    return state.dayPhase;
  };

  // 1. Title screen drift over 5 seconds: identical at 15, 60, and 144 FPS
  const title15 = simulate(15, 5, { startPhase: 0.12, targetPhase: 0.12, matchRunning: false });
  const title60 = simulate(60, 5, { startPhase: 0.12, targetPhase: 0.12, matchRunning: false });
  const title144 = simulate(144, 5, { startPhase: 0.12, targetPhase: 0.12, matchRunning: false });
  assert(
    Math.abs(title15 - title60) < 1e-6 && Math.abs(title60 - title144) < 1e-6,
    `Title drift is frame-rate invariant (15fps=${title15.toFixed(5)}, 60fps=${title60.toFixed(5)}, 144fps=${title144.toFixed(5)})`
  );

  // 2. Match cycle advances at a single constant velocity across 15, 60, and 144 FPS with ZERO turn-boundary jumps
  const matchOpts = {
    startPhase: 0.15,
    targetPhase: 0.15,
    matchRunning: true,
    cycleTurns: 4,
  };
  const m15 = simulate(15, 4.0, matchOpts);
  const m60 = simulate(60, 4.0, matchOpts);
  const m144 = simulate(144, 4.0, matchOpts);
  const expected = 0.15 + 4.0 / (4 * TURN_CONFIG.MATCH_DAY_SEC_PER_TURN);
  assert(
    Math.abs(m15 - expected) < 1e-5 && Math.abs(m60 - expected) < 1e-5 && Math.abs(m144 - expected) < 1e-5,
    `Match cycle moves at constant frame-rate-independent velocity (m15=${m15.toFixed(5)}, m60=${m60.toFixed(5)}, m144=${m144.toFixed(5)}, exp=${expected.toFixed(5)})`
  );
  // Frozen cycle (cycleTurns = 0) stays completely stationary
  const frozen = simulate(60, 5.0, { ...matchOpts, cycleTurns: 0 });
  assertNear(frozen, 0.15, 1e-6, 'Frozen day/night cycle (cycleTurns=0) remains completely still');

  // 3. Editor preview exponential blend: identical at 15, 60, and 144 FPS
  const edOpts = { startPhase: 0.18, targetPhase: 0.76, isEditorMode: true, editorTargetPhase: 0.76 };
  const e15 = simulate(15, 1.0, edOpts);
  const e60 = simulate(60, 1.0, edOpts);
  const e144 = simulate(144, 1.0, edOpts);
  assert(
    Math.abs(e15 - e60) < 1e-5 && Math.abs(e60 - e144) < 1e-5,
    `Editor preview blend is frame-rate invariant (15fps=${e15.toFixed(5)}, 60fps=${e60.toFixed(5)}, 144fps=${e144.toFixed(5)})`
  );
});

// -----------------------------------------------------------------------------
// 23. Full-Power Charged Weapon Cross-Map Range
// -----------------------------------------------------------------------------
test('All charged offensive weapons exceed standard deathmatch map width (WORLD_W) at full power with zero wind', () => {
  const seen = new Set();
  let checked = 0;
  for (const sp of ALL_SPECIES_IDS) {
    for (const w of getWeaponsForSpecies(sp)) {
      if (seen.has(w.id)) continue;
      seen.add(w.id);
      const isChargedOffensive =
        !w.utility &&
        !w.instantFire &&
        !w.targetMap &&
        w.kind !== 'mine' &&
        w.kind !== 'melee' &&
        w.kind !== 'walker' &&
        Number.isFinite(w.maxSpeed);
      if (!isChargedOffensive) continue;

      const g = GRAVITY * (w.gravityFactor ?? 1.0);
      const maxRange = (w.maxSpeed * w.maxSpeed) / g;
      assert(
        maxRange > WORLD_W,
        `Charged weapon '${w.id}' full-power range (${Math.round(maxRange)}px) must exceed WORLD_W (${WORLD_W}px)`
      );
      checked++;
    }
  }
  assert(checked >= 19, `Verified all ${checked} charged offensive weapons cover full map end-to-end`);
});

// -----------------------------------------------------------------------------
// 24. Quadruped Sitting Aim Pose Ground Alignment (Flat & Sloped Terrain)
// -----------------------------------------------------------------------------
test('Sitting aiming quadrupeds never overlap flat or sloped terrain for either facing direction', () => {
  const pivotX = 70;
  const pivotY = 64;
  const footY = 112;
  const effScaleY = 0.48;
  const groundY0 = 400;
  const characterX = 500;

  // Representative hind foot (rear-most lowest point in local art coords relative to pivot)
  const hindLocalX = -32;
  const hindLocalY = footY - pivotY; // +48 art px below pivot
  const sitTilt = QUADRUPED_SIT_CONFIG.TILT_RAD;
  const rotatedHindY =
    hindLocalX * Math.sin(sitTilt) + hindLocalY * Math.cos(sitTilt);
  const sitFootY = Math.max(footY, pivotY + rotatedHindY);
  assert(
    sitFootY > footY,
    `Tilting back onto hind legs lowers rear foot below standing footY (${sitFootY.toFixed(1)} > ${footY})`
  );

  for (const groundAngle of [-0.45, -0.2, 0, 0.2, 0.45]) {
    const slopeTan = Math.tan(groundAngle);
    for (const facing of [-1, 1]) {
      for (const sitBlend of [0, 0.5, 1]) {
        const centerY = computeGroundedRigCenterY({
          y: groundY0,
          pivotY,
          footY,
          sitFootY,
          effScaleY,
          groundAngle,
          sitBlend,
          terrainSitLift: 0,
        });

        const totalRot = groundAngle + sitTilt * sitBlend * facing;
        const c = Math.cos(totalRot);
        const s = Math.sin(totalRot);
        const sx = hindLocalX * effScaleY * facing;
        const sy = hindLocalY * effScaleY;
        const wx = characterX + sx * c - sy * s;
        const wy = centerY + sx * s + sy * c;
        const terrainLineY = groundY0 + (wx - characterX) * slopeTan;

        assert(
          wy <= terrainLineY + 0.05,
          `No terrain overlap at angle=${groundAngle}, facing=${facing}, sit=${sitBlend} (footY=${wy.toFixed(2)} vs ground=${terrainLineY.toFixed(2)})`
        );
        if (sitBlend === 1) {
          assert(
            terrainLineY - wy <= 1.6,
            `Sitting hind foot stays planted cleanly on surface without floating (gap=${(terrainLineY - wy).toFixed(2)}px)`
          );
        }
      }
    }
  }

  // Concave crater lift shifts sitting centerY upward by exact terrainSitLift at sitBlend=1
  const flatCenterY = computeGroundedRigCenterY({
    y: groundY0,
    pivotY,
    footY,
    sitFootY,
    effScaleY,
    groundAngle: 0,
    sitBlend: 1,
    terrainSitLift: 0,
  });
  const craterCenterY = computeGroundedRigCenterY({
    y: groundY0,
    pivotY,
    footY,
    sitFootY,
    effScaleY,
    groundAngle: 0,
    sitBlend: 1,
    terrainSitLift: 4.5,
  });
  assertNear(flatCenterY - craterCenterY, 4.5, 1e-6, 'Concave terrain lift raises sitting rig cleanly');
});

// -----------------------------------------------------------------------------
// 25. Procedural Lo-Fi Hip-Hop Music Themes & Subtle Adaptive Mood Morphing
// -----------------------------------------------------------------------------
test('Procedural lo-fi music defines 8 chill themes and morphs subtly on balance, big damage, and low HP', () => {
  // 1. Validate all 8 full-length multi-section lo-fi themes (A, B, Bridge — ~5 to 6.5 min each!)
  assert(LOFI_THEMES.length === 8, `Expected 8 distinct lo-fi themes, got ${LOFI_THEMES.length}`);
  assert(
    TOTAL_SONG_BARS >= 96 && LOFI_SONG_ARRANGEMENT.some((s) => s.part === 'A') &&
      LOFI_SONG_ARRANGEMENT.some((s) => s.part === 'B') &&
      LOFI_SONG_ARRANGEMENT.some((s) => s.part === 'bridge'),
    `Song arrangement spans ${TOTAL_SONG_BARS} bars across A, B, and Bridge sections`
  );
  const posBridge = resolveSongPosition(56);
  assert(posBridge.section.part === 'bridge', `Bar 56 resolves into Bridge section (got ${posBridge.section.id})`);

  const ids = new Set();
  for (const th of LOFI_THEMES) {
    assert(!ids.has(th.id), `Duplicate theme id: ${th.id}`);
    ids.add(th.id);
    assert(th.bpm >= 66 && th.bpm <= 86, `Theme ${th.id} BPM (${th.bpm}) stays in chill lo-fi range`);
    const durSec = getLofiSongDurationSec(th);
    assert(
      durSec >= 240 && durSec <= 480,
      `Theme ${th.id} full arrangement duration (${(durSec / 60).toFixed(1)} min) sits in 4–8 minute target range`
    );
    for (const partKey of ['A', 'B', 'bridge']) {
      const sec = th.sections[partKey];
      assert(
        sec && sec.chords.length === 8 && sec.dramaticChords.length === 8,
        `Theme ${th.id}.${partKey} has 8-bar standard & dramatic chord progressions`
      );
      const uniqueBars = new Set(sec.melody.map((m) => m.bar));
      const minBars = partKey === 'bridge' ? 14 : 7;
      assert(
        uniqueBars.size >= minBars,
        `Theme ${th.id}.${partKey} melody spans across ${uniqueBars.size} bars (non-repetitive multi-bar phrase)`
      );
    }
    assert(
      th.sections.A.chords[0].bass !== th.sections.B.chords[0].bass ||
        th.sections.A.chords[0].notes.join(',') !== th.sections.B.chords[0].notes.join(','),
      `Theme ${th.id} varies chord progression between A and B sections`
    );
    assert(
      th.drums.kick.length === 16 &&
        th.drums.chorusKick.length === 16 &&
        th.drums.snare.length === 16 &&
        th.drums.hat.length === 16 &&
        th.drums.ghostHat.length === 16,
      `Theme ${th.id} defines 16-step verse & chorus drum grids`
    );
  }

  const runMood = (startState, snapshot, seconds) => {
    let st = { ...startState };
    const steps = Math.round(seconds * 20);
    for (let i = 0; i < steps; i++) {
      st = stepLofiMoodState(st, snapshot, 0.05);
    }
    return st;
  };

  // 2. Evenly balanced healthy teams -> relaxed low intensity, zero drama
  const balancedSnap = {
    matchRunning: true,
    teamHealthRatios: [0.85, 0.84],
    lowestTeamAliveCount: 4,
    turnTimer: 35,
  };
  const balanced = runMood(createInitialLofiMoodState(), balancedSnap, 12);
  assert(
    balanced.intensity >= 0.16 && balanced.intensity <= 0.28 && balanced.drama < 0.05,
    `Evenly balanced teams stay low-intensity & chill (int=${balanced.intensity.toFixed(2)}, drama=${balanced.drama.toFixed(2)})`
  );
  assert(balanced.padLevel === 0, 'Dramatic string pad stays silent when teams are healthy');

  // 3. Large turn damage + KO -> subtle intensity surge (staying within chill tempo), then decays back down
  let damagedStart = { ...balanced };
  damagedStart.damageSurge = applyDamageToLofiSurge(damagedStart.damageSurge, 95, true);
  const surged = runMood(damagedStart, balancedSnap, 3.0);
  assert(
    surged.intensity > balanced.intensity + 0.25 &&
      surged.drumDensity > balanced.drumDensity + 0.18 &&
      surged.filterHz > balanced.filterHz + 250,
    `Big turn damage gently lifts intensity, drum density & warmth (int=${surged.intensity.toFixed(2)}, filter=${Math.round(surged.filterHz)}Hz)`
  );
  assert(
    surged.tempoScale <= 1 + LOFI_MOOD_CONFIG.TEMPO_MAX_LIFT_RATIO + 1e-6,
    `Tempo stays subtly chill even during intensity peaks (tempoScale=${surged.tempoScale.toFixed(4)})`
  );
  const cooled = runMood(surged, balancedSnap, 36.0);
  assert(
    cooled.intensity < surged.intensity - 0.18,
    `Intensity decays smoothly back toward chill baseline after calm turns (cooled=${cooled.intensity.toFixed(2)})`
  );

  // 4. Team down to its last bits of health -> subtle dramatic morph (dramatic chords + tape string pad)
  const lowHpSnap = {
    matchRunning: true,
    teamHealthRatios: [0.68, 0.11],
    lowestTeamAliveCount: 1,
    turnTimer: 30,
  };
  const dramatic = runMood(balanced, lowHpSnap, 14.0);
  assert(
    dramatic.drama >= 0.72 && dramatic.padLevel >= 0.55,
    `Low-HP final-stand triggers dramatic morph & string pad (drama=${dramatic.drama.toFixed(2)}, pad=${dramatic.padLevel.toFixed(2)})`
  );
  const th0 = LOFI_THEMES[0];
  assert(
    selectChordForBar(th0, 0, balanced.drama, 'A') === th0.sections.A.chords[0] &&
      selectChordForBar(th0, 0, dramatic.drama, 'A') === th0.sections.A.dramaticChords[0] &&
      selectChordForBar(th0, 0, balanced.drama, 'B') === th0.sections.B.chords[0] &&
      selectChordForBar(th0, 0, balanced.drama, 'bridge') === th0.sections.bridge.chords[0],
    'Harmonic progression varies across A, B, and Bridge and morphs into dramatic voicings at high drama'
  );

  // 5. Pause gently muffles filter cutoff for warm next-room lo-fi pause feel
  const paused = runMood(surged, { ...balancedSnap, isPaused: true }, 1.5);
  assert(
    paused.filterHz < 900 && paused.pauseDuck > 0.9,
    `Pause smoothly muffles filter (filterHz=${Math.round(paused.filterHz)}Hz)`
  );
});

// -----------------------------------------------------------------------------
// 26. Ragdoll-to-Idle Get-Up Recovery Animation Interpolation
// -----------------------------------------------------------------------------
test('Ragdoll-to-idle recovery smoothly staggers limbs, uses shortest-arc unroll, and lands snap-free', () => {
  const from = { x: 420, y: 506, angle: Math.PI * 2 + 1.4 }; // Spun 1 full turn + 80° slumped
  const to = { x: 426, y: 486, angle: 0.08 }; // Standing upright on gentle slope

  // 1. Exact snap-free endpoints at progress=0 and progress=1
  const p0 = computeRagdollRecoveryPartPose(from, to, 'body', 0);
  const p1 = computeRagdollRecoveryPartPose(from, to, 'body', 1);
  assertNear(p0.x, from.x, 1e-6, 'Start X matches exact slumped ragdoll part X');
  assertNear(p0.y, from.y, 1e-6, 'Start Y matches exact slumped ragdoll part Y');
  assertNear(p0.angle, from.angle, 1e-6, 'Start angle matches exact slumped ragdoll part angle');
  assertNear(p1.x, to.x, 1e-6, 'End X matches exact standing idle rig X');
  assertNear(p1.y, to.y, 1e-6, 'End Y matches exact standing idle rig Y');
  assertNear(p1.angle, to.angle, 1e-6, 'End angle matches exact standing idle rig angle');

  // 2. Shortest-arc rotation never helicopter-spins across wrapped multiples of 2π
  const midBody = computeRagdollRecoveryPartPose(from, to, 'body', 0.45);
  assert(
    Math.abs(midBody.angle - from.angle) < Math.PI,
    `Mid-recovery rotates along shortest arc (delta=${Math.abs(midBody.angle - from.angle).toFixed(2)} rad)`
  );

  // 3. Upward paper-pop hop lifts torso above straight linear chord mid-standup
  const linearMidY = (from.y + to.y) * 0.5;
  assert(
    midBody.y < linearMidY,
    `Torso rises with upward stand-up hop arc (midY=${midBody.y.toFixed(1)} < linear=${linearMidY.toFixed(1)})`
  );

  // 4. Staggered choreography: legs plant earlier than head follow-through
  const legTiming = getRagdollRecoveryPartTiming('fBackLeg');
  const headTiming = getRagdollRecoveryPartTiming('head');
  assert(
    legTiming.start < headTiming.start && legTiming.end < headTiming.end,
    'Legs tuck and plant ahead of head follow-through'
  );
  const earlyLeg = computeRagdollRecoveryPartPose(from, to, 'legFront', 0.15);
  const earlyHead = computeRagdollRecoveryPartPose(from, to, 'head', 0.15);
  assert(
    earlyLeg.x > from.x + 1.0 && Math.abs(earlyHead.x - from.x) < 1e-6,
    'At 15% progress, legs are already moving into stance while head trails cleanly'
  );
});

// -----------------------------------------------------------------------------
// 27. Sky Bird Perch Contact & World-Space Sprite Transform
// -----------------------------------------------------------------------------
test('Sky bird perch measurement locates solid prop tops, ignores shadows/tips, and aligns feet flush', () => {
  const makeRgba = (w, h, fillFn) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const alpha = fillFn(x, y);
        if (alpha > 0) {
          const i = (y * w + x) * 4;
          data[i] = 180;
          data[i + 1] = 140;
          data[i + 2] = 100;
          data[i + 3] = alpha;
        }
      }
    }
    return data;
  };

  // 1. Low flat stump (top starts at y=20 of 48px height, with faint drop shadow above at y=16)
  const stumpW = 66;
  const stumpH = 48;
  const stumpBuf = makeRgba(stumpW, stumpH, (x, y) => {
    if (y >= 16 && y < 20 && x >= 15 && x <= 50) return 40; // faint shadow ignored
    if (y >= 20 && y <= 45 && x >= 16 && x <= 49) return 255; // solid wood stump
    return 0;
  });
  const stumpPt = measurePerchPointFromPixels(stumpBuf, stumpW, stumpH);
  assertNear(stumpPt.normX, 0.5, 0.03, 'Stump perch X centered on flat rim');
  assertNear(stumpPt.normY, (20 + 2) / stumpH, 0.02, 'Stump perch Y touches actual stump top (not floating)');

  // 2. Asymmetric streetlamp with lamp roof shifted right (x=36..56, y=10..20)
  const lampW = 66;
  const lampH = 132;
  const lampBuf = makeRgba(lampW, lampH, (x, y) => {
    if (y >= 10 && y <= 20 && x >= 36 && x <= 56) return 255; // right-shifted lamp cap
    if (y >= 20 && y <= 126 && x >= 28 && x <= 36) return 255; // pole
    return 0;
  });
  const lampPt = measurePerchPointFromPixels(lampBuf, lampW, lampH);
  assert(lampPt.normX > 0.65, `Asymmetric lamp perch X tracks lamp cap (normX=${lampPt.normX.toFixed(2)})`);
  assertNear(lampPt.normY, (10 + 2) / lampH, 0.02, 'Lamp perch Y touches cap');

  // 3. Bird perch sprite bottom toe measurement
  const birdW = 66;
  const birdH = 51;
  const birdBuf = makeRgba(birdW, birdH, (x, y) => {
    if (y >= 10 && y <= 38 && x >= 22 && x <= 46) return 255; // body
    if (y >= 39 && y <= 47 && (x === 31 || x === 39)) return 255; // legs
    if (y === 48 && ((x >= 28 && x <= 34) || (x >= 36 && x <= 42))) return 255; // toes at y=48
    return 0;
  });
  const footOy = measureFootOriginYFromPixels(birdBuf, birdW, birdH);
  assertNear(footOy, 48 / birdH, 1e-4, 'Bird foot origin locks directly to lowest solid toe row');

  // 4. World transform respects flipX and rotation accurately
  const unflipped = computeSpriteWorldPoint(
    { x: 500, y: 700, originX: 0.5, originY: 0.94, displayWidth: 44, displayHeight: 88, flipX: false, rotation: 0 },
    lampPt.normX,
    lampPt.normY
  );
  const flipped = computeSpriteWorldPoint(
    { x: 500, y: 700, originX: 0.5, originY: 0.94, displayWidth: 44, displayHeight: 88, flipX: true, rotation: 0 },
    lampPt.normX,
    lampPt.normY
  );
  assertNear(unflipped.x - 500, -(flipped.x - 500), 1e-6, 'flipX mirrors asymmetric perch X symmetrically');
  assertNear(unflipped.y, flipped.y, 1e-6, 'flipX preserves perch Y');

  const tilted = computeSpriteWorldPoint(
    { x: 500, y: 700, originX: 0.5, originY: 0.94, displayWidth: 60, displayHeight: 90, flipX: false, rotation: 0.25 },
    0.5,
    0.1
  );
  const expectedDy = (0.1 - 0.94) * 90;
  assertNear(tilted.x, 500 - expectedDy * Math.sin(0.25), 1e-6, 'Positive tilt shifts elevated perch right');
  assertNear(tilted.y, 700 + expectedDy * Math.cos(0.25), 1e-6, 'Positive tilt adjusts elevated perch Y');
});

// -----------------------------------------------------------------------------
// 28. Fix Your Timestep: Spiral-of-Death Clamp, Frame-Rate Independence & Interpolation
// -----------------------------------------------------------------------------
test('FixedTimestepLoop decouples 60 Hz physics from variable FPS and smoothly interpolates RigidBody state', () => {
  // 1. Spiral-of-death cap: a 2.0s hitch must clamp to 0.25s (15 fixed ticks @ 60 Hz)
  const hitchLoop = new FixedTimestepLoop({ fixedDt: FIXED_TIMESTEP_DT });
  const hitchRes = hitchLoop.advance(2.0, () => {});
  assert(
    hitchRes.steps === 15,
    `2.0s stall clamps to 0.25s = 15 fixed ticks (got ${hitchRes.steps})`
  );

  // 2. Identical simulation state across 30 FPS, 60 FPS, 144 FPS, and jittery frame timings over 1.0s
  const runAtSchedule = (frameDts) => {
    resetBodyIdCounter();
    const w = new PhysicsWorld({ gravity: 520, wind: 40, fixedDt: FIXED_TIMESTEP_DT });
    const body = w.addBody(
      new RigidBody({
        shape: new CircleShape(10),
        x: 100,
        y: 200,
        vx: 140,
        vy: -220,
        omega: 4.5,
        windScale: 0.5,
        collideTerrain: false,
        respondToWater: false,
      })
    );
    const loop = new FixedTimestepLoop({ fixedDt: FIXED_TIMESTEP_DT });
    let lastAlpha = 0;
    for (const dt of frameDts) {
      const r = loop.advance(dt, (fixedDt) => w.stepFixed(fixedDt));
      lastAlpha = r.alpha;
    }
    return { x: body.x, y: body.y, angle: body.angle, ticks: loop.tickCount, alpha: lastAlpha, body };
  };

  const r30 = runAtSchedule(Array(30).fill(1 / 30));
  const r60 = runAtSchedule(Array(60).fill(1 / 60));
  const r144 = runAtSchedule(Array(144).fill(1 / 144));
  const jitter = [0.008, 0.029, 0.011, 0.037, 0.015]; // sums to 0.100s -> repeat 10x = 1.0s
  const rJitter = runAtSchedule(Array.from({ length: 50 }, (_, i) => jitter[i % jitter.length]));

  assert(r30.ticks === 60 && r60.ticks === 60 && r144.ticks === 60 && rJitter.ticks === 60, 'All frame rates execute exactly 60 simulation ticks per second');
  assertNear(r30.x, r60.x, 1e-6, '30 FPS and 60 FPS produce identical X');
  assertNear(r144.y, r60.y, 1e-6, '144 FPS and 60 FPS produce identical Y');
  assertNear(rJitter.angle, r60.angle, 1e-6, 'Jittery frame schedule produces identical angle');

  // 3. Fractional remainder alpha & shortest-arc interpolation between prevState and currState
  const mid = r60.body.getInterpolatedTransform(0.5);
  assertNear(mid.x, lerp(r60.body.prevX, r60.body.x, 0.5), 1e-6, 'Interpolated X matches alpha=0.5 blend');
  assertNear(mid.y, lerp(r60.body.prevY, r60.body.y, 0.5), 1e-6, 'Interpolated Y matches alpha=0.5 blend');
  const wrapped = lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
  assertNear(Math.abs(wrapped), Math.PI, 1e-5, 'lerpAngle interpolates shortest arc across +/-PI seam');
});

// -----------------------------------------------------------------------------
// 29. Action Replay: 10-Second Rolling Window, Terrain Keyframes & Slow-Mo Sampling
// -----------------------------------------------------------------------------
test('ActionReplayRecorder keeps the last ~10 seconds of the winning turn with lossless terrain history', () => {
  const rec = new ActionReplayRecorder({ windowSec: 10.0, fixedDt: FIXED_TIMESTEP_DT });
  const initialTerrain = new Float32Array([1, 1, 1, 1]);
  rec.beginTurn(initialTerrain);

  // Simulate a 15-second winning turn (900 ticks @ 60 Hz)
  // Crater #1 happens at tick 120 (2s -> outside the final 10s window, must fold into initialField!)
  // Crater #2 happens at tick 720 (12s -> inside the final 10s window, must stay as replay event!)
  const afterCrater1 = new Float32Array([1, -1, 1, 1]);
  const afterCrater2 = new Float32Array([1, -1, -1, 1]);

  for (let tick = 0; tick < 900; tick++) {
    if (tick === 120) {
      rec.recordEvent({ tick, type: 'terrain', fieldAfter: new Float32Array(afterCrater1) });
      rec.recordEvent({ tick, type: 'explosion', x: 300, y: 500, blastRadius: 48 });
    }
    if (tick === 720) {
      rec.recordEvent({ tick, type: 'terrain', fieldAfter: new Float32Array(afterCrater2) });
      rec.recordEvent({ tick, type: 'explosion', x: 900, y: 600, blastRadius: 64 });
    }
    rec.recordFrame({
      tick,
      simTime: tick * FIXED_TIMESTEP_DT,
      characters: [{ id: 's1', x: 100 + tick * 0.5, y: 400 }],
    });
  }

  const clip = rec.finalizeClip(afterCrater2, { winnerSlot: 'teamA', winnerName: 'Paper Tigers' });
  assert(clip !== null, 'Finalized winning clip is playable');
  assert(clip.frames.length === 600, `Clip trims cleanly to 10s = 600 frames (got ${clip.frames.length})`);
  assert(clip.startTick === 300 && clip.endTick === 899, `Clip spans ticks 300..899 (got ${clip.startTick}..${clip.endTick})`);
  assertNear(clip.durationSec, 599 * FIXED_TIMESTEP_DT, 1e-4, 'Clip duration matches ~10.0s window');
  assert(
    clip.initialField[1] === -1 && clip.initialField[2] === 1,
    'Pre-window Crater #1 folded into initialField while in-window Crater #2 stays intact before replay'
  );
  assert(
    clip.events.length === 2 && clip.events[0].tick === 720 && clip.events[1].type === 'explosion',
    'Only in-window terrain & explosion events are retained for replay dispatch'
  );

  // Smooth slow-mo sampling at halfway through the 10-second highlight
  const midSample = sampleReplayClip(clip, clip.durationSec * 0.5);
  assert(!midSample.finished, 'Mid-clip sample is still playing');
  assertNear(midSample.progress, 0.5, 1e-4, 'Mid-clip progress equals 0.5');
  assert(midSample.alpha >= 0 && midSample.alpha <= 1, 'Sampled interpolation alpha is bounded in [0, 1]');

  const endSample = sampleReplayClip(clip, clip.durationSec + REPLAY_CONFIG.END_HOLD_SEC + 0.05);
  assert(endSample.finished, 'Replay finishes cleanly after end-hold freeze beat');
});

// -----------------------------------------------------------------------------
// 30. Off-Thread Asset Worker Utilities: SVG Scaling & Manifest Plan Generation
// -----------------------------------------------------------------------------
test('Asset worker utilities crisply scale SVG dimensions and build complete manifest job plans', () => {
  const sampleSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 68 82" width="68" height="82"><rect/></svg>';
  const parsed = parseSvgSize(sampleSvg);
  assert(parsed.width === 68 && parsed.height === 82, 'parseSvgSize reads root width/height');

  const scaled = scaleSvgDimensions(sampleSvg, 1.5);
  assert(scaled.width === 102 && scaled.height === 123, 'scaleSvgDimensions computes 1.5x dimensions');
  assert(
    scaled.svgText.includes('viewBox="0 0 68 82"') && scaled.svgText.includes('width="102" height="123"'),
    'scaleSvgDimensions preserves viewBox while scaling output width/height'
  );

  const mockManifest = {
    characters: {
      capybara: {
        parts: { body: 'a.svg', head: 'b.svg' },
        faces: { idle: ['f0.svg', 'f1.svg'] },
      },
    },
    accessories: {
      hat: { crown: ['h.svg'] },
    },
    field: {
      sun: ['s.svg'],
      terrain: { tree_round: ['t.svg'] },
      sky: { bird_cream_perch: ['bp.svg'], bird_cream_fly: ['bf.svg'] },
      fx: { confetti: ['c.svg'] },
    },
  };
  const mockTeams = {
    teamA: { color: '#D65A47', colorDark: '#9E3525' },
    teamB: { color: '#467C7E', colorDark: '#2C5456' },
  };
  const { frameBanks, jobs } = buildAssetManifestPlan(mockManifest, mockTeams);
  assert(jobs.length === 11, `Built exact job count for manifest plan (got ${jobs.length})`);
  const treeJob = jobs.find((j) => j.key === 'mod_terrain_tree_round_0');
  const birdPerchJob = jobs.find((j) => j.key === 'mod_sky_bird_cream_perch_0');
  assert(treeJob?.measurePerch === true, 'Terrain props flagged for off-thread perch measurement');
  assert(birdPerchJob?.measureFoot === true, 'Perched bird sprites flagged for off-thread foot measurement');
  assert(frameBanks.some(([k, v]) => k === 'mod_acc_hat_crown_teamB' && v.length === 1), 'Per-team accessory banks generated');
});

// -----------------------------------------------------------------------------
// 31. Stepped 3-Frame Walk Weapon Stow & Idle Draw Animation
// -----------------------------------------------------------------------------
test('Scraps stow held weapons in 3 crisp frames when walking and draw them back when returning to idle', () => {
  let state = { blend: 1, graceTimer: 0, stepValue: 1, visible: true };
  const stowSteps = new Set([state.stepValue]);

  // Walk for 0.20s -> must step cleanly down through intermediate frames to hidden (0)
  for (let i = 0; i < 12; i++) {
    state = stepWeaponHolsterState({
      blend: state.blend,
      graceTimer: state.graceTimer,
      dt: 1 / 60,
      isWalking: true,
    });
    stowSteps.add(Number(state.stepValue.toFixed(2)));
  }
  assert(!state.visible && state.stepValue === 0, 'Weapon fully stowed/hidden while walking');
  assert(
    stowSteps.size >= WEAPON_STOW_CONFIG.STEP_COUNT + 1,
    `Stow animation steps through 3 frames (saw ${stowSteps.size} states: ${[...stowSteps].join(', ')})`
  );

  // Stop walking -> after brief grace, draws back out in 3 frames to fully visible (1)
  const drawSteps = new Set([state.stepValue]);
  for (let i = 0; i < 18; i++) {
    state = stepWeaponHolsterState({
      blend: state.blend,
      graceTimer: state.graceTimer,
      dt: 1 / 60,
      isWalking: false,
    });
    drawSteps.add(Number(state.stepValue.toFixed(2)));
  }
  assert(state.visible && state.stepValue === 1, 'Weapon fully drawn back when returning to idle');
  assert(
    drawSteps.size >= WEAPON_STOW_CONFIG.STEP_COUNT + 1,
    `Draw animation steps through 3 frames (saw ${drawSteps.size} states: ${[...drawSteps].join(', ')})`
  );
});

// -----------------------------------------------------------------------------
// 32. Game-Loop Performance Profiler Rolling Ring-Buffer & Report Accuracy
// -----------------------------------------------------------------------------
test('PerfProfiler tracks rolling frame metrics, subsystem rankings, and discrete spikes', () => {
  const perf = new PerfProfiler({ windowSize: 16, spikeWindow: 8 });
  for (let f = 0; f < 20; f++) {
    perf.beginFrame(16.67);
    perf.begin('sim.physics');
    let acc = 0;
    for (let k = 0; k < 200; k++) acc += Math.sqrt(k + f);
    if (acc < 0) throw new Error('unreachable');
    perf.end('sim.physics');

    perf.begin('atmo.dayNight');
    perf.end('atmo.dayNight');

    perf.recordSimSteps(1, 0.5);
    perf.endFrame();
  }
  perf.recordSpike('explosion.paintCrater', 18.4);
  perf.recordSpike('explosion.paintCrater', 24.2);
  perf.setCounts({ renderer: 'WebGL', dpr: 2, canvasW: 1440, canvasH: 900, shaderCount: 3, shaderNames: ['TerrainLightShadow'] });

  const snap = perf.getSnapshot();
  assert(snap.windowFrames === 16, `Ring buffer capped at windowSize 16 (got ${snap.windowFrames})`);
  assert(snap.totalFrames === 20, `Tracked 20 total frames (got ${snap.totalFrames})`);
  assert(snap.sections.length === 2, `Tracked 2 sections (got ${snap.sections.length})`);
  assert(snap.spikes.length === 1 && snap.spikes[0].count === 2, 'Recorded 2 explosion spike samples');
  assertNear(snap.spikes[0].maxMs, 24.2, 0.01, 'Spike max preserved');
  const text = perf.formatTextReport();
  assert(text.includes('SCRAPS PERFORMANCE REPORT') && text.includes('explosion.paintCrater'), 'Formatted text report includes header & spikes');

  perf.reset();
  assert(perf.getSnapshot().totalFrames === 0, 'reset() clears counters cleanly');
});

// -----------------------------------------------------------------------------
// 33. Terrain Column-Top Cache, Flat-Array Marching Squares & O(1) Replay Ring
// -----------------------------------------------------------------------------
test('Terrain column-top cache stays conservative across craters & barriers, and Marching Squares resets cleanly', () => {
  const terrain = new TerrainPhysics(9090, { layout: 'flat_cliff', themeId: 'meadow' });
  const x = 1200;
  const topY = terrain.findTopGroundY(x);
  assert(topY !== null, 'Found ground topY');
  const cachedMin = terrain.getColumnMinY(x - 16, x + 16);
  assert(cachedMin <= topY, `Column minY (${cachedMin}) is conservative <= actual topY (${topY})`);

  // Add an elevated wooden barrier above the terrain -> column minY must move upward!
  const barrierY = topY - 110;
  terrain.addWoodenBarrier(x, barrierY, 0, 100, 20);
  const afterBarrierMin = terrain.getColumnMinY(x - 16, x + 16);
  assert(afterBarrierMin <= barrierY - 10, `Column minY updated upward for barrier (${afterBarrierMin} <= ${barrierY - 10})`);

  // Consecutive extractContours calls must be 100% deterministic (zero stale flat-array residue!)
  const loopsA = terrain.extractContours();
  const loopsB = terrain.extractContours();
  assert(loopsA.length === loopsB.length && loopsA.length > 0, 'Consecutive Marching Squares extractions match');
  assert(loopsA[0].length === loopsB[0].length, 'Primary loop vertex count matches identically');
  assertNear(loopsA[0][0].x, loopsB[0][0].x, 1e-4, 'Vertex X matches identically');
  assertNear(loopsA[0][0].y, loopsB[0][0].y, 1e-4, 'Vertex Y matches identically');
});

// -----------------------------------------------------------------------------
// 34. GPU Quality Presets & Aspect-Preserving Render Buffer Scaling
// -----------------------------------------------------------------------------
test('computeRenderBufferSize preserves aspect ratio while capping GPU pixels across High/Balanced/Fast presets', () => {
  const winW = 1920;
  const winH = 1080;
  const high = computeRenderBufferSize(winW, winH, 'high');
  const bal = computeRenderBufferSize(winW, winH, 'balanced');
  const fast = computeRenderBufferSize(winW, winH, 'fast');

  assert(high.width === 1920 && high.height === 1080, 'High preset preserves native CSS window resolution');
  assert(bal.width <= GRAPHICS_PRESETS.balanced.maxBufferDim && bal.width < high.width, 'Balanced caps large laptop windows');
  assert(fast.width <= GRAPHICS_PRESETS.fast.maxBufferDim && fast.width < bal.width, 'Fast caps even tighter for integrated GPUs');
  assertNear(bal.width / bal.height, winW / winH, 0.01, 'Balanced preserves exact aspect ratio (zero letterboxing)');
  assertNear(fast.width / fast.height, winW / winH, 0.01, 'Fast preserves exact aspect ratio (zero letterboxing)');
});

// -----------------------------------------------------------------------------
// 35. Bipedal 3/4 Perspective Leg Z-Order & Shading Alignment
// -----------------------------------------------------------------------------
test('Bipedal species place unshaded front leg on player-left (near side) and shaded back leg on player-right (far side)', () => {
  const manifest = JSON.parse(read('assets/manifest.json'));
  const bipeds = Object.entries(manifest.characters || manifest.scraps).filter(
    ([, sp]) => (sp.locomotion || sp.rig?.locomotion) === 'bipedal'
  );
  assert(bipeds.length === 3, `Expected 3 bipedal species (got ${bipeds.length})`);
  for (const [id, sp] of bipeds) {
    assert(
      sp.rig.legs.front[0] < sp.rig.legs.back[0],
      `${id}: front (in-front, unshaded) leg x=${sp.rig.legs.front[0]} must be left of back (behind, shaded) leg x=${sp.rig.legs.back[0]}`
    );
    assert(
      sp.rig.arms.front[0] < sp.rig.arms.back[0],
      `${id}: front arm x=${sp.rig.arms.front[0]} matches near side left of back arm x=${sp.rig.arms.back[0]}`
    );
  }
});

// -----------------------------------------------------------------------------
// 36. Bipedal Inward Shoulder Anchors & 2-Segment Articulated Forearms
// -----------------------------------------------------------------------------
test('Bipedal species tuck shoulder anchors inside torso bounds and provide 2-segment forearm SVGs', () => {
  const manifest = JSON.parse(read('assets/manifest.json'));
  const bipeds = Object.entries(manifest.characters || manifest.scraps).filter(
    ([, sp]) => (sp.locomotion || sp.rig?.locomotion) === 'bipedal'
  );
  for (const [id, sp] of bipeds) {
    const bodyX = sp.rig.bodyPos[0];
    const fDist = Math.abs(sp.rig.arms.front[0] - bodyX);
    const bDist = Math.abs(sp.rig.arms.back[0] - bodyX);
    assert(
      fDist <= 23 && bDist <= 23,
      `${id}: shoulders tucked inside torso (front dist=${fDist}, back dist=${bDist})`
    );
    assert(
      sp.rig.arms.elbowOffset > 0 && sp.rig.arms.handOffset > 0,
      `${id}: defines elbowOffset (${sp.rig.arms.elbowOffset}) and handOffset (${sp.rig.arms.handOffset})`
    );
    assert(
      typeof sp.parts.forearmFront === 'string' && typeof sp.parts.forearmBack === 'string',
      `${id}: registers forearmFront & forearmBack SVGs`
    );
    const ffSvg = read(sp.parts.forearmFront);
    const fbSvg = read(sp.parts.forearmBack);
    assert(ffSvg.includes('<svg') && fbSvg.includes('<svg'), `${id}: forearm SVG assets exist & parse`);
  }
});

// -----------------------------------------------------------------------------
// 37. Minimum-Charge Spacebar Tap Explodes Right Beside Firing Scrap
// -----------------------------------------------------------------------------
test('All charged offensive weapons explode right beside the firing Scrap on minimum charge and quick tap', () => {
  const floorY = 500;
  const terrain = makeAnalyticTerrain({ floorY, biome: BIOME_DEFINITIONS.grass });
  const characterX = 400;
  const characterCenterY = floorY - CHARACTER_HULL_CONFIG.CENTER_Y_OFFSET;
  const aimAngle = -Math.PI * 0.25; // typical 45 deg upward aim
  const muzzleDist = 24;
  const quickTapPower = 0.08 * TURN_CONFIG.CHARGE_RATE_PER_SEC; // ~80ms human tap

  const seen = new Set();
  let checked = 0;

  for (const sp of ALL_SPECIES_IDS) {
    for (const w of getWeaponsForSpecies(sp)) {
      if (seen.has(w.id)) continue;
      seen.add(w.id);
      const isChargedOffensive =
        !w.utility &&
        !w.instantFire &&
        !w.targetMap &&
        w.kind !== 'mine' &&
        w.kind !== 'melee' &&
        w.kind !== 'walker' &&
        Number.isFinite(w.maxSpeed);
      if (!isChargedOffensive) continue;

      // Full charge must still equal exact maxSpeed
      assertNear(
        computeChargedWeaponSpeed(w, 1.0),
        w.maxSpeed,
        0.001,
        `${w.id} full charge preserves maxSpeed (${w.maxSpeed})`
      );

      for (const [label, power] of [
        ['minCharge', TURN_CONFIG.CHARGE_START_RATIO],
        ['quickTap', quickTapPower],
      ]) {
        const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 920, terrain });
        const speed = computeChargedWeaponSpeed(w, power);
        const boomAccel = w.kind === 'boomerang' ? computeBoomerangAccel(aimAngle, 1, power) : 0;
        let detonateX = null;
        let detonateY = null;

        const body = world.addBody(
          new RigidBody({
            x: characterX + Math.cos(aimAngle) * muzzleDist,
            y: characterCenterY + Math.sin(aimAngle) * muzzleDist,
            vx: Math.cos(aimAngle) * speed,
            vy: Math.sin(aimAngle) * speed,
            mass: 0.6,
            bullet: true,
            gravityScale: w.gravityFactor ?? 1.0,
            windScale: w.windFactor ?? 0,
            restitution: w.restitution ?? 0.55,
            linearDamping: 0,
            shape: new CircleShape(4.5),
            category: CAT_PROJECTILE,
            onTerrainContact: (info) => {
              if (w.bounces) return false;
              detonateX = info.x;
              detonateY = info.y;
              body._destroyed = true;
              return true;
            },
          })
        );

        const maxSteps = w.fuse ? Math.ceil(w.fuse * 60) : 180;
        for (let step = 0; step < maxSteps && !body._destroyed; step++) {
          if (boomAccel) body.applyForce(boomAccel * body.mass, 0);
          world.stepFixed(1 / 60);
        }
        if (detonateX === null) {
          detonateX = body.x;
          detonateY = body.y;
        }

        const distToPlayer = Math.hypot(detonateX - characterX, detonateY - characterCenterY);
        const selfSplashRadius = w.blastRadius + COMBAT_CONFIG.BLAST_CHARACTER_RADIUS_PAD_PX;
        assert(
          distToPlayer <= 56 && distToPlayer < selfSplashRadius,
          `${w.id} (${label}, speed=${speed.toFixed(1)}px/s) must explode right beside player (dist=${distToPlayer.toFixed(1)}px, selfSplashRadius=${selfSplashRadius}px)`
        );
      }
      checked++;
    }
  }
  assert(checked >= 19, `Verified all ${checked} charged offensive weapons explode right beside player on minimum charge`);
});

// -----------------------------------------------------------------------------
// 38. Active Forward Jump Clears Adjacent Scraps Without Blocking
// -----------------------------------------------------------------------------
test('Forward jump right next to adjacent Scraps clears them cleanly on flat ground and uphill slopes', () => {
  const hull = {
    halfW: CHARACTER_HULL_CONFIG.HALF_W,
    stanceHalfW: CHARACTER_HULL_CONFIG.STANCE_HALF_W,
    height: CHARACTER_HULL_CONFIG.HEIGHT,
    centerYOffset: CHARACTER_HULL_CONFIG.CENTER_Y_OFFSET,
    slices: CHARACTER_HULL_CONFIG.SLICE_SPECS.map((s) => ({
      yFromFeet: s.yFromFeet,
      left: -s.halfW,
      right: s.halfW,
    })),
  };

  const makeChar = (x, y) => ({
    alive: true,
    x,
    y,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: true,
    isKnocked: false,
    isSliding: false,
    isTumbling: false,
    isBackflipping: false,
    isRagdoll: false,
    isWalkingNow: false,
    slideVx: 0,
    groundAngle: 0,
    fallStartY: y,
    launchGraceTimer: 0,
    characterCollisionCooldown: 0,
    hull,
    get centerX() { return this.x; },
    get centerY() { return this.y - this.hull.centerYOffset; },
  });

  // Scenario A: Walk right up until blocked by an adjacent Scrap, then forward-jump over it
  const flatTerrain = makeAnalyticTerrain({ floorY: 500, biome: BIOME_DEFINITIONS.grass });
  const worldA = new PhysicsWorld({ gravity: GRAVITY, waterY: 860, terrain: flatTerrain });
  const jumperA = makeChar(450, 500);
  const blockerA1 = makeChar(500, 500);
  const blockerA2 = makeChar(538, 500);
  const charsA = [jumperA, blockerA1, blockerA2];

  // Walk right until blocked against blockerA1
  for (let i = 0; i < 40; i++) {
    worldA.characterController.walkCharacter(jumperA, 1, 1 / 60, {
      walkSpeed: CHARACTER_WALK_SPEED,
      characters: charsA,
    });
    worldA.characterController.resolveCharacterCollisions(charsA);
  }
  assert(
    jumperA.x < blockerA1.x - 28 && jumperA.x > blockerA1.x - 40,
    `Walking stops cleanly right beside blockerA1 (jumper.x=${jumperA.x.toFixed(1)}, blocker.x=${blockerA1.x})`
  );

  // Now perform a normal forward jump right next to blockerA1 & blockerA2!
  jumperA.grounded = false;
  jumperA.y -= 3;
  jumperA.vx = CHARACTER_JUMP_VX;
  jumperA.vy = CHARACTER_JUMP_VY;
  jumperA.fallStartY = jumperA.y;

  for (let i = 0; i < 120; i++) {
    worldA.characterController.stepCharacter(jumperA, 1 / 60, { characters: charsA });
    worldA.characterController.resolveCharacterCollisions(charsA);
    if (jumperA.grounded) break;
  }
  assert(
    jumperA.grounded && jumperA.x > blockerA2.x + 80,
    `Forward jump clears both adjacent Scraps cleanly (landed x=${jumperA.x.toFixed(1)}, blocker2.x=${blockerA2.x})`
  );
  assertNear(blockerA1.x, 500, 0.1, 'First cleared Scrap remains undisturbed');
  assertNear(blockerA2.x, 538, 0.1, 'Second cleared Scrap remains undisturbed');

  // Scenario B: Uphill 25-deg slope with neighbor standing right ahead & 16px higher
  const tanSlope = Math.tan((25 * Math.PI) / 180);
  const surfAt = (x) => 560 - (x - 400) * tanSlope;
  const uphillTerrain = {
    width: 1400,
    height: 900,
    waterY: 840,
    sampleField(x, y) { return y - surfAt(x); },
    isSolid(x, y) {
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
      return y >= surfAt(x);
    },
    findGroundNear(x, y, maxStepUp = 14, maxDropDown = 18) {
      const sy = surfAt(x);
      if (y - sy <= maxStepUp && sy - y <= maxDropDown) return sy;
      return null;
    },
    getSurfaceNormal() {
      const len = Math.hypot(tanSlope, 1);
      return { x: -tanSlope / len, y: -1 / len };
    },
    getBiomeDefAt() { return BIOME_DEFINITIONS.grass; },
  };

  const worldB = new PhysicsWorld({ gravity: GRAVITY, waterY: 840, terrain: uphillTerrain });
  const jumperB = makeChar(465, surfAt(465));
  const blockerB = makeChar(500, surfAt(500));
  const charsB = [jumperB, blockerB];

  jumperB.grounded = false;
  jumperB.y -= 3;
  jumperB.vx = CHARACTER_JUMP_VX;
  jumperB.vy = CHARACTER_JUMP_VY;
  jumperB.fallStartY = jumperB.y;

  for (let i = 0; i < 120; i++) {
    worldB.characterController.stepCharacter(jumperB, 1 / 60, { characters: charsB });
    worldB.characterController.resolveCharacterCollisions(charsB);
    if (jumperB.grounded) break;
  }
  assert(
    jumperB.grounded && jumperB.x > blockerB.x + 25,
    `Uphill forward jump clears higher adjacent Scrap cleanly (landed x=${jumperB.x.toFixed(1)}, blocker.x=${blockerB.x})`
  );
  assertNear(blockerB.x, 500, 0.1, 'Uphill cleared Scrap remains undisturbed');

  // Scenario C: Descending onto a distant Scrap's crown gently hops off without pushing it
  const worldC = new PhysicsWorld({ gravity: GRAVITY, waterY: 860, terrain: flatTerrain });
  const jumperC = makeChar(485, 435);
  jumperC.grounded = false;
  jumperC.vx = 60;
  jumperC.vy = 110;
  const standingC = makeChar(500, 500);
  const charsC = [jumperC, standingC];

  for (let i = 0; i < 140; i++) {
    worldC.characterController.stepCharacter(jumperC, 1 / 60, { characters: charsC });
    worldC.characterController.resolveCharacterCollisions(charsC);
    if (jumperC.grounded) break;
  }
  assert(
    jumperC.grounded && Math.abs(jumperC.x - standingC.x) >= 22,
    `Landing onto another Scrap hops off cleanly beside them (jumper.x=${jumperC.x.toFixed(1)}, standing.x=${standingC.x})`
  );
  assertNear(standingC.x, 500, 0.1, 'Standing Scrap is never pushed when hopped off');
});

// -----------------------------------------------------------------------------
// 39. Settings Submenu, Graphics Feature Toggles & Independent Audio Controls
// -----------------------------------------------------------------------------
test('Graphics settings toggles, independent SFX/Music controls, and Settings UI markup stay consistent', () => {
  // 1. Graphics presets & per-feature toggles (Marine Life, Sky Birds, Floating Confetti, Shaders)
  const fastCfg = graphicsSettings.setPreset('fast');
  assert(
    fastCfg.presetId === 'fast' &&
      !fastCfg.showMarineLife &&
      !fastCfg.showSkyBirds &&
      !fastCfg.showFloatingConfetti &&
      !fastCfg.useLightingShaders &&
      !fastCfg.useGlassShader,
    'Fast preset disables heavy shaders and ambient wildlife/confetti by default'
  );

  let notified = null;
  const unsub = graphicsSettings.subscribe((snap) => {
    notified = snap;
  });
  graphicsSettings.setOption('showMarineLife', true);
  assert(
    notified && notified.presetId === 'fast' && notified.showMarineLife === true && !notified.showSkyBirds,
    'Individual graphics toggles override cleanly without changing GPU preset'
  );
  unsub();

  const defCfg = graphicsSettings.resetDefaults();
  assert(
    defCfg.presetId === 'high' &&
      defCfg.showMarineLife &&
      defCfg.showSkyBirds &&
      defCfg.showFloatingConfetti &&
      defCfg.useLightingShaders &&
      defCfg.useGlassShader,
    'resetDefaults restores High preset with all scene features enabled'
  );

  // 2. Independent SFX & Music volume + On/Off toggles
  sfx.setVolume(0.5);
  sfx.setEnabled(false);
  lofiMusic.setEnabled(true);
  lofiMusic.setVolume(0.6);
  assert(sfx.muted === true && sfx.getState().volume === 0.5, 'Disabling SFX mutes SFX cleanly while preserving slider volume');
  assert(
    lofiMusic.getState().enabled === true && lofiMusic.getState().effectiveMuted === false,
    'Disabling SFX must NOT mute Music'
  );

  sfx.setEnabled(true);
  lofiMusic.setEnabled(false);
  assert(
    sfx.muted === false && lofiMusic.getState().effectiveMuted === true,
    'Disabling Music silences Music cleanly without muting SFX'
  );
  sfx.resetDefaults();
  lofiMusic.setEnabled(true);
  lofiMusic.setVolume(0.44);

  // 3. Markup & icon checks: Settings in Main Menu & Pause Menu, no GPU controls in Perf, no audio toggles on deathmatch screens
  const html = read('index.html');
  assert(html.includes('id="settings-modal"'), 'index.html defines Settings submenu modal');
  assert(html.includes('id="btn-open-settings"'), 'Main Menu includes Settings submenu button');
  assert(html.includes('id="btn-pause-settings"'), 'Pause Menu includes Settings button');
  assert(
    html.includes('id="opt-marine-life"') &&
      html.includes('id="opt-sky-birds"') &&
      html.includes('id="opt-floating-confetti"'),
    'Settings modal includes toggles for marine life, sky birds, and floating confetti'
  );
  assert(
    html.includes('id="settings-sfx-vol"') &&
      html.includes('id="opt-sfx-enabled"') &&
      html.includes('id="settings-music-vol"') &&
      html.includes('id="opt-music-enabled"'),
    'Settings modal includes SFX & Music volume sliders and enable/disable toggles'
  );
  assert(!html.includes('perf-quality-bar') && !html.includes('perf-q-btn'), 'Perf overlay no longer exposes graphics preset buttons');
  assert(
    !html.includes('id="btn-mute"') &&
      !html.includes('id="btn-music-toggle"') &&
      !html.includes('id="btn-music-theme"') &&
      !html.includes('title-music-bar'),
    'Music and sound toggles removed from main and deathmatch screens'
  );
  const iconSvg = read('assets/svg/ui/menu_settings.svg');
  assert(iconSvg.includes('<svg'), 'Settings menu paper-cutout icon SVG exists');
});

// -----------------------------------------------------------------------------
// Summary
// -----------------------------------------------------------------------------
log(`\nResults: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  throw new Error(`${failed} physics unit test(s) failed`);
}
