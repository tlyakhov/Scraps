'use strict';

/**
 * Pure Match Telemetry & End-of-Match Summary Builder.
 *
 * Aggregates per-team accuracy, damage, KOs, MVP Scrap, Deadliest Weapon,
 * and Biggest Hit without touching Phaser or DOM state, making it usable
 * across live battles, headless AI-vs-AI simulations, and unit tests.
 */

import { getAllWeaponDisplayNames } from '../game/constants.js';

/**
 * Creates a fresh per-team combat log object for a single match.
 *
 * @returns {{damage:number, selfDamage:number, totalKills:number, drownKills:number, weaponKills:Record<string,number>, shotsFired:number, shotsHit:number, biggestHit:number}}
 */
export function createEmptyTeamLog() {
  return {
    damage: 0,
    selfDamage: 0,
    totalKills: 0,
    drownKills: 0,
    weaponKills: {},
    shotsFired: 0,
    shotsHit: 0,
    biggestHit: 0,
  };
}

/**
 * Initializes match-wide telemetry state for a newly started battle.
 *
 * @param {{modeLabel?:string, startTimeMs?:number}} [options] - Mode label and clock timestamp.
 * @returns {object} Initial telemetry accumulator.
 */
export function createMatchTelemetry({ modeLabel = 'Standard Deathmatch', startTimeMs = null } = {}) {
  const nowMs =
    startTimeMs !== null
      ? startTimeMs
      : typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
  return {
    modeLabel,
    startTimeMs: nowMs,
    totalShots: 0,
    totalDamage: 0,
    fallDamageTotal: 0,
    drownings: 0,
    biggestHit: null,
    weaponDamage: {},
    characterStats: {},
    _shotHitRecorded: false,
  };
}

/**
 * Compiles the end-of-match statistics summary (team standings, accuracy, MVP,
 * deadliest weapon, and replay button metadata) from pure match state snapshots.
 *
 * @param {object} params - Match state snapshot.
 * @param {string|null} params.winnerSlot - Winning team slot ID, or `null` for draw.
 * @param {string[]} params.slots - Ordered participating team slot IDs.
 * @param {Record<string, object>} params.slotConfigsSnapshot - Snapshot of team configs.
 * @param {Record<string, object>} params.matchLogSnapshot - Snapshot of per-team logs.
 * @param {object[]} [params.scraps] - All Scraps in the match.
 * @param {Record<string, number>} [params.initialTeamCounts] - Initial Scrap count per slot.
 * @param {object} [params.matchTelemetry] - Match telemetry object.
 * @param {object} [params.matchStats] - Turn count & theme name stats.
 * @param {object|null} [params.theme] - Active map theme.
 * @param {object|null} [params.lastMatchSetup] - Last match launch options.
 * @param {boolean} [params.isCustomMode] - Whether Full-Custom mode is active.
 * @param {number|null} [params.nowMs] - Optional current timestamp override for deterministic tests.
 * @returns {object} Structured match summary payload.
 */
