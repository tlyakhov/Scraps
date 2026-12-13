'use strict';

import { PhysicsWorld } from '../src/physics/index.js';
import { TerrainPhysics } from '../src/game/terrainPhysics.js';
import { BIOME_DEFINITIONS } from '../src/game/biomes.js';
import {
  GRAVITY,
  CHARACTER_WALK_SPEED,
  CHARACTER_JUMP_VX,
  CHARACTER_JUMP_VY,
  CHARACTER_BACKFLIP_VX,
  CHARACTER_BACKFLIP_VY,
  RAGDOLL_CONFIG,
  computeGroundedRigCenterY,
} from '../src/game/constants.js';
import {
  createSuite,
  assert,
  assertEqual,
  assertNear,
  makeAnalyticTerrain,
  makeRampTerrain,
  makeCharacter,
} from './testHarness.mjs';

export const suite = createSuite('Game Field Navigation');
const { test } = suite;

// ---- Grounded Walking & World Bounds ----

test('Walking right on flat grass moves character at SCRAP_WALK_SPEED and sets facing=+1', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const ch = makeCharacter(400, 500, { facing: -1 });

  for (let i = 0; i < 30; i++) {
    world.characterController.walkCharacter(ch, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
  }
  assertEqual(ch.facing, 1, 'Facing flips right');
  assertNear(ch.x - 400, CHARACTER_WALK_SPEED * 0.5, 4, 'Walks ~0.5s * SCRAP_WALK_SPEED');
  assert(ch.grounded, 'Remains grounded');
});

test('Walking left on flat grass moves character left and sets facing=-1', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const ch = makeCharacter(600, 500, { facing: 1 });

  for (let i = 0; i < 30; i++) {
    world.characterController.walkCharacter(ch, -1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
  }
  assertEqual(ch.facing, -1, 'Facing flips left');
  assertNear(600 - ch.x, CHARACTER_WALK_SPEED * 0.5, 4, 'Moves left cleanly');
});

test('Walking clamps cleanly inside left and right world edge margins', () => {
  const terrain = makeAnalyticTerrain({ width: 1000, floorY: 500 });
  const world = new PhysicsWorld({ gravity: GRAVITY, worldW: 1000, waterY: 900, terrain });
  const leftCh = makeCharacter(35, 500);
  const rightCh = makeCharacter(965, 500);

  for (let i = 0; i < 40; i++) {
    world.characterController.walkCharacter(leftCh, -1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [leftCh] });
    world.characterController.walkCharacter(rightCh, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [rightCh] });
  }
  assert(leftCh.x >= 24, `Left edge clamped (x=${leftCh.x.toFixed(1)})`);
  assert(rightCh.x <= 1000 - 24, `Right edge clamped (x=${rightCh.x.toFixed(1)})`);
});

// ---- Surface Biome Locomotion Modifiers ----

test('Walking through shallow_water is significantly slower than walking on lush grass', () => {
  const measureWalk = (biome) => {
    const terrain = makeAnalyticTerrain({ floorY: 500, biome });
    const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
    const ch = makeCharacter(300, 500);
    for (let i = 0; i < 30; i++) {
      world.characterController.walkCharacter(ch, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
    }
    return ch.x - 300;
  };
  const waterDist = measureWalk(BIOME_DEFINITIONS.shallow_water);
  const grassDist = measureWalk(BIOME_DEFINITIONS.grass);
  assert(waterDist < grassDist * 0.72, `Shallow water (${waterDist.toFixed(1)}px) slows movement vs grass (${grassDist.toFixed(1)}px)`);
});

test('Walking through high_grass is slower than lush grass while concrete is faster', () => {
  const measureWalk = (biome) => {
    const terrain = makeAnalyticTerrain({ floorY: 500, biome });
    const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
    const ch = makeCharacter(300, 500);
    for (let i = 0; i < 30; i++) {
      world.characterController.walkCharacter(ch, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
    }
    return ch.x - 300;
  };
  const tallDist = measureWalk(BIOME_DEFINITIONS.high_grass);
  const grassDist = measureWalk(BIOME_DEFINITIONS.grass);
  const concreteDist = measureWalk(BIOME_DEFINITIONS.concrete);
  assert(tallDist < grassDist * 0.8, 'High grass slows walking');
  assert(concreteDist > grassDist * 1.04, 'Concrete speeds up walking');
});

test('Walking on snow_ice builds slide momentum that coasts after player stops walking', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, biome: BIOME_DEFINITIONS.snow_ice });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const ch = makeCharacter(300, 500);

  for (let i = 0; i < 30; i++) {
    ch.isWalkingNow = true;
    world.characterController.walkCharacter(ch, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
    world.characterController.stepCharacter(ch, 1 / 60, { characters: [ch] });
  }
  const stopX = ch.x;
  ch.isWalkingNow = false;
  for (let i = 0; i < 45; i++) {
    world.characterController.stepCharacter(ch, 1 / 60, { characters: [ch] });
  }
  assert(ch.x > stopX + 20, `Ice momentum skated ${(ch.x - stopX).toFixed(1)}px past release`);
});

