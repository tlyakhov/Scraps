'use strict';

import { AIController, AI_DIFFICULTY_PROFILES } from '../src/game/ai.js';
import {
  createSuite,
  assert,
  assertEqual,
  makeAnalyticTerrain,
  makeHeadlessScrap,
  makeHeadlessScene,
} from './testHarness.mjs';

export const suite = createSuite('AI Behaviors');
const { test } = suite;

// ---- Difficulty Profiles & Lifecycle ----

test('AI difficulty profiles strictly tighten accuracy from easy -> medium -> hard', () => {
  const { easy, medium, hard } = AI_DIFFICULTY_PROFILES;
  assert(easy.angleJitter > medium.angleJitter && medium.angleJitter > hard.angleJitter, 'Angle jitter tightens');
  assert(easy.powerJitter > medium.powerJitter && medium.powerJitter > hard.powerJitter, 'Power jitter tightens');
  assert(easy.dartJitter > medium.dartJitter && medium.dartJitter > hard.dartJitter, 'Dart jitter tightens');
  assert(easy.windReadFactor < medium.windReadFactor && medium.windReadFactor < hard.windReadFactor, 'Wind compensation improves');
});

test('setDifficulty falls back to medium for unknown difficulty identifiers', () => {
  const scene = makeHeadlessScene();
  const ai = new AIController(scene, 'impossible_mode');
  assertEqual(ai.difficulty, 'medium', 'Invalid difficulty defaults to medium');
  ai.setDifficulty('hard');
  assertEqual(ai.difficulty, 'hard', 'Valid difficulty applied');
});

test('startTurn initializes THINK state with positive timer and clears prior plan', () => {
  const scrap = makeHeadlessScrap({ isAI: true });
  const scene = makeHeadlessScene({ scraps: [scrap] });
  const ai = new AIController(scene, 'medium');
  ai.startTurn(scrap);
  assertEqual(ai.state, 'THINK', 'State enters THINK');
  assert(ai.timer > 0, 'Think timer is positive');
  assertEqual(ai.scrap, scrap, 'Active scrap recorded');
  assertEqual(ai.plan, null, 'Prior plan cleared');
});

test('cancel resets AI controller cleanly to IDLE', () => {
  const scrap = makeHeadlessScrap({ isAI: true });
  const scene = makeHeadlessScene({ scraps: [scrap] });
  const ai = new AIController(scene, 'medium');
  ai.startTurn(scrap);
  ai.cancel();
  assertEqual(ai.state, 'IDLE', 'Cancelled state is IDLE');
  assertEqual(ai.scrap, null, 'Scrap cleared on cancel');
});

test('update pauses AI decisions while active Scrap is ragdolled, tumbling, or knocked', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 800, y: 500 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, enemy] });
  const ai = new AIController(scene, 'hard');
  ai.startTurn(aiScrap);
  const initialTimer = ai.timer;

  aiScrap.isRagdoll = true;
  ai.update(0.5);
  assertEqual(ai.timer, initialTimer, 'Timer frozen while ragdolled');

  aiScrap.isRagdoll = false;
  aiScrap.isTumbling = true;
  ai.update(0.5);
  assertEqual(ai.timer, initialTimer, 'Timer frozen while tumbling');

  aiScrap.isTumbling = false;
  aiScrap.isKnocked = true;
  ai.update(0.5);
  assertEqual(ai.timer, initialTimer, 'Timer frozen while knocked');
});

test('AI calls endTurnEarly cleanly when no alive enemy Scraps remain', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
  const deadEnemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 800, y: 500 });
  deadEnemy.alive = false;
  const scene = makeHeadlessScene({ scraps: [aiScrap, deadEnemy] });
  const ai = new AIController(scene, 'medium');

  ai.startTurn(aiScrap);
  ai.update(1.0);
  assertEqual(ai.state, 'DONE', 'State transitions to DONE');
  assertEqual(scene.endedTurnEarly, 1, 'endTurnEarly invoked once');
});

// ---- Target Prioritization & Hazard Avoidance ----

