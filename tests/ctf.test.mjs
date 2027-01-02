'use strict';

/**
 * Real-Time Capture the Flag (CTF), Strategy AI, & Leader AI Unit Test Suite.
 *
 * Each unit test verifies a single CTF mechanic:
 *  - Flag pickup, carrying, base capture scoring, and full-HP + ammo capture respawn
 *  - Classic CTF rule (own flag must be at base to capture)
 *  - Carrier death on land drops flag (defender touch returns, attacker picks up, 15s auto-return)
 *  - Carrier drowning immediately returns flag to home base
 *  - First-to-targetScore win AND elimination fallback win
 *  - 2x battlefield (5760px) flag base placement & squad spawning
 *  - Concurrent multi-Scrap grappling hooks
 *  - All 6 per-Scrap strategies & TeamLeaderAI dynamic role assignment
 */

import {
  WORLD_W,
  WORLD_H,
  WATER_Y,
  CTF_CONFIG,
} from '../src/game/constants.js';
import { TerrainPhysics } from '../src/game/terrainPhysics.js';
import { WeaponSystem } from '../src/game/projectiles.js';
import { FlagSystem, FLAG_STATE } from '../src/sim/FlagSystem.js';
import { EventBus, SIM_EVENTS } from '../src/ecs/eventBus.js';
import { EcsWorld, COMPONENT } from '../src/ecs/world.js';
import { AI_STRATEGY, AI_STRATEGY_LIST, SQUAD_STRATEGY_PRESETS } from '../src/game/ai/ctfStrategies.js';
import { TeamLeaderAI } from '../src/game/ai/leaderAI.js';
import { RealTimeScrapAI } from '../src/game/ai.js';
import {
  createSuite,
  assert,
  assertEqual,
  assertNear,
  makeAnalyticTerrain,
  makeHeadlessCharacter,
  makeHeadlessScene,
} from './testHarness.mjs';

export const suite = createSuite('Real-Time Capture the Flag');
const { test } = suite;

function makeCtfHarness(opts = {}) {
  const terrain = makeAnalyticTerrain({ floorY: 500, width: 2400 });
  const ecs = new EcsWorld();
  const events = new EventBus();
  const flagSystem = new FlagSystem({
    ecs,
    events,
    targetScore: opts.targetScore ?? 3,
    autoReturnSec: opts.autoReturnSec ?? 15,
    classicReturnRule: opts.classicReturnRule ?? true,
  });
  flagSystem.initFlags(
    ['teamA', 'teamB'],
    { teamA: { x: 240, y: 500 }, teamB: { x: 2160, y: 500 } },
    { teamA: { name: 'Team A', colorHex: '#D65A47' }, teamB: { name: 'Team B', colorHex: '#4B82A6' } }
  );
  const a0 = makeHeadlessCharacter({ id: 'a0', teamId: 'teamA', x: 320, y: 500, hp: 100, maxHp: 100 });
  const b0 = makeHeadlessCharacter({ id: 'b0', teamId: 'teamB', x: 2080, y: 500, hp: 100, maxHp: 100 });
  const scene = makeHeadlessScene({ terrain, characters: [a0, b0] });
  scene.flagSystem = flagSystem;
  scene.ecs = ecs;
  scene.events = events;
  return { terrain, ecs, events, flagSystem, a0, b0, scene };
}

test('FlagSystem registers one ECS flag per team at its base stand', () => {
  const { ecs, flagSystem } = makeCtfHarness();
  assertEqual(flagSystem.flags.length, 2, 'Two team flags initialized');
  assertEqual(ecs.count(COMPONENT.FLAG), 2, 'Both flags registered as ECS components');
  assertEqual(flagSystem.getFlag('teamA').state, FLAG_STATE.AT_BASE, 'Team A flag starts AT_BASE');
  assertEqual(flagSystem.getFlag('teamB').state, FLAG_STATE.AT_BASE, 'Team B flag starts AT_BASE');
});