// ---- Bumps, Steep Slopes, Walls, Ceilings & Ledges ----

test('Walking climbs smoothly over a 10px local terrain bump without getting stuck', () => {
  const bumpSurf = (x) => (x >= 420 && x <= 444 ? 490 : 500);
  const terrain = {
    width: 1200,
    height: 900,
    waterY: 850,
    sampleField: (x, y) => y - bumpSurf(x),
    isSolid: (x, y) => x >= 0 && x < 1200 && y >= bumpSurf(x),
    findGroundNear(x, y, up = 14, down = 18) {
      const sy = bumpSurf(x);
      return y - sy <= up && sy - y <= down ? sy : null;
    },
    getSurfaceNormal: () => ({ x: 0, y: -1 }),
    getBiomeDefAt: () => BIOME_DEFINITIONS.grass,
  };
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 850, terrain });
  const ch = makeCharacter(390, 500);
  for (let i = 0; i < 60; i++) {
    const res = world.characterController.walkCharacter(ch, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
    ch.isWalkingNow = res.moved;
    world.characterController.stepCharacter(ch, 1 / 60, { characters: [ch] });
  }
  assert(ch.x > 460 && ch.grounded, `Walked cleanly across 10px bump (x=${ch.x.toFixed(1)})`);
});

test('Walking climbs a steep 72-degree non-vertical grass slope smoothly', () => {
  const tan72 = Math.tan((72 * Math.PI) / 180);
  const terrain = makeRampTerrain({ tanSlope: tan72, rampStartX: 200, rampEndX: 320, topY: 220 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: terrain.waterY, terrain });
  const ch = makeCharacter(305, terrain.surfYAt(305));

  for (let i = 0; i < 120; i++) {
    const res = world.characterController.walkCharacter(ch, -1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
    ch.isWalkingNow = res.moved;
    world.characterController.stepCharacter(ch, 1 / 60, { characters: [ch] });
  }
  assert(ch.grounded && ch.x < 265 && ch.y < terrain.surfYAt(275), `Climbed 72-deg slope cleanly (x=${ch.x.toFixed(1)})`);
});

test('Walking descends a steep 75-degree slope while staying stuck grounded to the hillside', () => {
  const tan75 = Math.tan((75 * Math.PI) / 180);
  const terrain = makeRampTerrain({ tanSlope: tan75, rampStartX: 200, rampEndX: 320, topY: 220 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: terrain.waterY, terrain });
  const ch = makeCharacter(240, terrain.surfYAt(240));
  let stayedGrounded = true;

  for (let i = 0; i < 60; i++) {
    const res = world.characterController.walkCharacter(ch, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
    ch.isWalkingNow = res.moved;
    world.characterController.stepCharacter(ch, 1 / 60, { characters: [ch] });
    if (!ch.grounded) stayedGrounded = false;
  }
  assert(stayedGrounded && ch.x > 260, `Descended 75-deg slope stuck to ground (x=${ch.x.toFixed(1)})`);
});

test('Walking is blocked cleanly by a completely vertical 90-degree cliff wall', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, wallX: 460, wallWidth: 20 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const ch = makeCharacter(420, 500);

  for (let i = 0; i < 40; i++) {
    world.characterController.walkCharacter(ch, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
  }
  assert(ch.x < 452, `Vertical 90-deg cliff wall blocked walking (x=${ch.x.toFixed(1)})`);
});

test('Walking is blocked by a low tunnel ceiling that cannot clear character height', () => {
  const terrain = {
    width: 1200,
    height: 900,
    waterY: 850,
    sampleField: (x, y) => Math.max(y - 500, x >= 440 ? 474 - y : -100),
    isSolid: (x, y) => x >= 0 && x < 1200 && (y >= 500 || (x >= 440 && y <= 474)),
    findGroundNear: (x, y, up = 14, down = 18) => (y - 500 <= up && 500 - y <= down ? 500 : null),
    getSurfaceNormal: () => ({ x: 0, y: -1 }),
    getBiomeDefAt: () => BIOME_DEFINITIONS.grass,
  };
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 850, terrain });
  const ch = makeCharacter(400, 500);

  for (let i = 0; i < 40; i++) {
    world.characterController.walkCharacter(ch, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
  }
  assert(ch.x < 442, `Low 26px tunnel blocked 46px tall Scrap (x=${ch.x.toFixed(1)})`);
});

test('Walking off a sharp cliff edge launches Scrap into airborne freefall', () => {
  const terrain = {
    width: 1200,
    height: 900,
    waterY: 850,
    sampleField: (x, y) => (x <= 450 ? y - 500 : y - 780),
    isSolid: (x, y) => x >= 0 && x < 1200 && (x <= 450 ? y >= 500 : y >= 780),
    findGroundNear(x, y, up = 14, down = 18) {
      const sy = x <= 450 ? 500 : 780;
      return y - sy <= up && sy - y <= down ? sy : null;
    },
    getSurfaceNormal: () => ({ x: 0, y: -1 }),
    getBiomeDefAt: () => BIOME_DEFINITIONS.grass,
  };
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 850, terrain });
  const ch = makeCharacter(444, 500);

  let steppedOff = false;
  for (let i = 0; i < 20; i++) {
    const res = world.characterController.walkCharacter(ch, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: [ch] });
    if (res.steppedOffLedge) {
      steppedOff = true;
      break;
    }
  }
  assert(steppedOff && !ch.grounded, 'Scrap cleanly steps off cliff ledge into airborne state');
});

