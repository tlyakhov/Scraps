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
  CAT_PROJECTILE,
  CAT_TERRAIN,
  CAT_RAGDOLL,
  FixedTimestepLoop,
  lerp,
  lerpAngle,
} from '../src/physics/index.js';
import { TerrainPhysics } from '../src/game/terrainPhysics.js';
import { BIOME_DEFINITIONS } from '../src/game/biomes.js';
import {
  GRAVITY,
  RAGDOLL_CONFIG,
  computeRagdollRecoveryPartPose,
  getRagdollRecoveryPartTiming,
} from '../src/game/constants.js';
import {
  createSuite,
  assert,
  assertEqual,
  assertNear,
  makeAnalyticTerrain,
} from './testHarness.mjs';

export const suite = createSuite('Physics Robustness & Edge Cases');
const { test } = suite;

// ---- Timestep & Interpolation ----

test('step(0) leaves rigid body position and velocity unchanged', () => {
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 2000 });
  const body = world.addBody(
    new RigidBody({ x: 100, y: 200, vx: 50, vy: -80, shape: new CircleShape(10), collideTerrain: false, respondToWater: false })
  );
  world.step(0);
  assertEqual(body.x, 100, 'x unchanged on dt=0');
  assertEqual(body.y, 200, 'y unchanged on dt=0');
  assertEqual(body.vx, 50, 'vx unchanged on dt=0');
  assertEqual(body.vy, -80, 'vy unchanged on dt=0');
});

test('FixedTimestepLoop clamps huge frame delta to prevent spiral of death', () => {
  const loop = new FixedTimestepLoop({ fixedDt: 1 / 60, maxFrameTime: 0.1, maxSubSteps: 6 });
  let ticks = 0;
  const res = loop.advance(4.0, () => {
    ticks++;
  });
  assert(res.steps <= 6 && ticks === res.steps, `Steps clamped to <= 6 (got ${res.steps})`);
  assert(res.alpha >= 0 && res.alpha <= 1, `Alpha bounded in [0,1] (got ${res.alpha})`);
});

test('FixedTimestepLoop produces identical free-fall trajectory at 30 FPS vs 144 FPS', () => {
  const run = (fps) => {
    const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 5000, fixedDt: 1 / 60 });
    const b = world.addBody(
      new RigidBody({ x: 80, y: 120, vx: 175, vy: -240, shape: new CircleShape(8), linearDamping: 0, collideTerrain: false, respondToWater: false })
    );
    for (let i = 0; i < fps; i++) world.step(1 / fps);
    return { x: b.x, y: b.y, vy: b.vy };
  };
  const r30 = run(30);
  const r144 = run(144);
  assertNear(r30.x, r144.x, 0.05, 'x matches across 30fps and 144fps');
  assertNear(r30.y, r144.y, 0.05, 'y matches across 30fps and 144fps');
  assertNear(r30.vy, r144.vy, 0.05, 'vy matches across 30fps and 144fps');
});

test('lerpAngle interpolates shortest arc across the +PI / -PI seam', () => {
  const a = Math.PI - 0.1;
  const b = -Math.PI + 0.1;
  const mid = lerpAngle(a, b, 0.5);
  assertNear(Math.abs(mid), Math.PI, 0.01, `Midpoint wraps across PI seam (got ${mid})`);
});

test('lerp interpolates linear scalar endpoints accurately', () => {
  assertEqual(lerp(10, 30, 0), 10, 't=0');
  assertEqual(lerp(10, 30, 0.5), 20, 't=0.5');
  assertEqual(lerp(10, 30, 1), 30, 't=1');
});

// ---- Shape Geometry & Narrowphase ----

test('CircleShape computes exact area and rotational inertia', () => {
  const c = new CircleShape(10);
  assertNear(c.computeArea(), Math.PI * 100, 0.01, 'Circle area');
  assertNear(c.computeInertia(2), 0.5 * 2 * 100, 0.01, 'Solid disk inertia 0.5*m*r^2');
});

test('BoxShape rotates AABB correctly at 45 degrees', () => {
  const box = new BoxShape(20, 20);
  const cos = Math.cos(Math.PI * 0.25);
  const sin = Math.sin(Math.PI * 0.25);
  const aabb = box.computeAABB(0, 0, cos, sin, { minX: 0, minY: 0, maxX: 0, maxY: 0 });
  const expectedHalf = 10 * Math.SQRT2;
  assertNear(aabb.maxX, expectedHalf, 0.05, 'Rotated box maxX');
  assertNear(aabb.minY, -expectedHalf, 0.05, 'Rotated box minY');
});

