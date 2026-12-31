'use strict';

import {
  AIController,
  AI_DIFFICULTY_ORDER,
  AI_DIFFICULTY_PROFILES,
  NEURAL_AI_SPEC,
  getLoadedPolicy,
} from '../src/game/ai.js';
import {
  aimToAngleBinRes,
  angleBinResToAim,
  powerToBinRes,
  powerBinResToValue,
  worldToGoalCell,
  goalCellToWorld,
} from '../src/game/ai/neuralConfig.js';
import { encodeBattleState } from '../src/game/ai/stateEncoder.js';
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

// ---- 5-Tier Neural Difficulty Profiles & Config ----

test('Neural AI exposes 5 difficulty tiers strictly tightening from novice -> easy -> medium -> hard -> master', () => {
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

test('planRouteToGoalCell routes holistically across terrain toward distant waypoints', () => {
  const terrain = makeAnalyticTerrain({ floorY: 540 });
  const ch = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', x: 300, y: 540, isAI: true });
  const en = makeHeadlessCharacter({ id: 'en', teamId: 'teamA', x: 1500, y: 540 });
  const scene = makeHeadlessScene({ terrain, characters: [ch, en] });
  const obs = encodeBattleState(scene, ch);
  const farGoal = worldToGoalCell(1480, 520, scene.worldW || 1920, scene.waterY || 960);
  const route = planRouteToGoalCell(scene, ch, obs.mapGrid, farGoal, 200);
  assertEqual(route.dir, 1, 'Traverser steers right toward far-side goal');
  assert(route.duration > 0.5 && route.endX > ch.x + 80, 'Traverser commits a meaningful movement leg');
});

test('Trained Micro-Transformer weights load cleanly and run pure-JS inference with zero NaN', () => {
  const policy = getLoadedPolicy();
  assert(Boolean(policy && policy.ready), 'Pre-trained neural policy binary loads synchronously in JSC');

  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, enemy] });
  const obs = encodeBattleState(scene, aiCharacter);

  // Warm up JIT once, then verify steady-state inference latency
  policy.act(obs, { temperature: 0.1 });
  const t0 = Date.now();
  const act = policy.act(obs, { temperature: 0.1 });
  const elapsedMs = Date.now() - t0;

  assert(act.preGoalCell >= 0 && act.preGoalCell < NEURAL_AI_SPEC.N_GOAL_CELLS, 'Valid preGoalCell output');
  assert(act.retGoalCell >= 0 && act.retGoalCell < NEURAL_AI_SPEC.N_GOAL_CELLS, 'Valid retGoalCell output');
  assert(act.weaponIdx >= 0 && act.weaponIdx < NEURAL_AI_SPEC.N_WEAPONS, 'Valid weaponIdx output');
  assert(act.angleBin >= 0 && act.angleBin < NEURAL_AI_SPEC.N_ANGLE_BINS, 'Valid angleBin output');
  assert(act.powerBin >= 0 && act.powerBin < NEURAL_AI_SPEC.N_POWER_BINS, 'Valid powerBin output');
  assert(Number.isFinite(act.value), 'Critic value estimate is finite');
  assert(elapsedMs < 50, `Pure-JS inference is fast (took ${elapsedMs}ms)`);
});

// ---- AIController Lifecycle & Safety ----

test('startTurn initializes THINK state with positive timer and clears prior plan', () => {
  const character = makeHeadlessCharacter({ isAI: true });
  const scene = makeHeadlessScene({ characters: [character] });
  const ai = new AIController(scene, 'medium');
  ai.startTurn(character);
  assertEqual(ai.state, 'THINK', 'State enters THINK');
  assert(ai.timer > 0, 'Think timer is positive');
  assertEqual(ai.character, character, 'Active character recorded');
  assertEqual(ai.plan, null, 'Prior plan cleared');
});

test('cancel resets AI controller cleanly to IDLE', () => {
  const character = makeHeadlessCharacter({ isAI: true });
  const scene = makeHeadlessScene({ characters: [character] });
  const ai = new AIController(scene, 'medium');
  ai.startTurn(character);
  ai.cancel();
  assertEqual(ai.state, 'IDLE', 'Cancelled state is IDLE');
  assertEqual(ai.character, null, 'Character cleared on cancel');
});

