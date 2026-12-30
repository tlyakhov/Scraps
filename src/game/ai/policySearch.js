'use strict';

/**
 * Policy-Guided Neural Tactical Search & 2-Ply Multi-Turn Lookahead (SCRP v3).
 *
 * Combines the trained Micro-Transformer neural policy (`NeuralPolicyModel`) with:
 *  1. Tactical Position Search: explores reachable terrain perches (closer to
 *     adversaries, higher ground, adjacent to retreat cover) using neural move
 *     priors and terrain traversal checks.
 *  2. Exact Swept-CCD 1-Step Rollout Scoring: scores neural weapon/aim/power
 *     proposals with exact PhysicsWorld projectile parity and local refinement.
 *  3. 2-Ply Counter-Threat & Endgame Survival Lookahead: simulates post-shot
 *     retreat cover behind hills/dips/barriers and penalizes exposed positions
 *     against surviving enemies — especially when the AI's last character is
 *     low-HP facing enemies that cannot be killed in a single shot.
 *  4. Active Cover-Seeking Retreat: during the retreat window, steers the
 *     character behind terrain/barriers out of enemy LOS and away from mines.
 */

import { GRAVITY, CHARACTER_RADIUS } from '../constants.js';
import { WEAPON_CONFIG } from '../../sim/weapons/weaponTables.js';
import { computeChargedWeaponSpeed, computeBoomerangAccel } from '../../data/physicsConstants.js';
import {
  angleBinResToAim,
  powerBinResToValue,
  wrapAngle,
  RETREAT_ACTIONS,
  walkToMoveAction,
} from './neuralConfig.js';
import {
  isWalkStepSafe,
  traceReachableTerrainPoint,
  evaluatePositionCover,
  encodeBattleState,
} from './stateEncoder.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Lightweight swept-CCD forward physics rollout matching `PhysicsWorld._stepBulletBody`
 * and `resolveMuzzleSpawn` in `src/sim/weapons/projectileSystem.js`.
 */
function rolloutProposalTrajectory(scene, shooter, weapon, worldAngle, powerRatio, startX, startY) {
  const terrain = scene.terrainPhysics;
  const W = scene.worldW || 1920;
  const wy = scene.waterY || 960;
  const wind = scene.wind || 0;
  const g = scene.gravity || GRAVITY;
  const cos = Math.cos(worldAngle);
  const sin = Math.sin(worldAngle);
  const facing = cos >= 0 ? 1 : -1;

  const clampedP = clamp(powerRatio, WEAPON_CONFIG.PROJECTILE_MIN_POWER, 1.0);
  const speed = weapon.instantFire
    ? weapon.maxSpeed || 1380
    : computeChargedWeaponSpeed(weapon, clampedP);

  const muzzleDist = WEAPON_CONFIG.SPAWN_MUZZLE_DIST || 24;
  let x = startX + cos * muzzleDist;
  let y = startY + sin * muzzleDist;
  const bounces = Boolean(weapon.bounces);
  if (terrain) {
    for (let d = 4; d <= muzzleDist; d += 3) {
      const px = startX + cos * d;
      const py = startY + sin * d;
      if (terrain.isSolid(px, py)) {
        if (!bounces) return { hit: true, x: px, y: py, water: false };
        x = startX + cos * Math.max(2, d - 4);
        y = startY + sin * Math.max(2, d - 4);
        break;
      }
    }
  }

  let vx = cos * speed;
  let vy = sin * speed;
  const ax =
    wind * (weapon.windFactor ?? 0) +
    (weapon.kind === 'boomerang' ? computeBoomerangAccel(worldAngle, facing, clampedP) : 0);
  const ay = g * (weapon.gravityFactor ?? 1);
  const rest = weapon.restitution ?? 0.55;
  const maxT = weapon.fuse ? Math.min(weapon.fuse, 3.7) : 3.2;
  const dt = 1 / 60;
  const charHitRad = (CHARACTER_RADIUS || 16) + 6;
  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  let t = 0;

  while (t < maxT) {
    vx += ax * dt;
    vy += ay * dt;
    t += dt;

    const spd = Math.hypot(vx, vy);
    const steps = Math.max(1, Math.min(24, Math.ceil((spd * dt) / 3.8)));
    const subDt = dt / steps;

    for (let s = 0; s < steps; s++) {
      const nx = x + vx * subDt;
      const ny = y + vy * subDt;

      if (nx < -120 || nx > W + 120 || ny >= wy) {
        return { hit: false, x: nx, y: ny, water: true };
      }

      if (terrain && ny > 0 && terrain.isSolid(nx, ny)) {
        if (!bounces) return { hit: true, x: nx, y: ny, water: false };
        const norm = terrain.getSurfaceNormal
          ? terrain.getSurfaceNormal(nx, ny)
          : { x: 0, y: -1 };
        const dot = vx * norm.x + vy * norm.y;
        if (dot < 0) {
          vx = (vx - 2 * dot * norm.x) * rest;
          vy = (vy - 2 * dot * norm.y) * rest;
        }
        x = nx + norm.x * 2.5;
        y = ny + norm.y * 2.5;
        break;
      }

      x = nx;
      y = ny;
    }

    for (let i = 0; i < aliveChars.length; i++) {
      const ch = aliveChars[i];
      if (ch === shooter && t < 0.16) continue;
      const cx = ch.centerX ?? ch.x;
      const cy = ch.centerY ?? ch.y - 22;
      if (Math.hypot(x - cx, y - cy) < charHitRad) {
        if (!bounces) return { hit: true, x, y, water: false };
        const d = Math.hypot(x - cx, y - cy) || 1;
        const dx = (x - cx) / d;
        const dy = (y - cy) / d;
        const dot = vx * dx + vy * dy;
        if (dot < 0) {
          vx = (vx - 2 * dot * dx) * 0.5;
          vy = (vy - 2 * dot * dy) * 0.5;
        }
      }
    }
  }
  return { hit: bounces, x, y, water: false };
}