test('Idle Scrap holds footing on 65-degree slope but tumbles downhill on sheer 87-degree cliff', () => {
  const steep65 = makeRampTerrain({ tanSlope: Math.tan((65 * Math.PI) / 180), rampStartX: 200, rampEndX: 380, topY: 260 });
  const world65 = new PhysicsWorld({ gravity: GRAVITY, waterY: steep65.waterY, terrain: steep65 });
  const steady = makeCharacter(280, steep65.surfYAt(280));
  for (let i = 0; i < 60; i++) world65.characterController.stepCharacter(steady, 1 / 60, { characters: [steady] });
  assertNear(steady.x, 280, 1.5, 'Holds traction on 65-deg slope');

  const sheer87 = makeRampTerrain({ tanSlope: Math.tan((87 * Math.PI) / 180), rampStartX: 240, rampEndX: 260, topY: 200 });
  const world87 = new PhysicsWorld({ gravity: GRAVITY, waterY: sheer87.waterY, terrain: sheer87 });
  const tumbler = makeCharacter(250, sheer87.surfYAt(250));
  let tumbled = false;
  for (let i = 0; i < 60; i++) {
    const ev = world87.characterController.stepCharacter(tumbler, 1 / 60, { characters: [tumbler] });
    if (ev.startedTumble) tumbled = true;
  }
  assert(tumbled, 'Sheer 87-deg cliff triggers slope tumble');
});

test('Scrap resting in a V-shaped crater trough measures zero slope and stays stable', () => {
  const troughSurf = (x) => 500 - Math.abs(x - 400) * 0.9;
  const terrain = {
    width: 1200,
    height: 900,
    waterY: 850,
    sampleField: (x, y) => y - troughSurf(x),
    isSolid: (x, y) => y >= troughSurf(x),
    findGroundNear: (x, y, up = 140, down = 140) => {
      const sy = troughSurf(x);
      return y - sy <= up && sy - y <= down ? sy : null;
    },
    getSurfaceNormal: () => ({ x: 0, y: -1 }),
    getBiomeDefAt: () => BIOME_DEFINITIONS.grass,
  };
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 850, terrain });
  const ch = makeCharacter(400, 500);
  const slope = world.characterController.measureTrueSlopeAngle(ch, terrain);
  assertEqual(slope, 0, 'Crater trough bottom reports zero slope');
});

// ---- Inter-Scrap Movement, Jumping & Backflipping ----

test('Active walking stops cleanly against a standing Scrap without pushing it', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const walker = makeCharacter(440, 500);
  const blocker = makeCharacter(500, 500);
  const chars = [walker, blocker];

  for (let i = 0; i < 60; i++) {
    world.characterController.walkCharacter(walker, 1, 1 / 60, { walkSpeed: CHARACTER_WALK_SPEED, characters: chars });
    world.characterController.resolveCharacterCollisions(chars);
  }
  assertNear(blocker.x, 500, 0.01, 'Standing Scrap is never pushed by walking Scrap');
  assert(walker.x < blocker.x - 28, 'Walker halted cleanly outside standing Scrap hull');
});

