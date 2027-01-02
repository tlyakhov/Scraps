'use strict';

import {
  AIController,
  RealTimeScrapAI,
  TeamAIManager,
  TeamLeaderAI,
  AI_STRATEGY,
  AI_DIFFICULTY_ORDER,
  AI_DIFFICULTY_PROFILES,
  NEURAL_AI_SPEC,
} from '../src/game/ai.js';
import {
  aimToAngleBinRes,
  angleBinResToAim,
  powerToBinRes,
  powerBinResToValue,
  worldToGoalCell,
  goalCellToWorld,
} from '../src/game/ai/neuralConfig.js';
import { encodeBattleState, isWalkStepSafe } from '../src/game/ai/stateEncoder.js';
import { planRouteToGoalCell } from '../src/game/ai/terrainTraverser.js';
import { SLOT_CONTROL_OPTIONS, resolveSlotControl } from '../src/game/matchConfig.js';
import {
  createSuite,
  assert,
  assertEqual,
  makeAnalyticTerrain,
  makeHeadlessCharacter,
  makeHeadlessScene,
} from './testHarness.mjs';

export const suite = createSuite('AI Behaviors');
const { test } = suite;

// ---- 5-Tier Difficulty Profiles & Config ----

test('AI exposes 5 difficulty tiers strictly tightening from novice -> easy -> medium -> hard -> master', () => {
  assertEqual(AI_DIFFICULTY_ORDER.length, 5, 'Exactly 5 CPU difficulty tiers');
  const tiers = AI_DIFFICULTY_ORDER.map((id) => AI_DIFFICULTY_PROFILES[id]);
  for (let i = 0; i < tiers.length; i++) {
    assert(Boolean(tiers[i]), `Difficulty profile ${AI_DIFFICULTY_ORDER[i]} exists`);
    assertEqual(tiers[i].tier, i + 1, `Tier number matches order for ${tiers[i].id}`);
    if (i > 0) {
      assert(tiers[i - 1].temperature > tiers[i].temperature, `Temperature tightens ${tiers[i - 1].id} -> ${tiers[i].id}`);
      assert(tiers[i - 1].angleScatter > tiers[i].angleScatter, `Angle scatter tightens ${tiers[i - 1].id} -> ${tiers[i].id}`);
      assert(tiers[i - 1].powerScatter > tiers[i].powerScatter, `Power scatter tightens ${tiers[i - 1].id} -> ${tiers[i].id}`);
      assert(tiers[i - 1].airstrikeFuzz > tiers[i].airstrikeFuzz, `Airstrike fuzz tightens ${tiers[i - 1].id} -> ${tiers[i].id}`);
    }
  }
  assertEqual(AI_DIFFICULTY_PROFILES.master.angleScatter, 0, 'Master tier has zero artificial aim scatter');
  assertEqual(AI_DIFFICULTY_PROFILES.master.powerScatter, 0, 'Master tier has zero artificial power scatter');
});

test('SLOT_CONTROL_OPTIONS and resolveSlotControl support human + all 5 CPU difficulty levels', () => {
  assertEqual(SLOT_CONTROL_OPTIONS.length, 6, 'Human + 5 CPU options available');
  for (const id of AI_DIFFICULTY_ORDER) {
    const resolved = resolveSlotControl(`cpu_${id}`, 'teamA');
    assertEqual(resolved.isAI, true, `cpu_${id} resolves to AI`);
    assertEqual(resolved.aiSkill, id, `cpu_${id} preserves aiSkill=${id}`);
  }
});

test('setDifficulty falls back to medium for unknown difficulty identifiers and accepts all 5 tiers', () => {
  const scene = makeHeadlessScene();
  const ai = new AIController(scene, 'impossible_mode');
  assertEqual(ai.difficulty, 'medium', 'Invalid difficulty defaults to medium');
  for (const id of AI_DIFFICULTY_ORDER) {
    ai.setDifficulty(id);
    assertEqual(ai.difficulty, id, `Valid difficulty ${id} applied`);
  }
});

// ---- Action Codec & State Encoder ----