/**
 * Evaluates explosion impact, returning detailed damage + projected kills so
 * 2-ply counter-threat lookahead knows which enemies survive to counter-attack.
 */
function analyzeBlastAt(scene, shooter, weapon, ex, ey, startX, startY) {
  const rad = Math.max(24, weapon.blastRadius || 64);
  const baseDmg = weapon.damage || 40;
  const mult =
    weapon.kind === 'cluster' ? 1.55 :
    weapon.kind === 'napalm' ? 1.75 :
    weapon.kind === 'dart' ? (weapon.shotsPerTurn || 1) :
    weapon.kind === 'spread' ? 1.6 : 1.0;
  const wy = scene.waterY || 960;
  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  const totalEnemies = aliveChars.filter((c) => c.teamId !== shooter.teamId).length;

  let score = 0;
  let enemyDmg = 0;
  let selfDmg = 0;
  let nearestEnemyDist = Infinity;
  const killedIds = new Set();

  for (let i = 0; i < aliveChars.length; i++) {
    const ch = aliveChars[i];
    const cx = ch === shooter ? startX : (ch.centerX ?? ch.x);
    const cy = ch === shooter ? startY : (ch.centerY ?? ch.y - 22);
    const d = Math.hypot(cx - ex, cy - ey);
    if (ch.teamId !== shooter.teamId && d < nearestEnemyDist) nearestEnemyDist = d;
    if (d >= rad + 18) continue;
    const falloff = clamp(1 - Math.max(0, d - 14) / rad, 0.08, 1.0);
    const estDmg = baseDmg * falloff * mult;
    if (ch === shooter) {
      selfDmg += estDmg;
      score -= estDmg * 3.6 + (estDmg >= ch.hp ? 120 : 0);
    } else if (ch.teamId === shooter.teamId) {
      score -= estDmg * 2.8 + (estDmg >= ch.hp ? 90 : 0);
    } else {
      enemyDmg += estDmg;
      const lethal = estDmg >= (ch.hp || 100);
      const waterKnock = wy - cy < 135 && (weapon.knockback || 0) >= 350 && falloff > 0.45;
      if (lethal || waterKnock) killedIds.add(ch.id);
      score += estDmg + (lethal ? 55 : 0);
      if (lethal && totalEnemies <= 1) score += 95; // Match-winning kill!
      if (waterKnock) score += 32 * falloff;
    }
  }

  if (score <= 0 && nearestEnemyDist < 260) {
    score += Math.max(0, (260 - nearestEnemyDist) * 0.04);
  }
  return { score, enemyDmg, selfDmg, killedIds };
}

/**
 * Evaluates a single neural-proposed action `(weapon, aim, power, targetPoint)` from `(startX, startY)`.
 * Returns `{ score, enemyDmg, selfDmg, killedIds, createsCover }`.
 */
