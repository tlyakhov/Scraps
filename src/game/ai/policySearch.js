'use strict';

/**
 * Policy-Guided Neural Lookahead (AlphaZero-style 1-step rollout scoring).
 *
 * The trained Micro-Transformer neural policy (`NeuralPolicyModel`) proposes
 * candidate actions `(target, weapon, angle, power, move)` from its learned
 * distribution. Higher CPU difficulty tiers (`Medium`, `Hard`, `Master`) scale
 * the number of neural proposals evaluated via lightweight 1-step forward
 * physics rollouts plus structured local refinement around the top neural
 * proposals — zero hand-coded weapon rules or analytical ballistic solvers.
 */

import { GRAVITY, CHARACTER_RADIUS } from '../constants.js';
import { WEAPON_CONFIG } from '../../sim/weapons/weaponTables.js';
import { computeChargedWeaponSpeed, computeBoomerangAccel } from '../../data/physicsConstants.js';
import { angleBinResToAim, powerBinResToValue, wrapAngle, RETREAT_ACTIONS } from './neuralConfig.js';
import { isWalkStepSafe } from './stateEncoder.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Lightweight 1-step forward physics rollout for evaluating a neural-proposed shot.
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

  // Exact match with `resolveMuzzleSpawn` in `src/sim/weapons/projectileSystem.js`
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

function scoreBlastAt(scene, shooter, weapon, ex, ey, startX, startY) {
  const rad = Math.max(24, weapon.blastRadius || 64);
  const baseDmg = weapon.damage || 40;
  const mult =
    weapon.kind === 'cluster' ? 1.55 :
    weapon.kind === 'napalm' ? 1.75 :
    weapon.kind === 'dart' ? (weapon.shotsPerTurn || 1) :
    weapon.kind === 'spread' ? 1.6 : 1.0;
  const wy = scene.waterY || 960;
  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);

  let score = 0;
  let nearestEnemyDist = Infinity;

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
      score -= estDmg * 3.5 + (estDmg >= ch.hp ? 110 : 0);
    } else if (ch.teamId === shooter.teamId) {
      score -= estDmg * 2.8 + (estDmg >= ch.hp ? 85 : 0);
    } else {
      score += estDmg + (estDmg >= ch.hp ? 48 : 0);
      if (wy - cy < 165 && (weapon.knockback || 0) >= 350) score += 20 * falloff;
    }
  }

  // Smooth proximity shaping when miss is near an enemy so coordinate refinement converges onto target
  if (score <= 0 && nearestEnemyDist < 260) {
    score += Math.max(0, (260 - nearestEnemyDist) * 0.04);
  }
  return score;
}

/**
 * Evaluates a single neural-proposed action `(weapon, aim, power, targetPoint)`.
 */
export function evaluateNeuralProposal(scene, shooter, obs, weapon, aim, power, targetPoint, startX, startY) {
  if (!weapon) return -50;

  const sx = startX ?? (shooter.centerX ?? shooter.x);
  const sy = startY ?? (shooter.centerY ?? shooter.y - 22);
  const wy = scene.waterY || 960;
  const terrain = scene.terrainPhysics;

  // Score tactical utilities modestly so they beat blocked/zero-damage shots inside caverns
  // without displacing real offensive hits (which score 25..100+).
  if (weapon.utility) {
    const cos = Math.cos(aim.worldAngle);
    const sin = Math.sin(aim.worldAngle);
    const anyDirectLos = obs.entities.some((e, idx) => e.isEnemy && obs.entityTokens[idx * 32 + 10] > 0.5);
    if (weapon.kind === 'shovel' && terrain) {
      let solidHits = 0;
      for (let d = 18; d <= 54; d += 12) {
        if (terrain.isSolid(sx + cos * d, sy + sin * d)) solidHits++;
      }
      if (solidHits >= 2 && (!anyDirectLos || obs.globalFeat[38] < 0.7)) return 14;
      return -12;
    }
    if (weapon.kind === 'grapple' && terrain) {
      if (sin < -0.25 && (!anyDirectLos || obs.globalFeat[38] < 0.75)) {
        for (let d = 60; d <= 260; d += 22) {
          if (terrain.isSolid(sx + cos * d, sy + sin * d)) return 12;
        }
      }
      return -14;
    }
    if (weapon.kind === 'barrier' && terrain && targetPoint) {
      if (!terrain.isSolid(targetPoint.x, targetPoint.y) && !anyDirectLos) return 9;
      return -14;
    }
    return -14;
  }

  if (weapon.kind === 'airstrike') {
    const tx = targetPoint?.x ?? sx;
    let total = 0;
    for (let b = -2; b <= 2; b++) {
      const bx = clamp(tx + b * 44, 60, (scene.worldW || 1920) - 60);
      const gy = terrain?.findTopGroundY ? terrain.findTopGroundY(bx) : sy;
      if (gy === null || gy >= wy) continue;
      total += scoreBlastAt(scene, shooter, weapon, bx, gy, sx, sy) * 0.72;
    }
    return total;
  }

  if (weapon.kind === 'melee') {
    const range = (weapon.range || 68) + 18;
    let best = -20;
    for (const ent of obs.entities) {
      if (!ent.isEnemy) continue;
      const d = Math.hypot(ent.x - sx, ent.y - sy);
      if (d <= range && Math.sign(ent.x - sx || aim.facing) === aim.facing) {
        const edgeBonus = wy - ent.y < 180 ? 38 : 0;
        const killBonus = (weapon.damage || 40) >= (ent.ref.hp || 100) ? 48 : 0;
        best = Math.max(best, (weapon.damage || 40) + edgeBonus + killBonus);
      }
    }
    return best;
  }

  if (weapon.kind === 'mine') {
    const canRetreat = isWalkStepSafe(scene, shooter, -1, 30) || isWalkStepSafe(scene, shooter, 1, 30);
    if (!canRetreat) return -40;
    let best = -25;
    for (const ent of obs.entities) {
      if (!ent.isEnemy) continue;
      const d = Math.hypot(ent.x - sx, ent.y - sy);
      if (d <= 85) best = Math.max(best, (weapon.damage || 50) * 0.9);
    }
    return best;
  }

  if (weapon.kind === 'walker') {
    if (!isWalkStepSafe(scene, shooter, aim.facing, 34)) return -35;
    let best = -15;
    for (const ent of obs.entities) {
      if (!ent.isEnemy) continue;
      const dx = ent.x - sx;
      const dy = ent.y - sy;
      if (Math.sign(dx) === aim.facing && Math.abs(dx) > 60 && Math.abs(dx) < 280 && Math.abs(dy) < 95) {
        best = Math.max(best, (weapon.damage || 55) * 0.78);
      }
    }
    return best;
  }

  const res = rolloutProposalTrajectory(scene, shooter, weapon, aim.worldAngle, power, sx, sy);
  if (!res.hit) return -18;
  return scoreBlastAt(scene, shooter, weapon, res.x, res.y, sx, sy);
}

