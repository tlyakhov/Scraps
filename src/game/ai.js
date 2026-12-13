'use strict';

/**
 * Multi-Turn Artillery AI Controller (`AIController`).
 *
 * Plans 3 turns ahead (`HORIZON_TURNS = 3`) using discounted lookahead:
 *   V = R_t1 - gamma_2 * CounterThreat_t2 + gamma_3 * FollowUp_t3
 * Delegates trajectory solving to `src/game/ai/aiBallistics.js`, utility tool
 * setup planning to `src/game/ai/aiUtilityPlanner.js`, and difficulty tuning
 * to `src/game/ai/aiConfig.js`.
 */

import { WATER_Y, WORLD_W, COMBAT_CONFIG } from './constants.js';
import { AI_PLANNER_CONFIG, AI_DIFFICULTY_PROFILES } from './ai/aiConfig.js';
import {
  hasLineOfSightBetween,
  simulateBallisticShot,
  scoreBallisticTrajectory,
  solveWeaponAim,
  solveBestSafeShot,
} from './ai/aiBallistics.js';
import {
  planShovelCandidate,
  planGrappleCandidate,
  planBarrierCandidate,
} from './ai/aiUtilityPlanner.js';

export { AI_PLANNER_CONFIG, AI_DIFFICULTY_PROFILES };

export class AIController {
  constructor(scene, difficulty = 'medium') {
    this.scene = scene;
    this.setDifficulty(difficulty);
    this.state = 'IDLE';
    this.timer = 0;
    this.plan = null;
    this.character = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
  }

  setDifficulty(difficulty) {
    this.difficulty = AI_DIFFICULTY_PROFILES[difficulty] ? difficulty : 'medium';
    this.profile = AI_DIFFICULTY_PROFILES[this.difficulty];
  }

  startTurn(character) {
    this.character = character;
    this.state = 'THINK';
    this.timer = this.scene?._multiShotActive ? 0.35 : 0.72;
    this.plan = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
  }

  cancel() {
    this.state = 'IDLE';
    this.character = null;
    this.plan = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
  }

  /**
   * Plans a safe retreat walk (away from freshly dropped mines or nearby enemies)
   * without stepping off ledges into the water.
   */
  startRetreat(character) {
    this.character = character;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    if (!character || !character.alive) return;

    const terrain = this.scene.terrainPhysics;
    if (!terrain) return;

    let threatX = null;
    const mines = this.scene.weapons?.mines || [];
    let bestMineDist = 150;
    for (let i = 0; i < mines.length; i++) {
      const m = mines[i];
      if (!m || !m.alive) continue;
      const d = Math.hypot(m.x - character.x, m.y - character.y);
      if (d < bestMineDist) {
        bestMineDist = d;
        threatX = m.x;
      }
    }

    if (threatX === null) {
      const enemies = (this.scene.characters || []).filter((o) => o.alive && o.teamId !== character.teamId);
      let bestEnemyDist = 260;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        const d = Math.hypot(e.x - character.x, e.y - character.y);
        if (d < bestEnemyDist) {
          bestEnemyDist = d;
          threatX = e.x;
        }
      }
    }

    if (threatX === null) return;