export function evaluateNeuralProposalDetailed(scene, shooter, obs, weapon, aim, power, targetPoint, startX, startY) {
  const empty = { score: -50, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: false };
  if (!weapon) return empty;

  const sx = startX ?? (shooter.centerX ?? shooter.x);
  const sy = startY ?? (shooter.centerY ?? shooter.y - 22);
  const wy = scene.waterY || 960;
  const terrain = scene.terrainPhysics;

  if (weapon.utility) {
    const cos = Math.cos(aim.worldAngle);
    const sin = Math.sin(aim.worldAngle);
    const anyDirectLos = obs.entities.some((e, idx) => e.isEnemy && obs.entityTokens[idx * 32 + 10] > 0.5);
    const isFragileLast = obs.globalFeat[67] > 0.5;
    const exposed = obs.globalFeat[68] > 0.45;

    if (weapon.kind === 'shovel' && terrain) {
      let solidHits = 0;
      for (let d = 18; d <= 54; d += 12) {
        if (terrain.isSolid(sx + cos * d, sy + sin * d)) solidHits++;
      }
      // Digging a firing tunnel in caverns OR digging a defensive foxhole when last-alive & exposed
      if (solidHits >= 2 && (!anyDirectLos || obs.globalFeat[38] < 0.7)) {
        return { score: 15, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: sin > 0.25 };
      }
      if (isFragileLast && exposed && sin > 0.35 && solidHits >= 1) {
        return { score: 22, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: true };
      }
      return { score: -12, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: false };
    }
    if (weapon.kind === 'grapple' && terrain) {
      if (sin < -0.25 && (!anyDirectLos || obs.globalFeat[38] < 0.75)) {
        for (let d = 60; d <= 260; d += 22) {
          if (terrain.isSolid(sx + cos * d, sy + sin * d)) {
            return { score: 13, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: false };
          }
        }
      }
      return { score: -14, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: false };
    }
    if (weapon.kind === 'barrier' && terrain && targetPoint) {
      const clearSpot = !terrain.isSolid(targetPoint.x, targetPoint.y);
      if (clearSpot && isFragileLast && exposed) {
        // Placing a wooden shield between our vulnerable last Scrap and the nearest enemy
        const nearestEnemy = obs.entities.find((e) => e.isEnemy);
        const betweenEnemy =
          nearestEnemy &&
          Math.sign(targetPoint.x - sx) === Math.sign(nearestEnemy.x - sx) &&
          Math.abs(targetPoint.x - sx) >= 32 &&
          Math.abs(targetPoint.x - sx) <= 105;
        if (betweenEnemy) {
          return { score: 26, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: true };
        }
      }
      if (clearSpot && !anyDirectLos) {
        return { score: 9, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: true };
      }
      return { score: -14, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: false };
    }
    return { score: -14, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: false };
  }

  if (weapon.kind === 'airstrike') {
    const tx = targetPoint?.x ?? sx;
    let totalScore = 0;
    let totalEnemyDmg = 0;
    let totalSelfDmg = 0;
    const killedIds = new Set();
    for (let b = -2; b <= 2; b++) {
      const bx = clamp(tx + b * 44, 60, (scene.worldW || 1920) - 60);
      const gy = terrain?.findTopGroundY ? terrain.findTopGroundY(bx) : sy;
      if (gy === null || gy >= wy) continue;
      const res = analyzeBlastAt(scene, shooter, weapon, bx, gy, sx, sy);
      totalScore += res.score * 0.72;
      totalEnemyDmg += res.enemyDmg * 0.72;
      totalSelfDmg += res.selfDmg;
      for (const id of res.killedIds) killedIds.add(id);
    }
    return { score: totalScore, enemyDmg: totalEnemyDmg, selfDmg: totalSelfDmg, killedIds, createsCover: false };
  }

  if (weapon.kind === 'melee') {
    const range = (weapon.range || 68) + 18;
    let bestScore = -20;
    let bestDmg = 0;
    const killedIds = new Set();
    for (const ent of obs.entities) {
      if (!ent.isEnemy) continue;
      const d = Math.hypot(ent.x - sx, ent.y - sy);
      if (d <= range && Math.sign(ent.x - sx || aim.facing) === aim.facing) {
        const dmg = weapon.damage || 40;
        const edgeBonus = wy - ent.y < 180 ? 40 : 0;
        const lethal = dmg >= (ent.ref.hp || 100);
        const sc = dmg + edgeBonus + (lethal ? 55 : 0);
        if (sc > bestScore) {
          bestScore = sc;
          bestDmg = dmg;
          killedIds.clear();
          if (lethal || edgeBonus > 0) killedIds.add(ent.ref.id);
        }
      }
    }
    return { score: bestScore, enemyDmg: bestDmg, selfDmg: 0, killedIds, createsCover: false };
  }

  if (weapon.kind === 'mine') {
    const canRetreat = isWalkStepSafe(scene, shooter, -1, 30) || isWalkStepSafe(scene, shooter, 1, 30);
    if (!canRetreat) return { score: -40, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: false };
    let bestScore = -25;
    let bestDmg = 0;
    for (const ent of obs.entities) {
      if (!ent.isEnemy) continue;
      const d = Math.hypot(ent.x - sx, ent.y - sy);
      if (d <= 85) {
        bestDmg = weapon.damage || 50;
        bestScore = Math.max(bestScore, bestDmg * 0.9);
      }
    }
    return { score: bestScore, enemyDmg: bestDmg, selfDmg: 0, killedIds: new Set(), createsCover: false };
  }

  if (weapon.kind === 'walker') {
    if (!isWalkStepSafe(scene, shooter, aim.facing, 34)) {
      return { score: -35, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: false };
    }
    let bestScore = -15;
    let bestDmg = 0;
    for (const ent of obs.entities) {
      if (!ent.isEnemy) continue;
      const dx = ent.x - sx;
      const dy = ent.y - sy;
      if (Math.sign(dx) === aim.facing && Math.abs(dx) > 60 && Math.abs(dx) < 280 && Math.abs(dy) < 95) {
        bestDmg = weapon.damage || 55;
        bestScore = Math.max(bestScore, bestDmg * 0.78);
      }
    }
    return { score: bestScore, enemyDmg: bestDmg, selfDmg: 0, killedIds: new Set(), createsCover: false };
  }

  const res = rolloutProposalTrajectory(scene, shooter, weapon, aim.worldAngle, power, sx, sy);
  if (!res.hit) return { score: -18, enemyDmg: 0, selfDmg: 0, killedIds: new Set(), createsCover: false };
  const blast = analyzeBlastAt(scene, shooter, weapon, res.x, res.y, sx, sy);
  return { ...blast, createsCover: false };
}

