'use strict';

/**
 * AI Ballistic Solver, Line-of-Sight Raycaster, & Blast Safety Scorer.
 *
 * Encapsulates projectile trajectory simulation, muzzle-clearance verification,
 * self/ally blast-radius avoidance penalties, direct-fire gravity compensation
 * (aimDy = dy - 0.5 * g * gravityFactor * t^2), and coarse-to-fine grid search
 * over launch angle and charge power.
 */

import {
  GRAVITY,
  WORLD_W,
  COMBAT_CONFIG,
  computeChargedWeaponSpeed,
  computeBoomerangAccel,
} from '../constants.js';
import { AI_PLANNER_CONFIG } from './aiConfig.js';

/**
 * Checks unobstructed line of sight between two world-space points using the
 * physics world terrain raycaster (falling back to 12px SDF marching if absent).
 *
 * @param {object} scene
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @returns {boolean}
 */
export function hasLineOfSightBetween(scene, x1, y1, x2, y2) {
  if (scene.physicsWorld) {
    const ray = scene.physicsWorld.raycastTerrain(x1, y1, x2, y2, 8);
    return !ray.hit;
  }
  const terrain = scene.terrainPhysics;
  if (!terrain) return true;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(dist / 12));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (terrain.isSolid(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return false;
  }
  return true;
}

/**
 * Simulates a single ballistic trajectory from `scrap` with muzzle clearance check.
 *
 * @param {object} ai - AIController context (`scene`, `profile`, `difficulty`).
 * @param {object} scrap
 * @param {object} weapon
 * @param {number} facing
 * @param {number} localAngle
 * @param {number} power
 * @param {number} wind
 * @param {object} target
 * @param {number} [dt=0.035]
 * @returns {object} Trajectory impact summary.
 */
export function simulateBallisticShot(ai, character, weapon, facing, localAngle, power, wind, target, dt = 0.035) {
  const worldAngle = facing === 1 ? localAngle : Math.PI - localAngle;
  const speed = computeChargedWeaponSpeed(weapon, power);
  const boomAccel =
    weapon.kind === 'boomerang' ? computeBoomerangAccel(worldAngle, facing, power) : 0;

  // Match WeaponSystem._resolveMuzzleSpawn: reject non-bouncing shots obstructed right at the barrel.
  const terrain = ai.scene.terrainPhysics;
  if (terrain && !weapon.bounces) {
    const cos = Math.cos(worldAngle);
    const sin = Math.sin(worldAngle);
    for (let r = 8; r <= 24; r += 8) {
      if (terrain.isSolid(character.centerX + cos * r, character.centerY + sin * r)) {
        return {
          x: character.centerX + cos * r,
          y: character.centerY + sin * r,
          vx: 0,
          vy: 0,
          minDist: 9999,
          endDist: 9999,
          hitTerrain: true,
          hitWater: false,
          directHit: false,
          earlyBlocked: true,
        };
      }
    }
  }

  return ai.scene.physicsWorld.simulateTrajectory({
    x: character.centerX + Math.cos(worldAngle) * 24,
    y: character.centerY + Math.sin(worldAngle) * 24,
    vx: Math.cos(worldAngle) * speed,
    vy: Math.sin(worldAngle) * speed,
    windFactor: weapon.windFactor ?? 0,
    gravityFactor: weapon.gravityFactor ?? 1,
    wind,
    accelX: boomAccel,
    bounces: !!weapon.bounces,
    restitution: weapon.restitution ?? 0.55,
    fuse: weapon.fuse,
    maxTime: weapon.fuse ? weapon.fuse : 4.8,
    dt,
    targetX: target.centerX,
    targetY: target.centerY,
  });
}

/**
 * Scores a simulated impact point (lower is better): rewards target & secondary-enemy
 * hits while heavily penalizing self-splash and friendly-fire overlap.
 */
