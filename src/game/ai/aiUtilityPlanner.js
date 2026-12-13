'use strict';

/**
 * 3-Turn Utility Tool Planners for AI Scraps.
 *
 * Evaluates Paper Shovel (tunneling out of caves/walls to unlock Turn-3 LOS),
 * Grappling Hook (escaping water hazards or claiming high-ground ledges), and
 * Wooden Barrier (blocking direct enemy LOS to slash Turn-2 counter-threat).
 */

import {
  WATER_Y,
  UTILITY_CONFIG,
  computeChargedWeaponSpeed,
  computeShovelDigSteps,
} from '../constants.js';
import { AI_PLANNER_CONFIG } from './aiConfig.js';

/**
 * Utility Planner 1: Paper Shovel (`shovel`).
 * Evaluates digging a charged tunnel toward an occluded enemy or upward out of a buried cavern,
 * projecting how the newly carved corridor unlocks a clean Turn-3 strike.
 *
 * @param {import('../ai.js').AIController} ai - Parent AI controller instance.
 * @param {object} scrap - Acting AI Scrap.
 * @param {number} weaponIdx - Inventory index of the shovel tool.
 * @param {object} target - Primary enemy target Scrap.
 * @param {object[]} enemies - Living enemy Scraps.
 * @param {number} bestOffenseT1 - Best immediate Turn-1 offensive value for tradeoff comparison.
 * @returns {object|null} Planned candidate action or `null` when tunneling offers no advantage.
 */
export function planShovelCandidate(ai, character, weaponIdx, target, enemies, bestOffenseT1) {
  const terrain = ai.scene.terrainPhysics;
  if (!terrain) return null;
  const weapon = character.weapons[weaponIdx];
  const prof = ai.profile;

  // Most valuable when direct line-of-sight is blocked and offensive Turn-1 shots are weak/risky
  const hasLos = ai._hasLineOfSight(character, target);
  if (hasLos && bestOffenseT1 > 45) return null;

  const dx = target.centerX - character.centerX;
  const dy = target.centerY - character.centerY;
  const facing = dx >= 0 ? 1 : -1;
  const rawLocalAngle = Math.atan2(dy, Math.abs(dx));
  // Bias slightly upward when trapped underground so we breach toward open sky/target
  const roofBlocked = terrain.isSolid(character.x, character.y - 68);
  const localAngle = Math.max(
    -1.15,
    Math.min(0.45, roofBlocked ? Math.min(rawLocalAngle, -0.58) : rawLocalAngle)
  );
  const worldAngle = facing === 1 ? localAngle : Math.PI - localAngle;

  // Verify there is actually solid terrain right ahead along the dig ray to carve
  const cos = Math.cos(worldAngle);
  const sin = Math.sin(worldAngle);
  let solidHits = 0;
  let endX = character.centerX;
  let endY = character.centerY;
  const desiredPower = roofBlocked ? 0.85 : 0.72;
  const steps = computeShovelDigSteps(weapon, desiredPower);
  const maxDist = UTILITY_CONFIG.SHOVEL_DIG_START_DIST_PX + steps * UTILITY_CONFIG.SHOVEL_DIG_STEP_DIST_PX;

  for (let d = 16; d <= maxDist; d += 18) {
    const px = character.centerX + cos * d;
    const py = character.centerY + sin * d;
    if (terrain.isSolid(px, py)) {
      solidHits++;
    } else if (solidHits > 0) {
      endX = px;
      endY = py;
      break;
    }
    endX = px;
    endY = py;
  }

  if (solidHits < 1) return null;

  // Check if breaching through this rock opens Turn-3 LOS toward target or sky
  const opensLos = ai._hasLineOfSightBetween(endX, endY, target.centerX, target.centerY);
  const opensSky = !terrain.isSolid(endX, endY - 56);
  if (!opensLos && !opensSky && bestOffenseT1 > 20) return null;

  const turn1Value = (roofBlocked ? 22 : 10) * prof.utilityScale;
  const turn2CounterThreat =
    ai._estimateEnemyCounterThreat(character, enemies, {
      killedEnemy: null,
      posX: character.centerX,
      posY: character.centerY,
      hasNewBarrier: false,
    }) * 0.72; // tunneling keeps partial cover on Turn 2
  const turn3FollowUp =
    ((opensLos ? AI_PLANNER_CONFIG.SHOVEL_CORRIDOR_BONUS + 42 : 0) +
      (opensSky ? 46 : 0) +
      (bestOffenseT1 < 15 ? 48 : 0)) *
    prof.utilityScale;

  const totalValue =
    turn1Value -
    prof.lookaheadGamma2 * turn2CounterThreat +
    prof.lookaheadGamma3 * turn3FollowUp;

  return {
    weaponIdx,
    weapon,
    target,
    sol: {
      weaponIdx,
      target,
      facing,
      aimAngle: localAngle,
      power: desiredPower,
      score: 0,
    },
    lookahead: {
      turn1Value: Number(turn1Value.toFixed(1)),
      turn2CounterThreat: Number(turn2CounterThreat.toFixed(1)),
      turn3FollowUp: Number(turn3FollowUp.toFixed(1)),
      totalValue: Number(totalValue.toFixed(1)),
      strategy: 'shovel_corridor',
    },
  };
}