export function evaluateNeuralProposal(scene, shooter, obs, weapon, aim, power, targetPoint, startX, startY) {
  return evaluateNeuralProposalDetailed(scene, shooter, obs, weapon, aim, power, targetPoint, startX, startY).score;
}

/**
 * Coarse-to-fine coordinate pattern refinement around a neural-proposed `(angle, power)`.
 */
function refineProposal(scene, shooter, obs, cand, rounds, startX, startY) {
  const initEval = evaluateNeuralProposalDetailed(
    scene, shooter, obs, cand.weapon, cand.aim, cand.power, cand.targetPoint, startX, startY
  );
  if (
    !cand || !cand.weapon || cand.weapon.utility || cand.weapon.targetMap ||
    cand.weapon.kind === 'melee' || cand.weapon.kind === 'mine' || cand.weapon.kind === 'walker'
  ) {
    return { cand, evalRes: initEval };
  }

  let best = cand;
  let bestEval = initEval;
  const isInstant = Boolean(best.weapon.instantFire);
  const angSteps = rounds >= 3 ? [0.10, 0.045, 0.018, 0.007] : rounds === 2 ? [0.09, 0.035] : [0.07];
  const pwrSteps = rounds >= 3 ? [0.10, 0.045, 0.020, 0.008] : rounds === 2 ? [0.09, 0.035] : [0.07];

  for (let r = 0; r < angSteps.length; r++) {
    const aStep = angSteps[r];
    const pStep = pwrSteps[r];
    const baseWa = best.aim.worldAngle;
    const baseP = best.power;

    const deltas = isInstant
      ? [[-aStep, 0], [aStep, 0], [-aStep * 2, 0], [aStep * 2, 0]]
      : [
          [-aStep, 0], [aStep, 0], [0, -pStep], [0, pStep],
          [-aStep, -pStep], [-aStep, pStep], [aStep, -pStep], [aStep, pStep],
        ];

    for (let d = 0; d < deltas.length; d++) {
      const wa = wrapAngle(baseWa + deltas[d][0]);
      const facing = Math.cos(wa) >= 0 ? 1 : -1;
      const aimAngle = facing === 1 ? wa : wrapAngle(Math.PI - wa);
      if (aimAngle < -1.42 || aimAngle > 1.25) continue;
      const np = clamp(baseP + deltas[d][1], 0.05, 1.0);
      const trial = {
        ...best,
        aim: { facing, aimAngle, worldAngle: wa },
        power: np,
      };
      const ev = evaluateNeuralProposalDetailed(
        scene, shooter, obs, trial.weapon, trial.aim, trial.power, trial.targetPoint, startX, startY
      );
      if (ev.score > bestEval.score + 0.15) {
        bestEval = ev;
        best = trial;
      }
    }
  }
  return { cand: best, evalRes: bestEval };
}

/**
 * Finds the best retreat shelter spot reachable from ground point `(gx, gy)` during
 * the retreat window, returning `{ retreatIdx, retreatAction, endX, endY, cover }`.
 */
function findBestRetreatShelterFrom(scene, gx, gy, survivingEnemies, activeMines, preferredIdx = -1) {
  const walkSpeed = 104; // px/s effective traverse speed
  const curCov = evaluatePositionCover(scene, gx, gy, survivingEnemies, activeMines);
  let best = {
    retreatIdx: 0,
    retreatAction: RETREAT_ACTIONS[0],
    endX: gx,
    endY: gy,
    cover: curCov,
    utility: -curCov.expectedCounterDmg + curCov.coverScore * 20,
  };

  for (let i = 1; i < RETREAT_ACTIONS.length; i++) {
    const r = RETREAT_ACTIONS[i];
    const maxDist = Math.min(235, r.duration * walkSpeed);
    const reach = traceReachableTerrainPoint(scene, gx, gy, r.dir, maxDist, true);
    if (reach.dist < 24) continue;
    const cov = evaluatePositionCover(scene, reach.x, reach.y, survivingEnemies, activeMines);
    const priorBonus = i === preferredIdx ? 3 : 0;
    const elevBonus = (gy - reach.y) * 0.03; // prefer retreating onto higher ground if safe
    const util = -cov.expectedCounterDmg + cov.coverScore * 24 + elevBonus + priorBonus;
    if (util > best.utility + 1.5) {
      best = {
        retreatIdx: i,
        retreatAction: r,
        endX: reach.x,
        endY: reach.y,
        cover: cov,
        utility: util,
      };
    }
  }
  return best;
}

/**
 * Computes 2-ply multi-turn strategic value of executing `attackEval` from ground
 * position `(gx, gy)`, accounting for:
 *  - immediate damage + lethal kills
 *  - best post-shot retreat shelter reachable during the retreat window
 *  - next-turn counter-attack risk from surviving enemies (heavily amplified when
 *    our last character is low-HP and cannot 1-shot the adversary!)
 *  - tactical advance toward distant enemies + high-ground / Sudden Death elevation
 */
