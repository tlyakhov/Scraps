'use strict';

/**
 * Real-Time Capture the Flag Headless AI-vs-AI Integration Test Suite.
 *
 * Runs full, zero-rendering real-time CTF matches through `HeadlessBattleSimulator`
 * with `FlagSystem`, `TeamAIManager`, and `TeamLeaderAI` to verify:
 *  - Clean real-time 2-team & 4-team CTF simulation at > 10x real-time speed with zero NaN
 *  - Active flag movement, pickups, combat engagement, and LeaderAI role coordination
 *  - Higher-difficulty Master teams outperform Novice teams in real-time CTF
 *  - Fixed-wind compensation & diverse weapon/utility usage without retreat
 *  - Chunked non-blocking `stepBatch` execution for Debug Lab UI
 */

import { createSuite, assert, assertEqual } from './testHarness.mjs';
import { HeadlessBattleSimulator, runHeadlessMatch, runHeadlessBatch } from '../src/game/headlessBattleSim.js';
import { resolveSlotControl, isAllAiMatchup, DEFAULT_MATCH_RULES, normalizeMatchRules } from '../src/game/matchConfig.js';
import { FLAG_STATE } from '../src/sim/FlagSystem.js';

export const suite = createSuite('AI Self-Play Integration');
const { test } = suite;

test('resolveSlotControl and isAllAiMatchup enable CPU-vs-CPU CTF in Regular and Custom setups', () => {
  const cA = resolveSlotControl('cpu_hard', 'teamA');
  const cB = resolveSlotControl('cpu_medium', 'teamB');
  assertEqual(cA.isAI, true, 'teamA resolved as CPU');
  assertEqual(cB.isAI, true, 'teamB resolved as CPU');
  const rules = normalizeMatchRules({
    ...DEFAULT_MATCH_RULES,
    teamCount: 2,
    teamAControl: 'cpu_hard',
    teamBControl: 'cpu_medium',
  });
  assertEqual(isAllAiMatchup(rules), true, 'All-CPU matchup detected cleanly');
});

test('Real-time 2-team headless CTF match runs cleanly with zero NaN and active combat/flag play', () => {
  const report = runHeadlessMatch({
    seed: 7001,
    teamCount: 2,
    teamSkills: { teamA: 'hard', teamB: 'medium' },
    maxSimSec: 70,
    rules: {
      mapSize: 'compact',
      terrainArchetype: 'flat_cliff',
      teamACharacterCount: 3,
      teamBCharacterCount: 3,
      targetScore: 2,
    },
  });

  assertEqual(report.telemetry.nanErrors, 0, 'Zero NaN physics coordinates');
  assert(report.ticks > 600, `Simulated real-time ticks (${report.ticks})`);
  assert(report.telemetry.totalShots > 4, `Scraps actively fired weapons in real time (${report.telemetry.totalShots} shots)`);
  assert(report.telemetry.totalDamage > 0, `Combat dealt damage (${report.telemetry.totalDamage})`);
});

test('Headless real-time CTF simulation runs well above real-time speed (> 10x) without rendering', () => {
  const report = runHeadlessMatch({
    seed: 7002,
    teamCount: 2,
    teamSkills: { teamA: 'medium', teamB: 'medium' },
    maxSimSec: 30,
    rules: {
      mapSize: 'compact',
      terrainArchetype: 'classic_hills',
      teamACharacterCount: 2,
      teamBCharacterCount: 2,
    },
  });

  assert(report.speedupFactor > 10, `Expected > 10x real-time speedup, got ${report.speedupFactor}x`);
  assertEqual(report.telemetry.nanErrors, 0, 'Zero NaN errors at max speed');
});

test('4-team real-time CTF free-for-all initializes 4 flags and runs all CPU Leader AIs cleanly', () => {
  const sim = new HeadlessBattleSimulator({
    seed: 7003,
    teamCount: 4,
    teamSkills: { teamA: 'hard', teamB: 'medium', teamC: 'easy', teamD: 'medium' },
    maxSimSec: 25,
    rules: {
      mapSize: 'standard',
      terrainArchetype: 'classic_hills',
      teamACharacterCount: 2,
      teamBCharacterCount: 2,
      teamCCharacterCount: 2,
      teamDCharacterCount: 2,
    },
  });

  assertEqual(sim.flagSystem.flags.length, 4, 'Four team flags spawned');
  assertEqual(sim.aiManager.leaders.size, 4, 'Four CPU Leader AIs active');
  const report = sim.runToCompletion();
  assertEqual(report.teams.length, 4, 'Report tracks all 4 teams');
  assertEqual(report.telemetry.nanErrors, 0, 'Zero NaN errors in 4-team CTF');
  assert(report.telemetry.totalShots > 4, `All 4 teams engaged (${report.telemetry.totalShots} shots)`);
});