/**
 * Utility Planner 2: Grappling Hook (`grappling_hook`).
 * Searches parabolic hook trajectories for elevated ledges or safe upper terrain,
 * valuing water escape on Turn 1, reduced threat on Turn 2, and high-ground LOS on Turn 3.
 *
 * @param {import('../ai.js').AIController} ai - Parent AI controller instance.
 * @param {object} scrap - Acting AI Scrap.
 * @param {number} weaponIdx - Inventory index of the grappling hook tool.
 * @param {object} target - Primary enemy target Scrap.
 * @param {object[]} enemies - Living enemy Scraps.
 * @param {number} bestOffenseT1 - Best immediate Turn-1 offensive value.
 * @returns {object|null} Planned candidate action or `null` if no safe elevated anchor is found.
 */
export function planGrappleCandidate(ai, character, weaponIdx, target, enemies, bestOffenseT1) {
  const terrain = ai.scene.terrainPhysics;
  if (!terrain || !ai.scene.physicsWorld) return null;
  const weapon = character.weapons[weaponIdx];
  const prof = ai.profile;
  const wy = ai.scene.waterY || WATER_Y;

  const nearWater = character.y > wy - AI_PLANNER_CONFIG.WATER_DANGER_DIST_PX;
  const hasLos = ai._hasLineOfSight(character, target);
  if (!nearWater && (hasLos || bestOffenseT1 > 34)) return null;

  const targetDir = target.centerX >= character.centerX ? 1 : -1;
  const tryFacings = nearWater ? [targetDir, -targetDir] : [targetDir];
  const testAngles = [-1.18, -0.82, -0.52];
  const testPowers = [0.6, 0.88];

  let bestAnchor = null;
  let bestScore = -Infinity;

  for (const facing of tryFacings) {
    for (const localAng of testAngles) {
      for (const pwr of testPowers) {
        const worldAngle = facing === 1 ? localAng : Math.PI - localAng;
        const speed = computeChargedWeaponSpeed(weapon, pwr);
        const sim = ai.scene.physicsWorld.simulateTrajectory({
          x: character.centerX + Math.cos(worldAngle) * 20,
          y: character.centerY + Math.sin(worldAngle) * 20,
          vx: Math.cos(worldAngle) * speed,
          vy: Math.sin(worldAngle) * speed,
          windFactor: 0,
          gravityFactor: 1.0,
          wind: 0,
          bounces: false,
          maxTime: 1.75,
          dt: 0.055,
          targetX: target.centerX,
          targetY: target.centerY,
        });

        if (!sim.hitTerrain || sim.hitWater) continue;
        const ropeLen = Math.hypot(sim.x - character.centerX, sim.y - character.centerY);
        if (ropeLen < 95 || ropeLen > (weapon.maxRopeLength || UTILITY_CONFIG.GRAPPLE_MAX_ROPE_PX) * 0.9) {
          continue;
        }
        // Anchor should lift us up noticeably AND have clear sky above the landing mantle
        const heightGain = character.y - sim.y;
        if (heightGain < (nearWater ? 55 : 85)) continue;
        if (sim.y > wy - 110 || sim.y < 110) continue;
        if (terrain.isSolid(sim.x, sim.y - 36) || terrain.isSolid(sim.x, sim.y - 62)) continue;

        const newLos = ai._hasLineOfSightBetween(sim.x, sim.y - 24, target.centerX, target.centerY);
        const anchorScore =
          heightGain * 0.45 +
          (newLos ? 65 : 0) +
          (nearWater ? AI_PLANNER_CONFIG.WATER_ESCAPE_BONUS : 0);
        if (anchorScore > bestScore) {
          bestScore = anchorScore;
          bestAnchor = { facing, localAng, pwr, ax: sim.x, ay: sim.y, heightGain, newLos };
        }
      }
    }
  }

  if (!bestAnchor) return null;

  const turn1Value =
    ((nearWater ? AI_PLANNER_CONFIG.WATER_ESCAPE_BONUS : 12) +
      (bestAnchor.heightGain / 100) * AI_PLANNER_CONFIG.HIGH_GROUND_BONUS_PER_100PX) *
    prof.utilityScale;

  const turn2CounterThreat = ai._estimateEnemyCounterThreat(character, enemies, {
    killedEnemy: null,
    posX: bestAnchor.ax,
    posY: bestAnchor.ay - 22,
    hasNewBarrier: false,
  });

  const turn3FollowUp =
    ((bestAnchor.newLos ? AI_PLANNER_CONFIG.GRAPPLE_VANTAGE_BONUS + 42 : 18) +
      (bestOffenseT1 < 22 ? 40 : 0)) *
    prof.utilityScale;

  const totalValue =
    turn1Value -
    prof.lookaheadGamma2 * turn2CounterThreat +
    prof.lookaheadGamma3 * turn3FollowUp;

  return {
    weaponIdx,
    weapon,
    target,
    sol: {
      weaponIdx,
      target,
      facing: bestAnchor.facing,
      aimAngle: bestAnchor.localAng,
      power: bestAnchor.pwr,
      score: 0,
    },
    lookahead: {
      turn1Value: Number(turn1Value.toFixed(1)),
      turn2CounterThreat: Number(turn2CounterThreat.toFixed(1)),
      turn3FollowUp: Number(turn3FollowUp.toFixed(1)),
      totalValue: Number(totalValue.toFixed(1)),
      strategy: nearWater ? 'grapple_escape' : 'grapple_high_ground',
    },
  };
}