function computeTwoPlyTacticalScore(scene, character, gx, gy, attackEval, profile, aliveEnemies, myTeamAlive, activeMines) {
  const wy = scene.waterY || 960;
  const selfHp = character.hp || 100;
  const survivingEnemies = aliveEnemies.filter((e) => !attackEval.killedIds.has(e.id));

  // If this shot wins the match immediately, nothing else matters!
  if (survivingEnemies.length === 0 && attackEval.selfDmg < selfHp) {
    return {
      total: attackEval.score + 160,
      bestRetreat: { retreatIdx: 0, retreatAction: RETREAT_ACTIONS[0], endX: gx, endY: gy, cover: { expectedCounterDmg: 0, coverScore: 1 } },
    };
  }

  const bestRetreat = findBestRetreatShelterFrom(scene, gx, gy, survivingEnemies, activeMines);
  const rawCounterDmg = bestRetreat.cover.expectedCounterDmg;
  // Placing a wooden barrier or digging a foxhole shields against next-turn counter-fire
  const effectiveCounterDmg = attackEval.createsCover ? rawCounterDmg * 0.35 : rawCounterDmg;

  const isLastSurvivor = myTeamAlive <= 1;
  const isLowHp = selfHp <= 54;
  const isFragileLast = isLastSurvivor && isLowHp;

  // Survival urgency ramps sharply when our last Scrap is low-HP facing surviving enemies
  let survivalWeight = 0.55;
  if (isFragileLast) survivalWeight = 2.15;
  else if (isLastSurvivor) survivalWeight = 1.20;
  else if (isLowHp) survivalWeight = 1.05;
  survivalWeight *= profile.counterThreatWeight ?? 1.0;

  let counterPenalty = effectiveCounterDmg * survivalWeight;
  // Heavy multi-turn death penalty when leaving a fragile last Scrap exposed to a lethal counter-shot!
  if (isFragileLast && effectiveCounterDmg >= Math.max(18, selfHp - 6)) {
    counterPenalty += 95 * (profile.counterThreatWeight ?? 1.0);
  } else if (isLowHp && effectiveCounterDmg >= selfHp) {
    counterPenalty += 38 * (profile.counterThreatWeight ?? 1.0);
  }

  // Tactical positioning value: approach distant enemies, take high ground, stage near retreat cover
  const origX = character.x;
  const origY = character.y;
  let nearestOrigDist = Infinity;
  let nearestNewDist = Infinity;
  for (let i = 0; i < aliveEnemies.length; i++) {
    const e = aliveEnemies[i];
    const d0 = Math.hypot(e.x - origX, e.y - origY);
    const d1 = Math.hypot(e.x - gx, e.y - gy);
    if (d0 < nearestOrigDist) nearestOrigDist = d0;
    if (d1 < nearestNewDist) nearestNewDist = d1;
  }

  let positionBonus = 0;
  // Approach distant adversaries when healthy enough to push the fight (closes distance across the map)
  if (!isFragileLast && nearestOrigDist > 260) {
    const distReduced = clamp(nearestOrigDist - nearestNewDist, -160, 260);
    positionBonus += distReduced * 0.055;
  } else if (isFragileLast && bestRetreat.cover.coverScore > 0.55) {
    // Reward finding strong defensive shelter when last-alive & wounded
    positionBonus += bestRetreat.cover.coverScore * 28;
  }

  // Reward staging at a firing perch with strong nearby retreat cover
  positionBonus += bestRetreat.cover.coverScore * 16 * (profile.counterThreatWeight ?? 1.0);

  // Reward climbing to high ground (extra strong near/during Sudden Death rising water!)
  const sdTurn = scene.rules?.suddenDeathTurn || 0;
  const sdUrgent = sdTurn > 0 && (scene.turnNumber || 0) >= sdTurn - 5;
  const elevGain = clamp(origY - gy, -120, 180);
  positionBonus += elevGain * (sdUrgent ? 0.14 : 0.045);

  // Penalize moving close to water edge
  if (wy - gy < 120) positionBonus -= (120 - (wy - gy)) * 0.25;

  return {
    total: attackEval.score - counterPenalty + positionBonus,
    bestRetreat,
  };
}

/**
 * Evaluates neural attack proposals from a specific ground position `(gx, gy)` using
 * a pre-encoded Transformer state `enc` (or freshly encoded if needed).
 */
