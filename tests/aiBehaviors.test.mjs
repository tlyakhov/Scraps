'use strict';

import { AIController, AI_DIFFICULTY_PROFILES, AI_PLANNER_CONFIG } from '../src/game/ai.js';
import { WeaponSystem } from '../src/game/projectiles.js';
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
  const character = makeHeadlessCharacter({ isAI: true });
  const scene = makeHeadlessScene({ characters: [character] });
  const ai = new AIController(scene, 'medium');
  ai.startTurn(character);
  assertEqual(ai.state, 'THINK', 'State enters THINK');
  assert(ai.timer > 0, 'Think timer is positive');
  assertEqual(ai.character, character, 'Active scrap recorded');
  assertEqual(ai.plan, null, 'Prior plan cleared');
});

test('cancel resets AI controller cleanly to IDLE', () => {
  const character = makeHeadlessCharacter({ isAI: true });
  const scene = makeHeadlessScene({ characters: [character] });
  const ai = new AIController(scene, 'medium');
  ai.startTurn(character);
  ai.cancel();
  assertEqual(ai.state, 'IDLE', 'Cancelled state is IDLE');
  assertEqual(ai.character, null, 'Scrap cleared on cancel');
});

test('update pauses AI decisions while active Scrap is ragdolled, tumbling, or knocked', () => {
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

test('AI calls endTurnEarly cleanly when no alive enemy Scraps remain', () => {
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

// ---- Target Prioritization & Hazard Avoidance ----

test('Hard AI prioritizes a wounded enemy standing near the water over a healthy distant enemy', () => {
  const terrain = makeAnalyticTerrain({ floorY: 900, waterY: 960 });
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', x: 600, y: 500, isAI: true });
  const healthyFar = makeHeadlessCharacter({ id: 'far', teamId: 'teamA', x: 1400, y: 500, hp: 100 });
  const woundedNearWater = makeHeadlessCharacter({ id: 'low', teamId: 'teamA', x: 920, y: 860, hp: 20 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, healthyFar, woundedNearWater] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiCharacter);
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
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 900, y: 500 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiCharacter);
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
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 200, y: 500 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiCharacter);
  assertEqual(plan.walkDir, -1, 'AI walks left away from right water cliff');
  assert(plan.walkDuration > 0, 'AI schedules safety walk away from water');
});

// ---- Weapon Selection & Line-of-Sight Rules ----

test('AI plans 3 turns ahead and uses offensive weapons cleanly when clear lethal shots exist', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 950, y: 500, hp: 35 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiCharacter);
  assertEqual(plan.horizonTurns, 3, 'AI plans 3 turns ahead (HORIZON_TURNS === 3)');
  assertEqual(AI_PLANNER_CONFIG.HORIZON_TURNS, 3, 'Planner horizon configured to 3 turns');
  assert(plan.lookahead && Number.isFinite(plan.lookahead.turn1Value), 'Lookahead records Turn 1 value');
  assert(Number.isFinite(plan.lookahead.turn2CounterThreat), 'Lookahead evaluates Turn 2 enemy counter-threat');
  assert(Number.isFinite(plan.lookahead.turn3FollowUp), 'Lookahead evaluates Turn 3 follow-up opportunity');
  assert(!aiCharacter.weapons[plan.weaponIdx].utility, 'AI finishes wounded exposed enemy directly');
});

test('AI uses Paper Shovel to dig a Turn-3 firing corridor when boxed behind a wall', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, wallX: 540, wallWidth: 36, ceilingY: 430 });
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 900, y: 500 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'hard');

  const shovelIdx = aiCharacter.weapons.findIndex((w) => w.kind === 'shovel');
  const cand = ai._planShovelCandidate(aiCharacter, shovelIdx, enemy, [enemy], -50);
  assert(Boolean(cand), 'AI generates a 3-turn Shovel corridor plan when boxed in');
  assertEqual(cand.lookahead.strategy, 'shovel_corridor', 'Shovel strategy tagged cleanly');
  assert(cand.lookahead.turn3FollowUp > 40, 'Shovel plan values Turn-3 unlocked firing corridor');
});

