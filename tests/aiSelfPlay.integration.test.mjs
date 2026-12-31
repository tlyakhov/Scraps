'use strict';

/**
 * AI Self-Play & End-to-End Integration Test Suite
 *
 * Uses the zero-rendering max-speed `HeadlessBattleSimulator` to validate real full-match
 * AI behaviors, AI-vs-AI match configuration rules, self-preservation, retreat safety,
 * weapon diversity, swiss-cheese cavern robustness, wind compensation, and skill calibration.
 */

import {
  createSuite,
  assert,
  assertEqual,
  makeAnalyticTerrain,
  makeHeadlessCharacter,
  makeHeadlessScene,
} from './testHarness.mjs';
import {
  HeadlessBattleSimulator,
  runHeadlessMatch,
  runHeadlessBatch,
} from '../src/game/headlessBattleSim.js';
import {
  CUSTOM_MODE_PRESETS,
  normalizeMatchRules,
  resolveSlotControl,
  isAllAiMatchup,
} from '../src/game/matchConfig.js';
import { AIController } from '../src/game/ai.js';
import { UTILITY_WEAPONS } from '../src/game/constants.js';

export const suite = createSuite('AI Self-Play Integration');
const { test } = suite;

const UTILITY_IDS = new Set(UTILITY_WEAPONS.map((w) => w.id));

// =========================================================================
// 1. AI-vs-AI MATCH CONFIGURATION & PRESET RULES
// =========================================================================

test('resolveSlotControl and isAllAiMatchup enable AI-vs-AI in Regular and Custom setups', () => {
  const humanSlot = resolveSlotControl('human', 'teamA');
  assertEqual(humanSlot.isAI, false, 'human controller resolves to non-AI');

  const cpuHardSlot = resolveSlotControl('cpu_hard', 'teamA');
  assertEqual(cpuHardSlot.isAI, true, 'cpu_hard controller sets slot to AI');
  assertEqual(cpuHardSlot.aiSkill, 'hard', 'cpu_hard controller sets skill to hard');

  const rules = normalizeMatchRules({
    teamCount: 2,
    teamAControl: 'cpu_hard',
    teamBControl: 'cpu_medium',
  });
  assertEqual(
    isAllAiMatchup(rules),
    true,
    'setting both Team A and Team B controllers to CPU makes an All-AI matchup'
  );

  const migrated = normalizeMatchRules({
    teamCount: 2,
    teamAControl: 'team',
    teamBControl: 'team',
  });
  assertEqual(migrated.teamAControl, 'human', 'legacy team control migrates slot A to human');
  assertEqual(migrated.teamBControl, 'cpu_medium', 'legacy team control migrates slot B to cpu_medium');
  assertEqual(isAllAiMatchup(migrated), false, 'default Human vs CPU matchup is not all-AI');

  const showcase = CUSTOM_MODE_PRESETS.find((p) => p.id === 'ai_showcase');
  assert(Boolean(showcase), 'AI vs AI Showcase preset exists in CUSTOM_MODE_PRESETS');
  assertEqual(
    isAllAiMatchup(showcase.rules),
    true,
    'AI vs AI Showcase preset resolves to all-AI strictly from per-match controllers'
  );
});

// =========================================================================
// 2. FULL-MATCH HEADLESS SELF-PLAY VERIFICATION
// =========================================================================

test('Standard 2-team headless AI-vs-AI match completes cleanly with zero NaN, stalls, or timeouts', () => {
  const report = runHeadlessMatch({
    seed: 5101,
    teamCount: 2,
    teamSkills: { teamA: 'medium', teamB: 'medium' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 3,
      teamBCharacterCount: 3,
      terrainArchetype: 'classic_hills',
      suddenDeathTurn: 18,
    },
  });

  assert(report.outcome === 'win' || report.outcome === 'draw', `Match finished cleanly (outcome=${report.outcome})`);
  assert(report.turns >= 2, `Match played multiple turns (turns=${report.turns})`);
  assertEqual(report.telemetry.nanErrors, 0, 'Zero NaN coordinate errors');
  assertEqual(report.telemetry.phaseStalls, 0, 'Zero turn-phase deadlocks');
  assertEqual(report.telemetry.turnsTimedOut, 0, 'Zero AI turn timeouts');
  assert(report.telemetry.totalShots >= 2, 'AI actively fired weapons');
  assert(report.telemetry.totalEnemyDamage > 0, 'AI dealt enemy damage');
});