test('CapsuleShape vs CircleShape narrowphase detects overlap and separation normal', () => {
  const cap = new RigidBody({ x: 100, y: 100, shape: new CapsuleShape(8, 14) });
  const cir = new RigidBody({ x: 112, y: 100, shape: new CircleShape(8) });
  const manifold = collideBodies(cap, cir);
  assert(manifold && manifold.contacts.length > 0, 'Capsule-Circle contact detected');
  assert(manifold.normalX > 0.9, `Normal points from capsule to circle (nx=${manifold.normalX})`);
  assertNear(manifold.contacts[0].penetration, 4, 0.5, 'Penetration depth is ~4px');
});

test('ConvexPolygonShape vs BoxShape SAT detects contact accurately', () => {
  const tri = new RigidBody({
    x: 200,
    y: 200,
    shape: new ConvexPolygonShape([
      { x: 0, y: -15 },
      { x: 15, y: 15 },
      { x: -15, y: 15 },
    ]),
  });
  const box = new RigidBody({ x: 200, y: 215, shape: new BoxShape(30, 20) });
  const manifold = collideBodies(tri, box);
  assert(manifold && manifold.contacts.length > 0, 'Triangle-Box SAT contact detected');
  assert(manifold.normalY > 0.8, 'Normal points downward from triangle to box');
});

test('Separated bodies produce null collision manifold', () => {
  const a = new RigidBody({ x: 0, y: 0, shape: new CircleShape(10) });
  const b = new RigidBody({ x: 25, y: 0, shape: new CircleShape(10) });
  assertEqual(collideBodies(a, b), null, 'No contact when centers are 25px apart with r=10');
});

// ---- Broadphase & Collision Filtering ----

test('SpatialHashGrid returns unique pairs even when large body spans multiple cells', () => {
  const grid = new SpatialHashGrid(32);
  const big = new RigidBody({ x: 50, y: 50, shape: new BoxShape(120, 120) });
  const small = new RigidBody({ x: 60, y: 60, shape: new CircleShape(10) });
  big.updateAABB();
  small.updateAABB();
  grid.clear();
  grid.insert(big);
  grid.insert(small);
  const pairs = grid.getCandidatePairs();
  assertEqual(pairs.length, 1, 'Multi-cell overlap emits exactly 1 pair');
});

test('Non-matching collision category/mask bitmasks allow bodies to pass through each other', () => {
  const world = new PhysicsWorld({ gravity: 0, waterY: 2000 });
  const a = world.addBody(
    new RigidBody({
      x: 100,
      y: 100,
      vx: 200,
      shape: new CircleShape(12),
      category: CAT_PROJECTILE,
      mask: CAT_TERRAIN,
      collideTerrain: false,
      respondToWater: false,
    })
  );
  const b = world.addBody(
    new RigidBody({
      x: 140,
      y: 100,
      vx: 0,
      shape: new CircleShape(12),
      category: CAT_DEBRIS,
      mask: CAT_TERRAIN,
      collideTerrain: false,
      respondToWater: false,
    })
  );
  for (let i = 0; i < 30; i++) world.stepFixed(1 / 60);
  assert(a.x > b.x + 20, 'Masked projectile passed cleanly through unmasked debris');
  assertNear(b.vx, 0, 0.01, 'Unmasked debris received zero impulse');
});

// ---- Dynamics, Momentum, Restitution, Static Bodies ----

test('Head-on equal-mass elastic Circle collision exchanges velocities cleanly', () => {
  const world = new PhysicsWorld({ gravity: 0, waterY: 2000 });
  const a = world.addBody(
    new RigidBody({ x: 100, y: 100, vx: 150, mass: 1, restitution: 1.0, linearDamping: 0, shape: new CircleShape(10), collideTerrain: false, respondToWater: false })
  );
  const b = world.addBody(
    new RigidBody({ x: 130, y: 100, vx: 0, mass: 1, restitution: 1.0, linearDamping: 0, shape: new CircleShape(10), collideTerrain: false, respondToWater: false })
  );
  for (let i = 0; i < 20; i++) world.stepFixed(1 / 60);
  assertNear(a.vx, 0, 5, 'Striker comes to rest');
  assertNear(b.vx, 150, 5, 'Target inherits striker velocity');
});