test('AI uses Grappling Hook to escape water danger and claim high ground for Turn-3 vantage', () => {
  const terrain = makeAnalyticTerrain({ floorY: 860, waterY: 920 });
  // Elevated high-ground platform with open sky above it for a clean grapple climb
  terrain.barriers.push({ cx: 690, cy: 690, angle: 0, length: 160, thickness: 36 });
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'dog', x: 500, y: 860, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 950, y: 600 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'hard');

  const grappleIdx = aiCharacter.weapons.findIndex((w) => w.kind === 'grapple');
  const cand = ai._planGrappleCandidate(aiCharacter, grappleIdx, enemy, [enemy], 0);
  assert(Boolean(cand), 'AI plans a parabolic Grappling Hook escape from waterline');
  assertEqual(cand.lookahead.strategy, 'grapple_escape', 'Grapple water-escape strategy tagged');
  assert(cand.lookahead.turn1Value > 60, 'Grapple plan strongly values escaping water hazard');
});

test('AI uses Wooden Barrier to reduce Turn-2 counter-threat when wounded and exposed', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'dog', x: 500, y: 500, hp: 30, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 950, y: 500, hp: 100 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, enemy] });
  scene.weapons = new WeaponSystem(scene);
  const ai = new AIController(scene, 'hard');

  const barrierIdx = aiCharacter.weapons.findIndex((w) => w.kind === 'barrier');
  const cand = ai._planBarrierCandidate(aiCharacter, barrierIdx, enemy, [enemy], 10);
  assert(Boolean(cand), 'AI generates a valid Wooden Barrier cover placement');
  assertEqual(cand.lookahead.strategy, 'barrier_cover', 'Barrier cover strategy tagged');
  assert(Boolean(cand.sol.targetPoint), 'Barrier plan includes verified world placement coordinates');
});

test('AI stays locked on multi-shot weapon (Slingshot / Sniper) for Shot 2 during _multiShotActive', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, enemy] });
  const slingIdx = aiCharacter.weapons.findIndex((w) => w.id === 'slingshot');
  aiCharacter.selectWeapon(slingIdx, true);
  scene._multiShotActive = true;
  scene.shotsRemainingThisTurn = 1;

  const ai = new AIController(scene, 'hard');
  const plan = ai._buildPlan(aiCharacter);
  assertEqual(plan.weaponIdx, slingIdx, 'AI stays locked on Slingshot for 2nd shot');
});

test('AI never selects a depleted weapon with zero ammo', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'kangaroo', x: 500, y: 500, isAI: true });
  // Deplete all unique and utility weapons (leaving only shared infinite weapons)
  for (let i = 3; i < aiCharacter.weapons.length; i++) aiCharacter.weapons[i].ammo = 0;
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 540, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiCharacter);
  assert(aiCharacter.weapons[plan.weaponIdx].ammo > 0, 'Chosen weapon always has positive ammo');
});

test('AI chooses melee weapon when enemy stands within close melee range (< 72 px)', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'kangaroo', x: 500, y: 500, isAI: true });
  const closeEnemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 550, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, closeEnemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiCharacter);
  assertEqual(aiCharacter.weapons[plan.weaponIdx].kind, 'melee', 'AI chooses Boxing Uppercut at melee distance');
});

test('Hard AI chooses proximity mine when enemy is close (< 82 px) and no melee weapon exists', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'dog', x: 500, y: 500, isAI: true });
  const closeEnemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 560, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, closeEnemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiCharacter);
  assertEqual(aiCharacter.weapons[plan.weaponIdx].kind, 'mine', 'Dog AI drops mine on close-range enemy');
});

test('AI picks sniper dart when enemy is in clear line of sight (< 850 px)', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'giraffe', x: 500, y: 500, isAI: true });
  // Disable airstrike so dart choice is deterministic
  aiCharacter.weapons.find((w) => w.kind === 'airstrike').ammo = 0;
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiCharacter);
  assertEqual(aiCharacter.weapons[plan.weaponIdx].kind, 'dart', 'Giraffe picks sniper dart with clear LOS');
});

test('AI avoids sniper dart when a solid terrain wall blocks line of sight', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, wallX: 700, wallWidth: 30 });
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'giraffe', x: 500, y: 500, isAI: true });
  aiCharacter.weapons.find((w) => w.kind === 'airstrike').ammo = 0;
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'hard');

  assertEqual(ai._hasLineOfSight(aiCharacter, enemy), false, 'LOS raycast detects intervening terrain wall');
  const plan = ai._buildPlan(aiCharacter);
  assert(aiCharacter.weapons[plan.weaponIdx].kind !== 'dart', 'AI switches to indirect arc weapon when LOS is blocked');
});

test('AI picks spread fan when enemy is within 380 px with clear line of sight', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'cat', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 760, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'hard');

  const plan = ai._buildPlan(aiCharacter);
  assertEqual(aiCharacter.weapons[plan.weaponIdx].kind, 'spread', 'Cat picks Triple Claw Fan at mid-close LOS');
});