test('Angle and power action codecs round-trip accurately across all 4 quadrants', () => {
  const cases = [
    [1, -0.785],
    [1, 0.35],
    [-1, -0.785],
    [-1, 0.35],
    [1, -1.38],
    [-1, -1.38],
  ];
  for (const [facing, localAngle] of cases) {
    const { bin, res } = aimToAngleBinRes(facing, localAngle);
    const decoded = angleBinResToAim(bin, res, 0);
    assertEqual(decoded.facing, facing, `Facing preserved for (${facing}, ${localAngle})`);
    assert(
      Math.abs(decoded.aimAngle - localAngle) < 0.02,
      `Local aimAngle round-trips within 0.02 rad (got ${decoded.aimAngle.toFixed(3)} vs ${localAngle})`
    );
  }
  for (const p of [0.08, 0.33, 0.55, 0.82, 0.99]) {
    const { bin, res } = powerToBinRes(p);
    const decoded = powerBinResToValue(bin, res, 0);
    assert(Math.abs(decoded - p) < 0.015, `Power ${p} round-trips cleanly (got ${decoded.toFixed(3)})`);
  }
  const gCell = worldToGoalCell(1280, 520, 1920, 960);
  const gWorld = goalCellToWorld(gCell, 1920, 960);
  assert(Math.abs(gWorld.x - 1280) < 90 && Math.abs(gWorld.y - 520) < 90, 'Spatial goal cell round-trips to world coords');
});

test('encodeBattleState produces finite exact-shape tensors and respects weapon ammo masks', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'giraffe', x: 500, y: 500, isAI: true });
  aiCharacter.weapons[3].ammo = 0;
  aiCharacter.weapons[4].ammo = 0;
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, enemy], wind: 110 });
  scene.weapons = { mines: [{ alive: true, x: 540, y: 494 }] };

  const obs = encodeBattleState(scene, aiCharacter);
  assertEqual(obs.globalFeat.length, NEURAL_AI_SPEC.GLOBAL_DIM, 'globalFeat matches GLOBAL_DIM');
  assertEqual(obs.localGrid.length, 3 * 16 * 16, 'localGrid is 3x16x16');
  assertEqual(obs.mapGrid.length, NEURAL_AI_SPEC.MAP_C * NEURAL_AI_SPEC.MAP_H * NEURAL_AI_SPEC.MAP_W, 'mapGrid is 5x24x48');
  assertEqual(obs.goalMask.length, NEURAL_AI_SPEC.N_GOAL_CELLS, 'goalMask is 12x24');
  assertEqual(obs.entityTokens.length, NEURAL_AI_SPEC.MAX_ENTITIES * NEURAL_AI_SPEC.ENTITY_DIM, 'entityTokens matches MAX_ENTITIES x ENTITY_DIM');
  assertEqual(obs.weaponFeats.length, NEURAL_AI_SPEC.N_WEAPONS * NEURAL_AI_SPEC.WEAPON_DIM, 'weaponFeats matches N_WEAPONS x WEAPON_DIM');
  assertEqual(obs.weaponMask[3], 0, 'Depleted weapon slot 3 is masked out');
  assertEqual(obs.weaponMask[4], 0, 'Depleted weapon slot 4 is masked out');
  assertEqual(obs.weaponMask[0], 1, 'Infinite shared slot 0 is enabled');
  assert(obs.entities.some((e) => e.isMine), 'Nearby proximity mine encoded in entity tokens');
  for (let i = 0; i < obs.globalFeat.length; i++) {
    assert(Number.isFinite(obs.globalFeat[i]), `globalFeat[${i}] is finite`);
  }
});

test('Terrain-graph traverser plans reachable full-map routes around chasms', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, width: 1920 });
  const ch = makeHeadlessCharacter({ id: 'ai', teamId: 'teamA', x: 300, y: 500 });
  const scene = makeHeadlessScene({ terrain, characters: [ch] });
  const obs = encodeBattleState(scene, ch);
  const goalCell = worldToGoalCell(1200, 490, 1920, scene.waterY);
  const route = planRouteToGoalCell(scene, ch, obs.mapGrid, goalCell, 220);
  assertEqual(route.dir, 1, 'Routes rightward toward distant target cell');
  assert(route.endX > ch.x, 'Route makes positive forward progress');
});