test('Zero-restitution collision dissipates relative bounce velocity', () => {
  const terrain = makeAnalyticTerrain({ floorY: 300 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const b = world.addBody(
    new RigidBody({ x: 200, y: 240, vy: 220, restitution: 0, shape: new CircleShape(10) })
  );
  for (let i = 0; i < 40; i++) world.stepFixed(1 / 60);
  assert(Math.abs(b.vy) < 10, `Zero-restitution body does not rebound (vy=${b.vy.toFixed(1)})`);
});

test('Static body remains immovable when struck by a heavy high-speed dynamic body', () => {
  const world = new PhysicsWorld({ gravity: 0, waterY: 2000 });
  const wall = world.addBody(
    new RigidBody({ x: 200, y: 100, isStatic: true, shape: new BoxShape(20, 100), collideTerrain: false, respondToWater: false })
  );
  const ram = world.addBody(
    new RigidBody({ x: 150, y: 100, vx: 400, mass: 50, restitution: 0.8, shape: new CircleShape(12), collideTerrain: false, respondToWater: false })
  );
  for (let i = 0; i < 20; i++) world.stepFixed(1 / 60);
  assertEqual(wall.x, 200, 'Static wall x unchanged');
  assertEqual(wall.vx, 0, 'Static wall vx stays 0');
  assert(ram.vx < 0, 'Dynamic ram bounced back off static wall');
});

test('Extreme explosion impulse keeps all body coordinates finite without NaN', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const b = world.addBody(
    new RigidBody({ x: 400, y: 450, vx: 4800, vy: -3200, omega: 90, bullet: true, shape: new BoxShape(16, 12) })
  );
  for (let i = 0; i < 60; i++) world.stepFixed(1 / 60);
  assert(
    Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.vx) && Number.isFinite(b.vy) && Number.isFinite(b.angle),
    'Body state stays finite under extreme velocity'
  );
});

// ---- Gravity, Wind & Water ----

test('Body with gravityScale=0 floats with zero vertical acceleration', () => {
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 2000 });
  const b = world.addBody(
    new RigidBody({ x: 100, y: 100, vx: 120, vy: 0, gravityScale: 0, linearDamping: 0, shape: new CircleShape(6), collideTerrain: false, respondToWater: false })
  );
  for (let i = 0; i < 60; i++) world.stepFixed(1 / 60);
  assertNear(b.y, 100, 0.01, 'Zero-gravity body holds constant Y');
  assertNear(b.x, 220, 0.5, 'Zero-gravity body drifts horizontally at constant vx');
});

test('Body with windScale=0 ignores strong wind while windScale=1 accelerates with wind', () => {
  const world = new PhysicsWorld({ gravity: 0, wind: 180, waterY: 2000 });
  const immune = world.addBody(
    new RigidBody({ x: 100, y: 100, windScale: 0, gravityScale: 0, linearDamping: 0, shape: new CircleShape(6), collideTerrain: false, respondToWater: false })
  );
  const blown = world.addBody(
    new RigidBody({ x: 100, y: 140, windScale: 1, gravityScale: 0, linearDamping: 0, shape: new CircleShape(6), collideTerrain: false, respondToWater: false })
  );
  for (let i = 0; i < 60; i++) world.stepFixed(1 / 60);
  assertNear(immune.x, 100, 0.01, 'windScale=0 ignores wind');
  assertNear(blown.x, 100 + 0.5 * 180, 3, 'windScale=1 accelerates by 0.5*wind*t^2');
});

test('onWaterEnter callback fires exactly once when a body plunges into water', () => {
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 300 });
  let splashCount = 0;
  world.addBody(
    new RigidBody({
      x: 100,
      y: 260,
      vy: 120,
      shape: new CircleShape(8),
      collideTerrain: false,
      onWaterEnter: () => {
        splashCount++;
      },
    })
  );
  for (let i = 0; i < 60; i++) world.stepFixed(1 / 60);
  assertEqual(splashCount, 1, 'onWaterEnter fires exactly once per submersion');
});

// ---- Sleeping & Waking ----