export function scoreBallisticTrajectory(ai, character, weapon, hit, target) {
  if (hit.earlyBlocked) return 9999;

  const prof = ai.profile;
  const targetDist = hit.impactDist ?? hit.minDist;
  let score = targetDist;
  const dangerR = (weapon.blastRadius || 48) + COMBAT_CONFIG.BLAST_CHARACTER_RADIUS_PAD_PX + 12;

  const selfDist = Math.hypot(hit.x - character.centerX, hit.y - character.centerY);
  if (selfDist < dangerR) {
    const overlap = dangerR - selfDist;
    score += (AI_PLANNER_CONFIG.SELF_BLAST_PENALTY_BASE + overlap * 32) * prof.selfSafetyWeight;
  }

  const characters = ai.scene.characters || [];
  for (let i = 0; i < characters.length; i++) {
    const ally = characters[i];
    if (!ally.alive || ally === character || ally.teamId !== character.teamId) continue;
    const allyDist = Math.hypot(hit.x - ally.centerX, hit.y - ally.centerY);
    if (allyDist < dangerR) {
      score += (AI_PLANNER_CONFIG.ALLY_BLAST_PENALTY_BASE + (dangerR - allyDist) * 18) * prof.allySafetyWeight;
    }
  }

  if (targetDist < (weapon.blastRadius || 46) && selfDist >= dangerR) {
    score -= 35;
  }
  for (let i = 0; i < characters.length; i++) {
    const other = characters[i];
    if (!other.alive || other === target || other.teamId === character.teamId) continue;
    const d = Math.hypot(hit.x - other.centerX, hit.y - other.centerY);
    if (d < (weapon.blastRadius || 46) + 16) {
      score -= 45;
    }
  }

  return score;
}

/**
 * Solves aim angle, facing, and launch power for a specific weapon against `target`.
 * Uses analytic ballistic lead for direct-fire weapons (`dart`, `spread`) and coarse-to-fine
 * trajectory grid search for curved/wind/bouncing/boomerang weapons.
 */
export function solveWeaponAim(ai, character, weaponIdx, target, forcedFacing = null, coarseOnly = false) {
  const prof = ai.profile;
  const weapon = character.weapons[weaponIdx];
  const dx = target.centerX - character.centerX;
  const dy = target.centerY - character.centerY;
  const facing = forcedFacing !== null ? forcedFacing : dx >= 0 ? 1 : -1;

  const W = ai.scene.worldW || WORLD_W;
  const grav = ai.scene.gravity ?? GRAVITY;
  if (weapon.kind === 'airstrike') {
    const fuzz = coarseOnly ? 0 : (Math.random() - 0.5) * prof.airstrikeFuzz;
    return {
      weaponIdx,
      target,
      facing,
      aimAngle: -0.45,
      power: 1,
      score: 0,
      targetPoint: {
        x: Math.max(140, Math.min(W - 140, target.x + fuzz)),
        y: target.y,
      },
    };
  }

  if (weapon.kind === 'melee' || weapon.kind === 'mine' || weapon.kind === 'walker') {
    return { weaponIdx, target, facing, aimAngle: -0.28, power: 1, score: 0 };
  }

  if (weapon.kind === 'dart' || weapon.kind === 'spread') {
    // Analytic gravity drop compensation: aim higher by 0.5 * g * gFactor * tFlight^2
    // (for zero-gravity Slingshot, aimDy == dy for a pure straight-line vector).
    const dist = Math.hypot(dx, dy);
    const tFlight = dist / weapon.maxSpeed;
    const aimDy = dy - 0.5 * grav * (weapon.gravityFactor ?? 0) * tFlight * tFlight;
    const localAngle = Math.atan2(aimDy, Math.abs(dx));
    const fuzz = coarseOnly ? 0 : (Math.random() - 0.5) * prof.dartJitter;
    return {
      weaponIdx,
      target,
      facing,
      aimAngle: Math.max(-1.42, Math.min(1.25, localAngle + fuzz)),
      power: 1,
      score: 0,
    };
  }

  const perceivedWind = ai.scene.wind * prof.windReadFactor;
  let bestAngle = -0.65;
  let bestPower = 0.52;
  let bestScore = Infinity;
  let bestHit = null;

  const angles =
    ai.difficulty === 'easy'
      ? [-1.2, -0.82, -0.46, -0.14]
      : coarseOnly
        ? [-1.32, -1.02, -0.72, -0.42, -0.12]
        : [-1.35, -1.12, -0.88, -0.64, -0.4, -0.16, 0.04];
  const powers =
    ai.difficulty === 'easy'
      ? [0.22, 0.45, 0.72, 0.92]
      : coarseOnly
        ? [0.18, 0.36, 0.56, 0.76, 0.94]
        : [0.14, 0.28, 0.44, 0.62, 0.78, 0.94];
  const simDt = coarseOnly ? 0.055 : 0.04;

  for (const ang of angles) {
    for (const pwr of powers) {
      const hit = ai._simulateShot(character, weapon, facing, ang, pwr, perceivedWind, target, simDt);
      const sc = ai._scoreTrajectory(character, weapon, hit, target);
      if (sc < bestScore) {
        bestScore = sc;
        bestAngle = ang;
        bestPower = pwr;
        bestHit = hit;
      }
    }
  }

  if (!coarseOnly && prof.refineSearch) {
    const stepA = prof.deepRefine ? 0.04 : 0.06;
    const stepP = prof.deepRefine ? 0.035 : 0.05;
    for (let da = -0.1; da <= 0.1; da += stepA) {
      for (let dp = -0.08; dp <= 0.08; dp += stepP) {
        const ang = Math.max(-1.42, Math.min(1.2, bestAngle + da));
        const pwr = Math.max(0.08, Math.min(1.0, bestPower + dp));
        const hit = ai._simulateShot(character, weapon, facing, ang, pwr, perceivedWind, target, 0.035);
        const sc = ai._scoreTrajectory(character, weapon, hit, target);
        if (sc < bestScore) {
          bestScore = sc;
          bestAngle = ang;
          bestPower = pwr;
          bestHit = hit;
        }
      }
    }
  }

  const angleJitter = coarseOnly ? 0 : (Math.random() - 0.5) * prof.angleJitter;
  const powerJitter = coarseOnly ? 0 : (Math.random() - 0.5) * prof.powerJitter;

  return {
    weaponIdx,
    target,
    facing,
    aimAngle: Math.max(-1.42, Math.min(1.2, bestAngle + angleJitter)),
    power: Math.max(0.08, Math.min(0.98, bestPower + powerJitter)),
    score: bestScore,
    impactDist: bestHit ? (bestHit.impactDist ?? bestHit.minDist) : 999,
    hitX: bestHit ? bestHit.x : undefined,
    hitY: bestHit ? bestHit.y : undefined,
  };
}