// ---- Real-Time Per-Scrap AI & Squad Manager ----

test('RealTimeScrapAI pauses control while Scrap is ragdolled, tumbling, or knocked', () => {
  const aiChar = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
  aiChar.isRagdoll = true;
  aiChar.isCharging = true;
  aiChar.chargeRatio = 0.5;
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 800, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiChar, enemy] });
  const ai = new RealTimeScrapAI(scene, aiChar, 'hard');

  ai.decisionTimer = 0;
  ai.update(1 / 60);
  assertEqual(aiChar.isCharging, false, 'Charging cancelled while ragdolled');
  assertEqual(ai.shotPlan, null, 'No shot queued while ragdolled');
});

test('RealTimeScrapAI cancels charge cleanly via cancelCharge and human takeover', () => {
  const aiChar = makeHeadlessCharacter({ id: 'a0', teamId: 'teamA', x: 500, y: 500, isAI: false });
  const enemy = makeHeadlessCharacter({ id: 'b0', teamId: 'teamB', x: 900, y: 500, isAI: true });
  const scene = makeHeadlessScene({ characters: [aiChar, enemy] });
  const mgr = new TeamAIManager(scene);
  mgr.initForMatch(
    [aiChar, enemy],
    { teamA: { isAI: false, aiSkill: 'medium' }, teamB: { isAI: true, aiSkill: 'hard' } },
    'teamA'
  );

  aiChar.isCharging = true;
  aiChar.chargeRatio = 0.45;
  mgr.onHumanTakeover(aiChar);
  assertEqual(aiChar.isCharging, false, 'Human takeover clears AI charge state');
  assertEqual(aiChar.chargeRatio, 0, 'Human takeover resets chargeRatio');
});

test('RealTimeScrapAI aims right toward right-side target and left toward left-side target', () => {
  const makeShotCase = (shooterX, targetX) => {
    const terrain = makeAnalyticTerrain({ floorY: 500 });
    const shooter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', x: shooterX, y: 500, isAI: true });
    shooter.aiStrategy = AI_STRATEGY.KILL_NEARBY;
    const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: targetX, y: 500 });
    const scene = makeHeadlessScene({ terrain, characters: [shooter, target] });
    const ai = new RealTimeScrapAI(scene, shooter, 'master');
    ai.decisionTimer = 0;
    ai.update(1 / 60);
    return ai.shotPlan;
  };

  const rightPlan = makeShotCase(400, 820);
  const leftPlan = makeShotCase(1000, 580);
  assert(rightPlan !== null && rightPlan.facing === 1, 'Aims right toward right-side enemy');
  assert(leftPlan !== null && leftPlan.facing === -1, 'Aims left toward left-side enemy');
});

test('RealTimeScrapAI never selects a depleted weapon with zero ammo', () => {
  const shooter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'giraffe', x: 500, y: 500, isAI: true });
  shooter.aiStrategy = AI_STRATEGY.KILL_NEARBY;
  for (const w of shooter.weapons) {
    if (!w.shared) w.ammo = 0;
  }
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 860, y: 500 });
  const scene = makeHeadlessScene({ characters: [shooter, target] });
  const ai = new RealTimeScrapAI(scene, shooter, 'master');
  ai.decisionTimer = 0;
  ai.update(1 / 60);
  assert(ai.shotPlan !== null, 'Produced shot plan with remaining shared weapons');
  assert(shooter.weapons[ai.shotPlan.weaponIdx].ammo > 0, 'Selected weapon has remaining ammo > 0');
});

test('RealTimeScrapAI fires instant-fire weapons without entering charge ramp', () => {
  const shooter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'giraffe', x: 500, y: 500, isAI: true });
  shooter.aiStrategy = AI_STRATEGY.KILL_NEARBY;
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 860, y: 500 });
  const scene = makeHeadlessScene({ characters: [shooter, target] });
  let firedCalls = 0;
  scene.fireCharacterWeapon = () => { firedCalls++; return true; };

  const ai = new RealTimeScrapAI(scene, shooter, 'master');
  ai.shotPlan = { weaponIdx: 2, facing: 1, aimAngle: 0, power: 1.0, targetPoint: null }; // Slingshot (instantFire)
  ai.aimHoldTimer = 0;
  for (let i = 0; i < 40 && firedCalls === 0; i++) {
    ai.update(1 / 30);
    assertEqual(shooter.isCharging, false, 'Instant weapon never enters charge state');
  }
  assertEqual(firedCalls, 1, 'Fired instant weapon directly after aiming');
});