function searchBestShotAtPosition(scene, character, policy, enc, obs, profile, gx, gy, rolloutBudget, refineTopM, refineRounds) {
  const startX = gx;
  const startY = gy - 22;

  const buildCandidate = (act, angOffset = 0, pwrOffset = 0) => {
    const aim = angleBinResToAim(act.angleBin, act.angleResidual, angOffset);
    const power = powerBinResToValue(act.powerBin, act.powerResidual, pwrOffset);
    const chosenEnt = act.targetEntitySlot >= 0 ? obs.entities[act.targetEntitySlot] : null;
    const enemyEnt = chosenEnt && chosenEnt.isEnemy ? chosenEnt : obs.entities.find((e) => e.isEnemy);
    const w = character.weapons[act.weaponIdx];

    let targetPoint = null;
    if (w && w.kind === 'airstrike') {
      const fuzz = profile.airstrikeFuzz > 0 ? (Math.random() - 0.5) * 2 * profile.airstrikeFuzz : 0;
      const baseX = enemyEnt ? enemyEnt.x : (scene.worldW || 1920) * power;
      targetPoint = {
        x: clamp(baseX + fuzz, 80, (scene.worldW || 1920) - 80),
        y: enemyEnt?.y ?? 240,
      };
    } else if (w && w.kind === 'barrier') {
      const nearestEnemy = enemyEnt || obs.entities.find((e) => e.isEnemy);
      const dir = nearestEnemy ? Math.sign(nearestEnemy.x - startX) || aim.facing : aim.facing;
      const rad = 54 + power * 42;
      targetPoint = {
        x: startX + dir * rad,
        y: startY - 6,
      };
    }
    return { act, aim, power, targetPoint, enemyEnt, weapon: w };
  };

  const scored = [];
  const searchTemp = profile.searchTemp ?? 0.75;
  const priorWeight = profile.priorWeight ?? 0.25;

  const evalPush = (cand) => {
    const evalRes = evaluateNeuralProposalDetailed(
      scene, character, obs, cand.weapon, cand.aim, cand.power, cand.targetPoint, startX, startY
    );
    const total = evalRes.score + priorWeight * Math.max(-12, cand.act.logProb || 0);
    scored.push({ cand, evalRes, total });
  };

  // Proposal 0: greedy mode of the neural policy
  evalPush(buildCandidate(policy.sampleFromEncoded(enc, obs, {
    temperature: 0.03, targetTemp: 0.03, weaponTemp: 0.03, angleTemp: 0.03, powerTemp: 0.03, topP: 0.2,
  }), 0, 0));

  const halfK = Math.max(1, Math.floor((rolloutBudget - 1) * 0.5));
  for (let i = 1; i < rolloutBudget; i++) {
    const tScale = i <= halfK ? searchTemp : Math.min(2.0, searchTemp * 1.9);
    const act = policy.sampleFromEncoded(enc, obs, {
      temperature: tScale,
      targetTemp: tScale * 1.1,
      weaponTemp: tScale * 1.35,
      angleTemp: tScale,
      powerTemp: tScale,
      topP: 0.96,
    });
    const refineJitter = profile.refineJitter ?? 0;
    const da = refineJitter > 0 && i > 2 ? (Math.random() - 0.5) * 2 * refineJitter : 0;
    const dp = refineJitter > 0 && i > 2 ? (Math.random() - 0.5) * 2 * refineJitter : 0;
    evalPush(buildCandidate(act, da, dp));
  }

  scored.sort((a, b) => b.total - a.total);
  let bestCand = scored[0].cand;
  let bestEval = scored[0].evalRes;

  if (refineTopM > 0 && refineRounds > 0) {
    const seenWeapons = new Set();
    let refinedCount = 0;
    for (let i = 0; i < scored.length && refinedCount < refineTopM; i++) {
      const c = scored[i].cand;
      const key = `${c.act.weaponIdx}_${c.act.targetEntitySlot}`;
      if (seenWeapons.has(key) && refinedCount > 0) continue;
      seenWeapons.add(key);
      refinedCount++;
      const res = refineProposal(scene, character, obs, c, refineRounds, startX, startY);
      if (res.evalRes.score > bestEval.score + 0.1) {
        bestEval = res.evalRes;
        bestCand = res.cand;
      }
    }
  }

  // Consider tactical utilities when boxed in OR when fragile last-survivor is exposed
  const isFragileLastExposed = obs.globalFeat[67] > 0.5 && obs.globalFeat[68] > 0.45;
  if (bestEval.score < 14 || isFragileLastExposed) {
    for (let u = 6; u < 9; u++) {
      if (obs.weaponMask[u] <= 0.5) continue;
      const uAct = policy.sampleFromEncoded(enc, obs, {
        temperature: 0.35,
        forcedWeapon: u,
      });
      const uCand = buildCandidate(uAct, 0, 0);
      const uEval = evaluateNeuralProposalDetailed(
        scene, character, obs, uCand.weapon, uCand.aim, uCand.power, uCand.targetPoint, startX, startY
      );
      if (uEval.score > bestEval.score || (isFragileLastExposed && uEval.createsCover && bestEval.killedIds.size === 0)) {
        // Keep best defensive utility as a candidate if better on 2-ply value
        if (uEval.score > bestEval.score) {
          bestEval = uEval;
          bestCand = uCand;
        } else if (isFragileLastExposed && uEval.createsCover) {
          // Return both attack and defensive utility via comparison below
          scored.push({ cand: uCand, evalRes: uEval, total: uEval.score });
        }
      }
    }
  }

  return { cand: bestCand, evalRes: bestEval, extraDefensive: scored.find((s) => s.evalRes.createsCover) || null };
}

/**
 * Draws proposals from the neural policy and runs Tier-scaled Tactical Position
 * Search + 2-Ply Multi-Turn Counter-Threat Lookahead.
 */