/**
 * Utility Planner 3: Wooden Barrier (`wood_barrier`).
 * Builds protective vertical wooden cover directly between an exposed or wounded Scrap
 * and an enemy holding direct LOS, slashing simulated Turn-2 counter-threat.
 *
 * @param {import('../ai.js').AIController} ai - Parent AI controller instance.
 * @param {object} scrap - Acting AI Scrap.
 * @param {number} weaponIdx - Inventory index of the barrier tool.
 * @param {object} target - Primary enemy target Scrap.
 * @param {object[]} enemies - Living enemy Scraps.
 * @param {number} bestOffenseT1 - Best immediate Turn-1 offensive value.
 * @returns {object|null} Planned candidate action or `null` if no valid barrier spot exists.
 */
export function planBarrierCandidate(ai, character, weaponIdx, target, enemies, bestOffenseT1) {
  const weapon = character.weapons[weaponIdx];
  const prof = ai.profile;
  const weaponsSys = ai.scene.weapons;
  if (!weaponsSys || typeof weaponsSys.canPlaceBarrier !== 'function') return null;

  // Find the most dangerous enemy currently holding direct LOS on us
  let threatEnemy = null;
  let minThreatDist = Infinity;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!ai._hasLineOfSight(e, character)) continue;
    const d = Math.hypot(e.centerX - character.centerX, e.centerY - character.centerY);
    if (d < minThreatDist) {
      minThreatDist = d;
      threatEnemy = e;
    }
  }

  const wounded = (character.hp || 100) <= (character.maxHp || 100) * 0.55;
  if (!threatEnemy || (!wounded && bestOffenseT1 > 48)) return null;

  const facing = threatEnemy.centerX >= character.centerX ? 1 : -1;
  // Near-vertical barrier angle (-1.38 rad local => vertical wall shielding the Scrap)
  const localAngle = -1.38;
  const worldAngle = facing === 1 ? localAngle : Math.PI - localAngle;

  let validPoint = null;
  for (const distOff of [58, 76, 94, 48]) {
    const px = character.centerX + facing * distOff;
    const py = character.centerY - 6;
    if (weaponsSys.canPlaceBarrier(character, weapon, px, py, worldAngle)) {
      validPoint = { x: px, y: py };
      break;
    }
  }
  if (!validPoint) return null;

  const rawThreat = ai._estimateEnemyCounterThreat(character, enemies, {
    killedEnemy: null,
    posX: character.centerX,
    posY: character.centerY,
    hasNewBarrier: false,
  });
  const shieldedThreat = ai._estimateEnemyCounterThreat(character, enemies, {
    killedEnemy: null,
    posX: character.centerX,
    posY: character.centerY,
    hasNewBarrier: true,
  });

  const threatSaved = Math.max(0, rawThreat - shieldedThreat);
  const turn1Value = (wounded ? 36 : 16) * prof.utilityScale;
  const turn2CounterThreat = shieldedThreat;
  const turn3FollowUp =
    (threatSaved * 1.45 + (wounded ? 48 : 22) + (bestOffenseT1 < 24 ? 32 : 0)) * prof.utilityScale;

  const totalValue =
    turn1Value -
    prof.lookaheadGamma2 * turn2CounterThreat +
    prof.lookaheadGamma3 * turn3FollowUp;

  return {
    weaponIdx,
    weapon,
    target: threatEnemy,
    sol: {
      weaponIdx,
      target: threatEnemy,
      facing,
      aimAngle: localAngle,
      power: 1.0,
      score: 0,
      targetPoint: validPoint,
    },
    lookahead: {
      turn1Value: Number(turn1Value.toFixed(1)),
      turn2CounterThreat: Number(turn2CounterThreat.toFixed(1)),
      turn3FollowUp: Number(turn3FollowUp.toFixed(1)),
      totalValue: Number(totalValue.toFixed(1)),
      strategy: 'barrier_cover',
    },
  };
}