test('Regular forward jump covers over 200px horizontally on flat ground', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const ch = makeCharacter(300, 497, { grounded: false, vx: CHARACTER_JUMP_VX, vy: CHARACTER_JUMP_VY, fallStartY: 500 });

  for (let i = 0; i < 120 && !ch.grounded; i++) {
    world.characterController.stepCharacter(ch, 1 / 60, { characters: [ch] });
  }
  assert(ch.grounded && ch.x - 300 > 200, `Forward jump covered ${(ch.x - 300).toFixed(1)}px (> 200px)`);
});

test('Forward jump right beside an adjacent Scrap clears over them without disturbing them', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const jumper = makeCharacter(464, 497, { grounded: false, vx: CHARACTER_JUMP_VX, vy: CHARACTER_JUMP_VY, fallStartY: 500 });
  const neighbor = makeCharacter(500, 500);
  const chars = [jumper, neighbor];

  for (let i = 0; i < 120 && !jumper.grounded; i++) {
    world.characterController.stepCharacter(jumper, 1 / 60, { characters: chars });
    world.characterController.resolveCharacterCollisions(chars);
  }
  assert(jumper.grounded && jumper.x > neighbor.x + 100, `Cleared adjacent Scrap cleanly (landed x=${jumper.x.toFixed(1)})`);
  assertNear(neighbor.x, 500, 0.01, 'Cleared Scrap remained undisturbed');
});

test('Forward jump right beside an uphill adjacent Scrap clears uphill without stalling', () => {
  const tan25 = Math.tan((25 * Math.PI) / 180);
  const surf = (x) => 560 - (x - 400) * tan25;
  const terrain = {
    width: 1400,
    height: 900,
    waterY: 840,
    sampleField: (x, y) => y - surf(x),
    isSolid: (x, y) => x >= 0 && x < 1400 && y >= surf(x),
    findGroundNear: (x, y, up = 14, down = 18) => {
      const sy = surf(x);
      return y - sy <= up && sy - y <= down ? sy : null;
    },
    getSurfaceNormal: () => ({ x: -Math.sin((25 * Math.PI) / 180), y: -Math.cos((25 * Math.PI) / 180) }),
    getBiomeDefAt: () => BIOME_DEFINITIONS.grass,
  };
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 840, terrain });
  const jumper = makeCharacter(465, surf(465) - 3, { grounded: false, vx: CHARACTER_JUMP_VX, vy: CHARACTER_JUMP_VY, fallStartY: surf(465) });
  const higherNeighbor = makeCharacter(500, surf(500));
  const chars = [jumper, higherNeighbor];

  for (let i = 0; i < 120 && !jumper.grounded; i++) {
    world.characterController.stepCharacter(jumper, 1 / 60, { characters: chars });
    world.characterController.resolveCharacterCollisions(chars);
  }
  assert(jumper.grounded && jumper.x > higherNeighbor.x + 25, `Cleared uphill Scrap (x=${jumper.x.toFixed(1)})`);
  assertNear(higherNeighbor.x, 500, 0.01, 'Uphill neighbor undisturbed');
});

test('Backflip climbs cleanly up onto an 80px tall vertical ledge behind the Scrap', () => {
  const surf = (x) => (x <= 480 ? 420 : 500);
  const terrain = {
    width: 1200,
    height: 900,
    waterY: 840,
    sampleField: (x, y) => y - surf(x),
    isSolid: (x, y) => x >= 0 && x < 1200 && y >= surf(x),
    findGroundNear: (x, y, up = 14, down = 18) => {
      const sy = surf(x);
      return y - sy <= up && sy - y <= down ? sy : null;
    },
    getSurfaceNormal: () => ({ x: 0, y: -1 }),
    getBiomeDefAt: () => BIOME_DEFINITIONS.grass,
  };
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 840, terrain });
  const ch = makeCharacter(500, 497, {
    grounded: false,
    facing: 1,
    isBackflipping: true,
    vx: CHARACTER_BACKFLIP_VX,
    vy: CHARACTER_BACKFLIP_VY,
    fallStartY: 500,
  });

  for (let i = 0; i < 120 && !ch.grounded; i++) {
    world.characterController.stepCharacter(ch, 1 / 60, { characters: [ch] });
  }
  assert(ch.grounded && ch.x < 480 && ch.y <= 425, `Backflip landed atop 80px ledge (x=${ch.x.toFixed(1)}, y=${ch.y.toFixed(1)})`);
});

// ---- Hazards, Fall Damage Telemetry, Crater Collapse & Terrain Spawns ----