test('Hard AI prioritizes a wounded enemy standing near the water over a healthy distant enemy', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', x: 600, y: 500, isAI: true });
  const healthyFar = makeHeadlessScrap({ id: 'far', teamId: 'teamA', x: 1400, y: 500, hp: 100 });
  const woundedNearWater = makeHeadlessScrap({ id: 'low', teamId: 'teamA', x: 920, y: 860, hp: 20 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, healthyFar, woundedNearWater] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiScrap);
  assertEqual(plan.target.id, 'low', 'Hard AI targets wounded water-edge enemy');
});

test('AI walks right away from an immediate left-side water drop-off', () => {
  const terrain = {
    width: 1600,
    height: 1000,
    waterY: 900,
    isSolid: (x, y) => x >= 490 && y >= 500,
    findTopGroundY: (x) => (x >= 490 ? 500 : null),
    findGroundNear: (x, y) => (x >= 490 && Math.abs(y - 500) <= 20 ? 500 : null),
    sampleField: (x, y) => (x >= 490 ? y - 500 : -50),
    getSurfaceNormal: () => ({ x: 0, y: -1 }),
  };
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 900, y: 500 });
  const scene = makeHeadlessScene({ terrain, scraps: [aiScrap, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiScrap);
  assertEqual(plan.walkDir, 1, 'AI walks right away from left water cliff');
  assert(plan.walkDuration > 0, 'AI schedules safety walk away from water');
});

test('AI walks left away from an immediate right-side water drop-off', () => {
  const terrain = {
    width: 1600,
    height: 1000,
    waterY: 900,
    isSolid: (x, y) => x <= 510 && y >= 500,
    findTopGroundY: (x) => (x <= 510 ? 500 : null),
    findGroundNear: (x, y) => (x <= 510 && Math.abs(y - 500) <= 20 ? 500 : null),
    sampleField: (x, y) => (x <= 510 ? y - 500 : -50),
    getSurfaceNormal: () => ({ x: 0, y: -1 }),
  };
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 200, y: 500 });
  const scene = makeHeadlessScene({ terrain, scraps: [aiScrap, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiScrap);
  assertEqual(plan.walkDir, -1, 'AI walks left away from right water cliff');
  assert(plan.walkDuration > 0, 'AI schedules safety walk away from water');
});

// ---- Weapon Selection & Line-of-Sight Rules ----

test('AI never selects utility tools (shovel, grapple, barrier) for offensive turns', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 950, y: 500 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, enemy] });
  const ai = new AIController(scene, 'hard');

  for (let i = 0; i < 20; i++) {
    const plan = ai._buildPlan(aiScrap);
    const chosen = aiScrap.weapons[plan.weaponIdx];
    assert(!chosen.utility, `AI never picks utility weapon (picked ${chosen.id})`);
  }
});

test('AI never selects a depleted weapon with zero ammo', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'kangaroo', x: 500, y: 500, isAI: true });
  // Deplete all unique weapons (leaving only rocket & grenade)
  for (let i = 2; i < 5; i++) aiScrap.weapons[i].ammo = 0;
  const enemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 540, y: 500 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiScrap);
  assert(aiScrap.weapons[plan.weaponIdx].ammo > 0, 'Chosen weapon always has positive ammo');
});

test('AI chooses melee weapon when enemy stands within close melee range (< 72 px)', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'kangaroo', x: 500, y: 500, isAI: true });
  const closeEnemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 550, y: 500 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, closeEnemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiScrap);
  assertEqual(aiScrap.weapons[plan.weaponIdx].kind, 'melee', 'AI chooses Boxing Uppercut at melee distance');
});

test('Hard AI chooses proximity mine when enemy is close (< 82 px) and no melee weapon exists', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'dog', x: 500, y: 500, isAI: true });
  const closeEnemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 560, y: 500 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, closeEnemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiScrap);
  assertEqual(aiScrap.weapons[plan.weaponIdx].kind, 'mine', 'Dog AI drops mine on close-range enemy');
});

test('AI picks sniper dart when enemy is in clear line of sight (< 850 px)', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'giraffe', x: 500, y: 500, isAI: true });
  // Disable airstrike so dart choice is deterministic
  aiScrap.weapons.find((w) => w.kind === 'airstrike').ammo = 0;
  const enemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiScrap);
  assertEqual(aiScrap.weapons[plan.weaponIdx].kind, 'dart', 'Giraffe picks sniper dart with clear LOS');
});