test('Resting body on flat terrain eventually enters sleep state', () => {
  const terrain = makeAnalyticTerrain({ floorY: 400 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const box = world.addBody(
    new RigidBody({ x: 300, y: 385, shape: new BoxShape(20, 20), allowSleep: true })
  );
  for (let i = 0; i < 180; i++) world.stepFixed(1 / 60);
  assert(box.sleeping === true, 'Stationary settled box sleeps');
});

test('Sleeping body wakes immediately when an impulse is applied', () => {
  const terrain = makeAnalyticTerrain({ floorY: 400 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const box = world.addBody(
    new RigidBody({ x: 300, y: 385, shape: new BoxShape(20, 20), allowSleep: true })
  );
  for (let i = 0; i < 180; i++) world.stepFixed(1 / 60);
  assert(box.sleeping, 'Box starts asleep');
  box.applyImpulse(0, -200);
  assert(!box.sleeping && box.vy < -50, 'Impulse wakes sleeping body immediately');
});

// ---- Bullet CCD & Mid-Step Mutation Safety ----

test('High-speed bullet (2200 px/s) stops cleanly at a 10px thin vertical wall without tunneling', () => {
  const terrain = makeAnalyticTerrain({ floorY: 700, wallX: 400, wallWidth: 10 });
  const world = new PhysicsWorld({ gravity: 0, waterY: 900, terrain });
  let impactX = null;
  const bullet = world.addBody(
    new RigidBody({
      x: 200,
      y: 350,
      vx: 2200,
      vy: 0,
      bullet: true,
      gravityScale: 0,
      shape: new CircleShape(4),
      onTerrainContact: (info) => {
        impactX = info.x;
        bullet._destroyed = true;
        return true;
      },
    })
  );
  for (let i = 0; i < 20; i++) world.stepFixed(1 / 60);
  assert(impactX !== null && impactX <= 405 && impactX >= 380, `Bullet stopped at thin wall (impactX=${impactX})`);
});

test('Mid-step body removal and spawning inside onTerrainContact never corrupts world iteration', () => {
  const terrain = makeAnalyticTerrain({ floorY: 400 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const spawned = [];
  const proj = world.addBody(
    new RigidBody({
      x: 300,
      y: 340,
      vy: 300,
      bullet: true,
      shape: new CircleShape(5),
      onTerrainContact: (info) => {
        proj._destroyed = true;
        world.removeBody(proj);
        for (let k = -1; k <= 1; k++) {
          spawned.push(
            world.addBody(
              new RigidBody({ x: info.x + k * 14, y: info.y - 16, vx: k * 80, vy: -120, shape: new CircleShape(6) })
            )
          );
        }
        return true;
      },
    })
  );
  for (let i = 0; i < 60; i++) world.stepFixed(1 / 60);
  assertEqual(spawned.length, 3, 'All 3 child bodies spawned cleanly');
  assert(!world.bodies.includes(proj), 'Destroyed parent removed cleanly');
  assert(spawned.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y)), 'All child bodies simulated finitely');
});

// ---- Joints & Ragdolls ----

test('DistanceJoint preserves configured separation distance under gravity', () => {
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 2000 });
  const anchor = world.addBody(
    new RigidBody({ x: 300, y: 100, isStatic: true, shape: new CircleShape(6), collideTerrain: false, respondToWater: false })
  );
  const bob = world.addBody(
    new RigidBody({ x: 360, y: 100, mass: 1, shape: new CircleShape(8), collideTerrain: false, respondToWater: false })
  );
  world.addJoint(new DistanceJoint(anchor, bob, { length: 60 }));
  for (let i = 0; i < 90; i++) world.stepFixed(1 / 60);
  const dist = Math.hypot(bob.x - anchor.x, bob.y - anchor.y);
  assertNear(dist, 60, 2.5, `Pendulum maintains 60px rope length (got ${dist.toFixed(2)})`);
});

test('RevoluteJoint snaps cleanly when impulse exceeds breakForce threshold', () => {
  const world = new PhysicsWorld({ gravity: 0, waterY: 2000 });
  const a = world.addBody(
    new RigidBody({ x: 200, y: 200, mass: 1, shape: new BoxShape(16, 16), collideTerrain: false, respondToWater: false })
  );
  const b = world.addBody(
    new RigidBody({ x: 224, y: 200, mass: 1, shape: new BoxShape(16, 16), collideTerrain: false, respondToWater: false })
  );
  const joint = world.addJoint(
    new RevoluteJoint(a, b, { localAnchorA: { x: 12, y: 0 }, localAnchorB: { x: -12, y: 0 }, breakForce: 40 })
  );
  b.setVelocity(900, 0);
  for (let i = 0; i < 10; i++) world.stepFixed(1 / 60);
  assert(joint.broken === true, 'Breakable joint snapped under 900 px/s tear velocity');
});

test('Humanoid ragdoll stays connected and settles cleanly onto terrain', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const ragdoll = createHumanoidRagdoll(world, 300, 380, { vx: 90, vy: -40 });
  for (let i = 0; i < 180; i++) world.stepFixed(1 / 60);
  const allFinite = ragdoll.parts.every((p) => Number.isFinite(p.body.x) && Number.isFinite(p.body.y));
  const torso = ragdoll.getRootBody();
  assert(allFinite, 'All ragdoll limbs stay finite');
  assert(ragdoll.joints.every((j) => !j.broken), 'No intact ragdoll joints broke on gentle fall');
  assert(torso.y <= 505, `Torso settled above floor (y=${torso.y.toFixed(1)})`);
});

test('createScrapRagdoll binds articulated blueprint parts and reports settled rest state', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const blueprint = {
    locomotion: 'bipedal',
    facing: 1,
    parts: [
      { name: 'body', kind: 'body', x: 300, y: 440, rotation: 0, worldW: 26, worldH: 28, mass: 2.2 },
      { name: 'head', kind: 'head', x: 300, y: 416, rotation: 0, worldW: 22, worldH: 22, mass: 1.4 },
      { name: 'legFront', kind: 'limb', x: 294, y: 462, rotation: 0, worldW: 10, worldH: 16, mass: 0.7 },
      { name: 'legBack', kind: 'limb', x: 306, y: 462, rotation: 0, worldW: 10, worldH: 16, mass: 0.7 },
    ],
  };
  const rag = createCharacterRagdoll(world, blueprint, { vx: 50, vy: 120 });
  for (let i = 0; i < 180; i++) world.stepFixed(1 / 60);
  assert(rag.isRestingOnTerrain(terrain), 'Scrap ragdoll detects terrain rest');
  const { linear } = rag.getMaxPartSpeed();
  assert(linear < RAGDOLL_CONFIG.SETTLE_SPEED_EPS, `Scrap ragdoll slowed below settle eps (${linear.toFixed(1)})`);
});