    const preferredDir = character.x >= threatX ? 1 : -1;
    if (this._isWalkStepSafe(character, preferredDir, terrain, 28)) {
      this._retreatDir = preferredDir;
      this._retreatWalkTimer = bestMineDist < 150 ? AI_PLANNER_CONFIG.RETREAT_SAFE_WALK_MAX_SEC : 1.1;
    } else if (this._isWalkStepSafe(character, -preferredDir, terrain, 28)) {
      this._retreatDir = -preferredDir;
      this._retreatWalkTimer = bestMineDist < 150 ? 1.4 : 0.7;
    }
  }

  updateRetreat(dt) {
    const s = this.character;
    if (!s || !s.alive || this._retreatDir === 0 || this._retreatWalkTimer <= 0) return;
    if (s.isRagdoll || s.isTumbling || s.isKnocked || !s.grounded) return;
    const terrain = this.scene.terrainPhysics;
    if (!terrain) return;

    if (!this._isWalkStepSafe(s, this._retreatDir, terrain, 26)) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
      return;
    }
    this._retreatWalkTimer -= dt;
    const moved = s.walk(this._retreatDir, dt, terrain);
    if (!moved) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
    }
  }

  _isWalkStepSafe(character, dir, terrain, lookAheadPx = 26) {
    if (!terrain) return false;
    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const nextX = character.x + dir * lookAheadPx;
    if (nextX < 42 || nextX > W - 42) return false;

    const nearY = terrain.findGroundNear ? terrain.findGroundNear(nextX, character.y, 26, 76) : null;
    if (nearY !== null) {
      return nearY < wy - 42;
    }

    const topY = terrain.findTopGroundY ? terrain.findTopGroundY(nextX) : null;
    if (topY === null || topY > wy - 42) return false;
    return topY - character.y <= 90;
  }

  update(dt) {
    if (this.state === 'IDLE' || this.state === 'DONE' || !this.character || !this.character.alive) {
      return;
    }

    const s = this.character;
    if (s.isRagdoll || s.isTumbling || s.isKnocked) return;
    const terrain = this.scene.terrainPhysics;

    switch (this.state) {
      case 'THINK': {
        this.timer -= dt;
        if (this.timer <= 0) {
          this.plan = this._buildPlan(s);
          if (!this.plan) {
            this.state = 'DONE';
            this.scene.endTurnEarly();
            return;
          }
          s.selectWeapon(this.plan.weaponIdx, true);
          this.scene.emitHudState();

          if (this.plan.walkDuration > 0.05 && !this.scene._multiShotActive) {
            this.state = 'MOVE';
            this.timer = this.plan.walkDuration;
          } else {
            this.state = 'AIM';
            this.timer = this.scene._multiShotActive ? 0.42 : 0.78;
          }
        }
        return;
      }

      case 'MOVE': {
        this.timer -= dt;
        const safeAhead = this._isWalkStepSafe(s, this.plan.walkDir, terrain, 26);
        const moved = safeAhead ? s.walk(this.plan.walkDir, dt, terrain) : false;
        const stillSafe = moved && this._isWalkStepSafe(s, this.plan.walkDir, terrain, 24);
        if (!moved || !stillSafe || this.timer <= 0) {
          // Re-solve from the post-walk position cleanly
          this.plan = this._reSolveAfterMove(s, this.plan);
          s.selectWeapon(this.plan.weaponIdx, true);
          s.facing = this.plan.facing;
          this.state = 'AIM';
          this.timer = 0.72;
        }
        return;
      }

      case 'AIM': {
        s.facing = this.plan.facing;
        const diff = this.plan.aimAngle - s.aimAngle;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), dt * 2.4);
        s.aimAngle += step;
        this.timer -= dt;

        if (Math.abs(diff) < 0.03 && this.timer <= 0) {
          const w = s.getSelectedWeapon();
          if (w && (w.instantFire || w.targetMap)) {
            this.state = 'DONE';
            const fired = this.scene.fireActiveWeapon(1.0, this.plan.targetPoint || null);
            if (fired === false) {
              // If a targetMap placement (e.g. barrier) became invalid after settling, immediately fire a safe fallback!
              this._fireEmergencyFallback(s);
            }
          } else {
            s.isCharging = true;
            s.chargeRatio = 0.05;
            this.state = 'CHARGE';
          }
        }
        return;
      }

      case 'CHARGE': {
        s.chargeRatio = Math.min(1, s.chargeRatio + dt * 0.85);
        if (s.chargeRatio >= this.plan.power) {
          const finalPower = s.chargeRatio;
          s.isCharging = false;
          s.chargeRatio = 0;
          this.state = 'DONE';
          const fired = this.scene.fireActiveWeapon(finalPower, null);
          if (fired === false) {
            this._fireEmergencyFallback(s);
          }
        }
        return;
      }

      default:
        return;
    }
  }

  _fireEmergencyFallback(character) {
    const enemies = (this.scene.characters || []).filter((o) => o.alive && o.teamId !== character.teamId);
    if (!enemies.length) {
      this.scene.endTurnEarly();
      return;
    }
    const target = enemies[0];
    const fallbackIdx = character.weapons.findIndex((w) => !w.utility && w.ammo > 0);
    if (fallbackIdx < 0) {
      this.scene.endTurnEarly();
      return;
    }
    const sol = this._solveForWeapon(character, fallbackIdx, target);
    character.selectWeapon(fallbackIdx, true);
    character.facing = sol.facing;
    character.aimAngle = sol.aimAngle;
    this.scene.fireActiveWeapon(sol.power || 0.65, sol.targetPoint || null);
  }

  _reSolveAfterMove(character, prevPlan) {
    const w = character.weapons[prevPlan.weaponIdx];
    if (!w || w.ammo <= 0) {
      return this._buildPlan(character) || prevPlan;
    }
    if (w.utility) {
      const replanned = this._buildPlan(character);
      return replanned || prevPlan;
    }
    const solved = this._solveBestSafeShot(character, prevPlan.weaponIdx, prevPlan.target);
    return {
      ...solved,
      walkDir: prevPlan.walkDir,
      walkDuration: 0,
      horizonTurns: prevPlan.horizonTurns || AI_PLANNER_CONFIG.HORIZON_TURNS,
      lookahead: prevPlan.lookahead || null,
    };
  }

  _isAirstrikeSafeForAllies(character, target) {
    const friends = (this.scene.characters || []).filter((o) => o.alive && o.teamId === character.teamId);
    for (let i = 0; i < friends.length; i++) {
      if (Math.abs(friends[i].x - target.x) < 145) return false;
    }
    return true;
  }

  _hasLineOfSight(from, to) {
    return this._hasLineOfSightBetween(
      from.centerX ?? from.x,
      from.centerY ?? (from.y - 23),
      to.centerX ?? to.x,
      to.centerY ?? (to.y - 23)
    );
  }

  _hasLineOfSightBetween(x1, y1, x2, y2) {
    return hasLineOfSightBetween(this.scene, x1, y1, x2, y2);
  }

  /**
   * Builds a 3-turn tactical plan (`HORIZON_TURNS = 3`), evaluating ALL available
   * offensive weapons (including Slingshot & species uniques) and ALL utility tools
   * (Paper Shovel, Grappling Hook, Wooden Barrier) against top enemy targets.
   */
  _buildPlan(character) {
    const enemies = (this.scene.characters || []).filter((o) => o.alive && o.teamId !== character.teamId);
    if (!enemies.length) return null;

    const prof = this.profile;
    const terrain = this.scene.terrainPhysics;
    const wy = this.scene.waterY || WATER_Y;

    // Rank enemy targets by kill urgency, proximity, and water vulnerability
    const rankedEnemies = enemies
      .map((e) => {
        const dist = Math.hypot(e.x - character.x, e.y - character.y);
        const hpBonus = ((e.maxHp || 100) - e.hp) * (this.difficulty === 'hard' ? 2.2 : 1.35);
        const waterBonus = e.y > wy - 140 ? (this.difficulty === 'hard' ? 125 : 65) : 0;
        const losBonus = this._hasLineOfSight(character, e) ? 45 : 0;
        const priority =
          950 - dist * 0.45 + hpBonus + waterBonus + losBonus + Math.random() * prof.targetNoise;
        return { enemy: e, dist, priority };
      })
      .sort((a, b) => b.priority - a.priority);

    const bestTarget = rankedEnemies[0].enemy;

    // Multi-shot continuation (Shot 2 of Slingshot or Sniper Dart): keep locked weapon, pick best target!
    if (this.scene._multiShotActive) {
      const lockedIdx = character.selectedWeaponIndex;
      const lockedWeapon = character.weapons[lockedIdx];
      if (lockedWeapon && (lockedWeapon.ammo > 0 || lockedWeapon.ammo === Infinity || this.scene.shotsRemainingThisTurn > 0)) {
        const chosenTarget =
          rankedEnemies.find((r) => this._hasLineOfSight(character, r.enemy))?.enemy || bestTarget;
        const sol = this._solveForWeapon(character, lockedIdx, chosenTarget);
        const lookahead = this._evaluateThreeTurnPlan(character, lockedWeapon, sol, chosenTarget, enemies);
        return {
          ...sol,
          walkDir: sol.facing,
          walkDuration: 0,
          horizonTurns: AI_PLANNER_CONFIG.HORIZON_TURNS,
          lookahead,
        };
      }
    }

    // Decide safe pre-shot movement (always step away from an immediate cliff drop-off!)
    const dx = bestTarget.x - character.x;
    const primaryFacing = dx >= 0 ? 1 : -1;
    let walkDir = primaryFacing;
    let walkDuration = 0;
    const leftSafe = this._isWalkStepSafe(character, -1, terrain, 32);
    const rightSafe = this._isWalkStepSafe(character, 1, terrain, 32);
    if (!leftSafe && rightSafe) {
      walkDir = 1;
      walkDuration = 0.7;
    } else if (!rightSafe && leftSafe) {
      walkDir = -1;
      walkDuration = 0.7;
    } else if (Math.random() < prof.wanderChance) {
      const candDir = Math.random() < 0.7 ? primaryFacing : -primaryFacing;
      if (this._isWalkStepSafe(character, candDir, terrain, 34)) {
        walkDir = candDir;
        walkDuration = 0.35 + Math.random() * 0.48;
      }
    }

    // Generate candidate Turn-1 actions across ALL available offensive weapons + ALL 3 utility tools
    const candidates = [];
    const evalTargets = rankedEnemies.slice(0, AI_PLANNER_CONFIG.MAX_TARGETS_TO_EVAL);

    // 1. Offensive weapon candidates
    for (let wIdx = 0; wIdx < character.weapons.length; wIdx++) {
      const w = character.weapons[wIdx];
      if (!w || w.ammo <= 0 || w.utility) continue;

      for (let ti = 0; ti < evalTargets.length; ti++) {
        const { enemy: target, dist } = evalTargets[ti];
        // Fast applicability filters so we don't waste cycles on impossible weapon/range combos
        if (w.kind === 'melee' && dist > (w.range || 64) + 12) continue;
        if (w.kind === 'mine' && (dist > 88 || this.difficulty === 'easy')) continue;
        if (w.kind === 'airstrike' && (dist < 180 || !this._isAirstrikeSafeForAllies(character, target))) {
          continue;
        }
        if (w.kind === 'walker' && (dist < 85 || dist > 420 || Math.abs(target.y - character.y) > 105)) {
          continue;
        }
        if (w.kind === 'spread' && (dist > 420 || !this._hasLineOfSight(character, target))) continue;
        if (w.kind === 'dart') {
          const maxLosRange = w.gravityFactor === 0 ? Infinity : 950;
          if (dist > maxLosRange || !this._hasLineOfSight(character, target)) continue;
        }

        // For ballistic grid search, evaluate on primary target (instant-fire/airstrike/slingshot scan all top targets!)
        const isBallistic =
          !w.instantFire && !w.targetMap && w.kind !== 'melee' && w.kind !== 'mine' && w.kind !== 'walker';
        if (isBallistic && ti > 0) continue;

        // Solve coarse trajectory (we deep-refine only the final winner for blazing speed!)
        const sol = this._solveForWeapon(character, wIdx, target, null, true);
        if (isBallistic && (sol.score ?? 0) >= AI_PLANNER_CONFIG.UNSAFE_SHOT_THRESHOLD) {
          // Try opposite-facing lob out of a cave if direct side is blocked
          const altSol = this._solveForWeapon(character, wIdx, target, -(sol.facing || 1), true);
          const pick = (altSol.score ?? Infinity) < (sol.score ?? Infinity) ? altSol : sol;
          const lookahead = this._evaluateThreeTurnPlan(character, w, pick, target, enemies);
          candidates.push({ weaponIdx: wIdx, weapon: w, target, sol: pick, lookahead });
        } else {
          const lookahead = this._evaluateThreeTurnPlan(character, w, sol, target, enemies);
          candidates.push({ weaponIdx: wIdx, weapon: w, target, sol, lookahead });
        }
      }
    }

    // Track best purely offensive Turn-1 immediate value to inform utility tradeoffs
    let bestOffenseT1 = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i].lookahead.turn1Value > bestOffenseT1) {
        bestOffenseT1 = candidates[i].lookahead.turn1Value;
      }
    }

    // 2. Utility tool candidates (Paper Shovel, Grappling Hook, Wooden Barrier) — planned 3 turns ahead!
    const shovelIdx = character.weapons.findIndex((w) => w.kind === 'shovel' && w.ammo > 0);
    if (shovelIdx >= 0) {
      const shovelCand = this._planShovelCandidate(character, shovelIdx, bestTarget, enemies, bestOffenseT1);
      if (shovelCand) candidates.push(shovelCand);
    }

    const grappleIdx = character.weapons.findIndex((w) => w.kind === 'grapple' && w.ammo > 0);
    if (grappleIdx >= 0) {
      const grappleCand = this._planGrappleCandidate(character, grappleIdx, bestTarget, enemies, bestOffenseT1);
      if (grappleCand) candidates.push(grappleCand);
    }

    const barrierIdx = character.weapons.findIndex((w) => w.kind === 'barrier' && w.ammo > 0);
    if (barrierIdx >= 0) {
      const barrierCand = this._planBarrierCandidate(character, barrierIdx, bestTarget, enemies, bestOffenseT1);
      if (barrierCand) candidates.push(barrierCand);
    }

    // Pick highest 3-turn net value candidate (with slight difficulty-scaled decision noise)
    if (!candidates.length) {
      const fallback = this._solveBestSafeShot(character, 0, bestTarget);
      return {
        ...fallback,
        walkDir,
        walkDuration,
        horizonTurns: AI_PLANNER_CONFIG.HORIZON_TURNS,
        lookahead: {
          turn1Value: 0,
          turn2CounterThreat: 0,
          turn3FollowUp: 0,
          totalValue: 0,
          strategy: 'fallback_shot',
        },
      };
    }

    let winner = candidates[0];
    let winnerScore = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const uniqueNudge = !c.weapon.shared && !c.weapon.utility ? prof.uniqueWeaponBias * 8 : 0;
      const noise = (Math.random() - 0.5) * prof.planNoise;
      const total = c.lookahead.totalValue + uniqueNudge + noise;
      if (total > winnerScore) {
        winnerScore = total;
        winner = c;
      }
    }

    // Perform full precision ballistic refinement on the winning offensive candidate
    let finalSol = winner.sol;
    if (
      !winner.weapon.utility &&
      !winner.weapon.instantFire &&
      !winner.weapon.targetMap &&
      winner.weapon.kind !== 'melee' &&
      winner.weapon.kind !== 'mine' &&
      winner.weapon.kind !== 'walker'
    ) {
      finalSol = this._solveForWeapon(character, winner.weaponIdx, winner.target, winner.sol.facing, false);
    }

    // Skip random wander walk if winner is a precision utility setup or melee/mine strike
    const skipWalk =
      winner.weapon.utility ||
      winner.weapon.kind === 'melee' ||
      winner.weapon.kind === 'mine';
    return {
      ...finalSol,
      walkDir,
      walkDuration: skipWalk && leftSafe && rightSafe ? 0 : walkDuration,
      horizonTurns: AI_PLANNER_CONFIG.HORIZON_TURNS,
      lookahead: winner.lookahead,
    };
  }

  /**
   * 3-Turn Lookahead Evaluator (`HORIZON_TURNS = 3`):
   *   V = R_t1 - gamma_2 * CounterThreat_t2 + gamma_3 * FollowUp_t3
   *
   * - Turn 1: Expected net immediate damage, kills, water knockouts, & self/ally risk.
   * - Turn 2: Worst-case expected enemy counter-attack threat on our team next turn.
   * - Turn 3: Follow-up tactical advantage & finishability on our subsequent turn.
   *
   * @param {object} scrap - Acting AI Scrap.
   * @param {object} weapon - Candidate weapon definition.
   * @param {object} sol - Solved aim/power/impact candidate.
   * @param {object} target - Primary enemy target Scrap.
   * @param {object[]} enemies - All living enemy Scraps.
   * @returns {{turn1Value:number, turn2CounterThreat:number, turn3FollowUp:number, totalValue:number, strategy:string}}
   */
  _evaluateThreeTurnPlan(character, weapon, sol, target, enemies) {
    const prof = this.profile;
    const wy = this.scene.waterY || WATER_Y;
    const targetHp = target.hp || 100;

    // --- TURN 1: Immediate combat outcome ---
    let expectedDmg = 0;
    let selfRisk = 0;
    let allyRisk = 0;
    let multiHitBonus = 0;
    let drownBonus = 0;

    switch (weapon.kind) {
      case 'melee': {
        const dist = Math.hypot(target.centerX - character.centerX, target.centerY - character.centerY);
        expectedDmg = dist <= (weapon.range || 64) + 10 ? weapon.damage : 0;
        if (expectedDmg > 0 && target.y > wy - 190) {
          drownBonus = AI_PLANNER_CONFIG.DROWN_POTENTIAL_BONUS * 1.15;
        }
        break;
      }
      case 'mine': {
        const dist = Math.hypot(target.centerX - character.centerX, target.centerY - character.centerY);
        expectedDmg = dist <= 88 ? weapon.damage * 0.92 : 0;
        if (target.y > wy - 180) drownBonus = AI_PLANNER_CONFIG.DROWN_POTENTIAL_BONUS * 0.7;
        break;
      }
      case 'walker': {
        const dist = Math.hypot(target.centerX - character.centerX, target.centerY - character.centerY);
        expectedDmg = dist >= 85 && dist <= 400 ? weapon.damage * 0.78 : 0;
        break;
      }
      case 'airstrike': {
        expectedDmg = weapon.damage * AI_PLANNER_CONFIG.AIRSTRIKE_EFFECTIVE_HITS;
        for (const other of enemies) {
          if (other !== target && Math.abs(other.x - target.x) < 160) {
            multiHitBonus += weapon.damage * 0.9;
          }
        }
        break;
      }
      case 'dart': {
        // 2-shot precision weapons (Slingshot & Sniper Dart): value BOTH shots cleanly!
        const shots = this.scene._multiShotActive ? 1 : weapon.shotsPerTurn || 2;
        const singleDmg = weapon.damage * (weapon.gravityFactor === 0 ? 0.96 : 0.93);
        expectedDmg =
          shots > 1
            ? singleDmg * (1 + AI_PLANNER_CONFIG.MULTI_SHOT_SECOND_FACTOR)
            : singleDmg;
        // Close-range self-splash check for slingshot/sniper
        const dist = Math.hypot(target.centerX - character.centerX, target.centerY - character.centerY);
        const dangerR = (weapon.blastRadius || 32) + COMBAT_CONFIG.BLAST_CHARACTER_RADIUS_PAD_PX;
        if (dist < dangerR) {
          selfRisk = weapon.damage * 1.4 * prof.selfSafetyWeight;
        }
        if (target.y > wy - 140) drownBonus = AI_PLANNER_CONFIG.DROWN_POTENTIAL_BONUS * 0.45;
        break;
      }
      case 'spread': {
        const dist = Math.hypot(target.centerX - character.centerX, target.centerY - character.centerY);
        const hitMult = dist < 210 ? 2.5 : AI_PLANNER_CONFIG.SPREAD_EFFECTIVE_HITS;
        expectedDmg = weapon.damage * hitMult;
        if (dist < 48) selfRisk = weapon.damage * 1.2 * prof.selfSafetyWeight;
        break;
      }
      default: {
        // Ballistic projectile / cluster / geyser / boomerang / napalm
        const impactDist = sol.impactDist ?? sol.score ?? 999;
        const blastR = weapon.blastRadius || 60;
        const effectiveR = blastR + COMBAT_CONFIG.BLAST_CHARACTER_RADIUS_PAD_PX;
        if ((sol.score ?? 0) >= AI_PLANNER_CONFIG.UNSAFE_SHOT_THRESHOLD) {
          selfRisk = 220 * prof.selfSafetyWeight;
          expectedDmg = 0;
        } else if (impactDist < effectiveR) {
          const falloff = Math.max(0.28, 1 - (impactDist / effectiveR) * 0.72);
          let baseDmg = weapon.damage;
          if (weapon.kind === 'cluster') baseDmg = weapon.damage * AI_PLANNER_CONFIG.CLUSTER_EFFECTIVE_HITS;
          else if (weapon.kind === 'napalm') baseDmg = weapon.damage * AI_PLANNER_CONFIG.NAPALM_EFFECTIVE_HITS;
          expectedDmg = baseDmg * falloff;

          if (target.y > wy - 175 && (weapon.knockback || 450) >= 480) {
            drownBonus = AI_PLANNER_CONFIG.DROWN_POTENTIAL_BONUS * falloff;
          }
          if (sol.hitX !== undefined && sol.hitY !== undefined) {
            for (const other of enemies) {
              if (other === target) continue;
              const od = Math.hypot(sol.hitX - other.centerX, sol.hitY - other.centerY);
              if (od < effectiveR) {
                multiHitBonus += weapon.damage * (1 - (od / effectiveR) * 0.65);
              }
            }
          }
        } else {
          // Near-miss partial credit so AI prefers getting close over throwing wildly
          expectedDmg = Math.max(0, 18 - (impactDist - effectiveR) * 0.08);
        }
        break;
      }
    }

    const projectedTargetHp = Math.max(0, targetHp - expectedDmg);
    const killsTarget = expectedDmg >= targetHp * 0.92 && expectedDmg > 0;
    const killBonus = killsTarget ? AI_PLANNER_CONFIG.KILL_BONUS_VALUE : 0;

    // Smart ammo conservation: don't blow a scarce 1-ammo nuke on a low-HP scrap when infinite ammo kills cleanly
    const ammoCost =
      weapon.ammo === Infinity
        ? 0
        : AI_PLANNER_CONFIG.AMMO_CONSERVATION_WEIGHT * (weapon.ammo <= 1 ? 2.2 : 1.0) *
          (killsTarget && targetHp < 34 ? 2.4 : 1.0);

    const turn1Value =
      expectedDmg * 1.65 + killBonus + drownBonus + multiHitBonus - selfRisk - allyRisk - ammoCost;

    // --- TURN 2: Simulated enemy counter-attack threat ---
    const turn2CounterThreat = this._estimateEnemyCounterThreat(character, enemies, {
      killedEnemy: killsTarget ? target : null,
      posX: character.centerX,
      posY: character.centerY,
      hasNewBarrier: false,
    });

    // --- TURN 3: Projected follow-up opportunity on our next turn ---
    let turn3FollowUp = 0;
    if (killsTarget) {
      // Eliminating a threat lets our next Scrap focus-fire remaining foes cleanly
      turn3FollowUp = 36;
    } else if (projectedTargetHp > 0 && projectedTargetHp <= 46) {
      // Target enters 1-turn Slingshot/Rocket kill range on Turn 3!
      turn3FollowUp = 28 + (46 - projectedTargetHp) * 0.5;
    }
    if (this._hasLineOfSight(character, target)) {
      turn3FollowUp += 12;
    }

    const totalValue =
      turn1Value -
      prof.lookaheadGamma2 * turn2CounterThreat +
      prof.lookaheadGamma3 * turn3FollowUp;

    return {
      turn1Value: Number(turn1Value.toFixed(1)),
      turn2CounterThreat: Number(turn2CounterThreat.toFixed(1)),
      turn3FollowUp: Number(turn3FollowUp.toFixed(1)),
      totalValue: Number(totalValue.toFixed(1)),
      strategy: killsTarget ? 'focus_kill' : 'offense',
    };
  }

  /**
   * Estimates the enemy team's best counter-attack damage & knockout threat on Turn 2
   * given our projected position, living enemies, and any newly built barrier cover.
   *
   * @param {object} scrap - Acting AI Scrap.
   * @param {object[]} enemies - Living enemy Scraps.
   * @param {{killedEnemy:object|null, posX:number, posY:number, hasNewBarrier:boolean}} state - Projected Turn-2 state.
   * @returns {number} Worst-case counter-threat score.
   */
  _estimateEnemyCounterThreat(character, enemies, state) {
    const wy = this.scene.waterY || WATER_Y;
    let maxThreat = 0;
    const sx = state.posX;
    const sy = state.posY;
    const nearWater = sy > wy - AI_PLANNER_CONFIG.WATER_DANGER_DIST_PX;
    const hpRatio = (character.hp || 100) / (character.maxHp || 100);

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive || e === state.killedEnemy) continue;
      const dist = Math.hypot(e.centerX - sx, e.centerY - sy);
      const hasLos = !state.hasNewBarrier && this._hasLineOfSightBetween(e.centerX, e.centerY, sx, sy);

      // Direct-LOS enemies threaten ~48 dmg via Slingshot/Sniper/Rocket; occluded enemies still threaten ~24 via arcs
      let threat = hasLos ? 48 : 22;
      if (dist < 420 && hasLos) threat += 10;
      if (e.centerY < sy - 70) threat += 8; // enemy holds high ground over us
      if (nearWater) threat += 34; // risk of getting knocked straight into the sea
      if (hpRatio <= 0.45 && threat >= (character.hp || 100) * 0.85) {
        threat += 38; // lethal counter-threat to our wounded Scrap!
      }
      if (threat > maxThreat) maxThreat = threat;
    }

    return state.hasNewBarrier ? maxThreat * (1 - AI_PLANNER_CONFIG.BARRIER_THREAT_REDUCTION) : maxThreat;
  }

  _planShovelCandidate(character, weaponIdx, target, enemies, bestOffenseT1) {
    return planShovelCandidate(this, character, weaponIdx, target, enemies, bestOffenseT1);
  }

  _planGrappleCandidate(character, weaponIdx, target, enemies, bestOffenseT1) {
    return planGrappleCandidate(this, character, weaponIdx, target, enemies, bestOffenseT1);
  }

  _planBarrierCandidate(character, weaponIdx, target, enemies, bestOffenseT1) {
    return planBarrierCandidate(this, character, weaponIdx, target, enemies, bestOffenseT1);
  }

  _solveBestSafeShot(character, primaryIdx, target) {
    return solveBestSafeShot(this, character, primaryIdx, target);
  }

  _scoreTrajectory(character, weapon, hit, target) {
    return scoreBallisticTrajectory(this, character, weapon, hit, target);
  }

  _solveForWeapon(character, weaponIdx, target, forcedFacing = null, coarseOnly = false) {
    return solveWeaponAim(this, character, weaponIdx, target, forcedFacing, coarseOnly);
  }

  _simulateShot(character, weapon, facing, localAngle, power, wind, target, dt = 0.035) {
    return simulateBallisticShot(this, character, weapon, facing, localAngle, power, wind, target, dt);
  }
}