/**
 * Solves `primaryIdx` and, if obstructed/self-blasting (e.g. inside a cave),
 * automatically tests safer bouncing Grenade / opposite-facing Rocket fallbacks.
 */
export function solveBestSafeShot(ai, character, primaryIdx, target) {
  const primary = ai._solveForWeapon(character, primaryIdx, target);
  const primaryWeapon = character.weapons[primaryIdx];
  const isBallistic =
    primaryWeapon &&
    !primaryWeapon.instantFire &&
    !primaryWeapon.targetMap &&
    primaryWeapon.kind !== 'melee' &&
    primaryWeapon.kind !== 'mine' &&
    primaryWeapon.kind !== 'walker';

  if (!isBallistic || (primary.score ?? 0) < AI_PLANNER_CONFIG.UNSAFE_SHOT_THRESHOLD) {
    return primary;
  }

  let best = primary;
  const fallbackIndices = [1, 0];
  for (let i = 0; i < fallbackIndices.length; i++) {
    const idx = fallbackIndices[i];
    if (idx === primaryIdx) continue;
    const w = character.weapons[idx];
    if (!w || w.ammo <= 0 || w.utility) continue;
    const cand = ai._solveForWeapon(character, idx, target);
    if ((cand.score ?? Infinity) < (best.score ?? Infinity) - 120) {
      best = cand;
    }
  }

  if ((best.score ?? 0) >= AI_PLANNER_CONFIG.UNSAFE_SHOT_THRESHOLD) {
    const altFacing = -(best.facing || 1);
    for (const idx of [1, 0]) {
      const w = character.weapons[idx];
      if (!w || w.ammo <= 0 || w.utility) continue;
      const cand = ai._solveForWeapon(character, idx, target, altFacing);
      if ((cand.score ?? Infinity) < (best.score ?? Infinity) - 250) {
        best = cand;
      }
    }
  }
  return best;
}