test('update pauses AI decisions while active character is ragdolled, tumbling, or knocked', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 800, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'hard');
  ai.startTurn(aiCharacter);
  const initialTimer = ai.timer;

  aiCharacter.isRagdoll = true;
  ai.update(0.5);
  assertEqual(ai.timer, initialTimer, 'Timer frozen while ragdolled');

  aiCharacter.isRagdoll = false;
  aiCharacter.isTumbling = true;
  ai.update(0.5);
  assertEqual(ai.timer, initialTimer, 'Timer frozen while tumbling');

  aiCharacter.isTumbling = false;
  aiCharacter.isKnocked = true;
  ai.update(0.5);
  assertEqual(ai.timer, initialTimer, 'Timer frozen while knocked');
});

test('AI calls endTurnEarly cleanly when no alive enemy characters remain', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
  const deadEnemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 800, y: 500 });
  deadEnemy.alive = false;
  const scene = makeHeadlessScene({ characters: [aiCharacter, deadEnemy] });
  const ai = new AIController(scene, 'medium');

  ai.startTurn(aiCharacter);
  ai.update(1.0);
  assertEqual(ai.state, 'DONE', 'State transitions to DONE');
  assertEqual(scene.endedTurnEarly, 1, 'endTurnEarly invoked once');
});

test('AI stays locked on multi-shot weapon (Slingshot / Sniper) for Shot 2 during _multiShotActive', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, enemy] });
  const slingIdx = aiCharacter.weapons.findIndex((w) => w.id === 'slingshot');
  aiCharacter.selectWeapon(slingIdx, true);
  scene._multiShotActive = true;
  scene.shotsRemainingThisTurn = 1;

  const ai = new AIController(scene, 'master');
  const plan = ai._buildPlan(aiCharacter);
  assertEqual(plan.weaponIdx, slingIdx, 'Neural AI stays locked on Slingshot for 2nd shot via weaponMask');
});

test('AI never selects a depleted weapon with zero ammo', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'kangaroo', x: 500, y: 500, isAI: true });
  for (let i = 3; i < aiCharacter.weapons.length; i++) aiCharacter.weapons[i].ammo = 0;
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 540, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'master');

  for (let trial = 0; trial < 12; trial++) {
    const plan = ai._buildPlan(aiCharacter);
    assert(aiCharacter.weapons[plan.weaponIdx].ammo > 0, 'Chosen weapon always has positive ammo');
  }
});

test('Master neural AI aims right toward right-side target and left toward left-side target', () => {
  const rightAi = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 450, y: 500, isAI: true });
  const rightEnemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 950, y: 500 });
  const sceneR = makeHeadlessScene({ characters: [rightAi, rightEnemy] });
  const planR = new AIController(sceneR, 'master')._buildPlan(rightAi, false);
  assertEqual(planR.facing, 1, 'Master AI faces right toward enemy on right');

  const leftAi = makeHeadlessCharacter({ id: 'ai2', teamId: 'teamB', species: 'capybara', x: 1100, y: 500, isAI: true });
  const leftEnemy = makeHeadlessCharacter({ id: 'hu2', teamId: 'teamA', x: 600, y: 500 });
  const sceneL = makeHeadlessScene({ characters: [leftAi, leftEnemy] });
  const planL = new AIController(sceneL, 'master')._buildPlan(leftAi, false);
  assertEqual(planL.facing, -1, 'Master AI faces left toward enemy on left');
});

test('Master neural AI avoids stepping off immediate left or right cliff drop-offs', () => {
  for (const leftCliff of [true, false]) {
    const terrain = {
      width: 1600,
      height: 1000,
      waterY: 900,
      isSolid: (x, y) => (leftCliff ? x >= 490 : x <= 510) && y >= 500,
      findTopGroundY: (x) => ((leftCliff ? x >= 490 : x <= 510) ? 500 : null),
      findGroundNear: (x, y) => ((leftCliff ? x >= 490 : x <= 510) && Math.abs(y - 500) <= 20 ? 500 : null),
      sampleField: (x, y) => ((leftCliff ? x >= 490 : x <= 510) ? y - 500 : -50),
      getSurfaceNormal: () => ({ x: 0, y: -1 }),
    };
    const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
    const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: leftCliff ? 900 : 200, y: 500 });
    const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, enemy] });
    const plan = new AIController(scene, 'master')._buildPlan(aiCharacter, true);
    if (leftCliff) {
      assert(plan.walkDir >= 0, 'AI never walks left into left cliff water drop-off');
    } else {
      assert(plan.walkDir <= 0, 'AI never walks right into right cliff water drop-off');
    }
  }
});