test('Grounded Scrap becomes airborne immediately when a crater is carved directly beneath its feet', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });
  const ch = makeCharacter(400, 500);

  terrain.carveCraterMask(400, 505, 40);
  world.characterController.stepCharacter(ch, 1 / 60, { characters: [ch] });
  assertEqual(ch.grounded, false, 'Scrap ungrounds when floor disappears underneath');
});

test('Scrap falling into water triggers events.drowned', () => {
  const terrain = makeAnalyticTerrain({ floorY: 960, waterY: 600 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 600, terrain });
  const ch = makeCharacter(400, 580, { grounded: false, vy: 200 });

  let drowned = false;
  for (let i = 0; i < 30; i++) {
    const ev = world.characterController.stepCharacter(ch, 1 / 60, { characters: [ch] });
    if (ev.drowned) {
      drowned = true;
      break;
    }
  }
  assert(drowned, 'Falling below waterY + 10 reports drowned=true');
});

test('Scrap knocked horizontally past world drown boundary reports drowned=true', () => {
  const terrain = makeAnalyticTerrain({ width: 1000, floorY: 700, waterY: 900 });
  const world = new PhysicsWorld({ gravity: 0, worldW: 1000, waterY: 900, terrain });
  const ch = makeCharacter(990, 400, { grounded: false, isKnocked: true, vx: 600, vy: 0 });

  let drowned = false;
  for (let i = 0; i < 30; i++) {
    const ev = world.characterController.stepCharacter(ch, 1 / 60, { characters: [ch] });
    if (ev.drowned) {
      drowned = true;
      break;
    }
  }
  assert(drowned, 'Exiting world boundary past drown margin reports drowned=true');
});

test('Normal flat-ground jump lands below ragdoll fall threshold while high cliff fall exceeds it', () => {
  const terrain = makeAnalyticTerrain({ floorY: 600 });
  const world = new PhysicsWorld({ gravity: GRAVITY, waterY: 900, terrain });

  const hopper = makeCharacter(300, 597, { grounded: false, vx: CHARACTER_JUMP_VX, vy: CHARACTER_JUMP_VY, fallStartY: 600 });
  let hopLand = null;
  for (let i = 0; i < 120 && !hopLand; i++) {
    const ev = world.characterController.stepCharacter(hopper, 1 / 60, { characters: [hopper] });
    if (ev.landed) hopLand = ev;
  }
  assert(hopLand && hopLand.fallDist < RAGDOLL_CONFIG.FALL_DIST_TRIGGER_PX, 'Normal jump never triggers fall ragdoll');

  const dropper = makeCharacter(500, 340, { grounded: false, vy: 0, fallStartY: 340 });
  let dropLand = null;
  for (let i = 0; i < 120 && !dropLand; i++) {
    const ev = world.characterController.stepCharacter(dropper, 1 / 60, { characters: [dropper] });
    if (ev.landed) dropLand = ev;
  }
  assert(dropLand && dropLand.fallDist > RAGDOLL_CONFIG.FALL_DIST_TRIGGER_PX, '260px drop exceeds fall trigger distance');
});

test('computeGroundedRigCenterY lifts sitting quadrupeds cleanly above sloped terrain', () => {
  const standingY = computeGroundedRigCenterY({ y: 400, pivotY: 64, footY: 112, sitFootY: 118, effScaleY: 0.48, groundAngle: 0.35, sitBlend: 0 });
  const sittingY = computeGroundedRigCenterY({ y: 400, pivotY: 64, footY: 112, sitFootY: 118, effScaleY: 0.48, groundAngle: 0.35, sitBlend: 1 });
  assert(sittingY < standingY, 'Sitting quadruped rig lifts slightly higher to prevent terrain overlap');
});

test('TerrainPhysics generates valid grounded spawns across all major map archetypes', () => {
  for (const layout of ['classic_hills', 'swiss_cheese', 'tiered_cliffs', 'arch_canyon']) {
    const terrain = new TerrainPhysics(777, { layout, themeId: 'meadow' });
    const spots = terrain.findSpawnPoints(6, 80);
    assert(spots.length === 6, `${layout} found 6 spawn spots (got ${spots.length})`);
    for (const sp of spots) {
      assert(sp.y < terrain.waterY - 20, `${layout} spawn above water (y=${sp.y})`);
      assert(!terrain.isSolid(sp.x, sp.y - 20), `${layout} spawn headroom clear of solid rock`);
    }
  }
});

if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) throw new Error(`${res.failed} test(s) failed in ${suite.name}`);
}