test('Opposing Scrap picks up enemy flag on contact and carries it', () => {
  const { terrain, events, flagSystem, a0, b0 } = makeCtfHarness();
  let picked = false;
  events.on(SIM_EVENTS.FLAG_PICKED_UP, () => { picked = true; });

  a0.x = 2160;
  a0.y = 500;
  flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);

  const flagB = flagSystem.getFlag('teamB');
  assert(picked, 'FLAG_PICKED_UP event emitted');
  assertEqual(flagB.state, FLAG_STATE.CARRIED, 'Enemy flag enters CARRIED state');
  assertEqual(flagB.carrier, a0, 'Carrier set to opposing Scrap');
  assertEqual(a0.carryingFlag, flagB, 'Scrap tracks carried flag reference');
});

test('Classic CTF rule blocks capture while own flag is stolen away from base', () => {
  const { terrain, flagSystem, a0, b0 } = makeCtfHarness({ classicReturnRule: true });
  // Both Scraps steal each other's flags
  a0.x = 2160;
  b0.x = 240;
  flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);

  // Move a0 back to teamA home stand while teamA's flag is still carried by b0
  a0.x = 240;
  b0.x = 1200;
  const res = flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
  assertEqual(res.capturedBy, null, 'Cannot score while own flag is away');
  assertEqual(flagSystem.getScore('teamA'), 0, 'Score stays 0');
});

test('Capturing enemy flag increments score, resets enemy flag, and respawns carrier at own flag with full HP & refilled ammo', () => {
  const { terrain, events, flagSystem, a0, b0 } = makeCtfHarness();
  let capturedEvent = null;
  events.on(SIM_EVENTS.FLAG_CAPTURED, (ev) => { capturedEvent = ev; });

  // Damage a0 and spend special ammo before pickup
  a0.hp = 35;
  a0.selectWeaponById('hot_spring');
  a0.consumeSelectedAmmo();
  const depletedAmmo = a0.getSelectedWeapon().ammo;
  assert(depletedAmmo < a0.getSelectedWeapon().maxAmmo, 'Special ammo spent prior to capture');

  // Pick up Team B's flag
  a0.x = 2160;
  flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
  assertEqual(flagSystem.getFlag('teamB').state, FLAG_STATE.CARRIED, 'Flag picked up');

  // Deliver to Team A's home stand
  a0.x = 240;
  const res = flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
  assertEqual(res.capturedBy, 'teamA', 'Capture credited to teamA');
  assertEqual(flagSystem.getScore('teamA'), 1, 'Team A score increased to 1');
  assert(capturedEvent && capturedEvent.score === 1, 'FLAG_CAPTURED event emitted');
  assertEqual(flagSystem.getFlag('teamB').state, FLAG_STATE.AT_BASE, 'Captured flag reset to enemy base');
  assertEqual(a0.carryingFlag, null, 'Carrier cleared');
  assertNear(a0.x, flagSystem.getFlag('teamA').baseX, 1, 'Carrier respawned at own team flag X');
  assertEqual(a0.hp, a0.maxHp, 'Carrier restored to full HP on capture respawn');
  assertEqual(a0.getSelectedWeapon().ammo, a0.getSelectedWeapon().maxAmmo, 'Special ammo refilled on capture respawn');
});

test('Reaching targetScore (3) reports immediate score victory', () => {
  const { terrain, flagSystem, a0, b0 } = makeCtfHarness({ targetScore: 3 });
  let winTeam = null;
  for (let cap = 0; cap < 3; cap++) {
    a0.x = 2160;
    flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
    a0.x = 240;
    const res = flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
    winTeam = res.winnerTeamId;
  }
  assertEqual(flagSystem.getScore('teamA'), 3, 'Score reached 3');
  assertEqual(winTeam, 'teamA', 'Team A wins upon reaching targetScore');
});