test('AI avoids sniper dart when a solid terrain wall blocks line of sight', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, wallX: 700, wallWidth: 30 });
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'giraffe', x: 500, y: 500, isAI: true });
  aiScrap.weapons.find((w) => w.kind === 'airstrike').ammo = 0;
  const enemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ terrain, scraps: [aiScrap, enemy] });
  const ai = new AIController(scene, 'hard');

  assertEqual(ai._hasLineOfSight(aiScrap, enemy), false, 'LOS raycast detects intervening terrain wall');
  const plan = ai._buildPlan(aiScrap);
  assert(aiScrap.weapons[plan.weaponIdx].kind !== 'dart', 'AI switches to indirect arc weapon when LOS is blocked');
});

test('AI picks spread fan when enemy is within 380 px with clear line of sight', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'cat', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 760, y: 500 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiScrap);
  assertEqual(aiScrap.weapons[plan.weaponIdx].kind, 'spread', 'Cat picks Triple Claw Fan at mid-close LOS');
});

// ---- Ballistic Trajectory Solving ----

test('Hard AI solves an accurate ballistic Rocket shot on calm flat terrain', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const target = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 1050, y: 500 });
  const scene = makeHeadlessScene({ wind: 0, scraps: [aiScrap, target] });
  const ai = new AIController(scene, 'hard');

  const rocketIdx = aiScrap.weapons.findIndex((w) => w.id === 'rocket');
  const solved = ai._solveForWeapon(aiScrap, rocketIdx, target);
  const sim = ai._simulateShot(aiScrap, aiScrap.weapons[rocketIdx], solved.facing, solved.aimAngle, solved.power, 0, target);
  assertEqual(solved.facing, 1, 'Faces right toward target');
  assert(sim.minDist < 75, `Hard AI rocket lands accurately near target (minDist=${sim.minDist.toFixed(1)}px)`);
});

test('Hard AI compensates for strong headwind when solving Rocket shots', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const target = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 980, y: 500 });

  const calmScene = makeHeadlessScene({ wind: 0, scraps: [aiScrap, target] });
  const windyScene = makeHeadlessScene({ wind: -150, scraps: [aiScrap, target] });
  const calmAI = new AIController(calmScene, 'hard');
  const windyAI = new AIController(windyScene, 'hard');
  const rocketIdx = aiScrap.weapons.findIndex((w) => w.id === 'rocket');

  const windySol = windyAI._solveForWeapon(aiScrap, rocketIdx, target);
  const sim = windyAI._simulateShot(
    aiScrap,
    aiScrap.weapons[rocketIdx],
    windySol.facing,
    windySol.aimAngle,
    windySol.power,
    -150,
    target
  );
  assert(sim.minDist < 90, `Hard AI hits accurately into -150 headwind (minDist=${sim.minDist.toFixed(1)}px)`);
  assert(calmAI.profile.windReadFactor === 1.0, 'Hard AI reads 100% of wind');
});

test('Hard AI solves left-facing shot accurately when enemy is to the left', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 1100, y: 500, isAI: true });
  const target = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 650, y: 500 });
  const scene = makeHeadlessScene({ wind: 0, scraps: [aiScrap, target] });
  const ai = new AIController(scene, 'hard');

  const rocketIdx = aiScrap.weapons.findIndex((w) => w.id === 'rocket');
  const solved = ai._solveForWeapon(aiScrap, rocketIdx, target);
  assertEqual(solved.facing, -1, 'AI flips facing to -1 when enemy is left');
  const sim = ai._simulateShot(aiScrap, aiScrap.weapons[rocketIdx], solved.facing, solved.aimAngle, solved.power, 0, target);
  assert(sim.minDist < 75, `Left-facing rocket lands near target (minDist=${sim.minDist.toFixed(1)}px)`);
});

test('Hard AI solves bouncing Grenade trajectory to land near target', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const target = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 860, y: 500 });
  const scene = makeHeadlessScene({ wind: 0, scraps: [aiScrap, target] });
  const ai = new AIController(scene, 'hard');

  const grenIdx = aiScrap.weapons.findIndex((w) => w.id === 'grenade');
  const solved = ai._solveForWeapon(aiScrap, grenIdx, target);
  const sim = ai._simulateShot(aiScrap, aiScrap.weapons[grenIdx], solved.facing, solved.aimAngle, solved.power, 0, target);
  assert(sim.minDist < 95, `Hard AI grenade bounces close to target (minDist=${sim.minDist.toFixed(1)}px)`);
});