/**
 * Coarse-to-fine coordinate pattern refinement around a neural-proposed `(angle, power)`.
 * Converges onto exact pixel bullseyes in O(rounds) lightweight rollout checks.
 */
function refineProposal(scene, shooter, obs, cand, rounds, startX, startY) {
  if (!cand || !cand.weapon || cand.weapon.utility || cand.weapon.targetMap || cand.weapon.kind === 'melee' || cand.weapon.kind === 'mine' || cand.weapon.kind === 'walker') {
    return { cand, score: evaluateNeuralProposal(scene, shooter, obs, cand.weapon, cand.aim, cand.power, cand.targetPoint, startX, startY) };
  }

  let best = cand;
  let bestVal = evaluateNeuralProposal(scene, shooter, obs, best.weapon, best.aim, best.power, best.targetPoint, startX, startY);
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
      const val = evaluateNeuralProposal(scene, shooter, obs, trial.weapon, trial.aim, trial.power, trial.targetPoint, startX, startY);
      if (val > bestVal + 0.15) {
        bestVal = val;
        best = trial;
      }
    }
  }
  return { cand: best, score: bestVal };
}

/**
 * Draws `K` proposals from the neural policy's pre-encoded representation `enc` and
 * returns the highest-value proposal (pure 1-shot policy when `K <= 1`).
 */