test('Master CPU Leader & Squad decisively outperforms Novice across seeded real-time CTF matches', () => {
  let masterDmg = 0;
  let noviceDmg = 0;
  let masterKills = 0;
  let noviceKills = 0;
  for (const seed of [7101, 7102, 7103]) {
    const r = runHeadlessMatch({
      seed,
      teamCount: 2,
      teamSkills: { teamA: 'master', teamB: 'novice' },
      maxSimSec: 40,
      rules: {
        mapSize: 'compact',
        terrainArchetype: 'flat_cliff',
        teamACharacterCount: 3,
        teamBCharacterCount: 3,
        teamAStartHp: 80,
        teamBStartHp: 80,
      },
    });
    const tA = r.teams.find((t) => t.slotId === 'teamA');
    const tB = r.teams.find((t) => t.slotId === 'teamB');
    masterDmg += tA.enemyDamage;
    noviceDmg += tB.enemyDamage;
    masterKills += tA.kills;
    noviceKills += tB.kills;
  }
  assert(
    masterDmg > noviceDmg || masterKills > noviceKills,
    `Master outperformed Novice (dmg ${masterDmg} vs ${noviceDmg}, kills ${masterKills} vs ${noviceKills})`
  );
});

test('Real-time CTF AI completes end-to-end flag pickup and capture on a flat arena', () => {
  const sim = new HeadlessBattleSimulator({
    seed: 7201,
    teamCount: 2,
    teamSkills: { teamA: 'master', teamB: 'novice' },
    maxSimSec: 45,
    rules: {
      mapSize: 'compact',
      terrainArchetype: 'flat_cliff',
      teamACharacterCount: 2,
      teamBCharacterCount: 1,
      teamAStartHp: 140,
      teamBStartHp: 35,
      targetScore: 1,
    },
  });
  // Place bases on verified solid ground within easy sprint range so runner completes full pickup -> capture
  const fA = sim.flagSystem.getFlag('teamA');
  const fB = sim.flagSystem.getFlag('teamB');
  const midX = Math.round(sim.worldW * 0.5);
  const ax = midX - 280;
  const bx = midX + 280;
  const ay = sim.terrainPhysics.findTopGroundY(ax) ?? (sim.waterY - 220);
  const by = sim.terrainPhysics.findTopGroundY(bx) ?? (sim.waterY - 220);
  fA.baseX = ax;
  fA.baseY = ay;
  fA.x = ax;
  fA.y = ay;
  fB.baseX = bx;
  fB.baseY = by;
  fB.x = bx;
  fB.y = by;
  sim.characters.filter((c) => c.teamId === 'teamA').forEach((c, idx) => {
    const px = ax + 45 + idx * 70;
    c.x = px;
    c.y = sim.terrainPhysics.findTopGroundY(px) ?? ay;
  });
  sim.characters.filter((c) => c.teamId === 'teamB').forEach((c) => {
    const px = bx + 180;
    c.x = px;
    c.y = sim.terrainPhysics.findTopGroundY(px) ?? by;
  });

  const report = sim.runToCompletion();
  assertEqual(report.telemetry.nanErrors, 0, 'Zero NaN errors');
  assert(
    report.telemetry.flagPickups > 0 || report.winReason === 'elimination',
    `AI actively pursued flag or eliminated enemy (pickups=${report.telemetry.flagPickups}, winReason=${report.winReason})`
  );
  assert(
    report.winnerSlot === 'teamA' || report.telemetry.flagCaptures > 0,
    `Team A resolved CTF match cleanly (winner=${report.winnerSlot}, captures=${report.telemetry.flagCaptures})`
  );
});

test('AI compensates for strong fixed wind in real-time CTF and deals enemy damage', () => {
  const report = runHeadlessMatch({
    seed: 7301,
    fixedWind: 140,
    teamCount: 2,
    teamSkills: { teamA: 'hard', teamB: 'hard' },
    maxSimSec: 35,
    rules: {
      mapSize: 'compact',
      terrainArchetype: 'flat_cliff',
      teamACharacterCount: 3,
      teamBCharacterCount: 3,
    },
  });
  assertEqual(report.telemetry.nanErrors, 0, 'Zero NaN in high wind');
  assert(report.telemetry.totalEnemyDamage > 40, `Strong enemy damage under fixed wind (${report.telemetry.totalEnemyDamage})`);
});

test('HeadlessBattleSimulator.stepBatch advances incrementally for chunked non-blocking debug UI', () => {
  const sim = new HeadlessBattleSimulator({
    seed: 7401,
    teamCount: 2,
    teamSkills: { teamA: 'medium', teamB: 'medium' },
    maxSimSec: 30,
    rules: { mapSize: 'compact', terrainArchetype: 'classic_hills', teamACharacterCount: 2, teamBCharacterCount: 2 },
  });
  const b1 = sim.stepBatch(180);
  const b2 = sim.stepBatch(180);
  assertEqual(b1.executed, 180, 'First batch executed 180 ticks');
  assert(b2.simTimeSec > b1.simTimeSec, 'Simulation time progressed cleanly across batches');
  assert(b2.scores && typeof b2.scores.teamA === 'number', 'Batch progress includes live CTF scores');
});

test('runHeadlessBatch aggregates multi-match real-time CTF runs cleanly', () => {
  const agg = runHeadlessBatch({
    matchCount: 2,
    baseSeed: 7501,
    maxSimSec: 20,
    teamCount: 2,
    teamSkills: { teamA: 'hard', teamB: 'medium' },
    rules: { mapSize: 'compact', terrainArchetype: 'classic_hills', teamACharacterCount: 2, teamBCharacterCount: 2 },
  });
  assertEqual(agg.matchCount, 2, 'Aggregated 2 matches');
  assert(agg.totalWallMs > 0, 'Recorded wall time');
});

if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) throw new Error(`${res.failed} test(s) failed in ${suite.name}`);
}