test('Headless AI-vs-AI simulation runs well above real-time speed (> 10x) without rendering', () => {
  const report = runHeadlessMatch({
    seed: 5202,
    teamCount: 2,
    teamSkills: { teamA: 'hard', teamB: 'hard' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 2,
      teamBCharacterCount: 2,
      terrainArchetype: 'flat_cliff',
      suddenDeathTurn: 14,
    },
  });

  assert(
    report.speedupFactor > 10,
    `Expected > 10x real-time simulation speed (got ${report.speedupFactor}x in ${report.wallTimeMs}ms)`
  );
});

test('4-team AI-vs-AI free-for-all cycles turns across all participating teams and finishes cleanly', () => {
  const report = runHeadlessMatch({
    seed: 8401,
    teamCount: 4,
    teamSkills: { teamA: 'hard', teamB: 'medium', teamC: 'medium', teamD: 'easy' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 2,
      teamBCharacterCount: 2,
      teamCCharacterCount: 2,
      teamDCharacterCount: 2,
      terrainArchetype: 'classic_hills',
      suddenDeathTurn: 18,
    },
  });

  assertEqual(report.teams.length, 4, 'All 4 teams tracked');
  assert(
    report.teams.every((t) => t.turnsTaken >= 1),
    'Every participating team received at least one AI turn'
  );
  assertEqual(report.telemetry.nanErrors, 0, 'Zero NaN errors in 4-team battle');
  assertEqual(report.telemetry.phaseStalls, 0, 'Zero phase stalls in 4-team battle');
  assertEqual(report.telemetry.turnsTimedOut, 0, 'Zero turn timeouts in 4-team battle');
  assert(report.outcome === 'win' || report.outcome === 'draw', `4-team FFA completed (${report.outcome})`);
});

test('Master AI decisively outperforms Novice AI across seeded matches in wins and enemy damage', () => {
  const agg = runHeadlessBatch({
    matchCount: 6,
    baseSeed: 6201,
    seedStep: 137,
    teamCount: 2,
    teamSkills: { teamA: 'master', teamB: 'novice' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 2,
      teamBCharacterCount: 2,
      terrainArchetype: 'classic_hills',
      suddenDeathTurn: 18,
    },
  });

  const masterWins = agg.winsBySlot.teamA || 0;
  const noviceWins = agg.winsBySlot.teamB || 0;
  let masterEnemyDmg = 0;
  let noviceEnemyDmg = 0;
  for (const r of agg.reports) {
    const tA = r.teams.find((t) => t.slotId === 'teamA');
    const tB = r.teams.find((t) => t.slotId === 'teamB');
    masterEnemyDmg += tA?.enemyDamage || 0;
    noviceEnemyDmg += tB?.enemyDamage || 0;
  }

  assertEqual(agg.totalNanErrors, 0, 'Zero NaN errors across calibration batch');
  assertEqual(agg.totalTimeouts, 0, 'Zero turn timeouts across calibration batch');
  assert(
    masterWins >= noviceWins && masterEnemyDmg > noviceEnemyDmg,
    `Master AI should outperform Novice AI (wins ${masterWins}-${noviceWins}, enemyDmg ${masterEnemyDmg} vs ${noviceEnemyDmg})`
  );
});

test('Hard AI maintains safe self-preservation and zero timeouts inside Swiss-Cheese Caverns', () => {
  const agg = runHeadlessBatch({
    matchCount: 3,
    baseSeed: 7301,
    seedStep: 137,
    teamCount: 2,
    teamSkills: { teamA: 'hard', teamB: 'hard' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 2,
      teamBCharacterCount: 2,
      terrainArchetype: 'swiss_cheese',
      suddenDeathTurn: 16,
    },
  });

  assertEqual(agg.totalTimeouts, 0, 'Zero turn timeouts inside swiss-cheese caverns');
  assertEqual(agg.totalPhaseStalls, 0, 'Zero phase stalls inside swiss-cheese caverns');
  assert(agg.totalEnemyDamage > agg.totalSelfDamage, `Enemy damage (${agg.totalEnemyDamage}) must exceed self damage (${agg.totalSelfDamage})`);
  assert(agg.selfDamagePct < 42, `Hard AI self-damage in caverns stays controlled (${agg.selfDamagePct}%)`);
});

