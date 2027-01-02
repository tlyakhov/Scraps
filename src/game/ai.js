'use strict';

/**
 * Real-Time Capture the Flag Per-Scrap AI (`RealTimeScrapAI`) & Squad AI Manager (`TeamAIManager`).
 *
 * Every non-player-controlled Scrap runs its own lightweight real-time AI controller
 * executing its assigned CTF strategy (`go_for_flag`, `defend_flag`, `kill_nearby`,
 * `escort_carrier`, `intercept_carrier`, `demolish_fortify`).
 *
 * Fully-CPU teams also run a `TeamLeaderAI` that dynamically assigns strategies across
 * the team using the exact same `character.aiStrategy` interface as a human player.
 *
 * Zero turn-based retreat behaviors remain. Supports 5 calibrated CPU difficulty tiers
 * (`novice`, `easy`, `medium`, `hard`, `master`).
 */

import { GRAVITY, CTF_CONFIG, TURN_CONFIG, invertChargeRangeRatio } from './constants.js';
import {
  NEURAL_AI_SPEC,
  AI_DIFFICULTY_ORDER,
  AI_DIFFICULTY_PROFILES,
  wrapAngle,
} from './ai/neuralConfig.js';
import { isWalkStepSafe, rayClear } from './ai/stateEncoder.js';
import { rolloutShotPhysics } from './ai/policySearch.js';
import {
  getLoadedPolicy,
  loadPolicyWeights,
  setLoadedPolicyFromBuffer,
} from './ai/neuralInference.js';
import { AI_STRATEGY, normalizeAiStrategy } from './ai/ctfStrategies.js';
import { TeamLeaderAI } from './ai/leaderAI.js';
import { FLAG_STATE } from '../sim/FlagSystem.js';
import { SIM_EVENTS } from '../ecs/eventBus.js';