test('computeRagdollRecoveryPartPose returns exact endpoints at progress 0 and 1', () => {
  const from = { x: 120, y: 480, angle: 1.4 };
  const to = { x: 140, y: 450, angle: 0 };
  const p0 = computeRagdollRecoveryPartPose(from, to, 'body', 0);
  const p1 = computeRagdollRecoveryPartPose(from, to, 'body', 1);
  assertEqual(p0.x, from.x, 'start x');
  assertEqual(p0.angle, from.angle, 'start angle');
  assertEqual(p1.x, to.x, 'end x');
  assertEqual(p1.angle, to.angle, 'end angle');
});

test('getRagdollRecoveryPartTiming staggers legs before torso and head', () => {
  const leg = getRagdollRecoveryPartTiming('legFront');
  const body = getRagdollRecoveryPartTiming('body');
  const head = getRagdollRecoveryPartTiming('head');
  assert(leg.start < body.start && body.start < head.start, 'Legs plant first, then torso, then head');
});

// ---- Terrain SDF, Craters, Barriers & Biome Physics Modifiers ----

test('TerrainPhysics crater carving turns solid interior into open air', () => {
  const terrain = new TerrainPhysics(101, { layout: 'flat_cliff', themeId: 'meadow' });
  const gy = terrain.findTopGroundY(1200);
  assert(terrain.isSolid(1200, gy + 10), 'Ground below surface starts solid');
  terrain.carveCraterMask(1200, gy + 10, 42);
  assert(!terrain.isSolid(1200, gy + 10), 'Carved crater center becomes open air');
});

test('TerrainPhysics wooden barrier creates solid wood cover that craters can destroy', () => {
  const terrain = new TerrainPhysics(202, { layout: 'flat_cliff', themeId: 'meadow' });
  const gy = terrain.findTopGroundY(1200);
  const by = gy - 54;
  terrain.addWoodenBarrier(1200, by, Math.PI * 0.5, 112, 20);
  assert(terrain.isSolid(1200, by) && terrain.isPointOnWoodBarrier(1200, by, 2), 'Barrier solid & flagged wood');
  terrain.carveCraterMask(1200, by, 38);
  assert(!terrain.isSolid(1200, by), 'Explosion carves through wooden barrier');
});