test('Carrier eliminated on land drops flag; defender touch returns immediately; auto-return fires after timeout', () => {
  const { terrain, flagSystem, a0, b0 } = makeCtfHarness({ autoReturnSec: 15 });
  // a0 steals teamB flag and carries it to mid-field
  a0.x = 2160;
  flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
  a0.x = 1200;
  flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);

  // Carrier dies on land -> flag drops in place
  a0.alive = false;
  flagSystem.handleCarrierEliminated(a0, { drowned: false, waterY: WATER_Y });
  const flagB = flagSystem.getFlag('teamB');
  assertEqual(flagB.state, FLAG_STATE.DROPPED, 'Flag enters DROPPED state on land death');
  assertNear(flagB.x, 1200, 1, 'Flag dropped at carrier X');

  // Defender b0 touches dropped flag -> returns immediately to base
  b0.x = 1200;
  flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
  assertEqual(flagB.state, FLAG_STATE.AT_BASE, 'Defender touch immediately returns dropped flag');
  assertNear(flagB.x, flagB.baseX, 1, 'Returned flag rests at home base');

  // Now verify 15s auto-return when untouched
  a0.alive = true;
  a0.x = 2160;
  b0.x = 1800;
  flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
  a0.x = 1100;
  flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
  a0.alive = false;
  flagSystem.handleCarrierEliminated(a0, { drowned: false, waterY: WATER_Y });
  assertEqual(flagB.state, FLAG_STATE.DROPPED, 'Flag dropped again');
  for (let i = 0; i < 16 * 60; i++) flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
  assertEqual(flagB.state, FLAG_STATE.AT_BASE, 'Dropped flag auto-returns after 15s');
});

test('Carrier drowning in water immediately returns carried flag to home base', () => {
  const { terrain, flagSystem, a0, b0 } = makeCtfHarness();
  a0.x = 2160;
  flagSystem.step(1 / 60, [a0, b0], terrain, WATER_Y);
  a0.x = 1200;
  a0.y = WATER_Y + 4;
  a0.alive = false;
  flagSystem.handleCarrierEliminated(a0, { drowned: true, waterY: WATER_Y });

  const flagB = flagSystem.getFlag('teamB');
  assertEqual(flagB.state, FLAG_STATE.AT_BASE, 'Drowned flag returns immediately to base');
});

test('2x width playfield (5760x1340) generates well-separated flag bases and clustered team spawns', () => {
  const terrain = new TerrainPhysics(2027, {
    layout: 'random',
    archetype: 'classic_hills',
    worldW: WORLD_W,
    worldH: WORLD_H,
    waterY: WATER_Y,
  });
  assertEqual(terrain.width, 5760, 'Default CTF terrain width is 5760px (2x)');
  const bases = terrain.findTeamFlagBases(['teamA', 'teamB']);
  assert(bases.teamA && bases.teamB, 'Both team bases resolved');
  const sep = Math.abs(bases.teamB.x - bases.teamA.x);
  assert(sep > 3200, `Opposed flag bases span across 2x battlefield (sep=${Math.round(sep)}px)`);

  const spawns = terrain.findTeamBaseSpawns(
    [{ slotId: 'teamA', count: 4, spread: 0.45 }, { slotId: 'teamB', count: 4, spread: 0.45 }],
    bases
  );
  assertEqual(spawns.teamA.length, 4, '4 spawns for teamA');
  assertEqual(spawns.teamB.length, 4, '4 spawns for teamB');
});

test('WeaponSystem supports concurrent multi-Scrap grappling hooks simultaneously', () => {
  const terrain = makeAnalyticTerrain({ floorY: 600, wallX: 740, wallWidth: 30 });
  const a0 = makeHeadlessCharacter({ id: 'a0', teamId: 'teamA', x: 500, y: 600, facing: 1, aimAngle: -0.45 });
  const a1 = makeHeadlessCharacter({ id: 'a1', teamId: 'teamA', x: 560, y: 600, facing: 1, aimAngle: -0.5 });
  const scene = makeHeadlessScene({ terrain, characters: [a0, a1] });
  const weapons = new WeaponSystem(scene);
  a0.selectWeaponById('grappling_hook');
  a1.selectWeaponById('grappling_hook');

  weapons.fireWeapon(a0, 0.75);
  weapons.fireWeapon(a1, 0.75);
  assertEqual(weapons.activeGrapples.length, 2, 'Two concurrent grapples active simultaneously');
  assert(weapons.getGrappleForOwner(a0) !== weapons.getGrappleForOwner(a1), 'Distinct grapple per owner Scrap');
});