export function selectBestNeuralProposal(scene, character, policy, obs, profile, allowMove = true) {
  const K = profile.searchRollouts || 1;
  const enc = policy.encode(obs);
  const origX = character.x;
  const origY = character.y;

  // Single-sample pure neural execution (Novice)
  if (K <= 1) {
    const act = policy.sampleFromEncoded(enc, obs, {
      temperature: profile.temperature,
      targetTemp: profile.targetTemp,
      weaponTemp: profile.weaponTemp,
      angleTemp: profile.angleTemp,
      powerTemp: profile.powerTemp,
      topP: profile.topP,
    });
    const angScatter = profile.angleScatter > 0 ? (Math.random() - 0.5) * 2 * profile.angleScatter : 0;
    const pwrScatter = profile.powerScatter > 0 ? (Math.random() - 0.5) * 2 * profile.powerScatter : 0;
    const aim = angleBinResToAim(act.angleBin, act.angleResidual, angScatter);
    const power = powerBinResToValue(act.powerBin, act.powerResidual, pwrScatter);
    const chosenEnt = act.targetEntitySlot >= 0 ? obs.entities[act.targetEntitySlot] : null;
    const enemyEnt = chosenEnt && chosenEnt.isEnemy ? chosenEnt : obs.entities.find((e) => e.isEnemy);
    const w = character.weapons[act.weaponIdx];
    let targetPoint = null;
    if (w && w.kind === 'airstrike') {
      const fuzz = profile.airstrikeFuzz > 0 ? (Math.random() - 0.5) * 2 * profile.airstrikeFuzz : 0;
      const baseX = enemyEnt ? enemyEnt.x : (scene.worldW || 1920) * power;
      targetPoint = { x: clamp(baseX + fuzz, 80, (scene.worldW || 1920) - 80), y: enemyEnt?.y ?? 240 };
    } else if (w && w.kind === 'barrier') {
      const rad = 48 + power * 70;
      targetPoint = { x: origX + Math.cos(aim.worldAngle) * rad, y: origY - 22 + Math.sin(aim.worldAngle) * rad };
    }
    return { act, aim, power, targetPoint, enemyEnt, weapon: w, plannedMove: null, plannedRetreat: null };
  }

  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  const aliveEnemies = aliveChars.filter((c) => c.teamId !== character.teamId);
  const myTeamAlive = aliveChars.filter((c) => c.teamId === character.teamId).length;
  const activeMines = (scene.weapons?.mines || []).filter((m) => m && m.alive);

  // 1. Evaluate standing position first (full rollout budget)
  const standRes = searchBestShotAtPosition(
    scene, character, policy, enc, obs, profile, origX, origY, K, profile.refineTopM || 0, profile.refineRounds || 0
  );
  let standTwoPly = computeTwoPlyTacticalScore(
    scene, character, origX, origY, standRes.evalRes, profile, aliveEnemies, myTeamAlive, activeMines
  );
  let winningCand = standRes.cand;
  let winningTwoPly = standTwoPly;
  let winningMove = { dir: 0, duration: 0, jump: false, targetX: origX };

  // Also compare defensive utility (barrier/foxhole) at standing spot under 2-ply survival score
  if (standRes.extraDefensive) {
    const defTwoPly = computeTwoPlyTacticalScore(
      scene, character, origX, origY, standRes.extraDefensive.evalRes, profile, aliveEnemies, myTeamAlive, activeMines
    );
    if (defTwoPly.total > winningTwoPly.total + 2) {
      winningCand = standRes.extraDefensive.cand;
      winningTwoPly = defTwoPly;
    }
  }

  // 2. Tactical Position Search: evaluate reachable spots left & right along the terrain
  const maxPosChecks = allowMove && !scene._multiShotActive && (scene.turnTimer ?? 20) > 6.5
    ? (profile.tacticalPositions || 0)
    : 0;

  if (maxPosChecks > 0 && aliveEnemies.length > 0) {
    const nearestEnemy = aliveEnemies.reduce((best, e) =>
      Math.hypot(e.x - origX, e.y - origY) < Math.hypot(best.x - origX, best.y - origY) ? e : best
    );
    const towardDir = nearestEnemy.x >= origX ? 1 : -1;
    const awayDir = -towardDir;

    // Candidate move probes ordered toward adversary + away into defensive cover
    const probeSpecs = [
      { dir: towardDir, dist: 95 },
      { dir: towardDir, dist: 195 },
      { dir: awayDir, dist: 95 },
      { dir: awayDir, dist: 195 },
      { dir: towardDir, dist: 265 },
      { dir: awayDir, dist: 265 },
      { dir: towardDir, dist: 50 },
    ].slice(0, maxPosChecks);

    const visitedX = [origX];
    const subBudget = Math.max(4, Math.min(10, Math.floor(K * 0.35)));
    const subRefineM = Math.min(2, profile.refineTopM || 1);
    const subRefineR = Math.min(2, profile.refineRounds || 1);

    for (let i = 0; i < probeSpecs.length; i++) {
      const sp = probeSpecs[i];
      const reach = traceReachableTerrainPoint(scene, origX, origY, sp.dir, sp.dist, true);
      if (reach.dist < 30) continue;
      if (visitedX.some((vx) => Math.abs(vx - reach.x) < 28)) continue;
      visitedX.push(reach.x);

      // Re-encode only if the position shifted significantly (> 95px), else reuse fast enc
      let posObs = obs;
      let posEnc = enc;
      if (reach.dist > 110 && (profile.tier || 0) >= 4) {
        const savedX = character.x;
        const savedY = character.y;
        character.x = reach.x;
        character.y = reach.y;
        posObs = encodeBattleState(scene, character, { isRetreatPhase: false });
        posEnc = policy.encode(posObs);
        character.x = savedX;
        character.y = savedY;
      }

      const posRes = searchBestShotAtPosition(
        scene, character, policy, posEnc, posObs, profile, reach.x, reach.y, subBudget, subRefineM, subRefineR
      );
      const posTwoPly = computeTwoPlyTacticalScore(
        scene, character, reach.x, reach.y, posRes.evalRes, profile, aliveEnemies, myTeamAlive, activeMines
      );

      // Check defensive utility from this moved cover position too
      let bestPosCand = posRes.cand;
      let bestPosTwoPly = posTwoPly;
      if (posRes.extraDefensive) {
        const defTwoPly = computeTwoPlyTacticalScore(
          scene, character, reach.x, reach.y, posRes.extraDefensive.evalRes, profile, aliveEnemies, myTeamAlive, activeMines
        );
        if (defTwoPly.total > bestPosTwoPly.total + 2) {
          bestPosCand = posRes.extraDefensive.cand;
          bestPosTwoPly = defTwoPly;
        }
      }

      // Small hysteresis (+3.5) so we only move when it genuinely improves our tactical position
      if (bestPosTwoPly.total > winningTwoPly.total + 3.5) {
        const estDuration = clamp(reach.dist / 98 + (reach.neededJump ? 0.35 : 0.1), 0.45, 2.8);
        winningTwoPly = bestPosTwoPly;
        winningCand = bestPosCand;
        winningMove = {
          dir: sp.dir,
          duration: estDuration,
          jump: reach.neededJump,
          targetX: reach.x,
          moveActionIdx: walkToMoveAction(sp.dir, estDuration, reach.neededJump),
        };
      }
    }
  }

  // Apply tier-appropriate execution scatter (0.0 for Master)
  if (winningCand && (profile.angleScatter > 0 || profile.powerScatter > 0)) {
    const da = profile.angleScatter > 0 ? (Math.random() - 0.5) * 2 * profile.angleScatter : 0;
    const dp = profile.powerScatter > 0 ? (Math.random() - 0.5) * 2 * profile.powerScatter : 0;
    const wa = wrapAngle(winningCand.aim.worldAngle + da);
    const facing = Math.cos(wa) >= 0 ? 1 : -1;
    const aimAngle = clamp(facing === 1 ? wa : wrapAngle(Math.PI - wa), -1.42, 1.25);
    winningCand = {
      ...winningCand,
      aim: { facing, aimAngle, worldAngle: wa },
      power: clamp(winningCand.power + dp, 0.05, 1.0),
    };
  }

  return {
    ...winningCand,
    plannedMove: winningMove.dir !== 0 ? winningMove : null,
    plannedRetreat: winningTwoPly.bestRetreat,
  };
}