test('TerrainPhysics treats out-of-bounds world coordinates as non-solid', () => {
  const terrain = new TerrainPhysics(303, { layout: 'flat_cliff', themeId: 'meadow' });
  assert(!terrain.isSolid(-50, 500), 'Negative X is non-solid');
  assert(!terrain.isSolid(terrain.width + 50, 500), 'X >= width is non-solid');
  assert(!terrain.isSolid(500, -20), 'Negative Y is non-solid');
});

test('Biome modifiers scale crater depth properly (concrete < grass < dirt < glass)', () => {
  assert(
    BIOME_DEFINITIONS.concrete.craterMult < BIOME_DEFINITIONS.grass.craterMult &&
      BIOME_DEFINITIONS.grass.craterMult < BIOME_DEFINITIONS.dirt.craterMult &&
      BIOME_DEFINITIONS.dirt.craterMult < BIOME_DEFINITIONS.glass.craterMult,
    'Crater depth ordering concrete < grass < dirt < glass holds'
  );
});

test('Biome splash damage modifiers dampen shallow_water/high_grass and amplify brick/glass', () => {
  assert(BIOME_DEFINITIONS.shallow_water.splashDmgMult < 1, 'Shallow water dampens splash');
  assert(BIOME_DEFINITIONS.high_grass.splashDmgMult < 1, 'High grass dampens splash');
  assert(BIOME_DEFINITIONS.brick.splashDmgMult > 1, 'Brick amplifies splash');
  assert(BIOME_DEFINITIONS.glass.splashDmgMult > 1, 'Glass shatter amplifies splash');
});

test('Snow/ice biome causes rigid bodies to slide much farther than high-friction grass', () => {
  const runSlide = (biome) => {
    const terrain = makeAnalyticTerrain({ floorY: 400, biome });
    const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
    const b = world.addBody(
      new RigidBody({ x: 200, y: 388, vx: 220, vy: 0, shape: new BoxShape(20, 16), staticFriction: 0.7, dynamicFriction: 0.6 })
    );
    for (let i = 0; i < 120; i++) world.stepFixed(1 / 60);
    return b.x - 200;
  };
  const iceDist = runSlide(BIOME_DEFINITIONS.snow_ice);
  const grassDist = runSlide(BIOME_DEFINITIONS.grass);
  assert(iceDist > grassDist * 2.0, `Ice slide (${iceDist.toFixed(1)}px) > 2x grass slide (${grassDist.toFixed(1)}px)`);
});

test('Explosion angular impulse scales inversely with rotational inertia and clamps runaway spin', () => {
  const world = new PhysicsWorld({ gravity: 0, waterY: 900 });
  const light = world.addBody(new RigidBody({ x: 260, y: 200, mass: 0.4, shape: new CircleShape(8) }));
  const heavy = world.addBody(new RigidBody({ x: 260, y: 200, mass: 4.0, shape: new BoxShape(36, 28) }));

  world.applyExplosion(200, 200, 140, { force: 340 });
  assert(
    Math.abs(light.omega) > Math.abs(heavy.omega),
    `Light body spins faster than heavy body (${light.omega.toFixed(2)} vs ${heavy.omega.toFixed(2)})`
  );

  // Repeated overlapping blasts must stay bounded instead of accelerating into extreme spin
  for (let i = 0; i < 6; i++) world.applyExplosion(200, 200, 140, { force: 400 });
  assert(Math.abs(light.omega) <= 14.01, `Clamped angular speed <= 14 rad/s (got ${light.omega.toFixed(2)})`);
});

test('Grounded CircleShape decelerates smoothly on rough grass due to rolling resistance', () => {
  const terrain = makeAnalyticTerrain({ floorY: 400, biome: BIOME_DEFINITIONS.grass });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const ball = world.addBody(
    new RigidBody({ x: 200, y: 389, vx: 60, vy: 0, omega: 6, shape: new CircleShape(10), angularDamping: 0.25 })
  );
  for (let i = 0; i < 180; i++) world.stepFixed(1 / 60);
  assert(
    Math.abs(ball.vx) < 15 && Math.abs(ball.omega) < 1.5,
    `Rolling circle slows cleanly on grass (vx=${ball.vx.toFixed(2)}, omega=${ball.omega.toFixed(2)})`
  );
});

if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) throw new Error(`${res.failed} test(s) failed in ${suite.name}`);
}
