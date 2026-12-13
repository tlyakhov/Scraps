'use strict';

/**
 * Full-Speed 10-Species Round-Robin AI-vs-AI Balance Tournament
 *
 * Tests every single pair of the 10 Scrap species (45 unique pairs) head-to-head
 * with mirrored starting sides across diverse WFC maps using Hard 3-turn AI,
 * measuring win rates, damage dealt, kills, utility tool usage, and per-weapon impact.
 *
 * Usage:
 *   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/balanceTournament.mjs
 */

import { ALL_SPECIES_IDS, SPECIES_CONFIG } from '../src/game/constants.js';
import { runHeadlessMatch } from '../src/game/headlessBattleSim.js';

const log = typeof print === 'function' ? print : (...args) => console.log(...args);

const MATCHES_PER_PAIR = Number.isInteger(globalThis.__MATCHES_PER_PAIR__) ? globalThis.__MATCHES_PER_PAIR__ : 4;
const ARCHETYPES = ['classic_hills', 'swiss_cheese', 'archipelago', 'floating_platforms'];

// Optional parallel slicing via env/args? JSC doesn't expose process.env, so read globalThis.__SLICE__ if set
const sliceIdx = Number.isInteger(globalThis.__SLICE_IDX__) ? globalThis.__SLICE_IDX__ : 0;
const sliceTotal = Number.isInteger(globalThis.__SLICE_TOTAL__) ? globalThis.__SLICE_TOTAL__ : 1;
const jsonOnly = !!globalThis.__JSON_ONLY__;

const speciesStats = {};
for (const sp of ALL_SPECIES_IDS) {
  speciesStats[sp] = {
    species: sp,
    label: SPECIES_CONFIG[sp].label,
    wins: 0,
    losses: 0,
    draws: 0,
    games: 0,
    enemyDamage: 0,
    selfDamage: 0,
    kills: 0,
    turns: 0,
    anomalies: 0,
  };
}

const weaponStats = {};
const recordWeapon = (wId, uses, dmg) => {
  if (!weaponStats[wId]) weaponStats[wId] = { id: wId, uses: 0, damage: 0 };
  weaponStats[wId].uses += uses;
  weaponStats[wId].damage += dmg;
};

const startWall = Date.now();
let totalMatches = 0;
let totalSimSec = 0;
let totalTimeouts = 0;
let totalNan = 0;

let pairCursor = 0;
for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
  for (let j = i + 1; j < ALL_SPECIES_IDS.length; j++) {
    const myPairIdx = pairCursor++;
    if (myPairIdx % sliceTotal !== sliceIdx) continue;
    const spA = ALL_SPECIES_IDS[i];
    const spB = ALL_SPECIES_IDS[j];

    for (let m = 0; m < MATCHES_PER_PAIR; m++) {
      // Mirror slot assignments every odd match to eliminate first-turn advantage!
      const swap = m % 2 === 1;
      const slotASp = swap ? spB : spA;
      const slotBSp = swap ? spA : spB;
      const seed = 41000 + i * 977 + j * 131 + Math.floor(m / 2) * 37;
      const archetype = ARCHETYPES[(i + j + Math.floor(m / 2)) % ARCHETYPES.length];

      const report = runHeadlessMatch({
        seed,
        teamCount: 2,
        teamSkills: { teamA: 'hard', teamB: 'hard' },
        teamSpecies: { teamA: [slotASp], teamB: [slotBSp] },
        rules: {
          mapSize: 'compact',
          teamACharacterCount: 2,
          teamBCharacterCount: 2,
          terrainArchetype: archetype,
          suddenDeathTurn: 18,
        },
        maxTurns: 40,
      });

      totalMatches++;
      totalSimSec += report.simTimeSec;
      totalTimeouts += report.telemetry.turnsTimedOut;
      totalNan += report.telemetry.nanErrors;

      const tA = report.teams.find((t) => t.slotId === 'teamA');
      const tB = report.teams.find((t) => t.slotId === 'teamB');
      const sA = speciesStats[slotASp];
      const sB = speciesStats[slotBSp];
      sA.games++;
      sB.games++;
      sA.enemyDamage += tA?.enemyDamage || 0;
      sB.enemyDamage += tB?.enemyDamage || 0;
      sA.selfDamage += tA?.selfDamage || 0;
      sB.selfDamage += tB?.selfDamage || 0;
      sA.kills += tA?.kills || 0;
      sB.kills += tB?.kills || 0;
      sA.turns += report.turns;
      sB.turns += report.turns;

      if (report.winnerSlot === 'teamA') {
        sA.wins++;
        sB.losses++;
      } else if (report.winnerSlot === 'teamB') {
        sB.wins++;
        sA.losses++;
      } else {
        sA.draws++;
        sB.draws++;
      }

      for (const [wId, cnt] of Object.entries(report.telemetry.weaponsUsed || {})) {
        recordWeapon(wId, cnt, 0);
      }
      for (const [wId, dmg] of Object.entries(report.telemetry.weaponDamage || {})) {
        recordWeapon(wId, 0, dmg);
      }
    }
  }
}