/**
 * Policy-guided cover-seeking retreat selection: evaluates all 7 retreat primitives
 * against nearby proximity mines AND enemy line-of-sight cover so higher tiers
 * actively hide behind hills, dips, overhangs, and wooden barriers after firing.
 */
export function selectBestNeuralRetreat(scene, character, policy, obs, profile) {
  const act = policy.act(obs, {
    temperature: profile.temperature,
    topP: profile.topP,
  });
  const baseChoice = RETREAT_ACTIONS[act.retreatAction] || RETREAT_ACTIONS[0];
  if (!profile.coverRetreatLookahead) return baseChoice;

  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  const aliveEnemies = aliveChars.filter((c) => c.teamId !== character.teamId);
  const activeMines = (scene.weapons?.mines || []).filter((m) => m && m.alive);

  // Urgent proximity mine clearance always takes top priority
  const sx = character.centerX ?? character.x;
  const sy = character.centerY ?? character.y - 22;
  let nearMine = null;
  let nearMineDist = 170;
  for (let i = 0; i < activeMines.length; i++) {
    const m = activeMines[i];
    const d = Math.hypot(m.x - sx, m.y - sy);
    if (d < nearMineDist) {
      nearMineDist = d;
      nearMine = m;
    }
  }
  if (nearMine) {
    let bestR = RETREAT_ACTIONS[0];
    let bestScore = nearMineDist;
    for (let i = 0; i < RETREAT_ACTIONS.length; i++) {
      const r = RETREAT_ACTIONS[i];
      if (r.dir !== 0 && !isWalkStepSafe(scene, character, r.dir, 26)) continue;
      const reach = r.dir === 0
        ? { x: character.x, y: character.y }
        : traceReachableTerrainPoint(scene, character.x, character.y, r.dir, r.duration * 100, true);
      const dist = Math.hypot(reach.x - nearMine.x, reach.y - nearMine.y);
      const bonus = i === act.retreatAction ? 8 : 0;
      if (dist + bonus > bestScore) {
        bestScore = dist + bonus;
        bestR = r;
      }
    }
    return bestR;
  }

  // Otherwise seek the best terrain cover / lowest enemy LOS exposure reachable in the retreat window!
  const bestShelter = findBestRetreatShelterFrom(
    scene,
    character.x,
    character.y,
    aliveEnemies,
    activeMines,
    act.retreatAction
  );
  return bestShelter.retreatAction || baseChoice;
}