export {
  NEURAL_AI_SPEC,
  AI_DIFFICULTY_ORDER,
  AI_DIFFICULTY_PROFILES,
  AI_STRATEGY,
  TeamLeaderAI,
  loadPolicyWeights,
  getLoadedPolicy,
  setLoadedPolicyFromBuffer,
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Solves an accurate ballistic shot `(weaponIdx, facing, aimAngle, worldAngle, power, targetPoint)`
 * against `targetChar` in real time using fast analytic aiming + physics forward rollouts.
 */
function solveRealTimeShot(scene, shooter, targetChar, profile) {
  const sx = shooter.centerX ?? shooter.x;
  const sy = shooter.centerY ?? (shooter.y - 22);
  const tx = targetChar.centerX ?? targetChar.x;
  const ty = targetChar.centerY ?? (targetChar.y - 22);
  const dx = tx - sx;
  const dy = ty - sy;
  const dist = Math.hypot(dx, dy);
  const g = scene.gravity || GRAVITY;
  const wind = scene.wind || 0;
  const weapons = shooter.weapons || [];
  const tier = profile.tier || 3;

  // 1. Point-blank melee if available & in range
  if (dist < 66) {
    const meleeIdx = weapons.findIndex((w) => w.kind === 'melee' && w.ammo > 0);
    if (meleeIdx >= 0) {
      const facing = dx >= 0 ? 1 : -1;
      return { weaponIdx: meleeIdx, facing, aimAngle: -0.15, worldAngle: facing === 1 ? -0.15 : Math.PI + 0.15, power: 1.0, targetPoint: null, score: 120 };
    }
  }

  // 2. Direct-line instant weapons (Slingshot / Sniper x2 / Spread) when LOS is clear
  const hasLos = rayClear(scene, sx, sy, tx, ty, 16);
  const candidates = [];

  if (hasLos && dist > 62) {
    const dartIdx = weapons.findIndex((w) => w.kind === 'dart' && w.ammo > 0 && w.id !== 'slingshot');
    const slingIdx = weapons.findIndex((w) => w.id === 'slingshot' && w.ammo > 0);
    const spreadIdx = dist < 440 ? weapons.findIndex((w) => w.kind === 'spread' && w.ammo > 0) : -1;
    const directAngle = Math.atan2(dy, dx);
    const facing = Math.cos(directAngle) >= 0 ? 1 : -1;
    const aimAngle = clamp(facing === 1 ? directAngle : wrapAngle(Math.PI - directAngle), -1.42, 1.25);

    for (const idx of [dartIdx, spreadIdx, slingIdx]) {
      if (idx < 0) continue;
      const w = weapons[idx];
      // Verify direct trajectory doesn't clip an ally
      const hit = rolloutShotPhysics(scene, shooter, w, directAngle, 1.0, sx, sy);
      const err = Math.hypot(hit.x - tx, hit.y - ty);
      if (err < 52) {
        candidates.push({
          weaponIdx: idx,
          facing,
          aimAngle,
          worldAngle: directAngle,
          power: 1.0,
          targetPoint: null,
          score: (w.damage || 28) * (w.shotsPerTurn || 1) * 1.4 - err,
        });
      }
    }
  }

  // 3. Airstrike when enemy is exposed to open sky at long range
  if (dist > 340 && tier >= 3) {
    const airIdx = weapons.findIndex((w) => w.kind === 'airstrike' && w.ammo > 0);
    if (airIdx >= 0) {
      const topY = scene.terrainPhysics?.findTopGroundY?.(tx);
      const exposedSky = topY === null || Math.abs(topY - (targetChar.y ?? ty)) < 45;
      const allyNear = (scene.characters || []).some(
        (c) => c && c.alive && c.teamId === shooter.teamId && Math.abs(c.x - tx) < 150
      );
      if (exposedSky && !allyNear) {
        const fuzz = profile.airstrikeFuzz > 0 ? (Math.random() - 0.5) * 2 * profile.airstrikeFuzz : 0;
        candidates.push({
          weaponIdx: airIdx,
          facing: dx >= 0 ? 1 : -1,
          aimAngle: -0.3,
          worldAngle: dx >= 0 ? -0.3 : Math.PI + 0.3,
          power: 1.0,
          targetPoint: { x: clamp(tx + fuzz, 80, (scene.worldW || 5760) - 80), y: ty },
          score: 86,
        });
      }
    }
  }

  // 4. Ballistic artillery weapons (Rocket, Grenade, Clusters, Mortars, Geysers, Napalm, Boomerang)
  const ballisticIndices = [];
  for (let i = 0; i < weapons.length; i++) {
    const w = weapons[i];
    if (!w || w.ammo <= 0 || w.utility || w.instantFire || w.targetMap) continue;
    if (w.kind === 'mine' || w.kind === 'walker' || w.kind === 'melee') continue;
    if (w.kind === 'boomerang' && dist > 620) continue;
    ballisticIndices.push(i);
  }
  // Sample top 2-3 ballistic options (always include rocket + grenade + 1 signature)
  const tryIndices = [];
  if (ballisticIndices.includes(0)) tryIndices.push(0);
  if (ballisticIndices.includes(1) && dist < 1100) tryIndices.push(1);
  const sig = ballisticIndices.find((idx) => idx >= 3 && idx < 6);
  if (sig !== undefined) tryIndices.push(sig);

  const facing = dx >= 0 ? 1 : -1;
  const horizDist = Math.max(24, Math.abs(dx));
  // Try low-arc and high-lob elevations so AI shoots cleanly over ridges
  const testElevs = hasLos ? [0.42, 0.78] : [0.82, 1.12];

  for (const wIdx of tryIndices) {
    const w = weapons[wIdx];
    const gEff = g * (w.gravityFactor ?? 1.0);
    const maxSpd = w.maxSpeed || 1320;
    const minSpd = w.minSpeed || 16;

    for (const elev of testElevs) {
      const cosE = Math.cos(elev);
      const sinE = Math.sin(elev);
      // Analytic flat-plus-height launch speed estimate:
      //   y(t) = -v sin(e) t + 0.5 g t^2 = dy, x(t) = v cos(e) t = horizDist
      const denom = 2 * cosE * cosE * (horizDist * Math.tan(elev) + dy);
      if (denom <= 10) continue;
      let vEst = Math.sqrt(Math.max(100, (gEff * horizDist * horizDist) / denom));
      // First-order wind compensation along horizontal flight
      const flightT = horizDist / Math.max(80, vEst * cosE);
      const windDrift = 0.5 * wind * (w.windFactor ?? 0) * flightT * flightT * facing;
      vEst = clamp(vEst - windDrift / Math.max(0.25, flightT * cosE) * 0.65, minSpd, maxSpd);

      const rangeNorm = clamp((vEst * vEst - minSpd * minSpd) / Math.max(1, maxSpd * maxSpd - minSpd * minSpd), 0, 1);
      let pEst = clamp(invertChargeRangeRatio(rangeNorm), 0.08, 1.0);
      const localAim = -elev;
      const worldAngle = facing === 1 ? localAim : wrapAngle(Math.PI - localAim);

      // 1-2 quick physics rollout refinements on Medium/Hard/Master
      let bestP = pEst;
      let bestHit = rolloutShotPhysics(scene, shooter, w, worldAngle, bestP, sx, sy);
      let bestErr = Math.hypot(bestHit.x - tx, bestHit.y - ty);

      if (tier >= 3 && bestErr > 28) {
        const deltaP = bestHit.x * facing < tx * facing ? 0.06 : -0.06;
        const p2 = clamp(bestP + deltaP, 0.08, 1.0);
        const h2 = rolloutShotPhysics(scene, shooter, w, worldAngle, p2, sx, sy);
        const e2 = Math.hypot(h2.x - tx, h2.y - ty);
        if (e2 < bestErr) {
          bestP = p2;
          bestHit = h2;
          bestErr = e2;
        }
      }

      const blastR = (w.blastRadius || 68) + 22;
      // Avoid self-splash or hitting teammates
      const selfDist = Math.hypot(bestHit.x - sx, bestHit.y - sy);
      if (selfDist < blastR * 0.85) continue;
      const friendlyHit = (scene.characters || []).some(
        (c) => c && c.alive && c.teamId === shooter.teamId && c !== shooter && Math.hypot(bestHit.x - c.x, bestHit.y - (c.centerY ?? c.y - 22)) < blastR * 0.85
      );
      if (friendlyHit) continue;

      if (bestErr < blastR * 1.45) {
        const sc = (w.damage || 45) * (1 - bestErr / (blastR * 1.6)) + (w.shared ? 4 : 10);
        candidates.push({
          weaponIdx: wIdx,
          facing,
          aimAngle: localAim,
          worldAngle,
          power: bestP,
          targetPoint: null,
          score: sc,
        });
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  const chosen = candidates[0];

  // Apply difficulty-calibrated aim & power scatter
  const da = profile.angleScatter > 0 ? (Math.random() - 0.5) * 1.6 * profile.angleScatter : 0;
  const dp = profile.powerScatter > 0 ? (Math.random() - 0.5) * 1.4 * profile.powerScatter : 0;
  const wa = wrapAngle(chosen.worldAngle + da);
  const outFacing = Math.cos(wa) >= 0 ? 1 : -1;
  const outAim = clamp(outFacing === 1 ? wa : wrapAngle(Math.PI - wa), -1.42, 1.25);

  return {
    ...chosen,
    facing: outFacing,
    aimAngle: outAim,
    worldAngle: wa,
    power: clamp(chosen.power + dp, 0.08, 1.0),
  };
}

/**
 * Lightweight real-time AI controller driving a single Scrap according to its
 * assigned `character.aiStrategy` directive.
 */
export class RealTimeScrapAI {
  constructor(scene, character, difficulty = 'medium') {
    this.scene = scene;
    this.character = character;
    this.setDifficulty(difficulty);
    this.decisionTimer = Math.random() * CTF_CONFIG.AI_DECISION_INTERVAL_SEC;
    this.jumpCooldown = 0;
    this.stuckTimer = 0;
    this.lastProgressX = character?.x ?? 0;
    this.moveDir = 0;
    this.goalX = character?.x ?? 0;
    this.goalY = character?.y ?? 0;
    this.shotPlan = null; // { weaponIdx, facing, aimAngle, power, targetPoint }
    this.aimHoldTimer = 0;
    this.utilityPlan = null; // { weaponIdx, facing, aimAngle, power, targetPoint }
  }

  setDifficulty(difficulty) {
    this.difficulty = AI_DIFFICULTY_PROFILES[difficulty] ? difficulty : 'medium';
    this.profile = AI_DIFFICULTY_PROFILES[this.difficulty];
  }

  cancelCharge() {
    if (this.character) {
      this.character.isCharging = false;
      this.character.chargeRatio = 0;
    }
    this.shotPlan = null;
    this.utilityPlan = null;
  }

  update(dt) {
    const s = this.character;
    const sc = this.scene;
    if (!s || !s.alive) return;
    if (s.isRagdoll || s.isTumbling || s.isKnocked || s.isGrappling) {
      if (s.isCharging) {
        s.isCharging = false;
        s.chargeRatio = 0;
      }
      return;
    }

    const terrain = sc.terrainPhysics;
    if (!terrain) return;

    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    this.decisionTimer -= dt;

    // 1. If currently executing a queued aim/charge shot or utility action, finish smoothly!
    const activeAction = this.utilityPlan || this.shotPlan;
    if (activeAction) {
      if (!s.canFireNow()) {
        this.cancelCharge();
        return;
      }
      this._stepAimAndFire(dt, activeAction);
      return;
    }

    // 2. Periodic tactical decision update (staggered across Scraps for steady 60 FPS!)
    if (this.decisionTimer <= 0) {
      const tier = this.profile.tier || 3;
      this.decisionTimer =
        CTF_CONFIG.AI_DECISION_INTERVAL_SEC * (tier >= 4 ? 0.85 : tier <= 2 ? 1.35 : 1.0);
      this._evaluateGoalAndCombat();
    }

    // 3. Continuous real-time locomotion toward (this.goalX, this.goalY)
    this._stepLocomotion(dt, terrain);
  }

  /**
   * Resolves navigation goal `(goalX, goalY)` and checks for combat / utility opportunities
   * based on `this.character.aiStrategy`.
   */
  _evaluateGoalAndCombat() {
    const s = this.character;
    const sc = this.scene;
    const strategy = normalizeAiStrategy(s.aiStrategy);
    const flagSys = sc.flagSystem;
    const ownFlag = flagSys?.getFlag(s.teamId) || null;
    const enemyFlags = (flagSys?.flags || []).filter((f) => f.teamId !== s.teamId);
    const aliveChars = (sc.characters || []).filter((c) => c && c.alive);
    const enemies = aliveChars.filter((c) => c.teamId !== s.teamId);
    const allies = aliveChars.filter((c) => c.teamId === s.teamId && c !== s);

    const nearestEnemy = enemies.length > 0
      ? enemies.reduce((a, b) =>
          Math.hypot(a.x - s.x, a.y - s.y) < Math.hypot(b.x - s.x, b.y - s.y) ? a : b
        )
      : null;

    const enemyCarrier = ownFlag && ownFlag.state === FLAG_STATE.CARRIED ? ownFlag.carrier : null;
    const alliedCarrier = allies.find((a) => Boolean(a.carryingFlag)) || null;

    // Pick navigation target & combat priority target by strategy
    let targetGoalX = s.x;
    let targetGoalY = s.y;
    let combatTarget = nearestEnemy;
    let engageDist = 850;
    let preferDefendUtilities = false;

    if (s.carryingFlag && ownFlag) {
      // Carrying an enemy flag! Rush straight back to own base stand!
      if (!flagSys.classicReturnRule || ownFlag.state === FLAG_STATE.AT_BASE) {
        targetGoalX = ownFlag.baseX;
        targetGoalY = ownFlag.baseY;
        engageDist = 360; // Only stop to shoot immediate blockers!
      } else {
        // Own flag is away: hold near home base or help intercept enemy carrier!
        targetGoalX = ownFlag.baseX;
        targetGoalY = ownFlag.baseY;
        combatTarget = enemyCarrier || nearestEnemy;
        engageDist = 780;
      }
    } else {
      switch (strategy) {
        case AI_STRATEGY.GO_FOR_FLAG: {
          // Pick closest enemy flag (not already carried by an ally)
          const avail = enemyFlags.filter((f) => f.state !== FLAG_STATE.CARRIED);
          const ef = avail.length > 0
            ? avail.reduce((a, b) => Math.hypot(a.x - s.x, a.y - s.y) < Math.hypot(b.x - s.x, b.y - s.y) ? a : b)
            : enemyFlags[0];
          if (ef) {
            targetGoalX = ef.x;
            targetGoalY = ef.y;
            engageDist = 920;
          } else if (nearestEnemy) {
            targetGoalX = nearestEnemy.x;
            targetGoalY = nearestEnemy.y;
            engageDist = 980;
          }
          break;
        }

        case AI_STRATEGY.DEFEND_FLAG: {
          preferDefendUtilities = true;
          if (ownFlag) {
            // Patrol slightly in front of home flag toward map center
            const inward = ownFlag.baseX < (sc.worldW || 5760) * 0.5 ? 1 : -1;
            targetGoalX = ownFlag.baseX + inward * 95;
            targetGoalY = ownFlag.baseY;
            // Prioritize enemies closest to our flag!
            if (enemies.length > 0) {
              combatTarget = enemies.reduce((a, b) =>
                Math.hypot(a.x - ownFlag.baseX, a.y - ownFlag.baseY) <
                Math.hypot(b.x - ownFlag.baseX, b.y - ownFlag.baseY)
                  ? a
                  : b
              );
            }
            if (ownFlag.state === FLAG_STATE.DROPPED) {
              targetGoalX = ownFlag.x;
              targetGoalY = ownFlag.y;
            }
            engageDist = 1150;
          }
          break;
        }

        case AI_STRATEGY.KILL_NEARBY: {
          if (enemies.length > 0) {
            // Prefer low-HP finishable enemies within reasonable distance
            combatTarget = enemies.reduce((best, e) => {
              const scoreE = Math.hypot(e.x - s.x, e.y - s.y) + e.hp * 2.5;
              const scoreB = Math.hypot(best.x - s.x, best.y - s.y) + best.hp * 2.5;
              return scoreE < scoreB ? e : best;
            });
            targetGoalX = combatTarget.x;
            targetGoalY = combatTarget.y;
            engageDist = 1180;
          }
          break;
        }

        case AI_STRATEGY.ESCORT_CARRIER: {
          const vip =
            alliedCarrier ||
            allies.find((a) => !a.isAI) ||
            allies[0];
          if (vip) {
            const leadDir = vip.facing || 1;
            targetGoalX = clamp(vip.x + leadDir * 68, 80, (sc.worldW || 5760) - 80);
            targetGoalY = vip.y;
            if (enemies.length > 0) {
              combatTarget = enemies.reduce((a, b) =>
                Math.hypot(a.x - vip.x, a.y - vip.y) < Math.hypot(b.x - vip.x, b.y - vip.y) ? a : b
              );
            }
            engageDist = 920;
          } else if (nearestEnemy) {
            targetGoalX = nearestEnemy.x;
            targetGoalY = nearestEnemy.y;
            engageDist = 950;
          }
          break;
        }

        case AI_STRATEGY.INTERCEPT_CARRIER: {
          if (ownFlag && ownFlag.state === FLAG_STATE.DROPPED) {
            targetGoalX = ownFlag.x;
            targetGoalY = ownFlag.y;
            engageDist = 520;
          } else if (enemyCarrier && enemyCarrier.alive) {
            targetGoalX = enemyCarrier.x;
            targetGoalY = enemyCarrier.y;
            combatTarget = enemyCarrier;
            engageDist = 1150;
          } else if (ownFlag) {
            targetGoalX = ownFlag.baseX;
            targetGoalY = ownFlag.baseY;
            engageDist = 950;
          }
          break;
        }

        case AI_STRATEGY.DEMOLISH_FORTIFY: {
          preferDefendUtilities = true;
          const midX = (sc.worldW || 5760) * 0.5;
          if (ownFlag) {
            const inward = ownFlag.baseX < midX ? 1 : -1;
            targetGoalX = ownFlag.baseX + inward * 420;
            targetGoalY = ownFlag.baseY;
          } else if (nearestEnemy) {
            targetGoalX = nearestEnemy.x;
            targetGoalY = nearestEnemy.y;
          }
          engageDist = 1100;
          break;
        }
      }
    }

    this.goalX = clamp(targetGoalX, 80, (sc.worldW || 5760) - 80);
    this.goalY = targetGoalY;
    const dxGoal = this.goalX - s.x;
    this.moveDir = Math.abs(dxGoal) > 26 ? Math.sign(dxGoal) : 0;

    if (!s.canFireNow()) return;

    // 2a. Defensive mine / barrier utility when defending or fortifying near home flag
    if (preferDefendUtilities && ownFlag && Math.abs(s.x - ownFlag.baseX) < 520) {
      const enemyNearBase = combatTarget && Math.hypot(combatTarget.x - ownFlag.baseX, combatTarget.y - ownFlag.baseY) < 900;
      const mineIdx = s.weapons.findIndex((w) => w.kind === 'mine' && w.ammo > 0);
      const existingMineNear = (sc.weapons?.mines || []).some(
        (m) => m.alive && Math.hypot(m.x - s.x, m.y - s.y) < 110
      );
      if (mineIdx >= 0 && !existingMineNear && Math.random() < 0.28) {
        const inward = ownFlag.baseX < (sc.worldW || 5760) * 0.5 ? 1 : -1;
        this.utilityPlan = { weaponIdx: mineIdx, facing: inward, aimAngle: -0.2, power: 1.0, targetPoint: null };
        return;
      }
      const barrierIdx = s.weapons.findIndex((w) => w.kind === 'barrier' && w.ammo > 0);
      if (barrierIdx >= 0 && enemyNearBase && Math.random() < 0.22) {
        const inward = ownFlag.baseX < (sc.worldW || 5760) * 0.5 ? 1 : -1;
        const bx = s.x + inward * 68;
        const by = s.centerY - 6;
        const w = s.weapons[barrierIdx];
        if (sc.weapons?.canPlaceBarrier?.(s, w, bx, by, Math.PI * 0.45)) {
          this.utilityPlan = {
            weaponIdx: barrierIdx,
            facing: inward,
            aimAngle: Math.PI * 0.45,
            power: 1.0,
            targetPoint: { x: bx, y: by },
          };
          return;
        }
      }
    }

    // 2b. Combat firing check against priority enemy target
    if (combatTarget && combatTarget.alive) {
      const distToEnemy = Math.hypot(combatTarget.x - s.x, combatTarget.y - s.y);
      // Shoot when within engagement range (or stop briefly on the run when carrying flag if enemy is close)
      if (distToEnemy <= engageDist) {
        const plan = solveRealTimeShot(sc, s, combatTarget, this.profile);
        if (plan) {
          this.shotPlan = plan;
          this.aimHoldTimer = this.profile.tier >= 4 ? 0.08 : this.profile.tier === 3 ? 0.16 : 0.26;
          return;
        }
      }
    }
  }

  /**
   * Walks toward `goalX`, jumping gaps, climbing ledges, and deploying Grappling Hook or
   * Shovel automatically when terrain blocks the path to the flag!
   */
  _stepLocomotion(dt, terrain) {
    const s = this.character;
    const sc = this.scene;
    if (this.moveDir === 0) return;

    // Track forward progress to detect steep cliffs / walls / chasms
    if (Math.abs(s.x - this.lastProgressX) > 22) {
      this.lastProgressX = s.x;
      this.stuckTimer = 0;
    } else {
      this.stuckTimer += dt;
    }

    if (!s.grounded) return;

    const dir = this.moveDir;
    const stepSafe = isWalkStepSafe(sc, s, dir, 28);

    if (!stepSafe) {
      // Water gap or steep cliff drop ahead! Check if a forward jump clears the chasm
      if (
        this.jumpCooldown <= 0 &&
        (isWalkStepSafe(sc, s, dir, 95) || isWalkStepSafe(sc, s, dir, 145))
      ) {
        s.facing = dir;
        s.jump(false);
        this.jumpCooldown = 0.7;
        return;
      }
      // Try grappling hook across wide chasm!
      if (this._tryNavGrapple(dir, terrain)) return;
      // Otherwise stop safely at edge instead of walking into water
      return;
    }

    const moved = s.walk(dir, dt, terrain);
    if (!moved) {
      // Hit a vertical wall or high step
      if (this.jumpCooldown <= 0) {
        // Check if jumping forward lands safely
        if (isWalkStepSafe(sc, s, dir, 56)) {
          s.facing = dir;
          s.jump(false);
          this.jumpCooldown = 0.65;
          return;
        }
        // Try backflip up an overhang if stuck
        if (this.stuckTimer > 0.75) {
          s.facing = -dir;
          s.jump(true);
          this.jumpCooldown = 0.9;
          return;
        }
      }
    }

    // If stuck against a tall cliff or wall for > 1.2s, deploy Grapple or Shovel!
    if (this.stuckTimer > 1.2 && s.canFireNow()) {
      if (this._tryNavGrapple(dir, terrain) || this._tryNavShovel(dir)) {
        this.stuckTimer = 0;
      }
    }
  }

  _tryNavGrapple(dir, terrain) {
    const s = this.character;
    const grappleIdx = s.weapons.findIndex((w) => w.kind === 'grapple' && w.ammo > 0);
    if (grappleIdx < 0 || !s.canFireNow()) return false;
    // Raycast upward-forward to see if there's solid cliff/island to grapple onto
    const sx = s.centerX;
    const sy = s.centerY;
    for (const elev of [-0.62, -0.95, -0.35]) {
      const wa = dir === 1 ? elev : wrapAngle(Math.PI - elev);
      const hit = this.scene.physicsWorld?.raycastTerrain?.(
        sx,
        sy,
        sx + Math.cos(wa) * 560,
        sy + Math.sin(wa) * 560,
        10
      );
      if (hit && hit.hit) {
        const d = Math.hypot(hit.x - sx, hit.y - sy);
        if (d > 90 && d < 580 && hit.y < (this.scene.waterY || 1212) - 55) {
          this.utilityPlan = {
            weaponIdx: grappleIdx,
            facing: dir,
            aimAngle: elev,
            power: clamp(d / 520, 0.35, 0.95),
            targetPoint: null,
          };
          return true;
        }
      }
    }
    return false;
  }

  _tryNavShovel(dir) {
    const s = this.character;
    const shovelIdx = s.weapons.findIndex((w) => w.kind === 'shovel' && w.ammo > 0);
    if (shovelIdx < 0 || !s.canFireNow()) return false;
    this.utilityPlan = {
      weaponIdx: shovelIdx,
      facing: dir,
      aimAngle: -0.18,
      power: 0.72,
      targetPoint: null,
    };
    return true;
  }

  _stepAimAndFire(dt, plan) {
    const s = this.character;
    const sc = this.scene;
    if (s.selectedWeaponIndex !== plan.weaponIdx) {
      s.selectWeapon(plan.weaponIdx, false);
    }
    const weapon = s.getSelectedWeapon();
    if (!weapon || weapon.ammo <= 0) {
      this.cancelCharge();
      return;
    }

    s.facing = plan.facing;
    const diff = plan.aimAngle - s.aimAngle;
    if (Math.abs(diff) > 0.045) {
      const step = Math.sign(diff) * Math.min(Math.abs(diff), 4.2 * dt);
      s.adjustAim(step);
      return;
    }
    s.aimAngle = plan.aimAngle;

    if (this.aimHoldTimer > 0) {
      this.aimHoldTimer -= dt;
      return;
    }

    if (weapon.instantFire || weapon.targetMap || weapon.kind === 'mine' || weapon.kind === 'walker' || weapon.kind === 'melee') {
      const pt = plan.targetPoint || null;
      this.shotPlan = null;
      this.utilityPlan = null;
      sc.fireCharacterWeapon?.(s, plan.power ?? 1.0, pt);
      return;
    }

    // Charge smoothly up to planned power
    if (!s.isCharging) {
      s.isCharging = true;
      s.chargeRatio = TURN_CONFIG.CHARGE_START_RATIO;
    } else {
      s.chargeRatio = Math.min(1.0, s.chargeRatio + dt * 0.95);
      if (s.chargeRatio >= plan.power || s.chargeRatio >= 1.0) {
        const pwr = Math.min(1.0, plan.power);
        s.isCharging = false;
        s.chargeRatio = 0;
        this.shotPlan = null;
        this.utilityPlan = null;
        sc.fireCharacterWeapon?.(s, pwr, plan.targetPoint || null);
      }
    }
  }
}

/**
 * Coordinates real-time AI across all teams in a match:
 *  - Every non-human-controlled Scrap (both CPU teammates of a human player and all Scraps
 *    on CPU teams) runs its own `RealTimeScrapAI`.
 *  - Every fully-CPU team runs a `TeamLeaderAI` that sets strategies across its squad.
 */
export class TeamAIManager {
  constructor(scene) {
    this.scene = scene;
    /** @type {Map<object, RealTimeScrapAI>} */
    this.scrapAIs = new Map();
    /** @type {Map<string, TeamLeaderAI>} */
    this.leaders = new Map();
    this._unsubs = [];
  }

  /**
   * Initializes per-Scrap controllers and CPU Team Leader AIs for the current match roster.
   */
  initForMatch(characters, teamSlotMeta, humanTeamId = null) {
    this.destroy();
    const sc = this.scene;

    // Create Leader AI for every CPU-controlled team
    for (const [slotId, meta] of Object.entries(teamSlotMeta || {})) {
      if (meta && meta.isAI) {
        const leader = new TeamLeaderAI(sc, slotId, meta.aiSkill || 'medium');
        this.leaders.set(slotId, leader);
      }
    }

    // Create per-Scrap AI controller for every Scrap (human teammates use 'medium' skill by default)
    for (const ch of characters || []) {
      const meta = teamSlotMeta?.[ch.teamId];
      const skill = meta?.isAI ? (meta.aiSkill || 'medium') : 'hard';
      this.scrapAIs.set(ch, new RealTimeScrapAI(sc, ch, skill));
    }

    // Assign sensible initial roles on match start
    for (const leader of this.leaders.values()) {
      leader.assignTeamStrategies();
    }
    if (humanTeamId) {
      const humanAllies = (characters || []).filter((c) => c.teamId === humanTeamId);
      const defaultRoles = [
        AI_STRATEGY.GO_FOR_FLAG,
        AI_STRATEGY.ESCORT_CARRIER,
        AI_STRATEGY.DEFEND_FLAG,
        AI_STRATEGY.KILL_NEARBY,
      ];
      for (let i = 0; i < humanAllies.length; i++) {
        humanAllies[i].aiStrategy = defaultRoles[i % defaultRoles.length];
      }
    }

    // Subscribe to urgent CTF events so CPU Leader AIs react promptly!
    if (sc.events) {
      const wakeLeaders = () => {
        for (const leader of this.leaders.values()) leader.notifyUrgentEvent();
      };
      this._unsubs.push(
        sc.events.on(SIM_EVENTS.FLAG_PICKED_UP, wakeLeaders),
        sc.events.on(SIM_EVENTS.FLAG_DROPPED, wakeLeaders),
        sc.events.on(SIM_EVENTS.FLAG_CAPTURED, wakeLeaders),
        sc.events.on(SIM_EVENTS.FLAG_RETURNED, wakeLeaders),
        sc.events.on(SIM_EVENTS.CHARACTER_ELIMINATED, wakeLeaders)
      );
    }
  }

  /**
   * Cancels any in-progress AI charge on `character` (called when a human player switches to it).
   */
  onHumanTakeover(character) {
    const ai = this.scrapAIs.get(character);
    if (ai) ai.cancelCharge();
  }

  /**
   * Steps all CPU Leader AIs and all non-human-controlled Scrap AIs in real time.
   *
   * @param {number} dt
   * @param {object|null} humanControlledCharacter - Currently player-controlled Scrap (skipped by AI).
   */
  update(dt, humanControlledCharacter = null) {
    for (const leader of this.leaders.values()) {
      leader.update(dt);
    }
    for (const [ch, ai] of this.scrapAIs.entries()) {
      if (!ch.alive) continue;
      if (ch === humanControlledCharacter) continue;
      ai.update(dt);
    }
  }

  destroy() {
    for (const u of this._unsubs) u();
    this._unsubs = [];
    this.scrapAIs.clear();
    this.leaders.clear();
  }
}

/**
 * Legacy-compatible single-controller export wrapping `RealTimeScrapAI` for training/tests.
 */
export class AIController extends RealTimeScrapAI {
  constructor(scene, difficulty = 'medium') {
    super(scene, null, difficulty);
  }

  startControl(character) {
    this.character = character;
    this.cancelCharge();
    this.decisionTimer = 0;
  }

  cancel() {
    this.cancelCharge();
    this.character = null;
  }
}