const wallMs = Date.now() - startWall;
if (jsonOnly) {
  log(
    JSON.stringify({
      sliceIdx,
      totalMatches,
      totalSimSec,
      totalTimeouts,
      totalNan,
      wallMs,
      speciesStats,
      weaponStats,
    })
  );
} else {
const speedup = totalSimSec / Math.max(0.001, wallMs / 1000);

const ranked = Object.values(speciesStats)
  .map((s) => ({
    ...s,
    scorePct: s.games > 0 ? ((s.wins + s.draws * 0.5) / s.games) * 100 : 0,
    avgDmg: s.games > 0 ? s.enemyDamage / s.games : 0,
    avgSelf: s.games > 0 ? s.selfDamage / s.games : 0,
  }))
  .sort((a, b) => b.scorePct - a.scorePct);

log('========================================================================');
log(`  SCRAPS 10-SPECIES ROUND-ROBIN AI BALANCE TOURNAMENT (${totalMatches} matches)`);
log(`  Wall: ${(wallMs / 1000).toFixed(2)}s | Sim: ${totalSimSec.toFixed(0)}s | Speedup: ${speedup.toFixed(1)}x | NaN: ${totalNan} | Timeouts: ${totalTimeouts}`);
log('========================================================================');
log('Species      | W  - L  - D  | Score% | AvgDmg | AvgSelf | Kills');
log('-------------+--------------+--------+--------+---------+------');
for (const s of ranked) {
  const flag = s.scorePct >= 58 ? ' [OP?]' : s.scorePct <= 42 ? ' [UP?]' : '';
  log(
    `${s.label.padEnd(12)} | ${String(s.wins).padStart(2)} - ${String(s.losses).padStart(2)} - ${String(s.draws).padStart(2)} | ` +
      `${s.scorePct.toFixed(1).padStart(5)}% | ${s.avgDmg.toFixed(1).padStart(6)} | ${s.avgSelf.toFixed(1).padStart(7)} | ${String(s.kills).padStart(5)}${flag}`
  );
}

const pcts = ranked.map((s) => s.scorePct);
const spread = Math.max(...pcts) - Math.min(...pcts);
const mean = pcts.reduce((a, b) => a + b, 0) / pcts.length;
const stdev = Math.sqrt(pcts.reduce((a, p) => a + Math.pow(p - mean, 2), 0) / pcts.length);
log('------------------------------------------------------------------------');
log(`Balance Spread: ${spread.toFixed(1)}pp (Max ${Math.max(...pcts).toFixed(1)}% / Min ${Math.min(...pcts).toFixed(1)}%) | StdDev: ${stdev.toFixed(2)}pp`);

log('\n=== WEAPON & TOOL TELEMETRY ===');
log('Weapon / Tool       | Uses  | TotalDmg | Dmg/Use');
log('--------------------+-------+----------+--------');
const rankedWeapons = Object.values(weaponStats).sort((a, b) => b.damage - a.damage || b.uses - a.uses);
for (const w of rankedWeapons) {
  const dpu = w.uses > 0 ? w.damage / w.uses : 0;
  log(
    `${w.id.padEnd(19)} | ${String(w.uses).padStart(5)} | ${String(w.damage).padStart(8)} | ${dpu.toFixed(1).padStart(7)}`
  );
}
}