test('AI compensates for strong fixed wind and deals solid enemy damage without timing out', () => {
  const report = runHeadlessMatch({
    seed: 9105,
    fixedWind: 165,
    teamCount: 2,
    teamSkills: { teamA: 'hard', teamB: 'hard' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 2,
      teamBCharacterCount: 2,
      terrainArchetype: 'flat_cliff',
      maxWind: 185,
      suddenDeathTurn: 16,
    },
  });

  assertEqual(report.telemetry.turnsTimedOut, 0, 'Zero timeouts under 165 wind');
  const totalDrowns = report.teams.reduce((s, t) => s + (t.drownKills || 0), 0);
  const effectiveImpact = report.telemetry.totalEnemyDamage + totalDrowns * 40;
  assert(
    effectiveImpact >= 60,
    `Expected strong enemy impact under high wind (got dmg=${report.telemetry.totalEnemyDamage}, drowns=${totalDrowns})`
  );
});

test('AI deploys a diverse mix of shared weapons (including Slingshot), species uniques, and utility tools', () => {
  const agg = runHeadlessBatch({
    matchCount: 4,
    baseSeed: 5501,
    seedStep: 173,
    teamCount: 2,
    teamSkills: { teamA: 'hard', teamB: 'hard' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 3,
      teamBCharacterCount: 3,
      terrainArchetype: 'swiss_cheese',
      suddenDeathTurn: 18,
    },
  });

  const usedIds = Object.keys(agg.weaponsUsed);
  const usedUtils = Object.keys(agg.utilitiesUsed || {});
  assert(usedIds.length >= 6, `Expected >= 6 distinct tools/weapons across matches (got ${usedIds.join(', ')})`);
  assert(
    usedUtils.length >= 1,
    `Expected AI 3-turn planner to deploy utility tools in caverns (got ${usedUtils.join(', ') || 'none'})`
  );
});

// =========================================================================
// 3. SPECIFIC AI SAFETY & RETREAT BEHAVIORS VERIFIED IN INTEGRATION
// =========================================================================

test('AI actively retreats away from a freshly dropped proximity mine during RETREAT', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'dog', x: 600, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 650, y: 500 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, enemy] });
  scene.weapons = { mines: [{ alive: true, x: 622, y: 494 }] };

  const ai = new AIController(scene, 'hard');
  ai.startRetreat(aiCharacter);
  const startX = aiCharacter.x;
  for (let i = 0; i < 60; i++) {
    ai.updateRetreat(1 / 60);
  }
  assert(aiCharacter.x < startX - 45, `AI should retreat left away from mine at x=622 (moved ${startX} -> ${aiCharacter.x.toFixed(1)})`);
});

test('AI skips airstrike when a teammate stands inside the strike corridor', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'giraffe', x: 400, y: 500, isAI: true });
  const ally = makeHeadlessCharacter({ id: 'ally', teamId: 'teamB', species: 'dog', x: 960, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 920, y: 500 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, ally, enemy] });
  const ai = new AIController(scene, 'hard');

  for (let i = 0; i < 15; i++) {
    const plan = ai._buildPlan(aiCharacter);
    assert(
      aiCharacter.weapons[plan.weaponIdx].kind !== 'airstrike',
      'AI must not call airstrike onto an enemy with a teammate 40px away'
    );
  }
});

test('Neural AI handles obstructed close-wall shots without firing flat into the wall', () => {
  // Close vertical wall at x=518 directly in front of character at x=500
  const terrain = makeAnalyticTerrain({ floorY: 500, wallX: 518, wallWidth: 12 });
  const aiCharacter = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 500, y: 500, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'hu', teamId: 'teamA', x: 760, y: 500 });
  const scene = makeHeadlessScene({ terrain, characters: [aiCharacter, enemy] });
  const ai = new AIController(scene, 'master');

  const plan = ai._buildPlan(aiCharacter, false);
  const w = aiCharacter.weapons[plan.weaponIdx];
  const isSafeArcOrTool = w.utility || w.bounces || plan.aimAngle < -0.35 || plan.facing === -1;
  assert(
    isSafeArcOrTool,
    `Master AI should lob high, bounce, or use a utility past an 18px wall (got weapon=${w.id}, aim=${plan.aimAngle.toFixed(2)})`
  );
});