test('TeamLeaderAI dynamically assigns strategies and dispatches interceptors when own flag is stolen', () => {
  const { terrain, flagSystem, scene } = makeCtfHarness();
  const teamBChars = [
    makeHeadlessCharacter({ id: 'b0', teamId: 'teamB', species: 'kangaroo', x: 2050, y: 500 }),
    makeHeadlessCharacter({ id: 'b1', teamId: 'teamB', species: 'bear', x: 2100, y: 500 }),
    makeHeadlessCharacter({ id: 'b2', teamId: 'teamB', species: 'fox', x: 1950, y: 500 }),
    makeHeadlessCharacter({ id: 'b3', teamId: 'teamB', species: 'giraffe', x: 1900, y: 500 }),
  ];
  const raider = makeHeadlessCharacter({ id: 'a0', teamId: 'teamA', species: 'cat', x: 2160, y: 500 });
  scene.characters = [raider, ...teamBChars];

  const leader = new TeamLeaderAI(scene, 'teamB', 'hard');
  leader.assignTeamStrategies();
  const validIds = new Set(AI_STRATEGY_LIST.map((s) => s.id));
  assert(teamBChars.every((c) => validIds.has(c.aiStrategy)), 'Every CPU Scrap receives a valid CTF strategy');
  assert(teamBChars.some((c) => c.aiStrategy === AI_STRATEGY.GO_FOR_FLAG), 'Leader assigns at least one flag runner');
  assert(teamBChars.some((c) => c.aiStrategy === AI_STRATEGY.DEFEND_FLAG), 'Leader assigns a flag defender');

  // Raider steals Team B's flag -> Leader immediately assigns intercept_carrier!
  flagSystem.step(1 / 60, scene.characters, terrain, WATER_Y);
  assertEqual(flagSystem.getFlag('teamB').state, FLAG_STATE.CARRIED, 'Team B flag stolen');
  leader.assignTeamStrategies();
  assert(
    teamBChars.some((c) => c.aiStrategy === AI_STRATEGY.INTERCEPT_CARRIER),
    'Leader dynamically dispatches intercept_carrier when own flag is stolen'
  );
});

test('RealTimeScrapAI steers toward different goals based on assigned strategy directive', () => {
  const { terrain, flagSystem, a0, b0, scene } = makeCtfHarness();
  // Place a0 in the middle of the map
  a0.x = 1200;
  a0.y = 500;
  const ai = new RealTimeScrapAI(scene, a0, 'medium');

  a0.aiStrategy = AI_STRATEGY.GO_FOR_FLAG;
  ai.decisionTimer = 0;
  ai.update(1 / 60);
  assert(ai.goalX > 1800, `GO_FOR_FLAG heads toward enemy flag (goalX=${Math.round(ai.goalX)})`);

  a0.aiStrategy = AI_STRATEGY.DEFEND_FLAG;
  ai.cancelCharge();
  ai.decisionTimer = 0;
  ai.update(1 / 60);
  assert(ai.goalX < 500, `DEFEND_FLAG heads back toward own home flag (goalX=${Math.round(ai.goalX)})`);
});

test('All squad strategy presets contain only valid canonical strategy IDs', () => {
  const validIds = new Set(AI_STRATEGY_LIST.map((s) => s.id));
  assert(SQUAD_STRATEGY_PRESETS.length >= 4, 'At least 4 squad presets defined');
  for (const p of SQUAD_STRATEGY_PRESETS) {
    assert(p.roles.length >= 4, `${p.id} has full squad roles`);
    for (const r of p.roles) assert(validIds.has(r), `${p.id} role ${r} is valid`);
  }
});

if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) throw new Error(`${res.failed} test(s) failed in ${suite.name}`);
}