test('RealTimeScrapAI charges and fires ballistic weapons cleanly in real time', () => {
  const shooter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ characters: [shooter, target] });
  let firedPower = null;
  scene.fireCharacterWeapon = (_ch, pwr) => { firedPower = pwr; return true; };

  const ai = new RealTimeScrapAI(scene, shooter, 'master');
  ai.shotPlan = { weaponIdx: 0, facing: 1, aimAngle: -0.5, power: 0.45, targetPoint: null };
  ai.aimHoldTimer = 0;
  let sawCharging = false;
  for (let i = 0; i < 90 && firedPower === null; i++) {
    ai.update(1 / 30);
    if (shooter.isCharging) sawCharging = true;
  }
  assert(sawCharging, 'Entered charge state for charged rocket');
  assert(firedPower !== null && firedPower >= 0.44, `Fired rocket at planned power (got ${firedPower})`);
});

test('RealTimeScrapAI stops safely at water drop-offs instead of walking into the ocean', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, width: 1200, cliffRightX: 540 });
  const ch = makeHeadlessCharacter({ id: 'ai', teamId: 'teamA', x: 515, y: 500, isAI: true });
  const scene = makeHeadlessScene({ terrain, characters: [ch] });
  // Remove grappling hook so AI must stop safely at edge
  ch.weapons.forEach((w) => { if (w.kind === 'grapple') w.ammo = 0; });

  assertEqual(isWalkStepSafe(scene, ch, 1, 28), false, 'Immediate rightward step into ocean flagged unsafe');
  const ai = new RealTimeScrapAI(scene, ch, 'hard');
  ai.goalX = 950;
  ai.moveDir = 1;
  ai.decisionTimer = 5;
  const startX = ch.x;
  for (let i = 0; i < 20; i++) ai.update(1 / 60);
  assert(ch.x <= 535, `AI refused to walk off cliff into ocean (startX=${startX}, x=${ch.x.toFixed(1)})`);
});

test('TeamAIManager skips the currently human-controlled Scrap while driving all teammates & CPU teams', () => {
  const h0 = makeHeadlessCharacter({ id: 'a0', teamId: 'teamA', x: 400, y: 500, isAI: false });
  const h1 = makeHeadlessCharacter({ id: 'a1', teamId: 'teamA', x: 450, y: 500, isAI: false });
  const e0 = makeHeadlessCharacter({ id: 'b0', teamId: 'teamB', x: 1200, y: 500, isAI: true });
  const scene = makeHeadlessScene({ characters: [h0, h1, e0] });
  const mgr = new TeamAIManager(scene);
  mgr.initForMatch(
    [h0, h1, e0],
    { teamA: { isAI: false, aiSkill: 'medium' }, teamB: { isAI: true, aiSkill: 'hard' } },
    'teamA'
  );

  assertEqual(mgr.leaders.has('teamB'), true, 'CPU team gets a TeamLeaderAI');
  assertEqual(mgr.leaders.has('teamA'), false, 'Human team does not get an automatic TeamLeaderAI');

  h1.aiStrategy = AI_STRATEGY.KILL_NEARBY;
  const h0StartX = h0.x;
  const h1StartX = h1.x;
  for (let i = 0; i < 35; i++) mgr.update(1 / 30, h0);
  assertEqual(h0.x, h0StartX, 'Human-controlled Scrap h0 is untouched by AI');
  assert(h1.x !== h1StartX || mgr.scrapAIs.get(h1).moveDir !== 0, 'Non-controlled teammate h1 is driven by CPU AI');
});

if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) throw new Error(`${res.failed} test(s) failed in ${suite.name}`);
}