test('AI clamps Airstrike targetPoint safely inside world horizontal margins', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'giraffe', x: 800, y: 500, isAI: true });
  const edgeEnemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 40, y: 500 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, edgeEnemy] });
  const ai = new AIController(scene, 'hard');

  const airIdx = aiScrap.weapons.findIndex((w) => w.kind === 'airstrike');
  const solved = ai._solveForWeapon(aiScrap, airIdx, edgeEnemy);
  assert(solved.targetPoint.x >= 140 && solved.targetPoint.x <= scene.worldW - 140, 'Airstrike target clamped inside world margins');
});

// ---- Turn State Machine Execution ----

test('AI progresses cleanly through THINK -> AIM -> CHARGE -> fireActiveWeapon -> DONE for charged weapons', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const target = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 960, y: 500 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, target] });
  const ai = new AIController(scene, 'hard');

  ai.startTurn(aiScrap);
  let sawCharging = false;
  for (let i = 0; i < 360 && ai.state !== 'DONE'; i++) {
    ai.update(1 / 60);
    if (ai.state === 'CHARGE' && aiScrap.isCharging) sawCharging = true;
  }
  assert(sawCharging, 'AI entered CHARGE state for charged ranged weapon');
  assertEqual(ai.state, 'DONE', 'AI finished turn in DONE state');
  assertEqual(scene.firedCalls.length, 1, 'AI fired weapon exactly once');
  assertEqual(aiScrap.isCharging, false, 'Charge state cleaned up after release');
});

test('AI fires instant-fire weapons directly from AIM without entering CHARGE', () => {
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'kangaroo', x: 500, y: 500, isAI: true });
  const closeEnemy = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 545, y: 500 });
  const scene = makeHeadlessScene({ scraps: [aiScrap, closeEnemy] });
  const ai = new AIController(scene, 'hard');

  ai.startTurn(aiScrap);
  let enteredCharge = false;
  for (let i = 0; i < 240 && ai.state !== 'DONE'; i++) {
    ai.update(1 / 60);
    if (ai.state === 'CHARGE') enteredCharge = true;
  }
  assert(!enteredCharge, 'Instant-fire melee skips CHARGE phase');
  assertEqual(ai.state, 'DONE', 'Turn completed');
  assertEqual(scene.firedCalls.length, 1, 'Instant-fire weapon triggered once');
  assertEqual(scene.firedCalls[0].power, 1.0, 'Instant-fire uses power=1.0');
});

test('AI aborts MOVE early and re-solves aim if walking reaches a water drop-off', () => {
  const terrain = {
    width: 1600,
    height: 1000,
    waterY: 900,
    isSolid: (x, y) => x <= 560 && y >= 500,
    findTopGroundY: (x) => (x <= 560 ? 500 : null),
    findGroundNear: (x, y) => (x <= 560 && Math.abs(y - 500) <= 20 ? 500 : null),
    sampleField: (x, y) => (x <= 560 ? y - 500 : -50),
  };
  const aiScrap = makeHeadlessScrap({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 525, y: 500, isAI: true });
  const target = makeHeadlessScrap({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ terrain, scraps: [aiScrap, target] });
  const ai = new AIController(scene, 'hard');

  ai.scrap = aiScrap;
  ai.state = 'MOVE';
  ai.timer = 2.0;
  ai.plan = { weaponIdx: 0, target, facing: 1, aimAngle: -0.6, power: 0.5, walkDir: 1, walkDuration: 2.0 };

  for (let i = 0; i < 30 && ai.state === 'MOVE'; i++) {
    ai.update(1 / 60);
  }
  assertEqual(ai.state, 'AIM', 'AI stopped before cliff drop-off and switched to AIM');
  assert(aiScrap.x <= 545, `AI stayed safely on plateau (x=${aiScrap.x.toFixed(1)})`);
});

if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) throw new Error(`${res.failed} test(s) failed in ${suite.name}`);
}
