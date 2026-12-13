'use strict';

/**
 * CLI Maximum-Speed Headless AI-vs-AI Self-Play Diagnostic Runner.
 *
 * Runs diverse AI-vs-AI scenarios with zero rendering to benchmark simulation throughput
 * and verify AI targeting, movement, self-preservation, weapon diversity, and skill scaling.
 *
 * Usage:
 *   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/runAiSim.mjs
 */

import { runHeadlessBatch } from '../src/game/headlessBattleSim.js';
import { log } from './testHarness.mjs';

const SCENARIOS = [
  {
    label: '2-Team Standard (Medium vs Medium, Mixed Maps)',
    matchCount: 4,
    baseSeed: 5101,
    teamCount: 2,
    teamSkills: { teamA: 'medium', teamB: 'medium' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 3,
      teamBCharacterCount: 3,
      terrainArchetype: 'random',
      suddenDeathTurn: 18,
    },
  },
  {
    label: 'Skill Calibration (Hard vs Easy, Classic Hills)',
    matchCount: 6,
    baseSeed: 6201,
    teamCount: 2,
    teamSkills: { teamA: 'hard', teamB: 'easy' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 3,
      teamBCharacterCount: 3,
      terrainArchetype: 'classic_hills',
      suddenDeathTurn: 20,
    },
  },
  {
    label: 'Swiss-Cheese Caverns (Hard vs Hard)',
    matchCount: 4,
    baseSeed: 7301,
    teamCount: 2,
    teamSkills: { teamA: 'hard', teamB: 'hard' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 3,
      teamBCharacterCount: 3,
      terrainArchetype: 'swiss_cheese',
      suddenDeathTurn: 18,
    },
  },
  {
    label: '4-Team Free-For-All (Mixed Skills)',
    matchCount: 3,
    baseSeed: 8401,
    teamCount: 4,
    teamSkills: { teamA: 'hard', teamB: 'medium', teamC: 'medium', teamD: 'easy' },
    rules: {
      mapSize: 'compact',
      teamACharacterCount: 2,
      teamBCharacterCount: 2,
      teamCCharacterCount: 2,
      teamDCharacterCount: 2,
      terrainArchetype: 'random',
      suddenDeathTurn: 20,
    },
  },
];

log('====================================================================');
log('  SCRAPS HEADLESS AI-vs-AI MAX-SPEED SELF-PLAY DIAGNOSTICS');
log('====================================================================');

for (const sc of SCENARIOS) {
  const agg = runHeadlessBatch(sc);
  log(`\n--- ${sc.label} (${agg.matchCount} matches) ---`);
  log(
    `  Speed: ${agg.avgSpeedup}x real-time (${agg.totalSimSec}s simulated in ${agg.totalWallMs}ms)`
  );
  log(
    `  Wins by slot: ${JSON.stringify(agg.winsBySlot)} | Draws: ${agg.draws} | Timeouts: ${agg.matchTimeouts} | Avg turns: ${agg.avgTurns}`
  );
  log(
    `  Combat: shots=${agg.totalShots}, enemyDmg=${agg.totalEnemyDamage}, selfDmg=${agg.totalSelfDamage} (${agg.selfDamagePct}%), friendlyDmg=${agg.totalFriendlyDamage}`
  );
  log(
    `  Elims: kills=${agg.totalKills}, drowns=${agg.totalDrownings}, waterSuicides=${agg.totalWaterSuicides}`
  );
  log(
    `  Health: turnTimeouts=${agg.totalTimeouts}, phaseStalls=${agg.totalPhaseStalls}, nanErrors=${agg.totalNanErrors}`
  );
  const topWeapons = Object.entries(agg.weaponsUsed)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([id, n]) => `${id}:${n}`)
    .join(', ');
  log(`  Weapons used: ${topWeapons || 'none'}`);
  if (agg.anomalies.length > 0) {
    log(`  Anomalies (${agg.anomalies.length}):`);
    for (const a of agg.anomalies.slice(0, 8)) {
      log(`    - seed=${a.seed}: ${a.message}`);
    }
  } else {
    log('  Anomalies: NONE');
  }
}