export function buildMatchSummary({
  winnerSlot,
  slots,
  slotConfigsSnapshot,
  matchLogSnapshot,
  characters = [],
  initialTeamCounts = {},
  matchTelemetry = {},
  matchStats = {},
  theme = null,
  lastMatchSetup = null,
  isCustomMode = false,
  nowMs = null,
}) {
  const tel = matchTelemetry || {};
  const currentMs =
    nowMs !== null
      ? nowMs
      : typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
  const elapsedSec = tel.startTimeMs
    ? Math.max(1, Math.round((currentMs - tel.startTimeMs) / 1000))
    : 0;
  const weaponNames = getAllWeaponDisplayNames();

  const teamRows = [];
  let totalKills = 0;
  let totalTeamDamage = 0;
  const combinedWeaponKills = {};

  for (const slotId of slots) {
    const cfg = slotConfigsSnapshot[slotId];
    const log = matchLogSnapshot[slotId] || createEmptyTeamLog();
    const teamCharacters = characters.filter((s) => s.teamId === slotId);
    const aliveCharacters = teamCharacters.filter((s) => s.alive);
    const remainingHp = aliveCharacters.reduce((sum, s) => sum + Math.max(0, Math.ceil(s.hp)), 0);
    const startingCount = initialTeamCounts?.[slotId] ?? teamCharacters.length;
    const shotsFired = log.shotsFired || 0;
    const shotsHit = log.shotsHit || 0;
    const accuracyPct = shotsFired > 0 ? Math.min(100, Math.round((shotsHit / shotsFired) * 100)) : null;

    totalKills += log.totalKills || 0;
    totalTeamDamage += log.damage || 0;
    for (const [wId, cnt] of Object.entries(log.weaponKills || {})) {
      combinedWeaponKills[wId] = (combinedWeaponKills[wId] || 0) + cnt;
    }

    teamRows.push({
      slotId,
      name: cfg?.name || slotId,
      isAI: !!cfg?.isAI,
      isWinner: winnerSlot === slotId,
      damage: log.damage || 0,
      selfDamage: log.selfDamage || 0,
      totalKills: log.totalKills || 0,
      drownKills: log.drownKills || 0,
      weaponKills: { ...(log.weaponKills || {}) },
      shotsFired,
      shotsHit,
      accuracyPct,
      biggestHit: log.biggestHit || 0,
      survivors: aliveCharacters.length,
      startingCount,
      remainingHp,
    });
  }

  // MVP Scrap (highest enemy damage dealt, tie-broken by KOs)
  let mvpCharacter = null;
  for (const st of Object.values(tel.characterStats || {})) {
    if (st.damageDealt <= 0 && st.kills <= 0) continue;
    if (
      !mvpCharacter ||
      st.damageDealt > mvpCharacter.damageDealt ||
      (st.damageDealt === mvpCharacter.damageDealt && st.kills > mvpCharacter.kills)
    ) {
      mvpCharacter = { ...st };
    }
  }

  // Deadliest Weapon (most KOs, falling back to highest weapon damage)
  let deadliestWeapon = null;
  for (const [wId, cnt] of Object.entries(combinedWeaponKills)) {
    if (!deadliestWeapon || cnt > deadliestWeapon.kills) {
      deadliestWeapon = {
        id: wId,
        name: weaponNames[wId] || wId,
        kills: cnt,
        damage: tel.weaponDamage?.[wId] || 0,
      };
    }
  }
  if (!deadliestWeapon) {
    for (const [wId, dmg] of Object.entries(tel.weaponDamage || {})) {
      if (dmg > 0 && (!deadliestWeapon || dmg > deadliestWeapon.damage)) {
        deadliestWeapon = {
          id: wId,
          name: weaponNames[wId] || wId,
          kills: 0,
          damage: dmg,
        };
      }
    }
  }

  const biggestHit = tel.biggestHit
    ? {
        ...tel.biggestHit,
        weaponName: tel.biggestHit.weaponId
          ? weaponNames[tel.biggestHit.weaponId] || tel.biggestHit.weaponId
          : 'Impact',
      }
    : null;

  const setupKind = lastMatchSetup?.kind || 'match';
  const replayLabel =
    setupKind === 'testcase'
      ? 'Replay Test Case'
      : isCustomMode
        ? 'Replay Custom Setup'
        : 'Replay Same Setup';

  const anyHumanTeam = teamRows.some((r) => !r.isAI);
  const winnerRow = teamRows.find((r) => r.isWinner) || null;
  const playerOutcome = !winnerRow
    ? 'draw'
    : !anyHumanTeam
      ? 'cpu_win'
      : winnerRow.isAI
        ? 'defeat'
        : 'victory';

  return {
    turns: matchStats?.turns || 0,
    durationSec: elapsedSec,
    themeName: matchStats?.themeName || theme?.name || 'Meadow',
    modeLabel: tel.modeLabel || lastMatchSetup?.modeLabel || 'Standard Deathmatch',
    totalShots: tel.totalShots || 0,
    totalDamage: Math.max(tel.totalDamage || 0, totalTeamDamage),
    totalKills,
    drownings: tel.drownings || 0,
    fallDamageTotal: tel.fallDamageTotal || 0,
    replayLabel,
    playerOutcome,
    teamRows,
    highlights: {
      mvpCharacter,
      biggestHit,
      deadliestWeapon,
    },
  };
}