// ---- Ballistic Trajectory Solving ----

test('Hard AI solves an accurate ballistic Rocket shot on calm flat terrain', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 1050, y: 500 });
  const scene = makeHeadlessScene({ wind: 0, characters: [aiCharacter, target] });
  const ai = new AIController(scene, 'hard');

  const rocketIdx = aiCharacter.weapons.findIndex((w) => w.id === 'rocket');
  const solved = ai._solveForWeapon(aiCharacter, rocketIdx, target);
  const sim = ai._simulateShot(aiCharacter, aiCharacter.weapons[rocketIdx], solved.facing, solved.aimAngle, solved.power, 0, target);
  assertEqual(solved.facing, 1, 'Faces right toward target');
  assert(sim.minDist < 75, `Hard AI rocket lands accurately near target (minDist=${sim.minDist.toFixed(1)}px)`);
});

test('Hard AI compensates for strong headwind when solving Rocket shots', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 980, y: 500 });

  const calmScene = makeHeadlessScene({ wind: 0, characters: [aiCharacter, target] });
  const windyScene = makeHeadlessScene({ wind: -150, characters: [aiCharacter, target] });
  const calmAI = new AIController(calmScene, 'hard');
  const windyAI = new AIController(windyScene, 'hard');
  const rocketIdx = aiCharacter.weapons.findIndex((w) => w.id === 'rocket');

  const windySol = windyAI._solveForWeapon(aiCharacter, rocketIdx, target);
  const sim = windyAI._simulateShot(
    aiCharacter,
    aiCharacter.weapons[rocketIdx],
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
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 1100, y: 500, isAI: true });
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 650, y: 500 });
  const scene = makeHeadlessScene({ wind: 0, characters: [aiCharacter, target] });
  const ai = new AIController(scene, 'hard');

  const rocketIdx = aiCharacter.weapons.findIndex((w) => w.id === 'rocket');
  const solved = ai._solveForWeapon(aiCharacter, rocketIdx, target);
  assertEqual(solved.facing, -1, 'AI flips facing to -1 when enemy is left');
  const sim = ai._simulateShot(aiCharacter, aiCharacter.weapons[rocketIdx], solved.facing, solved.aimAngle, solved.power, 0, target);
  assert(sim.minDist < 75, `Left-facing rocket lands near target (minDist=${sim.minDist.toFixed(1)}px)`);
});

test('Hard AI solves bouncing Grenade trajectory to land near target', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 860, y: 500 });
  const scene = makeHeadlessScene({ wind: 0, characters: [aiCharacter, target] });
  const ai = new AIController(scene, 'hard');

  const grenIdx = aiCharacter.weapons.findIndex((w) => w.id === 'grenade');
  const solved = ai._solveForWeapon(aiCharacter, grenIdx, target);
  const sim = ai._simulateShot(aiCharacter, aiCharacter.weapons[grenIdx], solved.facing, solved.aimAngle, solved.power, 0, target);
  assert(sim.minDist < 95, `Hard AI grenade bounces close to target (minDist=${sim.minDist.toFixed(1)}px)`);
});

test('AI clamps Airstrike targetPoint safely inside world horizontal margins', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'giraffe', x: 800, y: 500, isAI: true });
  const edgeEnemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 40, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, edgeEnemy] });
  const ai = new AIController(scene, 'hard');

  const airIdx = aiCharacter.weapons.findIndex((w) => w.kind === 'airstrike');
  const solved = ai._solveForWeapon(aiCharacter, airIdx, edgeEnemy);
  assert(solved.targetPoint.x >= 140 && solved.targetPoint.x <= scene.worldW - 140, 'Airstrike target clamped inside world margins');
});

// ---- Turn State Machine Execution ----

test('AI progresses cleanly through THINK -> AIM -> CHARGE -> fireActiveWeapon -> DONE for charged weapons', () => {
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 960, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, target] });
  const ai = new AIController(scene, 'hard');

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
  const closeEnemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 545, y: 500 });
  const scene = makeHeadlessScene({ characters: [aiCharacter, closeEnemy] });
  const ai = new AIController(scene, 'hard');

  ai.startTurn(aiCharacter);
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
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 525, y: 500, isAI: true });
  const target = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, target] });
  const ai = new AIController(scene, 'hard');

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
  if (res.failed > 0) throw new Error(`${res.failed} test(s) failed in ${suite.name}`);
}