test('Sudden Death rising water guarantees timely resolution of custom AI-vs-AI matches', () => {
  const report = runHeadlessMatch({
    seed: 9402,
    maxTurns: 45,
    teamCount: 2,
    teamSkills: { teamA: 'easy', teamB: 'easy' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 2,
      teamBCharacterCount: 2,
      teamAStartHp: 250,
      teamBStartHp: 250,
      terrainArchetype: 'classic_hills',
      suddenDeathTurn: 6,
    },
  });

  assert(report.outcome !== 'timeout', `Sudden Death should prevent timeout (outcome=${report.outcome}, turns=${report.turns})`);
  assert(report.telemetry.drownings > 0, 'Rising Sudden Death tide eliminated Scraps');
});

test('HeadlessBattleSimulator.stepBatch advances incrementally for chunked non-blocking debug UI', () => {
  const sim = new HeadlessBattleSimulator({
    seed: 5901,
    teamCount: 2,
    teamSkills: { teamA: 'hard', teamB: 'hard' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 1,
      teamBCharacterCount: 1,
      terrainArchetype: 'flat_cliff',
      suddenDeathTurn: 10,
    },
  });

  const slice1 = sim.stepBatch(180);
  assertEqual(slice1.executed, 180, 'First chunk executes exact requested tick budget');
  assert(slice1.simTimeSec >= 2.9, 'Sim time advanced by ~3 seconds in 180 ticks');

  let safety = 0;
  while (!sim.finished && safety < 400) {
    sim.stepBatch(360);
    safety++;
  }
  assertEqual(sim.finished, true, 'Incremental chunked simulator completes match cleanly');
  const report = sim.getReport();
  assertEqual(report.telemetry.nanErrors, 0, 'Chunked run finishes with zero NaN errors');
});

test('Master AI thinks ahead when last character is low-HP: defends vs healthy enemy, finishes weak enemy', () => {
  const terrain = makeAnalyticTerrain({ floorY: 540, wallX: 490, wallWidth: 26, wallTopY: 420 });
  const lowHpLast = makeHeadlessCharacter({
    id: 'ai_last', teamId: 'teamB', species: 'capybara', x: 580, y: 540, hp: 25, maxHp: 100, isAI: true,
  });
  const healthyEnemy = makeHeadlessCharacter({
    id: 'en_hi', teamId: 'teamA', species: 'fox', x: 960, y: 540, hp: 95, maxHp: 100,
  });
  const sceneHi = makeHeadlessScene({ terrain, characters: [lowHpLast, healthyEnemy] });
  const aiHi = new AIController(sceneHi, 'master');
  const planHi = aiHi._buildPlan(lowHpLast, true);
  const wHi = lowHpLast.weapons[planHi.weaponIdx];
  const choseDefense = (planHi.walkDir === -1 && planHi.walkDuration > 0.4) || (wHi && (wHi.kind === 'barrier' || wHi.kind === 'shovel'));
  assert(choseDefense, `Low-HP last survivor should defend/seek cover vs 95 HP enemy (got walkDir=${planHi.walkDir}, weapon=${wHi?.id})`);

  const weakEnemy = makeHeadlessCharacter({
    id: 'en_lo', teamId: 'teamA', species: 'fox', x: 960, y: 540, hp: 35, maxHp: 100,
  });
  const sceneLo = makeHeadlessScene({ terrain, characters: [lowHpLast, weakEnemy] });
  const aiLo = new AIController(sceneLo, 'master');
  const planLo = aiLo._buildPlan(lowHpLast, true);
  const wLo = lowHpLast.weapons[planLo.weaponIdx];
  assert(wLo && !wLo.utility, `Low-HP last survivor should finish 35 HP killable enemy (got weapon=${wLo?.id})`);
});

