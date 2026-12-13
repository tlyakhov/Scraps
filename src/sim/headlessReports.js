'use strict';

/**
 * Multi-Match Headless AI-vs-AI Batch Report Aggregator.
 *
 * Combines individual headless match telemetry reports into win rates,
 * damage totals, weapon usage counts, stall/NaN health checks, and simulation
 * speedup metrics.
 */

export function aggregateHeadlessReports(reports) {
  const winsBySlot = {};
  const winsBySkill = {};
  const weaponsUsed = {};
  const utilitiesUsed = {};
  const weaponDamage = {};
  let totalTurns = 0;
  let totalSimSec = 0;
  let totalWallMs = 0;
  let totalShots = 0;
  let totalEnemyDamage = 0;
  let totalSelfDamage = 0;
  let totalFriendlyDamage = 0;
  let totalKills = 0;
  let totalDrownings = 0;
  let totalWaterSuicides = 0;
  let totalTimeouts = 0;
  let totalPhaseStalls = 0;
  let totalNanErrors = 0;
  let draws = 0;
  let matchTimeouts = 0;
  const allAnomalies = [];

  for (const r of reports) {
    totalTurns += r.turns;
    totalSimSec += r.simTimeSec;
    totalWallMs += r.wallTimeMs;
    totalShots += r.telemetry.totalShots;
    totalEnemyDamage += r.telemetry.totalEnemyDamage;
    totalSelfDamage += r.telemetry.totalSelfDamage;
    totalFriendlyDamage += r.telemetry.totalFriendlyDamage;
    totalKills += r.telemetry.totalKills;
    totalDrownings += r.telemetry.drownings;
    totalWaterSuicides += r.telemetry.waterSuicides;
    totalTimeouts += r.telemetry.turnsTimedOut;
    totalPhaseStalls += r.telemetry.phaseStalls;
    totalNanErrors += r.telemetry.nanErrors;

    if (r.outcome === 'timeout') {
      matchTimeouts += 1;
    } else if (r.outcome === 'draw' || !r.winnerSlot || r.winnerSlot === 'draw') {
      draws += 1;
    } else {
      winsBySlot[r.winnerSlot] = (winsBySlot[r.winnerSlot] || 0) + 1;
      if (r.winnerSkill) {
        winsBySkill[r.winnerSkill] = (winsBySkill[r.winnerSkill] || 0) + 1;
      }
    }

    for (const [wId, cnt] of Object.entries(r.telemetry.weaponsUsed || {})) {
      weaponsUsed[wId] = (weaponsUsed[wId] || 0) + cnt;
    }
    for (const [uId, cnt] of Object.entries(r.telemetry.utilitiesUsed || {})) {
      utilitiesUsed[uId] = (utilitiesUsed[uId] || 0) + cnt;
    }
    for (const [wId, dmg] of Object.entries(r.telemetry.weaponDamage || {})) {
      weaponDamage[wId] = (weaponDamage[wId] || 0) + dmg;
    }
    for (const a of r.anomalies || []) {
      allAnomalies.push({ seed: r.seed, message: a });
    }
  }

  const n = Math.max(1, reports.length);
  const totalDmg = Math.max(1, totalEnemyDamage + totalSelfDamage + totalFriendlyDamage);
  const avgSpeedup = totalWallMs > 0 ? totalSimSec / (totalWallMs / 1000) : 0;

  return {
    matchCount: reports.length,
    winsBySlot,
    winsBySkill,
    draws,
    matchTimeouts,
    avgTurns: Number((totalTurns / n).toFixed(1)),
    totalSimSec: Number(totalSimSec.toFixed(1)),
    totalWallMs: Number(totalWallMs.toFixed(1)),
    avgSpeedup: Number(avgSpeedup.toFixed(1)),
    totalShots,
    totalEnemyDamage,
    totalSelfDamage,
    totalFriendlyDamage,
    selfDamagePct: Number(((totalSelfDamage / totalDmg) * 100).toFixed(1)),
    totalKills,
    totalDrownings,
    totalWaterSuicides,
    totalTimeouts,
    totalPhaseStalls,
    totalNanErrors,
    weaponsUsed,
    utilitiesUsed,
    weaponDamage,
    anomalies: allAnomalies,
    reports,
  };
}

/**
 * Runs `matchCount` headless AI-vs-AI matches synchronously and returns the aggregated summary.
 */