test('AI progresses cleanly through THINK -> AIM -> CHARGE -> fireActiveWeapon -> DONE for charged weapons', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  // Keep only charged shared Rocket/Grenade so this test specifically exercises CHARGE state
  for (let i = 2; i < aiCharacter.weapons.length; i++) aiCharacter.weapons[i].ammo = 0;
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 960, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, target] });
  const ai = new AIController(scene, 'master');

  ai.startTurn(aiCharacter);
  let sawCharging = false;
  for (let i = 0; i < 360 && ai.state !== 'DONE'; i++) {
    ai.update(1 / 60);
    if (ai.state === 'CHARGE' && aiCharacter.isCharging) sawCharging = true;
  }
  assert(sawCharging, 'AI entered CHARGE state for charged ranged weapon');
  assertEqual(ai.state, 'DONE', 'AI finished turn in DONE state');
  assertEqual(scene.firedCalls.length, 1, 'AI fired weapon exactly once');
  assertEqual(aiCharacter.isCharging, false, 'Charge state cleaned up after release');
});

test('AI fires instant-fire weapons directly from AIM without entering CHARGE', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'kangaroo', x: 500, y: 500, isAI: true });
  const meleeIdx = aiCharacter.weapons.findIndex((w) => w.instantFire);
  const closeEnemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 545, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, closeEnemy] });
  const ai = new AIController(scene, 'master');

  ai.character = aiCharacter;
  ai.plan = { weaponIdx: meleeIdx, facing: 1, aimAngle: -0.2, power: 1.0, target: closeEnemy, targetPoint: null, walkDir: 0, walkDuration: 0 };
  aiCharacter.selectWeapon(meleeIdx, true);
  ai.state = 'AIM';
  ai.timer = 0.05;

  let enteredCharge = false;
  for (let i = 0; i < 180 && ai.state !== 'DONE'; i++) {
    ai.update(1 / 60);
    if (ai.state === 'CHARGE') enteredCharge = true;
  }
  assert(!enteredCharge, 'Instant-fire melee skips CHARGE phase');
  assertEqual(ai.state, 'DONE', 'Turn completed');
  assertEqual(scene.firedCalls.length, 1, 'Instant-fire weapon triggered once');
  assertEqual(scene.firedCalls[0].power, 1.0, 'Instant-fire uses power=1.0');
});

test('AI aborts MOVE early and re-plans from post-walk position if walking reaches a water drop-off', () => {
  const terrain = {
    width: 1600,
    height: 1000,
    waterY: 900,
    isSolid: (x, y) => x <= 560 && y >= 500,
    findTopGroundY: (x) => (x <= 560 ? 500 : null),
    findGroundNear: (x, y) => (x <= 560 && Math.abs(y - 500) <= 20 ? 500 : null),
    sampleField: (x, y) => (x <= 560 ? y - 500 : -50),
  };
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 525, y: 500, isAI: true });
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, target] });
  const ai = new AIController(scene, 'master');

  ai.character = aiCharacter;
  ai.state = 'MOVE';
  ai.timer = 2.0;
  ai.plan = { weaponIdx: 0, target, facing: 1, aimAngle: -0.6, power: 0.5, walkDir: 1, walkDuration: 2.0 };

  for (let i = 0; i < 30 && ai.state === 'MOVE'; i++) {
    ai.update(1 / 60);
  }
  assertEqual(ai.state, 'AIM', 'AI stopped before cliff drop-off and switched to AIM');
  assert(aiCharacter.x <= 545, `AI stayed safely on plateau (x=${aiCharacter.x.toFixed(1)})`);
});

if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) throw new Error(`${res.suiteName}: ${res.failed} test(s) failed`);
}