test('Master AI actively ducks behind terrain cover during RETREAT when exposed to enemy LOS', () => {
  // Ridge wall at x=500..526 blocks enemy LOS from x=920; character at x=575 is exposed to the right of the wall
  const terrain = makeAnalyticTerrain({ floorY: 540, wallX: 500, wallWidth: 26, wallTopY: 420 });
  const aiChar = makeHeadlessCharacter({ id: 'ai', teamId: 'teamB', species: 'capybara', x: 575, y: 540, isAI: true });
  const enemy = makeHeadlessCharacter({ id: 'en', teamId: 'teamA', species: 'fox', x: 920, y: 540 });
  const scene = makeHeadlessScene({ terrain, characters: [aiChar, enemy] });
  const ai = new AIController(scene, 'master');
  ai.startRetreat(aiChar);
  const startX = aiChar.x;
  for (let i = 0; i < 90; i++) ai.updateRetreat(1 / 60);
  assert(aiChar.x < startX - 30, `AI should retreat left toward protective terrain wall (moved ${startX} -> ${aiChar.x.toFixed(1)})`);
});

test('Master AI moves inland away from a water-cliff edge instead of risking a knock-in', () => {
  const terrain = makeAnalyticTerrain({ floorY: 540, minLandX: 380, maxLandX: 1200 });
  const edgeChar = makeHeadlessCharacter({
    id: 'ai_edge', teamId: 'teamB', species: 'capybara', x: 420, y: 540, hp: 70, maxHp: 100, isAI: true,
  });
  const enemy = makeHeadlessCharacter({
    id: 'en1', teamId: 'teamA', species: 'fox', x: 880, y: 540, hp: 100, maxHp: 100,
  });
  const scene = makeHeadlessScene({ terrain, characters: [edgeChar, enemy] });
  const ai = new AIController(scene, 'master');
  const plan = ai._buildPlan(edgeChar, true);
  assertEqual(plan.walkDir, 1, 'Character near left water cliff moves inland (+1) away from ocean drop-off');
  assert(plan.walkDuration > 0.3, `Expected meaningful inland move duration (got ${plan.walkDuration.toFixed(2)}s)`);
});

test('Master AI shelters a wounded Scrap behind a walkable hill crest out of enemy direct LOS', () => {
  const hillY = (x) => {
    const d = Math.abs(x - 580);
    return d >= 110 ? 540 : 540 - 85 * Math.cos((d / 110) * (Math.PI / 2));
  };
  const terrain = {
    isSolid: (x, y) => x >= 100 && x <= 1800 && y >= hillY(x),
    findGroundNear: (x) => (x >= 100 && x <= 1800 ? hillY(x) : null),
    findTopGroundY: (x) => (x >= 100 && x <= 1800 ? hillY(x) : null),
    getSurfaceNormal: () => ({ x: 0, y: -1 }),
  };
  const wounded = makeHeadlessCharacter({
    id: 'ai_w', teamId: 'teamB', species: 'capybara', x: 580, y: hillY(580), hp: 30, maxHp: 100, isAI: true,
  });
  const ally = makeHeadlessCharacter({
    id: 'ai_a', teamId: 'teamB', species: 'dog', x: 260, y: 540, hp: 100, maxHp: 100, isAI: true,
  });
  const enemy = makeHeadlessCharacter({
    id: 'en_h', teamId: 'teamA', species: 'fox', x: 960, y: 540, hp: 95, maxHp: 100,
  });
  const scene = makeHeadlessScene({ terrain, characters: [wounded, ally, enemy] });
  const ai = new AIController(scene, 'master');
  const plan = ai._buildPlan(wounded, true);
  ai.startRetreat(wounded);
  for (let i = 0; i < 120; i++) ai.updateRetreat(1 / 60);
  assert(
    plan.walkDir === -1 || wounded.x < 500,
    `Wounded 30 HP Scrap should move/retreat behind the hill crest (walkDir=${plan.walkDir}, retreatX=${wounded.x.toFixed(1)})`
  );
});

// Standalone execution when invoked directly via `jsc -m tests/aiSelfPlay.integration.test.mjs`
if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) {
    throw new Error(`${res.suiteName}: ${res.failed} test(s) failed`);
  }
}