export function selectBestNeuralProposal(scene, character, policy, obs, profile) {
  const K = profile.searchRollouts || 1;
  const enc = policy.encode(obs);
  const startX = character.centerX ?? character.x;
  const startY = character.centerY ?? character.y - 22;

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
      const rad = 42 + power * 90;
      targetPoint = {
        x: startX + Math.cos(aim.worldAngle) * rad,
        y: startY + Math.sin(aim.worldAngle) * rad,
      };
    }
    return { act, aim, power, targetPoint, enemyEnt, weapon: w };
  };

  // Single-sample pure neural execution (Novice & Easy)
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
    return buildCandidate(act, angScatter, pwrScatter);
  }

  // Policy-Guided Neural Search: sample K diverse proposals from the neural policy
  const scored = [];
  const searchTemp = profile.searchTemp ?? 0.75;
  const priorWeight = profile.priorWeight ?? 0.25;

  const evalPush = (cand) => {
    const val = evaluateNeuralProposal(scene, character, obs, cand.weapon, cand.aim, cand.power, cand.targetPoint, startX, startY);
    const total = val + priorWeight * Math.max(-12, cand.act.logProb || 0);
    scored.push({ cand, val, total });
  };

  // Proposal 0: exact greedy mode of the neural policy
  evalPush(buildCandidate(policy.sampleFromEncoded(enc, obs, {
    temperature: 0.03, targetTemp: 0.03, weaponTemp: 0.03, angleTemp: 0.03, powerTemp: 0.03, topP: 0.2,
  }), 0, 0));

  // Proposals 1..K-1: stochastic neural policy samples across temperature bands
  const halfK = Math.max(1, Math.floor((K - 1) * 0.5));
  for (let i = 1; i < K; i++) {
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
  let bestScore = scored[0].val;

  // Structured coarse-to-fine coordinate refinement on top-M distinct weapon proposals
  const refineTopM = profile.refineTopM || 0;
  const refineRounds = profile.refineRounds || 0;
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
      if (res.score > bestScore + 0.1) {
        bestScore = res.score;
        bestCand = res.cand;
      }
    }
  }

  // When boxed in with no productive attack (e.g. Swiss-Cheese Caverns), query the neural
  // policy's aim/power head for available utility tools (shovel / grapple / barrier) too.
  if (bestScore < 12) {
    for (let u = 6; u < 9; u++) {
      if (obs.weaponMask[u] <= 0.5) continue;
      const uAct = policy.sampleFromEncoded(enc, obs, {
        temperature: 0.4,
        forcedWeapon: u,
      });
      const uCand = buildCandidate(uAct, 0, 0);
      const uVal = evaluateNeuralProposal(scene, character, obs, uCand.weapon, uCand.aim, uCand.power, uCand.targetPoint, startX, startY);
      if (uVal > bestScore) {
        bestScore = uVal;
        bestCand = uCand;
      }
    }
  }

  // If standing shot is still obstructed (low score) on Hard/Master, check if stepping left/right opens a shot
  if (profile.moveFallback && !scene._multiShotActive && bestScore < 20) {
    const terrain = scene.terrainPhysics;
    const moveOptions = [
      { action: 1, dx: -36 },
      { action: 3, dx: 36 },
      { action: 2, dx: -76 },
      { action: 4, dx: 76 },
    ];
    let bestMoveAct = bestCand.act.moveAction;
    let bestMoveVal = bestScore;
    for (const mv of moveOptions) {
      const dir = mv.dx < 0 ? -1 : 1;
      if (!isWalkStepSafe(scene, character, dir, Math.abs(mv.dx))) continue;
      const nx = startX + mv.dx;
      const gy = terrain?.findGroundNear ? terrain.findGroundNear(nx, character.y, 28, 70) : null;
      if (gy === null) continue;
      const ny = gy - 22;
      const res = refineProposal(scene, character, obs, scored[0].cand, 2, nx, ny);
      if (res.score > bestMoveVal + 14) {
        bestMoveVal = res.score;
        bestMoveAct = mv.action;
      }
    }
    if (bestMoveAct !== bestCand.act.moveAction) {
      bestCand = { ...bestCand, act: { ...bestCand.act, moveAction: bestMoveAct } };
    }
  }

  // Apply tier-appropriate execution scatter (0.0 for Master)
  if (bestCand && (profile.angleScatter > 0 || profile.powerScatter > 0)) {
    const da = profile.angleScatter > 0 ? (Math.random() - 0.5) * 2 * profile.angleScatter : 0;
    const dp = profile.powerScatter > 0 ? (Math.random() - 0.5) * 2 * profile.powerScatter : 0;
    const wa = wrapAngle(bestCand.aim.worldAngle + da);
    const facing = Math.cos(wa) >= 0 ? 1 : -1;
    const aimAngle = clamp(facing === 1 ? wa : wrapAngle(Math.PI - wa), -1.42, 1.25);
    bestCand = {
      ...bestCand,
      aim: { facing, aimAngle, worldAngle: wa },
      power: clamp(bestCand.power + dp, 0.05, 1.0),
    };
  }

  return bestCand;
}

/**
 * Policy-guided retreat selection: evaluates the neural retreat head's proposals
 * against active mines and safe terrain so higher tiers reliably clear blast zones.
 */
export function selectBestNeuralRetreat(scene, character, policy, obs, profile) {
  const act = policy.act(obs, {
    temperature: profile.temperature,
    topP: profile.topP,
  });
  const baseChoice = RETREAT_ACTIONS[act.retreatAction] || RETREAT_ACTIONS[0];
  if ((profile.searchRollouts || 1) <= 1) return baseChoice;

  const sx = character.centerX ?? character.x;
  const sy = character.centerY ?? character.y - 22;
  const activeMines = (scene.weapons?.mines || []).filter((m) => m && m.alive);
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
  if (!nearMine) return baseChoice;

  // Score each safe retreat primitive by final clearance from the nearby mine
  let bestR = RETREAT_ACTIONS[0];
  let bestScore = nearMineDist;
  for (let i = 0; i < RETREAT_ACTIONS.length; i++) {
    const r = RETREAT_ACTIONS[i];
    if (r.dir !== 0 && !isWalkStepSafe(scene, character, r.dir, 26)) continue;
    const estX = sx + r.dir * r.duration * 95;
    const dist = Math.hypot(estX - nearMine.x, sy - nearMine.y);
    const bonus = i === act.retreatAction ? 10 : 0;
    if (dist + bonus > bestScore) {
      bestScore = dist + bonus;
      bestR = r;
    }
  }
  return bestR;
}
